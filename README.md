<p align="center">
  <img src="assets/banner.svg" alt="better-cli: make your Claude Code terminals feel alive" width="100%">
</p>

<p align="center">
  <img src="assets/demo.gif" alt="Animated demo: a mascot per session, envelope between terminals, /sessions pane" width="760">
  <br><sub>Illustrative animation of the mascot, the envelope between two sessions and the <code>/sessions</code> pane. Not a screen recording.</sub>
</p>

<p align="center">
  <a href="LICENSE"><img alt="MIT" src="https://img.shields.io/badge/license-MIT-3fb950"></a>
  <img alt="Claude Code plugin" src="https://img.shields.io/badge/Claude%20Code-plugin-d97757">
  <img alt="status" src="https://img.shields.io/badge/status-v0.1%20experimental-d29922">
  <a href="https://github.com/zThorium/better-cli/stargazers"><img alt="stars" src="https://img.shields.io/github/stars/zThorium/better-cli?style=flat&color=a371f7"></a>
</p>

<h3 align="center">You run 5 Claude Code terminals. You can't tell which is which, which is done, or who is talking to whom.<br>This fixes that.</h3>

Two plugins for [Claude Code](https://claude.com/claude-code), built on its plugin API. No fork, no patches.

```text
 ▐▛███▜▌        ◐ ▰▰▱▱▱▱ 0:42 · 5 tools · $0.12 · ⎇ feat/login ● #85 CI corriendo
▝▜█████▛▘       ─────────────────────────────────────────────────────────────────
  ▘▘ ▝▝         ✎ Edit ✓     ▶ Bash ✓     ▶ Bash ⚠ rm -rf     ◈ Agent ◐
```

## session-mascot

A pixel mascot next to your prompt. It is **unique per session**, so you know which terminal is which at a glance.

| | |
|---|---|
| **A color per session** | `/rename Api` gives that session its own color. Two open sessions never share one. |
| **Alive while it thinks** | Blinks, walks and throws sparks while Claude works. |
| **Terminals talk, it shows** | One session messages another: the sender throws an envelope, the receiver gets it, jumps, and shows `!`. |
| **Remembers you** | `claude --resume` brings back the name and the color. |
| **Pick your own** | `/mascot-color blue` or `/mascot-color #ff8800` |
| **Share it** | `/mascot-card` saves a 1200×630 image of your mascot to `~/Downloads` (PNG on macOS, SVG elsewhere). Post it, put it in your profile. |

## better-cli

| Command | What you get |
|---|---|
| *(always on)* | **Live progress and cost** in the status line: `◐ ▰▰▱▱▱▱ 0:42 · 5 tools · $0.12` |
| *(always on)* | **Git and PR state** next to the prompt: branch, plus a colored icon for the PR. Green open, purple merged, red closed or conflicts, yellow CI running, gray draft. |
| *(always on)* | **Tool chips** under every tool call with an icon, a color, and ✓ ✘ ◐ status. `/chips off` to hide. |
| *(always on)* | **Risk alerts** (visual only) on `rm -rf`, `push --force`, `reset --hard`, `DROP TABLE`... |
| `/notify` | **Native notifications** when a long turn ends, a turn fails, or another session writes to you. Only when the terminal is in the background. |
| `/sessions` | **Every open session** in a side pane: color, name, branch, thinking or idle. Click to copy the resume command. |
| `/sessions` | Every open terminal grouped by project: state (thinking, idle, waiting for permission), branch with PR status, diff, and memory use per session. |
| `/timeline` | A saved history of the session: commits, tests, edited files, alerts, permissions, messages between sessions, branch and PR changes. Survives reloads and `--resume`. |
| `/bc-close` | Closes every better-cli pane. |
| Dock icons | Three clickable icons at the bottom left, beside the mascot: `▤` files, `◫` sessions, `≡` timeline. No commands to remember. |
| `/files` | A side pane with tabs: **Files** (what you attached and what Claude read, created or edited, color-coded by type), **Changes** (every modified file with its `+/−`), **Checks** (each CI check of your PR with its status). Click to copy a path or URL. |
| `/bc-lang en\|es` | Interface language. Follows your `LANG` by default (English or Spanish). |
| `/timeline` | The story of the session: prompts, edits, commits, tests, risky commands, per-turn cost. |

## Install

Inside Claude Code:

```text
/plugin install session-mascot --marketplace zThorium/better-cli
/plugin install better-cli --marketplace zThorium/better-cli
```

Or from a shell:

```bash
claude plugin marketplace add zThorium/better-cli
claude plugin install session-mascot@better-cli
claude plugin install better-cli@better-cli
```

Then open a new session. Remove them with `claude plugin uninstall`.

## Good to know

- **Terminal only.** The mascot needs fullscreen layout. The side panes need at least 110 columns.
- PR status needs the [GitHub CLI](https://cli.github.com) (`gh`) signed in. Without it you still get the branch.
- `better-cli` reads the mascot's name and color, so install both for the full effect.
- Everything stays on your machine. Shared state between your sessions lives in the plugin store, and notifications go through your own configured channel.
- **v0.1, experimental.** Built in a day. Expect rough edges, and please open an issue. PR lookups are cached for 5 minutes (`↻ Refresh` in `/files` forces one).

## Show your terminals

Run `/mascot-card`, then share the image with your color and name. Using it on a project? Add the badge to your README:

```markdown
[![terminals: better-cli](https://img.shields.io/badge/terminals-better--cli-ff5fa2)](https://github.com/zThorium/better-cli)
```

[![terminals: better-cli](https://img.shields.io/badge/terminals-better--cli-ff5fa2)](https://github.com/zThorium/better-cli)

## Roadmap

- [ ] Merge button with an explicit confirmation step
- [ ] "Waiting for permission" state in `/sessions`
- [ ] Per-project mascot themes and accessories
- [ ] Reviewer approval state on PRs
- [ ] Persist the timeline across `--resume`
- [ ] More languages

## How it works

Both are plain hook modules for the Claude Code plugin API (`ui.render`, `session.*`, `turn.*`, `tool.call`, `$.store`). Read [`better-cli/hooks/register.tsx`](better-cli/hooks/register.tsx) and [`session-mascot/hooks/register.tsx`](session-mascot/hooks/register.tsx): it is a few hundred lines each.

## Contributing

Ideas, bug reports and PRs are welcome. If this saved you from mixing up two terminals, a star helps others find it.

## License

[MIT](LICENSE)
