// The real `skills` CLI against a throwaway repository: git sends the documented
// GitHub address there, so the README commands run unchanged.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { INSTALL, UPDATE, documented } from "../documented.mjs";
import { makeReleaseRepo } from "../release-repo.mjs";

test("installs and updates follow releases, not main", (t) => {
  const repo = makeReleaseRepo(t);
  const home = path.join(repo.dir, "home");
  fs.mkdirSync(home);
  fs.writeFileSync(path.join(home, ".gitconfig"), `[url "file://${repo.remote}"]\n  insteadOf = https://github.com/yepengfan/prototype-studio.git\n`);
  const project = (/** @type {string} */ name) => {
    const cwd = path.join(repo.dir, name);
    fs.mkdirSync(cwd);
    return { cwd, home };
  };
  const installed = (/** @type {{ cwd: string }} */ { cwd }) => fs.readFileSync(path.join(cwd, ".claude/skills/design-prototype/marker.txt"), "utf8");

  repo.release(repo.merge("0.1.0", "release 0.1.0"));
  repo.merge("0.1.0", "unreleased");
  const [usual, pinned] = [project("usual"), project("pinned")];
  documented(INSTALL, usual);
  documented(INSTALL, { ...pinned, source: "yepengfan/prototype-studio#v0.1.0" });
  assert.equal(installed(usual), "release 0.1.0", "a new install ignores unreleased commits");
  assert.equal(installed(pinned), "release 0.1.0");
  documented(UPDATE, usual);
  assert.equal(installed(usual), "release 0.1.0", "an update ignores them too");

  repo.release(repo.merge("0.1.1", "release 0.1.1"));
  repo.merge("0.1.1", "unreleased again");
  documented(UPDATE, usual);
  documented(UPDATE, pinned);
  assert.equal(installed(usual), "release 0.1.1", "an update moves to the newest release");
  assert.equal(installed(pinned), "release 0.1.0", "a pinned install stays");
});
