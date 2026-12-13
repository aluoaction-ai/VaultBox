import { createRoot } from 'react-dom/client'
import { useEffect, useState } from 'react'
import { api, Toast, fail } from './ui'
import type { State } from '../../shared/types'
import Auth from './pages/Auth'
import Vault from './pages/Vault'
import './styles/index.css'

function App() {
  const [state, set] = useState<State>()

  const [dark, theme] = useState(matchMedia('(prefers-color-scheme: dark)').matches)
  const [error, setError] = useState('')
  const [generation, bump] = useState(0)
  async function refresh() {
    const s = await api.state()
    set(s)
    return s
  }
  useEffect(() => {
    const stop = api.onLock(() => {
      set(undefined)
      bump((n) => n + 1)
      refresh().catch(fail)
    })
    refresh().catch((e) => setError(e.message))
    return stop
  }, [])
  return (
    <div className={'app ' + (dark ? 'dark' : '')}>
      {state ? (
        state.open ? (
          <Vault key={generation} state={state} refresh={refresh} dark={dark} theme={theme} />
        ) : (
          <Auth
            state={state}
            refresh={refresh}
            key={generation + '-' + state.enroll}
            dark={dark}
            theme={theme}
          />
        )
      ) : (
        <div className="center h-full">{error || '正在打开 VaultBox…'}</div>
      )}
      <Toast />
    </div>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
