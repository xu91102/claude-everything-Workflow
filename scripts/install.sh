#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
HOME_DIR="${HOME:?HOME is required}"

INSTALL_CLAUDE=1
INSTALL_CODEX=1
INSTALL_ANTIGRAVITY=1
EXPLICIT_ANTIGRAVITY=0
SELECTED_ONLY=""
DRY_RUN=0
SHOW_HELP=0
BACKUP_ID="$(date +%Y%m%d%H%M%S)"

usage() {
    cat <<'EOF'
Usage: scripts/install.sh [options]

Options:
  --claude-only       Only install to ~/.claude
  --codex-only        Only install to ~/.codex
  --antigravity-only  Only install Antigravity plugin to ~/.gemini/config/plugins/claude-everything-workflow
  --dry-run           Print operations without writing files
  -h, --help          Show this help
EOF
}

set_only_host() {
    local flag="$1"
    if [ -n "$SELECTED_ONLY" ] && [ "$SELECTED_ONLY" != "$flag" ]; then
        echo "$SELECTED_ONLY and $flag cannot be used together" >&2
        exit 1
    fi
    SELECTED_ONLY="$flag"
    INSTALL_CLAUDE=0
    INSTALL_CODEX=0
    INSTALL_ANTIGRAVITY=0
    case "$flag" in
        --claude-only) INSTALL_CLAUDE=1 ;;
        --codex-only) INSTALL_CODEX=1 ;;
        --antigravity-only)
            INSTALL_ANTIGRAVITY=1
            EXPLICIT_ANTIGRAVITY=1
            ;;
    esac
}

while [ "$#" -gt 0 ]; do
    case "$1" in
        --claude-only|--codex-only|--antigravity-only)
            set_only_host "$1"
            ;;
        --dry-run)
            DRY_RUN=1
            ;;
        -h|--help)
            SHOW_HELP=1
            ;;
        *)
            echo "Unknown option: $1" >&2
            usage >&2
            exit 1
            ;;
    esac
    shift
done

if [ "$SHOW_HELP" -eq 1 ]; then
    usage
    exit 0
fi

run() {
    if [ "$DRY_RUN" -eq 1 ]; then
        printf '[dry-run] %q' "$1"
        shift
        for arg in "$@"; do
            printf ' %q' "$arg"
        done
        printf '\n'
    else
        "$@"
    fi
}

backup_if_changed() {
    local src="$1"
    local dest="$2"
    local install_root="$3"

    if [ ! -f "$dest" ] || cmp -s "$src" "$dest"; then
        return
    fi

    if [ -L "$install_root/.cew-backups" ]; then
        echo "Refusing symlinked backup directory: $install_root/.cew-backups" >&2
        exit 1
    fi

    local rel_name="${dest#"$install_root"/}"
    local backup="$install_root/.cew-backups/$BACKUP_ID/$rel_name"
    echo "Backup: $dest -> $backup"
    run mkdir -p "$(dirname "$backup")"
    run cp "$dest" "$backup"
}

copy_file() {
    local src="$1"
    local dest="$2"
    local install_root="$3"

    backup_if_changed "$src" "$dest" "$install_root"
    run cp "$src" "$dest"
}

copy_claude_settings() {
    local src="$1"
    local dest="$2"
    local install_root="$3"

    backup_if_changed "$src" "$dest" "$install_root"
    if [ "$DRY_RUN" -eq 1 ]; then
        echo "[dry-run] merge '$src' into '$dest' preserving existing user hooks, env and mcpServers"
        echo "[dry-run] purge legacy hook paths while merging Claude settings"
        return
    fi

    node "$ROOT_DIR/scripts/merge-claude-settings.cjs" "$src" "$dest"
    chmod 600 "$dest"
}

copy_dir() {
    local name="$1"
    local dest_root="$2"

    if [ ! -d "$ROOT_DIR/$name" ]; then
        return
    fi

    if [ -L "$dest_root/$name" ]; then
        echo "Refusing to merge into symlinked destination: $dest_root/$name" >&2
        exit 1
    fi

    run mkdir -p "$dest_root/$name"
    run rsync -a "$ROOT_DIR/$name/" "$dest_root/$name/"
}

require_rsync() {
    if [ "$DRY_RUN" -eq 1 ]; then
        return
    fi

    if ! command -v rsync >/dev/null 2>&1; then
        echo "rsync is required. Please install rsync and retry." >&2
        exit 1
    fi
}

install_shared_dirs() {
    local dest="$1"

    copy_dir scripts "$dest"
    copy_dir hooks "$dest"
    copy_dir skills "$dest"
    copy_dir references "$dest"
    copy_dir harness "$dest"
}

remove_package_only_paths() {
    local dest="$1"

    for file in \
        "scripts/install.sh" \
        "scripts/install.ps1" \
        "scripts/install-rules.js" \
        "scripts/install-antigravity.js" \
        "scripts/legacy-common-rule-hashes.json" \
        "scripts/retired-commands.json" \
        "scripts/eval-scenarios.js" \
        "scripts/verify-harness.js" \
        "scripts/verify/core.js" \
        "scripts/verify/metadata-checks.js" \
        "scripts/verify/repository-checks.js" \
        "scripts/verify/runtime-checks.js" \
        "scripts/verify/workflow-checks.js" \
        "scripts/verify/scenario-checks.js" \
        "scripts/verify/scenario-checks.test.js" \
        "scripts/verify/engineering-checks.test.js" \
        "scripts/verify/skill-manifest-checks.js" \
        "scripts/verify/skill-manifest-checks.test.js" \
        "scripts/verify/skill-invocation.test.js" \
        "scripts/verify/install-rules.test.js" \
        "scripts/verify/learning.test.js" \
        "scripts/verify/plugin-distribution.test.js" \
        "scripts/verify/commit-quality.test.js" \
        "scripts/verify/check-edited-file.test.js"
    do
        if [ -f "$dest/$file" ]; then
            run rm -f "$dest/$file"
        fi
    done

    if [ -d "$dest/scripts/verify" ] && [ -z "$(find "$dest/scripts/verify" -mindepth 1 -print -quit)" ]; then
        run rmdir "$dest/scripts/verify"
    fi
}

path_has_symlink_component() {
    local root="$1"
    local rel="$2"
    local cur="$root"
    local seg
    local -a segments=()

    IFS='/' read -r -a segments <<< "$rel"
    for seg in "${segments[@]}"; do
        [ -n "$seg" ] || continue
        cur="$cur/$seg"
        if [ -L "$cur" ]; then
            return 0
        fi
    done
    return 1
}

load_retired_commands() {
    node -e '
        const fs = require("fs");
        const data = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
        if (!data || data.version !== 1 || !Array.isArray(data.retired_commands)) {
            throw new Error("Invalid retired-commands.json");
        }
        for (const name of data.retired_commands) {
            if (typeof name !== "string" || !/^[a-z0-9-]+\.md$/.test(name)) {
                throw new Error(`Invalid retired command entry: ${name}`);
            }
            process.stdout.write(`commands/${name}\n`);
        }
    ' "$ROOT_DIR/scripts/retired-commands.json"
}

remove_obsolete_workflow_paths() {
    local dest="$1"
    local file
    local dir
    local retired_cmd_list
    local -a obsolete_files=()

    retired_cmd_list="$(load_retired_commands)"
    while IFS= read -r file; do
        [ -n "$file" ] && obsolete_files+=("$file")
    done <<< "$retired_cmd_list"
    obsolete_files+=(
        "scripts/hooks/run-with-flags.js"
        "scripts/hooks/commit-quality.js"
        "scripts/hooks/session-start.js"
        "scripts/hooks/session-end.js"
        "scripts/lib/hook-flags.js"
        "scripts/lib/utils.js"
        "hooks/review-confidence.js"
        "hooks/session-start.js"
        "hooks/session-end.js"
        "hooks/evaluate-session.js"
        "hooks/pre-compact.js"
        "hooks/runtime/session-utils.js"
        "rules/08-ecc-integration.md"
        "skills/subagent-driven-development/implementer-prompt.md"
        "skills/subagent-driven-development/task-reviewer-prompt.md"
        "skills/subagent-driven-development/scripts/sdd-workspace"
        "skills/subagent-driven-development/scripts/task-brief"
        "skills/subagent-driven-development/scripts/review-package"
    )

    for file in "${obsolete_files[@]}"; do
        if [ -e "$dest/$file" ] || [ -L "$dest/$file" ]; then
            if path_has_symlink_component "$dest" "$file"; then
                echo "Skipping symlinked obsolete path: $dest/$file"
            elif [ -f "$dest/$file" ]; then
                run rm -f "$dest/$file"
            fi
        fi
    done

    for dir in "commands" "scripts/hooks" "scripts/lib" "skills/subagent-driven-development/scripts"; do
        if [ -e "$dest/$dir" ] || [ -L "$dest/$dir" ]; then
            if path_has_symlink_component "$dest" "$dir"; then
                echo "Skipping symlinked obsolete directory: $dest/$dir"
            elif [ -d "$dest/$dir" ] && [ -z "$(find "$dest/$dir" -mindepth 1 -print -quit)" ]; then
                run rmdir "$dest/$dir"
            fi
        fi
    done
}

cleanup_retired_skills() {
    local dest="$1"

    if [ "$DRY_RUN" -eq 1 ]; then
        node "$ROOT_DIR/scripts/cleanup-retired-skills.js" "$dest" --dry-run
        return
    fi

    node "$ROOT_DIR/scripts/cleanup-retired-skills.js" "$dest"
}

validate_retired_skill_manifest() {
    node "$ROOT_DIR/scripts/cleanup-retired-skills.js" --validate
}

check_install_root() {
    if [ -L "$1" ]; then
        echo "Refusing symlinked install root: $1" >&2
        exit 1
    fi
}

install_claude() {
    local dest="$HOME_DIR/.claude"

    echo "Installing Claude workflow to $dest"
    run mkdir -p "$dest"
    remove_obsolete_workflow_paths "$dest"
    copy_file "$ROOT_DIR/CLAUDE.md" "$dest/CLAUDE.md" "$dest"
    copy_file "$ROOT_DIR/AGENTS.md" "$dest/AGENTS.md" "$dest"
    copy_claude_settings "$ROOT_DIR/settings.json" "$dest/settings.json" "$dest"
    install_shared_dirs "$dest"
    install_workflow_rules claude-code "$dest"
    cleanup_retired_skills "$dest"
    remove_package_only_paths "$dest"
    finalize_backups "$dest"
}

install_codex() {
    local dest="$HOME_DIR/.codex"

    echo "Installing Codex workflow to $dest"
    run mkdir -p "$dest"
    remove_obsolete_workflow_paths "$dest"
    copy_file "$ROOT_DIR/AGENTS.md" "$dest/AGENTS.md" "$dest"
    install_shared_dirs "$dest"
    install_workflow_rules codex "$dest"
    cleanup_retired_skills "$dest"
    remove_package_only_paths "$dest"
    finalize_backups "$dest"
}

install_antigravity() {
    local options=("$ROOT_DIR/scripts/install-antigravity.js" "$HOME_DIR" "--backup-id" "$BACKUP_ID")
    if [ "$DRY_RUN" -eq 1 ]; then options+=(--dry-run); fi
    node "${options[@]}"
}

check_antigravity_root() {
    check_install_root "$HOME_DIR/.gemini"
    check_install_root "$HOME_DIR/.gemini/config"
    check_install_root "$HOME_DIR/.gemini/config/plugins"
    check_install_root "$HOME_DIR/.gemini/config/plugins/claude-everything-workflow"
}

install_workflow_rules() {
    local host_name="$1"
    local dest="$2"
    # Bash <4.4 treats empty arrays as unset under set -u.
    local options=("$ROOT_DIR/scripts/install-rules.js" "$host_name" "$dest" "--backup-id" "$BACKUP_ID")
    if [ "$DRY_RUN" -eq 1 ]; then options+=(--dry-run); fi
    node "${options[@]}"
}

finalize_backups() {
    local dest="$1"
    local options=("$ROOT_DIR/scripts/install-rules.js" "--finalize-backups" "$dest" "--backup-id" "$BACKUP_ID")
    if [ "$DRY_RUN" -eq 1 ]; then options+=(--dry-run); fi
    node "${options[@]}"
}

resolve_antigravity_install() {
    if [ "$INSTALL_ANTIGRAVITY" -eq 0 ] || [ "$EXPLICIT_ANTIGRAVITY" -eq 1 ]; then
        return
    fi

    local gemini_dir="$HOME_DIR/.gemini"
    if [ -L "$gemini_dir" ]; then
        echo "Skipping Antigravity plugin sync ($gemini_dir is a symlink; use --antigravity-only to inspect)."
        INSTALL_ANTIGRAVITY=0
        return
    fi
    if [ ! -d "$gemini_dir" ]; then
        echo "Skipping Antigravity plugin sync ($gemini_dir not found; use --antigravity-only to install)."
        INSTALL_ANTIGRAVITY=0
    fi
}

validate_retired_skill_manifest
resolve_antigravity_install
if [ "$INSTALL_CLAUDE" -eq 1 ]; then
    check_install_root "$HOME_DIR/.claude"
fi
if [ "$INSTALL_CODEX" -eq 1 ]; then
    check_install_root "$HOME_DIR/.codex"
fi
if [ "$INSTALL_ANTIGRAVITY" -eq 1 ]; then
    check_antigravity_root
fi

if [ "$INSTALL_CLAUDE" -eq 1 ] || [ "$INSTALL_CODEX" -eq 1 ]; then
    require_rsync
fi

if [ "$INSTALL_CLAUDE" -eq 1 ]; then
    install_claude
fi

if [ "$INSTALL_CODEX" -eq 1 ]; then
    install_codex
fi

if [ "$INSTALL_ANTIGRAVITY" -eq 1 ]; then
    install_antigravity
fi

echo "Install complete."
