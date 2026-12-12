/**
 * Writes a Windows .ico from PNG images (one per size). Since Windows Vista
 * an icon entry may hold a PNG as is, so no BMP conversion is needed.
 */
export type IcoImage = { size: number; png: Buffer }

const HEADER = 6
const ENTRY = 16

export const encodeIco = (images: readonly IcoImage[]): Buffer => {
  if (images.length === 0) throw new Error('an icon needs at least one image')
  const header = Buffer.alloc(HEADER)
  header.writeUInt16LE(0, 0) // reserved
  header.writeUInt16LE(1, 2) // type: icon
  header.writeUInt16LE(images.length, 4)
  const entries = Buffer.alloc(ENTRY * images.length)
  let offset = HEADER + entries.length
  images.forEach(({ size, png }, i) => {
    if (size < 1 || size > 256) throw new Error(`icon size out of range: ${size}`)
    const at = i * ENTRY
    entries.writeUInt8(size === 256 ? 0 : size, at) // 0 means 256
    entries.writeUInt8(size === 256 ? 0 : size, at + 1)
    entries.writeUInt8(0, at + 2) // no palette
    entries.writeUInt8(0, at + 3) // reserved
    entries.writeUInt16LE(1, at + 4) // color planes
    entries.writeUInt16LE(32, at + 6) // bits per pixel
    entries.writeUInt32LE(png.length, at + 8)
    entries.writeUInt32LE(offset, at + 12)
    offset += png.length
  })
  return Buffer.concat([header, entries, ...images.map((image) => image.png)])
}
