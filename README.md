# terminal-mushroom

[![Maintainer status](https://www.getmushroom.app/badge/qubit999/terminal-mushroom.svg)](https://www.getmushroom.app/badge)

Your coding agent doesn't need you watching it type. When a Claude Code or Codex turn has been running for five minutes, a mushroom shows up in the terminal, once per turn:

![The mushroom in Claude Code](screenshot.png)

Free, MIT licensed, one file, no dependencies.

## Install

```bash
npx terminal-mushroom install
```

It adds itself to every tool it finds (`~/.claude` and `~/.codex`). To pick one, add `--claude` or `--codex`. Needs Node 18 or later.

**Codex:** the next time Codex starts it asks you to review the new hooks. Trust them, or the mushroom stays quiet there. That review is Codex's own safety check, and a good one.

See it without waiting five minutes:

```bash
npx terminal-mushroom preview
```

Both tools show it in colour. With `NO_COLOR` set you get a shaded text version.

## How it works

Three hooks, the same in both tools:

- **UserPromptSubmit** notes when the turn started.
- **PostToolUse** checks the clock after each tool call. Past five minutes, it shows the mushroom (once per turn).
- **Stop** clears the clock when the turn ends.

The mushroom is a hook `systemMessage`: a note both tools show to you, not context they add for the agent, so it doesn't steer the work.

It copies itself to `~/.terminal-mushroom/` so the hooks keep working after npx clears its cache. The agents hand every hook the event as JSON; it keeps only the session id, the turn id and the event name, and stores one start time per session. It never touches the network.

## Change the five minutes

Set `TERMINAL_MUSHROOM_MINUTES` in the environment your agent runs in, for example in your shell profile:

```bash
export TERMINAL_MUSHROOM_MINUTES=10
```

## Uninstall

```bash
npx terminal-mushroom uninstall
```

It removes only the entries it added (it finds them by a flag in the command, not by position), then deletes `~/.terminal-mushroom/`. Install keeps a copy of each file it edits as `*.terminal-mushroom.bak`. If nothing else in the file changed since then, uninstall puts that copy back, byte for byte. If something did change, it removes just its own entries and leaves the copy beside the file, in case you want it.

## Good to know

- The mushroom can only speak between tool calls. A single ten-minute test run shows it when the run finishes.
- If you move or reinstall Node, run `install` again so the hooks point at the new one.
- Tested on macOS with Claude Code 2.1.334 and Codex 0.166. Linux should behave the same. Windows is untested.

## License

MIT

---

The desktop one has pixels. [getmushroom.app](https://getmushroom.app)
