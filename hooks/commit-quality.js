#!/usr/bin/env node
/**
 * 提交检查 Hook；不替代目标项目的验证和安全检查
 *
 * 在 git commit 前执行质量检查:
 * - 检查 staged 文件中的 console.log / debugger
 * - 校验 commit message 格式
 * - 检测硬编码密钥模式
 * - 阻止通过 --no-verify / -n / core.hooksPath 绕过 Git Hook
 *
 * 退出码: 2 = 疑似密钥、绕过 Hook 或扫描超限阻止提交, 0 = 继续（格式和调试代码仅警告）
 */

'use strict'

const fs = require('fs')
const path = require('path')

const SECRET_PATTERNS = [
    /(?:api[_-]?key|apikey)\s*[:=]\s*['"][a-zA-Z0-9]{16,}/i,
    /(?:secret|password|passwd|pwd)\s*[:=]\s*['"][^'"]{8,}/i,
    /(?:token)\s*[:=]\s*['"][a-zA-Z0-9_\-.]{20,}/i,
    /(?:AKIA|AGPA|AIDA|AROA|AIPA)[A-Z0-9]{12,}/
]
const DEBUG_PATTERNS = [/\bconsole\.log\b/, /\bdebugger\b/]
const COMMIT_MSG_REGEX =
    /^(feat|fix|docs|style|refactor|perf|test|chore|ci|build|revert)(\(.+\))?:\s.+/
const GIT_OPTIONS_WITH_ARG = new Set([
    '-C', '-c', '--git-dir', '--work-tree', '--namespace',
    '--super-prefix', '--exec-path', '--config-env'
])
const FORWARDED_GIT_VALUE_FLAGS = new Set(['-C', '--git-dir', '--work-tree'])
const GIT_PATH_ENV = new Set([
    'GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_COMMON_DIR',
    'GIT_OBJECT_DIRECTORY', 'GIT_ALTERNATE_OBJECT_DIRECTORIES'
])
const SHELL_ASSIGNMENT = /^([a-zA-Z_][a-zA-Z0-9_]*)=([\s\S]*)$/
const SHELL_CONTROL_WORDS = new Set(['!'])
const CONDITIONAL_OPEN = new Set(['if', 'while', 'until', 'for', 'case'])
const CONDITIONAL_CLOSE = new Map([['fi', 'if'], ['done', 'loop'], ['esac', 'case']])
const GIT_EXECUTABLE_REGEX = /^(?:.*[\\/])?git(?:\.exe)?$/i
const COMMIT_VALUE_SHORT_OPTIONS = new Set(['F', 'C', 'c', 'm', 't'])
const COMMIT_OPTIONAL_INLINE_SHORT_OPTIONS = new Set(['u', 'S'])
const COMMIT_VALUE_LONG_OPTIONS = [
    ['--message', 3], ['--file', 5], ['--reuse-message', 5], ['--reedit-message', 5],
    ['--template', 4], ['--author', 4], ['--date', 4], ['--cleanup', 3],
    ['--fixup', 5], ['--squash', 4], ['--trailer', 4], ['--pathspec-from-file', 13]
]
const NO_VERIFY_LONG_REGEX = /^--no-veri(?:f(?:y)?)?$/
const VERIFY_LONG_REGEX = /^--veri(?:f(?:y)?)?$/

function isCommitValueLongOption(arg) {
    return COMMIT_VALUE_LONG_OPTIONS.some(
        ([name, minLen]) => arg.length >= minLen && name.startsWith(arg)
    )
}

function hasNoVerifyFlag(commitArgs) {
    let noVerify = false
    for (let i = 0; i < commitArgs.length; i++) {
        const arg = commitArgs[i]
        if (arg === '--') break
        if (NO_VERIFY_LONG_REGEX.test(arg)) {
            noVerify = true
            continue
        }
        if (VERIFY_LONG_REGEX.test(arg)) {
            noVerify = false
            continue
        }
        if (isCommitValueLongOption(arg)) {
            i += 1
            continue
        }
        if (arg.startsWith('--') || !arg.startsWith('-') || arg.length < 2) continue
        for (let j = 1; j < arg.length; j++) {
            const flag = arg[j]
            if (COMMIT_VALUE_SHORT_OPTIONS.has(flag)) {
                if (j === arg.length - 1) i += 1
                break
            }
            if (COMMIT_OPTIONAL_INLINE_SHORT_OPTIONS.has(flag)) break
            if (flag === 'n') noVerify = true
        }
    }
    return noVerify
}

function isWindowsPathSuffix(text) {
    return /(?:^|[\s;|&(])(?:[A-Za-z]:|\\\\)[^\s;|&()<>'"]*$/.test(text)
}

// 即使单词形似盘符，尖括号前整串反斜杠也按 Shell 转义配对处理。
function precedesRedirect(source, index) {
    while (source[index] === '\\') index += 1
    return source[index] === '<' || source[index] === '>'
}

function readBalancedParen(source, start) {
    let depth = 1
    let quote = null
    let escaped = false
    for (let i = start; i < source.length; i++) {
        const ch = source[i]
        if (escaped) {
            escaped = false
            continue
        }
        if (ch === '\\' && quote !== "'") {
            escaped = true
            continue
        }
        if (quote) {
            if (ch === quote) quote = null
            continue
        }
        if (ch === "'" || ch === '"') {
            quote = ch
            continue
        }
        if (ch === '(') depth += 1
        else if (ch === ')') {
            depth -= 1
            if (depth === 0) return i
        }
    }
    return source.length - 1
}

function isBareArithmetic(command, start) {
    const closeIdx = readBalancedParen(command, start + 1)
    if (command[closeIdx - 1] !== ')') return false
    const inner = command.slice(start + 2, closeIdx - 1)
    return !/[;\n|&]|\bcommit\b/.test(inner)
}

function skipHereDocBodies(command, start, documents) {
    let cursor = start
    for (const { delimiter, stripTabs } of documents) {
        while (cursor < command.length) {
            const newline = command.indexOf('\n', cursor)
            const end = newline === -1 ? command.length : newline
            const line = command.slice(cursor, end).replace(/\r$/, '')
            cursor = newline === -1 ? end : end + 1
            if ((stripTabs ? line.replace(/^\t+/, '') : line) === delimiter) break
        }
    }
    return cursor
}

function splitCommandSegments(command) {
    const root = []
    const groups = []
    let segments = root
    const fnHead = new RegExp(
        '(?:function[ \\t]+([\\w-]+)(?:\\s*\\(\\s*\\))?|([a-zA-Z_][\\w-]*)[ \\t]*\\(\\s*\\))' +
        '(?:\\s|#[^\\n]*\\n)*(\\{(?=[\\s;&|()<>]|$)|\\()',
        'y'
    )
    const continuations = new Set(['&&', '||', '|'])
    let current = ''
    let quote = null
    let escaped = false
    const hereDocs = []
    let arithmeticDepth = 0

    const push = () => {
        if (current.trim()) segments.push({ text: current.trim() })
        current = ''
    }

    for (let i = 0; i < command.length; i++) {
        const ch = command[i]
        if (escaped) {
            current += ch
            escaped = false
            continue
        }
        if (ch === '\\' && quote !== "'" &&
            (quote !== null || !isWindowsPathSuffix(current) || precedesRedirect(command, i))) {
            if (command[i + 1] === '\n') {
                i += 1
                continue
            }
            current += ch
            escaped = true
            continue
        }
        if (quote !== "'" && command.startsWith('$(', i)) {
            const endIdx = readBalancedParen(command, i + 2)
            current += command.slice(i, endIdx + 1)
            i = endIdx
            continue
        }
        if (quote) {
            if (ch === quote) quote = null
            current += ch
            continue
        }
        if (ch === "'" || ch === '"') {
            quote = ch
            current += ch
            continue
        }
        if (arithmeticDepth) {
            if (ch === '(') arithmeticDepth += 1
            if (ch === ')') arithmeticDepth -= 1
            current += ch
            continue
        }
        if (command.startsWith('((', i) && isBareArithmetic(command, i)) {
            arithmeticDepth = 2
            current += '(('
            i += 1
            continue
        }
        if (ch === '#' && (!current || /\s$/.test(current))) {
            const newline = command.indexOf('\n', i)
            i = newline === -1 ? command.length : newline - 1
            continue
        }
        if (command.startsWith('<<<', i)) {
            current += '<<<'
            i += 2
            continue
        }
        if (command.startsWith('<<', i)) {
            const m = /^<<(-?)[ \t]*((?:'[^'\n]*'|"(?:\\.|[^"\\\n])*"|\\[^\n]|[^\s;&|<>()\\'"])+)/
                .exec(command.slice(i))
            if (m) {
                hereDocs.push({ delimiter: tokenizeSegment(m[2])[0], stripTabs: Boolean(m[1]) })
                current += m[0]
                i += m[0].length - 1
                continue
            }
        }
        let opener = ch
        let functionName
        if (/[a-zA-Z_]/.test(ch) && (!i || /[\s;&|({]/.test(command[i - 1])) && !current.trim()) {
            fnHead.lastIndex = i
            const header = fnHead.exec(command)
            if (header) {
                functionName = header[1] || header[2]
                opener = header[3]
                i = fnHead.lastIndex - 1
            }
        }
        const braceWord = (ch === '{' || ch === '}') && !current.trim() &&
            (i + 1 === command.length || /[\s;&|()<>]/.test(command[i + 1]))
        if (!functionName && ch === '(' &&
            /(?:^|\s)[a-zA-Z_][a-zA-Z0-9_]*(?:\[[^\]]*\])?\+?=$/.test(current)) {
            i = readBalancedParen(command, i + 1)
            current += '()'
            continue
        }
        if (functionName || ch === '(' || (braceWord && ch === '{')) {
            push()
            const group = { body: [], shared: opener === '{', functionName }
            segments.push(group)
            groups.push({ parent: segments, close: group.shared ? '}' : ')' })
            segments = group.body
            continue
        }
        if ((ch === ')' || (braceWord && ch === '}')) && groups.at(-1)?.close === ch) {
            push()
            segments = groups.pop().parent
            continue
        }
        if (ch === '\n' || ch === ';') {
            push()
            if (ch === ';' || !continuations.has(segments.at(-1)?.operator)) segments.push({ operator: ';' })
            if (ch === '\n' && hereDocs.length) {
                i = skipHereDocBodies(command, i + 1, hereDocs) - 1
                hereDocs.length = 0
            }
            continue
        }
        const pair = command.slice(i, i + 2)
        if (pair === '>&' || pair === '<&' || pair === '&>' || pair === '>|') {
            current += pair
            i += 1
            continue
        }
        if (ch === '&' || ch === '|') {
            push()
            const paired = pair === '&&' || pair === '||' || pair === '|&'
            segments.push({ operator: paired && pair !== '|&' ? pair : ch })
            if (paired) i += 1
            continue
        }
        current += ch
    }
    push()
    return root
}

function tokenizeSegment(segment) {
    const tokens = []
    const redirect = /&>>?|<<<|<<-?|<>|<&|>>|>&|>\||[<>]/y
    let redirectTarget = false
    let wordStart = 0
    let current = ''
    let quote = null
    let escaped = false
    let hasToken = false

    for (let i = 0; i < segment.length; i++) {
        const ch = segment[i]
        if (escaped) {
            current += ch
            escaped = false
            hasToken = true
            continue
        }
        const winPath = quote === null && /^(?:[A-Za-z]:|\\\\)/.test(current)
        if (ch === '\\' && quote !== "'" && (!winPath || precedesRedirect(segment, i)) &&
            (quote !== '"' || /["$\\\x60\n]/.test(segment[i + 1] || ''))) {
            escaped = true
            hasToken = true
            continue
        }
        if (quote !== "'" && segment.startsWith('$(', i)) {
            const endIdx = readBalancedParen(segment, i + 2)
            current += segment.slice(i, endIdx + 1)
            hasToken = true
            i = endIdx
            continue
        }
        if (quote) {
            if (ch === quote) quote = null
            else current += ch
            hasToken = true
            continue
        }
        if (ch === "'" || ch === '"') {
            quote = ch
            hasToken = true
            continue
        }
        // 重定向及目标不进入 argv。仅紧贴 < 或 > 的未引用纯数字才是文件描述符。
        redirect.lastIndex = i
        const operator = redirect.test(segment)
        if (operator || /\s/.test(ch)) {
            if (hasToken) {
                const fd = operator && ch !== '&' && /^\d+$/.test(segment.slice(wordStart, i))
                if (!redirectTarget && !fd) tokens.push(current)
                redirectTarget = false
                current = ''
                hasToken = false
            }
            if (operator) {
                redirectTarget = true
                i = redirect.lastIndex - 1
            }
            wordStart = i + 1
            continue
        }
        current += ch
        hasToken = true
    }
    if (hasToken && !redirectTarget) tokens.push(current)
    return tokens
}

function isDynamicValue(value) {
    return typeof value === 'string' && /[$\x60]/.test(value)
}

function extractCommitMessage(commitArgs) {
    for (let i = 0; i < commitArgs.length; i++) {
        const arg = commitArgs[i]
        if (arg === '--') break
        let raw = null
        if ((arg === '-m' || arg === '--message') && i + 1 < commitArgs.length) raw = commitArgs[i + 1]
        else if (arg.startsWith('--message=')) raw = arg.slice('--message='.length)
        else if (/^-m.+/.test(arg)) raw = arg.slice(2)
        if (raw !== null) return isDynamicValue(raw) ? null : raw
    }
    return null
}

// 例外只对可确认使用当前索引的单条静态命令生效。不要靠枚举可能改写索引的命令来判断安全性。
function isStandaloneIndexCommit(command) {
    if (isDynamicValue(command) || /[<>*?\[\]{}]/.test(command)) return false
    const segments = splitCommandSegments(command.trim())
    if (segments.length !== 1 || !segments[0].text) return false
    const args = tokenizeSegment(segments[0].text)
    if (!GIT_EXECUTABLE_REGEX.test(args[0])) return false
    let i = 1
    while (args[i] === '-C') i += 2
    if (args[i++] !== 'commit') return false
    for (; i < args.length; i++) {
        const arg = args[i]
        if (arg === '-m' || arg === '--message') {
            if (++i >= args.length) return false
        } else if (!/^(?:-m.+|--message=.*|--no-edit|--signoff|-s|--quiet|-q|--verbose|-v)$/.test(arg)) {
            return false
        }
    }
    return true
}

function resolvePhysicalCd(rawPath) {
    // macOS realpath 会折叠“普通文件/..”，但实际 cd -P 会报 ENOTDIR。
    if (process.platform === 'darwin') fs.statSync(rawPath)
    const windows = process.platform === 'win32'
    if (!windows && !process.versions.bun) return fs.realpathSync.native(rawPath)

    function resolveDirectory(candidate) {
        const resolved = fs.realpathSync.native(candidate)
        if (!fs.statSync(resolved).isDirectory()) throw new Error('cd -P requires a directory')
        return resolved
    }

    // Bun 和 Win32 会先折叠 ".."。先解析链接，再取物理父目录。
    const root = path.parse(rawPath).root
    let dir = root
    for (const part of rawPath.slice(root.length).split(windows ? /[\\/]+/ : '/')) {
        if (!part || part === '.') continue
        dir = part === '..' ? path.dirname(resolveDirectory(dir)) : path.join(dir, part)
    }
    return windows ? resolveDirectory(dir) : fs.realpathSync.native(dir)
}

function applyCdTarget(target, baseDir, physical = false) {
    if (!target || target === '-' || target.startsWith('~') || isDynamicValue(target)) {
        return { dir: baseDir, unresolved: true }
    }
    const isWinAbs = /^(?:[A-Za-z]:[\\/]|\\\\)/.test(target)
    if (physical) {
        if (!path.isAbsolute(target) && !isWinAbs && !baseDir) {
            return { dir: baseDir, unresolved: true }
        }
        const rawPath = path.isAbsolute(target) || isWinAbs ? target : `${baseDir}${path.sep}${target}`
        try {
            return { dir: resolvePhysicalCd(rawPath), unresolved: false }
        } catch {
            return { dir: baseDir, unresolved: true }
        }
    }
    if (isWinAbs) {
        return { dir: target, unresolved: false }
    }
    return { dir: baseDir ? path.resolve(baseDir, target) : target, unresolved: false }
}

function shellScope(directory, inFunction = false, localVars = null) {
    return {
        directory,
        pipelineStart: directory,
        listStart: directory,
        inPipeline: false,
        inFunction,
        localVars,
        returned: false,
        exited: false,
        controlStack: [],
        conditionalDepth: 0,
        preConditionalDir: null,
        listMutatedCd: false,
        listMutatedEnv: false,
        condMutatedCd: false,
        condMutatedEnv: false
    }
}

function resetConditionalState(scope) {
    scope.conditionalDepth = 0
    scope.preConditionalDir = null
    scope.listMutatedCd = false
    scope.listMutatedEnv = false
    scope.condMutatedCd = false
    scope.condMutatedEnv = false
}

function sameGitVariables(a, b) {
    if (a === b) return true
    for (const name of GIT_PATH_ENV) {
        if ((a[name]?.value ?? null) !== (b[name]?.value ?? null) ||
            Boolean(a[name]?.exported) !== Boolean(b[name]?.exported)) {
            return false
        }
    }
    return true
}

function recordScopeMutation(scope, nextDirectory) {
    const before = scope.directory
    const cdChanged = nextDirectory.dir !== before.dir ||
        Boolean(nextDirectory.unresolved) !== Boolean(before.unresolved)
    const envChanged = !sameGitVariables(nextDirectory.variables, before.variables) ||
        Boolean(nextDirectory.unresolvedEnv) !== Boolean(before.unresolvedEnv)
    scope.directory = nextDirectory
    if (cdChanged) {
        scope.listMutatedCd = true
        if (scope.conditionalDepth > 0) scope.condMutatedCd = true
        for (const frame of scope.controlStack) {
            frame.mutatedCd = true
            if (frame.phase === 'cond') frame.condMutatedCd = true
        }
    }
    if (envChanged) {
        scope.listMutatedEnv = true
        if (scope.conditionalDepth > 0) scope.condMutatedEnv = true
        for (const frame of scope.controlStack) {
            frame.mutatedEnv = true
            if (frame.phase === 'cond') frame.condMutatedEnv = true
        }
    }
}

function mergeConditionalUncertain(base, mutatedCd, mutatedEnv) {
    return {
        ...base,
        unresolved: Boolean(base.unresolved || mutatedCd),
        unresolvedEnv: Boolean(base.unresolvedEnv || mutatedEnv)
    }
}

function advanceShellScope(scope, operator) {
    if (operator === '|') {
        scope.directory = scope.pipelineStart
        scope.inPipeline = true
        return
    }
    if (scope.inPipeline) {
        scope.directory = scope.pipelineStart
        scope.inPipeline = false
    }
    if (operator === '&') {
        scope.directory = scope.listStart
        scope.pipelineStart = scope.directory
        resetConditionalState(scope)
        return
    }
    if (operator === ';') {
        if (scope.condMutatedCd || scope.condMutatedEnv) {
            scope.directory = mergeConditionalUncertain(
                scope.preConditionalDir,
                scope.condMutatedCd,
                scope.condMutatedEnv
            )
        }
        scope.listStart = scope.directory
        scope.pipelineStart = scope.directory
        resetConditionalState(scope)
        return
    }
    if (operator === '&&' || operator === '||') {
        if (operator === '||' && (scope.listMutatedCd || scope.listMutatedEnv)) {
            scope.directory = mergeConditionalUncertain(
                scope.directory,
                scope.listMutatedCd,
                scope.listMutatedEnv
            )
            if (scope.conditionalDepth > 0) {
                if (scope.listMutatedCd) scope.condMutatedCd = true
                if (scope.listMutatedEnv) scope.condMutatedEnv = true
            }
        }
        if (scope.conditionalDepth === 0) scope.preConditionalDir = scope.directory
        scope.conditionalDepth += 1
        scope.pipelineStart = scope.directory
    }
}

function updateGitVariables(previous, words, operation) {
    const variables = { ...previous }
    const removeExport = operation === 'export' && words.includes('-n')
    if (words.includes('-f') || words.includes('-p')) return variables
    for (const word of words) {
        const assignment = SHELL_ASSIGNMENT.exec(word)
        const name = assignment ? assignment[1] : word
        if (!GIT_PATH_ENV.has(name)) continue
        const old = variables[name]
        if (operation === 'unset') {
            variables[name] = { value: null, exported: false }
        } else {
            variables[name] = {
                value: assignment ? assignment[2] : old?.value ?? null,
                exported: operation === 'export' ? !removeExport : Boolean(old?.exported)
            }
        }
    }
    return variables
}

function updateDeclaredGitVariables(previous, args, isLocal, scope) {
    let idx = 0
    let exportFlag = null
    let isGlobal = false
    while (idx < args.length) {
        const arg = args[idx]
        if (arg === '--') {
            idx += 1
            break
        }
        if (!/^[-+][a-zA-Z]+$/.test(arg)) break
        const plus = arg.startsWith('+')
        for (const ch of arg.slice(1)) {
            if (!plus && (ch === 'f' || ch === 'F' || ch === 'p')) return previous
            if (ch === 'x') exportFlag = !plus
            if (!plus && !isLocal && ch === 'g') isGlobal = true
        }
        idx += 1
    }
    const variables = { ...previous }
    for (const word of args.slice(idx)) {
        const assignment = SHELL_ASSIGNMENT.exec(word)
        const name = assignment ? assignment[1] : word
        if (!GIT_PATH_ENV.has(name)) continue
        if (scope.inFunction && !isGlobal && scope.localVars) scope.localVars.add(name)
        const old = variables[name]
        variables[name] = {
            value: assignment ? assignment[2] : (old?.value ?? null),
            exported: exportFlag !== null ? exportFlag : Boolean(old?.exported)
        }
    }
    return variables
}

function isDynamicGitPath(value) {
    return typeof value === 'string' && (isDynamicValue(value) || value.startsWith('~'))
}

function parseLeadingCommandPrefix(tokens, baseVariables) {
    const assignments = []
    const ops = []
    let usedEnvCommand = false
    let bypassFunctions = false
    let idx = 0

    while (idx < tokens.length) {
        const token = tokens[idx]
        if (SHELL_CONTROL_WORDS.has(token)) {
            idx += 1
            continue
        }
        if (token === 'command') {
            bypassFunctions = true
            idx += 1
            while (idx < tokens.length) {
                const opt = tokens[idx]
                if (opt === '--') {
                    idx += 1
                    break
                }
                if (/^-[pvV]+$/.test(opt)) {
                    if (opt.includes('v') || opt.includes('V')) {
                        return {
                            idx: tokens.length,
                            executable: undefined,
                            assignments,
                            usedEnvCommand,
                            bypassFunctions,
                            variables: baseVariables
                        }
                    }
                    idx += 1
                } else {
                    break
                }
            }
            continue
        }
        if (token === 'exec') {
            bypassFunctions = true
            idx += 1
            while (idx < tokens.length) {
                const opt = tokens[idx]
                if (opt === '--') {
                    idx += 1
                    break
                }
                if (opt === '-a' && idx + 1 < tokens.length) idx += 2
                else if (/^-[cl]+$/.test(opt)) {
                    if (opt.includes('c')) ops.push({ type: 'clear' })
                    idx += 1
                } else break
            }
            continue
        }
        if (token === 'builtin') {
            bypassFunctions = true
            idx += 1
            continue
        }
        if (token === 'env') {
            usedEnvCommand = true
            bypassFunctions = true
            idx += 1
            while (idx < tokens.length) {
                const opt = tokens[idx]
                if (opt === '-i' || opt === '--ignore-environment') {
                    ops.push({ type: 'clear' })
                    idx += 1
                } else if (opt === '-u' && idx + 1 < tokens.length) {
                    ops.push({ type: 'unset', name: tokens[idx + 1] })
                    idx += 2
                } else if (opt.startsWith('--unset=')) {
                    ops.push({ type: 'unset', name: opt.slice('--unset='.length) })
                    idx += 1
                } else if (opt === '--') {
                    idx += 1
                    break
                } else {
                    break
                }
            }
            continue
        }
        const assignment = SHELL_ASSIGNMENT.exec(token)
        if (!assignment) break
        if (GIT_PATH_ENV.has(assignment[1])) {
            ops.push({ type: 'assign', token })
            if (!usedEnvCommand) assignments.push(token)
        }
        idx += 1
    }

    const assignOp = tokens[idx] || usedEnvCommand ? 'export' : 'assign'
    let variables = { ...baseVariables }
    for (const op of ops) {
        if (op.type === 'clear') {
            variables = Object.fromEntries(
                [...GIT_PATH_ENV].map((name) => [name, { value: null, exported: false }])
            )
        } else if (op.type === 'unset') {
            variables = updateGitVariables(variables, [op.name], 'unset')
        } else {
            variables = updateGitVariables(variables, [op.token], assignOp)
        }
    }
    return { idx, executable: tokens[idx], assignments, usedEnvCommand, bypassFunctions, variables }
}

function parseGitCommand(tokens, startIdx) {
    const gitDirArgs = []
    const gitArgValues = []
    let bypassesHooks = false
    let subIdx = startIdx + 1
    while (subIdx < tokens.length) {
        const token = tokens[subIdx]
        if (token === '--') {
            subIdx += 1
            break
        }
        if (FORWARDED_GIT_VALUE_FLAGS.has(token)) {
            if (subIdx + 1 < tokens.length) {
                gitDirArgs.push(token, tokens[subIdx + 1])
                gitArgValues.push(tokens[subIdx + 1])
                subIdx += 2
                continue
            }
            break
        }
        if (token.startsWith('-C') && token.length > 2) {
            const val = token.slice(2)
            gitDirArgs.push('-C', val)
            gitArgValues.push(val)
            subIdx += 1
            continue
        }
        if (token.startsWith('--git-dir=') || token.startsWith('--work-tree=')) {
            gitDirArgs.push(token)
            gitArgValues.push(token.slice(token.indexOf('=') + 1))
            subIdx += 1
            continue
        }
        if ((token === '-c' || token === '--config-env') && subIdx + 1 < tokens.length) {
            if (/^core\.hookspath(?:=|$)/i.test(tokens[subIdx + 1])) bypassesHooks = true
            subIdx += 2
            continue
        }
        if (token.startsWith('-c') && token.length > 2) {
            if (/^core\.hookspath(?:=|$)/i.test(token.slice(2))) bypassesHooks = true
            subIdx += 1
            continue
        }
        if (token.startsWith('--config-env=')) {
            if (/^core\.hookspath(?:=|$)/i.test(token.slice('--config-env='.length))) bypassesHooks = true
            subIdx += 1
            continue
        }
        if (GIT_OPTIONS_WITH_ARG.has(token)) {
            subIdx += 2
            continue
        }
        if (token.startsWith('-')) {
            subIdx += 1
            continue
        }
        break
    }
    return { subcommand: tokens[subIdx], subIdx, gitDirArgs, gitArgValues, bypassesHooks }
}

function parseCdTarget(tokens, startIdx) {
    let idx = startIdx + 1
    let physical = false
    while (idx < tokens.length && /^-[LPe@]+$/.test(tokens[idx])) {
        for (const flag of tokens[idx].slice(1)) {
            if (flag === 'P') physical = true
            else if (flag === 'L') physical = false
        }
        idx += 1
    }
    if (tokens[idx] === '--') idx += 1
    return { target: tokens[idx], physical }
}

function consumeControlKeywords(tokens, scope) {
    let idx = 0
    while (idx < tokens.length) {
        const token = tokens[idx]
        if (CONDITIONAL_OPEN.has(token)) {
            const kind = token === 'while' || token === 'until' || token === 'for' ? 'loop' : token
            scope.controlStack.push({
                kind,
                phase: 'cond',
                entryDir: scope.directory,
                condMutatedCd: false,
                condMutatedEnv: false,
                mutatedCd: false,
                mutatedEnv: false
            })
            if (token === 'for' || token === 'case') return { idx: tokens.length, skipCommand: true }
            idx += 1
            continue
        }
        if (token === 'then' || token === 'do') {
            const top = scope.controlStack.at(-1)
            if (top) top.phase = 'body'
            idx += 1
            continue
        }
        if (token === 'elif' || token === 'else') {
            const top = scope.controlStack.at(-1)
            if (top && top.kind === 'if') {
                top.phase = token === 'elif' ? 'cond' : 'body'
                scope.directory = mergeConditionalUncertain(top.entryDir, top.condMutatedCd, top.condMutatedEnv)
                scope.listStart = scope.directory
                scope.pipelineStart = scope.directory
                resetConditionalState(scope)
            }
            idx += 1
            continue
        }
        if (CONDITIONAL_CLOSE.has(token)) {
            const expected = CONDITIONAL_CLOSE.get(token)
            if (scope.controlStack.at(-1)?.kind === expected) {
                const frame = scope.controlStack.pop()
                if (frame.mutatedCd || frame.mutatedEnv) {
                    recordScopeMutation(
                        scope,
                        mergeConditionalUncertain(frame.entryDir, frame.mutatedCd, frame.mutatedEnv)
                    )
                    scope.listStart = scope.directory
                    scope.pipelineStart = scope.directory
                }
            }
            idx += 1
            continue
        }
        break
    }
    return { idx, skipCommand: false }
}

function* gitCommitInvocations(command, initialCwd) {
    const variables = {}
    for (const name of GIT_PATH_ENV) {
        if (Object.hasOwn(process.env, name)) variables[name] = { value: process.env[name], exported: true }
    }
    const scope = shellScope({
        dir: initialCwd, unresolved: false, unresolvedEnv: false, hasPriorStagingMutation: false,
        functions: new Map(), variables
    })
    const analysis = { initialCwd, active: new Set(), calls: 0 }
    yield* walkShellCommands(splitCommandSegments(command), scope, analysis, 0)
}

function* walkShellCommands(segments, scope, analysis, depth) {
    if (depth > 64) {
        yield { analysisWarning: 'Shell 嵌套过深' }
        return
    }
    for (let segIdx = 0; segIdx < segments.length; segIdx++) {
        const segment = segments[segIdx]
        const nextOp = segments[segIdx + 1]?.operator
        const deterministic = scope.controlStack.length === 0 && scope.conditionalDepth === 0 &&
            !scope.inPipeline && nextOp !== '|' && nextOp !== '&'
        const directory = scope.directory
        if (segment.functionName) {
            const functions = new Map(directory.functions)
            functions.set(segment.functionName, segment)
            scope.directory = { ...directory, functions }
            continue
        }
        if (segment.body) {
            const child = shellScope(directory, scope.inFunction, segment.shared ? scope.localVars : null)
            yield* walkShellCommands(segment.body, child, analysis, depth + 1)
            if (segment.shared) {
                recordScopeMutation(scope, child.directory)
                if (deterministic && child.exited) {
                    scope.exited = true
                    break
                }
                if (deterministic && child.returned && scope.inFunction) {
                    scope.returned = true
                    break
                }
            }
            continue
        }
        if (segment.operator) {
            advanceShellScope(scope, segment.operator)
            continue
        }
        const rawTokens = tokenizeSegment(segment.text)
        const { idx: controlIdx, skipCommand } = consumeControlKeywords(rawTokens, scope)
        if (skipCommand || controlIdx >= rawTokens.length) continue
        const activeDir = scope.directory
        const tokens = controlIdx > 0 ? rawTokens.slice(controlIdx) : rawTokens
        const { idx, executable, assignments, usedEnvCommand, bypassFunctions, variables } =
            parseLeadingCommandPrefix(tokens, activeDir.variables)

        if (!executable) {
            if (assignments.length && !usedEnvCommand) {
                recordScopeMutation(scope, { ...activeDir, variables })
            }
            continue
        }
        if (executable === 'export' || executable === 'unset') {
            recordScopeMutation(scope, {
                ...activeDir,
                variables: updateGitVariables(activeDir.variables, tokens.slice(idx + 1), executable)
            })
            continue
        }
        if (executable === 'local' || executable === 'declare' || executable === 'typeset') {
            const nextVars = updateDeclaredGitVariables(
                activeDir.variables,
                tokens.slice(idx + 1),
                executable === 'local',
                scope
            )
            recordScopeMutation(scope, { ...activeDir, variables: nextVars })
            continue
        }
        const definition = bypassFunctions ? null : activeDir.functions.get(executable)
        if (definition) {
            if (analysis.active.has(definition) || ++analysis.calls > 128) {
                yield { analysisWarning: 'Shell 函数调用超出静态分析范围' }
                continue
            }
            analysis.active.add(definition)
            const child = shellScope({ ...activeDir, variables }, true, new Set())
            yield* walkShellCommands(definition.body, child, analysis, depth + 1)
            analysis.active.delete(definition)
            if (definition.shared) {
                const restored = { ...child.directory.variables }
                const restoreNames = [
                    ...assignments.map((assignment) => SHELL_ASSIGNMENT.exec(assignment)[1]),
                    ...(child.localVars || [])
                ]
                for (const name of restoreNames) {
                    if (Object.hasOwn(activeDir.variables, name)) restored[name] = activeDir.variables[name]
                    else delete restored[name]
                }
                recordScopeMutation(scope, { ...child.directory, variables: restored })
                if (deterministic && child.exited) {
                    scope.exited = true
                    break
                }
            }
            continue
        }
        if (executable === 'cd') {
            const { target, physical } = parseCdTarget(tokens, idx)
            const next = applyCdTarget(target, activeDir.dir, physical)
            const isAbs = path.isAbsolute(target || '') || /^(?:[A-Za-z]:[\\/]|\\\\)/.test(target || '')
            recordScopeMutation(scope, {
                ...activeDir,
                dir: next.dir,
                unresolved: next.unresolved || (activeDir.unresolved && !isAbs)
            })
            continue
        }
        if (executable === 'return') {
            if (deterministic && scope.inFunction) {
                scope.returned = true
                break
            }
            continue
        }
        if (executable === 'exit') {
            if (deterministic) {
                scope.exited = true
                break
            }
            continue
        }
        if (!GIT_EXECUTABLE_REGEX.test(executable)) continue

        const { subcommand, subIdx, gitDirArgs, gitArgValues, bypassesHooks } = parseGitCommand(tokens, idx)
        if ((subcommand === 'add' || subcommand === 'stage' || subcommand === 'rm') &&
            !tokens.slice(subIdx + 1).some(arg => arg === '-n' || arg === '--dry-run')) {
            scope.directory = { ...activeDir, hasPriorStagingMutation: true }
            continue
        }
        if (subcommand === 'commit') {
            const gitEnv = {}
            for (const [name, variable] of Object.entries(variables)) {
                gitEnv[name] = variable.exported ? variable.value : null
            }
            const commitArgs = tokens.slice(subIdx + 1)
            yield {
                gitDirArgs,
                gitEnv,
                unresolvedEnv: Boolean(activeDir.unresolvedEnv) || Object.values(gitEnv).some(isDynamicGitPath),
                unresolvedGitArg: gitArgValues.some(isDynamicGitPath),
                cdDir: activeDir.dir !== analysis.initialCwd ? activeDir.dir : null,
                unresolvedCd: activeDir.unresolved,
                hasPriorStagingMutation: Boolean(activeDir.hasPriorStagingMutation),
                noVerify: hasNoVerifyFlag(commitArgs),
                bypassesHooks,
                message: extractCommitMessage(commitArgs)
            }
        }
    }
}

function extractGitCommitInvocation(command, initialCwd = null) {
    return gitCommitInvocations(command, initialCwd).next().value ?? null
}

function diffPath(value) {
    value = value.split('\t')[0]
    if (value.startsWith('"') && value.endsWith('"')) {
        const escapes = { a: '\x07', b: '\b', t: '\t', n: '\n', v: '\x0b', f: '\f', r: '\r', '"': '"', '\\': '\\' }
        const parts = value.slice(1, -1).match(/\\[0-7]{1,3}|\\.|[^\\]+/g) || []
        value = Buffer.concat(parts.map(part => {
            if (/^\\[0-7]/.test(part)) return Buffer.from([parseInt(part.slice(1), 8)])
            if (part.startsWith('\\')) return Buffer.from(escapes[part[1]] ?? part.slice(1))
            return Buffer.from(part)
        })).toString('utf8')
    }
    return value.startsWith('b/') ? value.slice(2) : value
}

// 只接受完整的测试占位语句。任何额外字段、真实凭据格式或不明确的值仍走原检查。
function isTestPlaceholder(filePath, line) {
    if (!/(?:^|\/)(?:__tests__|tests?)\/|\.(?:test|spec)\.[^/]+$/i.test(filePath)) return false
    return /^\s*token:\s*(['"])token-for-(?:[a-z]{1,16}-){1,6}test\1,?\s*$/.test(line) ||
        /^\s*const secret\s*=\s*(['"])(?:declared|dummy|fake|mock|test)-secret\1;?\s*$/.test(line)
}

// 取当前 worktree 的真实合并状态。只信任与本次 diff 同路径、同完整对象 ID 的上游文件。
function mergeBlobs(git, paths) {
    const blobs = new Map()
    if (!paths.size) return blobs
    try {
        const gitDir = git('rev-parse', '--absolute-git-dir').replace(/\r?\n$/, '')
        const head = fs.readFileSync(path.join(gitDir, 'MERGE_HEAD'), 'utf8').trim()
        if (!/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(head)) return blobs
        const tree = git('--literal-pathspecs', 'ls-tree', '--full-tree', '-z', `${head}^{commit}`, '--', ...paths)
        for (const entry of tree.split('\0')) {
            const match = /^100(?:644|755) blob ([a-f0-9]+)\t([\s\S]+)$/.exec(entry)
            if (match) blobs.set(match[2], match[1])
        }
    } catch {
        // 非合并、元数据不可读或无法取树时保留所有原始检查结果。
        return new Map()
    }
    return blobs
}

function scanPatch(diff, git) {
    const findings = []
    const candidates = new Set()
    let file = ''
    let blob = ''
    let newLine = 0
    let inHunk = false
    for (const line of diff.split('\n')) {
        if (line.startsWith('diff --git ')) {
            file = blob = ''
            inHunk = false
        } else if (!inHunk && line.startsWith('index ')) {
            blob = /^index [a-f0-9]+\.\.([a-f0-9]+)/.exec(line)?.[1] || ''
        } else if (!inHunk && line.startsWith('+++ ')) {
            file = line === '+++ /dev/null' ? '' : diffPath(line.slice(4))
        } else if (/^@@ .* \+(\d+)(?:,\d+)? @@/.test(line)) {
            newLine = Number(line.match(/ \+(\d+)(?:,\d+)? @@/)[1])
            inHunk = true
        } else if (inHunk && file && line.startsWith('+')) {
            const code = line.slice(1)
            const secret = SECRET_PATTERNS.some(pattern => pattern.test(code))
            const debug = DEBUG_PATTERNS.some(pattern => pattern.test(code))
            if (secret || debug) {
                const eligible = !secret || isTestPlaceholder(file, code)
                if (eligible && blob) candidates.add(file)
                findings.push({ file, blob, newLine, secret, debug, eligible })
            }
            newLine += 1
        } else if (inHunk && file && line.startsWith(' ')) {
            newLine += 1
        }
    }

    const inherited = mergeBlobs(git, candidates)
    const warnings = []
    let shouldBlock = false
    let inheritedFixture = false
    for (const { file, blob, newLine, secret, debug, eligible } of findings) {
        if (eligible && inherited.get(file) === blob) {
            if (secret) inheritedFixture = true
            continue
        }
        const displayPath = /[\x00-\x1f]/.test(file) ? JSON.stringify(file) : file
        if (secret) {
            warnings.push(`[Hook] 检测到疑似密钥: ${displayPath}:${newLine}`)
            shouldBlock = true
        }
        if (debug) warnings.push(`[Hook] 检测到调试代码: ${displayPath}:${newLine}`)
    }
    return { warnings, shouldBlock, inheritedFixture }
}

function formatGitError(err) {
    const stderrLine = String(err?.stderr || '').split(/\r?\n/).find(line => line.trim()) || ''
    const fallback = String(err?.code || err?.message || '').split(/\r?\n/)[0]
    return (stderrLine || fallback).replace(/[\x00-\x1f]/g, ' ').trim().slice(0, 120)
}

function scanStagedDiff(commitInvocation, baseCwd) {
    const warnings = []
    if (commitInvocation.unresolvedEnv) {
        warnings.push('[Hook] 无法检查暂存区（Git 环境路径无法静态解析）；本次密钥与调试检查未运行。')
        return { warnings, shouldBlock: false }
    }
    if (commitInvocation.unresolvedGitArg) {
        warnings.push('[Hook] 无法检查暂存区（Git 路径参数无法静态解析）；本次密钥与调试检查未运行。')
        return { warnings, shouldBlock: false }
    }
    if (commitInvocation.unresolvedCd) {
        warnings.push('[Hook] 无法检查暂存区（cd 目标无法静态解析）；本次密钥与调试检查未运行。')
        return { warnings, shouldBlock: false }
    }

    try {
        const { execFileSync } = require('child_process')
        const effectiveCwd = commitInvocation.cdDir || baseCwd
        const env = { ...process.env }
        for (const [name, value] of Object.entries(commitInvocation.gitEnv)) {
            if (value === null) delete env[name]
            else env[name] = value
        }
        const git = (...args) => execFileSync('git', [...commitInvocation.gitDirArgs, ...args], {
            env,
            encoding: 'utf8',
            stdio: ['ignore', 'pipe', 'pipe'],
            timeout: 10000,
            maxBuffer: 16 * 1024 * 1024,
            ...(effectiveCwd ? { cwd: effectiveCwd } : {})
        })

        const diff = git(
            '-c', 'core.quotePath=false', '-c', 'diff.noprefix=false', '-c', 'diff.relative=false',
            'diff', '--cached', '--full-index', '--unified=0', '--no-color', '--no-ext-diff', '--no-textconv',
            '--src-prefix=a/', '--dst-prefix=b/'
        )
        return scanPatch(diff, git)
    } catch (err) {
        if (err.code === 'ENOBUFS' || err.code === 'ETIMEDOUT') {
            warnings.push(`[Hook] 无法检查暂存区（${err.code}），差异过大或扫描超时，未完成密钥检查。`)
            return { warnings, shouldBlock: true, incomplete: true }
        }
        const detail = formatGitError(err)
        warnings.push(
            detail
                ? `[Hook] 无法检查暂存区（${detail}）；本次密钥与调试检查未运行。`
                : '[Hook] 无法检查暂存区；本次密钥与调试检查未运行。'
        )
    }

    return { warnings, shouldBlock: false }
}

/**
 * Hook 入口 - 支持 run-with-flags.js 直接调用
 * @param {string} raw - stdin 原始 JSON
 * @param {object} [options]
 * @param {string} [options.cwd] - 显式工作目录
 * @returns {{ exitCode: number, stderr?: string }}
 */
function run(raw, options = {}) {
    let input
    try {
        input = JSON.parse(raw)
    } catch {
        return { exitCode: 0 }
    }

    const cwd = options?.cwd || input?.cwd
    const baseCwd = typeof cwd === 'string' && cwd ? cwd : process.cwd()
    const command = input?.tool_input?.command
    if (typeof command !== 'string') return { exitCode: 0 }

    const warnings = []
    let shouldBlock = false
    let warnedStaging = false
    let incomplete = false
    let hookBypassed = false
    let secretBlocked = false
    const scanCache = new Map()

    for (const commitInvocation of gitCommitInvocations(command, baseCwd)) {
        if (commitInvocation.analysisWarning) {
            warnings.push(`[Hook] 无法检查暂存区（${commitInvocation.analysisWarning}）。`)
            continue
        }
        if (commitInvocation.noVerify || commitInvocation.bypassesHooks) {
            const via = [
                commitInvocation.noVerify ? '--no-verify / -n' : '',
                commitInvocation.bypassesHooks ? 'core.hooksPath' : ''
            ].filter(Boolean).join(' / ')
            warnings.push(`[Hook] 禁止通过 ${via} 绕过 Git Hook；请移除相关参数后重试。`)
            shouldBlock = true
            hookBypassed = true
        }
        if (commitInvocation.message !== null && !COMMIT_MSG_REGEX.test(commitInvocation.message)) {
            warnings.push(
                `[Hook] Commit message 格式不符合规范: "${commitInvocation.message}"\n` +
                '[Hook] 格式: <type>(<scope>): <description>\n' +
                '[Hook] type: feat|fix|docs|style|refactor|perf|test|chore'
            )
        }
        if (commitInvocation.hasPriorStagingMutation && !warnedStaging) {
            warnings.push('[Hook] 命令包含暂存操作（git add/stage/rm），PreToolUse 仅检查执行前的已暂存区。')
            warnedStaging = true
        }

        const cacheKey = JSON.stringify([
            commitInvocation.cdDir || baseCwd,
            commitInvocation.gitDirArgs,
            commitInvocation.gitEnv,
            commitInvocation.unresolvedEnv,
            commitInvocation.unresolvedGitArg,
            commitInvocation.unresolvedCd
        ])
        let scan = scanCache.get(cacheKey)
        if (!scan) {
            scan = scanStagedDiff(commitInvocation, baseCwd)
            scanCache.set(cacheKey, scan)
            warnings.push(...scan.warnings)
        }
        if (scan.shouldBlock) {
            shouldBlock = true
            if (scan.incomplete) incomplete = true
            else secretBlocked = true
        }
        if (scan.inheritedFixture && !isStandaloneIndexCommit(command)) {
            warnings.push('[Hook] 合并检查只验证了当前暂存区，请先单独暂存，再单独执行 git commit --no-edit 或 git commit -m 加静态消息。')
            shouldBlock = incomplete = true
        }
    }

    if (warnings.length === 0) return { exitCode: 0 }
    const stderr = warnings.join('\n') + '\n'
    if (shouldBlock) {
        const reasons = []
        if (hookBypassed) reasons.push('移除 --no-verify/-n 或 core.hooksPath 覆盖')
        if (secretBlocked) reasons.push('移除密钥')
        if (incomplete) reasons.push('完整检查暂存区')
        return { exitCode: 2, stderr: stderr + `[Hook] 提交被阻止: 请${reasons.join('并')}后重试\n` }
    }
    return { exitCode: 0, stderr }
}

module.exports = { run, diffPath, extractGitCommitInvocation }

if (require.main === module) {
    let data = ''
    process.stdin.setEncoding('utf8')
    process.stdin.on('data', chunk => { data += chunk })
    process.stdin.on('end', () => {
        const result = run(data)
        if (result.stderr) process.stderr.write(result.stderr)
        if (result.stdout) process.stdout.write(result.stdout)
        process.exit(result.exitCode || 0)
    })
}
