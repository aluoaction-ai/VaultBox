import { useEffect, useRef, useState, type ReactNode, type ComponentType } from 'react'
import {
  X,
  Copy,
  Eye,
  EyeOff,
  Sun,
  Moon,
  ShieldCheck,
  LockKeyhole,
  KeyRound,
  Apple,
  Landmark,
  LayoutGrid,
  Folder,
  AppWindow,
  Star,
  Clock3,
  Boxes,
  AtSign,
  Globe2,
  Command,
  Flower2,
} from 'lucide-react'
import type { Bridge, Field, Summary } from '../../shared/types'
import { apiState } from '../../shared/types'
declare global {
  interface Window {
    vaultbox: Bridge
  }
}
export const api = window.vaultbox
export function notify(text: string, error = false) {
  window.dispatchEvent(new CustomEvent('note', { detail: { text, error } }))
}
export function fail(e: unknown) {
  notify(e instanceof Error ? e.message : '操作未完成', true)
}
export async function run(task: () => Promise<void>) {
  try {
    await task()
  } catch (e) {
    fail(e)
  }
}
export function Toast() {
  const [note, set] = useState<{ text: string; error: boolean }>()
  useEffect(() => {
    let timer: number
    const show = (e: Event) => {
      set((e as CustomEvent).detail)
      clearTimeout(timer)
      timer = window.setTimeout(() => set(undefined), 2900)
    }
    window.addEventListener('note', show)
    return () => {
      window.removeEventListener('note', show)
      clearTimeout(timer)
    }
  }, [])
  return note ? (
    <div role="status" className={'toast ' + (note.error ? 'bad' : '')}>
      <ShieldCheck size={17} />
      {note.text}
    </div>
  ) : null
}
export function IconButton({
  title,
  children,
  onClick,
  active = false,
  cls = '',
}: {
  title: string
  children: ReactNode
  onClick: () => void
  active?: boolean
  cls?: string
}) {
  return (
    <button
      type="button"
      aria-label={title}
      title={title}
      className={'icon ' + cls + (active ? ' active' : '')}
      onClick={onClick}
    >
      {children}
    </button>
  )
}
export function Mark({ big = false }: { big?: boolean }) {
  return (
    <span className={'mark ' + (big ? 'big' : '')}>
      <span className="dial">
        <span />
      </span>
    </span>
  )
}
export function Theme({ dark, toggle }: { dark: boolean; toggle: () => void }) {
  return (
    <IconButton title={dark ? '切换浅色' : '切换深色'} onClick={toggle}>
      {dark ? <Sun /> : <Moon />}
    </IconButton>
  )
}
export function Modal({ title, children, close }: { title: string; children: ReactNode; close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const d = ref.current!
    d.showModal()
    return () => d.close()
  }, [])
  return (
    <dialog
      ref={ref}
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
    >
      <div className="between">
        <h2>{title}</h2>
        <IconButton title="关闭" onClick={close}>
          <X />
        </IconButton>
      </div>
      {children}
    </dialog>
  )
}
export function InputSecret({
  value,
  change,
  label,
  auto = false,
  placeholder = '',
}: {
  value: string
  change: (s: string) => void
  label: string
  auto?: boolean
  placeholder?: string
}) {
  const [show, set] = useState(false)
  return (
    <div className="secretInput">
      <input
        aria-label={label}
        autoFocus={auto}
        type={show ? 'text' : 'password'}
        autoComplete="off"
        value={value}
        placeholder={placeholder || label}
        onChange={(e) => change(e.target.value)}
      />
      <IconButton title={show ? '隐藏' : '显示'} onClick={() => set(!show)}>
        {show ? <EyeOff /> : <Eye />}
      </IconButton>
    </div>
  )
}
export function CopyButton({ value, label = '内容' }: { value: string | Field; label?: string }) {
  return (
    <IconButton
      title={'复制' + label}
      onClick={() =>
        run(async () => {
          await api.copy(value)
          notify('已复制' + label)
        })
      }
    >
      <Copy />
    </IconButton>
  )
}
export function GroupIcon({ id }: { id: string }) {
  const icons: Record<string, ComponentType<{ size: number }>> = {
    all: LayoutGrid,
    apple: Apple,
    google: AtSign,
    ai: Boxes,
    finance: Landmark,
    other: AppWindow,
    fav: Star,
    expired: Clock3,
  }
  const Icon = icons[id] || Folder
  return <Icon size={17} />
}
export function Badge({ e }: { e: Summary }) {
  if (e.type !== 'api') return null
  const state = apiState(e)
  return (
    <span className={'badge ' + { 已过期: 'red', 余额不足: 'amber', 备用: 'gray', 正常有效: 'green' }[state]}>
      {state}
    </span>
  )
}
export function Avatar({ e, large = false }: { e: Summary; large?: boolean }) {
  const key = e.name.toLowerCase()
  const known: [string, string, ReactNode][] = [
    ['apple', 'apple', <Apple fill="currentColor" />],
    ['google', 'google', <b>G</b>],
    ['openai', 'openai', <Flower2 />],
    ['anthropic', 'anthropic', <b>AI</b>],
    ['github', 'github', <Command />],
    ['deepseek', 'deep', <b>D</b>],
    ['figma', 'figma', <Boxes />],
  ]
  const match = known.find(([name]) => key.includes(name))
  return (
    <span className={'avatar ' + (match?.[1] || e.category) + (large ? ' large' : '')}>
      {match?.[2] || (e.type === 'api' ? <KeyRound /> : e.category === 'finance' ? <Landmark /> : <Globe2 />)}
    </span>
  )
}
export function Confirm({
  title,
  message,
  yes,
  close,
  danger = false,
}: {
  title: string
  message: string
  yes: () => void
  close: () => void
  danger?: boolean
}) {
  return (
    <Modal title={title} close={close}>
      <p className="hint">{message}</p>
      <div className="actions">
        <button type="button" className="secondary" onClick={close}>
          取消
        </button>
        <button type="button" className={danger ? 'danger' : 'primary'} onClick={yes}>
          确认
        </button>
      </div>
    </Modal>
  )
}
export function Lock() {
  return (
    <IconButton title="立即锁定 Ctrl+L" onClick={() => api.lock()}>
      <LockKeyhole />
    </IconButton>
  )
}
