import type { IpcChannel, IpcEventName } from '../shared/ipc'

// Repeated from src/shared/ipc.ts (checked by allowlist.test.ts) so the
// sandboxed preload bundles neither zod nor the contract schemas.
export const allowedChannels: readonly IpcChannel[] = [
  'app:info',
  'presets:list',
  'presets:save',
  'presets:delete',
  'presets:import-cube',
  'presets:cube',
  'folder:pick',
  'folder:open',
  'folder:recent',
  'folder:forget',
  'folder:reveal',
  'folder:launch',
  'folder:close',
  'job:start',
  'job:cancel'
]
export const allowedEvents: readonly IpcEventName[] = [
  'job:progress',
  'job:done',
  'folder:changed',
  'folder:launch-requested'
]
