import { Binding, useCooldown } from '../components/Binding'
import { useState, type FormEvent } from 'react'
import {
  ArrowRight,
  ArrowLeft,
  HardDrive,
  ShieldCheck,
  FlaskConical,
  LockKeyhole,
  Mail,
  KeyRound,
} from 'lucide-react'
import { api, Mark, Theme, InputSecret, CopyButton, notify } from '../ui'
import type { State } from '../../../shared/types'

export function Snapshots({ state, done }: { state: State; done: () => Promise<void> }) {
  const [name, choose] = useState(state.backups[0]?.name || '')
  const [pw, set] = useState(''),
    [checked, confirm] = useState(false),
    [busy, pending] = useState(false),
    [err, error] = useState('')
  if (!state.backups.length) return <p className="hint">尚无快照。首次修改后会保留上一版密码库。</p>
  return (
    <div className="stack">
      <select
        aria-label="选择备份"
        value={name}
        onChange={(e) => {
          choose(e.target.value)
          confirm(false)
        }}
      >
        {state.backups.map((b) => (
          <option key={b.name} value={b.name}>
            {new Date(b.time).toLocaleString('zh-CN', { hour12: false })} · {Math.ceil(b.size / 1024)} KB{' '}
            {b.name.endsWith('.tmp') ? ' · 中断写入' : ''}
          </option>
        ))}
      </select>
      <InputSecret label="快照当时的主密码" value={pw} change={set} />
      <label className="check">
        <input type="checkbox" checked={checked} onChange={(e) => confirm(e.target.checked)} />
        确认恢复所选版本，当前文件会先备份
      </label>
      <p className="hint">恢复后请用当时的主密码登录。若原邮箱不可用，请在设置中重新绑定。</p>
      {err && <div className="error">{err}</div>}
      <button
        type="button"
        className="primary"
        disabled={!checked || !pw || busy}
        onClick={async () => {
          pending(true)
          try {
            await api.restore(name, pw)
            await done()
            notify('已恢复加密快照')
          } catch (e) {
            error((e as Error).message)
          } finally {
            pending(false)
          }
        }}
      >
        验证并恢复
      </button>
    </div>
  )
}
type Props = { state: State; refresh: () => Promise<State>; dark: boolean; theme: (x: boolean) => void }
export default function Auth({ state, refresh, dark, theme }: Props) {
  const [remember, keep] = useState(true)
  const base = state.enroll ? 'enroll' : state.exists ? 'unlock' : state.backups.length ? 'backup' : 'create'
  const [view, go] = useState<string>(base)
  const [pw, set] = useState(''),
    [again, repeat] = useState(''),
    [code, enter] = useState('')
  const [busy, pending] = useState(false),
    [err, error] = useState(''),
    [sentIndex, sentTo] = useState(-1)
  const [index, choose] = useState(0),
    sent = index === sentIndex
  const cooldown = useCooldown()
  const newPw = view === 'create' || view === 'reset',
    verify = view === 'email'
  const title: Record<string, string> = {
    unlock: '欢迎回来',
    create: '设置主密码',
    reset: '设置新主密码',
    email: '邮箱找回',
    backup: '恢复历史快照',
    enroll: '绑定恢复邮箱',
  }
  const hint: Record<string, string> = {
    unlock: state.email ? '输入主密码，解锁本机保存的账号与密钥。' : '输入原主密码，下一步验证恢复邮箱。',
    create: '设置后需验证一个常用邮箱，忘记主密码时可以用它找回。',
    reset: '邮箱已验证。重设后将保留已绑定的所有邮箱。',
    email: '任选一个能收信的邮箱。验证码 5 分钟内有效，最多尝试 5 次。',
    backup: '选择本机的加密备份，验证通过后才会恢复。',
    enroll: '验证常用邮箱后，可在设置中添加备用邮箱。',
  }
  function switchTo(to: string) {
    set('')
    repeat('')
    enter('')
    error('')
    go(to)
  }
  async function task(fn: () => Promise<void>) {
    if (busy) return
    pending(true)
    error('')
    try {
      await fn()
    } catch (e) {
      error((e as Error).message)
    } finally {
      pending(false)
    }
  }
  function submit(e: FormEvent) {
    e.preventDefault()
    void task(async () => {
      if (verify) {
        await api.verify(index, code)
        switchTo('reset')
        return
      }
      if (newPw) {
        if (pw !== again) throw Error('两次输入的主密码不一致')
        if (view === 'create') await api.create(pw, dark, remember)
        else await api.reset(pw)
      } else await api.unlock(pw, remember)
      set('')
      repeat('')
      await refresh()
    })
  }
  return (
    <div className="auth">
      <header className="drag">
{state.trial && <span className="trial">试用版</span>}
        <div className="grow" />
        <Theme dark={dark} toggle={() => theme(!dark)} />
      </header>
      <div className="authCenter">
        <div className={'authCard ' + (state.enroll ? 'bindingCard' : '')}>
          {state.enroll ? (
            <span className="mailMark">
              <Mail />
            </span>
          ) : (
            <Mark big />
          )}
          {(state.enroll || view === 'create') && (
            <div className="steps">
              <i />
              <i className={state.enroll ? 'filled' : ''} />
            </div>
          )}
          <h1>{title[view]}</h1>
          <p>{hint[view]}</p>
          {state.enroll ? (
            <>
              <Binding
                first
                done={async () => {
                  await refresh()
                }}
                cancel={() => void api.lock()}
              />
              <small className="privacyLine">邮箱找回依赖本机密钥，换机或重装后仍需主密码。</small>
            </>
          ) : (
            <>
              {view === 'backup' ? (
                <Snapshots
                  state={state}
                  done={async () => {
                    await refresh()
                  }}
                />
              ) : (
                <form className="stack" onSubmit={submit}>
                  {verify ? (
                    <>
                      <select
                        aria-label="选择恢复邮箱"
                        disabled={busy}
                        value={index}
                        onChange={(e) => {
                          choose(+e.target.value)
                          enter('')
                          error('')
                          cooldown.clear()
                        }}
                      >
                        {state.emails.map((email, i) => (
                          <option key={i} value={i}>
                            邮箱 {i + 1} · {email}
                          </option>
                        ))}
                      </select>
                      <div className="flex gap-2">
                        <input
                          autoFocus
                          inputMode="numeric"
                          maxLength={6}
                          value={code}
                          aria-label="验证凭据"
                          onChange={(e) => enter(e.target.value.replace(/\D/g, ''))}
                          placeholder="6 位验证码"
                        />
                        <button
                          type="button"
                          className="secondary sendCode"
                          disabled={busy || cooldown.seconds > 0}
                          onClick={() =>
                            task(async () => {
                              await api.send(index)
                              sentTo(index)
                              enter('')
                              cooldown.begin()
                              notify('验证码已发送')
                            })
                          }
                        >
                          {cooldown.seconds
                            ? cooldown.seconds + ' 秒后重发'
                            : sent
                              ? '重新发送'
                              : '发送验证码'}
                        </button>
                      </div>
                    </>
                  ) : (
                    <>
                      <InputSecret
                        auto
                        label={newPw ? '主密码，至少 12 个字符' : '输入主密码'}
                        value={pw}
                        change={set}
                      />
                      {newPw && <InputSecret label="再次输入主密码" value={again} change={repeat} />}
                      {(view === 'unlock' || view === 'create') && (
                        <label className="check">
                          <input type="checkbox" checked={remember} onChange={e => keep(e.target.checked)} />
                          本机 24 小时免登录，期间暂停闲置锁定
                        </label>
                      )}
                    </>
                  )}
                  {err && (
                    <div role="alert" className="error">
                      {err}
                    </div>
                  )}
                  <button
                    className="primary"
                    disabled={busy || (verify ? !sent || code.length !== 6 : !pw) || (newPw && !again)}
                  >
                    {busy
                      ? '正在处理…'
                      : verify
                        ? '验证身份'
                        : view === 'create'
                          ? '下一步 · 绑定邮箱'
                          : view === 'reset'
                            ? '重设并解锁'
                            : state.email
                              ? '解锁密码箱'
                              : '下一步 · 绑定邮箱'}{' '}
                    <ArrowRight />
                  </button>
                </form>
              )}
              {view === 'create' && state.trial && (
                <button
                  type="button"
                  className="link demoLink"
                  disabled={busy}
                  onClick={() =>
                    task(async () => {
                      await api.demo()
                      await refresh()
                    })
                  }
                >
                  <FlaskConical />
                  先体验示例库 · 不保存更改
                </button>
              )}
              {view === 'unlock' && (
                <div className="authLinks">
                  {state.available && (
                    <button disabled={busy} onClick={() => switchTo('email')}>
                      <Mail />
                      忘记密码？用邮箱找回
                    </button>
                  )}
                  {state.backups.length > 0 && (
                    <button disabled={busy} onClick={() => switchTo('backup')}>
                      恢复备份
                    </button>
                  )}
                </div>
              )}
              {view === 'unlock' && state.email && !state.available && (
                <p className="hint">本机托管文件不可用，请先用主密码解锁，再重新绑定邮箱。</p>
              )}
              {view !== base && (
                <button className="link demoLink" disabled={busy} onClick={() => void api.lock()}>
                  <ArrowLeft />
                  返回解锁
                </button>
              )}
            </>
          )}
        </div>
      </div>
      <div className="authBottom">
        <ShieldCheck />
        AES-256-GCM<span>·</span>
        <HardDrive />
        仅本机存储
        {state.trial && (
          <>
            <span>·</span>
            <LockKeyhole />
            独立试用数据
          </>
        )}
      </div>
    </div>
  )
}
