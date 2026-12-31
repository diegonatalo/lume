import { readdirSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout } from 'node:timers/promises'
import type { Page } from '@playwright/test'
import { expectNoA11yViolations } from './axe'
import { answerDialogs, expect, test } from './fixtures'

/** Mean absolute difference per channel between the live preview and an image URL, in 8-bit levels. */
const previewVersus = (page: Page, url: string): Promise<number> =>
  page.evaluate(async (src) => {
    const preview = document.querySelector<HTMLCanvasElement>(
      'canvas[aria-label="Prévia com o preset"]'
    )!
    const image = new Image()
    image.crossOrigin = 'anonymous'
    image.src = src
    await image.decode()
    const pixels = (source: CanvasImageSource): Uint8ClampedArray => {
      const c = document.createElement('canvas')
      c.width = preview.width
      c.height = preview.height
      const ctx = c.getContext('2d')!
      ctx.drawImage(source, 0, 0, c.width, c.height)
      return ctx.getImageData(0, 0, c.width, c.height).data
    }
    const a = pixels(preview)
    const b = pixels(image)
    let sum = 0
    let n = 0
    for (let i = 0; i < a.length; i += 4) {
      for (let k = 0; k < 3; k++) sum += Math.abs(a[i + k] - b[i + k])
      n += 3
    }
    return sum / n
  }, url)

const openEditor = async (page: Page): Promise<string> => {
  await page.getByRole('button', { name: 'Editar preset' }).click()
  await expect(page.getByRole('heading', { level: 1 })).toBeFocused()
  await page.getByRole('combobox', { name: 'Foto da prévia' }).selectOption({ label: 'scene.jpg' })
  const hash = await page.getByRole('combobox', { name: 'Foto da prévia' }).inputValue()
  await expect(page.getByRole('img', { name: 'Prévia com o preset' })).toBeVisible()
  return hash
}

test('the live preview matches the saved edit', async ({ app, page, photoDir }) => {
  answerDialogs(app, photoDir)
  await page.getByRole('button', { name: 'Escolher pasta' }).click()
  const hash = await openEditor(page)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Editar: Dark aesthetic')

  const renderer = await page
    .getByRole('img', { name: 'Prévia com o preset' })
    .getAttribute('data-renderer')
  console.log(`preview renderer: ${renderer}`)
  expect(['webgl2', 'cpu']).toContain(renderer)
  // The app's render of the same preview size (JPEG 97): within a level on average.
  expect(
    await previewVersus(page, `http://lume.localhost/after/${hash}/dark-aesthetic`)
  ).toBeLessThan(1)
  expect(await previewVersus(page, `http://lume.localhost/before/${hash}`)).toBeGreaterThan(10)
  await expectNoA11yViolations(page)

  // Saturation to zero: the preview turns gray.
  const before = await previewVersus(page, `http://lume.localhost/after/${hash}/dark-aesthetic`)
  await page.getByRole('slider', { name: 'Saturação' }).focus()
  await page.keyboard.press('Home')
  await expect(page.getByRole('slider', { name: 'Saturação' })).toHaveValue('0')
  await expect
    .poll(() => previewVersus(page, `http://lume.localhost/after/${hash}/dark-aesthetic`))
    .toBeGreaterThan(before + 1)
  expect(await previewVersus(page, `http://lume.localhost/after/${hash}/bw-matte`)).toBeGreaterThan(
    0
  )

  await page.getByRole('button', { name: 'Ver original' }).click()
  await expect(page.getByRole('img', { name: 'Foto original' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Ver original' })).toHaveAttribute(
    'aria-pressed',
    'true'
  )
})

test('saves a preset, asks when its version changes, and deletes it', async ({
  app,
  page,
  photoDir
}) => {
  answerDialogs(app, photoDir)
  await page.getByRole('button', { name: 'Escolher pasta' }).click()
  await openEditor(page)

  await page.getByRole('slider', { name: 'Intensidade' }).fill('0.6')
  await page.getByRole('textbox', { name: 'Nome do preset' }).fill('Meu escuro')
  await page.getByRole('button', { name: 'Salvar como novo preset' }).click()

  await expect(page.getByRole('status').filter({ hasText: 'salvo' })).toHaveText(
    'Preset “Meu escuro” salvo (versão 1).'
  )
  await expect(page.getByRole('button', { name: 'Editar preset' })).toBeFocused()
  await expect(page.getByRole('combobox', { name: 'Preset' })).toHaveValue('meu-escuro')
  await page.getByRole('button', { name: 'Aplicar', exact: true }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Pronto' })).toHaveText(
    'Pronto: 4 fotos editadas.'
  )

  // Changing it makes version 2: the folder from version 1 is not overwritten silently.
  await page.getByRole('button', { name: 'Editar preset' }).click()
  await page.getByRole('slider', { name: 'Contraste' }).fill('0.3')
  await page.getByRole('button', { name: 'Salvar', exact: true }).click()
  await expect(page.getByRole('status').filter({ hasText: 'salvo' })).toHaveText(
    'Preset “Meu escuro” salvo (versão 2).'
  )
  await page.getByRole('button', { name: 'Aplicar', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'O preset mudou' })
  await expect(dialog).toBeVisible()
  await dialog.getByRole('button', { name: 'Salvar numa pasta nova (meu-escuro-v2)' }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Pronto' })).toHaveText(
    'Pronto: 4 fotos editadas.'
  )
  expect(readdirSync(join(photoDir, 'meu-escuro-v2'))).toContain('scene.jpg')

  await page.getByRole('button', { name: 'Editar preset' }).click()
  await page.getByRole('button', { name: 'Excluir preset' }).click()
  await page
    .getByRole('dialog', { name: 'Excluir preset?' })
    .getByRole('button', { name: 'Excluir' })
    .click()
  await expect(page.getByRole('status').filter({ hasText: 'excluído' })).toHaveText(
    'Preset excluído.'
  )
  await expect(page.getByRole('combobox', { name: 'Preset' })).toHaveValue('dark-aesthetic')
  // The photos edited with it stay.
  expect(readdirSync(join(photoDir, 'meu-escuro'))).toContain('scene.jpg')

  // Made again under the same name, it is version 1 once more, with other adjustments.
  await openEditor(page)
  await page.getByRole('slider', { name: 'Intensidade' }).fill('0.5')
  await page.getByRole('textbox', { name: 'Nome do preset' }).fill('Meu escuro')
  await page.getByRole('button', { name: 'Salvar como novo preset' }).click()
  await expect(page.getByRole('combobox', { name: 'Preset' })).toHaveValue('meu-escuro')
  await page.getByRole('checkbox', { name: 'Incluir tones.webp' }).uncheck()
  await page.getByRole('button', { name: 'Aplicar', exact: true }).click()
  await expect(dialog).toContainText('fotos feitas com outros ajustes do Meu escuro')
  await expect(dialog).toContainText('1 foto da pasta de saída não está marcada')
  await expect(
    dialog.getByRole('button', { name: 'Refazer só as 3 marcadas na mesma pasta' })
  ).toBeVisible()
  await dialog.getByRole('button', { name: 'Salvar numa pasta nova (meu-escuro-v1)' }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Pronto' })).toHaveText(
    'Pronto: 3 fotos editadas.'
  )
  expect(readdirSync(join(photoDir, 'meu-escuro-v1'))).toContain('scene.jpg')
})

test('asks before the window closes with changes that were not saved', async ({
  app,
  page,
  photoDir
}) => {
  answerDialogs(app, photoDir)
  await page.getByRole('button', { name: 'Escolher pasta' }).click()
  await openEditor(page)
  await page.getByRole('slider', { name: 'Contraste' }).fill('0.3')

  app.closeWindow()
  const dialog = page.getByRole('dialog', { name: 'Fechar o Lume?' })
  await expect(dialog).toContainText('As mudanças neste preset ainda não foram salvas.')
  await expectNoA11yViolations(page)
  await dialog.getByRole('button', { name: 'Continuar no Lume' }).click()
  await expect(dialog).toBeHidden()
  await expect(page.getByRole('slider', { name: 'Contraste' })).toHaveValue('0.3')

  app.closeWindow()
  await dialog.getByRole('button', { name: 'Descartar e fechar' }).click()
  await expect.poll(app.exitCode).toBe(0)
})

test('closes on the second try when the page is stuck', async ({ app, page, photoDir }) => {
  answerDialogs(app, photoDir)
  await page.getByRole('button', { name: 'Escolher pasta' }).click()
  await openEditor(page)
  await page.getByRole('slider', { name: 'Contraste' }).fill('0.3')
  // The page tells the app about the changes before it gets stuck.
  await setTimeout(500)
  page
    .evaluate(() => {
      for (;;);
    })
    .catch(() => {})

  await setTimeout(500)
  app.closeWindow()
  await setTimeout(2500)
  expect(app.exitCode()).toBeNull()
  app.closeWindow()
  await expect.poll(app.exitCode, { timeout: 20_000 }).toBe(0)
})
