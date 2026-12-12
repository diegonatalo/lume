import {
  _electron as electron,
  test as base,
  type ElectronApplication,
  type Page
} from '@playwright/test'
import { copyFileSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import sharp from 'sharp'

const SOURCES = resolve(__dirname, '../src/main/fixtures/sources')

type Fixtures = {
  userDataDir: string
  photoDir: string
  app: ElectronApplication
  page: Page
}

export const launchApp = (userDataDir: string): Promise<ElectronApplication> =>
  electron.launch({
    args: [resolve(__dirname, '../out/main/index.js')],
    env: { ...process.env, LUME_USER_DATA_DIR: userDataDir, NODE_ENV: 'production' }
  })

/** The system folder dialog cannot be driven, so the main process gets a stub that returns `dir`. */
export const stubFolderDialog = (app: ElectronApplication, dir: string): Promise<void> =>
  app.evaluate(({ dialog }, folder) => {
    dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [folder] })) as never
  }, dir)

/**
 * A folder that exercises every rule: three photos, an exact duplicate, a name
 * collision that is also a similar photo (scene.jpg and scene.png) and a photo the app already edited.
 */
const makePhotoFolder = async (): Promise<string> => {
  const dir = mkdtempSync(join(tmpdir(), 'lume-e2e-photos-'))
  copyFileSync(join(SOURCES, 'gradient.png'), join(dir, 'gradient.png'))
  copyFileSync(join(SOURCES, 'gradient.png'), join(dir, 'outra.png'))
  copyFileSync(join(SOURCES, 'scene.jpg'), join(dir, 'scene.jpg'))
  // Same scene, upright and smaller: a similar photo (and a name collision).
  await sharp(join(SOURCES, 'scene.jpg'))
    .autoOrient()
    .resize({ width: 240 })
    .png()
    .toFile(join(dir, 'scene.png'))
  copyFileSync(join(SOURCES, 'tones.webp'), join(dir, 'tones.webp'))
  await sharp(join(SOURCES, 'alpha.png'))
    .jpeg({ quality: 90 })
    .withExif({ IFD0: { ImageDescription: 'lume:dark-aesthetic@v1' } })
    .toFile(join(dir, 'already-edited.jpg'))
  return dir
}

export const test = base.extend<Fixtures>({
  // eslint-disable-next-line no-empty-pattern
  userDataDir: async ({}, use) => {
    const dir = mkdtempSync(join(tmpdir(), 'lume-e2e-profile-'))
    await use(dir)
    rmSync(dir, { recursive: true, force: true, maxRetries: 5 })
  },
  // eslint-disable-next-line no-empty-pattern
  photoDir: async ({}, use) => {
    const dir = await makePhotoFolder()
    await use(dir)
    rmSync(dir, { recursive: true, force: true, maxRetries: 5 })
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

/** Stubs the dialog to return `file` (used for the .cube import). */
export const stubFileDialog = stubFolderDialog
