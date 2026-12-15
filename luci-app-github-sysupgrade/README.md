# luci-app-github-sysupgrade

从 GitHub 公开仓库检查固件，查看正式发行版、发布时间、发行说明、镜像大小及校验文件。入口为 **系统 → [检查更新]**，也兼容 QuickStart 的 `admin/system/ota` 链接。请勿同时安装占用同一路径的其他 OTA 插件。

## 使用

1. 在「更新设置」填写可信的 `owner/repo` 或 GitHub 仓库网址，以及镜像的完整文件名。开启自动检查后，仅在打开页面时查询。GitHub Token 可选。
2. 选择「检查更新」。最新版本以 GitHub 标记的 latest 为准，列表另取最近 30 条发布中的正式版。可切换历史版本并查看说明。页面以文本、表格和代码块展示常用 Markdown，完整版见 Release 链接。
3. 查验设备架构、启动方式、分区大小与升级路径。旧固件没有发布信息时显示“未记录发布标签”。通用固件提供浏览器下载。
4. 接入分区保护的固件还可下载到路由器。服务要求同名 `.sha256` 文件，单行格式为 `64位十六进制摘要  镜像文件名`，并核对 GitHub 提供的 SHA-256（如有）、长度及下载内容。临时文件位于 RAM，镜像上限 1 GiB，至少另留 96 MiB。可在页面清理。
5. 下载完成后进入系统升级页，点击「检查已校验的 GitHub 镜像」，核对分区风险和保留配置选项，确认后才会刷写。切勿同时进行其他升级。请先独立备份并确保有恢复途径。哈希校验不能证明发布者身份或固件适用性。

## Token 和网络故障

遇到 [GitHub API 限流](https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api) 时，可通过 HTTPS 打开 LuCI，在「更新设置」输入仅有公开仓库读取权限的专用 Token，点击「保存 Token」，再检查更新。来源显示“路由器（Token）”表示认证查询成功。保存更新源或留空不会覆盖原值。「清除 Token」会删除[共享文件](../README.md#插件共享-github-token)。文件在路由器本地以明文保存，页面不回显。没有默认加入固件升级保留清单。

- 管理员查询先由路由器请求 GitHub API，有 Token 则使用。失败后以 IPv4 匿名重试，再尝试浏览器匿名查询。只读用户直接走浏览器。
- 在线请求均失败时，优先展示同一仓库和镜像最近 24 小时内的路由器缓存及时间。缓存保存在临时目录，重启或变更 Token 后失效。缓存不能确认最新版本。
- 没有可用版本数据时，可使用不依赖 API 的 GitHub 最新镜像和校验文件直链。手动下载时应确认两个文件对应同一版本，核对 SHA-256 后再经系统升级页上传。恢复分区调整前的版本时请按原标签下载。
- 镜像和校验文件走公开下载地址，部分网络错误会以 IPv4 重试一次。Token 无法解决 DNS、连接超时或下载域名不可达。插件不向下载站点或第三方镜像发送凭据。

## 分区空间不足

配套升级页可跳转到分区管理插件。未检测到插件时，推荐按钮打开其 GitHub 说明。调整并重启后，请在同一标签页核对分区管理的结果，点击“继续 GitHub 固件升级”。在 24 小时内且仓库、文件名未改变时，页面重新查询原版本。点击重新下载后按调整前的 SHA-256 校验，分区检查和刷写确认仍需重新执行。手动上传的固件需要重新选择本地文件。

## 构建与集成

在集合根目录执行 `bash build-apk.sh output`。配置保存在 `/etc/config/github_sysupgrade`。支持公开仓库的常规 ASCII 标签及 `.img.gz`、`.img`、`.bin`、`.itb` 文件，不支持带斜杠的标签和私有源。

固件可在构建时写入 `/www/router-release.json`，例如

```json
{"repository":"owner/repo","tag":"v1.0.0","asset":"firmware.img.gz"}
```

用户配置优先于镜像内置默认值。当前版本链接始终采用构建信息，切换更新源不会改写它。仅在已集成配套 LuCI flash 页面、router-gpt 和 router.upgrade 的固件上加入数字字段 `"guard":1`。配套页面由 [ImageBuilder](https://github.com/CODING-GHOST/ImmortalWrt-x86-ImageBuilder/blob/main/tools/build_guard.py) 生成。插件本身不执行 sysupgrade，也不修改分区表。
