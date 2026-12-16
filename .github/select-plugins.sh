#!/usr/bin/env bash
set -euo pipefail

all=$(bash build-apk.sh --list)
mapfile -t plugins <<< "$all"
selected=()
if [[ $GITHUB_EVENT_NAME == workflow_dispatch ]]; then
    [[ $PARTITION == true ]] && selected+=(luci-app-partition-manager)
    [[ $UPGRADE == true ]] && selected+=(luci-app-github-sysupgrade)
    [[ $STRONGSWAN == true ]] && selected+=(luci-app-strongswan-manager)
    [[ ${BTOP:-false} == true ]] && selected+=(luci-app-btop)
    [[ ${SPEEDTEST:-false} == true ]] && selected+=(luci-app-speedtest)
    if (( ${#selected[@]} == 0 )); then
        echo '请至少勾选一个插件。' >&2
        exit 1
    fi
elif [[ -z ${BASE_SHA:-} ]] || ! git cat-file -e "$BASE_SHA^{commit}" 2>/dev/null; then
    # Initial push or a force push whose previous tip is no longer available.
    selected=("${plugins[@]}")
else
    base=$BASE_SHA
    if [[ $GITHUB_EVENT_NAME == pull_request ]]; then
        base=$(git merge-base "$BASE_SHA" "$HEAD_SHA")
    fi
    changed=$(mktemp)
    trap 'rm -f "$changed"' EXIT
    git diff --name-only --no-renames -z "$base" "$HEAD_SHA" > "$changed"
    declare -A affected=()
    while IFS= read -r -d '' path; do
        case "$path" in
            *.md|docs/*|Doc/*|tests/*) continue ;;
            luci-app-*/*)
                affected[${path%%/*}]=1 ;;
            *)
                selected=("${plugins[@]}")
                break ;;
        esac
    done < "$changed"
    if (( ${#selected[@]} == 0 )); then
        for plugin in "${plugins[@]}"; do
            if [[ ${affected[$plugin]:-} ]]; then
                selected+=("$plugin")
            fi
        done
    fi
fi
echo "${selected[*]}"
