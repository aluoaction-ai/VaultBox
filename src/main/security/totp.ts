import { Secret, TOTP } from 'otpauth'

export function currentTotp(input: string, timestamp = Date.now()) {
  if (
    typeof input !== 'string' ||
    input.length > 1024 ||
    !/^[A-Za-z2-7\s=-]+$/.test(input) ||
    !Number.isSafeInteger(timestamp) ||
    timestamp < 0
  )
    throw new Error('INVALID_TOTP')
  const normalized = input.replace(/[\s-]/g, '').toUpperCase()
  const value = normalized.replace(/=+$/, '')
  if (
    !/^[A-Z2-7]{16,512}$/.test(value) ||
    (normalized !== value && normalized.length !== Math.ceil(value.length / 8) * 8)
  )
    throw new Error('INVALID_TOTP')
  const secret = Secret.fromBase32(value)
  try {
    if (secret.base32 !== value) throw new Error('INVALID_TOTP')
    const totp = new TOTP({ secret, algorithm: 'SHA1', digits: 6, period: 30 })
    return { code: totp.generate({ timestamp }), validUntil: (Math.floor(timestamp / 30000) + 1) * 30000 }
  } finally {
    secret.bytes.fill(0)
  }
}
