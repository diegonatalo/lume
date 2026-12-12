import { describe, expect, it } from 'vitest'
import { isTrustedUrl, secureWebPreferences, setRendererUrl } from './security'

describe('isTrustedUrl', () => {
  it('trusts only the dev server origin in development', () => {
    setRendererUrl('http://localhost:5173/')
    expect(isTrustedUrl('http://localhost:5173/index.html')).toBe(true)
    expect(isTrustedUrl('http://localhost:5174/')).toBe(false)
    expect(isTrustedUrl('https://example.com')).toBe(false)
    expect(isTrustedUrl('not a url')).toBe(false)
    expect(isTrustedUrl('')).toBe(false)
  })

  it('trusts only file URLs in production', () => {
    setRendererUrl('file:')
    expect(isTrustedUrl('file:///C:/app/out/renderer/index.html')).toBe(true)
    expect(isTrustedUrl('https://example.com')).toBe(false)
  })
})

describe('secureWebPreferences', () => {
  it('keeps isolation and the sandbox on', () => {
    expect(secureWebPreferences('/preload.js')).toMatchObject({
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      webSecurity: true,
      webviewTag: false
    })
  })
})
