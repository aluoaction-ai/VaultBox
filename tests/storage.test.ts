import { seal } from '../src/main/security/crypto'
import { derive, KDF } from '../src/main/security/kdf'
import { blank } from '../src/main/services/model'
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, writeFileSync, rmSync } from 'node:fs'
import { randomBytes, randomUUID } from 'node:crypto'
import { resolve, join } from 'node:path'
import { afterEach, it, expect, vi } from 'vitest'
import { atomic, VaultStore } from '../src/main/storage/vault-store'
import { Controller } from '../src/main/services/controller'
import { SafeClipboard } from '../src/main/services/clipboard'
import { DeviceStore } from '../src/main/security/safe-storage'
import { emptyEntry, apiState } from '../src/shared/types'

const base = resolve('.dev-profile', 'unit-tests')
mkdirSync(base, { recursive: true })
const created: string[] = []
function folder() {
  const dir = mkdtempSync(join(base, 'vb-'))
  created.push(dir)
  return dir
}
afterEach(() => {
  vi.useRealTimers()
  for (const path of created.splice(0)) {
    if (!path.startsWith(base + '\\vb-') && !path.startsWith(base + '/vb-'))
      throw Error('unexpected test directory')
    rmSync(path, { recursive: true })
  }
})
function make(path: string) {
  const port = { readText: async () => '', writeText: async () => {}, clear: () => {} }
  return new Controller(path, device, new SafeClipboard(port), true, undefined, async (profile, code) => {
    outbox.set(profile.address, code)
  })
}
const outbox = new Map<string, string>()
const device = new DeviceStore({
  isEncryptionAvailable: () => true,
  encryptString: (text) => Buffer.from(text).reverse(),
  decryptString: (input) => Buffer.from(input).reverse().toString(),
})
function profile(address: string) {
  return {
    address,
    host: 'smtp.example.invalid',
    credential: randomUUID(),
    auth: 'password' as const,
    port: 465,
    tls: 'implicit' as const,
  }
}
async function create(c: Controller, pw: string) {
  await c.api.create(pw)
  const mail = profile('first@example.invalid')
  await c.api.bindSend(mail)
  await c.api.bind(mail, outbox.get(mail.address)!, '')
}
it('retains previous bytes on failed temporary-file verification', () => {
  const target = join(folder(), 'vault.enc')
  writeFileSync(target, 'old')
  expect(() =>
    atomic(target, Buffer.from('next'), () => {
      throw Error('rejected')
    }),
  ).toThrow('rejected')
  expect(readFileSync(target, 'utf8')).toBe('old')
})
it('rotates only ten authenticated prior versions, restores and prevents stale writes', async () => {
  const dir = folder(),
    c = make(dir),
    store = new VaultStore(dir),
    pw = randomBytes(20).toString('hex')
  await create(c, pw)
  const entry = emptyEntry('ai', 'api')
  entry.name = 'Demo'
  entry.secret = randomUUID()
  entry.notes = 'Quota Tag'
  entry.expiry = '2001-01-01'
  const id = await c.api.save(entry)
  for (let i = 0; i < 12; i++) {
    const item = await c.api.edit(id)
    item.name = 'Key ' + i
    await c.api.save(item)
  }
  expect(store.snapshots()).toHaveLength(10)
  for (const s of store.snapshots()) expect(store.snapshot(s.name).includes(entry.secret)).toBe(false)
  expect(store.load().includes(entry.secret)).toBe(false)
  expect((await c.api.list('expired', 'tag KEY')).items).toHaveLength(1)
  expect(JSON.stringify(await c.api.detail(id))).not.toContain(entry.secret)
  expect(JSON.stringify(await c.api.list('all', ''))).not.toContain(entry.secret)
  await c.lock()
  await expect(c.api.edit(id)).rejects.toThrow('LOCKED')
  const reopened = make(dir)
  await reopened.api.unlock(pw)
  expect((await reopened.api.edit(id)).name).toBe('Key 11')
  const saved = store.snapshots()[0]!.name
  await expect(reopened.api.restore(saved, 'wrong')).rejects.toThrow()
  await reopened.api.restore(saved, pw)
  expect((await reopened.api.edit(id)).name).toBe('Key 10')
  expect(store.snapshots()).toHaveLength(10)
  writeFileSync(store.main, 'changed')
  await expect(reopened.api.remove(id)).rejects.toThrow('CONFLICT')
  expect((await reopened.api.edit(id)).name).toBe('Key 10')
  expect(readFileSync(store.main, 'utf8')).toBe('changed')
  await reopened.lock()
})
it('requires authenticated recovery when a file is damaged or absent', async () => {
  const dir = folder(),
    c = make(dir),
    store = new VaultStore(dir)
  const pw = randomBytes(16).toString('hex')
  await create(c, pw)
  await c.api.save({ ...emptyEntry(), name: 'original' })
  await c.api.save({ ...emptyEntry(), name: 'second' })
  await c.lock()
  writeFileSync(store.main, 'damaged')
  await expect(c.api.unlock(pw)).rejects.toThrow()
  await expect(c.api.create(pw)).rejects.toThrow('CONFLICT')
  await c.api.restore(store.snapshots()[0]!.name, pw)
  expect((await c.api.list('all', '')).items).toHaveLength(1)
  await c.lock()
  const path = folder(),
    d = make(path)
  writeFileSync(join(path, 'vault.enc.' + randomUUID() + '.tmp'), store.load())
  await expect(d.api.create(pw)).rejects.toThrow('CONFLICT')
  await d.api.restore((await d.api.state()).backups[0]!.name, pw)
  expect((await d.api.list('all', '')).items).toHaveLength(1)
  await d.lock()
})
it('supports groups, editing, search, custom fields, recovery flags, deletes and in-memory demo isolation', async () => {
  const path = folder(),
    c = make(path)
  await c.api.demo()
  const group = await c.api.group('add', '', '私用')
  await expect(c.api.group('add', '', '私用')).rejects.toThrow()
  await c.api.group('rename', group, '工作')
  const id = await c.api.save({
    ...emptyEntry(group),
    name: 'Work',
    tags: ['测试'],
    notes: 'review',
    login: 'mail',
    codes: [{ value: 'one', used: false }],
    fields: [{ name: 'code', value: 'two' }],
  })
  await c.api.toggle(id, 0)
  await c.api.toggle(id, -1)
  expect((await c.api.detail(id)).codes[0]).toBe(true)
  expect(await c.api.reveal({ id, key: 'field', index: 0 })).toBe('two')
  expect((await c.api.list('fav', '测试 mail review')).items[0]?.id).toBe(id)
  await c.api.group('delete', group, '')
  expect((await c.api.detail(id)).category).toBe('other')
  await c.api.remove(id)
  await expect(c.api.detail(id)).rejects.toThrow('MISSING')
  await c.lock()
  expect(readdirSync(path)).toEqual(['backups'])
})
it('expiry is inclusive until the end of the local date, explicit expiry wins', () => {
  expect(apiState({ expiry: '2026-10-10', status: '备用' }, '2026-10-10')).toBe('备用')
  expect(apiState({ expiry: '2026-10-10', status: '备用' }, '2026-10-11')).toBe('已过期')
  expect(apiState({ expiry: '2028-10-10', status: '已过期' }, '2026-10-11')).toBe('已过期')
})
it('removes owned text after thirty seconds and leaves newer clipboard data untouched', async () => {
  vi.useFakeTimers()
  let content = ''
  const clip = new SafeClipboard({
    readText: async () => content,
    writeText: async (v) => {
      content = v
    },
    clear: () => {
      content = ''
    },
  })
  await clip.copy('demo', true)
  await vi.advanceTimersByTimeAsync(29999)
  expect(content).toBe('demo')
  await vi.advanceTimersByTimeAsync(1)
  expect(content).toBe('')
  await clip.copy('abc', true)
  content = 'user text'
  await vi.advanceTimersByTimeAsync(31000)
  expect(content).toBe('user text')
  await clip.copy('no timer', false)
  await clip.clear()
  expect(content).toBe('no timer')
})
it('validates inactivity thresholds, expires and invalidates session', async () => {
  const c = make(folder())
  await c.api.demo()
  vi.useFakeTimers()
  await c.api.settings({ idle: 2, wipe: true, dark: false })
  c.active()
  vi.advanceTimersByTime(119999)
  expect(c.timedOut()).toBe(false)
  c.active()
  vi.advanceTimersByTime(120000)
  expect(c.timedOut()).toBe(true)
  await c.lock()
  await expect(c.api.list('all', '')).rejects.toThrow('LOCKED')
})
it('does not reopen a vault after a lock interrupts asynchronous unlock', async () => {
  const c = make(folder()),
    pw = randomBytes(16).toString('hex')
  await create(c, pw)
  await c.lock()
  const pending = c.api.unlock(pw)
  await c.lock()
  await expect(pending).rejects.toThrow('LOCKED')
  expect((await c.api.state()).open).toBe(false)
})

it('gates new vault access and persistence on verified enrollment, supports backup email and rotation', async () => {
  const dir = folder(),
    c = make(dir),
    pw = randomUUID(),
    pw2 = randomUUID()
  await c.api.create(pw)
  expect((await c.api.state()).enroll).toBe(true)
  expect(new VaultStore(dir).exists()).toBe(false)
  await expect(c.api.list('all', '')).rejects.toThrow('LOCKED')
  await expect(c.api.change(pw, pw2)).rejects.toThrow('LOCKED')
  await expect(c.api.demo()).rejects.toThrow()
  const one = profile('first@example.invalid'),
    two = profile('second@example.invalid')
  await c.api.bindSend(one)
  await expect(c.api.bind(one, 'wrong', '')).rejects.toThrow('CODE_INVALID')
  expect(new VaultStore(dir).exists()).toBe(false)
  await c.api.bind(one, outbox.get(one.address)!, '')
  await expect(c.api.removeEmail(one.address, pw)).rejects.toThrow('LAST_EMAIL')
  const id = await c.api.save({ ...emptyEntry(), name: 'test', secret: randomUUID() })
  await c.api.bindSend(two)
  await expect(c.api.bind(two, outbox.get(two.address)!, 'wrong')).rejects.toThrow('AUTH_FAILED')
  await c.api.bind(two, outbox.get(two.address)!, pw)
  expect((await c.api.state()).emails).toEqual([one.address, two.address])
  const before = new VaultStore(dir).load()
  await c.lock()
  expect((await c.api.state()).emails[0]).not.toBe(one.address)
  await expect(c.api.send(2)).rejects.toThrow()
  await c.api.send(0)
  await c.api.send(1)
  const code = outbox.get(two.address)!
  await c.api.verify(1, code)
  await expect(c.api.list('all', '')).rejects.toThrow('LOCKED')
  await c.api.reset(pw2)
  expect((await c.api.state()).emails).toEqual([one.address, two.address])
  expect((await c.api.detail(id)).name).toBe('test')
  const file = new VaultStore(dir).load()
  expect(JSON.parse(file.toString())).not.toHaveProperty('recovery')
  expect(JSON.parse(file.toString()).password).not.toEqual(JSON.parse(before.toString()).password)
  await c.lock()
  await expect(c.api.unlock(pw)).rejects.toThrow()
  await c.api.unlock(pw2)
  await expect(c.api.removeEmail(one.address, pw)).rejects.toThrow('AUTH_FAILED')
  await c.api.removeEmail(one.address, pw2)
  expect((await c.api.state()).emails).toEqual([two.address])
  await c.lock()
  const reopened = make(dir)
  await reopened.api.send(0)
  const latest = outbox.get(two.address)!
  await expect(reopened.api.verify(1, latest)).rejects.toThrow('CODE_INVALID')
  await expect(reopened.api.verify(0, latest)).rejects.toThrow('CODE_INVALID')
})
it('aborting enrollment does not leave files or allow using an older challenge', async () => {
  const dir = folder(),
    c = make(dir),
    pw = randomUUID(),
    mail = profile('cancel@example.invalid')
  await c.api.create(pw)
  await c.api.bindSend(mail)
  await c.lock()
  expect(readdirSync(dir)).toEqual(['backups'])
  await c.api.create(pw)
  await expect(c.api.bind(mail, outbox.get(mail.address)!, '')).rejects.toThrow('CODE_INVALID')
  await c.lock()
})

it('upgrades a v1 unbound vault only after a valid email, keeps accounts and a restorable prior snapshot', async () => {
  const path = folder(),
    store = new VaultStore(path),
    pw = randomUUID(),
    id = randomUUID(),
    dek = randomBytes(32)
  const encode = (input: unknown) => Buffer.from(JSON.stringify(input))
  const salt = randomBytes(32).toString('base64')
  const kek = await derive(pw, Buffer.from(salt, 'base64'))
  const password = { salt, ...seal(kek, dek, encode(['VaultBox', 1, KDF, id, 'password', salt])) }
  const recovery = {
    salt: randomBytes(32).toString('base64'),
    ...seal(randomBytes(32), dek, Buffer.from('v1-test')),
  }
  const header = {
    format: 'VaultBox',
    version: 1,
    suite: KDF,
    id,
    revision: 2,
    password,
    recovery,
    device: null,
  }
  const array = (s: typeof password) => [s.salt, s.iv, s.tag, s.ciphertext]
  const aad = encode(['VaultBox', 1, KDF, id, 2, 'payload', array(password), array(recovery), null])
  const original = blank()
  original.entries.push({ ...emptyEntry(), id: randomUUID(), name: 'Before migration' })
  const oldFile = encode({ ...header, payload: seal(dek, encode(original), aad) })
  writeFileSync(store.main, oldFile)
  const c = make(path),
    email = profile('migrate@example.invalid')
  await c.api.unlock(pw)
  expect((await c.api.state()).enroll).toBe(true)
  expect(store.load().equals(oldFile)).toBe(true)
  await expect(c.api.list('all', '')).rejects.toThrow('LOCKED')
  await c.lock()
  expect(store.load().equals(oldFile)).toBe(true)
  await c.api.unlock(pw)
  await c.api.bindSend(email)
  await c.api.bind(email, outbox.get(email.address)!, '')
  expect((await c.api.list('all', '')).items[0]?.name).toBe('Before migration')
  expect(JSON.parse(store.load().toString())).not.toHaveProperty('recovery')
  expect(store.snapshot(store.snapshots()[0]!.name).equals(oldFile)).toBe(true)
  await c.lock()
  await c.api.unlock(pw)
  expect((await c.api.state()).open).toBe(true)
  await c.lock()
})

it('keeps pinned order across restarts and expires exactly 24h after the original login', async () => {
  const dir = folder(), c = make(dir), password = randomUUID()
  await create(c, password)
  await c.lock()
  await c.api.unlock(password, true)
  const until = (await c.api.state()).loginUntil
  expect(until - Date.now()).toBeGreaterThan(86390000)
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(until - 60000)
  expect(c.timedOut()).toBe(false)
  const a = await c.api.group('add', '', 'One', { pinned: true, index: 0 })
  const b = await c.api.group('add', '', 'Two', { pinned: true, index: 0 })
  const d = await c.api.group('add', '', 'Three', { pinned: true, index: 1 })
  await c.api.group('rename', a, 'Normal', { pinned: false, index: 0 })
  await expect(c.api.group('rename', b, 'Two', { pinned: true, index: 20 })).rejects.toThrow()
  await c.lock(true)
  const next = make(dir)
  next.resume()
  expect((await next.api.state()).loginUntil).toBe(until)
  const ids = (await next.api.list('all','')).groups.map(g => g.id)
  expect(ids.slice(0, 3)).toEqual([b, d, 'apple'])
  expect(ids.at(-1)).toBe(a)
  vi.setSystemTime(until)
  next.active()
  expect(next.timedOut()).toBe(true)
  const expired = make(dir)
  expired.resume()
  expect((await expired.api.state()).open).toBe(false)
  expect(new VaultStore(dir).readLogin()).toBeUndefined()
}, 30000)

it('revokes on lock, tampering and password change, and rejects stale tickets', async () => {
  const dir = folder(), c = make(dir), pw = randomUUID(), store = new VaultStore(dir)
  await create(c, pw)
  await c.lock()
  await c.api.unlock(pw, true)
  const stale = store.readLogin()!
  await c.api.group('add', '', 'New')
  await c.lock(true)
  store.saveLogin(stale, () => {})
  c.resume()
  expect((await c.api.state()).open).toBe(false)
  await c.api.unlock(pw, true)
  await c.lock()
  expect(store.readLogin()).toBeUndefined()
  await c.api.unlock(pw, true)
  await c.api.change(pw, randomUUID())
  expect(store.readLogin()).toBeUndefined()
  await c.lock(true)
  writeFileSync(join(dir, 'login.enc'), randomBytes(64))
  c.resume()
  expect((await c.api.state()).open).toBe(false)
}, 30000)
