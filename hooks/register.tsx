import { atom, read, update } from 'claude-code'
import type { EngineInterface, PromptDecoration, Register } from 'claude-code'

// Files the session has read or edited, most recent first: searched before the
// rest of the project, since what you select is usually what Claude just showed.
const recent = atom({ plugin: 'mention-selection', key: 'recent' } as const, [], {
  shape: 'recent-1',
})

const FILE_TOOLS = new Set(['Read', 'Edit', 'Write', 'MultiEdit', 'NotebookEdit'])
const MAX_SEARCH_FILES = 60

export type Located = { file: string; start: number; end: number }

const clean = (line: string | undefined) => (line ?? '').replace(/\s+$/, '').trim()

/** Splits a selection into lines, dropping blank lines at either end. */
export function selectionLines(text: string): string[] {
  const lines = text.replace(/\r\n?/g, '\n').split('\n')
  while (lines.length > 0 && clean(lines[0]) === '') lines.shift()
  while (lines.length > 0 && clean(lines[lines.length - 1]) === '') lines.pop()

  return lines
}

/**
 * Where `sel` sits in `content`, as 1-based inclusive lines. The first and last
 * selected lines may be partial (a selection that starts mid-line); the lines
 * between must match whole, indentation aside.
 */
export function findLines(content: string, sel: string[]): { start: number; end: number } | undefined {
  if (sel.length === 0) return undefined
  const lines = content.replace(/\r\n?/g, '\n').split('\n')
  const first = clean(sel[0])
  const last = clean(sel[sel.length - 1])

  for (let i = 0; i + sel.length <= lines.length; i++) {
    if (!(lines[i] ?? '').includes(first)) continue
    if (sel.length === 1) return { start: i + 1, end: i + 1 }
    let ok = true
    for (let j = 1; j < sel.length - 1 && ok; j++) {
      ok = clean(lines[i + j]) === clean(sel[j])
    }
    if (ok && (lines[i + sel.length - 1] ?? '').includes(last)) {
      return { start: i + 1, end: i + sel.length }
    }
  }

  return undefined
}

export function mention(rel: string, start: number, end: number): string {
  const path = /\s/.test(rel) ? `"${rel}"` : rel
  const lines = start === end ? `#L${start}` : `#L${start}-${end}`

  return `@${path}${lines} `
}

// A chip-like look for @file#L… mentions in the prompt box. Paint only: the
// draft stays plain text, so Claude still gets @demo.ts#L16-18.
const CHIP_BG = '#2b3a55'
const CHIP_PATH = '#9ecbff'
const CHIP_LINES = '#c8d3e6'
const MENTION = /@("[^"]+"|[^\s#"]+)(#L?\d+(?:-\d+)?)(?=\s|$)/g

export function chipDecorations(text: string): PromptDecoration[] {
  const out: PromptDecoration[] = []
  for (const m of text.matchAll(MENTION)) {
    const start = m.index ?? 0
    const hash = start + 1 + (m[1] ?? '').length
    const end = hash + (m[2] ?? '').length
    out.push(
      // "@demo.ts" in bold blue on the chip background.
      { start, end: hash, bold: true, color: CHIP_PATH, backgroundColor: CHIP_BG },
      // A drawn-only space, so it reads "@demo.ts #L16-18".
      { start: hash, end: hash, virtualText: ' ', backgroundColor: CHIP_BG },
      // "#L16-18" lighter on the same background.
      { start: hash, end, color: CHIP_LINES, backgroundColor: CHIP_BG },
    )
  }

  return out
}

const relative = (root: string, file: string) =>
  file.startsWith(root + '/') ? file.slice(root.length + 1) : file

async function locate($: EngineInterface, text: string): Promise<Located | undefined> {
  const sel = selectionLines(text)
  if (sel.length === 0) return undefined
  const root = await $.session.root()

  const tryFile = async (file: string) => {
    try {
      const found = findLines(await $.fs.read(file), sel)

      return found && { file, ...found }
    } catch {
      return undefined
    }
  }

  // 1. Files this session touched, newest first.
  for (const file of await read($, recent)) {
    const hit = await tryFile(file)
    if (hit) return hit
  }

  // 2. The rest of the project: grep for the most distinctive selected line.
  const needle = sel.map(clean).sort((a, b) => b.length - a.length)[0]
  if (!needle) return undefined
  const searches: string[][] = [
    ['git', 'grep', '-l', '-I', '-F', '--untracked', '-e', needle],
    ['rg', '-l', '-F', '--max-count', '1', '-e', needle, '.'],
    ['grep', '-rlIF', '--exclude-dir=node_modules', '--exclude-dir=.git', '-e', needle, '.'],
  ]
  for (const argv of searches) {
    let out
    try {
      out = await $.process.run(argv, { cwd: root, timeoutMs: 10_000 })
    } catch {
      continue
    }
    if (out.exitCode > 1) continue
    const files = out.stdout.split('\n').filter(Boolean).slice(0, MAX_SEARCH_FILES)
    for (const f of files) {
      const hit = await tryFile(`${root}/${f.replace(/^\.\//, '')}`)
      if (hit) return hit
    }
    return undefined
  }

  return undefined
}

async function insertMention($: EngineInterface, text: string | undefined) {
  if (!text || !text.trim()) {
    return 'Select some code in the file pane (or transcript) first.'
  }
  const hit = await locate($, text)
  if (!hit) {
    return 'Could not find the selected text in any project file.'
  }
  const root = await $.session.root()
  const ref = mention(relative(root, hit.file), hit.start, hit.end)
  const filled = await $.prompt.fill({ text: ref, mode: 'insert', decorations: chipDecorations(ref) })
  if (!filled.isFilled) return `Could not add ${ref.trim()} to the prompt box.`

  return undefined
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'mention',
      description: 'Insert @file#Lstart-end for the code you selected',
      immediate: true,
    })

    return next(e)
  })

  // Remember the files Claude reads and edits.
  on('tool.call', async ($, e, next) => {
    const path = FILE_TOOLS.has(e.tool)
      ? ((e as { file_path?: string; notebook_path?: string }).file_path ??
        (e as { notebook_path?: string }).notebook_path)
      : undefined
    if (typeof path === 'string') {
      await update($, recent, list => [path, ...list.filter(p => p !== path)].slice(0, 30))
    }

    return next(e)
  })

  // /mention: uses what you last selected with the mouse.
  on('command.run', { command: 'mention' }, async $ => {
    const selected = await $.ui.selection()
    const problem = await insertMention($, selected?.text)
    if (problem) $.ui.toast(problem)

    return {}
  })

  // Desktop right-click menu: "Mention lines in prompt".
  on('ui.render', { component: 'ContextMenu' }, ($, e, next) => {
    const selected = e.props.selection?.text ?? e.props.code?.text
    if (!selected || !selected.trim()) return next(e)
    const { Button, Text } = $.ui.resolve(e)
    const press = async () => {
      const problem = await insertMention($, selected)
      if (problem) $.ui.toast(problem)
    }

    return (
      <Button key="mention-lines" onPress={press}>
        Mention lines in prompt <Text dimColor>@file#L…</Text>
      </Button>
    )
  })

  // Keep every @file#L… in the draft painted as a chip while you type around it.
  on('prompt.edit', async ($, e, next) => {
    const r = await next(e)
    const chips = chipDecorations(r.text)
    if (chips.length === 0) return r

    return { ...r, decorations: [...(r.decorations ?? []), ...chips] }
  })

  // Also accept the short form @file.ts#45-60 (without the L) when sending.
  on('prompt.mention', ($, e, next) => {
    const m = /#(\d+)(?:-(\d+))?$/.exec(e.mention)
    if (!m || e.offset !== undefined) return next(e)
    const start = Number(m[1])
    const end = m[2] ? Number(m[2]) : start
    if (end < start) return next(e)

    return next({ ...e, path: e.path.replace(/#\d+(?:-\d+)?$/, ''), offset: start, limit: end - start + 1 })
  })
}
