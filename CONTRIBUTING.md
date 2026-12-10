# Contributing

Thanks for helping. This is a small, friendly project.

## Quick start

```bash
git clone https://github.com/zThorium/better-cli
cd better-cli
claude --plugin-dir ./better-cli --plugin-dir ./session-mascot
```

Edit `better-cli/hooks/register.tsx` or `session-mascot/hooks/register.tsx`, then run `/reload-plugins` inside Claude Code.

## Before opening a PR

```bash
claude plugin validate .
(cd better-cli && claude plugin test .)
```

- Keep logic that can be tested in `better-cli/hooks/logic.ts` and add a test in `logic.test.ts`.
- User-facing text goes in the `TEXT` dictionary (English and Spanish).
- A hook that only observes must never break the user's tool call: wrap side effects in `safe(...)`.
- Plugin API reference: the `plugin-authoring` skill that ships with Claude Code.

## Good first issues

- A new mascot color or accessory
- A new language in `TEXT`
- A new file extension color in `EXT_COLORS`
- A new risky-command pattern in `logic.ts` (with a test)
