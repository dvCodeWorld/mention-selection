# mention-selection

A Claude Code mod that works like a "Cmd+L" for the Claude desktop app. Select code in the file pane, and it puts a mention such as `@src/billing.ts#L45-60` into the prompt box at your cursor. When you send, Claude reads exactly those lines.

Read the write-up: [Cmd+L for Claude Desktop](https://dvcodeworld.github.io/mention-selection/)

## Install

In a Claude Code session, type:

```
/plugin install mention-selection --marketplace dvCodeWorld/mention-selection
```

Answer `y` to add the marketplace, then pick a scope.

## Use

1. Open a file in the desktop app's file pane and select some lines.
2. Right-click and choose **Mention lines in prompt**, or type `/mention`.
3. The prompt box gets `@path/to/file.ts#L45-60`, shown as a chip, and you keep typing.

You can also type a mention yourself. Both `@file.ts#L45-60` and the short `@file.ts#45-60` work.

## How it finds the lines

The app gives a mod only the selected text, not the file or the line numbers. So the mod looks for that text: first in files Claude has read or edited in this session, newest first, then in the rest of the project with `git grep`, `rg` or `grep`. A selection that starts or ends partway through a line still matches. If the same code appears more than once, the first match in the most recently used file wins.

## Limits

- There is no real Cmd+L key: mods cannot add keyboard shortcuts to the desktop app.
- `/mention` reads your last mouse selection, and in some app versions it sees none. If it does nothing, use the right-click item instead.
- The chip is paint only. The prompt holds plain text, and you delete it like any other text.

## Develop

```
claude plugin validate .
claude plugin test .
```

## License

MIT
