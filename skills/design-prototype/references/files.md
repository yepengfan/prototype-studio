# Files and safety

```
.prototypes/
  <id>/              one prototype (commit)
  reviews/<id>.json  the user's comments and questions, your notes and answers, append-only (commit)
  components.json    which new components are in the project, written by handover (commit)
  systems/<id>/      design system setup, and the user's choice of components (commit)
  runtime/           preview runtime, refreshed by the skill (commit)
  package.json       tooling and public design systems (commit, with its lock file)
                     (runtime/ and package.json: web and mobile only)
  node_modules/, .cache/   ignored by .prototypes/.gitignore
```

- "(commit)" marks what belongs in the repository, so that everybody sees the same prototypes and decisions. The skill never commits. Do it the way the project handles its other files, or leave it to the user.
- The leading dot keeps the folder out of the project's own build: TypeScript's `include` globs and most tools skip dot folders. If a linter or test runner in the project still picks it up, tell the user; do not change their config yourself.
- After a fresh clone, any command that needs the packages installs them again.
- A prototype appears in the collection after its first passing `check`. If its files change after an approval, it goes back to waiting for review.
- `serve` runs in the background, prints the address, and reuses a server that is already running. `stop` ends it. Use `serve --foreground` if your environment kills background processes.
- The server listens on 127.0.0.1 only. Prototypes run on a second port, so their code cannot reach the review API. Writes from other origins, or without the token that only the page knows, and paths outside `.prototypes/` are refused.
- Questions follow the same rules as reviews: same origin and token, at most 5000 characters each, always shown as text. Answers cannot be written from the page, only with `answer`.
- `wait` watches the review files, not the server, so it survives a restart of the server. There is one per project; a new one ends the old one. It ends on `stop`, after 110 minutes (`--minutes` changes that), and when the program that started it is gone. The server never starts an agent, and nothing leaves this machine.
- `.cache/waiting.json` exists while an agent waits, and `.cache/told.json` lists what one was handed. The page's "Your agent has been told" comes from these. Losing them only means that something is reported again.
- "Open the app" on the page can start one thing: the checked app of an iPhone or Mac prototype in this collection, by its id, on the Mac where the server runs. It never happens by itself.
- SwiftUI keeps build files of the last three prototypes per platform in `~/Library`. iPhone prototypes add one simulator, about 5 GB, most of it Apple's own files, and one more for each further size in `sizes`. "Open the app" adds one simulator for iPhone prototypes, made the first time somebody uses it, 1 to 4 GB, and keeps the apps of the last ten prototypes per platform, about a megabyte each. `storage` shows the space. `storage --clean` removes only what belongs to this project; the simulators and the files of other projects go only with `--shared`.
- A simulator is only used, changed or deleted if the skill made it: it carries a mark in its own folder. One with the same name and no mark is left alone, and `check` says what to do. `PROTO_SIMULATOR_NAME` sets another name; see [swiftui.md](swiftui.md#storage).
- If no browser is found, `check` prints the command that installs one. It downloads about 100 MB, so tell the user before running it.

## Version and updates

`proto.mjs --version` prints the installed version. When the user asks to update the skill, run `npx -y skills update design-prototype -y` from the project folder (add `-g` for a global install), then `serve` to restart the collection page. `.prototypes/` is not touched by the update itself; the next command refreshes `runtime/` and the pinned tooling in `package.json`.
