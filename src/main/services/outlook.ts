import { PublicClientApplication } from '@azure/msal-node'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { readFileSync, lstatSync, readdirSync, unlinkSync } from 'node:fs'
import { z } from 'zod'
import type { Protector, SmtpProfile } from '../security/safe-storage'
import { atomic } from '../storage/vault-store'

const scopes = ['https://outlook.office.com/SMTP.Send', 'offline_access']
const schema = z.strictObject({
  purpose: z.literal('VB-outlook-1'),
  client: z.uuid(),
  ref: z.uuid(),
  account: z.string(),
  address: z.email(),
  cache: z.string(),
})
type Cache = z.infer<typeof schema>
const client = (clientId: string) =>
  new PublicClientApplication({
    auth: { clientId, authority: 'https://login.microsoftonline.com/consumers' },
  })

export class Outlook {
  private pending?: Cache
  private generation = 0
  constructor(
    private dir: string,
    private os: Protector,
    private open: (url: string) => Promise<void>,
  ) {}
  cancel() {
    this.generation++
    this.pending = undefined
  }
  async login(clientId: string, email: string) {
    const address = z.email().parse(email).toLowerCase()
    z.uuid().parse(clientId)
    if (!this.os.isEncryptionAvailable()) throw Error('DEVICE_UNAVAILABLE')
    this.cancel()
    const gen = this.generation
    const app = client(clientId)
    try {
      const response = await app.acquireTokenInteractive({
        scopes,
        loginHint: address,
        openBrowser: async (url) => {
          if (new URL(url).origin !== 'https://login.microsoftonline.com' || gen !== this.generation)
            throw Error()
          await this.open(url)
        },
      })
      if (gen !== this.generation || !response.account || response.account.username.toLowerCase() !== address)
        throw Error()
      const ref = randomUUID()
      this.pending = {
        purpose: 'VB-outlook-1',
        client: clientId,
        account: response.account.homeAccountId,
        address,
        ref,
        cache: app.getTokenCache().serialize(),
      }
      return 'msal:' + ref
    } catch {
      throw Error('OAUTH_FAILED')
    }
  }
  private path(ref: string) {
    return join(this.dir, 'outlook-' + z.uuid().parse(ref) + '.enc')
  }
  private save(cache: Cache) {
    const encrypted = this.os.encryptString(JSON.stringify(cache))
    atomic(this.path(cache.ref), encrypted, (b) => {
      if (this.os.decryptString(b) !== JSON.stringify(cache)) throw Error('DEVICE_UNAVAILABLE')
    })
  }
  persist(profile: SmtpProfile) {
    if (!profile.credential.startsWith('msal:')) return
    if (!this.pending || profile.credential !== 'msal:' + this.pending.ref) throw Error('OAUTH_FAILED')
    this.save(this.pending)
  }
  prune(keep: string[]) {
    this.cancel()
    for (const file of readdirSync(this.dir)) {
      if (
        /^outlook-[a-f0-9-]{36}\.enc$/.test(file) &&
        !keep.some((ref) => ref.startsWith('msal:') && file === 'outlook-' + ref.slice(5) + '.enc')
      )
        unlinkSync(join(this.dir, file))
    }
  }
  async resolve(profile: SmtpProfile, bind: boolean): Promise<SmtpProfile> {
    if (!profile.credential.startsWith('msal:')) return profile
    if (
      profile.host !== 'smtp-mail.outlook.com' ||
      profile.port !== 587 ||
      profile.tls !== 'starttls' ||
      profile.auth !== 'oauth2'
    )
      throw Error('INVALID_SMTP')
    const gen = this.generation,
      ref = profile.credential.slice(5)
    let row: Cache
    if (bind) {
      if (!this.pending) throw Error('OAUTH_FAILED')
      row = this.pending
    } else {
      const file = this.path(ref),
        stat = lstatSync(file)
      if (!stat.isFile() || stat.size > 1024 * 1024) throw Error('OAUTH_FAILED')
      row = schema.parse(JSON.parse(this.os.decryptString(readFileSync(file))))
    }
    if (row.ref !== ref || row.address !== profile.address.toLowerCase()) throw Error('OAUTH_FAILED')
    const app = client(row.client),
      cache = app.getTokenCache()
    cache.deserialize(row.cache)
    const account = await cache.getAccountByHomeId(row.account)
    if (!account) throw Error('OAUTH_FAILED')
    const result = await app.acquireTokenSilent({ scopes, account })
    if (!result?.accessToken || gen !== this.generation) throw Error('OAUTH_FAILED')
    row.cache = cache.serialize()
    if (!bind) this.save(row)
    return { ...profile, credential: result.accessToken }
  }
}
