import { chromium, test as base, type Browser, type Page } from '@playwright/test'
import { spawn, type ChildProcess } from 'node:child_process'
import { copyFileSync, mkdtempSync, writeFileSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { createServer, type AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import sharp from 'sharp'

export const SOURCES = resolve(__dirname, '../src-tauri/fixtures/sources')

/** The app `pnpm build` makes; LUME_EXE points to another one (e.g. the installed app). */
const EXE = process.env['LUME_EXE'] ?? resolve(__dirname, '../src-tauri/target/release/lume.exe')

export type App = {
  page: Page
  userDataDir: string
  close: () => Promise<void>
}

type Fixtures = {
  userDataDir: string
  photoDir: string
  app: App
  page: Page
}

/** Where the app reads the answer to its next system dialogs. */
const pickFile = (userDataDir: string): string => join(userDataDir, 'pick.txt')

/** Starts the app with `args`, as if typed after `lume` (a folder to open, for example). */
export const spawnApp = (
  userDataDir: string,
  args: string[] = [],
  env: Record<string, string> = {}
): ChildProcess =>
  spawn(EXE, args, {
    stdio: 'inherit',
    env: {
      ...process.env,
      LUME_USER_DATA_DIR: userDataDir,
      LUME_PICK_FILE: pickFile(userDataDir),
      ...env
    }
  })

const freePort = (): Promise<number> =>
  new Promise((done, fail) => {
    const server = createServer()
    server.once('error', fail)
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address() as AddressInfo
      server.close(() => done(port))
    })
  })

/** WebView2 is Chromium: Playwright drives the app's own window through its debugging port. */
export const launchApp = async (userDataDir: string, args: string[] = []): Promise<App> => {
  const port = await freePort()
  const child = spawnApp(userDataDir, args, { LUME_DEBUG_PORT: String(port) })
  const close = async (browser?: Browser): Promise<void> => {
    const exited = new Promise((done) => child.once('exit', done))
    await browser?.close()
    if (child.exitCode === null && child.kill()) await exited
  }
  try {
    let browser: Browser | undefined
    await expect(async () => {
      if (child.exitCode !== null) throw new Error(`The app closed: code ${child.exitCode}`)
      browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`, { timeout: 5000 })
      expect(browser.contexts()[0]?.pages()[0]?.url()).toContain('tauri.localhost')
    }).toPass({ timeout: 30_000 })
    const context = browser!.contexts()[0]
    const page = context.pages()[0]
    // The page behaves as focused even when another window is in front.
    const session = await context.newCDPSession(page)
    await session.send('Emulation.setFocusEmulationEnabled', { enabled: true })
    await page.getByRole('heading', { level: 1 }).waitFor()
    return { page, userDataDir, close: () => close(browser) }
  } catch (error) {
    await close()
    throw error
  }
}

/** Runs the app again, as Explorer would, and waits for it to hand over and exit. */
export const launchAgain = (userDataDir: string, args: string[]): Promise<number | null> => {
  const child = spawnApp(userDataDir, args)
  return new Promise((done, fail) => {
    child.on('exit', done)
    child.on('error', fail)
  })
}

/**
 * System dialogs cannot be driven: from now on the app acts as if the person had chosen `path`
 * (or canceled, when empty). Only works with a throwaway profile.
 */
export const answerDialogs = (app: App, path: string): void =>
  writeFileSync(pickFile(app.userDataDir), path)

/** Removes a temporary folder. WebView2 lets go of the profile a moment after the app closes. */
export const removeFolder = (dir: string): Promise<void> =>
  rm(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 })

export const folderName = (dir: string): string => dir.split(/[\\/]/).at(-1)!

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

const { expect } = base

export const test = base.extend<Fixtures>({
  userDataDir: async ({}, use) => {
    const dir = mkdtempSync(join(tmpdir(), 'lume-e2e-profile-'))
    await use(dir)
    await removeFolder(dir)
  },

  photoDir: async ({}, use) => {
    const dir = await makePhotoFolder()
    await use(dir)
    await removeFolder(dir)
  },
  app: async ({ userDataDir }, use) => {
    const app = await launchApp(userDataDir)
    await use(app)
    await app.close()
  },
  page: async ({ app }, use) => use(app.page)
})

export { expect }
