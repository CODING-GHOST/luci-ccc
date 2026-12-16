#!/usr/bin/env bash
set -euo pipefail
src="$(cd "$(dirname "$0")" && pwd)"
out="${1:?Usage: build-apk.sh OUTPUT_DIRECTORY [PLUGIN ...]}"
shift
sdk=immortalwrt/sdk:x86-64-openwrt-25.12.2@sha256:832638cc9b894f155c62abbca029e85b1ae1027575b4e308864897a935c17e87
if (( $# == 0 )); then
  for makefile in "$src"/luci-app-*/Makefile; do
    [[ -f "$makefile" ]] || { echo "No LuCI plugins found" >&2; exit 1; }
    dir=${makefile%/Makefile}
    set -- "$@" "${dir##*/}"
  done
fi
mounts=()
packages=()
for pkg in "$@"; do
  if [[ ! "$pkg" =~ ^luci-app-[a-z0-9][a-z0-9_-]*$ || ! -f "$src/$pkg/Makefile" ]]; then
    echo "Unknown plugin: $pkg" >&2
    exit 1
  fi
  if [[ " ${packages[*]} " != *" $pkg "* ]]; then
    packages+=("$pkg")
    mounts+=(--mount "type=bind,source=$src/$pkg,target=/tmp/$pkg,readonly")
  fi
done
if [[ $out == --list ]]; then
  printf '%s\n' "${packages[@]}"
  exit 0
fi
if [[ -n ${SDK_CACHE_DIR:-} ]]; then
  mkdir -p "$SDK_CACHE_DIR"
  mounts+=(--mount "type=bind,source=$SDK_CACHE_DIR,target=/tmp/luci-cache,readonly")
fi
mkdir -p "$out"
container=$(docker create "${mounts[@]}" -e SDK_DOWNLOADS_HIT="${SDK_DOWNLOADS_HIT:-false}" \
  "$sdk" /bin/bash -ec '
    set -o pipefail
    deps=(luci-base python3)
    for pkg in "$@"; do
      cp -R "/tmp/$pkg" "package/$pkg"
      case "$pkg" in
        luci-app-partition-manager) deps+=(python3-ctypes) ;;
        luci-app-github-sysupgrade) deps+=(luci-mod-system curl) ;;
        luci-app-strongswan-manager) deps+=(strongswan) ;;
        luci-app-speedtest) deps+=(ca-bundle) ;;
      esac
    done
    if [[ -s /tmp/luci-cache/feeds.tar ]]; then
      tar -xf /tmp/luci-cache/feeds.tar
    else
      ./scripts/feeds update -a
      if [[ -d /tmp/luci-cache ]]; then
        tar -cf /tmp/feeds.tar feeds
      fi
    fi
    if [[ -s /tmp/luci-cache/dl.tar ]]; then
      tar -xf /tmp/luci-cache/dl.tar
    fi
    ./scripts/feeds install "${deps[@]}"
    for pkg in "$@"; do
      echo "CONFIG_PACKAGE_$pkg=m" >> .config
    done
    make defconfig
    mkdir /tmp/out
    for pkg in "$@"; do
      grep -Eq "^CONFIG_PACKAGE_$pkg=(m|y)$" .config
      make -j2 "package/$pkg/compile" V=s
      mapfile -t files < <(find bin/packages -type f -name "$pkg-[0-9]*.apk")
      test "${#files[@]}" = 1
      cp "${files[0]}" /tmp/out/
    done
    if [[ -d /tmp/luci-cache && $SDK_DOWNLOADS_HIT != true ]]; then
      tar -cf /tmp/dl.tar dl
    fi
  ' build-apk "${packages[@]}")
trap 'docker rm -f "$container" >/dev/null' EXIT
docker start -a "$container"
test "$(docker inspect --format '{{.State.ExitCode}}' "$container")" = 0
docker cp "$container:/tmp/out/." "$out/"
if [[ -n ${SDK_CACHE_DIR:-} ]]; then
  if [[ ! -s $SDK_CACHE_DIR/feeds.tar ]]; then
    docker cp "$container:/tmp/feeds.tar" "$SDK_CACHE_DIR/feeds.tar"
  fi
  if [[ ${SDK_DOWNLOADS_HIT:-false} != true ]]; then
    docker cp "$container:/tmp/dl.tar" "$SDK_CACHE_DIR/dl.tar"
  fi
fi
for pkg in "${packages[@]}"; do
  sha256sum "$out"/"$pkg"-*.apk
done
