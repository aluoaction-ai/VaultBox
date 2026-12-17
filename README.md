# VaultBox 1.1.0 · Windows 10 / 11 x64

本地加密密码管理器，支持账号、TOTP、备用码、API Key 和多邮箱找回。运行安装包前请确认 D 盘可写。安装程序未签名，请先核对发布页 SHA-256。

## 使用

- 开发版欢迎页可直接打开示例库，数据只存在内存中。退出、锁定或关闭程序即清空修改。
- 创建个人试用库后，入口会变为解锁页。主密码至少 12 个字符。输入两次主密码后，验证第一个恢复邮箱。未验证前不会保存新密码库，也不能进入个人库。已有的未绑定旧版库，请用原主密码登录并验证邮箱。成功后会自动保留一份原版快照。
- 顶部加号或 Ctrl+N 新建条目，Ctrl+K 全局搜索，Ctrl+L 立即锁定。新建自定义板块默认排在「全部」下方。悬停后点「…」可选择置顶或放入「我的板块」，并选择第一位或排在指定板块之后。置顶后请继续使用 1.1.0 或更高版本。删除板块会把条目移入其他应用。
- 动态验证码使用 Base32 密钥，6 位、30 秒、SHA-1。API 状态和额度由用户录入，按本机日期在到期日次日自动标红，不会联网查询余额。
- 设置可修改主密码、调整无操作锁定时长、控制剪贴板清除、管理邮箱恢复和恢复历史快照。Windows 剪贴板历史及第三方工具可能保留副本。
- 建议先用测试信息体验。当前开发版未经独立安全审计。

## 本机免登录

登录时默认勾选 24 小时免登录。有效期从验证成功开始，重开或保存不会延长，期间暂停闲置锁定。设置里可以看到到期时间。取消勾选即可按原来的闲置时间锁定。Ctrl+L、运行中系统锁屏或休眠、改密、恢复快照和修改已绑定邮箱会提前结束免登录。应用关闭后无法接收系统锁屏事件。

本机登录凭据由 Windows safeStorage 保护，绑定当前密码库文件，不保存主密码。有效期内能使用同一 Windows 账户的人可以直接打开密码箱。共享电脑请取消勾选。离开时先按 Ctrl+L。

## 数据与恢复

使用自带卸载程序会保留密码库、设备托管文件和历史快照，移除临时登录凭据。重装后用原主密码解锁。备份前先锁定并退出，再复制整个 data 目录到安全的独立存储，排除 login.enc。手动删除目录会丢失其中的数据。

| 内容 | 位置 |
| --- | --- |
| 开发工程及依赖 | 项目根目录 |
| 试用数据 | .dev-profile\trial\data |
| 试用运行环境 | .dev-profile\trial\runtime |
| 正式程序目录 | D:\VaultBox |
| 正式密码库目录 | D:\VaultBox\data |

试用库与正式库分开，试用数据不会自动转入正式库。保留个人试用数据时，先退出应用再备份整个试用数据目录。不要上传密码库或密钥到代码仓库。保留旧快照也意味着当时的主密码和离线密钥仍可能解开那些旧版本。同盘快照不能防止整块硬盘故障。

每次数据修改都会在同一目录写入新密文、刷盘、认证解密、备份旧版、重命名替换、复核，并保留最近十个加密历史版本。锁屏也提供备份恢复入口。异常中断留下的临时文件需要验证后才可恢复。

正常改密保留已验证邮箱。通过邮箱找回时必须先重设主密码，系统会更新数据密钥并保留所有已绑定邮箱。新版不再生成离线恢复码。Windows 本机托管只在系统密钥保护可用时启用，同一用户权限的恶意程序仍可能访问其内容。重装 Windows、切换用户或本机托管文件丢失后，邮箱可能无法恢复密码箱，此时必须使用主密码。登录后在设置中重新绑定邮箱。

## 邮箱配置

在绑定页选择邮箱，点击授权码旁的按钮，用默认浏览器进入官方页面。QQ 邮箱在账号与安全中开启 SMTP，163 登录后进入设置中的 POP3/SMTP/IMAP，Gmail 按账号条件创建应用专用密码。Outlook 使用微软应用注册和授权。自定义服务器请向服务商查询。请勿将授权码发给任何人。

QQ、163、Gmail 可选择预设后填写邮箱和适用的 SMTP 授权码或应用专用密码，首次绑定输入收到的 6 位验证码即可。设置 → 邮箱找回 → 管理 → 添加恢复邮箱，可以继续添加备用邮箱，每个邮箱都需单独配置并收取验证码，同时确认主密码。共可绑定 1 至 10 个邮箱。建议至少两个，且在密码箱外能独立登录。具体服务是否开放以邮箱账号设置为准。Outlook.com 需配置本人可用的 Microsoft 个人账号桌面公共客户端 ID 和 http://localhost 重定向地址，并授权 SMTP.Send。访问令牌到期后尝试静默刷新，授权被撤销、策略变更或长期未使用导致刷新失败时需要重新登录绑定。自定义 SMTP 的手动 OAuth2 令牌需自行更新。

忘记主密码时选择任意已验证邮箱，发送验证码后 5 分钟内输入，最多尝试 5 次。同一邮箱 60 秒内只能发送一次。发送新验证码将作废旧验证码。邮箱间为任选一种找回方式，日常解锁只需主密码。解绑需要主密码，最后一个邮箱无法直接移除。

## 开发与验证

在 Windows 上安装 Node.js 24 LTS、Git for Windows，在项目根目录执行以下命令。

```powershell
npm.cmd ci
node .\node_modules\electron\install.js
npm.cmd run typecheck
npm.cmd test
& .\tests\windows-smoke.ps1
npm.cmd run build
& .\node_modules\.bin\electron.cmd .\tests\desktop.cjs
& .\node_modules\.bin\electron.cmd .
# 关闭试用窗口后构建安装包和便携版，两者使用相同的正式数据目录
npm.cmd run dist
```

测试使用独立目录和合成数据。邮件传输测试只监听本机回环地址，以 Git for Windows 自带的 OpenSSL 生成临时证书。真实邮箱服务和 Microsoft 账号授权须由账号所有者自行验证。

## 开源许可与致谢

VaultBox 自有代码采用 [MIT](LICENSE)。感谢 [Electron](https://github.com/electron/electron)、[React](https://github.com/facebook/react)、[Tailwind CSS](https://github.com/tailwindlabs/tailwindcss)、[Lucide](https://github.com/lucide-icons/lucide) 与 Cole Bemis 的 [Feather](https://github.com/feathericons/feather)。动态码使用 Héctor Molinero Fernández 的 [OTPAuth](https://github.com/hectorm/otpauth)，邮件与微软授权使用 [Nodemailer](https://github.com/nodemailer/nodemailer) 和 [Microsoft MSAL](https://github.com/AzureAD/microsoft-authentication-library-for-js)。

第三方组件保留各自许可。详见 [作者、版本与许可原文](THIRD_PARTY_NOTICES.txt)。安装目录另附 Electron 与 Chromium 的许可文件。请勿向公开仓库上传个人数据、日志或邮箱授权码。
