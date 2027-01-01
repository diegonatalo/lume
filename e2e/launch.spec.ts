import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, parse, resolve } from 'node:path'
import sharp from 'sharp'
import { commandArguments, parseContextMenu } from '../scripts/context-menu.mts'
import { expect, folderName, launchAgain, launchApp, removeFolder, test } from './fixtures'

test('opens the folder it was launched with', async ({ userDataDir, photoDir }) => {
  const app = await launchApp(userDataDir, [photoDir])
  try {
    const page = app.page
    await expect(page.getByRole('heading', { level: 1, name: folderName(photoDir) })).toBeVisible()
    await expect(page.getByText('6 fotos · 4 selecionadas')).toBeVisible()
  } finally {
    await app.close()
  }
})

test('opens the folder of a photo, and explains a path it cannot open', async ({
  userDataDir,
  photoDir
}) => {
  const photo = await launchApp(userDataDir, [join(photoDir, 'scene.jpg')])
  try {
    const page = photo.page
    await expect(page.getByRole('heading', { level: 1, name: folderName(photoDir) })).toBeVisible()
  } finally {
    await photo.close()
  }

  const notes = join(photoDir, 'notas.txt')
  writeFileSync(notes, 'x')
  const other = await launchApp(userDataDir, [notes])
  try {
    const page = other.page
    await expect(page.getByRole('alert')).toHaveText(`“${notes}” não é uma pasta nem uma foto.`)
    await expect(page.getByRole('button', { name: 'Escolher pasta' })).toBeVisible()
  } finally {
    await other.close()
  }
})

test('a second launch hands its folder to the open window', async ({
  app,
  page,
  userDataDir,
  photoDir
}) => {
  await expect(page.getByRole('button', { name: 'Escolher pasta' })).toBeVisible()
  const second = mkdtempSync(join(tmpdir(), 'lume-e2e-second-'))
  try {
    writeFileSync(join(second, 'praia.png'), readFileSync(join(photoDir, 'gradient.png')))
    expect(await launchAgain(userDataDir, [second])).toBe(0)
    await expect(page.getByRole('heading', { level: 1, name: folderName(second) })).toBeVisible()
    await expect(page.getByText('1 foto · 1 selecionada')).toBeVisible()
    // Still one window.
    expect(page.context().pages()).toHaveLength(1)
  } finally {
    await app.close()
    await removeFolder(second)
  }
})

test('a second launch with something it cannot open says so over the open folder', async ({
  app,
  page,
  userDataDir,
  photoDir
}) => {
  await launchAgain(userDataDir, [photoDir])
  await expect(page.getByRole('heading', { level: 1, name: folderName(photoDir) })).toBeVisible()
  const notes = join(photoDir, 'notas.txt')
  writeFileSync(notes, 'x')
  await launchAgain(userDataDir, [notes])
  await expect(page.getByRole('alert')).toHaveText(`“${notes}” não é uma pasta nem uma foto.`)
  await page.getByRole('button', { name: '← Pastas' }).click()
  await expect(page.getByRole('button', { name: 'Escolher pasta' })).toBeVisible()
  await expect(page.getByRole('alert')).toBeEmpty()
  await app.close()
})

test('leaving a folder in the middle of a run and coming back follows the run to its end', async ({
  app,
  page,
  userDataDir,
  photoDir
}) => {
  const second = mkdtempSync(join(tmpdir(), 'lume-e2e-second-'))
  try {
    writeFileSync(join(second, 'praia.png'), readFileSync(join(photoDir, 'gradient.png')))
    // Big enough for the run to still be going after two launches.
    for (let i = 0; i < 40; i++) {
      await sharp({
        create: { width: 5000, height: 3500, channels: 3, background: { r: i * 6, g: 90, b: 120 } }
      })
        .jpeg()
        .toFile(join(photoDir, `grande-${i}.jpg`))
    }
    await launchAgain(userDataDir, [photoDir])
    await expect(page.getByRole('heading', { level: 1, name: folderName(photoDir) })).toBeVisible()
    await page.getByRole('button', { name: 'Marcar todas', exact: true }).click()
    await page.getByRole('button', { name: 'Aplicar', exact: true }).click()
    await expect(page.getByRole('progressbar')).toBeVisible()

    // Closing the window now would stop it: the app asks.
    app.closeWindow()
    const question = page.getByRole('dialog', { name: 'Fechar o Lume?' })
    await expect(question).toContainText('A aplicação do preset ainda não terminou.')
    await question.getByRole('button', { name: 'Continuar no Lume' }).click()

    await launchAgain(userDataDir, [second])
    await expect(page.getByRole('heading', { level: 1, name: folderName(second) })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Aplicar', exact: true })).toBeVisible()
    await launchAgain(userDataDir, [photoDir])
    await expect(page.getByRole('heading', { level: 1, name: folderName(photoDir) })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Aplicar', exact: true })).toBeVisible({
      timeout: 60_000
    })
    await expect(page.getByRole('button', { name: '← Pastas' })).not.toHaveAttribute(
      'aria-disabled',
      'true'
    )
  } finally {
    await app.close()
    await removeFolder(second)
  }
})

test('runs the commands the installer registers for "Abrir no Lume"', async ({
  userDataDir,
  photoDir
}) => {
  const nsh = readFileSync(resolve(__dirname, '../src-tauri/installer.nsh'), 'utf8')
  const { install } = parseContextMenu(nsh)
  expect(install).toHaveLength(2)
  for (const entry of install) {
    const app = await launchApp(userDataDir, commandArguments(entry.command, photoDir))
    try {
      const page = app.page
      await expect(
        page.getByRole('heading', { level: 1, name: folderName(photoDir) })
      ).toBeVisible()
    } finally {
      await app.close()
    }
  }

  // The menu also shows on the empty space of a drive.
  const drive = parse(photoDir).root
  const app = await launchApp(userDataDir, commandArguments(install[1].command, drive))
  try {
    await expect(app.page.getByRole('heading', { level: 1, name: drive })).toBeVisible()
  } finally {
    await app.close()
  }
})
