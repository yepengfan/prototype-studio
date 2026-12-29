# prototype-studio

An agent skill that turns a short description into a clickable, multi-page prototype built from a **real** design system, and collects every prototype in a local page where you approve it or ask for changes.

![The collection page with three prototypes](docs/collection.png)

- **Your agent writes the pages.** The skill gives it the workflow, the actual component list and a checker that rejects components that do not exist.
- **Web and mobile.** shadcn/ui, React Native Paper, most typed npm libraries, or the components already in your project. SwiftUI and Compose are not supported yet.
- **Separate from your code.** Everything lives in `.prototypes/`; nothing else in the project is touched.

## Install

From the project folder, with Node 22.20 or newer. It asks nothing and works for Claude Code and Codex:

```sh
npx -y skills add yepengfan/prototype-studio#latest --skill design-prototype -a claude-code -a codex -y
```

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

Ask for something: *"Prototype a flow where support finds an order and refunds it. Web, shadcn."* When you have left comments in the page, tell the agent to handle them. The page is in English or Chinese, following your browser; prototypes are written in the language you use.

To see it with sample prototypes first:

```sh
git clone https://github.com/yepengfan/prototype-studio && cd prototype-studio
npm run example
```

This prepares a sample shop with three prototypes, checks each one in a browser and prints the address of the collection. If it reports that no browser was found, run the command it prints and start again. To stop the server: `cd examples/shop && node ../../skills/design-prototype/scripts/proto.mjs stop`.

## Develop

```sh
npm ci
npm run lint && npm run typecheck && npm test
npm run test:e2e      # real installs and a real browser
```

The skill is in `skills/design-prototype`. Scripts are plain JavaScript with JSDoc types and no build step; core code reaches the browser only through the runner interface in `scripts/runners/index.mjs`, which is where another platform would plug in. The end-to-end test needs the browser from `npx playwright-core install --only-shell chromium`. Set `PROTO_E2E_DIR` to reuse its project and `PROTO_E2E_SHOTS` to an existing folder to collect screenshots.

## Release

Raise `version` in `skills/design-prototype/SKILL.md` in a pull request and merge it. Once CI passes on `main`, `scripts/release.mjs` tags that commit `vX.Y.Z`, publishes a GitHub Release with generated notes and moves the `latest` tag to it. Merges without a new version release nothing. If a release stops halfway, rerun the job. Never create or move these tags by hand.
