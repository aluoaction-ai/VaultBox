import { expect, it } from 'vitest'
import { currentTotp } from '../src/main/security/totp'
import { generatePassword } from '../src/main/security/password'

const key = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ'
it.each([
  [59, '287082'],
  [1111111109, '081804'],
  [1111111111, '050471'],
  [1234567890, '005924'],
  [2000000000, '279037'],
  [20000000000, '353130'],
] as const)('matches the last six digits of RFC 6238 at %i', (seconds, expected) => {
  const value = currentTotp(key, seconds * 1000)
  expect(value.code).toBe(expected)
  expect(value.validUntil).toBe((Math.floor(seconds / 30) + 1) * 30000)
})
it('normalizes Base32 and rejects malformed secrets', () => {
  expect(currentTotp(key.toLowerCase(), 59000)).toEqual(currentTotp(key, 59000))
  for (const bad of ['!', '123456', 'AAAAAAAAAAAAAAAAA', 'A'.repeat(16) + '=']) {
    expect(() => currentTotp(bad)).toThrow()
  }
})
it('enforces all selected password classes', () => {
  const pwd = generatePassword()
  expect(pwd).toHaveLength(24)
  for (const re of [/[A-Z]/, /[a-z]/, /[0-9]/, /[^a-z0-9]/i]) expect(pwd).toMatch(re)
  expect(generatePassword(16, ['digits'])).toMatch(/^\d{16}$/)
  expect(() => generatePassword(2)).toThrow()
})
