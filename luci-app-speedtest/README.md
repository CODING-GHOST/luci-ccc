# 网络测速 · luci-app-speedtest

在「状态 → [网络测速]」选择模式、节点和并发数，点击「开始测速」。开始前请确认流量消耗和测试授权。测速可能占满带宽，按千兆链路估算，单向持续 8 秒约消耗 1 GB。公共节点只按需手动使用，请遵守服务提供者的使用限制。

## 安装

通过本仓库的 LuCI plugins 工作流单选「网络测速」，在目标设备上用 APK 安装下载的包。适用于 ImmortalWrt 25.12.2，依赖 LuCI、rpcd、Python 3、CA 证书、ip-full、speedtest-go、librespeed-cli 和 iperf3。插件通过包管理器安装测速工具，不打包第三方二进制文件。安装后重启 rpcd 并重新登录 LuCI。没有写权限的会话只允许查看结果。

## 测试路径

- **国内测速**使用 speedtest-go 1.7.10。自动模式在当前出口的可用列表中筛选中国大陆节点，选择延迟最低者。列表为空时可以填写指定的 Speedtest 节点 ID，手动模式不限定地区。选择接口时绑定该接口的源地址。
- **国际测速**使用 LibreSpeed CLI 1.0.15。点击「获取节点」读取公共列表，或填写 LibreSpeed 节点 ID。自动模式由引擎按延迟选点，节点地区以实际结果为准。可选择网络接口、IPv4 或 IPv6。
- **代理测速**通过本机 127.0.0.1 上的 SOCKS5 或 HTTP 代理访问 LibreSpeed。先在 PassWall2 等服务中确认无认证代理监听端口，再填入插件。代理决定实际出口和地址族。比较代理与普通线路时，请选择相同的 LibreSpeed 节点和连接数。普通模式遵循系统路由，透明代理仍可能接管流量。
- **局域网**默认通过当前浏览器连接测试，使用受临时票据保护的同源 POST 请求，无需另开端口。使用支持 CGI 的 uHTTPd 并允许 8 MiB 加 49 字节的请求体。每方向约 5 秒，受浏览器、TLS、CGI 启动成本和 CPU 限制。请在局域网直接打开管理地址，远程访问会包含公网或反向代理。也可以在另一台设备运行 `iperf3 -s`，输入私有 IPv4 或 ULA IPv6 地址，选择「路由器 ↔ iPerf3 服务端」，分别测试 TCP 接收和发送，每方向 6 秒。

测速节点和相关服务可看到出口地址。插件不保存节点返回的客户端 IP 和 ISP 信息。使用公共节点前请确认接受其隐私政策。不在后台轮询公共测速服务器。

## 数据与显示

- **1 MB/s = 8 Mb/s**。1000 Mb/s 约为 125 MB/s。切换仅影响显示，偏好保存在当前浏览器中。历史中速率统一用十进制 Mb/s，流量采用十进制 MB、GB。
- 每次只运行一个任务，路由器任务超时 120 秒，浏览器票据有效期 60 秒。路由器任务可在离开页面后继续，浏览器测速需保持页面打开。成功记录仅保留最近 50 条，路径为 `/tmp/ccc-speedtest/history.json`，重启后清空。清空记录不修改网络配置。
- 路由器端曲线取自测速进程的读写量估算，包含额外开销，正式结果取自引擎。CPU 为整机采样；speedtest-go 流量为估算值。浏览器模式按传送的有效负载统计。TCP 负载延迟、HTTP 往返延迟及丢包率依赖引擎能力，缺失项显示为「—」。
- 选择节点和测速历史随页面布局换行，历史每页 8 条，使用全局滚动条。

## 自建 LibreSpeed 节点

由管理员在路由器创建 `/etc/ccc-speedtest.json`，仅填写自己管理或获准使用的 HTTPS 后端目录。服务端须提供 garbage.php、empty.php、getIP.php 兼容接口。示例域名须替换：

```json
{"自用东京":"https://speed.example.org/backend"}
```

刷新页面后可在国际和代理模式中选择。仅自建节点可通过计划任务定时测试。以下示例每天凌晨 4 点执行一次，按需自行添加，不随插件启用。

```cron
0 4 * * * /usr/libexec/rpcd/ccc.speedtest scheduled 自用东京
```

## 项目

[speedtest-go](https://github.com/showwin/speedtest-go) · [LibreSpeed CLI](https://github.com/librespeed/speedtest-cli) · [iPerf3](https://software.es.net/iperf/)
