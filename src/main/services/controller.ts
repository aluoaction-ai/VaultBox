import type { Outlook } from './outlook'
import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import type { Api, Data, Field, Profile } from '../../shared/types'
import { createVault, EmailRecovery, VaultSession, vaultInfo, type ResetPermit } from '../security/envelope'
import { DeviceStore, smtp } from '../security/safe-storage'
import { generatePassword } from '../security/password'
import { currentTotp } from '../security/totp'
import { VaultStore } from '../storage/vault-store'
import { EmailBinding, sendCode } from './smtp-service'
import { blank, demoData, label, overview, parseData, settings, summary, upsert, validate } from './model'
import { SafeClipboard } from './clipboard'

const str = z.string().max(1024)
const fieldSchema = z.strictObject({
  id: z.uuid(),
  key: z.enum(['secret', 'otp', 'field', 'code']),
  index: z.int().nonnegative().optional(),
})
function check(ok: unknown, code = 'INVALID'): asserts ok {
  if (!ok) throw Error(code)
}
export class Controller {
  private session?: VaultSession
  private file?: Buffer
  private data?: Data
  private permit?: ResetPermit
  private epoch = 0
  private recovery: EmailRecovery
  private binding: EmailBinding
  private enrollment?: { previous: Buffer | null; restore: boolean }
  private issued = 0
  private pendingLogin = false
  resume() {
    if (this.session || this.data) return
    try {
      const ticket = this.store.readLogin()
      if (!ticket) return
      const file = this.store.load()
      const { session, issued } = VaultSession.resume(file, this.store.deviceFor(file), this.device, ticket)
      this.session = session
      this.data = parseData(session.read(file))
      this.file = file
      this.issued = issued
      this.active()
    } catch {
      void this.lock()
    }
  }
  private revoke() {
    this.issued = 0
    this.pendingLogin = false
    try {
      this.store.forgetLogin()
    } catch {
      this.store.warning = '未能清除本机登录凭据，请检查数据目录写入权限'
    }
  }
  private remember(issued: number) {
    const { file } = this.current
    try {
      this.store.deviceFor(file)
      const ticket = this.device.issueLogin(file, issued)
      this.store.saveLogin(ticket, b => this.device.checkLogin(b, file))
      this.issued = issued
    } catch {
      this.revoke()
      this.store.warning = '本机免登录不可用，下次请使用主密码'
    }
  }
  private last = Date.now()
  private store: VaultStore
  constructor(
    dir: string,
    private device: DeviceStore,
    private clip: SafeClipboard,
    private trial: boolean,
    private outlook?: Outlook,
    private mail = sendCode,
  ) {
    this.store = new VaultStore(dir)
    const deliver = async (profile: Profile, code: string, bind: boolean) => {
      const resolved = outlook ? await outlook.resolve(profile, bind) : profile
      await this.mail(resolved, code, bind ? 'bind' : 'recover')
    }
    this.recovery = new EmailRecovery(device, (p, c) => deliver(p, c, false))
    this.binding = new EmailBinding((p, c) => deliver(p, c, true))
  }
  active() {
    this.last = Date.now()
  }
  timedOut() {
    if (this.issued) {
      const age = Date.now() - this.issued
      return age < 0 || age >= 86400000
    }
    const idle = this.enrollment ? 10 : this.data?.settings.idle
    return !!idle && Date.now() - this.last >= idle * 60000
  }
  lock(closing = false) {
    if (!closing || this.timedOut()) this.revoke()
    this.issued = 0
    this.pendingLogin = false
    this.epoch++
    const clearing = this.clip.clear()
    this.session?.lock()
    this.session = undefined
    this.enrollment = undefined
    this.file = undefined
    this.data = undefined
    this.cancel()
    return clearing
  }
  private cancel() {
    this.outlook?.cancel()
    this.permit?.cancel()
    this.permit = undefined
    this.recovery.cancel()
    this.binding.cancel()
  }
  private get open() {
    check(this.data, 'LOCKED')
    return this.data
  }
  private get current() {
    check(this.file && this.session, 'NEED_VAULT')
    return { file: this.file, session: this.session }
  }
  private find(id: string) {
    const e = this.open.entries.find((item) => item.id === id)
    check(e, 'MISSING')
    return e
  }
  private sensitive(input: Field) {
    const f = fieldSchema.parse(input)
    const e = this.find(f.id)
    if (f.key === 'secret') return e.secret
    if (f.key === 'otp') return currentTotp(e.otp).code
    const row = (f.key === 'field' ? e.fields : e.codes)[f.index ?? -1]
    check(row, 'MISSING')
    return row.value
  }
  private update(fn: (draft: Data) => void) {
    const draft = structuredClone(this.open)
    fn(draft)
    const data = validate(draft)
    if (this.session) {
      const { file, session } = this.current
      const buf = Buffer.from(JSON.stringify(data))
      try {
        const next = session.save(file, buf)
        this.store.commit(file, next, session)
        this.file = next
        if (this.issued) this.remember(this.issued)
      } finally {
        buf.fill(0)
      }
    }
    this.data = data
  }
  private profiles(file: Buffer) {
    const meta = vaultInfo(file)
    return this.device.readProfiles(meta.id, this.store.deviceFor(file), meta.device)
  }
  private prune(profiles: Profile[]) {
    try {
      this.outlook?.prune(profiles.map((p) => p.credential))
    } catch {
      this.store.warning = '请检查本机邮箱托管目录权限'
    }
  }
  private async install(
    file: Buffer,
    password: string,
    epoch: number,
    previous?: Buffer | null,
    restore = false,
    rebind?: Profile[],
  ) {
    let session = await VaultSession.unlock(file, password)
    try {
      check(epoch === this.epoch, 'LOCKED')
      const data = parseData(session.read(file))
      let device: Buffer | undefined
      const meta = vaultInfo(file)
      if (meta.version === 1) {
        if (meta.emailEnabled) {
          try {
            rebind = this.profiles(file)
          } catch {}
        }
        previous ??= restore ? null : file
        const clear = session.read(file)
        session.lock()
        try {
          file = (await createVault(clear, password)).file
        } finally {
          clear.fill(0)
        }
        session = await VaultSession.unlock(file, password)
        check(epoch === this.epoch, 'LOCKED')
      }
      if (rebind) {
        const pair = session.configureDevice(file, this.device, rebind)
        device = pair.deviceFile
        file = pair.file
      } else if (restore) {
        const plain = session.read(file)
        try {
          file = session.save(file, plain)
        } finally {
          plain.fill(0)
        }
      }
      const enroll = !vaultInfo(file).emailEnabled
      if (!enroll && previous !== undefined) this.store.commit(previous, file, session, device, restore)
      this.revoke()
      this.cancel()
      this.session?.lock()
      this.file = file
      this.session = session
      this.enrollment = enroll ? { previous: previous === undefined ? file : previous, restore } : undefined
      this.data = enroll ? undefined : data
      this.active()
    } catch (err) {
      session.lock()
      throw err
    }
  }
  private replaceProfiles(profiles: Profile[]) {
    const { file, session } = this.current
    const next = session.configureDevice(file, this.device, profiles)
    this.store.commit(
      this.enrollment ? this.enrollment.previous : file,
      next.file,
      session,
      next.deviceFile,
      !!this.enrollment?.restore,
    )
    const startLogin = this.pendingLogin
    this.revoke()
    this.file = next.file
    if (startLogin) this.remember(Date.now())
    this.enrollment = undefined
    this.data = parseData(session.read(next.file))
    this.prune(profiles)
    this.active()
  }
  readonly api: Omit<Api, 'window' | 'lock' | 'mailPortal'> = {
    state: async () => {
      const exists = this.store.exists()
      let email = false
      let emails: string[] = []
      if (exists)
        try {
          const f = this.store.load()
          email = vaultInfo(f).emailEnabled
          if (email)
            emails = this.profiles(f).map(({ address }) => {
              if (this.data) return address
              const [name, domain] = address.split('@')
              return name!.slice(0, 2) + '***' + (name!.length > 4 ? name!.slice(-2) : '') + '@' + domain
            })
        } catch {}
      return {
        loginUntil: this.issued ? this.issued + 86400000 : 0,
        open: !!this.data,
        exists,
        trial: this.trial,
        demo: !!this.data && !this.file,
        email,
        available: emails.length > 0,
        emails,
        enroll: !!this.enrollment,
        backups: this.store.snapshots(),
        path: this.store.dir,
        warning: this.store.warning,
      }
    },
    demo: async () => {
      check(
        this.trial && !this.session && !this.data && !this.store.exists() && !this.store.snapshots().length,
      )
      this.cancel()
      this.data = demoData()
      this.active()
    },
    create: async (pass, dark = false, remember = false) => {
      z.boolean().parse(remember)
      check(!this.session && !this.data && !this.store.exists() && !this.store.snapshots().length, 'CONFLICT')
      const epoch = this.epoch
      const data = blank()
      data.settings.dark = z.boolean().parse(dark)
      const result = await createVault(Buffer.from(JSON.stringify(data)), str.parse(pass))
      await this.install(result.file, pass, epoch, null)
      this.pendingLogin = remember
    },
    unlock: async (pass, remember = false) => {
      z.boolean().parse(remember)
      check(!this.data && !this.session)
      await this.install(this.store.load(), str.parse(pass), this.epoch)
      if (remember && this.data) this.remember(Date.now())
      else this.pendingLogin = remember
    },
    change: async (old, next) => {
      const { file, session } = this.current
      check(this.data, 'LOCKED')
      const updated = await session.changePassword(file, str.parse(old), str.parse(next))
      check(session === this.session, 'LOCKED')
      this.store.commit(file, updated, session)
      this.revoke()
      this.file = updated
    },
    send: async (index) => {
      check(!this.data && !this.session)
      const f = this.store.load()
      z.int().min(0).max(9).parse(index)
      check(this.profiles(f)[index])
      this.permit?.cancel()
      this.permit = undefined
      await this.recovery.send(f, this.store.deviceFor(f), index)
    },
    verify: async (index, value) => {
      check(!this.data && !this.session)
      const f = this.store.load()
      const grant = this.recovery.verify(
        f,
        this.store.deviceFor(f),
        str.parse(value),
        z.int().min(0).max(9).parse(index),
      )
      this.cancel()
      this.permit = grant
    },
    reset: async (pass) => {
      check(!this.data && !this.session && this.permit, 'RESET_EXPIRED')
      const previous = this.store.load(),
        epoch = this.epoch
      const profiles = this.profiles(previous)
      const result = await this.permit.reset(previous, str.parse(pass))
      await this.install(result.file, pass, epoch, previous, false, profiles)
    },
    restore: async (name, password) => {
      check(!this.enrollment && (!this.data || this.session))
      const previous = this.store.exists() ? this.store.load() : null
      const file = this.store.snapshot(str.parse(name))
      await this.install(file, str.parse(password), this.epoch, previous, true)
    },
    outlook: async (id, email) => {
      check(this.session && this.outlook, 'NEED_VAULT')
      return this.outlook.login(id, email)
    },
    bindSend: async (profile) => {
      await this.binding.request(this.current.file, smtp.parse(profile))
    },
    bind: async (profile, code, pass) => {
      const { session, file } = this.current
      if (!this.enrollment) await session.authenticate(file, str.parse(pass))
      check(session === this.session, 'LOCKED')
      const verified = this.binding.confirm(file, smtp.parse(profile), str.parse(code))
      let profiles: Profile[] = []
      if (!this.enrollment) {
        try {
          profiles = this.profiles(file)
        } catch {
          check(pass && vaultInfo(file).emailEnabled, 'DEVICE_UNAVAILABLE')
          check((await this.api.state()).emails.length === 0, 'DEVICE_UNAVAILABLE')
        }
      }
      const idx = profiles.findIndex((p) => p.address.toLowerCase() === verified.address.toLowerCase())
      if (idx >= 0) profiles[idx] = verified
      else {
        check(profiles.length < 10, 'EMAIL_LIMIT')
        profiles.push(verified)
      }
      this.outlook?.persist(verified)
      this.replaceProfiles(profiles)
    },
    removeEmail: async (address, pass) => {
      check(this.data, 'LOCKED')
      const { session, file } = this.current
      await session.authenticate(file, str.parse(pass))
      check(this.session === session, 'LOCKED')
      const profiles = this.profiles(file)
      check(profiles.length > 1, 'LAST_EMAIL')
      const keep = profiles.filter((x) => x.address !== address)
      check(keep.length < profiles.length, 'MISSING')
      this.replaceProfiles(keep)
    },
    list: async (group, q) => overview(this.open, str.parse(group), str.parse(q)),
    detail: async (id) => {
      const e = this.find(id)
      return {
        ...summary(e),
        notes: e.notes,
        tags: e.tags,
        fields: e.fields.map((x) => x.name),
        codes: e.codes.map((x) => x.used),
        hasSecret: !!e.secret,
      }
    },
    edit: async (id) => structuredClone(this.find(id)),
    save: async (input) => {
      let id = ''
      this.update((d) => {
        id = upsert(d, input)
      })
      return id
    },
    remove: async (id) => {
      this.find(id)
      this.update((d) => {
        d.entries = d.entries.filter((x) => x.id !== id)
      })
    },
    toggle: async (id, index) => {
      this.update((d) => {
        const e = d.entries.find((item) => item.id === id)
        check(e, 'MISSING')
        if (index === -1) e.favorite = !e.favorite
        else {
          const code = e.codes[z.int().nonnegative().parse(index)]
          check(code)
          code.used = !code.used
        }
      })
    },
    group: async (action, id, name, position) => {
      let result = 'all'
      this.update((d) => {
        if (action === 'add') {
          result = randomUUID()
          d.groups.push({ id: result, name: label.parse(name) })
        } else {
          const item = d.groups.find((g) => g.id === id)
          check(item)
          if (action === 'rename') {
            item.name = label.parse(name)
            result = id
          } else {
            check(action === 'delete')
            d.groups = d.groups.filter((g) => g.id !== id)
            for (const e of d.entries) if (e.category === id) e.category = 'other'
          }
        }
        if (position !== undefined && action !== 'delete') {
          const { pinned, index } = z.strictObject({
            pinned: z.boolean(), index: z.int().nonnegative(),
          }).parse(position)
          const [row] = d.groups.splice(d.groups.findIndex(g => g.id === result), 1)
          check(row)
          if (pinned) row.pinned = true
          else delete row.pinned
          const peers = d.groups.filter(g => !!g.pinned === pinned)
          check(index <= peers.length)
          peers.splice(index, 0, row)
          const rest = d.groups.filter(g => !!g.pinned !== pinned)
          d.groups = pinned ? [...peers, ...rest] : [...rest, ...peers]
        }
      })
      return result
    },
    settings: async (input) =>
      this.update((d) => {
        d.settings = settings.parse(input)
      }),
    reveal: async (f) => this.sensitive(f),
    totp: async (id) => currentTotp(this.find(id).otp),
    copy: async (v) => {
      const wipe = this.open.settings.wipe
      await this.clip.copy(typeof v === 'string' ? z.string().max(262144).parse(v) : this.sensitive(v), wipe)
    },
    generate: async (length, symbols) => {
      check(this.data, 'LOCKED')
      return generatePassword(
        length,
        symbols ? ['upper', 'lower', 'digits', 'symbols'] : ['upper', 'lower', 'digits'],
      )
    },
  }
}
