import { isDeepStrictEqual } from 'node:util'
import { randomBytes, randomUUID, timingSafeEqual } from 'node:crypto'
import { z } from 'zod'
import { binary, box, MAX_FILE, seal, unseal } from './crypto'
import { checkPassword, derive, KDF } from './kdf'
import { DeviceStore, digest, type SmtpProfile } from './safe-storage'
import { EmailChallenge } from './recovery-session'

const slot = z.strictObject({ salt: binary(32), ...box.shape, ciphertext: binary(32) })
const schema = z.strictObject({
  format: z.literal('VaultBox'),
  version: z.union([z.literal(1), z.literal(2)]),
  suite: z.literal(KDF),
  id: z.uuid(),
  revision: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
  password: slot,
  recovery: slot.optional(),
  device: binary(32).nullable(),
  payload: box,
})
type Slot = z.infer<typeof slot>
type Envelope = z.infer<typeof schema>
type Header = Omit<Envelope, 'payload'>
type Kind = 'password'

function encode(value: unknown): Buffer {
  return Buffer.from(JSON.stringify(value), 'utf8')
}
function parse(file: Buffer): Envelope {
  if (!Buffer.isBuffer(file) || file.length > MAX_FILE) throw new Error('INVALID_VAULT')
  try {
    const env = schema.parse(JSON.parse(file.toString('utf8')))
    // Require canonical encoding to reject duplicates and ambiguous JSON.
    if ((env.version === 1) !== !!env.recovery || !encode(env).equals(file)) throw new Error()
    return env
  } catch {
    throw new Error('INVALID_VAULT')
  }
}
function aadSlot(id: string, kind: Kind, salt: string): Buffer {
  return encode(['VaultBox', 1, KDF, id, kind, salt])
}
function aadData(h: Header): Buffer {
  const fields = (s: Slot) => [s.salt, s.iv, s.tag, s.ciphertext]
  return encode([
    h.format,
    h.version,
    h.suite,
    h.id,
    h.revision,
    'payload',
    fields(h.password),
    h.recovery ? fields(h.recovery) : null,
    h.device,
  ])
}

async function wrap(id: string, kind: Kind, secret: string, dek: Buffer): Promise<Slot> {
  const raw = randomBytes(32)
  const salt = raw.toString('base64')
  const kek = await derive(secret, raw)
  try {
    return { salt, ...seal(kek, dek, aadSlot(id, kind, salt)) }
  } finally {
    kek.fill(0)
  }
}
async function unwrap(env: Envelope, kind: Kind, secret: string): Promise<Buffer> {
  const value = env[kind]
  const kek = await derive(secret, Buffer.from(value.salt, 'base64'))
  try {
    return unseal(kek, value, aadSlot(env.id, kind, value.salt))
  } finally {
    kek.fill(0)
  }
}

function encrypt(h: Header, dek: Buffer, data: Buffer): Buffer {
  const payload = seal(dek, data, aadData(h))
  return encode(schema.parse({ ...h, payload }))
}
function decrypt(env: Envelope, dek: Buffer): Buffer {
  return unseal(dek, env.payload, aadData(env))
}
export type CreatedVault = { file: Buffer }

// v2 removes the offline slot. Keep the password-slot domain for legacy reads.
async function issue(data: Buffer, password: string, id: string, revision: number): Promise<CreatedVault> {
  checkPassword(password)
  const dek = randomBytes(32)
  try {
    const h: Header = {
      format: 'VaultBox',
      version: 2,
      suite: KDF,
      id,
      revision,
      password: await wrap(id, 'password', password, dek),
      device: null,
    }
    return { file: encrypt(h, dek, data) }
  } finally {
    dek.fill(0)
  }
}
export async function createVault(data: Buffer, password: string): Promise<CreatedVault> {
  const snapshot = Buffer.from(data)
  try {
    return await issue(snapshot, password, randomUUID(), 1)
  } finally {
    snapshot.fill(0)
  }
}

export function vaultInfo(file: Buffer) {
  const { id, revision, device, version } = parse(file)
  return { id, revision, version, device, emailEnabled: device !== null }
}

// Keep in the main process. Caller owns and clears the returned plaintext.
// The file is passed explicitly, so a failed write cannot advance session state.
export class VaultSession {
  #dek: Buffer | null
  readonly #id: string

  private constructor(id: string, dek: Buffer) {
    this.#id = id
    this.#dek = dek
  }
  static resume(file: Buffer, device: Buffer, store: DeviceStore, ticket: Buffer) {
    const issued = store.checkLogin(ticket, file)
    const env = parse(file)
    if (env.version !== 2 || !env.device) throw Error('LOCKED')
    const key = store.unwrapAfterVerification(env.id, device, env.device)
    try {
      decrypt(env, key).fill(0)
      return { session: new VaultSession(env.id, key), issued }
    } catch (error) {
      key.fill(0)
      throw error
    }
  }
  static async unlock(file: Buffer, password: string): Promise<VaultSession> {
    const env = parse(file)
    const dek = await unwrap(env, 'password', password)
    try {
      decrypt(env, dek).fill(0)
      return new VaultSession(env.id, dek)
    } catch (error) {
      dek.fill(0)
      throw error
    }
  }
  lock() {
    this.#dek?.fill(0)
    this.#dek = null
  }
  #key(env: Envelope): Buffer {
    if (!this.#dek) throw new Error('LOCKED')
    if (env.id !== this.#id) throw new Error('AUTH_FAILED')
    return this.#dek
  }
  read(file: Buffer): Buffer {
    const env = parse(file)
    return decrypt(env, this.#key(env))
  }
  save(file: Buffer, data: Buffer): Buffer {
    const env = parse(file)
    const key = this.#key(env)
    decrypt(env, key).fill(0)
    return encrypt({ ...env, revision: env.revision + 1 }, key, data)
  }
  async changePassword(file: Buffer, current: string, next: string): Promise<Buffer> {
    checkPassword(next)
    const env = parse(file)
    this.#key(env)
    const candidate = await unwrap(env, 'password', current)
    try {
      if (!timingSafeEqual(this.#key(env), candidate)) throw new Error('AUTH_FAILED')
      const plain = decrypt(env, candidate)
      try {
        this.#key(env)
        const password = await wrap(env.id, 'password', next, this.#key(env))
        return encrypt({ ...env, password, revision: env.revision + 1 }, this.#key(env), plain)
      } finally {
        plain.fill(0)
      }
    } finally {
      candidate.fill(0)
    }
  }
  async authenticate(file: Buffer, password: string) {
    const env = parse(file)
    this.#key(env)
    const candidate = await unwrap(env, 'password', password)
    try {
      if (!timingSafeEqual(this.#key(env), candidate)) throw Error('AUTH_FAILED')
    } finally {
      candidate.fill(0)
    }
  }

  configureDevice(file: Buffer, store: DeviceStore, profiles: SmtpProfile[]) {
    const env = parse(file),
      key = this.#key(env)
    const plain = decrypt(env, key)
    try {
      const deviceFile = store.protect(env.id, key, profiles)
      const hash = digest(deviceFile)
      if (!isDeepStrictEqual(store.readProfiles(env.id, deviceFile, hash), profiles))
        throw Error('DEVICE_UNAVAILABLE')
      const h = { ...env, version: 2 as const, recovery: undefined, device: hash, revision: env.revision + 1 }
      return { file: encrypt(h, key, plain), deviceFile }
    } finally {
      plain.fill(0)
    }
  }
}

export type ResetPermit = {
  cancel(): void
  reset(currentFile: Buffer, nextPassword: string): Promise<CreatedVault>
}

// No read or list operation is available on a reset permit. The caller must
// persist and re-open the new file before creating an unlocked session.
function permit(env: Envelope, dek: Buffer, version: string): ResetPermit {
  try {
    decrypt(env, dek).fill(0)
  } catch (error) {
    dek.fill(0)
    throw error
  }
  let live = true
  const deadline = Date.now() + 300_000
  const timer = setTimeout(cancel, 300_000)
  timer.unref()
  function cancel() {
    live = false
    clearTimeout(timer)
    dek.fill(0)
  }
  return Object.freeze({
    cancel,
    async reset(currentFile: Buffer, nextPassword: string) {
      if (!live || Date.now() >= deadline || digest(currentFile) !== version) {
        cancel()
        throw new Error('RESET_EXPIRED')
      }
      checkPassword(nextPassword)
      const plaintext = decrypt(env, dek)
      cancel()
      try {
        return await issue(plaintext, nextPassword, env.id, env.revision + 1)
      } finally {
        plaintext.fill(0)
      }
    },
  })
}

export class EmailRecovery {
  readonly #codes = new EmailChallenge()
  readonly #store: DeviceStore
  readonly #deliver: (profile: SmtpProfile, code: string) => Promise<void>

  constructor(store: DeviceStore, deliver: (profile: SmtpProfile, code: string) => Promise<void>) {
    this.#store = store
    this.#deliver = deliver
  }
  cancel() {
    this.#codes.clear()
  }
  async send(file: Buffer, deviceFile: Buffer, index = 0): Promise<void> {
    const env = parse(file)
    const version = digest(file) + ':' + index
    await this.#codes.send(
      version,
      async (code) => {
        const profile = this.#store.readProfiles(env.id, deviceFile, env.device)[index]
        if (!profile) throw Error('DEVICE_UNAVAILABLE')
        await this.#deliver(profile, code)
      },
      String(index),
    )
  }
  verify(file: Buffer, deviceFile: Buffer, code: string, index = 0): ResetPermit {
    const env = parse(file),
      version = digest(file)
    this.#codes.consume(version + ':' + index, code)
    const dek = this.#store.unwrapAfterVerification(env.id, deviceFile, env.device)
    return permit(env, dek, version)
  }
}
