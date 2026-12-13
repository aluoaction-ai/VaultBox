const { app, BrowserWindow } = require('electron')
const { writeFileSync, mkdirSync } = require('node:fs')
const { join } = require('node:path')
const dir = join(__dirname, '../.dev-profile/asset-builder')
mkdirSync(dir, { recursive: true })
app.setPath('userData', dir)
function draw() {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 256
  const ctx = canvas.getContext('2d')
  function circle(r, fill) {
    ctx.beginPath()
    ctx.arc(128, 128, r, 0, Math.PI * 2)
    ctx.fillStyle = fill
    ctx.fill()
  }
  function gradient(...colors) {
    const g = ctx.createLinearGradient(74, 0, 168, 255)
    colors.forEach((s, i) => g.addColorStop(i / (colors.length - 1), s))
    return g
  }
  ctx.beginPath()
  ctx.roundRect(4, 4, 248, 248, 63)
  ctx.fillStyle = gradient('#9ddfff', '#3296ff', '#1375f5', '#084cce')
  ctx.fill()
  ctx.shadowBlur = 9
  ctx.shadowColor = '#18387688'
  ctx.shadowOffsetY = 6
  circle(87, gradient('#fff', '#badbff'))
  ctx.shadowColor = 'transparent'
  circle(78, '#eff8ff')
  for (let i = 0; i < 40; i++) {
    ctx.save()
    ctx.translate(128, 128)
    ctx.rotate((i * Math.PI) / 20)
    ctx.fillStyle = '#598bd1'
    ctx.fillRect(-1.5, -73, 3, i % 5 ? 12 : 18)
    ctx.restore()
  }
  circle(46, gradient('#82cdff', '#1678fa', '#0856be'))
  ctx.beginPath()
  ctx.arc(128, 119, 13, 0, Math.PI * 2)
  ctx.fillStyle = '#fff'
  ctx.fill()
  ctx.beginPath()
  ctx.roundRect(121, 122, 14, 32, 5)
  ctx.fill()
  return canvas.toDataURL('image/png').split(',')[1]
}
app
  .whenReady()
  .then(async () => {
    const w = new BrowserWindow({
      show: false,
      webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false },
    })
    await w.loadURL('about:blank')
    const png = Buffer.from(await w.webContents.executeJavaScript('(' + draw.toString() + ')()'), 'base64')
    const header = Buffer.alloc(22)
    header.writeUInt16LE(1, 2)
    header.writeUInt16LE(1, 4)
    header.writeUInt16LE(1, 10)
    header.writeUInt16LE(32, 12)
    header.writeUInt32LE(png.length, 14)
    header.writeUInt32LE(22, 18)
    writeFileSync(join(__dirname, 'icon.ico'), Buffer.concat([header, png]))
    app.exit(0)
  })
  .catch(() => app.exit(1))
