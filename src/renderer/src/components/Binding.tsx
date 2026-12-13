import { useState, useEffect } from 'react'
import { ExternalLink, MailCheck, ChevronRight, Trash2, Plus, RefreshCw } from 'lucide-react'
import { SMTP_PRESETS } from '../../../shared/smtp-presets'
import type { Profile, State } from '../../../shared/types'
import { api, InputSecret, notify, IconButton } from '../ui'

export function useCooldown() {
  const [until, start] = useState(0)
  const [now, tick] = useState(() => Date.now())
  useEffect(() => {
    if (!until) return
    const id = setInterval(() => {
      const now = Date.now()
      tick(now)
      if (now >= until) clearInterval(id)
    }, 500)
    return () => clearInterval(id)
  }, [until])
  return {
    seconds: Math.max(0, Math.ceil((until - now) / 1000)),
    begin: () => {
      tick(Date.now())
      start(Date.now() + 60000)
    },
    clear: () => start(0),
  }
}
type Props = { first?: boolean; address?: string; done: () => Promise<void>; cancel: () => void }
export function Binding({ first = false, address = '', done, cancel }: Props) {
  const initial = address.endsWith('@163.com')
    ? 'netease'
    : address.endsWith('@gmail.com')
      ? 'gmail'
      : /@(hotmail|outlook)\.com$/i.test(address)
        ? 'outlook'
        : 'qq'
  const help:Record<string,string>={
    qq:'登录后进入「账号与安全 → 安全设置」，开启 POP3/IMAP/SMTP 服务并生成授权码。',
    netease:'登录网页版，进入「设置 → POP3/SMTP/IMAP」，开启服务并获取授权码。',
    gmail:'请先开启 Google 两步验证，再为 VaultBox 创建应用专用密码。',
    outlook:'Outlook 使用 Microsoft 授权，请在应用注册页配置桌面客户端。',
    custom:'请从你的邮箱服务商官方安全设置中生成 SMTP 授权码。'
  }
  const preset = SMTP_PRESETS[initial]
  const [profile, configure] = useState<Profile>({
    address,
    host: preset.host,
    port: preset.port,
    tls: preset.tls,
    auth: preset.auth,
    credential: '',
  })
  const [client, clientId] = useState(''),
    [provider, select] = useState<string>(initial)
  const [code, enter] = useState(''),
    [busy, pending] = useState(false),
    [sent, sentTo] = useState(false)
  const [old, current] = useState(''),
    [err, error] = useState('')
  const cooldown = useCooldown()
  function update(part: Partial<Profile>) {
    if (part.address !== undefined && profile.address !== part.address) cooldown.clear()
    configure({
      ...profile,
      ...part,
      ...(part.address !== undefined && profile.credential.startsWith('msal:') ? { credential: '' } : {}),
    })
    sentTo(false)
    enter('')
    error('')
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
  return (
    <div className="bindForm stack">
      <fieldset className="stack" disabled={busy}>
        <label>
          邮箱服务
          <select
            disabled={busy}
            value={provider}
            onChange={(ev) => {
              const id = ev.target.value
              select(id)
              const preset = SMTP_PRESETS[id as keyof typeof SMTP_PRESETS]
              update(
                preset
                  ? {
                      host: preset.host,
                      port: preset.port,
                      tls: preset.tls,
                      auth: preset.auth,
                      credential: '',
                    }
                  : { host: '', port: 465, tls: 'implicit', auth: 'password', credential: '' },
              )
            }}
          >
            {Object.entries(SMTP_PRESETS).map(([id, s]) => (
              <option key={id} value={id}>
                {s.name}
              </option>
            ))}
            <option value="custom">自定义 SMTP</option>
          </select>
        </label>
        {provider === 'custom' ? (
          <>
            <div className="pair">
              <label>
                SMTP 服务器
                <input value={profile.host} onChange={(e) => update({ host: e.target.value.trim() })} />
              </label>
              <label>
                端口
                <input
                  type="number"
                  value={profile.port}
                  onChange={(e) => update({ port: +e.target.value })}
                />
              </label>
            </div>
            <div className="pair">
              <select value={profile.tls} onChange={(e) => update({ tls: e.target.value as Profile['tls'] })}>
                <option value="implicit">TLS</option>
                <option value="starttls">STARTTLS</option>
              </select>
              <select
                value={profile.auth}
                onChange={(e) => update({ auth: e.target.value as Profile['auth'] })}
              >
                <option value="password">授权码</option>
                <option value="oauth2">OAuth2</option>
              </select>
            </div>
          </>
        ) : (
          <small>
            {profile.host} · {profile.port} · {profile.tls === 'implicit' ? 'TLS' : 'STARTTLS'}
          </small>
        )}
        <label>
          邮箱地址
          <input
            disabled={busy || !!address}
            type="email"
            placeholder="请输入常用邮箱"
            value={profile.address}
            onChange={(e) => update({ address: e.target.value.trim() })}
          />
        </label>
        <div className="between">
          <label>{provider==='outlook'?'Microsoft 授权':'SMTP 授权'}</label>
          {provider!=='custom'&&<button type="button" className="link mailPortal" title="用默认浏览器打开官方页面" onClick={()=>task(()=>api.mailPortal(provider))}>
          {provider==='outlook'?'打开应用注册':provider==='gmail'?'获取应用专用密码':'获取 SMTP 授权码'}<ExternalLink/></button>}
        </div>
        {provider === 'outlook' ? (
          <>
            <label>
              Microsoft 应用（客户端）ID
              <input
                disabled={busy}
                value={client}
                onChange={(e) => {
                  clientId(e.target.value.trim())
                  update({ credential: '' })
                }}
                placeholder="个人微软账户的桌面应用 ID"
              />
            </label>
            <p className="hint">
              应用需支持个人 Microsoft 账户，注册桌面重定向 http://localhost，并允许 SMTP.Send
              委托权限。登录后将自动刷新令牌。
            </p>
            <button
              className="secondary"
              disabled={busy || !client || !profile.address}
              onClick={() =>
                task(async () => {
                  update({ credential: await api.outlook(client, profile.address) })
                  notify('已授权，请发送绑定验证码')
                })
              }
            >
              {profile.credential ? '授权成功 · 重新登录' : '在系统浏览器登录 Microsoft'}
            </button>
          </>
        ) : (
          <InputSecret
            label={profile.auth === 'password' ? '邮箱 SMTP 授权码' : 'OAuth2 访问令牌'}
            value={profile.credential}
            change={(credential) => update({ credential })}
          />
        )}
        {provider !== 'outlook' && profile.auth === 'oauth2' && (
          <p className="hint">当前使用有效访问令牌，过期后需重新绑定。建议再绑定一个邮箱。</p>
        )}

        {profile.auth === 'password' && (
          <small className="mailHelp">{help[provider]} 请勿填写邮箱登录密码。</small>
        )}
        <div className="flex gap-2">
          <input
            aria-label="邮箱验证码"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            placeholder="6 位验证码"
            value={code}
            onChange={(e) => enter(e.target.value.replace(/\D/g, ''))}
          />
          <button
            type="button"
            className="secondary sendCode"
            disabled={!profile.address || !profile.credential || cooldown.seconds > 0}
            onClick={() =>
              task(async () => {
                await api.bindSend(profile)
                sentTo(true)
                cooldown.begin()
                notify('验证码已发送，5 分钟内有效')
              })
            }
          >
            {cooldown.seconds ? cooldown.seconds + ' 秒后重发' : sent ? '重新发送' : '发送验证码'}
          </button>
        </div>
        {!first && <InputSecret label="当前主密码" value={old} change={current} />}
        {err && (
          <div role="alert" className="error">
            {err}
          </div>
        )}
        <button
          className="primary"
          disabled={!sent || (!first && !old) || code.length !== 6}
          onClick={() =>
            task(async () => {
              await api.bind(profile, code, old)
              await done()
              notify('邮箱验证成功')
            })
          }
        >
          {busy ? '正在处理…' : first ? '验证并进入密码箱' : '验证并保存'} <ChevronRight />
        </button>
      </fieldset>
      <button type="button" className="link" disabled={busy} onClick={cancel}>
        {first ? '返回上一步' : '取消'}
      </button>
    </div>
  )
}
export function MailSettings({ state, reload }: { state: State; reload: () => Promise<void> }) {
  const [editing, edit] = useState<string | null>(null)
  const [remove, ask] = useState(''),
    [pass, password] = useState(''),
    [err, error] = useState(''),
    [busy, pending] = useState(false)
  const close = () => {
    edit(null)
    ask('')
    error('')
    password('')
  }
  if (editing !== null)
    return (
      <section className="card stack">
        <h3>{editing ? '更新邮箱授权' : '添加恢复邮箱'}</h3>
        <Binding
          address={editing}
          done={async () => {
            await reload()
            close()
          }}
          cancel={close}
        />
      </section>
    )
  return (
    <>
      <p className="hint">
        忘记主密码时，任选一个已绑定的邮箱收取验证码即可重设。建议绑定两个独立邮箱，并确保在密码箱外也能登录。
      </p>
      <section className="card">
        {state.emails.map((email, i) => (
          <div key={email} className="settingRow">
            <MailCheck />
            <div className="grow min-w-0">
              <strong className="wrap">{email}</strong>
              <small>邮箱 {i + 1} · 已验证</small>
            </div>
            <IconButton
              title="更新邮箱授权"
              onClick={() => {
                close()
                edit(email)
              }}
            >
              <RefreshCw />
            </IconButton>
            {state.emails.length > 1 && (
              <IconButton
                title="解除绑定"
                onClick={() => {
                  close()
                  ask(email)
                }}
              >
                <Trash2 />
              </IconButton>
            )}
          </div>
        ))}
        {state.emails.length === 0 && (
          <div className="settingRow error">本机邮箱托管不可用。重新验证后将替换失效的托管配置。</div>
        )}
      </section>
      {remove ? (
        <section className="card stack">
          <strong className="wrap">解除绑定 {remove}？</strong>
          <InputSecret label="当前主密码" value={pass} change={password} />
          {err && <div className="error">{err}</div>}
          <div className="actions">
            <button className="secondary" disabled={busy} onClick={close}>
              取消
            </button>
            <button
              className="danger"
              disabled={!pass || busy}
              onClick={async () => {
                pending(true)
                try {
                  await api.removeEmail(remove, pass)
                  await reload()
                  close()
                  notify('已解除绑定')
                } catch (e) {
                  error((e as Error).message)
                } finally {
                  pending(false)
                }
              }}
            >
              确认解绑
            </button>
          </div>
        </section>
      ) : (
        <button className="primary addEmail" disabled={state.emails.length >= 10} onClick={() => edit('')}>
          <Plus />
          添加恢复邮箱
        </button>
      )}
      <p className="hint">
        最多绑定 10 个邮箱，至少保留一个。修改授权码可点击刷新图标重新验证。邮箱找回依赖此 Windows
        用户的本机密钥，重装或换机后请用主密码解锁并重新绑定。
      </p>
    </>
  )
}
