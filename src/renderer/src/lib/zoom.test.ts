// @vitest-environment jsdom
import { beforeEach, expect, test } from 'vitest'
import { savedZoom, saveZoom, zoomAfter } from './zoom'

beforeEach(() => localStorage.clear())

const press = (zoom: number, key: string, ctrlKey = true, altKey = false): number | null =>
  zoomAfter(zoom, { key, ctrlKey, altKey })

test('grows and shrinks by steps, up to the double', () => {
  expect(press(1, '+')).toBe(1.1)
  expect(press(1, '=')).toBe(1.1)
  expect(press(1.25, '-')).toBe(1.1)
  expect(press(1.75, '0')).toBe(1)
  expect(press(2, '+')).toBe(2)
  expect(press(0.8, '-')).toBe(0.8)
})

test('ignores other keys', () => {
  expect(press(1, '+', false)).toBeNull()
  expect(press(1, '+', true, true)).toBeNull()
  expect(press(1, 'a')).toBeNull()
})

test('keeps the size, and only one that exists', () => {
  expect(savedZoom()).toBe(1)
  saveZoom(1.5)
  expect(savedZoom()).toBe(1.5)
  localStorage.setItem('lume.zoom', '40')
  expect(savedZoom()).toBe(1)
})
