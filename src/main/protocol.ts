import { protocol } from 'electron'
import type { Preset } from '../shared/presets/schema'
import type { PreviewCache } from './previews'

export const SCHEME = 'lume'

/** Must run before `app.whenReady()`. */
export const registerSchemePrivileges = (): void => {
  protocol.registerSchemesAsPrivileged([
    {
      scheme: SCHEME,
      // corsEnabled + the header below: the editor reads the pixels into WebGL.
      privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true }
    }
  ])
}

export type ParsedImageUrl =
  | { kind: 'thumb'; hash: string }
  | { kind: 'before'; hash: string }
  | { kind: 'after'; hash: string; presetId: string }

const HASH = /^[0-9a-f]{64}$/

/**
 * `lume://thumb/<hash>`, `lume://before/<hash>` and `lume://after/<hash>/<preset>`.
 * Photos are addressed by content hash, never by path: the renderer cannot ask
 * for files the user did not open.
 */
export const parseImageUrl = (url: string): ParsedImageUrl | null => {
  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    return null
  }
  if (parsed.protocol !== `${SCHEME}:`) return null
  const parts = parsed.pathname.split('/').filter(Boolean)
  const hash = parts[0]
  if (!hash || !HASH.test(hash)) return null
  if (parsed.hostname === 'thumb' && parts.length === 1) return { kind: 'thumb', hash }
  if (parsed.hostname === 'before' && parts.length === 1) return { kind: 'before', hash }
  if (parsed.hostname === 'after' && parts.length === 2)
    return { kind: 'after', hash, presetId: parts[1] }
  return null
}

/** Serves images of the photos in the open folders; `resolve` maps a hash to its path. */
export const registerImageProtocol = (
  previews: PreviewCache,
  resolve: (hash: string) => string | undefined,
  resolvePreset: (id: string) => Promise<Preset | undefined>
): void => {
  protocol.handle(SCHEME, async (request) => {
    const target = parseImageUrl(request.url)
    const path = target && resolve(target.hash)
    if (!target || !path) return new Response(null, { status: 404 })
    try {
      let body: Buffer
      if (target.kind === 'thumb') body = await previews.thumbnail(target.hash, path)
      else if (target.kind === 'before') body = await previews.before(target.hash, path)
      else {
        const preset = await resolvePreset(target.presetId)
        if (!preset) return new Response(null, { status: 404 })
        body = await previews.after(target.hash, path, preset)
      }
      return new Response(new Uint8Array(body), {
        headers: {
          'content-type': 'image/jpeg',
          'cache-control': 'private, max-age=31536000, immutable',
          'access-control-allow-origin': '*'
        }
      })
    } catch {
      return new Response(null, { status: 422 })
    }
  })
}
