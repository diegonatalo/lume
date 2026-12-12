import type { CompiledPreset } from '../../../shared/compile'
import { processPixels } from '../../../shared/process'

/**
 * Draws a photo with a compiled preset on a canvas. WebGL2 uploads the LUT as
 * a 3D texture and repeats the CPU math in the shader (tetrahedral lookup,
 * vignette, clipping, truncation to 8 bits), so the preview matches the saved
 * file. Without WebGL2 the same work runs on the CPU.
 */
export type PreviewRenderer = {
  kind: 'webgl2' | 'cpu'
  render: (compiled: CompiledPreset) => void
  dispose: () => void
}

const VERTEX = `#version 300 es
in vec2 position;
void main() { gl_Position = vec4(position, 0.0, 1.0); }`

const FRAGMENT = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler3D;
uniform sampler2D image;
uniform sampler3D lut;
uniform int lutSize;
uniform vec2 imageSize;
uniform vec3 vignette; // amount, start, power (amount 0 = none)
out vec4 color;

vec3 node(ivec3 p) { return texelFetch(lut, p, 0).rgb; }

void main() {
  ivec2 px = ivec2(gl_FragCoord.xy);
  px.y = int(imageSize.y) - 1 - px.y;
  // Exact 8-bit levels, as the CPU reads them.
  vec3 v = floor(texelFetch(image, px, 0).rgb * 255.0 + 0.5);
  float n = float(lutSize - 1);
  vec3 f = v / 255.0 * n;
  ivec3 i0 = min(ivec3(floor(f)), ivec3(lutSize - 2));
  vec3 d = f - vec3(i0);
  vec3 c0 = node(i0);
  vec3 c3 = node(i0 + ivec3(1));
  vec3 rgb;
  if (d.r >= d.g) {
    if (d.g >= d.b) {
      rgb = (1.0 - d.r) * c0 + (d.r - d.g) * node(i0 + ivec3(1, 0, 0)) + (d.g - d.b) * node(i0 + ivec3(1, 1, 0)) + d.b * c3;
    } else if (d.r >= d.b) {
      rgb = (1.0 - d.r) * c0 + (d.r - d.b) * node(i0 + ivec3(1, 0, 0)) + (d.b - d.g) * node(i0 + ivec3(1, 0, 1)) + d.g * c3;
    } else {
      rgb = (1.0 - d.b) * c0 + (d.b - d.r) * node(i0 + ivec3(0, 0, 1)) + (d.r - d.g) * node(i0 + ivec3(1, 0, 1)) + d.g * c3;
    }
  } else if (d.b >= d.g) {
    rgb = (1.0 - d.b) * c0 + (d.b - d.g) * node(i0 + ivec3(0, 0, 1)) + (d.g - d.r) * node(i0 + ivec3(0, 1, 1)) + d.r * c3;
  } else if (d.b >= d.r) {
    rgb = (1.0 - d.g) * c0 + (d.g - d.b) * node(i0 + ivec3(0, 1, 0)) + (d.b - d.r) * node(i0 + ivec3(0, 1, 1)) + d.r * c3;
  } else {
    rgb = (1.0 - d.g) * c0 + (d.g - d.r) * node(i0 + ivec3(0, 1, 0)) + (d.r - d.b) * node(i0 + ivec3(1, 1, 0)) + d.b * c3;
  }
  if (vignette.x > 0.0) {
    vec2 center = imageSize / 2.0;
    vec2 q = (vec2(px) - center) / center;
    float over = length(q) - vignette.y;
    if (over > 0.0) rgb *= 1.0 - vignette.x * pow(over, vignette.z);
  }
  color = vec4(floor(clamp(rgb, 0.0, 1.0) * 255.0) / 255.0, 1.0);
}`

const compile = (gl: WebGL2RenderingContext, type: number, source: string): WebGLShader => {
  const shader = gl.createShader(type)!
  gl.shaderSource(shader, source)
  gl.compileShader(shader)
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    throw new Error(gl.getShaderInfoLog(shader) ?? 'shader error')
  }
  return shader
}

const link = (gl: WebGL2RenderingContext): WebGLProgram => {
  const program = gl.createProgram()!
  gl.attachShader(program, compile(gl, gl.VERTEX_SHADER, VERTEX))
  gl.attachShader(program, compile(gl, gl.FRAGMENT_SHADER, FRAGMENT))
  gl.linkProgram(program)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    throw new Error(gl.getProgramInfoLog(program) ?? 'link error')
  }
  return program
}

let webGlSupport: boolean | null = null

/**
 * Tries WebGL2 and the shader on a throwaway canvas: a canvas that got a WebGL
 * context can no longer give a 2D one, so the real canvas is only touched
 * once WebGL2 is known to work.
 */
const supportsWebGl2 = (): boolean => {
  if (webGlSupport !== null) return webGlSupport
  try {
    const gl = document.createElement('canvas').getContext('webgl2')
    if (gl) link(gl)
    webGlSupport = gl !== null
    gl?.getExtension('WEBGL_lose_context')?.loseContext()
  } catch (error) {
    console.warn('[preview] WebGL2 unavailable, using the CPU', error)
    webGlSupport = false
  }
  return webGlSupport
}

const createWebGl = (canvas: HTMLCanvasElement, image: HTMLImageElement): PreviewRenderer => {
  const gl = canvas.getContext('webgl2', { preserveDrawingBuffer: true, antialias: false })
  if (!gl) throw new Error('WebGL2 context unavailable')
  const program = link(gl)
  gl.useProgram(program)

  const buffer = gl.createBuffer()
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
  const position = gl.getAttribLocation(program, 'position')
  gl.enableVertexAttribArray(position)
  gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0)

  const imageTexture = gl.createTexture()
  gl.activeTexture(gl.TEXTURE0)
  gl.bindTexture(gl.TEXTURE_2D, imageTexture)
  gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE)
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false)
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, image)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST)

  const lutTexture = gl.createTexture()
  gl.activeTexture(gl.TEXTURE1)
  gl.bindTexture(gl.TEXTURE_3D, lutTexture)
  gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.NEAREST)
  gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MAG_FILTER, gl.NEAREST)
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1)

  gl.uniform1i(gl.getUniformLocation(program, 'image'), 0)
  gl.uniform1i(gl.getUniformLocation(program, 'lut'), 1)
  gl.uniform2f(gl.getUniformLocation(program, 'imageSize'), image.naturalWidth, image.naturalHeight)
  const lutSize = gl.getUniformLocation(program, 'lutSize')
  const vignette = gl.getUniformLocation(program, 'vignette')
  gl.viewport(0, 0, canvas.width, canvas.height)

  let uploaded: Float32Array | null = null
  return {
    kind: 'webgl2',
    render: (compiled) => {
      const { size, data } = compiled.lut
      if (uploaded !== data) {
        gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGB32F, size, size, size, 0, gl.RGB, gl.FLOAT, data)
        uploaded = data
      }
      gl.uniform1i(lutSize, size)
      const v = compiled.vignette
      gl.uniform3f(vignette, v?.amount ?? 0, v?.start ?? 0, v?.power ?? 1)
      gl.drawArrays(gl.TRIANGLES, 0, 3)
    },
    dispose: () => {
      gl.deleteTexture(imageTexture)
      gl.deleteTexture(lutTexture)
      gl.deleteBuffer(buffer)
      gl.deleteProgram(program)
    }
  }
}

const createCpu = (canvas: HTMLCanvasElement, image: HTMLImageElement): PreviewRenderer => {
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  ctx.drawImage(image, 0, 0)
  const source = ctx.getImageData(0, 0, canvas.width, canvas.height)
  const rgb = new Uint8Array((source.data.length / 4) * 3)
  for (let i = 0, j = 0; i < source.data.length; i += 4, j += 3) {
    rgb[j] = source.data[i]
    rgb[j + 1] = source.data[i + 1]
    rgb[j + 2] = source.data[i + 2]
  }
  return {
    kind: 'cpu',
    render: (compiled) => {
      const out = processPixels(compiled.lut, rgb, canvas.width, canvas.height, compiled.vignette)
      const target = ctx.createImageData(canvas.width, canvas.height)
      for (let i = 0, j = 0; j < out.length; i += 4, j += 3) {
        target.data[i] = out[j]
        target.data[i + 1] = out[j + 1]
        target.data[i + 2] = out[j + 2]
        target.data[i + 3] = 255
      }
      ctx.putImageData(target, 0, 0)
    },
    dispose: () => {}
  }
}

/** Sizes the canvas to the image and picks WebGL2, or the CPU when it is missing (or `forceCpu`). */
export const createPreviewRenderer = (
  canvas: HTMLCanvasElement,
  image: HTMLImageElement,
  forceCpu = false
): PreviewRenderer => {
  canvas.width = image.naturalWidth
  canvas.height = image.naturalHeight
  return !forceCpu && supportsWebGl2() ? createWebGl(canvas, image) : createCpu(canvas, image)
}
