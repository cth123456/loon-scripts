# loon-scripts

个人 Loon 远程规则与插件。仓库只发布公开规则和插件包装，不保存账号、订阅密钥或设备配置。

## 分流规则集（rules/）

按用途拆成独立文件，在 Loon 里每引用一个就是一个可单独命名、单独选策略的规则集合，便于在「规则」页区分和排错。

| 文件 | 内容 | 建议策略 |
| --- | --- | --- |
| `rules/agentrouter.list` | AgentRouter 站点与 `/v1` API（含备用域名） | 固定单节点的手动组，**不要用 load-balance** |
| `rules/chinatax.list` | 国家税务总局发票查验平台 | `DIRECT` |
| `rules/cn-ads.list` | 腾讯/GDT 广告域名 | `DIRECT` |

GitHub、PayPal 与成人影音改为引用现成公共集合：

| 用途 | 引用地址 |
| --- | --- |
| GitHub | `https://raw.githubusercontent.com/blackmatrix7/ios_rule_script/master/rule/Loon/GitHub/GitHub.list` |
| PayPal | `https://raw.githubusercontent.com/blackmatrix7/ios_rule_script/master/rule/Loon/PayPal/PayPal.list` |
| 成人影音 | `https://raw.githubusercontent.com/LM-Firefly/Rules/master/PROXY/Porn.list` |

引用地址格式：

```text
https://raw.githubusercontent.com/cth123456/loon-scripts/main/rules/agentrouter.list
```

AgentRouter 集合务必配一个**固定出口**的手动组：该站用阿里云 WAF 滑动验证，
出口 IP 在取页面、加载脚本、提交验证之间发生变化时会一直停在空白页；
它的 API 还校验客户端 User-Agent，非白名单客户端会返回
`401 unauthorized client detected`。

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

插件使用 [OpenMinds 左侧「每日领取」](https://openminds.one/claim/) 的同一套接口，领取动作本身和网页按钮完全一致。北京时间 00:00 刷新，每个账户每天可领一次。$200 是站方显示的最低档，实际补到站方为该账户设定的当日额度。Loon 每小时第 5 分钟唤起并按你设置的北京时间小时过滤，确认当天已领后停查，第二天继续；设备休眠错过检查时，下次开机恢复后仍会补查。如果余额已满，稍后仍会检查有无可领额度。领取成功会通知到账金额和站方确认后的余额。

### 安装与首次配对

1. 在要长期运行的设备上，打开 Loon 的「插件」，添加 `https://raw.githubusercontent.com/cth123456/loon-scripts/main/OpenMinds.plugin`，并启用 Loon 的 VPN 和脚本功能。配置文件里已有该远程引用时，需要先「更新全部订阅」或重新导入插件，Loon 才会刷新缓存。若点击后仍是旧文案，用下方按提交固定的直链重新导入；每条插件更新后都需要再次重新导入。
2. 在插件设置里填写 `领取时间[北京时间，可留空]`。格式只接受整点，如 `0`、`0,8,20`、`0-8,20`；留空则北京时间 0:05 后每小时补查。Loon 固定每小时第 5 分钟唤起，脚本按这里的设置过滤，所以不能指定分钟。手动「OpenMinds 会话自检」不受该选项限制。
3. 在 Safari 无痕窗口正常登录 [OpenMinds](https://openminds.one/)，完成网页要求的验证。这个登录会话专供 Loon 使用。在 Mac 上打开网页检查器的控制台，执行 `prompt('复制到 Loon', localStorage.getItem('refresh_token'))`。在 iPhone 或 iPad 上可将普通 Safari 书签的网址替换为下面整行，再在已登录的 OpenMinds 页面打开这个书签：

   ```javascript
   javascript:void(location.origin==='https://openminds.one'&&prompt('复制到 Loon',localStorage.getItem('refresh_token')||''))
   ```

4. 复制弹窗里的值，直接粘贴到 Loon 的「持久化存储 → 导入指定数据」。键填 `openminds.daily.session`，值填刚复制的内容。关闭无痕窗口，用普通文本覆写剪贴板。切换设备时重新配对，两个设备各用自己的会话。
5. 在插件操作中运行「OpenMinds 会话自检」，以到账或「今天已领取」通知和网页「兑换记录」为准。遇到「没有可领额度」时，下一次定时仍会检查。
6. 站点启用了 Turnstile 人机验证，所以登录通常需要网页验证，不能只填邮箱和密码就无条件自动登录。若会话过期，插件才会尝试用下面两个插件输入框续期：`邮箱[会话失效时选填]`、`密码[会话失效时选填]`。若被验证拦截，再按第 3 步重新配对并覆盖 `openminds.daily.session`；持续有效的专用会话不需要每天重新登录。

脚本使用 Loon 的原生网络请求和本地存储。令牌和密码仅保存在运行设备，邮箱和密码只经 Loon 输入项及站内登录请求传递，勿纳入配置备份或发给他人。自动运行依赖 Loon 保持运行、网络可用及站方会话有效。解除配对可清空上述两个输入框并删除持久化键 `openminds.daily.session`，再停用插件。

当前按提交固定的插件与脚本直链：

```text
https://raw.githubusercontent.com/cth123456/loon-scripts/11346df1cf794eb9dc83ba8ca5506043392ad1c2/OpenMinds.plugin
https://raw.githubusercontent.com/cth123456/loon-scripts/11346df1cf794eb9dc83ba8ca5506043392ad1c2/openminds-daily.js
```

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

## Linux.do 每日保活（兼容版）

插件地址：

```text
https://raw.githubusercontent.com/cth123456/loon-scripts/main/LinuxDO_Checkin.plugin
```

这是已在本人 iPhone 验证成功的本地兼容脚本的插件包装；仓库只发布包装配置，不上传 Cookie、浏览器会话或本地脚本正文。原始插件来自 [MyUI0/pic](https://github.com/MyUI0/pic/blob/main/scripts/LinuxDO_Checkin.lpx)。

插件首页与定时入口使用 `linuxdo.svg`，取自 Linux.do 首页内嵌的官方站点图标；会话抓取和手动入口分别使用 Loon 内置的 `safari` 与 `checkmark.circle.fill` 图标。

安装前，iCloud Loon 的 `Scripts/` 目录必须已有 `linuxdo-cookie-compat.js` 与 `linuxdo-checkin-compat.js`。仅导入远程插件不会下载这两个本地脚本；它不是独立安装包，新的设备需要先同步这两个文件。

兼容脚本将同一 Safari 请求中的 Cookie 和 User-Agent 配对保存在 Loon 本地，忽略不含登录凭据的抓取结果，并区分 Cloudflare 挑战与普通 403。插件复用相同存储键，切换包装不会清空已保存会话。Loon 3.5.1(983)+；默认每天 08:15、3 个主题、单帖 15 秒，插件参数可调整，并有独立的「Linux.do 手动保活（兼容版）」入口。

从主配置脚本迁移时，启用本插件并移除原来的三条 Linux.do Script，停用原始远程插件，避免定时任务重复运行。MitM 的 `linux.do` 由本插件声明。Cookie 失效时，在同一节点下用 Safari 登录并刷新首页，等待「Safari 会话已保存」通知。

验证：2026-12-08 用户确认本地兼容脚本在 iPhone 成功；离线检查覆盖会话配对、无登录凭据请求不覆盖、缺失存储、403 分类与完整模拟流程。插件包装另做参数绑定、依赖文件和远程下载比对；包装本身仍需手机同步加载后确认。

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
