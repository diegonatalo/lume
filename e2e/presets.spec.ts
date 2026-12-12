import { readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { formatCube } from '../src/shared/cube'
import { compileLut } from '../src/shared/lut'
import { expect, stubFileDialog, stubFolderDialog, test } from './fixtures'

test('imports a .cube LUT as a preset and applies it', async ({
  app,
  page,
  photoDir,
  userDataDir
}) => {
  await stubFolderDialog(app, photoDir)
  await page.getByRole('button', { name: 'Escolher pasta' }).click()

  // A "warm" LUT: more red, less blue.
  const cubePath = join(userDataDir, 'quente.cube')
  writeFileSync(
    cubePath,
    formatCube(
      compileLut((c) => [Math.min(1, c[0] * 1.2), c[1], c[2] * 0.8], 17),
      'Quente'
    )
  )
  await stubFileDialog(app, cubePath)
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
})

test('shows the reason when a .cube file is invalid', async ({
  app,
  page,
  photoDir,
  userDataDir
}) => {
  await stubFolderDialog(app, photoDir)
  await page.getByRole('button', { name: 'Escolher pasta' }).click()
  const cubePath = join(userDataDir, 'ruim.cube')
  writeFileSync(cubePath, 'LUT_1D_SIZE 4\n0 0 0\n')
  await stubFileDialog(app, cubePath)
  await page.getByRole('button', { name: 'Importar .cube' }).click()
  await expect(page.getByRole('alert')).toHaveText('LUTs 1D não são suportadas; use uma LUT 3D.')
})
