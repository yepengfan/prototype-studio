// A throwaway repository with its own remote, and a stand-in for `gh` that keeps
// releases as files. The release script and git itself are the real ones.
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repo = fileURLToPath(new URL("../", import.meta.url));
const SKILL = "skills/design-prototype";
const FAKE_GH = `#!/usr/bin/env node
const fs = require("node:fs");
const [, action, tag, ...rest] = process.argv.slice(2);
const file = process.env.FAKE_RELEASES + "/" + tag;
if (process.env.FAKE_GH_DOWN === action) { console.error("HTTP 502"); process.exit(1); }
if (action === "view") {
  if (!fs.existsSync(file)) { console.error("release not found"); process.exit(1); }
  console.log("https://example.test/" + tag);
} else {
  if (fs.existsSync(file)) { console.error("already exists"); process.exit(1); }
  fs.writeFileSync(file, rest.join(" "));
}
`;

export function makeReleaseRepo(/** @type {import("node:test").TestContext} */ t) {
  const dir = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), "proto-release-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const [work, remote, bin, releases] = ["work", "remote.git", "bin", "releases"].map((name) => path.join(dir, name));
  for (const folder of [work, bin, releases]) fs.mkdirSync(folder);
  fs.writeFileSync(path.join(bin, "gh"), FAKE_GH, { mode: 0o755 });
  const identity = { GIT_AUTHOR_NAME: "test", GIT_AUTHOR_EMAIL: "test@localhost", GIT_COMMITTER_NAME: "test", GIT_COMMITTER_EMAIL: "test@localhost" };
  const env = { ...process.env, ...identity, PATH: `${bin}${path.delimiter}${process.env.PATH}`, FAKE_RELEASES: releases };
  const git = (/** @type {string[]} */ ...args) => execFileSync("git", args, { cwd: work, env, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();

  git("init", "-q", "-b", "main");
  git("init", "-q", "--bare", "-b", "main", remote);
  git("remote", "add", "origin", remote);
  fs.cpSync(path.join(repo, SKILL), path.join(work, SKILL), { recursive: true });

  return {
    dir,
    remote,
    git,
    /** Commit a version to main, with text that shows which commit was installed. */
    merge(/** @type {string} */ version, /** @type {string} */ marker) {
      const file = path.join(work, SKILL, "SKILL.md");
      fs.writeFileSync(file, fs.readFileSync(file, "utf8").replace(/^ {2}version: .*$/m, `  version: "${version}"`));
      fs.writeFileSync(path.join(work, SKILL, "marker.txt"), marker);
      git("add", "-A");
      git("commit", "-q", "-m", marker);
      git("push", "-q", "origin", "main");
      return git("rev-parse", "HEAD");
    },
    /** Run the release script as CI does for one commit of main. */
    release(/** @type {string} */ commit, /** @type {{ args?: string[], ghDown?: string }} */ { args = [], ghDown = "" } = {}) {
      git("checkout", "-q", commit);
      const { status, stdout, stderr } = spawnSync(process.execPath, [path.join(repo, "scripts/release.mjs"), ...args], { cwd: work, env: { ...env, FAKE_GH_DOWN: ghDown }, encoding: "utf8" });
      git("checkout", "-q", "main");
      return { code: status, out: stdout + stderr };
    },
    /** What the remote and GitHub hold now. */
    state() {
      const tags = Object.fromEntries(git("ls-remote", "--tags", "origin").split("\n").filter(Boolean).map((line) => line.split("\t").reverse()).map(([ref, commit]) => [ref.slice(10), commit]));
      return { tags, releases: Object.fromEntries(fs.readdirSync(releases).sort().map((tag) => [tag, fs.readFileSync(path.join(releases, tag), "utf8")])) };
    },
  };
}
