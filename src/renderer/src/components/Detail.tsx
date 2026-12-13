import { useEffect, useState, type ReactNode } from 'react'
import {
  Eye,
  EyeOff,
  Star,
  ShieldCheck,
  Trash2,
  SquarePen,
  Timer,
  KeyRound,
  NotebookText,
  Check,
  Copy,
  Ellipsis,
  Tag,
  LockKeyhole,
  FileKey2,
} from 'lucide-react'
import { api, Avatar, Badge, CopyButton, IconButton, run, notify, Confirm } from '../ui'
import { apiState, type Detail as Model, type Field } from '../../../shared/types'

function Row({
  name,
  value,
  field,
  children,
}: {
  name: string
  value?: string
  field?: Field
  children?: ReactNode
}) {
  const [plain, set] = useState<string>()
  useEffect(() => {
    if (plain !== undefined) {
      const t = setTimeout(() => set(undefined), 20000)
      return () => clearTimeout(t)
    }
  }, [plain])
  return (
    <div className="fieldRow">
      <span className="fieldName">{name}</span>
      <div className={'grow min-w-0 wrap ' + (field ? 'mono' : '')}>
        {children ?? (field ? (plain ?? '••••••••••••') : value)}
      </div>
      {field && (
        <IconButton
          title={plain === undefined ? '显示' + name : '隐藏' + name}
          onClick={() => run(async () => set(plain === undefined ? await api.reveal(field) : undefined))}
        >
          {plain === undefined ? <Eye /> : <EyeOff />}
        </IconButton>
      )}
      <CopyButton value={field ?? value ?? ''} label={name} />
    </div>
  )
}
function Otp({ id }: { id: string }) {
  const [otp, set] = useState<{ code: string; validUntil: number }>()
  const [now, time] = useState(Date.now)
  useEffect(() => {
    let active = true,
      until = 0,
      busy = false
    async function tick() {
      const t = Date.now()
      time(t)
      if (!busy && (t >= until || until - t > 30000)) {
        busy = true
        try {
          const value = await api.totp(id)
          if (active) {
            set(value)
            until = value.validUntil
          }
        } catch {
          if (active) set(undefined)
          until = t + 5000
        } finally {
          busy = false
        }
      }
    }
    void tick()
    const timer = setInterval(tick, 250)
    return () => {
      active = false
      clearInterval(timer)
    }
  }, [id])
  const remaining = otp ? Math.max(0, (otp.validUntil - now) / 1000) : 0
  return (
    <div className="otp">
      <div className="otpText">
        <span>动态验证码</span>
        <b>{remaining ? otp!.code.slice(0, 3) + ' ' + otp!.code.slice(3) : '— — —'}</b>
      </div>
      <div className={'countdown ' + (remaining < 6 ? 'urgent' : '')}>
        <svg viewBox="0 0 40 40">
          <circle cx="20" cy="20" r="17" />
          <circle cx="20" cy="20" r="17" pathLength="30" strokeDasharray={remaining + ' 30'} />
        </svg>
        {Math.ceil(remaining)}
      </div>
      <CopyButton value={{ id, key: 'otp' }} label="动态验证码" />
    </div>
  )
}
export default function Detail({
  e,
  category,
  edit,
  refresh,
}: {
  e: Model
  category: string
  edit: () => void
  refresh: () => Promise<void>
}) {
  const [deleting, ask] = useState(false)
  const modify = (index: number) =>
    run(async () => {
      await api.toggle(e.id, index)
      await refresh()
    })
  const isApi = e.type === 'api'
  return (
    <>
      <div className="toolbar drag">
        <div className="crumb">
          <button
            title="复制所属板块"
            onClick={() =>
              run(async () => {
                await api.copy(category)
                notify('已复制所属板块')
              })
            }
          >
            {category}
          </button>
          <span>/</span>
          {isApi ? 'API Key' : '通用账号'}
        </div>
        <div className="grow" />
        <IconButton
          title={e.favorite ? '取消收藏' : '添加收藏'}
          cls={e.favorite ? 'gold' : ''}
          onClick={() => modify(-1)}
        >
          <Star fill={e.favorite ? 'currentColor' : 'none'} />
        </IconButton>
        <button className="secondary compact" onClick={edit}>
          <SquarePen />
          编辑
        </button>
      </div>
      <div className="scroll detailScroll">
        <div className="identity">
          <Avatar e={e} large />
          <div className="min-w-0">
            <div className="flex items-center gap-3">
              <h1 className="truncate">{e.name}</h1>
              {isApi && (
                <button
                  title="复制状态"
                  onClick={() =>
                    run(async () => {
                      await api.copy(apiState(e))
                      notify('已复制状态')
                    })
                  }
                >
                  <Badge e={e} />
                </button>
              )}
            </div>
            <div className="tags">
              {e.tags.length ? (
                e.tags.map((tag, i) => (
                  <button
                    className="tag"
                    title="复制标签"
                    key={i}
                    onClick={() =>
                      run(async () => {
                        await api.copy(tag)
                        notify('已复制标签')
                      })
                    }
                  >
                    {tag}
                  </button>
                ))
              ) : (
                <small>{category}</small>
              )}
            </div>
          </div>
          <CopyButton value={e.name} label="名称" />
        </div>
        <section className="card">
          {e.login && <Row name="登录账号" value={e.login} />}
          {isApi && e.url && <Row name="Base URL" value={e.url} />}
          {e.hasSecret && <Row name={isApi ? 'API Key' : '密码'} field={{ id: e.id, key: 'secret' }} />}
          {!isApi && e.url && <Row name="网站" value={e.url} />}
          {isApi && e.expiry && <Row name="到期日期" value={e.expiry} />}
          {!e.login && !e.url && !e.hasSecret && !e.expiry && <Row name="所属板块" value={category} />}
        </section>
        {e.hasOtp && <Otp id={e.id} />}
        {e.codes.length > 0 && (
          <>
            <div className="sectionLabel">
              <ShieldCheck />
              备用恢复码<span>{e.codes.filter((x) => !x).length} 个可用</span>
            </div>
            <section className="card">
              {e.codes.map((used, i) => (
                <div className={'codeRow ' + (used ? 'used' : '')} key={i}>
                  <button
                    className="checkCode"
                    aria-label={used ? '恢复可用' : '标记已使用'}
                    title={used ? '恢复可用' : '标记已使用'}
                    onClick={() => modify(i)}
                  >
                    {used && <Check />}
                  </button>
                  <Row
                    name={'#' + String(i + 1).padStart(2, '0')}
                    field={{ id: e.id, key: 'code', index: i }}
                  />
                </div>
              ))}
            </section>
          </>
        )}
        {e.fields.length > 0 && (
          <>
            <div className="sectionLabel">
              <FileKey2 />
              敏感字段
            </div>
            <section className="card">
              {e.fields.map((name, index) => (
                <Row name={name} key={index} field={{ id: e.id, key: 'field', index }} />
              ))}
            </section>
          </>
        )}
        {e.notes && (
          <>
            <div className="sectionLabel">
              <NotebookText />
              {isApi ? '用途与额度' : '备注'}
            </div>
            <section className="card notes">
              <div className="wrap grow">{e.notes}</div>
              <CopyButton value={e.notes} label="备注" />
            </section>
          </>
        )}
        <div className="bottomInfo">
          更新于 {new Date(e.updated).toLocaleString('zh-CN', { hour12: false })}
          <div className="grow" />
          <button className="textDanger" onClick={() => ask(true)}>
            <Trash2 />
            删除条目
          </button>
        </div>
      </div>
      {deleting && (
        <Confirm
          title="删除条目？"
          message={'将删除「' + e.name + '」及其所有敏感字段。'}
          danger
          close={() => ask(false)}
          yes={() =>
            run(async () => {
              await api.remove(e.id)
              ask(false)
              await refresh()
              notify('条目已删除')
            })
          }
        />
      )}
    </>
  )
}
