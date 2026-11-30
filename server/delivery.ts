import { execFile } from "node:child_process";
import { promises as fs } from "node:fs";
import path from "node:path";
import { config, paths } from "./config.js";
import type { Annotation, AnnotationBatch, Project } from "./contracts.js";
import { StudioError } from "./errors.js";

export type DeliveryResult = AnnotationBatch["delivery"];

export type AgentInvocation = {
  program: string;
  args: string[];
  stdin?: string;
  env?: NodeJS.ProcessEnv;
};

const agyPrintFlags = new Set(["p", "print", "prompt"]);
const agyValueFlags = new Set([
  "add-dir",
  "agent",
  "conversation",
  "effort",
  "i",
  "input-format",
  "json-schema",
  "log-file",
  "mode",
  "model",
  "output-format",
  "print-timeout",
  "project",
  "prompt-interactive",
  "r",
  "resume",
  "settings",
]);

const codexSubcommands = new Set([
  "a",
  "agents",
  "app",
  "app-server",
  "apply",
  "archive",
  "cloud",
  "completion",
  "debug",
  "delete",
  "doctor",
  "e",
  "exec",
  "exec-server",
  "features",
  "fork",
  "help",
  "login",
  "logout",
  "mcp",
  "migrate-nfs-db",
  "migrate-rollouts",
  "plugin",
  "queue",
  "remote-control",
  "resume",
  "review",
  "sandbox",
  "unarchive",
  "update",
]);
const codexExecSubcommands = new Set(["fork", "help", "resume", "review"]);
const codexValueFlags = new Set([
  "-C",
  "-a",
  "-c",
  "-i",
  "-m",
  "-o",
  "-p",
  "-s",
  "--add-dir",
  "--ask-for-approval",
  "--cd",
  "--color",
  "--config",
  "--cyber-access-program",
  "--disable",
  "--enable",
  "--image",
  "--local-provider",
  "--model",
  "--output-last-message",
  "--output-schema",
  "--profile",
  "--remote",
  "--remote-auth-token-env",
  "--sandbox",
  "--thread-source",
]);
const codexTopLevelOnlyFlags = new Set(["--no-alt-screen", "--no-daemon", "--search"]);
const codexTopLevelOnlyValueFlags = new Set(["-a", "--ask-for-approval"]);

/**
 * Resolves a configured `STUDIO_AGENT_COMMAND` into the executable, arguments,
 * stdin payload and environment needed to deliver a briefing non-interactively.
 *
 * Supported CLIs (`agy`/`antigravity`, `codex`, `claude`) are adapted to their
 * non-interactive prompt/exec conventions so users do not need wrapper scripts.
 * Cursor (`cursor-agent`) and custom commands keep the default stdin-to-stdout
 * contract unchanged.
 */
export function resolveAgentInvocation(
  command: string,
  input: string,
  baseEnv: NodeJS.ProcessEnv = process.env,
): AgentInvocation {
  const [program, ...args] = command.trim().split(/\s+/).filter(Boolean);
  if (!program) throw new StudioError("STUDIO_AGENT_COMMAND is set but empty.");

  const binary = path.basename(program.replace(/\\/g, "/")).toLowerCase().replace(/\.(exe|cmd|bat)$/i, "");
  if (binary === "agy" || binary === "antigravity") return resolveAntigravityInvocation(program, args, input);
  if (binary === "codex") return resolveCodexInvocation(program, args, input);
  if (binary === "claude") return resolveClaudeInvocation(program, args, input, baseEnv);

  return { program, args, stdin: input };
}

function resolveAntigravityInvocation(program: string, args: string[], input: string): AgentInvocation {
  const nextArgs = [...args];

  for (let i = 0; i < nextArgs.length; i += 1) {
    const arg = nextArgs[i]!;
    if (arg === "--") break;
    if (!arg.startsWith("-") || arg === "-") continue;

    const eqIndex = arg.indexOf("=");
    const flagPart = eqIndex === -1 ? arg : arg.slice(0, eqIndex);
    const inlineValue = eqIndex === -1 ? undefined : arg.slice(eqIndex + 1);
    const name = flagPart.replace(/^--?/, "");

    if (agyPrintFlags.has(name)) {
      if (inlineValue !== undefined) {
        const prompt = inlineValue ? `${inlineValue}\n\n${input}` : input;
        nextArgs[i] = `${flagPart}=${prompt}`;
      } else {
        const following = nextArgs[i + 1];
        if (following === undefined || following.startsWith("-")) {
          nextArgs.splice(i + 1, 0, input);
        } else {
          nextArgs[i + 1] = `${following}\n\n${input}`;
        }
      }
      return { program, args: nextArgs, stdin: undefined };
    }

    if (inlineValue === undefined && agyValueFlags.has(name)) {
      i += 1;
    }
  }

  return { program, args: ["--print", input, ...nextArgs], stdin: undefined };
}

function resolveCodexInvocation(program: string, args: string[], input: string): AgentInvocation {
  let subcommandIndex = -1;
  let subcommand: string | undefined;

  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i]!;
    if (arg === "--") break;
    if (arg.startsWith("-") && arg !== "-") {
      if (!arg.includes("=") && codexValueFlags.has(arg)) i += 1;
      continue;
    }
    if (arg !== "-" && codexSubcommands.has(arg)) {
      subcommandIndex = i;
      subcommand = arg;
    }
    break;
  }

  if (subcommand === "exec" || subcommand === "e") {
    const tail = args.slice(subcommandIndex + 1);
    const hasSkipGit = hasFlagBeforeDoubleDash(tail, "--skip-git-repo-check");
    const firstTailPositional = findFirstPositional(tail);
    const hasExecSubcommand = firstTailPositional !== undefined && codexExecSubcommands.has(firstTailPositional);
    if (hasSkipGit || hasExecSubcommand) return { program, args, stdin: input };
    const updated = [...args];
    updated.splice(subcommandIndex + 1, 0, "--skip-git-repo-check");
    return { program, args: updated, stdin: input };
  }

  if (subcommand !== undefined) {
    return { program, args, stdin: input };
  }

  const beforeExec: string[] = [];
  const afterExec: string[] = [];
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i]!;
    if (arg === "--") {
      afterExec.push(...args.slice(i));
      break;
    }
    const flagName = arg.includes("=") ? arg.slice(0, arg.indexOf("=")) : arg;
    if (codexTopLevelOnlyFlags.has(arg)) {
      beforeExec.push(arg);
      continue;
    }
    if (codexTopLevelOnlyValueFlags.has(flagName)) {
      beforeExec.push(arg);
      if (!arg.includes("=") && i + 1 < args.length) {
        i += 1;
        beforeExec.push(args[i]!);
      }
      continue;
    }
    afterExec.push(arg);
  }

  const hasSkipGit = hasFlagBeforeDoubleDash(afterExec, "--skip-git-repo-check");
  return {
    program,
    args: [...beforeExec, "exec", ...(hasSkipGit ? [] : ["--skip-git-repo-check"]), ...afterExec],
    stdin: input,
  };
}

function resolveClaudeInvocation(
  program: string,
  args: string[],
  input: string,
  baseEnv: NodeJS.ProcessEnv,
): AgentInvocation {
  const hasPrint = hasFlagBeforeDoubleDash(args, "-p") || hasFlagBeforeDoubleDash(args, "--print");
  let env: NodeJS.ProcessEnv | undefined;
  if ("CLAUDECODE" in baseEnv) {
    env = { ...baseEnv };
    delete env.CLAUDECODE;
  }
  return {
    program,
    args: hasPrint ? args : ["-p", ...args],
    stdin: input,
    env,
  };
}

function hasFlagBeforeDoubleDash(args: string[], flag: string): boolean {
  for (const arg of args) {
    if (arg === "--") return false;
    if (arg === flag) return true;
  }
  return false;
}

function findFirstPositional(args: string[]): string | undefined {
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i]!;
    if (arg === "--") return args[i + 1];
    if (arg.startsWith("-") && arg !== "-") {
      if (!arg.includes("=") && codexValueFlags.has(arg)) i += 1;
      continue;
    }
    return arg;
  }
  return undefined;
}

/**
 * Hands a batch of annotations to a review agent and returns only once that
 * agent has answered.
 *
 * The briefing is written to disk first so the request is auditable, but a file
 * on disk is not a delivery: without a configured agent this throws, which
 * leaves the notes queued for another attempt.
 */
export async function deliverBatch(
  project: Project,
  batchId: string,
  annotations: Annotation[],
): Promise<DeliveryResult> {
  if (annotations.length === 0)
    throw new StudioError("Queue at least one note before sending a batch for review.");

  const directory = paths.deliveries();
  await fs.mkdir(directory, { recursive: true });
  const briefing = renderBriefing(project, batchId, annotations);
  const briefingFile = path.join(directory, `${batchId}.md`);
  const dataFile = path.join(directory, `${batchId}.json`);
  await fs.writeFile(briefingFile, briefing);
  await fs.writeFile(
    dataFile,
    JSON.stringify({ projectId: project.id, batchId, annotations }, null, 2),
  );

  if (!config.agentCommand)
    throw new StudioError(
      `No review agent is configured, so these notes cannot be sent. The briefing is ready at ${briefingFile}; set STUDIO_AGENT_COMMAND to the agent that should receive it and send again.`,
      503,
    );

  const reply = await runAgent(config.agentCommand, briefing);
  await fs.writeFile(path.join(directory, `${batchId}.reply.md`), reply);
  return {
    transport: "command",
    target: config.agentCommand,
    receipt: `${annotations.length} note${annotations.length === 1 ? "" : "s"} received by the review agent.`,
    reply,
  };
}

/** The briefing an agent receives: the page, the anchors and the notes. */
export function renderBriefing(project: Project, batchId: string, annotations: Annotation[]): string {
  const pages = new Map(project.pages.map((page) => [page.id, page]));
  const lines = [
    `# Prototype review request`,
    ``,
    `- Project: ${project.name}`,
    `- Batch: ${batchId}`,
    `- Design systems: ${project.systems.map((system) => `${system.name} (${system.origin})`).join(", ") || "none"}`,
    `- Template: ${[...new Set(project.pages.map((page) => page.templateId))].join(", ") || "none"}`,
    ``,
    `## Use case`,
    ``,
    "```gherkin",
    project.gherkin.trim(),
    "```",
    ``,
    `## Notes`,
    ``,
  ];

  for (const [index, annotation] of annotations.entries()) {
    const page = annotation.priorGeneration ? undefined : pages.get(annotation.pageId);
    lines.push(
      `${index + 1}. **${annotation.target.label}** - ${annotation.note}`,
      `   - Page: ${annotation.pageTitle}${page ? ` (${page.path})` : ""}`,
      ...(annotation.priorGeneration ? ["   - Anchor and selector belong to a prior generation, not the current use case or template."] : []),
      `   - Anchor${annotation.priorGeneration ? " (prior generation)" : ""}: ${annotation.target.anchor ?? "none"}`,
      `   - Selector: \`${annotation.target.domPath}\``,
      ``,
    );
  }

  return lines.join("\n");
}

async function runAgent(command: string, input: string): Promise<string> {
  const invocation = resolveAgentInvocation(command, input);

  return new Promise((resolve, reject) => {
    const child = execFile(
      invocation.program,
      invocation.args,
      {
        timeout: config.agentCommandTimeoutMs,
        maxBuffer: 10 * 1024 * 1024,
        ...(invocation.env ? { env: invocation.env } : {}),
      },
      (error, stdout, stderr) => {
        if (error) {
          const output = stderr.trim() || stdout.trim();
          const detail = error.killed
            ? `timed out after ${config.agentCommandTimeoutMs}ms${output ? ` (${output})` : ""}`
            : output || error.message;
          return reject(
            new StudioError(`The review agent "${command}" failed: ${detail}`, 502),
          );
        }
        if (!stdout.trim()) return reject(new StudioError("The review agent returned no reply.", 502));
        resolve(stdout.trim());
      },
    );
    if (invocation.stdin !== undefined) {
      child.stdin?.on("error", (error: Error) => {
        reject(new StudioError(`The review agent "${command}" could not receive the briefing: ${error.message}`, 502));
        child.kill();
      });
      child.stdin?.end(invocation.stdin);
    } else {
      child.stdin?.on("error", () => {});
      child.stdin?.end();
    }
  });
}
