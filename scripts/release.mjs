// Publishes the version in SKILL.md. CI runs this on main after the tests pass.
//   vX.Y.Z  a fixed tag on the released commit, created once and never moved
//   latest  the tag the README installs from, moved only to the newest version
// Each step is skipped when it is already done, so a rerun completes a release
// that stopped halfway. `--check` only rejects a version that went down.
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { skillVersion } from "../skills/design-prototype/scripts/lib/workspace.mjs";

const POINTER = "refs/tags/latest";

/** @param {string} command @param {string[]} args */
function run(command, ...args) {
  const { status, stdout, stderr, error } = spawnSync(command, args, { encoding: "utf8" });
  return { ok: status === 0, status, out: (stdout ?? "").trim(), problem: `${command} ${args.join(" ")}\n${error?.message ?? stderr}`.trim() };
}

/** @param {string} command @param {string[]} args */
function must(command, ...args) {
  const result = run(command, ...args);
  if (!result.ok) throw new Error(result.problem);
  return result.out;
}

/** Below zero when a is older. Versions are plain X.Y.Z. */
export function compareVersions(/** @type {string} */ a, /** @type {string} */ b) {
  const [left, right] = [a, b].map((version) => version.split(".").map(Number));
  return left[0] - right[0] || left[1] - right[1] || left[2] - right[2];
}

/** The remote's tags and the commits they stand for. */
function remoteTags() {
  /** @type {Map<string, string>} */
  const tags = new Map();
  // For an annotated tag the commit follows on its own line, ending in ^{}.
  for (const line of must("git", "ls-remote", "--tags", "origin").split("\n").filter(Boolean)) {
    const [commit, ref] = line.split("\t");
    tags.set(ref.replace(/\^\{\}$/, ""), commit);
  }
  const versions = [...tags.keys()].flatMap((ref) => ref.match(/^refs\/tags\/v(\d+\.\d+\.\d+)$/)?.[1] ?? []).sort(compareVersions);
  return { tags, versions };
}

function release(/** @type {boolean} */ checkOnly) {
  const version = skillVersion("skills/design-prototype") ?? "";
  if (!/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(version)) throw new Error(`The version in SKILL.md must look like 1.2.3, not "${version}".`);
  const tag = `v${version}`;
  const head = must("git", "rev-parse", "HEAD");
  const { tags, versions } = remoteTags();
  const newest = versions.at(-1);

  if (newest && compareVersions(version, newest) < 0) {
    // A commit from before the newest release may finish late. One that already contains it went down.
    const contains = run("git", "merge-base", "--is-ancestor", tags.get(`refs/tags/v${newest}`) ?? "", head);
    if (contains.ok) throw new Error(`Version ${version} is lower than the latest release, ${newest}. Raise it in SKILL.md.`);
    if (contains.status !== 1) throw new Error(contains.problem);
  }
  if (checkOnly) return console.log(`Version ${version} is fine. Latest release: ${newest ?? "none"}.`);

  // An existing tag wins over the current commit: later merges with the same version release nothing.
  if (tags.has(`refs/tags/${tag}`)) console.log(`${tag} is already tagged.`);
  else {
    must("git", "push", "origin", `${head}:refs/tags/${tag}`);
    console.log(`Tagged ${head} as ${tag}.`);
  }

  // Read again: a newer version may have been released in the meantime.
  const now = remoteTags();
  const isNewest = now.versions.at(-1) === version;
  const existing = run("gh", "release", "view", tag, "--json", "url", "--jq", ".url");
  if (existing.ok) console.log(`Release exists: ${existing.out}`);
  else if (!existing.problem.includes("release not found")) throw new Error(existing.problem);
  else {
    const previous = now.versions[now.versions.indexOf(version) - 1];
    console.log(must("gh", "release", "create", tag, "--verify-tag", "--title", tag, "--generate-notes", ...(previous ? ["--notes-start-tag", `v${previous}`] : []), `--latest=${isNewest}`));
  }

  // Last, so nobody installs a release that is not complete.
  const commit = now.tags.get(`refs/tags/${tag}`);
  const pointer = now.tags.get(POINTER) ?? "";
  if (!isNewest) return console.log(`latest stays on v${now.versions.at(-1)}.`);
  if (pointer === commit) return console.log(`latest is already on ${tag}.`);
  // The lease refuses the move if another run changed the pointer since it was read.
  must("git", "push", `--force-with-lease=${POINTER}:${pointer}`, "origin", `${commit}:${POINTER}`);
  console.log(`latest now points to ${tag}.`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    release(process.argv.includes("--check"));
  } catch (error) {
    console.error(/** @type {Error} */ (error).message);
    process.exitCode = 1;
  }
}
