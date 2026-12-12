import sharp from 'sharp'
import { applyLut, compileLut, type Lut3d } from '../shared/lut'
import { colorTransform } from '../shared/presets/operations'
import { presetMark } from '../shared/presets'
import type { Preset } from '../shared/presets/schema'
import { finishPixels } from '../shared/vignette'

export type CompiledPreset = {
  preset: Preset
  lut: Lut3d
  mark: string
}

export const compilePreset = (preset: Preset, lutSize?: number): CompiledPreset => ({
  preset,
  lut: compileLut(colorTransform(preset.operations), lutSize),
  mark: presetMark(preset)
})

export type DecodedImage = { data: Uint8Array; width: number; height: number }

/**
 * Decodes any supported input to packed 8-bit sRGB: EXIF orientation applied,
 * embedded color profile converted to sRGB, alpha dropped (like Pillow's
 * `convert("RGB")`), grayscale expanded to three channels.
 */
export const decodeRgb = async (
  input: string | Buffer,
  maxSide?: number
): Promise<DecodedImage> => {
  let pipeline = sharp(input, { failOn: 'error' }).autoOrient()
  if (maxSide)
    pipeline = pipeline.resize(maxSide, maxSide, { fit: 'inside', withoutEnlargement: true })
  const { data, info } = await pipeline
    .toColourspace('srgb')
    .removeAlpha()
    .raw({ depth: 'uchar' })
    .toBuffer({ resolveWithObject: true })
  if (info.channels !== 3) throw new Error(`Unexpected channel count ${info.channels}`)
  return {
    data: new Uint8Array(data.buffer, data.byteOffset, data.length),
    width: info.width,
    height: info.height
  }
}

/** Applies the preset's LUT and vignette to decoded pixels. */
export const applyPreset = (compiled: CompiledPreset, image: DecodedImage): Uint8Array =>
  finishPixels(
    applyLut(compiled.lut, image.data),
    image.width,
    image.height,
    compiled.preset.vignette
  )

/**
 * The full edit: JPEG quality 97 without chroma subsampling (4:4:4). The only
 * metadata kept is the Lume mark (EXIF ImageDescription); GPS and the rest go.
 */
export const renderJpeg = async (
  compiled: CompiledPreset,
  input: string | Buffer
): Promise<Buffer> => {
  const image = await decodeRgb(input)
  return encodeJpeg(applyPreset(compiled, image), image.width, image.height, compiled.mark)
}

export const encodeJpeg = (
  pixels: Uint8Array,
  width: number,
  height: number,
  mark?: string
): Promise<Buffer> => {
  let pipeline = sharp(pixels, { raw: { width, height, channels: 3 } }).jpeg({
    quality: 97,
    chromaSubsampling: '4:4:4'
  })
  if (mark) pipeline = pipeline.withExif({ IFD0: { ImageDescription: mark, Software: 'Lume' } })
  return pipeline.toBuffer()
}
