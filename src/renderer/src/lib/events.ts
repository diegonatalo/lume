import { Channel, invoke } from '@tauri-apps/api/core'
import type { LumeEvents } from '../../../shared/ipc'

type Name = keyof LumeEvents
type Message = { [N in Name]: { event: N; payload: LumeEvents[N] } }[Name]
type Listener = (payload: never) => void

const listeners = new Map<Name, Set<Listener>>()
let subscribed = false

/** One channel for the whole page, open from the first listener on. */
const subscribe = (): void => {
  if (subscribed) return
  subscribed = true
  const events = new Channel<Message>(({ event, payload }) =>
    listeners.get(event)?.forEach((listener) => listener(payload as never))
  )
  invoke('events_subscribe', { events }).catch((error) => {
    subscribed = false
    console.error('events_subscribe failed', error)
  })
}

/** Listens to an event of the app. Returns the function that stops it. */
export const on = <N extends Name>(
  event: N,
  listener: (payload: LumeEvents[N]) => void
): (() => void) => {
  subscribe()
  const set = listeners.get(event) ?? new Set()
  listeners.set(event, set.add(listener))
  return () => set.delete(listener)
}
