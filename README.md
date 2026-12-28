# Claude Everything Workflow

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![CI](https://github.com/xu91102/claude-everything-Workflow/actions/workflows/ci.yml/badge.svg)](https://github.com/xu91102/claude-everything-Workflow/actions/workflows/ci.yml)

**A reusable engineering workflow for Claude Code and Codex.**

**English** · [简体中文](README.zh-CN.md)

Give your coding agent a consistent way to investigate problems, implement changes, review work, and report what was actually verified. Claude Everything Workflow (CEW) packages rules, task-specific skills, and supporting scripts into an installable agent harness—the instructions and tools around your agent.

CEW works with your existing projects and model. It does not provide a model or replace Claude Code or Codex. The README is available in English and Chinese; most bundled workflow instructions are currently written in Chinese.

[Install](#installation) · [How it works](#how-it-works) · [Design principles](#design-principles) · [Documentation](#documentation)

## What it helps you do

| Task | What CEW adds |
| --- | --- |
| Deliver a change | A path from a clear request to implementation, review, and verification. |
| Investigate a bug | Call-chain tracing, testable hypotheses, targeted experiments, and evidence-based root-cause reports. |
| Review code | Review against a fixed baseline and agreed scope, with depth matched to risk. |
| Handle larger work | Specification, dependent tickets, isolated parallel work, and handoff tools when needed. |
| Keep context focused | Small entry points and references loaded for the relevant task. |
| Report progress honestly | Separate claims for diagnosis, fixes, tests, CI, and release status. |

## Installation

**Claude Code and Codex plugins are also supported**, with GitHub marketplace installation and updates. The npm installer remains available. See [plugin installation and updates (Chinese)](docs/plugins.md).

### Requirements

- Claude Code, Codex, and/or Antigravity, already installed and configured.
- Node.js **18+** and npm/npx.
- macOS/Linux: Bash and `rsync` (`rsync` is required for Claude Code / Codex installs). Windows: PowerShell; Git Bash/WSL can use the shell installer if Bash and `rsync` are available.

### Install from npm

Preview the changes, then install (Claude Code + Codex, and auto-syncs Antigravity if `~/.gemini` already exists):

```sh
npx claude-everything-workflow install --dry-run
npx claude-everything-workflow install
```

To install for only one host (use `--antigravity-only` when installing Antigravity on a machine without `~/.gemini`):

```sh
npx claude-everything-workflow install --claude-only
npx claude-everything-workflow install --codex-only
npx claude-everything-workflow install --antigravity-only
```

### Install from source

```sh
git clone https://github.com/xu91102/claude-everything-Workflow.git
cd claude-everything-Workflow
npm install --ignore-scripts --no-package-lock
node bin/claude-everything-workflow.js install --dry-run
node bin/claude-everything-workflow.js install
```

The CLI selects the shell or PowerShell installer for your platform. The same `--claude-only`, `--codex-only`, and `--antigravity-only` options apply. The npm command uses the published package; the source command uses your checkout.

### What changes on your machine

| Host | Destination | Integration |
| --- | --- | --- |
| Claude Code | `~/.claude/` | Shared workflow files, `CLAUDE.md` bootstrap, rules, and merged hook settings. |
| Codex | `~/.codex/` | Shared workflow files, `AGENTS.md`, and a JS/TS exception check merged into `hooks.json`. Review and trust the hook in `/hooks`. |
| Antigravity (Gemini) | `~/.gemini/config/plugins/claude-everything-workflow/` | Native plugin (`plugin.json`, `hooks.json` & `hooks/`, `rules/AGENTS.md`, on-demand `references/rules/`, `skills/`, `scripts/learning/`). |

Installation updates user-level files and can affect multiple projects. Changed top-level configuration files are backed up; matching files inside shared directories are synchronized from the repository. Unknown files are generally retained, while known retired files are removed by an explicit cleanup list. Back up any personal edits to shared files before upgrading. Use the installer instead of copying the entire `rules/` directory: it handles the different rule locations used by each host.

The Codex installer preserves edits to `~/.codex/rules/02-implementation.md`, and the Antigravity installer uses the same three-way Git merge mechanism for `~/.gemini/config/plugins/claude-everything-workflow/references/rules/02-implementation.md`. On the first upgrade it records the packaged rule as a baseline. Later upgrades use Git to merge independent changes. If a merge conflicts or Git is unavailable, the personal rule stays active and the installer prints the incoming copy’s location and manual merge instructions.

For Antigravity, only `rules/AGENTS.md` stays in the auto-loaded plugin `rules/` folder while all detailed rules live under `references/rules/` for on-demand loading. Default `install` syncs Antigravity only when a non-symlink `~/.gemini` directory already exists; pass `--antigravity-only` to install it explicitly. If a legacy `~/.gemini/AGENTS.md` exists, the installer leaves it untouched and prints a notice so you can review or remove it manually.

A fresh Claude Code installation puts CEW’s base, Git and security rules in `~/.claude/rules/`. Other CEW rules are available on demand under `~/.claude/references/rules/`. On upgrade, personally edited copies of the three newly migrated rules stay active. Obsolete rules left by older releases can also still load.

### Upgrading from retired slash commands

The `commands/` directory is retired. When upgrading, the installers automatically remove the packaged slash-command files while preserving your personal files and symlinked directories. In Claude Code, invoking the removed slash commands returns command-not-found; describe your request in natural language or select the corresponding skill instead:

| Retired command | Current entry |
| --- | --- |
| `/pr` | `pr` skill (`skills/pr/SKILL.md`) |
| `/verify` | Pre-PR quality gate in `rules/common/testing.md` |
| `/code-review` | `code-review` skill (`skills/code-review/SKILL.md`) |
| `/to-spec` | `spec-gate` skill (`skills/spec-gate/SKILL.md`) |
| `/learn` | `continuous-learning-v2` skill (`skills/continuous-learning-v2/SKILL.md`) |

On Antigravity, reusable learning outputs are stored under `references/skills/learn/<category>/` instead of top-level `skills/learn/`; upgrading preserves any existing personal learning files under the old `skills/learn/` path.

### Browser verification (optional)

Interactive checks that need your existing login can reuse the running Chrome instead of opening a new browser. Claude Code plugin installs register the `chrome-devtools` MCP from the repository's `.mcp.json`; npm installs add it manually:

```sh
# Claude Code
claude mcp add -s user chrome-devtools -- \
  npx -y chrome-devtools-mcp@latest --autoConnect \
    --no-usage-statistics --no-performance-crux

# Codex
codex mcp add chrome-devtools -- \
  npx -y chrome-devtools-mcp@latest --autoConnect \
    --no-usage-statistics --no-performance-crux
```

Requires Node.js 20.19+, Chrome 144+, and remote debugging enabled at `chrome://inspect/#remote-debugging`. If a `chrome-devtools` server already exists, add `--autoConnect` to it; without it the server opens a new browser instead of reusing the running Chrome. The agent lists open pages and selects the tab matching the project URL. Repeatable `npx playwright test` runs still use their own browser and should prepare login state with `storageState`.

## How it works

Once the host loads the [CEW entry point](AGENTS.md), rules and skills, describe the outcome you want. The [router](skills/using-superpowers/SKILL.md) looks at outcomes and dependencies. Questions stay read-only.

| Example request | Default behavior |
| --- | --- |
| “Fix due dates. Keep leap days and clearing a date working.” | Keep one behavior together across entry points and tests. For low-risk fixes, go straight to the relevant symbols, callers and tests. Reproduce the failure, fix it and check normal behavior and side effects. Load further guidance as the scope expands. |
| “Fix due dates and the startup argument parser.” | One implementer handles several local fixes and verifies each outcome, even if spare worktrees are available. |
| “Deliver imports and audit reports in stages.” | Split work that requires staged delivery or multiple substantial integrations. Keep local fixes within each stage together. Delegate substantial work in parallel only when writes are disjoint, isolation is available and the expected benefit outweighs coordination costs. |

Start with existing automated acceptance checks, including for core workflows and staged deliveries. Exercise real entry points and check normal behavior, failures, recovery and side effects. Add missing assertions to the existing suite. Repair confirmed failures and retest the new candidate.

Delegate acceptance to a non-implementer only for high risk, an explicit user or project requirement for independent execution, or critical evidence that remains missing or contradictory after targeted checks. The first two conditions apply even when automation passes. Mark a required independent check `BLOCKED` if unavailable. Independent code review still applies after acceptance on large tasks and before pushing or opening a PR.

Risk is assessed separately. Even a small authorization change requires design approval. Splitting work within a session creates no tickets. [Git authorization rules](rules/05-git-workflow.md) still govern commits, pushes, PRs, merges and releases.

## Design principles

1. **Evidence before claims.** A plausible explanation is not a confirmed root cause. A passing local check is not a production release.
2. **The shortest appropriate workflow.** Match the process and verification effort to the task and risk; do not create artifacts just to satisfy a template.
3. **Load context when needed.** Keep entry points small and load specialized rules, skills, and references only when relevant.
4. **Respect project conventions and user control.** Preserve existing work and follow the target project's requirements. Installing a skill does not authorize publishing, external writes, or destructive actions.
5. **One owner per policy.** Keep routing, Git boundaries, and verification requirements in their designated sources rather than duplicating competing rules.

These instructions guide agent behavior; they are not a runtime security boundary or a guarantee of successful diagnosis. Repository validation checks structure and contracts. Real task performance needs separate evaluation.

## Repository structure

```text
claude-everything-Workflow/
├── README.md             # English overview
├── README.zh-CN.md       # Chinese overview
├── LICENSE               # MIT license
├── AGENTS.md             # Shared policy entry point
├── CLAUDE.md             # Claude Code bootstrap
├── skills/               # Task-specific workflows
├── rules/                # Project and specialist rules
├── hooks/                # Hook implementations
├── scripts/              # Installers and validators
├── references/           # Detailed guides and supporting material
└── harness/              # Skill metadata and ownership manifest
```

## Documentation

- [Skill catalog](skills/README.md) — available workflows and their categories (Chinese).
- [Debugging workflow](skills/systematic-debugging/SKILL.md) — investigation and completion criteria.
- [Verification rules](rules/common/testing.md) — evidence needed before declaring work complete.

## Development

From a source checkout with dependencies installed:

```sh
npm run verify
npm run test:manifest
npm run test:invocation
npm run test:scenarios
npm run test:behavior
npm run test:install-rules
npm run verify:upstream
npm run pack:dry-run
```

`verify:upstream` checks the recorded capability mapping. `npx claude-everything-workflow verify` validates the published distribution. These checks cannot establish parity with the latest upstream version or prove an agent's effectiveness on real tasks.

`test:behavior` replays reviewed evidence from eight paired scenarios in PR CI. It runs from a source checkout with Node.js alone, without credentials or model calls. See `evals/behavior/README.md` for the cases, expected failures and limits of replay.

Use `npm run eval:workflows -- --base HEAD` to preview a comparison of recurrence prevention, independent acceptance, legacy code audits and feedback clustering. See `evals/behavior/README.md` in the source checkout for scoring and optional model calls.

`test:scenarios` checks routing fixtures and the evaluator. Use `npm run eval:scenarios -- --dry-run` to preview the selection. Omitting `--dry-run` invokes a model. See `evals/first-pass.md` in a source checkout for a separate exercise measuring generated code, rework and token usage.

For contributions, describe the problem and expected behavior, keep the change focused, and include the checks you actually ran. See the [Git rules](rules/05-git-workflow.md).

## Acknowledgments

CEW draws on [Everything Claude Code](https://github.com/affaan-m/everything-claude-code), [Superpowers](https://github.com/obra/superpowers), and [Matt Pocock's skills](https://github.com/mattpocock/skills), adapting their ideas to this repository's workflows.

## License

Released under the [MIT License](LICENSE). Copyright © 2026 xu91102.
