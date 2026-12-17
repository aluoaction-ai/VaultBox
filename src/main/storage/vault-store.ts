import {
  closeSync,
  existsSync,
  fsyncSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  readdirSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { MAX_FILE } from '../security/crypto'
import { vaultInfo, type VaultSession } from '../security/envelope'
import { digest } from '../security/safe-storage'
import type { Backup } from '../../shared/types'
import { parseData } from '../services/model'

function read(path: string, max = MAX_FILE) {
  const info = lstatSync(path)
  if (!info.isFile() || info.size > max) throw Error('INVALID_VAULT')
  return readFileSync(path)
}
export function atomic(path: string, value: Buffer, verify: (b: Buffer) => void) {
  const temp = path + '.' + randomUUID() + '.tmp'
  const fd = openSync(temp, 'wx', 0o600)
  try {
    try {
      writeFileSync(fd, value)
      fsyncSync(fd)
    } finally {
      closeSync(fd)
    }
    const check = read(temp)
    if (!check.equals(value)) throw Error('WRITE_FAILED')
    verify(check)
    renameSync(temp, path)
  } catch (err) {
    try {
      unlinkSync(temp)
    } catch {}
    throw err
  }
}
function boundHash(file: Buffer): string | null {
  vaultInfo(file)
  return JSON.parse(file.toString()).device
}
export class VaultStore {
  readonly main: string
  readonly backupDir: string
  readonly device: string
  warning = ''
  constructor(readonly dir: string) {
    this.main = join(dir, 'vault.enc')
    this.device = join(dir, 'device.enc')
    this.backupDir = join(dir, 'backups')
    for (const path of [dir, this.backupDir]) {
      mkdirSync(path, { recursive: true })
      const st = lstatSync(path)
      if (!st.isDirectory() || st.isSymbolicLink()) throw Error('INVALID_PATH')
    }
  }
  private get ticket() {
    return join(this.dir, 'login.enc')
  }
  readLogin() {
    return existsSync(this.ticket) ? read(this.ticket, 16384) : undefined
  }
  saveLogin(ticket: Buffer, verify: (b: Buffer) => void) {
    atomic(this.ticket, ticket, verify)
  }
  forgetLogin() {
    if (!existsSync(this.ticket)) return
    try {
      unlinkSync(this.ticket)
    } catch {
      atomic(this.ticket, Buffer.alloc(0), () => {})
    }
  }
  exists() {
    return existsSync(this.main)
  }
  load() {
    return read(this.main)
  }
  snapshots(): Backup[] {
    const list: Backup[] = []
    for (const path of [this.backupDir, this.dir]) {
      for (const name of readdirSync(path)) {
        if (
          path === this.dir
            ? !/^vault\.enc\.[a-f0-9-]{36}\.tmp$/.test(name)
            : !/^vault-\d+-[a-f0-9-]{36}\.enc$/.test(name)
        )
          continue
        const stat = lstatSync(join(path, name))
        if (stat.isFile()) list.push({ name, time: stat.mtimeMs, size: stat.size })
      }
    }
    return list.sort((a, b) => b.time - a.time)
  }
  snapshot(name: string) {
    if (!this.snapshots().some((x) => x.name === name)) throw Error('MISSING')
    return read(join(name.endsWith('.tmp') ? this.dir : this.backupDir, name))
  }
  deviceFor(file: Buffer) {
    const hash = boundHash(file)
    if (hash)
      for (const path of [this.device, this.device + '.next']) {
        try {
          const buf = read(path, 2097152)
          if (digest(buf) === hash) return buf
        } catch {}
      }
    throw Error('DEVICE_UNAVAILABLE')
  }
  // If Windows stopped between the two renames, the authenticated hash identifies
  // which of the two device files belongs to the currently committed vault.
  reconcile(file: Buffer) {
    const hash = boundHash(file)
    const pending = this.device + '.next'
    if (!hash) {
      for (const p of [this.device, pending]) if (existsSync(p)) unlinkSync(p)
    } else if (existsSync(pending)) {
      if (digest(read(pending, 2097152)) === hash) renameSync(pending, this.device)
      else unlinkSync(pending)
    }
  }
  commit(
    previous: Buffer | null,
    next: Buffer,
    session: VaultSession,
    device?: Buffer | null,
    restore = false,
  ) {
    const verify = (b: Buffer) => {
      parseData(session.read(b))
    }
    verify(next)
    if (this.exists() !== !!previous || (previous && !this.load().equals(previous))) throw Error('CONFLICT')
    if (previous) {
      if (!restore) this.reconcile(previous)
      const target = join(this.backupDir, 'vault-' + Date.now() + '-' + randomUUID() + '.enc')
      atomic(target, previous, (b) => {
        if (!b.equals(previous)) throw Error('WRITE_FAILED')
      })
    }
    if (device) {
      const expected = boundHash(next)
      atomic(this.device + '.next', device, (b) => {
        if (digest(b) !== expected) throw Error('WRITE_FAILED')
      })
    }
    atomic(this.main, next, verify)
    const saved = this.load()
    if (!saved.equals(next)) throw Error('CONFLICT')
    verify(saved)
    this.warning = ''
    try {
      this.reconcile(next)
      for (const old of this.snapshots()
        .filter((x) => x.name.endsWith('.enc'))
        .slice(10)) {
        unlinkSync(join(this.backupDir, old.name))
      }
    } catch {
      this.warning = '已保存。旧备份或本机托管文件未完成清理，请检查目录权限。'
    }
  }
}
