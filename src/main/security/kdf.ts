import { scrypt } from 'node:crypto'

export const KDF = 'scrypt-131072-8-1' as const

export function checkPassword(value: string): void {
  if (
    typeof value !== 'string' ||
    !value.isWellFormed() ||
    value.length > 1024 ||
    Array.from(value).length < 12 ||
    !value.trim()
  )
    throw new Error('PASSWORD_POLICY')
}

// Only the fixed v1 suite is allowed. File contents never control the work factor.
let busy = false
export async function derive(value: string, salt: Buffer): Promise<Buffer> {
  if (
    typeof value !== 'string' ||
    value.length > 1024 ||
    !value.length ||
    !value.isWellFormed() ||
    salt.length !== 32
  )
    throw new Error('AUTH_FAILED')
  if (busy) throw new Error('KDF_BUSY')
  const input = Buffer.from(value, 'utf8')
  busy = true
  try {
    return await new Promise<Buffer>((resolve, reject) => {
      scrypt(input, salt, 32, { N: 131072, r: 8, p: 1, maxmem: 256 * 1024 * 1024 }, (error, key) =>
        error ? reject(new Error('KDF_FAILED')) : resolve(key),
      )
    })
  } finally {
    input.fill(0)
    busy = false
  }
}
