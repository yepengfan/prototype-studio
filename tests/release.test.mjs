import assert from "node:assert/strict";
import { test } from "node:test";
import { compareVersions } from "../scripts/release.mjs";
import { makeReleaseRepo } from "./release-repo.mjs";

test("versions compare as numbers", () => {
  assert.deepEqual(["0.10.0", "1.0.0", "0.2.0", "0.2.11", "0.2.9"].sort(compareVersions), ["0.2.0", "0.2.9", "0.2.11", "0.10.0", "1.0.0"]);
});

test("a new version is tagged, released and becomes latest; the same version releases nothing", (t) => {
  const repo = makeReleaseRepo(t);
  const first = repo.merge("0.1.0", "first");
  assert.equal(repo.release(first).code, 0);
  const released = repo.state();
  assert.deepEqual(released.tags, { "v0.1.0": first, latest: first });
  assert.match(released.releases["v0.1.0"], /--verify-tag .*--generate-notes --latest=true/);

  const later = repo.merge("0.1.0", "no new version");
  for (const commit of [later, first]) {
    assert.equal(repo.release(commit).code, 0);
    assert.deepEqual(repo.state(), released);
  }

  const second = repo.merge("0.1.1", "second");
  assert.equal(repo.release(second).code, 0);
  assert.deepEqual(repo.state().tags, { "v0.1.0": first, "v0.1.1": second, latest: second });
  assert.match(repo.state().releases["v0.1.1"], /--notes-start-tag v0\.1\.0 /);
});

test("an older run never moves latest back", (t) => {
  const repo = makeReleaseRepo(t);
  const [first, second, third] = ["0.1.0", "0.1.1", "0.1.2"].map((version) => repo.merge(version, version));
  repo.release(first);
  repo.release(third);
  // The run for 0.1.1 finishes after 0.1.2: it still gets its release, but not the pointer.
  assert.equal(repo.release(second, { args: ["--check"] }).code, 0);
  assert.match(repo.release(second).out, /latest stays on v0\.1\.2/);
  const { tags, releases } = repo.state();
  assert.deepEqual(tags, { "v0.1.0": first, "v0.1.1": second, "v0.1.2": third, latest: third });
  assert.match(releases["v0.1.1"], /--notes-start-tag v0\.1\.0 --latest=false/);
  // Rerunning the first release changes nothing.
  assert.equal(repo.release(first).code, 0);
  assert.deepEqual(repo.state(), { tags, releases });
});

test("a rerun completes a release that stopped halfway", (t) => {
  const repo = makeReleaseRepo(t);
  const first = repo.merge("0.1.0", "first");
  repo.release(first);
  const second = repo.merge("0.1.1", "second");

  // Stopped after the tag: users stay on the complete release.
  assert.equal(repo.release(second, { ghDown: "create" }).code, 1);
  assert.deepEqual(repo.state().tags, { "v0.1.0": first, "v0.1.1": second, latest: first });
  assert.equal(repo.state().releases["v0.1.1"], undefined);
  // A failed lookup is not mistaken for a missing release.
  assert.match(repo.release(second, { ghDown: "view" }).out, /HTTP 502/);

  // The next merge, or a rerun, completes it on the tagged commit.
  const later = repo.merge("0.1.1", "later");
  assert.equal(repo.release(later).code, 0);
  assert.equal(repo.state().tags.latest, second);
  assert.ok(repo.state().releases["v0.1.1"]);

  // Stopped before the pointer moved.
  repo.git("push", "-q", "-f", "origin", `${first}:refs/tags/latest`);
  assert.equal(repo.release(second).code, 0);
  assert.equal(repo.state().tags.latest, second);
});

test("a version that goes down, or is not X.Y.Z, is rejected", (t) => {
  const repo = makeReleaseRepo(t);
  repo.release(repo.merge("0.2.0", "good"));
  const before = repo.state();
  const lower = repo.merge("0.1.9", "lower");
  for (const args of [["--check"], []]) {
    const { code, out } = repo.release(lower, { args });
    assert.equal(code, 1);
    assert.match(out, /0\.1\.9 is lower than the latest release, 0\.2\.0/);
  }
  assert.match(repo.release(repo.merge("0.3", "odd")).out, /must look like 1\.2\.3/);
  assert.deepEqual(repo.state(), before);
  assert.match(repo.release(repo.merge("0.2.1", "next"), { args: ["--check"] }).out, /0\.2\.1 is fine/);
  assert.deepEqual(repo.state(), before, "--check changes nothing");
});
