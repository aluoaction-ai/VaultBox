export const presets = [
  { id: 'apple', name: '苹果账号' },
  { id: 'google', name: '谷歌账号' },
  { id: 'ai', name: 'AI 与 API Key' },
  { id: 'finance', name: '银行与财务' },
  { id: 'other', name: '其他应用' },
]
export const statuses = ['正常有效', '已过期', '余额不足', '备用'] as const
export type Entry = {
  id: string
  type: 'account' | 'api'
  name: string
  category: string
  login: string
  secret: string
  url: string
  otp: string
  notes: string
  favorite: boolean
  expiry: string
  status: (typeof statuses)[number]
  tags: string[]
  fields: { name: string; value: string }[]
  codes: { value: string; used: boolean }[]
  updated: number
}
export function emptyEntry(category = 'other', type: Entry['type'] = 'account'): Entry {
  return {
    id: '',
    type,
    name: '',
    category,
    login: '',
    secret: '',
    url: '',
    otp: '',
    notes: '',
    favorite: false,
    expiry: '',
    status: '正常有效',
    tags: [],
    fields: [],
    codes: [],
    updated: 0,
  }
}
export function dateKey(now = new Date()) {
  return [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, '0'),
    String(now.getDate()).padStart(2, '0'),
  ].join('-')
}
export function apiState(e: Pick<Entry, 'status' | 'expiry'>, today = dateKey()) {
  return e.expiry && e.expiry < today ? '已过期' : e.status
}
export type Summary = Pick<
  Entry,
  'id' | 'name' | 'type' | 'category' | 'login' | 'url' | 'favorite' | 'expiry' | 'status' | 'updated'
> & { hasOtp: boolean }
export type Detail = Summary &
  Pick<Entry, 'notes' | 'tags'> & { fields: string[]; codes: boolean[]; hasSecret: boolean }
export type Settings = { idle: number; wipe: boolean; dark: boolean }
export type Data = {
  version: 1
  groups: { id: string; name: string; pinned?: boolean }[]
  entries: Entry[]
  settings: Settings
}
export type Profile = {
  address: string
  host: string
  port: number
  tls: 'implicit' | 'starttls'
  auth: 'password' | 'oauth2'
  credential: string
}
export type Backup = { name: string; time: number; size: number }
export type State = {
  loginUntil: number
  open: boolean
  exists: boolean
  trial: boolean
  demo: boolean
  email: boolean
  available: boolean
  emails: string[]
  enroll: boolean
  backups: Backup[]
  path: string
  warning: string
}
export type Overview = {
  items: Summary[]
  groups: Data['groups']
  settings: Settings
  counts: Record<string, number>
}
export type Field = { id: string; key: 'secret' | 'otp' | 'field' | 'code'; index?: number }
export interface Api {
  state(): Promise<State>
  create(password: string, dark?: boolean, remember?: boolean): Promise<void>
  unlock(password: string, remember?: boolean): Promise<void>
  demo(): Promise<void>
  lock(): Promise<void>
  change(current: string, next: string): Promise<void>
  send(index: number): Promise<void>
  verify(index: number, value: string): Promise<void>
  reset(password: string): Promise<void>
  restore(name: string, password: string): Promise<void>
  mailPortal(provider:string):Promise<void>
  outlook(id: string, email: string): Promise<string>
  bindSend(profile: Profile): Promise<void>
  bind(profile: Profile, code: string, password: string): Promise<void>
  removeEmail(address: string, password: string): Promise<void>
  list(group: string, q: string): Promise<Overview>
  detail(id: string): Promise<Detail>
  edit(id: string): Promise<Entry>
  save(entry: Entry): Promise<string>
  remove(id: string): Promise<void>
  toggle(id: string, index: number): Promise<void>
  group(action: 'add' | 'rename' | 'delete', id: string, name: string, position?: { pinned: boolean; index: number }): Promise<string>
  settings(settings: Settings): Promise<void>
  reveal(field: Field): Promise<string>
  totp(id: string): Promise<{ code: string; validUntil: number }>
  copy(value: string | Field): Promise<void>
  generate(length: number, symbols: boolean): Promise<string>
}
export type Bridge = Api & { onLock: (callback: () => void) => () => void }
