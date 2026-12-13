import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'
import { z } from 'zod'

export const MAX_DATA = 16 * 1024 * 1024
export const MAX_FILE = 24 * 1024 * 1024

export function binary(bytes: number) {
  return z
    .string()
    .length(4 * Math.ceil(bytes / 3))
    .refine((s) => {
      const b = Buffer.from(s, 'base64')
      return b.length === bytes && b.toString('base64') === s
    })
}

export const box = z.strictObject({
  iv: binary(12),
  tag: binary(16),
  ciphertext: z
    .string()
    .min(4)
    .max(4 * Math.ceil(MAX_DATA / 3))
    .refine((s) => {
      const b = Buffer.from(s, 'base64')
      return b.length <= MAX_DATA && b.toString('base64') === s
    }),
})
export type Box = z.infer<typeof box>

export function seal(key: Buffer, plaintext: Buffer, aad: Buffer): Box {
  if (key.length !== 32 || !plaintext.length || plaintext.length > MAX_DATA || !aad.length)
    throw new Error('INVALID_ENCRYPTION_INPUT')
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', key, iv, { authTagLength: 16 })
  cipher.setAAD(aad)
  const data = Buffer.concat([cipher.update(plaintext), cipher.final()])
  return {
    iv: iv.toString('base64'),
    tag: cipher.getAuthTag().toString('base64'),
    ciphertext: data.toString('base64'),
  }
}

// Do not let update() output escape before the GCM tag has been checked.
export function unseal(key: Buffer, value: Box, aad: Buffer): Buffer {
  let pending: Buffer | undefined
  try {
    const { iv, tag, ciphertext } = value
    if (!aad.length || key.length !== 32) throw new Error()
    const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'base64'), { authTagLength: 16 })
    decipher.setAAD(aad)
    decipher.setAuthTag(Buffer.from(tag, 'base64'))
    pending = decipher.update(Buffer.from(ciphertext, 'base64'))
    const last = decipher.final()
    if (last.length === 0) return pending
    try {
      return Buffer.concat([pending, last])
    } finally {
      pending.fill(0)
      last.fill(0)
    }
  } catch {
    pending?.fill(0)
    throw new Error('AUTH_FAILED')
  }
}
