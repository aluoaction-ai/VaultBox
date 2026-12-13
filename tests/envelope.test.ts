import { randomBytes } from 'node:crypto'
import { beforeAll, expect, it } from 'vitest'
import { createVault, VaultSession, vaultInfo, type CreatedVault } from '../src/main/security/envelope'
import { DeviceStore } from '../src/main/security/safe-storage'

const secret = () => randomBytes(32).toString('hex')
const password = secret()
const data = Buffer.from(JSON.stringify({ field: secret(), label: '测试数据' }))
let initial: CreatedVault
beforeAll(async () => {
  initial = await createVault(data, password)
}, 30000)
const modified = (change: (header: Record<string, unknown>) => void) => {
  const obj = JSON.parse(initial.file.toString())
  change(obj)
  return Buffer.from(JSON.stringify(obj))
}
it('round trips, never includes secrets, invalidates session on lock', async () => {
  const { file } = initial
  for (const text of [data, password]) expect(file.includes(text)).toBe(false)
  expect(JSON.parse(file.toString())).not.toHaveProperty('recovery')
  expect(initial).not.toHaveProperty('recoveryKey')
  const session = await VaultSession.unlock(file, password)
  expect(session.read(file)).toEqual(data)
  const saved = session.save(file, data)
  expect(vaultInfo(saved).revision).toBe(2)
  expect(session.read(saved)).toEqual(data)
  expect(JSON.parse(saved.toString()).payload.iv).not.toEqual(JSON.parse(file.toString()).payload.iv)
  session.lock()
  expect(() => session.read(file)).toThrow('LOCKED')
  expect(() => session.save(file, data)).toThrow('LOCKED')
})
it('rejects incorrect primary credentials', async () => {
  await expect(VaultSession.unlock(initial.file, secret())).rejects.toThrow('AUTH_FAILED')
})
it('rejects revisions, device fields and swapped key slots', async () => {
  const session = await VaultSession.unlock(initial.file, password)
  for (const file of [
    modified((h) => {
      h.revision = 99
    }),
    modified((h) => {
      h.device = randomBytes(32).toString('base64')
    }),
    modified((h) => {
      ;[h.password, h.recovery] = [h.recovery, h.password]
    }),
  ])
    expect(() => session.read(file)).toThrow()
  session.lock()
})
it('rejects unsupported versions, altered work factor and damaged files', () => {
  for (const file of [
    modified((h) => {
      h.version = 3
    }),
    modified((h) => {
      h.suite = 'scrypt-2147483648-8-1'
    }),
    modified((h) => {
      h.extra = true
    }),
    initial.file.subarray(0, 30),
    Buffer.alloc(25 * 1024 * 1024),
  ])
    expect(() => vaultInfo(file)).toThrow('INVALID_VAULT')
})
it('rewraps the primary slot without creating offline slots', async () => {
  const session = await VaultSession.unlock(initial.file, password)
  const next = secret()
  const file = await session.changePassword(initial.file, password, next)
  session.lock()
  await expect(VaultSession.unlock(file, password)).rejects.toThrow('AUTH_FAILED')
  const reopened = await VaultSession.unlock(file, next)
  expect(reopened.read(file)).toEqual(data)
  reopened.lock()
  expect(JSON.parse(file.toString())).not.toHaveProperty('recovery')
})
it('fails closed when DPAPI is unavailable', () => {
  const store = new DeviceStore({
    isEncryptionAvailable: () => false,
    encryptString: () => {
      throw new Error('unreachable')
    },
    decryptString: () => {
      throw new Error('unreachable')
    },
  })
  expect(() => store.readProfiles('x', Buffer.alloc(0), null)).toThrow('DEVICE_UNAVAILABLE')
  expect(() => store.unwrapAfterVerification('x', Buffer.alloc(0), null)).toThrow('DEVICE_UNAVAILABLE')
})
