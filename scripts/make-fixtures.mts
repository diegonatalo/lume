/**
 * Generates the synthetic source photos used by the fidelity test. Synthetic
 * on purpose: the repository is public, so no personal photos.
 *
 *   node scripts/make-fixtures.mts
 *
 * The references were then made once with the approved script (feed-dark skill):
 *
 *   python -P %USERPROFILE%\.claude\skills\feed-dark\dark.py src-tauri/fixtures/sources src-tauri/fixtures/dark-aesthetic
 *
 * Regenerate the references only if the sources change, never to make the test pass.
 */
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import sharp, { type Sharp } from 'sharp'

const out = join(import.meta.dirname, '../src-tauri/fixtures/sources')
mkdirSync(out, { recursive: true })

const random = (seed: number): (() => number) => {
  let a = seed
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const hsl = (h: number, s: number, l: number): [number, number, number] => {
  const k = (n: number): number => (n + h / 30) % 12
  const a = s * Math.min(l, 1 - l)
  const f = (n: number): number => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)))
  return [f(0), f(8), f(4)].map((v) => Math.round(v * 255)) as [number, number, number]
}

const build = (
  width: number,
  height: number,
  channels: 1 | 3 | 4,
  pixel: (x: number, y: number) => number[]
): Sharp => {
  const data = Buffer.alloc(width * height * channels)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const px = pixel(x, y)
      for (let c = 0; c < channels; c++) data[(y * width + x) * channels + c] = px[c]
    }
  }
  return sharp(data, { raw: { width, height, channels } })
}

const clamp = (v: number): number => Math.max(0, Math.min(255, Math.round(v)))

// Every hue against every lightness: the LUT seen from all sides.
await build(257, 181, 3, (x, y) => hsl((x / 256) * 360, 0.9, 1 - y / 180))
  .png()
  .toFile(join(out, 'gradient.png'))

// Uncorrelated colors: worst case for the interpolation.
const noise = random(42)
await build(161, 121, 3, () => [noise() * 256, noise() * 256, noise() * 256].map(Math.floor))
  .png()
  .toFile(join(out, 'noise.png'))

// A soft "photo": sky, sun and dark ground, stored sideways with EXIF orientation 6.
const grain = random(9)
const scene = build(200, 300, 3, (x, y) => {
  // Stored rotated: (x, y) here is the upright image's (y, width - 1 - x).
  const ux = y
  const uy = 199 - x
  const sun = Math.exp(-(((ux - 210) / 40) ** 2 + ((uy - 60) / 40) ** 2))
  const ground = uy > 130 ? 1 : 0
  const sky = [70 + uy * 0.6, 110 + uy * 0.5, 190 - uy * 0.2]
  const earth = [60 - (uy - 130) * 0.2, 48, 40]
  const base = ground ? earth : sky
  const n = (grain() - 0.5) * 6
  return [base[0] + 200 * sun + n, base[1] + 160 * sun + n, base[2] + 40 * sun + n].map(clamp)
})
await scene.jpeg({ quality: 92 }).withMetadata({ orientation: 6 }).toFile(join(out, 'scene.jpg'))

// Transparency: dark.py (Pillow) drops alpha and keeps the RGB behind it.
await build(120, 90, 4, (x, y) => [x * 2, y * 2, 255 - x, x < 60 ? 255 : (y * 255) / 89].map(clamp))
  .png()
  .toFile(join(out, 'alpha.png'))

// Grayscale (one channel), expanded to RGB before the edit.
const g = random(3)
await build(140, 100, 1, (x, y) => [clamp((x / 139) * 200 + (y / 99) * 55 + (g() - 0.5) * 8)])
  .png()
  .toFile(join(out, 'gray.png'))

// Warm tones in lossy WebP.
await build(200, 150, 3, (x, y) => {
  const t = Math.sin(x / 17) * 0.5 + 0.5
  return [180 + 60 * t - y * 0.3, 120 + 40 * t - y * 0.2, 90 + 20 * t].map(clamp)
})
  .webp({ quality: 85 })
  .toFile(join(out, 'tones.webp'))

console.log(`fixtures written to ${out}`)
