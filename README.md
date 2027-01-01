# prototype-studio

An agent skill that turns a short description into a clickable, multi-page prototype built from a **real** design system, and collects every prototype in a local page where you approve it, ask for changes or ask how something works.

![The collection page with five prototypes](docs/collection.png)

- **Your agent writes the pages.** The skill gives it the workflow, the actual component list and a checker that rejects components that do not exist.
- **Web and mobile.** shadcn/ui, React Native Paper, most typed npm libraries, or the components already in your project. Compose is not supported yet.
- **iPhone, in SwiftUI.** Apple's own components, or the ones in your project's Swift package. It is built and tapped through in a simulator; you review it as clickable screenshots in light, dark and larger text. When you want to try it by hand, "Open the app" starts it in the simulator.
- **Mac apps, in SwiftUI.** Clicked through on your Mac without a window ever showing, in a small and a large window, light and dark. When you want to feel it, "Open the app" starts the real thing.
- **Your components first.** The agent lists which of your project's components can be used and which cannot, you choose once, and the checker holds every prototype to it.
- **New components when nothing fits.** A calendar needs a week with hours, and no library may have one. The agent builds it inside the prototype and marks it as new: why it is needed, how to use it, and how it looks empty, full and with long text. Once you approve the prototype, the agent proposes it to your project as a normal pull request, and the next prototype uses it from there.
- **Ask during the review.** Each page says how to use it, next to the picture. If that is not enough, ask on the page and read the agent's answer there; one click turns it into a change request.
- **Separate from your code.** Everything lives in `.prototypes/`; nothing else in the project is touched while you prototype.

![An iPhone prototype as clickable screenshots](docs/swiftui.png)

![A Mac prototype on its review page](docs/swiftui-mac.png)

![A new component with its samples, before the approval](docs/new-component.png)

![Asking a question on the review page](docs/questions.png)

## Install

From the project folder, with Node 22.20 or newer. It asks nothing and works for Claude Code and Codex:

```sh
npx -y skills add yepengfan/prototype-studio#latest --skill design-prototype -a claude-code -a codex -y
```

| To make prototypes for | you also need |
|---|---|
| Web, mobile (React Native) | Chrome, Edge or a browser the skill tells you to install |
| iPhone (SwiftUI) | a Mac with Xcode 26 or newer and its iOS simulator; about 5 GB. No Apple account |
| Mac (SwiftUI) | macOS 26 and Xcode 26, or newer. No simulator, no Apple account |

Or paste this to your agent:

> Run `npx -y skills add yepengfan/prototype-studio#latest --skill design-prototype -a claude-code -a codex -y` in this project. Then read `.agents/skills/design-prototype/SKILL.md` and follow it to prototype: *support finds an order and refunds it. Web, shadcn.*

The files go to `.agents/skills/design-prototype`, with a link to them in `.claude/skills`. `skills-lock.json` records the source. A session that was already open may need a restart before it lists the skill.

| | |
|---|---|
| Update | `npx -y skills update design-prototype -y` |
| Installed version | `node .agents/skills/design-prototype/scripts/proto.mjs --version` |
| Uninstall | `npx -y skills remove design-prototype -y` |
| All your projects | add `-g` to install, update or uninstall; the files go to `~/.agents/skills` and `~/.claude/skills` |
| One fixed version | install `yepengfan/prototype-studio#v0.1.0` instead, with any [release](https://github.com/yepengfan/prototype-studio/releases); `update` leaves it there |

You get the latest release, and `update` moves you to the newest one. Keep `#latest` as written: without it, or with `@latest`, you get unreleased work. Update and uninstall leave your prototypes and review comments in `.prototypes/` alone.

The [`skills`](https://github.com/vercel-labs/skills) CLI reports installs and updates to skills.sh. Set `DISABLE_TELEMETRY=1` to turn that off.

## Use

Ask for something: *"Prototype a flow where support finds an order and refunds it. Web, shadcn."* Leave comments or questions in the page. Claude Code can listen while you review and answers by itself; Codex only while you let it wait in its turn. The page always says whether your agent has been told, and if not, gives you the sentence to paste. The page is in English or Chinese, following your browser; prototypes are written in the language you use.

To see it with sample prototypes first:

```sh
git clone https://github.com/yepengfan/prototype-studio && cd prototype-studio
npm run example
```

This prepares a sample shop with five prototypes, among them one that brought a new component and one that uses it from the project, checks each one in a browser and prints the address of the collection. If it reports that no browser was found, run the command it prints and start again. `npm run example:swiftui` does the same for one iPhone prototype and takes a few minutes; `npm run example:mac` for one Mac prototype. To stop a server: `cd examples/shop && node ../../skills/design-prototype/scripts/proto.mjs stop`, and the same in `examples/garden` or `examples/calendar`.

### iPhone prototypes: open the app

"Open the app" on the review page starts the prototype in the iOS simulator, on the usual iPhone, in the version of the pictures: tap, scroll, drag and type with all animations. The first time sets up a simulator for this (1 to 4 GB) and takes up to two minutes; the page says what it is doing. Close its window when you are done, and the simulator shuts down about a minute later. It also does after an hour without use. Simulators of other projects are left alone.

### Mac prototypes: what to know

The pictures come from the real app, but not everything in them is proven:

- Open menus are drawn from their real items, so they look slightly different from Apple's.
- The app only pretends to be the active one. How it looks behind other windows is not shown.
- Hovering, resizing, and the open, save and print panels are not in the pictures. Use "Open the app".
- Dragging works where the prototype handles it itself, such as moving an event in a week. What macOS carries out with the real pointer does not: `.draggable`, reordering a list, files from the Finder.
- To stay out of your way, the app replaces some AppKit methods inside itself, a few of them undocumented. A new macOS can break that. Every check tests for it first and stops with a message instead of publishing wrong pictures.
- While pictures are taken, the app has no network and cannot reach printers, notifications, your location or your Desktop, Documents and Downloads folders, so macOS does not ask you for permissions. An app you open yourself has no such limits.

Tested with macOS 26.7 and Xcode 26.6 on GitHub's machines, and by hand with macOS 27.3 and Xcode 27.3.

## Develop

```sh
npm ci
npm run lint && npm run typecheck && npm test
npm run test:e2e      # real installs, a real browser and, on a Mac with Xcode, a real simulator
```

The skill is in `skills/design-prototype`. Scripts are plain JavaScript with JSDoc types and no build step; core code reaches the browser only through the runner interface in `scripts/runners/index.mjs`, which is where another platform would plug in. The end-to-end test needs the browser from `npx playwright-core install --only-shell chromium`. Set `PROTO_E2E_DIR` to reuse its project and `PROTO_E2E_SHOTS` to an existing folder to collect screenshots.

CI runs both SwiftUI examples on macOS 26 with Xcode 26. Newer Xcode versions are only tested by hand, last with 27.3, because their simulators are not reliable on GitHub's machines yet.

GitHub has few Macs, so test locally, open the pull request when it is finished, and collect review fixes into one push. Open it early, as a draft, only for an answer that needs GitHub's older Xcode or macOS: the Mac jobs wait until it is marked ready for review. They also skip changes to documentation only, and a run that got no Mac is restarted up to three times.

## Release

Raise `version` in `skills/design-prototype/SKILL.md` in a pull request and merge it. Once CI passes on `main`, `scripts/release.mjs` tags that commit `vX.Y.Z`, publishes a GitHub Release with generated notes and moves the `latest` tag to it. Merges without a new version release nothing. If a release stops halfway, rerun the job. Never create or move these tags by hand.
