import {
  _electron as electron,
  test as base,
  type ElectronApplication,
  type Page
} from '@playwright/test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

type Fixtures = {
  userDataDir: string
  app: ElectronApplication
  page: Page
}

export const launchApp = (userDataDir: string): Promise<ElectronApplication> =>
  electron.launch({
    args: [resolve(__dirname, '../out/main/index.js')],
    env: { ...process.env, LUME_USER_DATA_DIR: userDataDir, NODE_ENV: 'production' }
  })

export const test = base.extend<Fixtures>({
  // eslint-disable-next-line no-empty-pattern
  userDataDir: async ({}, use) => {
    const dir = mkdtempSync(join(tmpdir(), 'lume-e2e-profile-'))
    await use(dir)
    rmSync(dir, { recursive: true, force: true })
  },
  app: async ({ userDataDir }, use) => {
    const app = await launchApp(userDataDir)
    await use(app)
    await app.close()
  },
  page: async ({ app }, use) => {
    const page = await app.firstWindow()
    await page.waitForLoadState('domcontentloaded')
    await use(page)
  }
})

export { expect } from '@playwright/test'
