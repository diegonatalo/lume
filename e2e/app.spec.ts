import { expectNoA11yViolations } from './axe'
import { expect, test } from './fixtures'

test('opens the main window with the renderer locked down', async ({ app, page }) => {
  await expect(page).toHaveTitle('Lume')
  await expect(page.getByRole('heading', { level: 1, name: 'Lume' })).toBeVisible()

  // No Node in the page: only the tiny preload API.
  const globals = await page.evaluate(() => ({
    require: typeof (globalThis as { require?: unknown }).require,
    process: typeof (globalThis as { process?: unknown }).process,
    lume: Object.keys(window.lume).sort()
  }))
  expect(globals).toEqual({ require: 'undefined', process: 'undefined', lume: ['invoke', 'on'] })

  const prefs = await app.evaluate(({ BrowserWindow }) => {
    const contents = BrowserWindow.getAllWindows()[0].webContents as unknown as {
      getLastWebPreferences: () => Record<string, unknown>
    }
    return contents.getLastWebPreferences()
  })
  expect(prefs).toMatchObject({ contextIsolation: true, sandbox: true, nodeIntegration: false })
})

test('rejects IPC channels outside the contract', async ({ page }) => {
  const message = await page.evaluate(() =>
    window.lume
      // @ts-expect-error: channel outside the contract
      .invoke('fs:read', { path: '/etc/passwd' })
      .then(() => 'resolved')
      .catch((e: Error) => e.message)
  )
  expect(message).toContain('Unknown channel')
})

test('has no accessibility violations', async ({ page }) => {
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await expectNoA11yViolations(page)
})
