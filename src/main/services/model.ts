import { z } from 'zod'
import { randomUUID, randomBytes } from 'node:crypto'
import {
  emptyEntry,
  presets,
  statuses,
  apiState,
  type Data,
  type Entry,
  type Summary,
} from '../../shared/types'
import { currentTotp } from '../security/totp'
import { generatePassword } from '../security/password'
import { Secret } from 'otpauth'

const text = z.string().max(32768)
const short = z.string().max(256)
export const label = short.trim().min(1)
export const settings = z.strictObject({
  idle: z.int().min(0).max(1440),
  wipe: z.boolean(),
  dark: z.boolean(),
})
export const entry = z.strictObject({
  id: z.union([z.uuid(), z.literal('')]),
  type: z.enum(['account', 'api']),
  name: label,
  category: short,
  login: text,
  secret: text,
  url: text,
  otp: z.string().max(1024),
  notes: z.string().max(262144),
  favorite: z.boolean(),
  expiry: z.union([z.iso.date(), z.literal('')]),
  status: z.enum(statuses),
  tags: z.array(label),
  fields: z.array(z.strictObject({ name: label, value: text })),
  codes: z.array(z.strictObject({ value: text.min(1), used: z.boolean() })),
  updated: z.int().nonnegative(),
})
const schema = z.strictObject({
  version: z.literal(1),
  groups: z.array(z.strictObject({ id: z.uuid(), name: label, pinned: z.boolean().optional() })),
  entries: z.array(entry),
  settings,
})
export function validate(input: unknown): Data {
  const d = schema.parse(input)
  const ids = new Set([...presets, ...d.groups].map((g) => g.id))
  const names = new Set([...presets, ...d.groups].map((g) => g.name.toLowerCase()))
  if (
    ids.size !== presets.length + d.groups.length ||
    names.size !== ids.size ||
    names.has('全部') ||
    names.has('收藏夹') ||
    names.has('已过期 api key')
  )
    throw Error('DUPLICATE')
  const used = new Set<string>()
  for (const e of d.entries) {
    if (!ids.has(e.category) || !e.id || used.has(e.id)) throw Error('INVALID_VAULT')
    used.add(e.id)
  }
  return d
}
export function blank(): Data {
  return { version: 1, groups: [], entries: [], settings: { idle: 5, wipe: true, dark: false } }
}
export function parseData(buffer: Buffer) {
  try {
    return validate(JSON.parse(buffer.toString('utf8')))
  } finally {
    buffer.fill(0)
  }
}
export function summary(e: Entry): Summary {
  const { id, name, type, category, login, url, favorite, expiry, status, updated } = e
  return { id, name, type, category, login, url, favorite, expiry, status, updated, hasOtp: !!e.otp }
}
export function overview(d: Data, group: string, query: string) {
  const groups = [...d.groups.filter(g => g.pinned), ...presets, ...d.groups.filter(g => !g.pinned)]
  const counts: Record<string, number> = { all: d.entries.length, fav: 0, expired: 0 }
  for (const g of groups) counts[g.id] = 0
  const words = query.toLowerCase().trim().split(/\s+/)
  const items = d.entries
    .filter((e) => {
      const expired = e.type === 'api' && apiState(e) === '已过期'
      counts[e.category] = (counts[e.category] || 0) + 1
      if (e.favorite) counts.fav!++
      if (expired) counts.expired!++
      if (
        group !== 'all' &&
        group !== e.category &&
        !(group === 'fav' && e.favorite) &&
        !(group === 'expired' && expired)
      )
        return false
      const text = [e.name, e.login, e.url, ...e.tags, e.notes].join(' ').toLowerCase()
      return words.every((w) => text.includes(w))
    })
    .map(summary)
  return { groups, counts, items, settings: d.settings }
}
export function upsert(d: Data, input: Entry) {
  const e = entry.parse(input)
  if (e.otp) currentTotp(e.otp)
  e.updated = Date.now()
  if (e.id) {
    const idx = d.entries.findIndex((x) => x.id === e.id)
    if (idx < 0) throw Error('MISSING')
    d.entries[idx] = e
  } else {
    e.id = randomUUID()
    d.entries.unshift(e)
  }
  return e.id
}
export function demoData() {
  const d = blank()
  for (const [name, category, login, url] of [
    ['Apple 账户', 'apple', 'alex@icloud.example', 'https://account.apple.com'],
    ['Google', 'google', 'hello@example.com', 'https://accounts.google.com'],
    ['OpenAI', 'ai', '', 'https://api.openai.com/v1'],
    ['GitHub', 'other', 'alex-dev', 'https://github.com'],
    ['Anthropic', 'ai', '', 'https://api.anthropic.com'],
    ['招商银行', 'finance', '尾号 0428', ''],
    ['Figma', 'other', 'design@example.com', 'https://figma.com'],
    ['DeepSeek', 'ai', '', 'https://api.deepseek.com'],
  ] as const) {
    const api = category === 'ai'
    const first = name === 'Apple 账户'
    const e = emptyEntry(category, api ? 'api' : 'account')
    Object.assign(e, {
      id: randomUUID(),
      name,
      login,
      url,
      secret: (api ? 'sk-demo-' : '') + generatePassword(),
      updated: Date.now(),
      favorite: first || name === 'OpenAI',
      tags: api ? ['开发', '示例'] : ['个人', '示例'],
      notes: api ? '开发环境使用的示例密钥。' : '仅用于体验，所有账号和密码均为虚构数据。',
    })
    if (first || name === 'Google') {
      e.otp = new Secret({ size: 20 }).base32
      e.fields = [{ name: '恢复邮箱', value: 'recovery@example.com' }]
      e.codes = Array.from({ length: 3 }, (_, i) => ({
        used: i === 0,
        value: randomBytes(5).toString('hex').toUpperCase(),
      }))
    }
    if (name === 'Anthropic') e.expiry = '2024-08-01'
    if (name === 'DeepSeek') e.status = '备用'
    d.entries.push(e)
  }
  return d
}
