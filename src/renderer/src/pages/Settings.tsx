import { useState, useEffect, type ReactNode } from 'react'
import {
  ArrowLeft,
  ShieldCheck,
  Mail,
  HardDrive,
  ChevronRight,
  Check,
  KeyRound,
  Clipboard,
  Timer,
  LockKeyhole,
  RefreshCw,
  Folder,
  EyeOff,
} from 'lucide-react'
import type { Profile, Settings as Options, State } from '../../../shared/types'
import { MailSettings } from '../components/Binding'
import { api, InputSecret, notify, fail, CopyButton } from '../ui'
import { Snapshots } from './Auth'
type Props = {
  state: State
  settings: Options
  close: () => void
  reload: () => Promise<void>
  save: (input: Options) => Promise<void>
}
function Switch({ value, toggle }: { value: boolean; toggle: () => void }) {
  return (
    <button role="switch" aria-checked={value} className={'switch ' + (value ? 'on' : '')} onClick={toggle}>
      <span />
    </button>
  )
}
export default function Settings({ state, settings, close, reload, save }: Props) {
  const [page, go] = useState('main'),
    [old, current] = useState(''),
    [next, set] = useState(''),
    [again, repeat] = useState('')
  const [busy, pending] = useState(false)
  const [minutes, editMinutes] = useState(settings.idle || 5)
  function back() {
    go('main')
    current('')
    set('')
    repeat('')
  }
  async function task(fn: () => Promise<void>) {
    if (busy) return
    pending(true)
    try {
      await fn()
    } catch (e) {
      fail(e)
    } finally {
      pending(false)
    }
  }
  function option(part: Partial<Options>) {
    void task(() => save({ ...settings, ...part }))
  }
  function item(icon: ReactNode, title: string, description: string, control: ReactNode) {
    return (
      <div className="settingRow">
        {icon}
        <div className="grow min-w-0">
          <strong>{title}</strong>
          <small>{description}</small>
        </div>
        {control}
      </div>
    )
  }
  const link = (id: string) => (
    <button disabled={state.demo} className="secondary compact" onClick={() => go(id)}>
      管理
      <ChevronRight />
    </button>
  )
  const label = (
    { main: '设置', email: '邮箱找回', password: '修改主密码', backup: '加密备份' } as Record<string, string>
  )[page]
  return (
    <>
      <div className="toolbar drag">
        <button className="link" disabled={busy} onClick={page === 'main' ? close : back}>
          <ArrowLeft />
          返回
        </button>
        <strong>{label}</strong>
      </div>
      <div className="scroll editScroll stack">
        {state.demo && (
          <p className="hint">示例库仅在内存中运行。退出示例并创建密码箱后，即可管理主密码、邮箱和备份。</p>
        )}
        {page === 'main' && (
          <>
            <h3>安全与隐私</h3>
            {!!state.loginUntil && (
              <div className="between card p-3">
                <div>
                  <strong>本机免登录至 {new Date(state.loginUntil).toLocaleString('zh-CN', {month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'})}</strong>
                  <div className="hint">关闭后重开仍有效。立即锁定可提前结束。</div>
                </div>
                <button className="secondary compact" onClick={() => void api.lock()}>立即锁定</button>
              </div>
            )}
            <section className="card">
              {item(
                <Timer />,
                '自动锁定',
                state.loginUntil ? '免登录期间暂停，下次普通解锁后生效' : '无操作达到指定时长后锁定',
                <Switch
                  value={!!settings.idle}
                  toggle={() => option({ idle: settings.idle ? 0 : minutes || 5 })}
                />,
              )}
              {!!settings.idle && (
                <div className="minute">
                  等待
                  <input
                    aria-label="等待分钟"
                    type="number"
                    min={1}
                    max={1440}
                    value={minutes || ''}
                    onChange={(e) => editMinutes(+e.target.value)}
                  />
                  分钟
                  <button
                    className="link"
                    disabled={
                      !Number.isInteger(minutes) || minutes < 1 || minutes > 1440 || minutes === settings.idle
                    }
                    onClick={() => option({ idle: minutes })}
                  >
                    应用
                  </button>
                </div>
              )}
              {item(
                <Clipboard />,
                '自动清空剪贴板',
                '复制后 30 秒清空，保留后来复制的其他内容',
                <Switch value={settings.wipe} toggle={() => option({ wipe: !settings.wipe })} />,
              )}
              {item(
                <EyeOff />,
                '深色外观',
                '切换密码箱显示主题',
                <Switch value={settings.dark} toggle={() => option({ dark: !settings.dark })} />,
              )}
            </section>
            <p className="hint">
              Windows 剪贴板历史和其他剪贴板工具可能保留副本。系统锁屏或休眠时，密码箱会立即锁定。
            </p>
            <h3>解锁与恢复</h3>
            <section className="card">
              {item(<KeyRound />, '主密码', '更改解锁密码，保留已验证的邮箱', link('password'))}
              {item(
                <Mail />,
                '邮箱找回',
                state.email
                  ? state.available
                    ? '已绑定 ' + state.emails.length + ' 个邮箱'
                    : '托管不可用，请重新绑定'
                  : '未开启',
                link('email'),
              )}
              {item(
                <HardDrive />,
                '历史快照',
                '已保留 ' + state.backups.filter((b) => b.name.endsWith('.enc')).length + ' / 10 份加密快照',
                link('backup'),
              )}
            </section>
            <section className="card">
              {item(
                <Folder />,
                state.demo ? '内存示例库' : state.trial ? '试用数据目录' : '密码库目录',
                state.demo ? '退出即清空' : state.path,
                state.demo ? null : <CopyButton value={state.path} label="目录" />,
              )}
            </section>
            <p className="hint">VaultBox 1.1.0 · Windows Desktop</p>
          </>
        )}
        {page === 'password' && (
          <section className="card stack">
            <InputSecret auto label="当前主密码" value={old} change={current} />
            <InputSecret label="新主密码，至少 12 个字符" value={next} change={set} />
            <InputSecret label="确认新主密码" value={again} change={repeat} />
            <p className="hint">
              历史快照仍使用当时的主密码。若怀疑旧密钥已泄露，请通过锁屏页的恢复流程轮换数据密钥。
            </p>
            <button
              className="primary"
              disabled={busy || !old || !next || !again}
              onClick={() =>
                task(async () => {
                  if (next !== again) throw Error('新密码不一致')
                  await api.change(old, next)
                  back()
                  await reload()
                  notify('主密码已更新')
                })
              }
            >
              确认修改
            </button>
          </section>
        )}
        {page === 'backup' && (
          <section className="card stack">
            <p className="hint">每次保存前自动保留上一版本。恢复会替换整个密码箱，请留意快照时间。</p>
            <Snapshots
              state={state}
              done={async () => {
                await reload()
                close()
              }}
            />
          </section>
        )}
        {page === 'email' && <MailSettings state={state} reload={reload} />}
      </div>
    </>
  )
}
