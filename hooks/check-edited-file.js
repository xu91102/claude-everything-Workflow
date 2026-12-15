#!/usr/bin/env node
'use strict'

const fs = require('node:fs')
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
    { label: 'debugger 调试残留', pattern: /^\s*debugger\b/m },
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

function countNewlines(text) {
    return text.split('\n').length - 1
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

function sizeWarnings(filePath, content) {
    const messages = []
    const lineLimitMessage = fileLineLimitMessage(filePath, content)
    if (lineLimitMessage) messages.push(lineLimitMessage)

    const longLineNumbers = []
    content.split(/\r?\n/).forEach((line, index) => {
        if (line.length > MAX_LINE_LENGTH && longLineNumbers.length < 3) {
            longLineNumbers.push(index + 1)
        }
    })
    if (longLineNumbers.length > 0) {
        messages.push(
            `存在超过 ${MAX_LINE_LENGTH} 字符的行（如第 ${longLineNumbers.join('、')} 行），请换行或提取。`
        )
    }

    return messages
}

function extractAddedLines(oldStr, newNorm) {
    if (newNorm === '') return []
    const oldCounts = new Map()
    if (typeof oldStr === 'string') {
        for (const line of normalizeNewlines(oldStr).split('\n')) {
            oldCounts.set(line, (oldCounts.get(line) || 0) + 1)
        }
    }
    const added = []
    newNorm.split('\n').forEach((line, offset) => {
        const remaining = oldCounts.get(line) || 0
        if (remaining > 0) {
            oldCounts.set(line, remaining - 1)
        } else {
            added.push({ line, offset })
        }
    })
    return added
}

function extractEditSpecs(toolInput) {
    if (Array.isArray(toolInput?.edits)) {
        const valid = toolInput.edits.every(
            edit => edit && typeof edit === 'object' &&
                typeof edit.new_string === 'string' &&
                (edit.old_string === undefined || typeof edit.old_string === 'string')
        )
        if (!valid) return null
        return toolInput.edits.map(edit => ({
            oldStr: edit.old_string,
            newStr: edit.new_string
        }))
    }
    if (typeof toolInput?.new_string === 'string') {
        if (toolInput.old_string !== undefined && typeof toolInput.old_string !== 'string') {
            return null
        }
        return [{ oldStr: toolInput.old_string, newStr: toolInput.new_string }]
    }
    return null
}

function findUniqueStartLine(normalizedContent, newNorm) {
    if (!newNorm) return null
    const firstIdx = normalizedContent.indexOf(newNorm)
    if (firstIdx === -1 || normalizedContent.indexOf(newNorm, firstIdx + 1) !== -1) {
        return null
    }
    return normalizedContent.slice(0, firstIdx).split('\n').length
}

function collectDeltaChecks(edits, normalizedContent) {
    const addedLines = []
    const longLineSet = new Set()
    let hasLongLine = false
    let netAddedLines = 0

    for (const { oldStr, newStr } of edits) {
        const newNorm = normalizeNewlines(newStr)
        netAddedLines += typeof oldStr === 'string'
            ? countNewlines(newNorm) - countNewlines(normalizeNewlines(oldStr))
            : (newNorm === '' ? 0 : newNorm.split('\n').length)

        const startLine = findUniqueStartLine(normalizedContent, newNorm)
        for (const { line, offset } of extractAddedLines(oldStr, newNorm)) {
            addedLines.push(line)
            if (line.length > MAX_LINE_LENGTH) {
                hasLongLine = true
                if (startLine !== null && longLineSet.size < 3) {
                    longLineSet.add(startLine + offset)
                }
            }
        }
    }

    return {
        addedLines,
        longLineNumbers: [...longLineSet],
        hasLongLine,
        netAddedLines
    }
}

function deltaSizeWarnings(filePath, content, delta) {
    const messages = []
    if (delta.netAddedLines > 0) {
        const lineLimitMessage = fileLineLimitMessage(filePath, content)
        if (lineLimitMessage) messages.push(lineLimitMessage)
    }
    if (delta.longLineNumbers.length > 0) {
        messages.push(
            `存在超过 ${MAX_LINE_LENGTH} 字符的行（如第 ${delta.longLineNumbers.join('、')} 行），请换行或提取。`
        )
    } else if (delta.hasLongLine) {
        messages.push(`本次改动存在超过 ${MAX_LINE_LENGTH} 字符的行，请换行或提取。`)
    }
    return messages
}

function collectPatternWarning(filePath, ext, text) {
    if (!text) return null
    const hits = FORBIDDEN_PATTERNS
        .filter(rule => (!rule.label.includes('any') || TS_EXTENSIONS.has(ext)) && rule.pattern.test(text))
        .map(rule => rule.label)
    if (!hits.length) return null
    return `[Hook] 警告: ${filePath} 含禁止模式: ${hits.join('、')}，请按 rules/02-implementation.md 处理`
}

function checkEditedFile(raw, patterns, size) {
    let toolInput
    try {
        toolInput = JSON.parse(raw)?.tool_input
    } catch {
        return { exitCode: 0 }
    }
    const filePath = toolInput?.file_path
    if (typeof filePath !== 'string') return { exitCode: 0 }

    const ext = getExtension(filePath)
    const checkPatterns = patterns && ext && !/^\.(md|json|txt)$/.test(ext)
    const checkSize = size && CODE_EXTENSIONS.has(ext)
    if (!checkPatterns && !checkSize) return { exitCode: 0 }

    let content
    try {
        content = fs.readFileSync(filePath, 'utf8')
    } catch {
        return { exitCode: 0 }
    }

    const edits = extractEditSpecs(toolInput)
    const delta = edits ? collectDeltaChecks(edits, normalizeNewlines(content)) : null
    const patternText = delta ? delta.addedLines.join('\n') : content
    const warnings = []

    if (checkPatterns) {
        const patternWarning = collectPatternWarning(filePath, ext, patternText)
        if (patternWarning) warnings.push(patternWarning)
    }
    if (checkSize) {
        const messages = delta
            ? deltaSizeWarnings(filePath, content, delta)
            : sizeWarnings(filePath, content)
        if (messages.length) warnings.push(`[Hook] ${filePath}: ${messages.join(' ')}`)
    }
    return warnings.length ? { exitCode: 0, stderr: warnings.join('\n') + '\n' } : { exitCode: 0 }
}

function isSubHookEnabled(hookId) {
    // Allow ECC_DISABLED_HOOKS per sub-check without overriding the profile set on post:edit:quality.
    return isHookEnabled(hookId, { profiles: 'minimal,standard,strict' })
}

function run(raw) {
    return checkEditedFile(
        raw,
        isSubHookEnabled('post:edit:console-log'),
        isSubHookEnabled('post:edit:code-size')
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
        process.exit(result.exitCode || 0)
    })
    process.stdin.on('error', () => process.exit(0))
}

module.exports = { run, checkEditedFile, runCli }
if (require.main === module) runCli(run)
