/**
 * Writes src-tauri/licenses/THIRD-PARTY.txt, which the installer takes: every library inside
 * the app, with its version, license, source and full license text. `pnpm build:win` runs it,
 * so the installer always matches the versions it was built with.
 */
import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import {
  crateTexts,
  groupByText,
  LIBVIPS,
  missingLicenses,
  SAME_LICENSE_AS,
  shippedCrates,
  type Entry,
  type Metadata
} from './notices-data.mts'

const root = resolve(import.meta.dirname, '..')
const licenses = join(root, 'src-tauri/licenses')
const LIBVIPS_PACKAGE = '@img/sharp-libvips-win32-x64'

/** What Vite puts in the page. A library's own dependency comes with who asks for it. */
const PAGE = [
  ['react'],
  ['react-dom'],
  ['scheduler', 'react-dom'],
  ['@tanstack/react-virtual'],
  ['@tanstack/virtual-core', '@tanstack/react-virtual'],
  ['@tauri-apps/api'],
  ['tailwindcss']
] as const

const read = (path: string): string => readFileSync(path, 'utf8').replaceAll('\r\n', '\n').trim()

const packageDir = (name: string, parent?: string): string => {
  // pnpm keeps the dependencies of a package next to its real folder
  const base = parent ? realpathSync(packageDir(parent)) : root
  for (let dir = base; ; dir = dirname(dir)) {
    const found = join(dir, 'node_modules', name)
    if (existsSync(found)) return found
    if (dir === dirname(dir)) throw new Error(`${name} not found: run \`pnpm install\` first`)
  }
}

const licenseFiles = (dir: string): { name: string; text: string }[] =>
  readdirSync(dir, { withFileTypes: true })
    .filter(
      (file) => file.isFile() && /^(licen[cs]e|copying|copyright|notice|unlicense)/i.test(file.name)
    )
    .map((file) => ({ name: file.name, text: read(join(dir, file.name)) }))

const pageEntries = (): Entry[] =>
  PAGE.map(([name, parent]) => {
    const dir = packageDir(name, parent)
    const { version, license } = JSON.parse(read(join(dir, 'package.json')))
    return {
      name,
      version,
      license,
      source: `https://www.npmjs.com/package/${name}`,
      texts: licenseFiles(dir).map((file) => file.text)
    }
  })

const crateEntries = (): Entry[] => {
  const metadata: Metadata = JSON.parse(
    execFileSync(
      'cargo',
      ['metadata', '--locked', '--format-version=1', '--filter-platform=x86_64-pc-windows-msvc'],
      { cwd: join(root, 'src-tauri'), encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 }
    )
  )
  const crates = shippedCrates(metadata)
  return crates.map((crate) => {
    const sibling = crates.find(({ name }) => name === SAME_LICENSE_AS[crate.name])
    return {
      name: crate.name,
      version: crate.version,
      license: crate.license ?? '',
      source: `https://crates.io/crates/${crate.name}/${crate.version}`,
      texts: crateTexts(crate, licenseFiles(dirname((sibling ?? crate).manifest_path)))
    }
  })
}

const libvipsEntries = (): Entry[] => {
  const versions: Record<string, string> = JSON.parse(
    read(join(packageDir(LIBVIPS_PACKAGE), 'versions.json'))
  )
  const unknown = Object.keys(versions).filter((name) => !(name in LIBVIPS))
  if (unknown.length > 0) {
    throw new Error(`add to LIBVIPS, in scripts/notices-data.mts: ${unknown.join(', ')}`)
  }
  return Object.entries(LIBVIPS).map(([name, { license, source, files }]) => ({
    name,
    version: versions[name] ?? '',
    license,
    source,
    texts: files.map((file) => read(join(licenses, 'libvips', `${file}.txt`)))
  }))
}

const line = '='.repeat(80)
const title = (text: string): string => `${line}\n${text}\n${line}`
const label = ({ name, version, license, source }: Entry): string =>
  `- ${[name, version].filter(Boolean).join(' ')} (${license}): ${source}`

const libvips = libvipsEntries()
const libraries = [...pageEntries(), ...crateEntries()]
const missing = missingLicenses([...libvips, ...libraries])
if (missing.length > 0) throw new Error(`no license text: ${missing.join(', ')}`)

const { version } = JSON.parse(read(join(packageDir(LIBVIPS_PACKAGE), 'package.json')))
const document = [
  `Lume is distributed under the MIT license. It comes with the third-party software below,
each under its own license.`,
  title('libvips (libvips-42.dll)'),
  `Lume uses libvips to read and write images. The file comes unmodified from the npm package
${LIBVIPS_PACKAGE} ${version} (LGPL-3.0-or-later). It is separate from the app,
which loads it when it starts: you may replace it with a compatible build of your own.

Sources and build scripts:
- https://github.com/lovell/sharp-libvips/tree/v${version}
- https://github.com/libvips/libvips

It includes these libraries:`,
  libvips.map(label).join('\n'),
  ...groupByText(libvips).map(
    ({ entries, text }) => `${title(entries.map((entry) => entry.name).join(', '))}\n\n${text}`
  ),
  title('GNU Lesser General Public License, version 3'),
  read(join(licenses, 'lgpl-3.0.txt')),
  title('GNU General Public License, version 3 (the LGPL adds to it)'),
  read(join(licenses, 'gpl-3.0.txt')),
  title('Libraries inside lume.exe'),
  `The source of each one, unmodified, is at the address next to it.`,
  libraries.map(label).join('\n'),
  ...groupByText(libraries).map(
    ({ entries, text }) =>
      `${title(entries.map((entry) => `${entry.name} ${entry.version}`).join('\n'))}\n\n${text}`
  )
].join('\n\n')

writeFileSync(join(licenses, 'THIRD-PARTY.txt'), `${document}\n`)
console.log(
  `THIRD-PARTY.txt: ${libvips.length} libraries in libvips, ${libraries.length} in the app`
)
