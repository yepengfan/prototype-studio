# Files and safety

```
.prototypes/
  <id>/              one prototype (commit)
  reviews/<id>.json  the user's comments and your notes, append-only (commit)
  systems/<id>/      design system setup (commit)
  runtime/           preview runtime, refreshed by the skill (commit)
  package.json       tooling and public design systems (commit, with its lock file)
  node_modules/, .cache/   ignored by .prototypes/.gitignore
```

- The leading dot keeps the folder out of the project's own build: TypeScript's `include` globs and most tools skip dot folders. If a linter or test runner in the project still picks it up, tell the user; do not change their config yourself.
- After a fresh clone, any command that needs the packages installs them again.
- A prototype appears in the collection after its first passing `check`. If its files change after an approval, it goes back to waiting for review.
- `serve` runs in the background, prints the address, and reuses a server that is already running. `stop` ends it. Use `serve --foreground` if your environment kills background processes.
- The server listens on 127.0.0.1 only. Prototypes run on a second port, so their code cannot reach the review API. Writes from other origins and paths outside `.prototypes/` are refused.
- If no browser is found, `check` prints the command that installs one. It downloads about 100 MB, so tell the user before running it.

## Version and updates

`proto.mjs --version` prints the installed version. When the user asks to update the skill, run `npx -y skills update design-prototype -y` from the project folder (add `-g` for a global install), then `serve` to restart the collection page. `.prototypes/` is not touched by the update itself; the next command refreshes `runtime/` and the pinned tooling in `package.json`.
