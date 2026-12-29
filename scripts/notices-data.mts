/** The data and the rules behind scripts/notices.mts. */

export type Entry = {
  name: string
  version: string
  license: string
  source: string
  texts: string[]
}

export type Crate = {
  id: string
  name: string
  version: string
  license: string | null
  authors: string[]
  manifest_path: string
}

export type Metadata = {
  packages: Crate[]
  resolve: {
    root: string
    nodes: { id: string; deps: { pkg: string; dep_kinds: { kind: string | null }[] }[] }[]
  }
}

type Component = { license: string; source: string; files: string[] }

const lgpl = (source: string): Component => ({ license: 'LGPL-3.0-or-later', source, files: [] })

/**
 * What the libvips DLL includes: the names are the ones in versions.json, plus libnsgif, which
 * is inside libvips. The licenses follow THIRD-PARTY-NOTICES.md of sharp-libvips; the texts are
 * in src-tauri/licenses/libvips/. The LGPL ones share the text at the end of the section.
 */
export const LIBVIPS: Record<string, Component> = {
  aom: {
    license: 'BSD-2-Clause and AOM Patent License 1.0',
    source: 'https://aomedia.googlesource.com/aom',
    files: ['aom', 'aom-patents']
  },
  archive: {
    license: 'BSD-2-Clause',
    source: 'https://github.com/libarchive/libarchive',
    files: ['archive']
  },
  cairo: {
    license: 'MPL-1.1',
    source: 'https://gitlab.freedesktop.org/cairo/cairo',
    files: ['cairo', 'cairo-mpl']
  },
  cgif: { license: 'MIT', source: 'https://github.com/dloebl/cgif', files: ['cgif'] },
  exif: lgpl('https://github.com/libexif/libexif'),
  expat: { license: 'MIT', source: 'https://github.com/libexpat/libexpat', files: ['expat'] },
  ffi: { license: 'MIT', source: 'https://github.com/libffi/libffi', files: ['ffi'] },
  fontconfig: {
    license: 'fontconfig License',
    source: 'https://gitlab.freedesktop.org/fontconfig/fontconfig',
    files: ['fontconfig']
  },
  freetype: {
    license: 'FreeType License',
    source: 'https://gitlab.freedesktop.org/freetype/freetype',
    files: ['freetype']
  },
  fribidi: lgpl('https://github.com/fribidi/fribidi'),
  glib: lgpl('https://gitlab.gnome.org/GNOME/glib'),
  harfbuzz: { license: 'MIT', source: 'https://github.com/harfbuzz/harfbuzz', files: ['harfbuzz'] },
  heif: lgpl('https://github.com/strukturag/libheif'),
  highway: {
    license: 'BSD-3-Clause',
    source: 'https://github.com/google/highway',
    files: ['highway']
  },
  imagequant: {
    license: 'BSD-2-Clause',
    source: 'https://github.com/lovell/libimagequant',
    files: ['imagequant']
  },
  lcms: { license: 'MIT', source: 'https://github.com/mm2/Little-CMS', files: ['lcms'] },
  mozjpeg: {
    license: 'Zlib, IJG and BSD-3-Clause',
    source: 'https://github.com/mozilla/mozjpeg',
    files: ['mozjpeg', 'mozjpeg-ijg']
  },
  nsgif: {
    license: 'MIT',
    source: 'https://github.com/libvips/libvips/tree/master/libvips/foreign/libnsgif',
    files: ['nsgif']
  },
  pango: lgpl('https://gitlab.gnome.org/GNOME/pango'),
  pixman: {
    license: 'MIT',
    source: 'https://gitlab.freedesktop.org/pixman/pixman',
    files: ['pixman']
  },
  png: { license: 'libpng License', source: 'https://github.com/pnggroup/libpng', files: ['png'] },
  'proxy-libintl': lgpl('https://github.com/frida/proxy-libintl'),
  rsvg: lgpl('https://gitlab.gnome.org/GNOME/librsvg'),
  tiff: {
    license: 'libtiff License',
    source: 'https://gitlab.com/libtiff/libtiff',
    files: ['tiff']
  },
  uhdr: { license: 'MIT', source: 'https://github.com/google/libultrahdr', files: ['uhdr'] },
  vips: lgpl('https://github.com/libvips/libvips'),
  webp: {
    license: 'BSD-3-Clause',
    source: 'https://chromium.googlesource.com/webm/libwebp',
    files: ['webp', 'webp-patents']
  },
  xml2: { license: 'MIT', source: 'https://gitlab.gnome.org/GNOME/libxml2', files: ['xml2'] },
  'zlib-ng': { license: 'Zlib', source: 'https://github.com/zlib-ng/zlib-ng', files: ['zlib-ng'] }
}

/** Crates published without the license file, and the one from the same project that has it. */
export const SAME_LICENSE_AS: Record<string, string> = {
  'alloc-stdlib': 'alloc-no-stdlib',
  selectors: 'cssparser'
}

/** The crates that end up in the .exe: not the ones only for tests or for the build. */
export const shippedCrates = ({ packages, resolve }: Metadata): Crate[] => {
  const nodes = new Map(resolve.nodes.map((node) => [node.id, node]))
  const seen = new Set<string>()
  const pending = [resolve.root]
  for (let id = pending.pop(); id !== undefined; id = pending.pop()) {
    if (seen.has(id)) continue
    seen.add(id)
    for (const dep of nodes.get(id)?.deps ?? []) {
      if (dep.dep_kinds.some(({ kind }) => kind === null)) pending.push(dep.pkg)
    }
  }
  seen.delete(resolve.root)
  return packages
    .filter(({ id }) => seen.has(id))
    .sort((a, b) => a.name.localeCompare(b.name, 'en') || a.version.localeCompare(b.version, 'en'))
}

const MIT = `Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.`

/**
 * The texts of a crate. Where the license is a choice that includes MIT, only the MIT one goes,
 * plus the notices. A crate published without the file gets the standard MIT text with its authors.
 */
export const crateTexts = (
  crate: Pick<Crate, 'license' | 'authors'>,
  files: { name: string; text: string }[]
): string[] => {
  const license = crate.license ?? ''
  if (files.length === 0 && license === 'MIT') {
    return [`Copyright (c) ${crate.authors.join(', ') || 'the authors'}\n\n${MIT}`]
  }
  const mit = files.filter(({ name }) => /mit/i.test(name))
  const isChoice = /\bOR\b|\//.test(license) && !/\bAND\b/.test(license)
  const chosen =
    isChoice && mit.length > 0
      ? files.filter(({ name }) => /mit|notice|copyright/i.test(name))
      : files
  return chosen.map(({ text }) => text)
}

/** Libraries with the same text share it, in the order they first appear. */
export const groupByText = (entries: readonly Entry[]): { entries: Entry[]; text: string }[] => {
  const groups = new Map<string, Entry[]>()
  for (const entry of entries) {
    for (const text of new Set(entry.texts)) groups.set(text, [...(groups.get(text) ?? []), entry])
  }
  return [...groups].map(([text, group]) => ({ entries: group, text }))
}

/** Libraries with neither a text of their own nor one of the shared ones (LGPL). */
export const missingLicenses = (entries: readonly Entry[]): string[] =>
  entries
    .filter(({ license, texts }) => texts.length === 0 && !license.startsWith('LGPL'))
    .map(({ name }) => name)
