# luci-ccc

面向 OpenWrt 与 ImmortalWrt 的 LuCI 插件集合。每个插件都有独立的包目录，设备和分区信息在运行时从本机读取。

| 插件 | 用途 | 当前验证范围 |
| --- | --- | --- |
| [luci-app-btop](luci-app-btop/) | 实时查看 CPU、内存、网络、磁盘和进程，按权限请求结束进程 | Linux procfs，结束进程需要 pidfd |
| [luci-app-speedtest](luci-app-speedtest/) | 国内、国际、本机代理与局域网测速，Mb/s 和 MB/s 切换，历史仅存于 /tmp | Python 3、speedtest-go、LibreSpeed CLI、iPerf3 |
| [luci-app-partition-manager](luci-app-partition-manager/) | 调整 ext4 数据分区的起点和容量，为固件扩容预留空间 | ImmortalWrt 25.12.2，x86-64，GPT |
| [luci-app-github-sysupgrade](luci-app-github-sysupgrade/) | 查询 GitHub 固件、查看发行说明、下载和校验镜像 | ImmortalWrt 25.12.2，在线升级需配套分区保护 |
| [luci-app-strongswan-manager](luci-app-strongswan-manager/) | 管理原生 IPsec 服务、虚拟 IP 地址池和账号，查看连接详情与设备备注 | strongSwan starter + stroke，ImmortalWrt 25.12.2 |

## 插件共享 GitHub Token

在「系统 → [检查更新] → 更新设置」单独保存、替换或清除 Token。建议使用 HTTPS 和仅允许读取公开仓库的专用令牌。所有能以 root 运行的程序均可读取此文件，清除会影响共用它的插件。

后续插件的 root 后端可按同一约定读取 `/etc/luci-ccc/github.token`。目录权限为 0700，文件为 0600，均属 root。内容为单行 ASCII 明文，末尾有换行。参考 [read_token()](luci-app-github-sysupgrade/root/usr/libexec/rpcd/github.sysupgrade) 检查所有者、文件类型和权限，拒绝符号链接。没有可用凭据时走匿名访问。只向固定的 `https://api.github.com` 发送认证头，禁止携带凭据跳转，禁止把令牌放进命令行、日志、前端返回值或第三方代理。插件卸载时需移除凭据的用户请先手动清除。

## 获取与构建

在 [LuCI plugins](https://github.com/CODING-GHOST/luci-ccc/actions/workflows/ci.yml) 点击 **Run workflow**，勾选一个或多个插件，默认全选。编译完成后在 **Artifacts → luci-ccc-x86-64** 下载本次选择的 APK。

推送到 `main` 后，工作流按变更目录编译插件，未改动的包从推送前的提交对应的 Release 复用。复用前核对完整提交号、SDK 镜像和 SHA-256，缺包或校验失败时补编。公共构建脚本或工作流改动会触发全部编译。文档或测试改动也会生成对应提交的完整发布包，上一版可用时无需编译。

测试和打包通过后，`main` 的推送及手动全选构建会自动创建 [Release](https://github.com/CODING-GHOST/luci-ccc/releases)，标签为 `apk-<40 位提交号>`，附件包含每个插件的 APK 和 `SHA256SUMS`。同一提交已发布时保留原附件。手动部分勾选、非 main 分支和 PR 仅提供本次选中的 Artifact，不发布残缺的 Release。下载后在同一目录执行 `sha256sum -c SHA256SUMS` 校验。

本地构建需要 Linux x86-64、Docker、Bash 和网络。省略插件名时编译全部，也可以在输出目录后指定一个或多个插件名。

```sh
bash build-apk.sh output
bash build-apk.sh output luci-app-strongswan-manager
bash build-apk.sh output luci-app-partition-manager luci-app-github-sysupgrade
```

在完整固件源码树中，也可以将所需的单个插件目录复制到 `package/` 后使用 `make menuconfig` 选择。不要将整个集合目录直接覆盖到设备根目录。

## 开发与测试

新增或修改插件时，请统一页面标题、说明、署名和帮助链接。本地工作区的详细规范位于仓库上一级目录的 `Luci-CCC.md`。

在 Linux 上安装 Python 3、Node.js 与 e2fsprogs，从仓库根目录运行下列命令。测试仅创建临时文件和合成磁盘镜像。

```sh
python3 -m unittest discover -s tests -v
node tests/github-sysupgrade.cjs
node tests/btop.cjs
node tests/speedtest.cjs
node tests/plugin-headers.cjs
node --check luci-app-partition-manager/htdocs/luci-static/resources/view/partition-manager.js
```

报告问题时附上固件版本、文件系统类型及脱敏后的错误摘要。请勿提交密码、密钥、设备配置、完整分区表或运行日志。

本项目使用 [GPL-2.0-only](LICENSE)。
