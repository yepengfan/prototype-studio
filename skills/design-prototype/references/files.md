# Files and safety

```
.prototypes/
  <id>/              one prototype (commit)
  reviews/<id>.json  the user's comments and your notes, append-only (commit)
  systems/<id>/      design system setup, and the user's choice of components (commit)
  runtime/           preview runtime, refreshed by the skill (commit)
  package.json       tooling and public design systems (commit, with its lock file)
                     (runtime/ and package.json: web and mobile only)
  node_modules/, .cache/   ignored by .prototypes/.gitignore
```

- The leading dot keeps the folder out of the project's own build: TypeScript's `include` globs and most tools skip dot folders. If a linter or test runner in the project still picks it up, tell the user; do not change their config yourself.
- After a fresh clone, any command that needs the packages installs them again.
- A prototype appears in the collection after its first passing `check`. If its files change after an approval, it goes back to waiting for review.
- `serve` runs in the background, prints the address, and reuses a server that is already running. `stop` ends it. Use `serve --foreground` if your environment kills background processes.
- The server listens on 127.0.0.1 only. Prototypes run on a second port, so their code cannot reach the review API. Writes from other origins, or without the token that only the page knows, and paths outside `.prototypes/` are refused.
- "Open the app" on the page can start one thing: the checked Mac app of a prototype in this collection, by its id, on the Mac where the server runs. It never happens by itself.
- SwiftUI keeps build files of the last three prototypes per platform in `~/Library`. iPhone prototypes add one simulator, about 5 GB, most of it Apple's own files; Mac prototypes add the apps for "Open the app", at most ten. `storage` shows the space, `storage --clean` removes them.
- If no browser is found, `check` prints the command that installs one. It downloads about 100 MB, so tell the user before running it.

## Version and updates

`proto.mjs --version` prints the installed version. When the user asks to update the skill, run `npx -y skills update design-prototype -y` from the project folder (add `-g` for a global install), then `serve` to restart the collection page. `.prototypes/` is not touched by the update itself; the next command refreshes `runtime/` and the pinned tooling in `package.json`.
