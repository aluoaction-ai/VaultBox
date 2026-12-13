import { createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto'
import { performance } from 'node:perf_hooks'

export const CODE_TTL = 300_000
const COOLDOWN = 60_000

type Challenge = {
  version: string
  key: Buffer
  mac: Buffer
  issued: number
  wall: number
  attempts: number
  ready: boolean
}

function mac(key: Buffer, code: string) {
  return createHmac('sha256', key).update(code).digest()
}

export class EmailChallenge {
  #active?: Challenge
  #nextSend = new Map<string, number>()
  #timer?: NodeJS.Timeout
  readonly #now: () => number
  constructor(now: () => number = () => performance.now()) {
    this.#now = now
  }

  clear(): void {
    clearTimeout(this.#timer)
    this.#active?.key.fill(0)
    this.#active?.mac.fill(0)
    this.#active = undefined
  }

  async send(version: string, deliver: (code: string) => Promise<void>, target = 'default'): Promise<void> {
    const issued = this.#now()
    for (const [id, until] of this.#nextSend) if (until <= issued) this.#nextSend.delete(id)
    if (this.#nextSend.has(target) || this.#nextSend.size >= 10) throw new Error('RESEND_COOLDOWN')
    this.clear()
    this.#nextSend.set(target, issued + COOLDOWN)
    const code = randomInt(1_000_000).toString().padStart(6, '0')
    const key = randomBytes(32)
    const item: Challenge = {
      version,
      issued,
      wall: Date.now(),
      attempts: 0,
      key,
      mac: mac(key, code),
      ready: false,
    }
    this.#active = item
    this.#timer = setTimeout(() => {
      if (this.#active === item) this.clear()
    }, CODE_TTL)
    this.#timer.unref()
    try {
      await deliver(code)
      if (this.#active !== item) throw new Error()
      item.ready = true
    } catch {
      if (this.#active === item) this.clear()
      throw new Error('EMAIL_SEND_FAILED')
    }
  }

  consume(version: string, code: string): void {
    const active = this.#active
    if (!active?.ready) throw new Error('CODE_INVALID')
    if (
      active.version !== version ||
      this.#now() - active.issued >= CODE_TTL ||
      Date.now() - active.wall >= CODE_TTL ||
      Date.now() < active.wall
    ) {
      this.clear()
      throw new Error('CODE_INVALID')
    }
    active.attempts++
    const valid =
      typeof code === 'string' && /^\d{6}$/.test(code) && timingSafeEqual(active.mac, mac(active.key, code))
    if (valid || active.attempts >= 5) this.clear()
    if (!valid) throw new Error('CODE_INVALID')
  }
}
