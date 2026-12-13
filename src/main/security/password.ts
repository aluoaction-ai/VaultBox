import { randomInt } from 'node:crypto'

const sets = {
  upper: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ',
  lower: 'abcdefghijklmnopqrstuvwxyz',
  digits: '0123456789',
  symbols: '!@#$%^&*()-_=+[]{}:,.?/',
}

export function generatePassword(
  length = 24,
  groups: Array<keyof typeof sets> = ['upper', 'lower', 'digits', 'symbols'],
) {
  if (
    !Number.isInteger(length) ||
    length < 12 ||
    length > 256 ||
    !Array.isArray(groups) ||
    groups.length < 1 ||
    groups.length > 4 ||
    !groups.every((k) => Object.hasOwn(sets, k))
  )
    throw new Error('INVALID_PASSWORD_OPTIONS')
  const classes = [...new Set(groups)].map((k) => sets[k])
  const alphabet = classes.join('')
  // Rejection sampling keeps all valid strings equally likely.
  for (;;) {
    const chars = Array.from({ length }, () => alphabet[randomInt(alphabet.length)]!)
    if (classes.every((set) => chars.some((c) => set.includes(c)))) return chars.join('')
  }
}
