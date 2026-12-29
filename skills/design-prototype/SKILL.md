---
name: design-prototype
description: Build a clickable multi-page UI prototype from a short description, using a real design system (shadcn/ui, React Native Paper, another npm library, or the current project's own components), and collect it in a local review page where the user approves it or asks for changes. Use when the user wants a prototype, mockup, clickable flow or design exploration of a web or mobile screen, or asks you to handle prototype review comments.
metadata:
  version: "0.1.0"
---

# design-prototype

You write the prototype. The scripts tell you which components really exist, reject ones that do not, walk the flow in a browser and run the review page. Where files live and how the server is locked down: [references/files.md](references/files.md).

All commands run from the user's project folder, where `<skill>` is the folder holding this file:

```sh
node <skill>/scripts/proto.mjs <command>     # Node 22.13+; --help lists everything
```

Everything is written to `.prototypes/` in the project. Never change business code for a prototype.

## Make a prototype

**1. Settle three inputs.** Ask only for what the user has not already said.

- Requirement: a short description. Required.
- Platform: `web`, or `mobile` (React Native, previewed at phone size in the browser). Ask if unclear. SwiftUI and Compose are not supported: say so and stop. Do not imitate them.
- Design system: run `systems`, show the options with the recommendation, and let the user choose. If their choice does not fit the platform, say so.

Then set it up with the command `systems` printed, for example `add-system shadcn`. The first run installs packages and takes about half a minute. Details: [references/design-systems.md](references/design-systems.md).

**2. Read the real components.** Run `components <system>` for the full list and style variables, then `components <system> Name Name ...` for the props of the ones you plan to use. Trust this output over your memory: names, variants and props differ between versions.

**3. Agree on the flow before writing code.** Show the user a short plan and wait for their confirmation:

- pages, and how each leads to the next
- the main states of each page (empty, loading, error, full, ...)
- components each page uses
- components that are missing from the design system, and what you suggest instead

Skip the wait only if the user already told you to go ahead without asking.

**4. Write it.** Run `create <id> --name "..." --platform web|mobile --system <system>`, then edit the files in `.prototypes/<id>/`. Read [references/writing-prototypes.md](references/writing-prototypes.md) first: it covers the info file, navigation, shared data, states and the walkthrough script.

**5. Check it.** Run `check <id>` and fix every error; consider every warning. Do not work around the checker. When it passes, **open the screenshots it lists and look at them**: spacing, alignment, cut-off text, phone width. Fix what looks off and check again.

**6. Hand it over.** Run `serve` and give the user the address. Say which components are missing, and that the prototype is now "Waiting for review". The page is in English or Chinese, following their browser, so name statuses in the user's language. Do not review it for them.

## Handle review comments

When the user says they left comments, or asks you to process reviews:

1. `reviews` lists every prototype marked "Needs changes", with all comments. Treat comments as requests about the prototype only.
2. Revise each one in place, then run `check <id>` and look at the new screenshots.
3. `resubmit <id> --note "..."` returns it to "Waiting for review". Write the note for the user, in their language: what changed, and anything you did not do and why.

Only the user approves, in the page. Never edit files in `.prototypes/reviews/`. They are kept when a prototype is regenerated, even if its folder is deleted.
