import type { IpcChannel, IpcEventName } from '../shared/ipc'

// Repeated from src/shared/ipc.ts (checked by allowlist.test.ts) so the
// sandboxed preload bundles neither zod nor the contract schemas.
export const allowedChannels: readonly IpcChannel[] = ['app:info']
export const allowedEvents: readonly IpcEventName[] = []
