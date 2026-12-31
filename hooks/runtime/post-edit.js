#!/usr/bin/env node
'use strict'

const { isHookEnabled } = require('./hook-flags')
const { exceptionWarning, isAcceptanceScratchPath, runCli, supportsCatchCheck } = require('../check-edited-file')

// Keep patch hunks separate. Joining unrelated context can fabricate an empty handler.
function* patchEdits(command) {
    if (typeof command !== 'string') return
    const lines = command.trim().split(/\r?\n/)
    if (lines.shift() !== '*** Begin Patch' || lines.pop() !== '*** End Patch') return
    let eligible = false
    let before = []
    let after = []
    for (const line of lines) {
        if (line.startsWith('*** ') || line.startsWith('@@')) {
            if (after.length) yield { before: before.join('\n'), after: after.join('\n'), ambiguous: true }
            before = []
            after = []
            if (line.startsWith('*** ')) {
                const header = /^\*\*\* (?:Add File|Update File|Move to): (.+)$/.exec(line)
                const target = header?.[1].trim()
                eligible = supportsCatchCheck(target) && !isAcceptanceScratchPath(target)
            }
        } else if (eligible) {
            if (line.startsWith(' ') || line.startsWith('-')) before.push(line.slice(1))
            if (line.startsWith(' ') || line.startsWith('+')) after.push(line.slice(1))
        }
    }
    if (after.length) yield { before: before.join('\n'), after: after.join('\n'), ambiguous: true }
}

function* antigravityEdits({ toolCall, error }) {
    const args = toolCall?.args
    const filePath = args?.Path ?? args?.TargetFile
    if (error || !supportsCatchCheck(filePath) || isAcceptanceScratchPath(filePath)) return
    switch (toolCall.name) {
        case 'write_file':
        case 'write_to_file': {
            const after = args.Content ?? args.CodeContent
            if (typeof after === 'string') yield { before: '', after, ambiguous: !!args.Append }
            break
        }
        case 'edit_file':
        case 'replace_file_content':
        case 'multi_replace_file_content': {
            const edits = toolCall.name === 'multi_replace_file_content'
                ? args.ReplacementChunks
                : toolCall.name === 'edit_file' && Array.isArray(args?.Edits)
                    ? args.Edits
                    : [args]
            if (!Array.isArray(edits)) return
            for (const edit of edits) {
                const before = edit?.Target ?? edit?.TargetContent
                const after = edit?.Replacement ?? edit?.ReplacementContent
                if (typeof before === 'string' && typeof after === 'string') yield { before, after, ambiguous: true }
            }
        }
    }
}

function run(raw, host) {
    const ag = host === 'antigravity'
    const quiet = { exitCode: 0, stdout: ag ? '{}' : '' }
    if (!isHookEnabled('post:edit:quality') || !isHookEnabled('post:edit:exception-handling')) return quiet
    let payload
    try {
        payload = JSON.parse(raw)
    } catch (error) {
        if (error instanceof SyntaxError) return quiet
        throw error
    }
    if (!payload || (payload.hookEventName ?? payload.hook_event_name ?? 'PostToolUse') !== 'PostToolUse') return quiet
    if (!ag && (host !== 'codex' || payload.tool_name !== 'apply_patch')) return quiet
    const pairs = ag ? antigravityEdits(payload) : patchEdits(payload.tool_input?.command)
    const message = exceptionWarning({ pairs })
    if (!message) return quiet

    const result = { ...quiet, stderr: '[Hook] ' + message + '\n' }
    if (ag) {
        // Older clients omit result. Never replace a tool result we cannot preserve.
        if (typeof payload.result === 'string') {
            result.stdout = JSON.stringify({ overwriteResult: payload.result + '\n[Hook] ' + message })
        }
    } else {
        result.stdout = JSON.stringify({ hookSpecificOutput: { hookEventName: 'PostToolUse', additionalContext: message } })
    }
    return result
}

function main(host) {
    runCli(raw => run(raw, host))
}

module.exports = { main, run }
if (require.main === module) main(process.argv[2])
