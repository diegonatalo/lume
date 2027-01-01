import { execFileSync } from 'node:child_process'
import {
  copyFileSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync
} from 'node:fs'
import { join } from 'node:path'
import type { Locator, Page } from '@playwright/test'
import { expectNoA11yViolations, expectNoHorizontalScroll } from './axe'
import { answerDialogs, expect, folderName, launchApp, SOURCES, test } from './fixtures'

const card = (page: Page, name: string): Locator =>
  page
    .getByRole('listitem')
    .filter({ has: page.getByRole('checkbox', { name: `Incluir ${name}` }) })

test('applies the preset, then a second run redoes nothing', async ({ app, page, photoDir }) => {
  answerDialogs(app, photoDir)
  await page.getByRole('button', { name: 'Escolher pasta' }).click()

  const name = folderName(photoDir)
  await expect(page.getByRole('heading', { level: 1, name })).toBeFocused()
  await expect(page).toHaveTitle(`${name} · Lume`)
  await expect(page.getByText('6 fotos · 4 selecionadas')).toBeVisible()

  // Exact duplicate and an already edited photo: marked and left out.
  await expect(card(page, 'outra.png').getByText('Duplicada')).toBeVisible()
  await expect(page.getByRole('checkbox', { name: 'Incluir outra.png' })).not.toBeChecked()
  await expect(card(page, 'already-edited.jpg').getByText('Já editada')).toBeVisible()
  await expect(page.getByRole('checkbox', { name: 'Incluir already-edited.jpg' })).not.toBeChecked()

  // Similar photos are pointed out but stay selected.
  await expect(card(page, 'scene.jpg').getByText('Parecida, grupo 1')).toBeVisible()
  await expect(card(page, 'scene.png').getByText('Parecida, grupo 1')).toBeVisible()
  await expect(page.getByRole('checkbox', { name: 'Incluir scene.png' })).toBeChecked()
  await expect(card(page, 'outra.png').getByText(/Parecida/)).toHaveCount(0)
  await expectNoA11yViolations(page)

  // The duplicate can be included: it is copied, not edited again.
  await page.getByRole('checkbox', { name: 'Incluir outra.png' }).check()
  await page.getByRole('button', { name: 'Aplicar', exact: true }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Pronto' })).toHaveText(
    'Pronto: 4 fotos editadas e 1 duplicada copiada.'
  )

  const out = join(photoDir, 'dark-aesthetic')
  expect(readdirSync(out).sort()).toEqual([
    '.lume.json',
    'gradient.jpg',
    'outra.jpg',
    'scene-2.jpg',
    'scene.jpg',
    'tones.jpg'
  ])
  expect(readFileSync(join(out, 'outra.jpg'))).toEqual(readFileSync(join(out, 'gradient.jpg')))
  const before = Object.fromEntries(
    readdirSync(out).map((f) => [f, statSync(join(out, f)).mtimeMs])
  )

  await page.getByRole('button', { name: 'Aplicar', exact: true }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Pronto' })).toHaveText(
    'Pronto: 0 fotos editadas e 5 puladas (já estavam prontas).'
  )
  const after = Object.fromEntries(readdirSync(out).map((f) => [f, statSync(join(out, f)).mtimeMs]))
  expect(after).toEqual(before)
  await expect(page.getByRole('button', { name: 'Abrir a pasta dark-aesthetic' })).toBeVisible()
})

test('shows before and after, and the dialog returns the focus', async ({
  app,
  page,
  photoDir
}) => {
  answerDialogs(app, photoDir)
  await page.getByRole('button', { name: 'Escolher pasta' }).click()

  const open = page.getByRole('button', { name: 'Ver antes e depois de scene.jpg' })
  await open.click()
  const dialog = page.getByRole('dialog', { name: 'scene.jpg' })
  await expect(dialog).toBeVisible()
  for (const name of ['scene.jpg, original', 'scene.jpg com o preset Dark aesthetic']) {
    const img = dialog.getByRole('img', { name })
    await expect(img).toBeVisible()
    // scene.jpg is stored sideways with EXIF orientation 6: the preview is upright.
    expect(await img.evaluate((el: HTMLImageElement) => el.naturalWidth > el.naturalHeight)).toBe(
      true
    )
  }
  await expectNoA11yViolations(page)

  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await expect(open).toBeFocused()
})

test('asks for another name when the preset folder exists without a manifest', async ({
  app,
  page,
  photoDir
}) => {
  mkdirSync(join(photoDir, 'dark-aesthetic'))
  writeFileSync(join(photoDir, 'dark-aesthetic', 'mine.txt'), 'not from Lume')

  answerDialogs(app, photoDir)
  await page.getByRole('button', { name: 'Escolher pasta' }).click()
  await page.getByRole('button', { name: 'Aplicar', exact: true }).click()

  const dialog = page.getByRole('dialog', { name: 'Escolha outro nome' })
  await expect(dialog).toBeVisible()
  await expectNoA11yViolations(page)
  const input = dialog.getByRole('textbox', { name: 'Nome da pasta' })
  await input.fill('../fora')
  await dialog.getByRole('button', { name: 'Aplicar nessa pasta' }).click()
  await expect(input).toHaveAttribute('aria-invalid', 'true')

  await input.fill('dark-feed')
  await dialog.getByRole('button', { name: 'Aplicar nessa pasta' }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Pronto' })).toHaveText(
    'Pronto: 4 fotos editadas.'
  )
  expect(readdirSync(join(photoDir, 'dark-aesthetic'))).toEqual(['mine.txt'])
  expect(readdirSync(join(photoDir, 'dark-feed'))).toContain('scene-2.jpg')
})

test('remembers the folder in the recent list', async ({ app, page, photoDir, userDataDir }) => {
  answerDialogs(app, photoDir)
  await page.getByRole('button', { name: 'Escolher pasta' }).click()
  await expect(page.getByText('6 fotos', { exact: false })).toBeVisible()
  await app.close()

  const again = await launchApp(userDataDir)
  const next = again.page
  const name = folderName(photoDir)
  await expect(next.getByRole('heading', { name: 'Pastas recentes' })).toBeVisible()
  await next
    .getByRole('button', { name: new RegExp(name) })
    .first()
    .click()
  await expect(next.getByRole('heading', { level: 1, name })).toBeVisible()
  await again.close()
})

test('follows photos added and removed while the folder is open', async ({
  app,
  page,
  photoDir
}) => {
  answerDialogs(app, photoDir)
  await page.getByRole('button', { name: 'Escolher pasta' }).click()
  await expect(page.getByText('6 fotos · 4 selecionadas')).toBeVisible()
  // The person leaves tones.webp out; that choice survives the refresh.
  await page.getByRole('checkbox', { name: 'Incluir tones.webp' }).uncheck()

  copyFileSync(join(SOURCES, 'noise.png'), join(photoDir, 'nova.png'))
  rmSync(join(photoDir, 'gradient.png'))
  writeFileSync(join(photoDir, 'notas.txt'), 'não é foto')

  await expect(page.getByRole('status').filter({ hasText: 'Pasta atualizada' })).toHaveText(
    'Pasta atualizada: 1 foto nova e 1 removida.'
  )
  await expect(page.getByRole('checkbox', { name: 'Incluir nova.png' })).toBeChecked()
  await expect(page.getByRole('checkbox', { name: 'Incluir gradient.png' })).toHaveCount(0)
  await expect(page.getByRole('checkbox', { name: 'Incluir tones.webp' })).not.toBeChecked()
  // gradient.png left, so its copy outra.png is the only one now, and starts marked as any other.
  await expect(card(page, 'outra.png').getByText(/Duplicada/)).toHaveCount(0)
  await expect(page.getByRole('checkbox', { name: 'Incluir outra.png' })).toBeChecked()
  await expect(page.getByText('6 fotos · 4 selecionadas')).toBeVisible()

  // Out of the folder for a moment (another program saving it), the photo comes back as it was.
  rmSync(join(photoDir, 'tones.webp'))
  await expect(page.getByText('5 fotos · 4 selecionadas')).toBeVisible()
  copyFileSync(join(SOURCES, 'tones.webp'), join(photoDir, 'tones.webp'))
  await expect(page.getByText('6 fotos · 4 selecionadas')).toBeVisible()
  await expect(page.getByRole('checkbox', { name: 'Incluir tones.webp' })).not.toBeChecked()
})

test('leaves out the photos that are only in the cloud until they are downloaded', async ({
  app,
  page,
  photoDir
}) => {
  // As OneDrive marks a file whose content is not in this computer.
  const mark = (sign: '+' | '-'): void => {
    execFileSync('attrib', [`${sign}O`, join(photoDir, 'tones.webp')])
  }
  mark('+')
  answerDialogs(app, photoDir)
  await page.getByRole('button', { name: 'Escolher pasta' }).click()
  await expect(page.getByText('5 fotos · 3 selecionadas')).toBeVisible()
  await expect(page.getByRole('status')).toContainText('1 foto está só na nuvem')
  await page.getByText('Ver as fotos que estão só na nuvem').click()
  await expect(page.getByRole('listitem').filter({ hasText: 'tones.webp' })).toBeVisible()
  await expectNoA11yViolations(page)
  mark('-')
  await expect(page.getByText('6 fotos · 4 selecionadas')).toBeVisible()
  await expect(page.getByRole('status')).not.toContainText('nuvem')
})

test('marks the photo it cannot read in the gallery', async ({ app, page, photoDir }) => {
  writeFileSync(join(photoDir, 'quebrada.jpg'), 'not a photo')
  answerDialogs(app, photoDir)
  await page.getByRole('button', { name: 'Escolher pasta' }).click()
  await expect(card(page, 'quebrada.jpg').getByText('Não foi possível ler')).toBeVisible()
  await expect(page.getByText('Não foi possível ler')).toHaveCount(1)
  await expectNoA11yViolations(page)
})

test('the photos stay within reach in a small window at 200%', async ({ app, page, photoDir }) => {
  answerDialogs(app, photoDir)
  await page.getByRole('button', { name: 'Escolher pasta' }).click()
  const session = await page.context().newCDPSession(page)
  // The smallest window, without and with the largest zoom.
  for (const [width, height] of [
    [640, 480],
    [320, 240]
  ]) {
    await session.send('Emulation.setDeviceMetricsOverride', {
      width,
      height,
      deviceScaleFactor: 1,
      mobile: false
    })
    await expect.poll(() => page.evaluate(() => innerHeight)).toBe(height)
    const gallery = (await page.getByTestId('gallery').boundingBox())!
    expect(gallery.height).toBeGreaterThanOrEqual(Math.min(288, height))
    await expectNoHorizontalScroll(page)
    const photo = page.getByRole('checkbox', { name: 'Incluir gradient.png' })
    await photo.click()
    await expect(photo).toBeInViewport()
  }
})
