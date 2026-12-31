#!/usr/bin/env node
'use strict'

const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { isHookEnabled } = require('./runtime/hook-flags')

const CODE_TARGET_LINES = 800
const TEST_MAX_LINES = 1000
const MAX_LINE_LENGTH = 120
const MAX_STDIN_BYTES = 1024 * 1024
const CODE_EXTENSIONS = new Set([
    '.c', '.cc', '.cpp', '.cs', '.css', '.go', '.h', '.hpp',
    '.html', '.java', '.js', '.jsx', '.kt', '.lua', '.mjs', '.php',
    '.py', '.rb', '.rs', '.sh', '.swift', '.ts', '.tsx', '.vue'
])
const TS_EXTENSIONS = new Set(['.ts', '.tsx', '.mts', '.cts'])
const FORBIDDEN_PATTERNS = [
    { label: 'console.log 调试残留', pattern: /\bconsole\.log\s*\(/ },
    { label: 'debugger 调试残留', pattern: /^[^\S\n]*debugger\b/m },
    { label: '@ts-ignore', pattern: /@ts-ignore/ },
    { label: '@ts-nocheck', pattern: /@ts-nocheck/ },
    { label: 'any 类型（: any）', pattern: /:\s*any\b/ },
    { label: 'any 断言（as any）', pattern: /\bas\s+any\b/ }
]

function getExtension(filePath) {
    const match = filePath.match(/(\.[^.\\/]+)$/)
    return match ? match[1].toLowerCase() : ''
}

function isTestFile(filePath) {
    return /(^|[\\/])__tests__([\\/]|$)/.test(filePath) ||
        /\.(test|spec)\.[^.\\/]+$/.test(filePath)
}

function countLines(content) {
    if (content.length === 0) return 0
    const lines = content.split(/\r?\n/)
    return content.endsWith('\n') ? lines.length - 1 : lines.length
}

function normalizeNewlines(text) {
    return text.replace(/\r\n/g, '\n')
}

function fileLineLimitMessage(filePath, content) {
    const testFile = isTestFile(filePath)
    const lineThreshold = testFile ? TEST_MAX_LINES : CODE_TARGET_LINES
    const lineCount = countLines(content)
    if (lineCount <= lineThreshold) return null
    return testFile
        ? `测试文件超过 ${lineThreshold} 行上限 (${lineCount} 行)，请拆分测试场景。`
        : `代码文件超过约 ${lineThreshold} 行的参考值 (${lineCount} 行)，请评估是否按职责拆分。`
}

function extractEditSpecs(toolInput) {
    const edits = toolInput.edits ?? [toolInput]
    if (!Array.isArray(edits) || !edits.every(edit =>
        typeof edit?.new_string === 'string' &&
        (edit.old_string === undefined || typeof edit.old_string === 'string')
    )) return null

    return edits.map(edit => ({
        before: normalizeNewlines(edit.old_string ?? ''),
        after: normalizeNewlines(edit.new_string),
        missingOld: edit.old_string === undefined
    }))
}

// Undo in reverse order so overlapping edits never expose their intermediate text.
function comparisonFor(toolInput, original, content) {
    const edits = extractEditSpecs(toolInput)
    if (!edits) return { pairs: [{ before: '', after: content }], grew: true }
    if (!edits.length) return { pairs: [], grew: false }

    const pairs = []
    let before = content
    let growth = 0
    if (typeof original === 'string') {
        before = normalizeNewlines(original)
    } else {
        for (const edit of edits.reverse()) {
            const { after, missingOld } = edit
            const pos = before.indexOf(after)
            if (after && pos >= 0 && before.indexOf(after, pos + 1) === -1) {
                before = before.slice(0, pos) + edit.before + before.slice(pos + after.length)
                continue
            }
            // An ambiguous edit must not discard other, uniquely locatable edits.
            // Keep surviving fragments separate and never guess their line numbers.
            if (after && (content.includes(after) || (missingOld && edits.length === 1))) {
                pairs.push({ ...edit, ambiguous: true })
            }
            growth += after.split('\n').length - edit.before.split('\n').length
            if (missingOld && after) growth++
        }
    }
    if (before !== content) pairs.push({ before, after: content })
    return { pairs, grew: countLines(content) - countLines(before) + growth > 0 }
}

// Match on intact text, including any real line breaks inside a pattern.
function* matchingLines(text, pattern) {
    const regex = new RegExp(pattern.source, pattern.flags + 'g')
    let lastEnd = -1
    for (const match of text.matchAll(regex)) {
        if (match.index + match[0].length <= lastEnd) continue
        const start = text.lastIndexOf('\n', match.index - 1) + 1
        const end = text.indexOf('\n', match.index + match[0].length)
        lastEnd = end < 0 ? text.length : end
        yield { line: text.slice(start, lastEnd) }
    }
}

function* longLines(text) {
    const lines = text.split('\n')
    for (let index = 0; index < lines.length; index++) {
        if (lines[index].length > MAX_LINE_LENGTH) yield { line: lines[index], number: index + 1 }
    }
}

// One unchanged occurrence must not hide a newly added duplicate.
function* addedHits({ pairs }, scan) {
    for (const { before, after, ambiguous } of pairs) {
        const counts = new Map()
        for (const { line } of scan(before)) counts.set(line, (counts.get(line) || 0) + 1)
        for (const hit of scan(after)) {
            const remaining = counts.get(hit.line) || 0
            if (remaining) counts.set(hit.line, remaining - 1)
            else yield { ...hit, ambiguous: ambiguous || counts.has(hit.line) }
        }
    }
}

function sizeWarnings(filePath, content, comparison) {
    const messages = []
    if (comparison.grew) {
        const message = fileLineLimitMessage(filePath, content)
        if (message) messages.push(message)
    }
    const numbers = []
    for (const hit of addedHits(comparison, longLines)) {
        if (hit.ambiguous) {
            messages.push(`本次改动存在超过 ${MAX_LINE_LENGTH} 字符的行，请换行或提取。`)
            return messages
        }
        numbers.push(hit.number)
        if (numbers.length === 3) break
    }
    if (numbers.length) {
        messages.push(`存在超过 ${MAX_LINE_LENGTH} 字符的行（如第 ${numbers.join('、')} 行），请换行或提取。`)
    }
    return messages
}

function collectPatternWarning(filePath, ext, comparison) {
    const hits = FORBIDDEN_PATTERNS
        .filter(rule => !rule.label.includes('any') || TS_EXTENSIONS.has(ext))
        .filter(rule => !addedHits(comparison, text => matchingLines(text, rule.pattern)).next().done)
        .map(rule => rule.label)
    if (!hits.length) return null
    return `[Hook] 警告: ${filePath} 含禁止模式: ${hits.join('、')}，请按 rules/02-implementation.md 处理`
}

// Keep the hook dependency-free for plugin installs. Mask examples but preserve line breaks.
const NON_CODE = /\/\/[^\n]*|\/\*[\s\S]*?\*\/|"(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*'|`(?:\\[\s\S]|[^`\\])*`/g
const FALLBACK = /true|false|null|undefined|\[\s*\]/
const EMPTY_OR_RETURN = String.raw`\{(?:\s*return\b(?:\s*(?:${FALLBACK.source}))?)?[\s;]*\}`
const CALLBACK = /(?:async\s*)?(?:function(?:\s+[\w$]+)?\s*\([^()]*\)|(?:[\w$]+|\([^()]*\))\s*=>)/
const HANDLER = new RegExp([
    String.raw`(?:^|\})\s*catch\b(?:\s*\([^()]+\))?\s*${EMPTY_OR_RETURN}`,
    String.raw`\.\s*catch\s*\(\s*${CALLBACK.source}\s*(?:${EMPTY_OR_RETURN}|(?:${FALLBACK.source})\s*\))`
].join('|'), 'g')

// A closing brace can also end the method before a method named catch.
// Partial hunks may omit the opening try, so only exclude a recognizable method.
function precedingBlock(code, close) {
    if (code[close] !== '}') return ''
    let depth = 1
    const limit = Math.max(0, close - 4096)
    for (let i = close - 1; i >= limit; i--) {
        if (code[i] === '}') depth++
        if (code[i] === '{') depth--
        if (depth) continue
        const head = code.slice(limit, i).trimEnd()
        if (head.endsWith(')')) return null
        return code.slice(i, close)
    }
    return ''
}

function* suspiciousCatches(text) {
    if (!text.includes('catch')) return
    const code = text.replace(NON_CODE, token =>
        (token.startsWith('/') ? ' ' : '#') + token.replace(/[^\n]/g, ''))
    let number = 1
    let offset = 0
    for (const match of code.matchAll(HANDLER)) {
        const block = precedingBlock(code, match.index)
        if (block === null) continue
        const keyword = match[0].indexOf('catch')
        const start = match.index + keyword
        number += code.slice(offset, start).split('\n').length - 1
        offset = start
        yield { line: block + match[0].slice(keyword), number }
    }
}

function exceptionWarning(comparison) {
    const hit = addedHits(comparison, suspiciousCatches).next().value
    if (!hit) return null
    const where = hit.ambiguous ? '本次编辑' : `第 ${hit.number} 行`
    return `${where} catch 疑似吞错。异常应明确恢复、按契约降级、返回失败或向上抛出。`
}

function supportsCatchCheck(filePath) {
    return typeof filePath === 'string' && /^\.(?:[cm]?[jt]s|[jt]sx)$/.test(getExtension(filePath))
}

function isAcceptanceScratchPath(filePath) {
    if (typeof filePath !== 'string' || !filePath) return false
    const posix = path.posix.normalize(filePath.replace(/\\/g, '/'))
    if (!/(^|\/)(?:tmp|\.tmp)\/acceptance(\/|$)/i.test(posix)) return false
    const osTmp = path.posix.normalize(os.tmpdir().replace(/\\/g, '/')).replace(/\/+$/, '')
    if (osTmp && (posix === osTmp || posix.toLowerCase().startsWith(osTmp.toLowerCase() + '/'))) {
        return false
    }
    const sysTempRoot =
        /^(?:\/(?:private\/|var\/)?tmp|[a-z]:\/(?:windows\/)?tmp|[a-z]:\/users\/[^/]+\/appdata\/local\/temp|\/var\/folders\/[^/]+\/[^/]+\/t)\//i
    if (sysTempRoot.test(posix)) return false
    return true
}

function checkEditedFile(raw, patterns, size, exceptions = false) {
    let payload
    try {
        payload = JSON.parse(raw)
    } catch {
        return { exitCode: 0 }
    }
    const toolInput = payload?.tool_input
    const filePath = toolInput?.file_path
    if (typeof filePath !== 'string') return { exitCode: 0 }

    const ext = getExtension(filePath)
    const checkPatterns = patterns && ext && !/^\.(md|json|txt)$/.test(ext)
    const checkSize = size && CODE_EXTENSIONS.has(ext)
    const checkExceptions = exceptions && supportsCatchCheck(filePath) && !isAcceptanceScratchPath(filePath)
    if (!checkPatterns && !checkSize && !checkExceptions) return { exitCode: 0 }

    let content
    try {
        content = normalizeNewlines(fs.readFileSync(filePath, 'utf8'))
    } catch {
        return { exitCode: 0 }
    }

    const comparison = comparisonFor(toolInput, payload.tool_response?.originalFile, content)
    const warnings = []

    if (checkPatterns) {
        const patternWarning = collectPatternWarning(filePath, ext, comparison)
        if (patternWarning) warnings.push(patternWarning)
    }
    if (checkSize) {
        const messages = sizeWarnings(filePath, content, comparison)
        if (messages.length) warnings.push(`[Hook] ${filePath}: ${messages.join(' ')}`)
    }
    const result = { exitCode: 0 }
    if (checkExceptions) {
        const message = exceptionWarning(comparison)
        if (message) {
            warnings.push(`[Hook] ${filePath}: ${message}`)
            result.stdout = JSON.stringify({
                hookSpecificOutput: { hookEventName: 'PostToolUse', additionalContext: message }
            })
        }
    }
    if (warnings.length) result.stderr = warnings.join('\n') + '\n'
    return result
}

function isSubHookEnabled(hookId) {
    // Allow ECC_DISABLED_HOOKS per sub-check without overriding the profile set on post:edit:quality.
    return isHookEnabled(hookId, { profiles: 'minimal,standard,strict' })
}

function run(raw) {
    return checkEditedFile(
        raw,
        isSubHookEnabled('post:edit:console-log'),
        isSubHookEnabled('post:edit:code-size'),
        isSubHookEnabled('post:edit:exception-handling')
    )
}

function runCli(check) {
    let raw = ''
    process.stdin.setEncoding('utf8')
    process.stdin.on('data', chunk => {
        if (raw.length < MAX_STDIN_BYTES) raw += chunk.slice(0, MAX_STDIN_BYTES - raw.length)
    })
    process.stdin.on('end', () => {
        const result = check(raw)
        if (result.stderr) process.stderr.write(result.stderr)
        if (result.stdout) process.stdout.write(result.stdout)
        process.exitCode = result.exitCode || 0
    })
    process.stdin.on('error', () => process.exit(0))
}

module.exports = { run, checkEditedFile, runCli, exceptionWarning, supportsCatchCheck, isAcceptanceScratchPath }
if (require.main === module) runCli(run)
