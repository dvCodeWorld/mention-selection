import { expect, test } from 'claude-code/testing'

import { chipDecorations, findLines, mention, selectionLines } from './register'

const FILE = [
  'import x from "y"',
  '',
  'export function add(a: number, b: number) {',
  '  const sum = a + b',
  '  return sum',
  '}',
  '',
].join('\n')

test('a whole-line selection maps to its line range', async () => {
  const sel = selectionLines('  const sum = a + b\n  return sum\n}\n')
  expect(findLines(FILE, sel)).toEqual({ start: 4, end: 6 })
})

test('a selection starting mid-line still matches', async () => {
  const sel = selectionLines('function add(a: number, b: number) {\n  const sum = a + b')
  expect(findLines(FILE, sel)).toEqual({ start: 3, end: 4 })
})

test('a single line gives #L<n>', async () => {
  const sel = selectionLines('return sum')
  const hit = findLines(FILE, sel)
  expect(hit).toEqual({ start: 5, end: 5 })
  expect(mention('src/math.ts', 5, 5)).toBe('@src/math.ts#L5 ')
  expect(mention('src/math.ts', 45, 60)).toBe('@src/math.ts#L45-60 ')
})

test('text that is not in the file gives nothing', async () => {
  expect(findLines(FILE, selectionLines('nope'))).toBeUndefined()
})

test('a mention in the draft is painted as a chip', async () => {
  const text = 'Explain @demo.ts#L16-18 please'
  const runs = chipDecorations(text)
  expect(runs.map(r => [r.start, r.end, r.virtualText ?? null])).toEqual([
    [8, 16, null],
    [16, 16, ' '],
    [16, 23, null],
  ])
  expect(text.slice(8, 16)).toBe('@demo.ts')
  expect(text.slice(16, 23)).toBe('#L16-18')
  expect(chipDecorations('email me @ noon, a@b.com')).toEqual([])
})
