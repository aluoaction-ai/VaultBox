import { contextBridge, ipcRenderer } from 'electron'
import type { Api } from '../shared/types'
const keys = [
  'state',
  'create',
  'unlock',
  'demo',
  'lock',
  'change',
  'send',
  'verify',
  'reset',
  'restore',
  'mailPortal',
  'outlook',
  'bindSend',
  'bind',
  'removeEmail',
  'list',
  'detail',
  'edit',
  'save',
  'remove',
  'toggle',
  'group',
  'settings',
  'reveal',
  'totp',
  'copy',
  'generate',
] as const satisfies readonly (keyof Api)[]
const bridge = Object.fromEntries(
  keys.map((key) => [
    key,
    async (...args: unknown[]) => {
      const result = await ipcRenderer.invoke('vault:call', key, args)
      if (result.error) throw new Error(result.error)
      return result.value
    },
  ]),
)
contextBridge.exposeInMainWorld('vaultbox', {
  ...bridge,
  onLock: (callback: () => void) => {
    const handler = () => callback()
    ipcRenderer.on('vault:lock', handler)
    return () => ipcRenderer.removeListener('vault:lock', handler)
  },
})
