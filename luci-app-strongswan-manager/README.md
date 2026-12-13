# StrongSwan 管理

适用于使用 strongSwan starter、charon 和 stroke 的 OpenWrt / ImmortalWrt 路由器。安装后在 **VPN → StrongSwan 管理** 打开。页面不依赖 `ipsec-vpnd` 的 UCI 配置。仅支持 swanctl/VICI 的系统无法使用本插件管理账号。

## 安装

在 [LuCI plugins](https://github.com/CODING-GHOST/luci-ccc/actions/workflows/ci.yml) 成功的任务中下载并解压 `luci-ccc-x86-64`。核对来源，上传匹配固件版本的 `luci-app-strongswan-manager-*.apk`。依赖 LuCI、rpcd、Python 3、strongswan-ipsec 和 strongswan-mod-stroke。安装后重新登录 LuCI。若未出现菜单，可重新加载 rpcd 后再登录。

插件不启动 VPN，不开放端口，不导入任何账号或隧道。请保留原生 ipsec 服务，避免同时通过 ipsec-vpnd 管理同一套认证文件。安装和卸载不会改动现有 VPN 配置。首次编辑前请备份原配置，并使用受信任的 HTTPS 管理连接。

## 使用

- 每 10 秒读取 `ipsec statusall`，显示已建立和正在连接的 IKE 会话数，以及对端地址、远端网段、连接时长和当前子隧道的收发字节数。重新协商可能重置计数。同一设备可能建立多个会话。身份未上报时显示横线。
- 只读角色可以查看会话与本地账号名称。写权限允许新增、重置密码和删除单个 XAuth 或 EAP 账号。新增账号时应选择服务器已配置的认证方式。删除账号或改密不会强制断开已有会话。
- 只编辑 `/etc/ipsec.secrets` 中形如 `用户名 : XAUTH "密码"` 或 `用户名 : EAP "密码"` 的单行记录。用户名为 1–64 个英文字母、数字及 `_.@-`，首位限字母、数字或下划线。新密码长度为 12–128。密钥文件按 strongSwan 原格式存储，请保护系统备份。页面不会回传已有密码或 PSK。
- 支持 root 所有、权限 0600 的独立常规文件。检测到账号重名、复杂认证记录、外部 include 文件、服务未运行或 ipsec-vpnd 运行时进入只读。兼容指向尚未生成的 `/var/ipsec/ipsec.secrets` 的默认 include。
- 提交时加锁并核对文件版本，同目录原子替换后调用 `ipsec rereadsecrets`。命令失败时尝试恢复原文件并再次重载。请勿并行手工编辑。命令成功不代表客户端已验证通过，改密后请重新连接验证。

源文件、预共享密钥和其他账号不会写入插件日志。不要上传完整认证文件、VPN 状态或包含身份信息的截图。
