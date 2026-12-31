import type { Page } from '@playwright/test'
import { expectNoA11yViolations } from './axe'
import { expect, test } from './fixtures'

/** Calls the app as a script in the page could, and gives back the answer or the error. */
const invoke = (page: Page, command: string, args: unknown = {}): Promise<unknown> =>
  page.evaluate(
    ([name, input]) =>
      (
        window as unknown as {
          __TAURI_INTERNALS__: { invoke: (name: string, input: unknown) => Promise<unknown> }
        }
      ).__TAURI_INTERNALS__
        .invoke(name, input)
        .then((answer) => ({ answer }))
        .catch((error: unknown) => ({ error })),
    [command, args] as const
  )

test('opens the start screen with the page locked down', async ({ page }) => {
  await expect(page).toHaveTitle('Lume')
  await expect(page.getByRole('heading', { level: 1, name: /Lume/ })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Escolher pasta' })).toBeVisible()

  // No Node and no Tauri API within reach of the page's scripts.
  const globals = await page.evaluate(() =>
    ['require', 'process', '__TAURI__'].map((name) => typeof Reflect.get(globalThis, name))
  )
  expect(globals).toEqual(['undefined', 'undefined', 'undefined'])

  // The CSP blocks what the app does not serve.
  const blocked = await page.evaluate(async () => {
    const violation = new Promise<string>((done) =>
      document.addEventListener('securitypolicyviolation', (e) => done(e.effectiveDirective))
    )
    await fetch('https://example.com').catch(() => {})
    return violation
  })
  expect(blocked).toBe('connect-src')
})

test('stays on its own page', async ({ page }) => {
  await page.evaluate(() => {
    window.open('http://example.com')
    location.href = 'http://example.com'
  })
  await page.waitForTimeout(500)
  await expect(page.getByRole('button', { name: 'Escolher pasta' })).toBeVisible()
  expect(page.context().pages()).toHaveLength(1)
})

test('rejects commands it did not declare and folders the user did not pick', async ({ page }) => {
  for (const command of ['fs_read', 'plugin:dialog|open', 'plugin:event|emit']) {
    expect(await invoke(page, command, { path: 'C:/' }), command).toHaveProperty('error')
  }
  expect(await invoke(page, 'folder_open', { input: { path: 42 } })).toHaveProperty('error')
  expect(await invoke(page, 'folder_open', { input: { path: 'C:/' } })).toMatchObject({
    error: { code: 'forbidden-folder' }
  })
  expect(await invoke(page, 'folder_reveal', { input: { path: 'C:/' } })).toMatchObject({
    error: { code: 'forbidden-folder' }
  })
  // Images come only by the hash of an opened photo.
  for (const path of [
    `thumb/${'a'.repeat(64)}`,
    'thumb/../../settings.json',
    'C:/Windows/win.ini'
  ]) {
    const loaded = await page.evaluate(
      (src) =>
        new Promise((done) => {
          const image = new Image()
          image.onload = () => done(true)
          image.onerror = () => done(false)
          image.src = src
        }),
      `http://lume.localhost/${path}`
    )
    expect(loaded, path).toBe(false)
  }
})

test('grows with Ctrl +, and goes back with Ctrl 0', async ({ page }) => {
  const width = (): Promise<number> => page.evaluate(() => innerWidth)
  const normal = await width()
  await page.keyboard.press('Control+=')
  await expect.poll(width).toBeLessThan(normal)
  await page.keyboard.press('Control+0')
  await expect.poll(width).toBe(normal)
})

test('closes right away when there is nothing to lose', async ({ app, page }) => {
  await expect(page.getByRole('button', { name: 'Escolher pasta' })).toBeVisible()
  app.closeWindow()
  await expect.poll(app.exitCode).toBe(0)
})

test('start screen has no accessibility violations', async ({ page }) => {
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await expectNoA11yViolations(page)
})
