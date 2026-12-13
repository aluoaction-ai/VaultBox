import { randomBytes } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { seal, unseal } from '../src/main/security/crypto'
import { checkPassword, derive } from '../src/main/security/kdf'

describe('AES-256-GCM', () => {
  const key = randomBytes(32),
    data = randomBytes(99),
    context = randomBytes(32)
  const box = seal(key, data, context)
  it('uses a fresh nonce per encryption', () => {
    expect(seal(key, data, context).iv).not.toEqual(box.iv)
    expect(unseal(key, box, context)).toEqual(data)
  })
  it.each(['iv', 'tag', 'ciphertext'] as const)('rejects a changed %s', (field) => {
    const bytes = Buffer.from(box[field], 'base64')
    bytes[0] = bytes[0]! ^ 1
    expect(() => unseal(key, { ...box, [field]: bytes.toString('base64') }, context)).toThrow('AUTH_FAILED')
  })
  it('authenticates context and key', () => {
    expect(() => unseal(key, box, randomBytes(32))).toThrow('AUTH_FAILED')
    expect(() => unseal(randomBytes(32), box, context)).toThrow('AUTH_FAILED')
  })
})
it('does not permit unlimited concurrent scrypt operations', async () => {
  const first = derive('password input', randomBytes(32))
  await expect(derive('password input', randomBytes(32))).rejects.toThrow('KDF_BUSY')
  const key = await first
  expect(key).toHaveLength(32)
  key.fill(0)
})
it('rejects empty, malformed and overly long master passwords', () => {
  for (const value of [' ', ' '.repeat(20), 'abc', 'a'.repeat(1025), 'a'.repeat(12) + '\ud800']) {
    expect(() => checkPassword(value)).toThrow('PASSWORD_POLICY')
  }
})
