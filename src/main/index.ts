import { Outlook } from './services/outlook'
import {
  app,
  shell,
  BrowserWindow,
  clipboard,
  dialog,
  ipcMain,
  powerMonitor,
  protocol,
  safeStorage,
  session,
} from 'electron'
import { mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { ZodError } from 'zod'
import { DeviceStore } from './security/safe-storage'
import { Controller } from './services/controller'
import { SafeClipboard } from './services/clipboard'

const trial = !app.isPackaged
const root = trial
  ? join(app.getAppPath(), '.dev-profile', process.env.VAULTBOX_E2E === '1' ? 'e2e' : 'trial')
  : 'D:\\VaultBox'
try {
  if (process.platform !== 'win32') throw Error()
  const runtime = join(root, 'runtime')
  mkdirSync(runtime, { recursive: true })
  for (const key of ['userData', 'sessionData', 'crashDumps'] as const) app.setPath(key, runtime)
  app.setAppLogsPath(join(runtime, 'logs'))
  app.setAppUserModelId('local.vaultbox.desktop')
} catch {
  dialog.showErrorBox('VaultBox', 'D 盘或应用目录不可写，请检查磁盘与权限。')
  app.exit(1)
}
protocol.registerSchemesAsPrivileged([
  { scheme: 'vaultbox', privileges: { standard: true, secure: true, supportFetchAPI: true } },
])
const dev = trial && process.env.NODE_ENV === 'development' ? process.env.ELECTRON_RENDERER_URL : undefined
const origin =
  dev && /^http:\/\/(localhost|127\.0\.0\.1):\d+\/?$/.test(dev) ? new URL(dev).origin : 'vaultbox://app'
let win: BrowserWindow | undefined
let controller: Controller | undefined
let epoch = 0
let busy = false
const errors: Record<string, string> = {
  INVALID: '请检查输入的内容',
  INVALID_SMTP: '请检查邮箱地址、服务器与端口',
  LAST_EMAIL: '请先验证另一个邮箱，至少保留一个恢复邮箱',
  EMAIL_LIMIT: '最多可绑定 10 个邮箱',
  AUTH_FAILED: '凭据不正确，或密码库未通过完整性验证',
  INVALID_VAULT: '文件不完整或格式不受支持，请检查历史备份',
  INVALID_ENCRYPTION_INPUT: '数据已超过密码库容量限制',
  PASSWORD_POLICY: '主密码至少需要 12 个字符，不能全为空格',
  LOCKED: '密码箱已锁定',
  KDF_BUSY: '正在处理密钥，请稍后重试',
  DEVICE_UNAVAILABLE: '本机托管不可用，请用主密码解锁后重新验证邮箱',
  EMAIL_SEND_FAILED: '邮件发送失败，请检查 SMTP 配置、授权和网络',
  CODE_INVALID: '验证码错误或已失效',
  RESEND_COOLDOWN: '请在上次发送 60 秒后再试',
  RESET_EXPIRED: '重置许可已失效，请返回并重新验证',
  OAUTH_FAILED: 'Microsoft 授权失败，请核对邮箱、应用 ID 和桌面重定向地址',
  OAUTH_REQUIRED: 'Outlook.com 需要 OAuth2 访问令牌',
  INVALID_TOTP: '动态验证码密钥无效，请输入完整的 Base32 密钥',
  NEED_VAULT: '创建个人密码箱后可用',
  MISSING: '未找到这项内容，请刷新',
  CONFLICT: '文件已在外部变化，请锁定后重新打开',
  DUPLICATE: '板块名称已存在',
  EMPTY: '内容为空',
  BUSY: '正在处理上一项操作，请稍候',
  ENOSPC: '磁盘空间不足，未能保存',
  EACCES: '目录没有写入权限',
}
function lock() {
  epoch++
  controller?.lock()
  if (win && !win.isDestroyed()) win.webContents.send('vault:lock')
}
function isLocal(raw: string) {
  try {
    const u = new URL(raw)
    return u.protocol + '//' + u.host === origin && (u.pathname === '/' || u.pathname === '/index.html')
  } catch {
    return false
  }
}
const portals = new Map([
  ['qq','https://wx.mail.qq.com/account/index#/list'],
  ['netease','https://mail.163.com/'],
  ['gmail','https://myaccount.google.com/apppasswords'],
  ['outlook','https://entra.microsoft.com/#view/Microsoft_AAD_RegisteredApps/ApplicationsListBlade']
])
function register() {
  const c = controller!
  ipcMain.handle('vault:call', async (event, key: unknown, args: unknown) => {
    if (
      !win ||
      win.isDestroyed() ||
      event.sender !== win.webContents ||
      !event.senderFrame ||
      event.senderFrame !== win.webContents.mainFrame ||
      !isLocal(event.senderFrame.url) ||
      typeof key !== 'string' ||
      !Array.isArray(args) ||
      args.length > 5
    )
      return { error: '请求已拒绝' }
    if (key === 'mailPortal') {
      const url = typeof args[0]==='string' && portals.get(args[0])
      if(!url) return {error:'不支持该邮箱服务'}
      try { await shell.openExternal(url); return {} }
      catch { return {error:'无法打开默认浏览器，请检查系统设置'} }
    }
    if (key === 'lock') {
      lock()
      return {}
    }
    if (!Object.hasOwn(c.api, key)) return { error: '请求已拒绝' }
    const readOnly = [
      'state',
      'list',
      'detail',
      'totp',
      'reveal',
      'copy',
      'generate',
      'edit',
      'outlook',
    ].includes(key)
    if (!readOnly && busy) return { error: errors.BUSY }
    if (!readOnly) busy = true
    const saved = epoch
    try {
      if (c.timedOut()) {
        lock()
        throw Error('LOCKED')
      }
      const fn = c.api[key as keyof typeof c.api] as (...a: unknown[]) => Promise<unknown>
      const value = await fn(...args)
      if (saved !== epoch) throw Error('LOCKED')
      return { value }
    } catch (e) {
      const msg =
        e instanceof ZodError
          ? '输入格式不正确，请检查字段内容和长度'
          : e instanceof Error
            ? (errors[e.message] ?? errors[(e as NodeJS.ErrnoException).code || ''])
            : ''
      return { error: msg || '操作未完成，请检查文件、磁盘空间和权限' }
    } finally {
      if (!readOnly) busy = false
    }
  })
}
async function start() {
  const ses = session.fromPartition('vault-memory')
  ses.setPermissionRequestHandler((_wc, _permission, done) => done(false))
  ses.setPermissionCheckHandler(() => false)
  ses.webRequest.onBeforeRequest((details, cb) => {
    const ok =
      details.url.startsWith(origin + '/') ||
      (origin.startsWith('http:') && details.url.startsWith(origin.replace('http:', 'ws:') + '/'))
    cb({ cancel: !ok })
  })
  ses.protocol.handle('vaultbox', (request) => {
    const path = new URL(request.url).pathname
    const file = path === '/' ? 'index.html' : path.slice(1)
    if (!/^(index\.html|assets\/[A-Za-z0-9_.-]+\.(js|css|svg))$/.test(file))
      return new Response(null, { status: 404 })
    try {
      const type = file.endsWith('.js')
        ? 'text/javascript'
        : file.endsWith('.css')
          ? 'text/css'
          : file.endsWith('.svg')
            ? 'image/svg+xml'
            : 'text/html'
      return new Response(new Uint8Array(readFileSync(join(__dirname, '../renderer', file))), {
        headers: {
          'Content-Type': type + '; charset=utf-8',
          'Cache-Control': 'no-store',
          'Content-Security-Policy':
            "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
        },
      })
    } catch {
      return new Response(null, { status: 404 })
    }
  })
  controller = new Controller(
    join(root, 'data'),
    new DeviceStore(safeStorage),
    new SafeClipboard(clipboard),
    trial,
    new Outlook(join(root, 'data'), safeStorage, (url) => shell.openExternal(url)),
  )
  controller.resume()
  register()
  const w = (win = new BrowserWindow({
    width: 850,
    height: 560,
    minWidth: 790,
    minHeight: 490,
    show: false,
    frame: true,
    useContentSize: true,
    title: 'VaultBox',
    icon: trial ? join(__dirname, '../../build/icon.ico') : undefined,
    backgroundColor: '#f5f5f7',
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      session: ses,
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      devTools: false,
      webSecurity: true,
      webviewTag: false,
      spellcheck: false,
      allowRunningInsecureContent: false,
    },
  }))
  w.removeMenu()
  w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  w.webContents.on('will-navigate', (e) => e.preventDefault())
  w.webContents.on('will-attach-webview', (e) => e.preventDefault())
  w.webContents.on('before-input-event', (_e, i) => {
    if (i.type === 'keyDown' && i.control && i.key.toLowerCase() === 'l') lock()
    else controller?.active()
  })
  w.webContents.on('input-event', (_e, i) => {
    if (['mouseDown', 'mouseWheel', 'mouseMove', 'touchStart'].includes(i.type)) controller?.active()
  })
  w.webContents.on('render-process-gone', () => {
    lock()
    w.close()
  })
  w.on('close', () => {
    epoch++
    void controller?.lock(true)
  })
  w.on('closed', () => {
    win = undefined
  })
  powerMonitor.on('lock-screen', lock)
  powerMonitor.on('suspend', lock)
  setInterval(() => {
    if (controller?.timedOut()) lock()
  }, 1000).unref()
  await w.loadURL(origin + '/')
  w.show()
}
if (!app.requestSingleInstanceLock()) app.quit()
else {
  app.on('second-instance', () => {
    if (win?.isMinimized()) win.restore()
    win?.show()
    win?.focus()
  })
  app.on('window-all-closed', () => app.quit())
  let cleared = false
  app.on('before-quit', (e) => {
    if (!cleared && controller) {
      e.preventDefault()
      void controller.lock(true).finally(() => {
        cleared = true
        app.quit()
      })
    }
  })
  app
    .whenReady()
    .then(start)
    .catch(() => {
      dialog.showErrorBox('VaultBox', '无法启动，请检查程序文件和 D 盘目录访问权限。')
      app.exit(1)
    })
}
