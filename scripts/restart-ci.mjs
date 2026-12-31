// Restarts a CI run in which GitHub had no machine for a job. Started by
// .github/workflows/restart.yml, always from main, after a run of CI has ended.
import fs from "node:fs";
import { fileURLToPath } from "node:url";

const RESTARTS = 3;

/** GitHub gave up looking for a machine: the job ended, but nothing ever ran it. */
const gotNoMachine = (/** @type {any} */ job) => job.conclusion === "cancelled" && !job.runner_id && job.steps.length === 0;

/**
 * @param {any} run @param {any[]} jobs The jobs of its last attempt.
 * @param {any[]} runs The newest runs of the same branch and event.
 * @returns {{ restart: boolean, reason: string }}
 */
export function decide(run, jobs, runs) {
  const no = (/** @type {string} */ reason) => ({ restart: false, reason });
  if (run.status !== "completed") return no("The run is already going again.");
  // After a newer push, or when somebody stops the run, its waiting jobs look the same as
  // jobs without a machine. Only the run itself tells: it is "cancelled" and not a "failure".
  if (run.conclusion !== "failure") return no(`The run ended as ${run.conclusion}, not as a failure.`);
  const bad = jobs.filter((job) => job.conclusion !== "success" && job.conclusion !== "skipped");
  const waiting = bad.filter(gotNoMachine);
  if (!waiting.length) return no("Every job that failed had a machine.");
  // GitHub restarts all failed jobs together, and a failed test must stay failed.
  if (waiting.length < bad.length) return no("Another job failed on its own, so a restart cannot make this run pass.");
  if (run.run_attempt > RESTARTS) return no(`The run was already restarted ${RESTARTS} times.`);
  if (run.event === "pull_request") {
    // Restarting an old run would cancel the newer one of the same pull request.
    if (runs.some((other) => other.id > run.id && other.head_repository?.id === run.head_repository?.id)) return no("A newer run has replaced this one.");
    // GitHub lists only open pull requests here, and none from forks.
    if (run.head_repository?.id === run.repository.id && !run.pull_requests.length) return no("The pull request is closed.");
  }
  return { restart: true, reason: `GitHub had no machine for ${waiting.length} job(s). Restart ${run.run_attempt} of ${RESTARTS}.` };
}

/** @param {string} route @param {string} [method] */
async function api(route, method = "GET") {
  const response = await fetch(`${process.env.GITHUB_API_URL}/repos/${process.env.GITHUB_REPOSITORY}/actions/${route}`, {
    method,
    headers: { Authorization: `Bearer ${process.env.GH_TOKEN}`, Accept: "application/vnd.github+json" },
    signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) throw new Error(`${method} ${route}: HTTP ${response.status} ${await response.text()}`);
  return method === "GET" ? response.json() : undefined;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { id, workflow_id } = JSON.parse(fs.readFileSync(process.env.GITHUB_EVENT_PATH ?? "", "utf8")).workflow_run;
  const run = await api(`runs/${id}`);
  const { jobs } = await api(`runs/${id}/jobs?per_page=100`);
  const { workflow_runs } = await api(`workflows/${workflow_id}/runs?per_page=20&${new URLSearchParams({ event: run.event, branch: run.head_branch })}`);
  const { restart, reason } = decide(run, jobs, workflow_runs);
  if (restart) await api(`runs/${id}/rerun-failed-jobs`, "POST");
  const title = restart ? "CI restarted" : "CI not restarted";
  fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY ?? "", `**${title}.** ${reason} [The run](${run.html_url})\n`);
  console.log(`::notice title=${title}::${reason} ${run.html_url}`);
}
