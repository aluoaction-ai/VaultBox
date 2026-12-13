import { createHash } from 'node:crypto'
type Port = { writeText: (s: string) => Promise<void>; readText: () => Promise<string>; clear: () => void }
function hash(s: string) {
  return createHash('sha256').update(s).digest('hex')
}
export class SafeClipboard {
  #timer?: NodeJS.Timeout
  #owned = ''
  #chain = Promise.resolve()
  constructor(private port: Port) {}
  private run(fn: () => Promise<void>) {
    const task = this.#chain.then(fn)
    this.#chain = task.catch(() => {})
    return task
  }
  copy(value: string, wipe: boolean) {
    if (!value) throw Error('EMPTY')
    return this.run(async () => {
      await this.port.writeText(value)
      clearTimeout(this.#timer)
      this.#owned = wipe ? hash(value) : ''
      if (wipe) this.#timer = setTimeout(() => void this.clear(), 30000)
    })
  }
  clear() {
    return this.run(async () => {
      clearTimeout(this.#timer)
      try {
        if (this.#owned && this.#owned === hash(await this.port.readText())) this.port.clear()
      } catch {}
      this.#owned = ''
    })
  }
}
