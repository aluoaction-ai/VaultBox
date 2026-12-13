import { useState, type FormEvent } from 'react'
import { Check, KeyRound, UserRound, Plus, X, WandSparkles, Trash2, Star } from 'lucide-react'
import type { Entry, Overview } from '../../../shared/types'
import { statuses } from '../../../shared/types'
import { api, IconButton, InputSecret, notify, run, Confirm } from '../ui'

export default function Editor({
  initial,
  groups,
  cancel,
  saved,
}: {
  initial: Entry
  groups: Overview['groups']
  cancel: () => void
  saved: (id: string, group: string) => Promise<void>
}) {
  const [e, set] = useState(initial)
  const [tags, tag] = useState(initial.tags.join('，'))
  const [codes, code] = useState(initial.codes.map((c) => c.value).join('\n'))
  const [busy, pending] = useState(false),
    [discard, ask] = useState(false)
  const [length, size] = useState(24),
    [symbols, sym] = useState(true),
    [generator, gen] = useState(false)
  const patch = (part: Partial<Entry>) => set((old) => ({ ...old, ...part }))
  const isApi = e.type === 'api'
  function field(k: 'login' | 'url' | 'name' | 'expiry', label: string, placeholder = '') {
    return (
      <label>
        {label}
        <input
          aria-label={label}
          value={e[k]}
          autoFocus={k === 'name'}
          type={k === 'expiry' ? 'date' : 'text'}
          placeholder={placeholder}
          maxLength={k === 'name' ? 256 : 32768}
          onChange={(ev) => patch({ [k]: ev.target.value })}
        />
      </label>
    )
  }
  async function submit(ev: FormEvent) {
    ev.preventDefault()
    if (busy) return
    const rows = codes
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean)
    if (new Set(rows).size < rows.length) {
      notify('存在重复的备用恢复码', true)
      return
    }
    if (!e.name.trim() || e.fields.some((f) => !f.name.trim())) {
      notify('请填写名称和自定义字段名', true)
      return
    }
    pending(true)
    await run(async () => {
      const id = await api.save({
        ...e,
        tags: [
          ...new Set(
            tags
              .split(/[,，、\n]/)
              .map((s) => s.trim())
              .filter(Boolean),
          ),
        ],
        codes: rows.map((value) => ({ value, used: initial.codes.some((x) => x.value === value && x.used) })),
      })
      await saved(id, e.category)
      notify('已保存')
    })
    pending(false)
  }
  function back() {
    if (
      JSON.stringify(e) !== JSON.stringify(initial) ||
      tags !== initial.tags.join('，') ||
      codes !== initial.codes.map((c) => c.value).join('\n')
    )
      ask(true)
    else cancel()
  }
  return (
    <form className="editor" autoComplete="off" onSubmit={submit}>
      <div className="toolbar drag">
        <strong>{initial.id ? '编辑条目' : '新建条目'}</strong>
        <div className="grow" />
        <button type="button" className="link" onClick={back}>
          取消
        </button>
        <button className="primary compact" disabled={busy}>
          <Check />
          保存
        </button>
      </div>
      <div className="scroll editScroll stack">
        <div className="segments">
          <button
            type="button"
            className={isApi ? '' : 'selected'}
            onClick={() => patch({ type: 'account' })}
          >
            <UserRound />
            通用账号
          </button>
          <button type="button" className={isApi ? 'selected' : ''} onClick={() => patch({ type: 'api' })}>
            <KeyRound />
            API Key
          </button>
        </div>
        <section className="card stack">
          <div className="flex items-end gap-2">
            <div className="grow">
              {field('name', isApi ? '厂商名称' : '名称 / 平台', isApi ? '例如 OpenAI' : '例如 Apple 账户')}
            </div>
            <IconButton
              title="收藏"
              cls={e.favorite ? 'gold' : ''}
              onClick={() => patch({ favorite: !e.favorite })}
            >
              <Star fill={e.favorite ? 'currentColor' : 'none'} />
            </IconButton>
          </div>
          <div className="pair">
            <label>
              所属板块
              <select value={e.category} onChange={(ev) => patch({ category: ev.target.value })}>
                {groups.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              标签
              <input placeholder="用逗号分隔" value={tags} onChange={(ev) => tag(ev.target.value)} />
            </label>
          </div>
          {field('login', '登录账号 / 邮箱')}
          {isApi && field('url', 'Base URL / 接口地址', 'https://')}
          <div>
            <div className="between">
              <label>{isApi ? 'API Key' : '密码'}</label>
              {!isApi && (
                <button type="button" className="link" onClick={() => gen(!generator)}>
                  <WandSparkles />
                  随机生成
                </button>
              )}
            </div>
            <InputSecret
              label={isApi ? 'API Key' : '密码'}
              value={e.secret}
              change={(secret) => patch({ secret })}
            />
          </div>
          {!isApi && generator && (
            <div className="generator">
              <span>{length} 位</span>
              <input
                type="range"
                min={12}
                max={64}
                value={length}
                onChange={(ev) => size(+ev.target.value)}
              />
              <label className="check">
                <input type="checkbox" checked={symbols} onChange={(ev) => sym(ev.target.checked)} />
                符号
              </label>
              <button
                type="button"
                className="secondary compact"
                onClick={() =>
                  run(async () => {
                    patch({ secret: await api.generate(length, symbols) })
                    notify('随机密码已填入')
                  })
                }
              >
                生成并填入
              </button>
            </div>
          )}
          {!isApi && field('url', '网站', 'https://')}
          {isApi && (
            <div className="pair">
              <label>
                状态
                <select
                  value={e.status}
                  onChange={(ev) => patch({ status: ev.target.value as Entry['status'] })}
                >
                  {statuses.map((s) => (
                    <option key={s}>{s}</option>
                  ))}
                </select>
              </label>
              {field('expiry', '到期日期')}
            </div>
          )}
        </section>
        <section className="card stack">
          <label>
            动态 2FA 密钥
            <InputSecret label="Base32 密钥" value={e.otp} change={(otp) => patch({ otp })} />
          </label>
          <label>
            备用恢复码
            <textarea
              rows={3}
              value={codes}
              placeholder="每行一条，已有使用标记会保留"
              onChange={(ev) => code(ev.target.value)}
            />
          </label>
        </section>
        <section className="card stack">
          <div className="between">
            <strong>自定义敏感字段</strong>
            <button
              type="button"
              className="link"
              onClick={() => patch({ fields: [...e.fields, { name: '', value: '' }] })}
            >
              <Plus />
              添加字段
            </button>
          </div>
          {e.fields.map((f, i) => {
            const update = (change: Partial<typeof f>) =>
              patch({ fields: e.fields.map((item, n) => (i === n ? { ...item, ...change } : item)) })
            return (
              <div key={i} className="custom">
                <input
                  value={f.name}
                  placeholder="字段名称"
                  onChange={(ev) => update({ name: ev.target.value })}
                />
                <InputSecret label="敏感内容" value={f.value} change={(value) => update({ value })} />
                <IconButton
                  title="移除字段"
                  onClick={() => patch({ fields: e.fields.filter((_, n) => n !== i) })}
                >
                  <X />
                </IconButton>
              </div>
            )
          })}
          <label>
            {isApi ? '用途与额度备注' : '备注'}
            <textarea
              rows={4}
              value={e.notes}
              onChange={(ev) => patch({ notes: ev.target.value })}
              placeholder="补充说明…"
            />
          </label>
        </section>
      </div>
      {discard && (
        <Confirm
          title="放弃未保存的修改？"
          message="关闭编辑后，本次修改会丢失。"
          danger
          close={() => ask(false)}
          yes={cancel}
        />
      )}
    </form>
  )
}
