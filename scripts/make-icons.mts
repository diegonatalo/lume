/**
 * Renders src-tauri/icons/icon.svg into icon.png (512) and icon.ico, for the window and
 * the installer. Run with `pnpm icons` after changing the SVG.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import sharp from 'sharp'
import { encodeIco } from './ico.mts'

const icons = resolve(import.meta.dirname, '../src-tauri/icons')
const svg = readFileSync(join(icons, 'icon.svg'))

const render = (size: number): Promise<Buffer> =>
  sharp(svg, { density: Math.ceil((72 * size) / 512) * 2 })
    .resize(size, size)
    .png({ compressionLevel: 9 })
    .toBuffer()

writeFileSync(join(icons, 'icon.png'), await render(512))

const sizes = [16, 24, 32, 48, 64, 128, 256]
const images = await Promise.all(sizes.map(async (size) => ({ size, png: await render(size) })))
writeFileSync(join(icons, 'icon.ico'), encodeIco(images))
console.log(`icons: png 512, ico ${sizes.join('/')}`)
