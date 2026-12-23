import { expect, it } from 'vitest'
import cases from '../../src-tauri/fixtures/folder-names.json'
import { validateFolderName } from './naming'

it('agrees with the app about folder names', () => {
  expect(cases.map(([name]) => [name, validateFolderName(name!)])).toEqual(cases)
})
