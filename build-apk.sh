#!/usr/bin/env bash
set -euo pipefail
src="$(cd "$(dirname "$0")" && pwd)"
out="${1:?Usage: build-apk.sh OUTPUT_DIRECTORY}"
sdk=immortalwrt/sdk:x86-64-openwrt-25.12.2@sha256:832638cc9b894f155c62abbca029e85b1ae1027575b4e308864897a935c17e87
mkdir -p "$out"
container=$(docker create --mount "type=bind,source=$src/luci-app-partition-manager,target=/tmp/source,readonly" \
  "$sdk" /bin/bash -ec '
    set -o pipefail
    cp -R /tmp/source package/luci-app-partition-manager
    ./scripts/feeds update -a
    ./scripts/feeds install luci-base python3 python3-ctypes
    echo CONFIG_PACKAGE_luci-app-partition-manager=m >> .config
    make defconfig
    grep -Eq "^CONFIG_PACKAGE_luci-app-partition-manager=(m|y)$" .config
    make -j2 package/luci-app-partition-manager/compile V=s
    mapfile -t files < <(find bin/packages -type f -name "luci-app-partition-manager-*.apk")
    test "${#files[@]}" = 1
    mkdir /tmp/out
    cp "${files[0]}" /tmp/out/
  ')
trap 'docker rm -f "$container" >/dev/null' EXIT
docker start -a "$container"
test "$(docker inspect --format '{{.State.ExitCode}}' "$container")" = 0
docker cp "$container:/tmp/out/." "$out/"
sha256sum "$out"/luci-app-partition-manager-*.apk
