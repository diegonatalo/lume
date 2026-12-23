import { readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { compileLut } from '../src/shared/lut'
import { answerDialogs, expect, test } from './fixtures'

test('imports a .cube LUT as a preset and applies it', async ({
  app,
  page,
  photoDir,
  userDataDir
}) => {
  answerDialogs(app, photoDir)
  await page.getByRole('button', { name: 'Escolher pasta' }).click()
  await expect(page.getByText('6 fotos · 4 selecionadas')).toBeVisible()

  // A "warm" LUT: more red, less blue.
  const cubePath = join(userDataDir, 'quente.cube')
  const { size, data } = compileLut((c) => [Math.min(1, c[0] * 1.2), c[1], c[2] * 0.8], 17)
  const nodes = Array.from({ length: size ** 3 }, (_, i) => data.slice(i * 3, i * 3 + 3).join(' '))
  writeFileSync(cubePath, ['TITLE "Quente"', `LUT_3D_SIZE ${size}`, ...nodes].join('\n'))
  answerDialogs(app, cubePath)
  await page.getByRole('button', { name: 'Importar .cube' }).click()

  await expect(page.getByRole('status').filter({ hasText: 'LUT importada' })).toHaveText(
    'LUT importada como “Quente”.'
  )
  await expect(page.getByRole('combobox', { name: 'Preset' })).toHaveValue('quente')
  await page.getByRole('button', { name: 'Aplicar', exact: true }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Pronto' })).toHaveText(
    'Pronto: 4 fotos editadas.'
  )
  expect(readdirSync(join(photoDir, 'quente'))).toContain('scene.jpg')

  // The live preview reads the same LUT.
  await page.getByRole('button', { name: 'Editar preset' }).click()
  await expect(page.getByText('LUT: quente.cube.')).toBeVisible()
  await expect(page.getByRole('img', { name: 'Prévia com o preset' })).toBeVisible()
})

test('nothing happens when the dialog is canceled', async ({ app, page, photoDir }) => {
  answerDialogs(app, '')
  await page.getByRole('button', { name: 'Escolher pasta' }).click()
  await expect(page.getByRole('button', { name: 'Escolher pasta' })).toBeEnabled()
  await expect(page.getByRole('alert')).toBeEmpty()
  answerDialogs(app, photoDir)
  await page.getByRole('button', { name: 'Escolher pasta' }).click()
  await expect(page.getByText('6 fotos · 4 selecionadas')).toBeVisible()
})

test('shows the reason when a .cube file is invalid', async ({
  app,
  page,
  photoDir,
  userDataDir
}) => {
  answerDialogs(app, photoDir)
  await page.getByRole('button', { name: 'Escolher pasta' }).click()
  await expect(page.getByText('6 fotos · 4 selecionadas')).toBeVisible()
  const cubePath = join(userDataDir, 'ruim.cube')
  writeFileSync(cubePath, 'LUT_1D_SIZE 4\n0 0 0\n')
  answerDialogs(app, cubePath)
  await page.getByRole('button', { name: 'Importar .cube' }).click()
  await expect(page.getByRole('alert')).toHaveText('LUTs 1D não são suportadas; use uma LUT 3D.')
})
