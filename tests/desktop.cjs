const { app } = require('electron')
const { writeFileSync, appendFileSync, mkdirSync } = require('node:fs')
const { join, resolve } = require('node:path')
const { randomBytes } = require('node:crypto')
const root = resolve(__dirname, '..'),
  log = join(root, '.dev-profile', 'ui-check.txt')
mkdirSync(join(root, '.dev-profile'), { recursive: true })
writeFileSync(log, 'start\n')
const report = (s) => appendFileSync(log, s + '\n')
process.env.VAULTBOX_E2E = '1'
const isolated = join(root, '.dev-profile', 'ui-' + Date.now())
app.getAppPath = () => isolated
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const exit = (n) => {
  report('exit ' + n)
  app.exit(n)
}
setTimeout(() => {
  report('timeout')
  exit(2)
}, 85000).unref()
app.on('browser-window-created', (_, w) => {
  w.show = () => {}
  const wc = w.webContents
  wc.setBackgroundThrottling(false)
  wc.on('console-message', (_e, d) => {
    if (d.level === 'error') report(d.message.slice(0, 400))
  })
  wc.on('preload-error', () => report('preload error'))
  wc.on('did-fail-load', (_e, num, desc) => report('load ' + num + ' ' + desc))
  wc.once('did-finish-load', () =>
    run(w).then(
      () => exit(0),
      (e) => {
        report(String(e.message).slice(0, 180))
        exit(1)
      },
    ),
  )
})
// This test process uses an in-memory delivery sink. No live SMTP connection.
const delivered = new Map()
require('nodemailer').createTransport = () => ({
  async sendMail(message) {
    if (!message.to.endsWith('@example.invalid')) throw Error('test recipient required')
    delivered.set(message.to, message.text.match(/\b\d{6}\b/)[0])
    return { accepted: [message.to], rejected: [] }
  },
  close() {},
})
const opened=[]
require('electron').shell.openExternal=async url=>{opened.push(url)}
require('../out/main/index.js')
async function run(w) {
  const js = (code) => w.webContents.executeJavaScript(code)
  const capture = async (name) => {
    await js('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))')
    await wait(450)
    const pic = await w.webContents.capturePage(undefined, { stayHidden: true })
    writeFileSync(join(root, '.dev-profile', name + '.png'), pic.toPNG())
    report(name + ' ' + JSON.stringify(pic.getSize()))
  }
  async function until(selector) {
    for (let i = 0; i < 60; i++) {
      if (await js('!!document.querySelector(' + JSON.stringify(selector) + ')')) return
      await wait(100)
    }
    throw Error('missing ' + selector)
  }
  const click = async (s) => {
    await until(s)
    await js('document.querySelector(' + JSON.stringify(s) + ').click()')
    await wait(200)
  }
  const fill = async (s, value) =>
    js(
      '(' +
        String((s, value) => {
          const el = document.querySelector(s)
          Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, value)
          el.dispatchEvent(new Event('input', { bubbles: true }))
        }) +
        ')(' +
        JSON.stringify(s) +
        ',' +
        JSON.stringify(value) +
        ')',
    )
  await wait(800)
  report('bridge ' + (await js('typeof window.vaultbox')))
  if (!w.isMinimizable() || !w.isMaximizable() || !w.isClosable() || await js('!!document.querySelector(".lights")')) throw Error('window controls')
  report('Windows window controls PASS')
  await capture('welcome')
  await click('.demoLink')
  await until('.otpText')
  await capture('demo')
  for (const [width,height] of [[780,460],[1210,803],[850,560]]) {
    w.setContentSize(width,height)
    await wait(250)
    const clipped = await js(`[...document.querySelectorAll('.workspace,.sidebar,.middle,main,.detailScroll,.searchTools,.toolbar,.otp,.fieldRow,.listItem')].filter(el=>el.scrollWidth>el.clientWidth+2).map(el=>el.className)`)
    if (clipped.length) throw Error('overflow '+width+' '+clipped.join(','))
  }
  report('compact and expanded layouts PASS')
  await click('.brand button.icon')
  await until('.app.dark')
  await wait(300)
  await capture('dark')
  await click('.bottomNav .navItem:nth-child(2) button')
  await until('.identity .badge.red')
  if ((await js("document.querySelectorAll('.listItem').length")) !== 1) throw Error('filter')
  await capture('api')
  await fill('input[type="search"]', 'OpenAI')
  await until('.identity .badge.green')
  await fill('input[type="search"]', '')
  await click('.addGroup')
  await fill('dialog input', 'Personal')
  await capture('group-order')
  await click('dialog .primary')
  await until('button[title="管理Personal"]')
  if (!await js('document.querySelectorAll(".sidescroll .navItem")[1].textContent.includes("Personal")')) throw Error('pin')
  await click('button[title="管理Personal"]')
  await js('(()=>{const el=document.querySelector("dialog select");el.value="normal";el.dispatchEvent(new Event("change",{bubbles:true}))})()')
  await click('dialog .primary')
  if (!await js('Array.from(document.querySelectorAll(".sidescroll .navItem")).at(-1).textContent.includes("Personal")')) throw Error('unpin')
  report('expired API, global search, custom group and pinning PASS')
  await click('.add')
  await until('.editor')
  await capture('edit')
  await fill('[aria-label="名称 / 平台"]', 'Demo test')
  await click('.editor .primary')
  await until('.identity')
  await click('.navSettings')
  await until('.settingRow')
  await capture('settings')
  await click('.listFoot button')
  await until('.authCard')
  const pw = randomBytes(16).toString('hex')
  await fill('form .secretInput:first-child input', pw)
  await fill('form .secretInput:nth-child(2) input', pw)
  await click('form .primary')
  await until('.bindingCard')
  await capture('enrollment')
  for(const [id,host] of Object.entries({qq:'wx.mail.qq.com',netease:'mail.163.com',gmail:'myaccount.google.com',outlook:'entra.microsoft.com'})){
    await js('(()=>{const el=document.querySelector(".bindForm select");el.value="'+id+'";el.dispatchEvent(new Event("change",{bubbles:true}))})()')
    await click('.mailPortal')
    if(new URL(opened.pop()).hostname!==host)throw Error('wrong portal')
  }
  if(await js('window.vaultbox.mailPortal("https://example.invalid").then(()=>true,()=>false)'))throw Error('unsafe link')
  await js('(()=>{const el=document.querySelector(".bindForm select");el.value="qq";el.dispatchEvent(new Event("change",{bubbles:true}))})()')
  report('four fixed mail portals PASS')
  if (await js('window.vaultbox.list("all","").then(()=>true,()=>false)')) throw Error('premature access')
  async function bind(address, existing) {
    await until('.bindForm')
    await fill('.bindForm input[type=email]', address)
    await fill('.bindForm input[aria-label="邮箱 SMTP 授权码"]', randomBytes(16).toString('hex'))
    await click('.bindForm .sendCode')
    await until('.bindForm .sendCode:disabled')
    if (!delivered.get(address)) throw Error('no simulated delivery')
    await fill('.bindForm input[aria-label="邮箱验证码"]', delivered.get(address))
    if (existing) await fill('.bindForm input[aria-label="当前主密码"]', pw)
    await click('.bindForm .primary')
  }
  await bind('first@example.invalid', false)
  await until('.workspace')
  await click('.add')
  await fill('[aria-label="名称 / 平台"]', 'Synthetic sample')
  await fill('[aria-label="登录账号 / 邮箱"]', 'test@example.invalid')
  await fill('[aria-label="密码"]', randomBytes(15).toString('hex'))
  await click('.editor .primary')
  await until('.identity')
  await click('[title="立即锁定 Ctrl+L"]')
  await until('.authCard')
  await capture('unlock')
  if (!await js('document.querySelector(".authCard .check input").checked')) throw Error('remember option')
  await fill('input[type=password]', pw)
  await click('form .primary')
  await until('.identity')
  if (!(await js('document.querySelector(".identity h1").innerText==="Synthetic sample"')))
    throw Error('data mismatch')
  if (!await js('window.vaultbox.state().then(s=>s.loginUntil>Date.now())')) throw Error('no session')
  report('save lock unlock PASS')
  await click('.toolbar .secondary')
  await fill('[aria-label="名称 / 平台"]', 'Changed test')
  await click('.editor .primary')
  await until('.identity')
  await click('.navSettings')
  await click('.settingRow:last-child button.secondary')
  await until('.editScroll select')
  await fill('.editScroll input[type=password]', pw)
  await click('.editScroll .check input')
  await click('.editScroll .primary')
  await until('.identity')
  if (!(await js('document.querySelector(".identity h1").innerText==="Synthetic sample"')))
    throw Error('restoration mismatch')
  report('edit and snapshot recovery PASS')
  await click('.navSettings')
  await click('.settingRow:nth-child(2) button.secondary')
  await click('.addEmail')
  await bind('second@example.invalid', true)
  await until('.addEmail')
  await capture('mailboxes')
  await click('[title="立即锁定 Ctrl+L"]')
  await click('.authLinks button')
  await until('form select')
  await js(
    '(()=>{const s=document.querySelector("form select");s.value="1";s.dispatchEvent(new Event("change",{bubbles:true}))})()',
  )
  await click('form .sendCode')
  await capture('recovery-choice')
  await fill('input[aria-label="验证凭据"]', delivered.get('second@example.invalid'))
  await click('form .primary')
  await until('input[aria-label="再次输入主密码"]')
  report('selected backup address with two active mailboxes PASS')
  await click('.authCard .demoLink')
  await until('input[aria-label="输入主密码"]')
  await fill('input[type=password]', pw)
  await click('form .primary')
  await until('.navSettings')
  await click('.navSettings')
  await click('.settingRow:nth-child(2) button.secondary')
  await click('[title="解除绑定"]')
  await fill('.editScroll input[type=password]', pw)
  await click('.editScroll .danger')
  await until('.editScroll .addEmail')
  report('multi-email verification and removal PASS')
  await click('[title="立即锁定 Ctrl+L"]')
  await click('.authLinks button')
  await click('form .sendCode')
  await fill('input[aria-label="验证凭据"]', delivered.get('second@example.invalid'))
  await click('form .primary')
  await until('input[aria-label="确认新主密码"],input[aria-label="再次输入主密码"]')
  const next = randomBytes(16).toString('hex')
  await fill('form .secretInput:first-child input', next)
  await fill('form .secretInput:nth-child(2) input', next)
  await click('form .primary')

  await until('.identity')
  if (
    !(await js(
      'window.vaultbox.state().then(s=>s.emails.length===1&&s.emails[0]==="second@example.invalid")',
    ))
  )
    throw Error('email lost after reset')
  report('backup email reset PASS')
  await js('window.vaultbox.lock()')
  await wait(300)
  if (!(await js('window.vaultbox.list("all","").then(()=>false,()=>true)'))) throw Error('lock failed')
  report('locked access denied PASS')
}
