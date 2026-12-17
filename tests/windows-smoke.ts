import { app, safeStorage } from 'electron'
import { randomBytes } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import assert from 'node:assert/strict'
import { createVault, VaultSession, EmailRecovery } from '../src/main/security/envelope'
import { DeviceStore } from '../src/main/security/safe-storage'

// Separate runs exercise the same Windows user profile in different processes.
const root = resolve(__dirname, '../../windows-test')
mkdirSync(root, { recursive: true })
app.setPath('userData', root)
app.setPath('sessionData', root)
app.disableHardwareAcceleration()
const testFile = join(root, 'fixture.enc')
const deviceFile = join(root, 'fixture-device.enc')
const mark = (state: string) => writeFileSync(join(root, 'status.txt'), state)
const random = () => randomBytes(32).toString('hex')
const fixture = Buffer.from('VaultBox Windows synthetic fixture')
async function run() {
  assert.equal(process.platform, 'win32')
  assert.equal(safeStorage.isEncryptionAvailable(), true)
  const os = new DeviceStore(safeStorage)
  if (process.argv.includes('--prepare')) {
    const password = random()
    const { file } = await createVault(fixture, password)
    const session = await VaultSession.unlock(file, password)
    const result = await session.configureDevice(file, os, [
      {
        address: 'test@example.invalid',
        host: 'smtp.example.invalid',
        port: 465,
        tls: 'implicit',
        auth: 'password',
        credential: random(),
      },
      {
        address: 'backup@example.invalid',
        host: 'smtp.example.invalid',
        port: 465,
        tls: 'implicit',
        auth: 'password',
        credential: random(),
      },
    ])
    session.lock()
    assert.ok(result.deviceFile)
    assert.ok(!result.deviceFile.includes('example.invalid'))
    const ticket = os.issueLogin(result.file, Date.now())
    writeFileSync(join(root, 'login.enc'), ticket)
    writeFileSync(testFile, result.file)
    writeFileSync(deviceFile, result.deviceFile)
    mark('PREPARED')
    return
  }
  const file = readFileSync(testFile)
  const device = readFileSync(deviceFile)
  const ticket = readFileSync(join(root, 'login.enc'))
  const resumed = VaultSession.resume(file, device, os, ticket)
  assert.deepEqual(resumed.session.read(file), fixture)
  resumed.session.lock()
  ticket[0] = ticket[0]! ^ 1
  assert.throws(() => VaultSession.resume(file, device, os, ticket))
  let code = ''
  const recovery = new EmailRecovery(os, async (profile, sent) => {
    assert.equal(profile.address, 'backup@example.invalid')
    code = sent
  })
  const changed = Buffer.from(device)
  changed[0] = changed[0]! ^ 1
  let attempted = false
  const tampered = new EmailRecovery(os, async () => {
    attempted = true
  })
  await assert.rejects(tampered.send(file, changed), /EMAIL_SEND_FAILED/)
  assert.equal(attempted, false)
  await recovery.send(file, device, 1)
  assert.match(code, /^\d{6}$/)
  assert.throws(() => recovery.verify(file, device, 'invalid', 1))
  const grant = recovery.verify(file, device, code, 1)
  assert.throws(() => recovery.verify(file, device, code, 1))
  const password = random()
  const result = await grant.reset(file, password)
  const unlocked = await VaultSession.unlock(result.file, password)
  assert.deepEqual(unlocked.read(result.file), fixture)
  unlocked.lock()
  mark('PASS')
}
app
  .whenReady()
  .then(run)
  .then(() => app.exit(0))
  .catch(() => {
    mark('FAIL')
    app.exit(1)
  })
