#!/usr/bin/env bash
set -euo pipefail
src="$(cd "$(dirname "$0")" && pwd)"
out="${1:?Usage: build-apk.sh OUTPUT_DIRECTORY}"
sdk=immortalwrt/sdk:x86-64-openwrt-25.12.2@sha256:832638cc9b894f155c62abbca029e85b1ae1027575b4e308864897a935c17e87
mkdir -p "$out"
container=$(docker create --mount "type=bind,source=$src/luci-app-partition-manager,target=/tmp/source,readonly" \
  --mount "type=bind,source=$src/luci-app-github-sysupgrade,target=/tmp/github,readonly" \
  --mount "type=bind,source=$src/luci-app-strongswan-manager,target=/tmp/strongswan,readonly" \
  "$sdk" /bin/bash -ec '
    set -o pipefail
    cp -R /tmp/source package/luci-app-partition-manager
    cp -R /tmp/github package/luci-app-github-sysupgrade
    cp -R /tmp/strongswan package/luci-app-strongswan-manager
    ./scripts/feeds update -a
    ./scripts/feeds install luci-base luci-mod-system curl python3 python3-ctypes strongswan
    echo CONFIG_PACKAGE_luci-app-partition-manager=m >> .config
    echo CONFIG_PACKAGE_luci-app-github-sysupgrade=m >> .config
    echo CONFIG_PACKAGE_luci-app-strongswan-manager=m >> .config
    make defconfig
    mkdir /tmp/out
    for pkg in luci-app-partition-manager luci-app-github-sysupgrade luci-app-strongswan-manager; do
      grep -Eq "^CONFIG_PACKAGE_$pkg=(m|y)$" .config
      make -j2 "package/$pkg/compile" V=s
      mapfile -t files < <(find bin/packages -type f -name "$pkg-*.apk")
      test "${#files[@]}" = 1
      cp "${files[0]}" /tmp/out/
    done
  ')
trap 'docker rm -f "$container" >/dev/null' EXIT
docker start -a "$container"
test "$(docker inspect --format '{{.State.ExitCode}}' "$container")" = 0
docker cp "$container:/tmp/out/." "$out/"
sha256sum "$out"/luci-app-*.apk
