import { createHash } from 'node:crypto'
import type { SafeStorage } from 'electron'
import { z } from 'zod'
import { binary } from './crypto'

export type Protector = Pick<SafeStorage, 'isEncryptionAvailable' | 'encryptString' | 'decryptString'>
export const smtp = z.strictObject({
  address: z.email().max(254),
  host: z
    .string()
    .min(1)
    .max(253)
    .regex(/^[a-z0-9.-]+$/i),
  port: z.number().int().min(1).max(65535),
  tls: z.enum(['implicit', 'starttls']),
  auth: z.enum(['password', 'oauth2']),
  credential: z.string().min(1).max(16384),
})
export type SmtpProfile = z.infer<typeof smtp>

const device = z.strictObject({
  format: z.literal('VB-device-1'),
  profile: z.string().min(4).max(1800000),
  wrapped: z.string().min(4).max(8192),
})
const binding = z.strictObject({
  purpose: z.literal('VB-smtp-1'),
  id: z.uuid(),
  profile: smtp,
})
const multi = z.strictObject({
  purpose: z.literal('VB-smtp-2'),
  id: z.uuid(),
  profiles: z.array(smtp).min(1).max(10),
})
const secret = z.strictObject({
  purpose: z.literal('VB-dek-1'),
  id: z.uuid(),
  profileHash: binary(32),
  dek: binary(32),
})

export function digest(value: Buffer | string): string {
  return createHash('sha256').update(value).digest('base64')
}

// Pass Electron's safeStorage from app.whenReady(). Never fall back to plaintext.
export class DeviceStore {
  readonly #os: Protector
  constructor(os: Protector) {
    this.#os = os
  }

  #ready() {
    if (process.platform !== 'win32' || !this.#os.isEncryptionAvailable())
      throw new Error('DEVICE_UNAVAILABLE')
  }

  issueLogin(file: Buffer, issued: number) {
    this.#ready()
    return this.#os.encryptString(JSON.stringify({ purpose: 'VB-login-1', vault: digest(file), issued }))
  }

  checkLogin(ticket: Buffer, file: Buffer) {
    this.#ready()
    const grant = z.strictObject({
      purpose: z.literal('VB-login-1'),
      vault: z.literal(digest(file)),
      issued: z.int().positive(),
    }).parse(JSON.parse(this.#os.decryptString(ticket)))
    const age = Date.now() - grant.issued
    if (age < 0 || age >= 86400000) throw Error('LOCKED')
    return grant.issued
  }

  protect(id: string, dek: Buffer, input: SmtpProfile[]): Buffer {
    this.#ready()
    const parsed = multi.shape.profiles.safeParse(input)
    if (!parsed.success || dek.length !== 32) throw new Error('INVALID_DEVICE_PROFILE')
    try {
      const profile = this.#os
        .encryptString(
          JSON.stringify({
            purpose: 'VB-smtp-2',
            id,
            profiles: parsed.data,
          }),
        )
        .toString('base64')
      const wrapped = this.#os
        .encryptString(
          JSON.stringify({
            purpose: 'VB-dek-1',
            id,
            profileHash: digest(profile),
            dek: dek.toString('base64'),
          }),
        )
        .toString('base64')
      return Buffer.from(JSON.stringify(device.parse({ format: 'VB-device-1', profile, wrapped })))
    } catch {
      throw new Error('DEVICE_UNAVAILABLE')
    }
  }

  #read(file: Buffer, expected: string | null) {
    this.#ready()
    if (!expected || file.length > 2 * 1024 * 1024 || digest(file) !== expected)
      throw new Error('DEVICE_UNAVAILABLE')
    return device.parse(JSON.parse(file.toString('utf8')))
  }

  readProfiles(id: string, file: Buffer, expected: string | null): SmtpProfile[] {
    try {
      const { profile } = this.#read(file, expected)
      const data = z
        .union([binding, multi])
        .parse(JSON.parse(this.#os.decryptString(Buffer.from(profile, 'base64'))))
      if (data.id !== id) throw new Error()
      return data.purpose === 'VB-smtp-1' ? [data.profile] : data.profiles
    } catch {
      throw new Error('DEVICE_UNAVAILABLE')
    }
  }

  // Main process only. Do not expose this method or this class through IPC.
  unwrapAfterVerification(id: string, file: Buffer, expected: string | null): Buffer {
    try {
      const { profile, wrapped } = this.#read(file, expected)
      const data = secret.parse(JSON.parse(this.#os.decryptString(Buffer.from(wrapped, 'base64'))))
      if (data.id !== id || data.profileHash !== digest(profile)) throw new Error()
      return Buffer.from(data.dek, 'base64')
    } catch {
      throw new Error('DEVICE_UNAVAILABLE')
    }
  }
}
