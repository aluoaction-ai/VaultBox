import { useEffect, useState, useRef } from 'react'
import {
  Plus,
  Search,
  Settings as Gear,
  LockKeyhole,
  Star,
  ChevronDown,
  Ellipsis,
  ShieldCheck,
  KeyRound,
  FolderPlus,
  ChevronRight,
  X,
  SquarePen,
  Trash2,
  Shield,
  FlaskConical,
} from 'lucide-react'
import {
  api,
  Mark,
  GroupIcon,
  IconButton,
  Avatar,
  Theme,
  Lock,
  Badge,
  Modal,
  Confirm,
  notify,
  run,
  fail,
} from '../ui'
import {
  emptyEntry,
  presets,
  dateKey,
  type Detail as EntryDetail,
  type State,
  type Entry,
  type Overview,
  type Settings as Options,
} from '../../../shared/types'
import Detail from '../components/Detail'
import Editor from '../components/Editor'
import Settings from './Settings'

type Props = { state: State; refresh: () => Promise<State>; dark: boolean; theme: (d: boolean) => void }
export default function Vault({ state, refresh, dark, theme }: Props) {
  const [group, select] = useState('all'),
    [q, query] = useState('')
  const [overview, set] = useState<Overview>()
  const [detail, show] = useState<EntryDetail>()
  const [editor, edit] = useState<Entry>()
  const [settings, config] = useState(false)
  const [dialog, open] = useState<{ id: string; name: string; pinned: boolean; index: number }>()
  const [del, ask] = useState(false)
  const input = useRef<HTMLInputElement>(null),
    seq = useRef(0),
    chosen = useRef(''),
    day = useRef(dateKey())
  const [revision, rev] = useState(0)
  async function load(g = group, search = q, id = chosen.current, resetDetail = true) {
    const order = ++seq.current
    const data = await api.list(g, search)
    if (seq.current !== order) return
    const selected = data.items.find((x) => x.id === id) ?? data.items[0]
    const info = selected ? await api.detail(selected.id) : undefined
    if (seq.current !== order) return
    chosen.current = selected?.id || ''
    set(data)
    show(info)
    theme(data.settings.dark)
    if (resetDetail) rev((v) => v + 1)
  }
  useEffect(() => {
    load().catch(fail)
  }, [group, q])
  useEffect(() => {
    const timer = setInterval(() => {
      if (day.current !== dateKey()) {
        day.current = dateKey()
        load().catch(fail)
      }
    }, 15000)
    function key(e: KeyboardEvent) {
      if (document.querySelector('dialog[open]')) return
      if (e.ctrlKey && e.key.toLowerCase() === 'k' && !editor) {
        e.preventDefault()
        input.current?.focus()
        input.current?.select()
      }
      if (e.ctrlKey && e.key.toLowerCase() === 'n' && !editor) {
        e.preventDefault()
        create()
      }
      if (e.key === 'Escape' && !editor) {
        if (settings) config(false)
        else query('')
      }
    }
    window.addEventListener('keydown', key)
    return () => {
      clearInterval(timer)
      window.removeEventListener('keydown', key)
    }
  })
  const custom = overview?.groups.filter((g) => !presets.some((p) => p.id === g.id)) ?? []
  const top = custom.filter(g => g.pinned)
  const normal = custom.filter(g => !g.pinned)
  function manageGroup(id = '') {
    const pinned = !id || top.some(g => g.id === id)
    const index = (pinned ? top : normal).findIndex(g => g.id === id)
    open({ id, name: id ? groupName(id) : '', pinned, index: Math.max(index, 0) })
  }
  const groupName = (id: string) =>
    overview?.groups.find((x) => x.id === id)?.name ||
    ({ all: '全部', expired: '已过期 API Key', fav: '收藏夹' } as Record<string, string>)[id]
  function nav(g: string) {
    if (editor) return
    config(false)
    select(g)
    query('')
    chosen.current = ''
    void load(g, '', '').catch(fail)
  }
  function create() {
    const cat = overview?.groups.some((g) => g.id === group) ? group : group === 'expired' ? 'ai' : 'other'
    edit(emptyEntry(cat, cat === 'ai' ? 'api' : 'account'))
    config(false)
  }
  async function reload() {
    await refresh()
    await load()
  }
  async function change(opts: Options) {
    await api.settings(opts)
    await reload()
  }
  function navItem(id: string, custom = false) {
    const active = !settings && group === id && !q
    return (
      <div className={'navItem ' + (active ? 'selected' : '')} key={id}>
        <button disabled={!!editor} onClick={() => nav(id)}>
          <GroupIcon id={id} />
          <span className="truncate">{groupName(id)}</span>
          <small>{overview?.counts[id] || 0}</small>
        </button>
        {custom && !editor && (
          <IconButton
            cls="navMore"
            title={'管理' + groupName(id)}
            onClick={() => manageGroup(id)}
          >
            <Ellipsis />
          </IconButton>
        )}
      </div>
    )
  }
  async function manage(action: 'add' | 'rename' | 'delete') {
    if (!dialog) return
    const id = await api.group(action, dialog.id, dialog.name, { pinned: dialog.pinned, index: dialog.index })
    ask(false)
    open(undefined)
    nav(id)
    await refresh()
  }
  if (!overview) return <div className="center h-full">正在读取密码箱…</div>
  return (
    <div className="workspace">
      <aside className="sidebar">
        <div className="brand drag">
          <Mark />
          <div>
            <strong>VaultBox</strong>
            <small>
              {state.demo ? '示例 · 不保存' : state.trial ? '试用密码箱' : '个人密码箱'}
            </small>
          </div>
          <div className="grow" />
          <Theme dark={dark} toggle={() => run(() => change({ ...overview.settings, dark: !dark }))} />
        </div>
        <div className="sidescroll scroll">
          <div className="sideHead">密码库</div>
          {navItem('all')}
          {top.map(g => navItem(g.id, true))}
          {presets.map((g) => navItem(g.id))}
          <div className="sideHead">
            我的板块
            {!editor && (
              <IconButton title="新建板块" onClick={() => manageGroup()}>
                <Plus />
              </IconButton>
            )}
          </div>
          {normal.map((g) => navItem(g.id, true))}
          {!normal.length && (
            <button className="addGroup" disabled={!!editor} onClick={() => manageGroup()}>
              <FolderPlus />
              新建板块
            </button>
          )}
        </div>
        <div className="bottomNav">
          {navItem('fav')}
          {navItem('expired')}
          <div className="settingsNav">
            <button
              disabled={!!editor}
              className={'navSettings ' + (settings ? 'selected' : '')}
              onClick={() =>
                run(async () => {
                  await refresh()
                  config(!settings)
                })
              }
            >
              <Gear />
              设置
            </button>
            <Lock />
          </div>
        </div>
      </aside>
      <div className="middle">
        <div className="searchTools drag">
          <label className="search">
            <Search />
            <input
              type="search"
              disabled={!!editor}
              ref={input}
              placeholder="搜索密码箱"
              value={q}
              maxLength={256}
              onChange={(e) => {
                query(e.target.value)
                select('all')
                config(false)
              }}
            />
            {!q && <kbd>Ctrl K</kbd>}
          </label>
          <button
            type="button"
            disabled={!!editor}
            className="add"
            title="新建条目 Ctrl+N"
            aria-label="新建条目"
            onClick={create}
          >
            <Plus />
          </button>
        </div>
        <div className="listTitle">
          <strong>{q ? '搜索结果' : groupName(group)}</strong>
          <small>{overview.items.length} 项</small>
        </div>
        <div className="scroll items">
          {overview.items.map((e) => (
            <button
              key={e.id}
              className={'listItem ' + (detail?.id === e.id && !settings ? 'chosen' : '')}
              disabled={!!editor}
              onClick={() => {
                config(false)
                void load(group, q, e.id).catch(fail)
              }}
            >
              <Avatar e={e} />
              <div className="grow min-w-0">
                <div className="between">
                  <strong className="truncate">{e.name}</strong>
                  {e.favorite && <Star className="gold" fill="currentColor" />}
                </div>
                <div className="flex items-center gap-1">
                  <small className="truncate">
                    {e.type === 'api' ? 'API Key' : e.login || groupName(e.category)}
                  </small>
                  <Badge e={e} />
                </div>
              </div>
            </button>
          ))}
          {!overview.items.length && <p className="noResults">{q ? '没有匹配的条目' : '暂无条目'}</p>}
        </div>
        <div className="listFoot">
          {state.demo ? (
            <>
              <FlaskConical />
              示例数据
              <button className="link" onClick={() => api.lock()}>
                退出示例
              </button>
            </>
          ) : (
            <>
              <ShieldCheck />
              本机加密存储
            </>
          )}
        </div>
      </div>
      <main>
        {state.warning && <div className="error">{state.warning}</div>}
        {settings ? (
          <Settings
            state={state}
            settings={overview.settings}
            close={() => config(false)}
            reload={reload}
            save={change}
          />
        ) : editor ? (
          <Editor
            initial={editor}
            groups={overview.groups}
            cancel={() => edit(undefined)}
            saved={async (id, cat) => {
              const next = group === 'all' || group === cat ? group : cat
              chosen.current = id
              query('')
              select(next)
              edit(undefined)
              await refresh()
              await load(next, '', id)
            }}
          />
        ) : detail ? (
          <Detail
            key={detail.id + '-' + revision}
            e={detail}
            category={groupName(detail.category)}
            edit={() => run(async () => edit(await api.edit(detail.id)))}
            refresh={async () => {
              await load(group, q, chosen.current, false)
              await refresh()
            }}
          />
        ) : (
          <>
            <div className="toolbar drag">
              <div className="grow" />
              <Lock />
            </div>
            <div className="empty center">
              <div className="emptyIcon">{q ? <Search /> : <KeyRound />}</div>
              <h2>
                {q
                  ? '没有找到相关条目'
                  : group === 'expired'
                    ? '没有已过期的密钥'
                    : group === 'fav'
                      ? '还没有收藏'
                      : '添加第一个条目'}
              </h2>
              <p>
                {q
                  ? '试试其他名称、账号、标签或备注。'
                  : group === 'fav'
                    ? '点击条目上的星标即可收藏。'
                    : '把账号密码、API Key 和动态验证码保存在这里。'}
              </p>
              {!q && (
                <button className="primary" onClick={create}>
                  <Plus />
                  新建条目
                </button>
              )}
            </div>
          </>
        )}
      </main>
      {dialog && !del && (
        <Modal title={dialog.id ? '管理板块' : '新建板块'} close={() => open(undefined)}>
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault()
              run(() => manage(dialog.id ? 'rename' : 'add'))
            }}
          >
            <input
              autoFocus
              maxLength={100}
              placeholder="板块名称"
              value={dialog.name}
              onChange={(e) => open({ ...dialog, name: e.target.value })}
            />
            <label>
              显示区域
              <select value={dialog.pinned ? 'top' : 'normal'}
                onChange={e => open({ ...dialog, pinned: e.target.value === 'top', index: 0 })}>
                <option value="top">置顶 · 全部下方，预设板块上方</option>
                <option value="normal">我的板块</option>
              </select>
            </label>
            <label>
              排列位置
              <select value={dialog.index} onChange={e => open({ ...dialog, index: Number(e.target.value) })}>
                <option value={0}>第一位</option>
                {(dialog.pinned ? top : normal).filter(g => g.id !== dialog.id).map((g, i) =>
                  <option key={g.id} value={i + 1}>排在「{g.name}」之后</option>)}
              </select>
            </label>
            <div className="actions">
              {dialog.id && (
                <button type="button" className="textDanger mr-auto" onClick={() => ask(true)}>
                  <Trash2 />
                  删除板块
                </button>
              )}
              <button type="button" className="secondary" onClick={() => open(undefined)}>
                取消
              </button>
              <button className="primary" disabled={!dialog.name.trim()}>
                保存
              </button>
            </div>
          </form>
        </Modal>
      )}
      {del && (
        <Confirm
          title="删除这个板块？"
          message="其中的所有条目将移入「其他应用」，条目内容不会丢失。"
          close={() => ask(false)}
          danger
          yes={() => run(() => manage('delete'))}
        />
      )}
    </div>
  )
}
