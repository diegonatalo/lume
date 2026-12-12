/**
 * Renders build/icon.svg into the app icons: build/icon.png (512, Linux and
 * electron-builder), build/icon.ico (Windows) and resources/icon.png (window
 * icon on Linux). Run with `pnpm icons` after changing the SVG.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import sharp from 'sharp'
import { encodeIco } from './ico.mts'

const root = resolve(import.meta.dirname, '..')
const svg = readFileSync(join(root, 'build', 'icon.svg'))

const render = (size: number): Promise<Buffer> =>
  sharp(svg, { density: Math.ceil((72 * size) / 512) * 2 })
    .resize(size, size)
    .png({ compressionLevel: 9 })
    .toBuffer()

const png512 = await render(512)
writeFileSync(join(root, 'build', 'icon.png'), png512)
writeFileSync(join(root, 'resources', 'icon.png'), png512)

const sizes = [16, 24, 32, 48, 64, 128, 256]
const images = await Promise.all(sizes.map(async (size) => ({ size, png: await render(size) })))
writeFileSync(join(root, 'build', 'icon.ico'), encodeIco(images))
console.log(`icons: png 512, ico ${sizes.join('/')}`)
