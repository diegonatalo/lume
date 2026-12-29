import { describe, expect, it } from 'vitest'
import {
  crateTexts,
  groupByText,
  missingLicenses,
  shippedCrates,
  type Crate,
  type Entry
} from './notices-data.mts'

const crate = (name: string, extra: Partial<Crate> = {}): Crate => ({
  id: name,
  name,
  version: '1.0.0',
  license: 'MIT',
  authors: [],
  manifest_path: `/${name}/Cargo.toml`,
  ...extra
})
const entry = (name: string, texts: string[], license = 'MIT'): Entry => ({
  name,
  version: '1.0.0',
  license,
  source: '',
  texts
})

describe('shippedCrates', () => {
  it('follows only the normal dependencies, and leaves the app out', () => {
    const dep = (
      pkg: string,
      kind: string | null
    ): { pkg: string; dep_kinds: { kind: string | null }[] } => ({ pkg, dep_kinds: [{ kind }] })
    const crates = shippedCrates({
      packages: ['app', 'zeta', 'alpha', 'build-only', 'test-only'].map((name) => crate(name)),
      resolve: {
        root: 'app',
        nodes: [
          {
            id: 'app',
            deps: [dep('zeta', null), dep('build-only', 'build'), dep('test-only', 'dev')]
          },
          { id: 'zeta', deps: [dep('alpha', null)] },
          { id: 'alpha', deps: [dep('zeta', null)] }
        ]
      }
    })
    expect(crates.map(({ name }) => name)).toEqual(['alpha', 'zeta'])
  })
})

describe('crateTexts', () => {
  const files = [
    { name: 'LICENSE-APACHE', text: 'apache' },
    { name: 'LICENSE-MIT', text: 'mit' },
    { name: 'NOTICE', text: 'notice' }
  ]

  it('takes the MIT text and the notices where the license is a choice', () => {
    expect(crateTexts({ license: 'MIT OR Apache-2.0', authors: [] }, files)).toEqual([
      'mit',
      'notice'
    ])
  })

  it('takes every text where all the licenses apply', () => {
    expect(
      crateTexts({ license: '(MIT OR Apache-2.0) AND Unicode-3.0', authors: [] }, files)
    ).toHaveLength(3)
  })

  it('writes the MIT text, with the authors, for a crate without the file', () => {
    const [text] = crateTexts({ license: 'MIT', authors: ['Ana', 'Bia'] }, [])
    expect(text).toMatch(/^Copyright \(c\) Ana, Bia\n\nPermission is hereby granted/)
  })
})

it('groups the libraries that share a text', () => {
  const groups = groupByText([entry('a', ['one']), entry('b', ['two', 'one']), entry('c', ['two'])])
  expect(groups.map(({ text, entries }) => [text, entries.map(({ name }) => name)])).toEqual([
    ['one', ['a', 'b']],
    ['two', ['b', 'c']]
  ])
})

it('reports a library without a text, except under the LGPL, which is shared', () => {
  expect(
    missingLicenses([entry('a', []), entry('b', [], 'LGPL-3.0-or-later'), entry('c', ['x'])])
  ).toEqual(['a'])
})
