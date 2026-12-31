// Decides whether this CI run needs the Mac jobs. GitHub has few Macs, so a pull
// request uses them only when it is ready for review and changes something they
// test. When in doubt they run, and on main they always do.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { fileURLToPath } from "node:url";

/** Files that no Mac job reads. Everything else counts, also what is not known yet. */
const HARMLESS = [/^[^/]+\.md$/, /^docs\//];

/**
 * @param {string} eventName @param {any} event The event as GitHub sent it.
 * @param {() => string[]} changedFiles
 * @returns {{ run: boolean, reason: string }}
 */
export function macJobs(eventName, event, changedFiles) {
  if (eventName !== "pull_request") return { run: true, reason: "This is not a pull request, so everything runs." };
  if (event.pull_request.draft === true) return { run: false, reason: "The pull request is a draft. They start when it is marked ready for review." };
  const files = changedFiles();
  if (files.length && files.every((file) => HARMLESS.some((pattern) => pattern.test(file)))) return { run: false, reason: "The pull request changes only documentation, which they do not test." };
  return { run: true, reason: "The pull request is ready for review and changes more than documentation." };
}

/** GitHub checks out a merge of the pull request; its first parent is the target branch. */
export function changedInMerge(cwd = process.cwd()) {
  // Without renames, so that a file moved into docs/ also counts where it was.
  return execFileSync("git", ["diff", "--name-only", "--no-renames", "-z", "HEAD^1", "HEAD"], { cwd, encoding: "utf8" }).split("\0").filter(Boolean);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const event = JSON.parse(fs.readFileSync(process.env.GITHUB_EVENT_PATH ?? "", "utf8"));
  const { run, reason } = macJobs(process.env.GITHUB_EVENT_NAME ?? "", event, changedInMerge);
  const title = run ? "Mac jobs run" : "Mac jobs skipped";
  fs.appendFileSync(process.env.GITHUB_OUTPUT ?? "", `run=${run}\n`);
  fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY ?? "", `**${title}.** ${reason}\n`);
  console.log(`::notice title=${title}::${reason}`);
}
