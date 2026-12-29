# prototype-studio

An agent skill that turns a short description into a clickable, multi-page prototype built from a **real** design system, and collects every prototype in a local page where you approve it or ask for changes.

![The collection page with three prototypes](docs/collection.png)

- **Your agent writes the pages.** The skill gives it the workflow, the actual component list and a checker that rejects components that do not exist.
- **Web and mobile.** shadcn/ui, React Native Paper, most typed npm libraries, or the components already in your project. SwiftUI and Compose are not supported yet.
- **Separate from your code.** Everything lives in `.prototypes/`; nothing else in the project is touched.

## Try it

Needs Node 22.13 or newer.

```sh
git clone https://github.com/yepengfan/prototype-studio && cd prototype-studio
npm run example
```

This prepares a sample shop with three prototypes, checks each one in a browser and prints the address of the collection. If it reports that no browser was found, run the command it prints and start again. To stop the server: `cd examples/shop && node ../../skills/design-prototype/scripts/proto.mjs stop`.

## Install into a project

From the project folder:

```sh
npx skills add yepengfan/prototype-studio
```

Or copy the folder by hand to where your agent looks for skills:

| Agent | Folder |
|---|---|
| Claude Code | `.claude/skills/design-prototype` |
| Codex and others that read `.agents` | `.agents/skills/design-prototype` |

The same folders in your home directory make it available in every project. For any other agent, point it at `skills/design-prototype/SKILL.md`.

Then ask for something: *"Prototype a flow where support finds an order and refunds it. Web, shadcn."* When you have left comments in the page, tell the agent to handle them.

## Develop

```sh
npm ci
npm run lint && npm run typecheck && npm test
npm run test:e2e      # real installs and a real browser
```

The skill is in `skills/design-prototype`. Scripts are plain JavaScript with JSDoc types and no build step; core code reaches the browser only through the runner interface in `scripts/runners/index.mjs`, which is where another platform would plug in. The end-to-end test needs the browser from `npx playwright-core install --only-shell chromium`. Set `PROTO_E2E_DIR` to reuse its project and `PROTO_E2E_SHOTS` to an existing folder to collect screenshots.
