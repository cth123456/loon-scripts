# loon-scripts

个人 Loon 远程规则与插件。仓库只发布公开规则和插件包装，不保存账号、订阅密钥或设备配置。

## 分流规则集（rules/）

按用途拆成独立文件，在 Loon 里每引用一个就是一个可单独命名、单独选策略的规则集合，便于在「规则」页区分和排错。

| 文件 | 内容 | 建议策略 |
| --- | --- | --- |
| `rules/agentrouter.list` | AgentRouter 站点与 `/v1` API（含备用域名） | 固定单节点的手动组，**不要用 load-balance** |
| `rules/huacloud-direct.list` | 花云订阅接口与上游订阅域名 | `DIRECT`，用于节点列表拉取 |
| `rules/google-ai-focused.list` | Antigravity、Gemini、AI Studio、NotebookLM、Jules、Flow 及已知后端域名（50 条） | 能访问 Google AI 的策略组 |
| `rules/chinatax.list` | 国家税务总局发票查验平台 | `DIRECT` |
| `rules/cn-ads.list` | 腾讯/GDT 广告域名 | `DIRECT` |

GitHub、PayPal 与成人影音改为引用现成公共集合：

| 用途 | 引用地址 |
| --- | --- |
| GitHub | `https://raw.githubusercontent.com/blackmatrix7/ios_rule_script/master/rule/Loon/GitHub/GitHub.list` |
| PayPal | `https://raw.githubusercontent.com/blackmatrix7/ios_rule_script/master/rule/Loon/PayPal/PayPal.list` |
| 成人影音 | `https://raw.githubusercontent.com/LM-Firefly/Rules/master/PROXY/Porn.list` |
| Google / Gemini / Antigravity | `https://raw.githubusercontent.com/weiguanght/google-ai-proxy-rules/main/rules/loon/Google-AI.list` |

引用地址格式：

```text
https://raw.githubusercontent.com/cth123456/loon-scripts/main/rules/agentrouter.list
```

AgentRouter 集合务必配一个**固定出口**的手动组：该站用阿里云 WAF 滑动验证，
出口 IP 在取页面、加载脚本、提交验证之间发生变化时会一直停在空白页；
它的 API 还校验客户端 User-Agent，非白名单客户端会返回
`401 unauthorized client detected`。

### Google / Gemini / Antigravity

不自建规则文件，直接引用现成集合 `weiguanght/google-ai-proxy-rules` 的 Loon 汇总表。2026-12-08 验证时远端与仓库文件一致，SHA-256：
`a5e6b94f43c6ed1afc1618391fec9f2e731da1a6286a93a56a42bc01e81c1f11`。
内容包含 342 条 `DOMAIN-SUFFIX`、10 条 `DOMAIN-KEYWORD`、4 条 IPv4 `IP-CIDR` 和 1 条 IPv6 `IP-CIDR6`，共 357 条规则；规则里不写策略名，由 Loon 配置指定。

在 Loon 的「配置 → 规则 → 订阅规则」添加上面的引用地址，选能访问 Google 服务的策略组，排在宽泛 Google/国内直连和兜底规则之前。也可在 `[Remote Rule]` 段添加：

```ini
https://raw.githubusercontent.com/weiguanght/google-ai-proxy-rules/main/rules/loon/Google-AI.list, policy=你的代理策略组, tag=Google AI, enabled=true
```

范围注意：关键词规则按字符串匹配，`antigravity`、`google`、`gmail`、`appspot`、`blogspot`、`colab`、`cloudcode`、`generativelanguage`、`recaptcha` 等都会命中；`appspot`/`blogspot` 也可能匹配第三方租户。Google 账号、Gmail 等通用服务也会一起走所选策略。不需要 MITM、脚本或证书。

许可：上游合并表声明 GPL-2.0，其中含 blackmatrix7 的 GPL-2.0 来源内容；本仓库只引用公开订阅地址，不复制规则正文，不修改或再分发上游文件。上游详情见 <https://github.com/weiguanght/google-ai-proxy-rules/blob/main/NOTICE.md>。

如果只想要 AI 相关域名，不想把 Gmail、Cloud Run、Blogspot 等通用 Google 流量一起代理，改用本仓库的 `rules/google-ai-focused.list`（50 条精确域名/后缀）。该清单按 [数字侨民 2026-12-03 的文章](https://zaelix.tech/antigravity/) 中列出的域名独立整理，只取公开的域名事实；需在 Loon 中二选一，不要与上面的汇总表同时启用。文章也明确提醒：规则命中不等于功能可用，账号资格、服务地区、登录状态和节点质量仍需分别验证。

## Apple Intelligence / Siri 远程规则

按截图的 17 项域名整理，包含 Siri、Apple Intelligence / Private Cloud Compute、iCloud Private Relay，以及截图列出的定位和资源域名。纯分流规则，不含 MITM、脚本或重写。

引用地址：

```text
https://raw.githubusercontent.com/cth123456/loon-scripts/main/AppleIntelligence.list
```

### 在 Loon 添加

1. 打开「配置 → 规则 → 订阅规则」（部分版本显示为「远程规则」），新增上面的链接，名称可填 `Apple Intelligence`。
2. 策略选择你已有的、能访问相关服务的代理节点或策略组，例如美国节点；**不要选 DIRECT**。需要 Private Cloud Compute / Private Relay 时，节点还应支持 UDP/QUIC。
3. 将它排在宽泛的 Apple、iCloud、国内直连和兜底规则之前，更新并启用。若本地规则或插件规则更早命中，还需要检查请求记录中的实际匹配。

也可在已有配置的 `[Remote Rule]` 段添加以下一行。`你的代理策略组` 必须替换为配置中真实存在的名称；不要重复创建该配置段。

```ini
https://raw.githubusercontent.com/cth123456/loon-scripts/main/AppleIntelligence.list, policy=你的代理策略组, tag=Apple Intelligence, enabled=true
```

### 范围与限制

- 已补全完整域名：`apple-dns` 使用 `.net`，其他截图条目使用 `.com`；图中易混淆的 `gspel` 校正为 `gspe1-ssl.ls.apple.com`（数字 `1`）。
- 17 条规则中，`ls.apple.com`、`smoot.apple.com`、`mask-h2.icloud.com`、`mask.icloud.com` 使用后缀匹配，其余为精确域名匹配。保留 `gspe1-ssl.ls.apple.com` 显式条目便于对照截图，它也被 `ls.apple.com` 后缀覆盖。
- 为忠实于截图，包含 `ls.apple.com` 和 `apps.mzstatic.com`，会让相关定位/地图及 App 资源流量也走所选代理；这不是仅含 AI 请求的最小规则集。没有把整个 `apple.com`、`icloud.com` 或 `cloudflare.com` 交给代理。
- 只改变连接走向，**不保证解锁 Apple Intelligence**。设备型号、销售地区、Apple 账号、系统与语言支持、出口地区及服务端限制仍可能影响功能。
- 不需要安装证书或开启 HTTPS 解密。静态语法与链接下载验证不能替代 iPhone 上的实际 Siri / Apple Intelligence 测试。

核对来源：[Apple 企业网络端点说明](https://support.apple.com/en-us/101555)、[blackmatrix7 的 Loon iCloudPrivateRelay 域名表](https://github.com/blackmatrix7/ios_rule_script/tree/master/rule/Loon/iCloudPrivateRelay)。本文件按截图独立整理，只参考公开域名事实，不复制上游脚本。

## EOOS 每日签到插件

脚本按 `eoos.top` 前端实际接口编写：账号密码登录拿 token → 查询签到状态 → Cap 工作量证明验证 → 提交签到。登录和签名的令牌会自动缓存，失效时自动重新登录，不需要手动抓 token。

```
https://raw.githubusercontent.com/cth123456/loon-scripts/main/EOOS.plugin
```

### 输入项

| 插件中文标签 | 填写说明 |
| --- | --- |
| `单账号[用户名或邮箱]` | 站点登录账号 |
| `单账号[密码]` | 站点密码，原样保存，支持首尾空格 |
| `签到时间点[可留空]` | 如 `9`、`8,20`、`7-9`、`22-2`；留空则每小时执行 |
| `指定节点或策略组[可留空]` | 默认 `DIRECT`；填写后走该节点，证书校验失败会自动退回 DIRECT |
| `允许跳过证书校验[留空=否]` | 只有确认是 Loon 根证书库问题时才填 `是`；会不校验证书发送账号密码 |

### 定时与手动运行

- **定时入口**：`cron "0 * * * *"` 每小时唤起，仅在设备本地小时命中「签到时间点」时签到；不匹配时不发请求、不发通知。
- **手动入口**：运行「EOOS手动签到」立即签到，绕过时间点限制。
- 点击 cron 项自带的运行按钮仍走定时入口，保留小时过滤。

### 说明

- 签到验证是本地计算的 SHA-256 工作量证明（当前 18 组、4 位前缀），不是图片验证码；`timeout` 为 120 秒。
- 请求默认 `DIRECT`，避免代理节点或 MITM 带来的证书链问题；确需走代理时填「指定节点或策略组」。
- 若 DIRECT 仍报 `certificate verify failed`，先确认 Loon 版本，再考虑「允许跳过证书校验」；不要在不理解风险时开启。
- 若出现 `certificate verify failed`：脚本会用 `api.github.com` 做对照探测，区分「Loon 全局信任链异常」和「仅本站失败」，并在通知里给出处理建议；不会跳过证书校验发送账号密码。
- 仓库与脚本均不含任何账号、令牌或 Cookie；凭据只保存在 Loon 本地。
- 系统休眠或后台调度可能影响实际执行，脚本不补跑错过的小时。

## MontaHD 每日签到插件

新站点入口：https://montahd.com/#/portal

远程插件：

```
https://raw.githubusercontent.com/cth123456/loon-scripts/main/montahd.plugin
```

按页面前端实际流程实现：账号密码登录并缓存 `accessToken`；检查签到状态；获取算术验证码并自动计算；提交签到。旧 EOOS 插件已废弃，不再指向 EOOS 接口。

插件输入项：`单账号[用户名或邮箱]`、`单账号[密码]`、`签到时间点[可留空]`、`指定节点或策略组[可留空]`。默认每天每小时唤起并按时间点过滤；独立的「MontaHD 手动签到」立即执行。 密码会按原样发送（保留首尾空格）；若服务器返回凭据错误，需填写 MontaHD 新站的用户名/邮箱与密码，旧 EOOS 凭据不能沿用。

仓库和日志不含账号、令牌或验证码原文。

## OpenMinds 每日领取插件

插件使用 OpenMinds 左侧「每日领取」的接口。北京时间 00:00 刷新，每个账户每天可领一次。$200 是站方显示的最低档，实际补到站方为该账户设定的当日额度。脚本每分钟唤起，但只在设置的北京时间时刻执行。确认当天已领后，后续定时触发直接退出。领取成功会通知到账金额和余额。[OpenMinds 每日领取](https://openminds.one/claim/)

### 安装与首次配对

1. 在要长期运行的设备上，打开 Loon 的「插件」，添加 `https://raw.githubusercontent.com/cth123456/loon-scripts/main/OpenMinds.plugin`，并启用 Loon 的 VPN 和脚本功能。手机配置已包含该插件时，同步配置即可。
2. 「OpenMinds 定时领取」按设定时间自动运行；「OpenMinds 手动领取」立即执行并显示结果。点击定时脚本的运行按钮仍按定时逻辑处理，请使用手动入口测试。定时默认按北京时间 `00:05,08:05,20:05` 执行；在插件输入框 `领取时间[北京时间，如 00:05,08:05,20:05]` 里可改成任意多个 `HH:MM`，例如 `07:30,22:10`。
3. 保持 Loon 运行，确保同一台设备已启用 HTTPS 解密并信任 Loon 证书。在 Safari 无痕窗口正常登录 [OpenMinds](https://openminds.one/login)，完成网页验证。收到「已保存网页登录会话」后关闭无痕标签页，给 Loon 留用这个专用会话。
4. 运行「OpenMinds 手动领取」，查看运行日志中的领取结果。会话失效时重新执行第 3 步。

脚本沿用本机已配对的会话。自动运行依赖 Loon 保持运行、网络可用及站方会话有效。解除配对可删除持久化键 `openminds.daily.session`，再停用插件。

来源核对：[OpenMinds 领取页](https://openminds.one/claim/) 的 `status` 和 `daily` 请求、[Loon 官方脚本文档](https://github.com/Loon0x00/LoonManual/blob/master/docs/cn/script.md)（559 stars，未声明许可证，仅参考接口规范）。GitHub 检索 `openmind 每日领取`、`openmind 签到`、`openminds.one`，未找到可复用的领取插件。

## 盖雅考勤请求观测插件

这是诊断插件，本身不创建考勤，也不修改任何请求。它只观察盖雅 26.6.3 的考勤配置、位置匹配、考勤提交和照片上传路径，用于核对当前网关、调用顺序与响应结构；若 App 内发生正常提交，仍按原流程执行。

Loon 中打开：

```text
https://raw.githubusercontent.com/cth123456/loon-scripts/main/GaiaObserve.plugin
```

脚本本体：

```text
https://raw.githubusercontent.com/cth123456/loon-scripts/main/gaia-observe.js
```

### 记录内容

- 请求路径与 HTTP 状态。
- `Authorization`、`Cookie`、`tenant`、`timestamp`、`app-nonce`、`sign` 等头是否存在。
- `personId`、经纬度、设备字段、`imageFile`、`imageKey` 等字段是否存在。
- 有限的 `successCode`、`deviceCheck`、`hasImageKey` 标志。

### 不记录

- 凭据和请求头的值。
- URL 查询参数。
- 经纬度、地址、租户和人员编号的值。
- Base64 照片和 `imageKey` 的值。

### 先做自检

安装或更新插件后，在 Loon 的插件操作中运行「盖雅观测自检」。看到「盖雅观测自检」通知，说明插件、远程脚本和通知链已经生效。

随后进入盖雅考勤页并完成一次拍照。只记录考勤接口响应，触发时会显示接口名、HTTP 状态和实际命中的主机，不会显示 Cookie、Bearer、经纬度、照片或 `imageKey` 的值。

如果自检没有通知，检查插件是否启用、远程脚本能否下载，并断开重连 Loon 让配置重新加载。如果自检成功但盖雅无通知，通常是实际网关不在 `[MITM]` 列表、HTTPS 解密/根证书未生效，或盖雅请求没有经过 Loon。

### 使用范围

插件临时对盖雅相关的通配域名启用 HTTPS 解密，以发现手机端实际网关；脚本只对下方接口路径应用观测：

```text
https://{known Gaia gateway}/*/api/v1/deviceCloud/app/...
```

进入考勤页即可观察配置和位置请求。采集日志时应避免不必要的最终打卡；若确实提交，应使用本人可控账号并确认插件只输出脱敏结构。排查结束后关闭插件，避免长期解密共享网关流量。该插件不能替代服务端位置、设备、时间窗、签名或人脸活体验证。

## Linux.do 每日保活

一个插件，内含两个脚本，各管一件事：

```text
https://raw.githubusercontent.com/cth123456/loon-scripts/main/LinuxDO_Checkin.plugin
linuxdo-cookie-session.js   # 管抓：配对保存专用会话 Cookie 与 UA，只跟随专用会话自己的令牌轮换
linuxdo-checkin-runner.js   # 管运行：按打卡时间检查登录并读取主题，保存服务端轮换的新 _t
```

这是已在本人 iPhone 验证成功的本地兼容脚本的插件包装；仓库只发布包装配置，不上传 Cookie、浏览器会话或本地脚本正文。原始插件来自 [MyUI0/pic](https://github.com/MyUI0/pic/blob/main/scripts/LinuxDO_Checkin.lpx)。

插件图标与定时入口使用 `LinuxDO_icon.png`（由 Linux.do 首页内嵌的官方站点图标转换的 128×128 PNG）；会话抓取使用 Loon 内置的 `safari` 图标。

OpenMinds 插件图标与三个脚本入口使用 `OpenMinds_icon.png`，取自 OpenMinds 官网首页内嵌的官方 256×256 图标。两个插件的图标都通过 jsDelivr 固定提交地址引用，不依赖 GitHub Raw 的当前分支。

安装前，iCloud Loon 的 `Scripts/` 目录必须已有 `linuxdo-cookie-session.js` 与 `linuxdo-checkin-runner.js`。仅导入远程插件不会下载这两个本地脚本；它不是独立安装包，新的设备需要先同步这两个文件。

Discourse 的 `_t` 登录令牌会随请求轮换，主 Safari 与保活脚本共用同一个令牌时会互相顶号：一方轮换后另一方变成旧令牌，继续浏览就会掉登录。因此保活脚本使用独立的专用会话：首次在 Safari 无痕窗口登录 linux.do，抓取脚本保存这次登录的 Cookie 与 User-Agent；之后主 Safari 使用它自己的登录，抓取脚本忽略主 Safari 的普通请求，不再用旧令牌覆盖专用会话。每日保活脚本在自身请求响应里合并服务端旋转的新 `_t`，并在同一次运行中立刻用于后续请求，所以专用会话可以持续自动续期，无需每天打开网页抓取。两者复用相同存储键。Loon 3.5.1(983)+；打卡时间在插件参数里填写「打卡时间」cron 表达式（例如 08:15 填 15 8 * * *），默认每天 08:15、3 个主题、单帖 15 秒；只保留一个「Linux.do 定时保活」入口，需要手动执行时直接运行该入口即可，不受设定时间限制。

从主配置脚本迁移时，启用本插件并移除原来的三条 Linux.do Script，停用原始远程插件，避免定时任务重复运行。MitM 的 `linux.do` 由本插件声明。首次安装、从旧共享会话升级或专用会话彻底失效时，在同一节点下打开 Safari 无痕窗口登录 linux.do 并刷新一次首页，等待「专用会话已保存」通知，然后关闭无痕窗口；主 Safari 原有的登录继续独立使用。之后由每日保活自动轮换并保存专用令牌，无需每天打开网页。

验证：2026-12-08 用户确认本地兼容脚本在 iPhone 成功；2026-12-25 起改为专用会话，离线检查覆盖首次配对、主 Safari 请求不覆盖专用令牌、专用会话轮换保存、重新登录配对、同轮 `_t` 轮换即时生效、Cookie 合并与过期处理、缺失存储、403 分类与完整模拟流程。插件包装另做参数绑定、依赖文件和远程下载比对；专用会话仍需手机用无痕窗口重新配对一次后确认。

## AgentRouter 自动签到插件

脚本本体来自 **[ddgksf2013/Scripts](https://github.com/ddgksf2013/Scripts/blob/master/agentrouter_checkin.js)**（仓库里只保存插件包装，直接引用原作者脚本地址，作者更新自动同步）。原理：账号密码登录即签到，登录后回查个人日志确认，并查询账户余额。

## 安装

Loon 中打开：

```
https://raw.githubusercontent.com/cth123456/loon-scripts/main/AgentRouter.plugin
```

## 配置

安装后在插件配置里填：

| 输入项 | 说明 |
| --- | --- |
| `AGENTROUTER_ACCOUNT` | 单账号：`邮箱#密码` |
| `AGENTROUTER_ACCOUNTS` | 多账号（可选）：`[{"name":"甲","account":"a@x.com#pwdA"}]` |

## 调度与自定义运行时间

默认 **每天 3、5、10 点**自动执行；点击运行按钮可立即执行。

想改时间，两种方式：

1. **Loon 内直接改（推荐，3.5.x 支持）**：脚本页 → 点「AgentRouter签到」→ 修改 cron。只影响本机，插件更新不丢失。
2. **改仓库一行（影响所有设备）**：插件文件里只有一行 cron，改完推送到仓库，各设备更新插件后同步生效。cron 格式：`分 时 日 月 周`，例：`0 9 * * *` 每天上午 9 点、`0 */6 * * *` 每 6 小时。

## 跟随上游更新

插件里的 `script-path` 直接指向 **ddgksf2013 仓库 master 分支的脚本地址**，Loon 每次运行都会拉取最新版——原作者的修复和改进自动同步到你设备，无需任何操作。本仓库只保存插件包装（定时调度 + 输入项），不复制脚本本体。

## 说明

- 脚本仓库不含任何账号信息；账号只保存在 Loon 本地。
- 若站点弹人机验证，到浏览器完成一次验证后再试。
- 本插件仅为包装与定时调度，脚本版权归属原作者 ddgksf2013。
