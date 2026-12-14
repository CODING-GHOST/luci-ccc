# luci-ccc

面向 OpenWrt 与 ImmortalWrt 的 LuCI 插件集合。每个插件都有独立的包目录，设备和分区信息在运行时从本机读取。

| 插件 | 用途 | 当前验证范围 |
| --- | --- | --- |
| [luci-app-partition-manager](luci-app-partition-manager/) | 调整 ext4 数据分区的起点和容量，为固件扩容预留空间 | ImmortalWrt 25.12.2，x86-64，GPT |
| [luci-app-github-sysupgrade](luci-app-github-sysupgrade/) | 查询 GitHub 固件、查看发行说明、下载和校验镜像 | ImmortalWrt 25.12.2，在线升级需配套分区保护 |
| [luci-app-strongswan-manager](luci-app-strongswan-manager/) | 管理原生 IPsec 服务、虚拟 IP 地址池和账号，查看连接详情与设备备注 | strongSwan starter + stroke，ImmortalWrt 25.12.2 |

## 获取与构建

GitHub Actions 的 **LuCI plugins** 工作流运行测试并通过固定版本的 ImmortalWrt SDK 生成 APK。成功的任务在 Artifacts 中提供构建产物。安装前检查所用固件版本和软件源。自行构建需要 Linux x86-64、Docker、Bash 和网络。

```sh
bash build-apk.sh output
```

在完整固件源码树中，也可以将所需的单个插件目录复制到 `package/` 后使用 `make menuconfig` 选择。不要将整个集合目录直接覆盖到设备根目录。

## 开发与测试

在 Linux 上安装 Python 3、Node.js 与 e2fsprogs，从仓库根目录运行下列命令。测试仅创建临时文件和合成磁盘镜像。

```sh
python3 -m unittest discover -s tests -v
node tests/github-sysupgrade.cjs
node --check luci-app-partition-manager/htdocs/luci-static/resources/view/partition-manager.js
```

报告问题时附上固件版本、文件系统类型及脱敏后的错误摘要。请勿提交密码、密钥、设备配置、完整分区表或运行日志。

本项目使用 [GPL-2.0-only](LICENSE)。
