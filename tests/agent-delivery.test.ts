import { promises as fs } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, afterEach, describe, expect, it } from "vitest";
import { config } from "../server/config.js";
import { deliverBatch, resolveAgentInvocation } from "../server/delivery.js";
import type { Annotation, Project } from "../server/contracts.js";
import { ordersGherkin } from "./fixtures.js";

const reviewAgent = fileURLToPath(new URL("./fixtures/review-agent.mjs", import.meta.url));
const failingAgent = fileURLToPath(new URL("./fixtures/failing-agent.mjs", import.meta.url));

const annotation: Annotation = {
  id: "note-1",
  pageId: "page-1",
  pageTitle: "Orders",
  target: { anchor: "control-show-overdue", domPath: "button", label: "Show overdue" },
  note: "Call this Overdue only",
  createdAt: "2026-01-01T00:00:00.000Z",
};

const project: Project = {
  id: "project-1",
  name: "Orders prototype",
  createdAt: "2026-01-01T00:00:00.000Z",
  systems: [],
  selectedSystemIds: [],
  gherkin: ordersGherkin,
  pages: [],
  annotations: [annotation],
  batches: [],
};

const previousDataDir = config.dataDir;
const previousDeliveryDir = config.deliveryDir;
const previousAgentCommand = config.agentCommand;

beforeAll(async () => {
  config.dataDir = await fs.mkdtemp(path.resolve(".studio-delivery-"));
  config.deliveryDir = undefined;
});

afterEach(() => {
  config.agentCommand = previousAgentCommand;
});

afterAll(async () => {
  await fs.rm(config.dataDir, { recursive: true, force: true });
  config.dataDir = previousDataDir;
  config.deliveryDir = previousDeliveryDir;
  config.agentCommand = previousAgentCommand;
});

describe("sending a batch to a review agent", () => {
  it("reports delivery only after the agent answers", async () => {
    config.agentCommand = `node ${reviewAgent}`;

    const delivery = await deliverBatch(project, "batch-ok", [annotation]);

    expect(delivery.transport).toBe("command");
    expect(delivery.receipt).toBe("1 note received by the review agent.");
    expect(delivery.reply).toContain("Reviewed batch batch-ok: 1 note(s) understood.");
  });

  it("refuses to send when no agent is configured, and says where the briefing is", async () => {
    config.agentCommand = undefined;

    await expect(deliverBatch(project, "batch-none", [annotation])).rejects.toThrow(
      /No review agent is configured/,
    );
  });

  it("refuses to send when the configured agent fails", async () => {
    config.agentCommand = `node ${failingAgent}`;

    await expect(deliverBatch(project, "batch-fail", [annotation])).rejects.toThrow(
      /review agent .* failed/,
    );
  });

  it("delivers briefings through antigravity, codex and claude CLIs without wrapper scripts", async () => {
    const binDir = await fs.mkdtemp(path.join(config.dataDir, "fake-cli-"));
    const writeCli = async (name: string, body: string) => {
      const file = path.join(binDir, name);
      await fs.writeFile(file, `#!/usr/bin/env node\n${body}`);
      await fs.chmod(file, 0o755);
      return file;
    };

    const fakeAgy = await writeCli(
      "agy",
      `const args = process.argv.slice(2);
const idx = args.findIndex((arg) => arg === "--print" || arg === "-p" || arg === "--prompt");
if (idx === -1 || !args[idx + 1] || args[idx + 1].startsWith("-")) {
  process.stderr.write("flag needs an argument: -print\\n");
  process.exit(2);
}
const prompt = args[idx + 1];
const batch = /^- Batch: (.+)$/m.exec(prompt)?.[1] ?? "missing";
process.stdout.write("agy reviewed " + batch + "\\n");
`,
    );

    const fakeCodex = await writeCli(
      "codex",
      `import { readFileSync } from "node:fs";
const args = process.argv.slice(2);
if (args[0] !== "exec" || !args.includes("--skip-git-repo-check")) {
  process.stderr.write("Error: stdin is not a terminal\\n");
  process.exit(1);
}
const briefing = readFileSync(0, "utf8");
const batch = /^- Batch: (.+)$/m.exec(briefing)?.[1] ?? "missing";
process.stdout.write("codex reviewed " + batch + "\\n");
`,
    );

    const fakeClaude = await writeCli(
      "claude",
      `import { readFileSync } from "node:fs";
const args = process.argv.slice(2);
if (!args.includes("-p") && !args.includes("--print")) {
  process.stderr.write("print flag missing\\n");
  process.exit(1);
}
if ("CLAUDECODE" in process.env) {
  process.stdout.write("nested claude session refused\\n");
  process.exit(1);
}
const briefing = readFileSync(0, "utf8");
const batch = /^- Batch: (.+)$/m.exec(briefing)?.[1] ?? "missing";
process.stdout.write("claude reviewed " + batch + "\\n");
`,
    );

    config.agentCommand = `${fakeAgy} --print`;
    const agyResult = await deliverBatch(project, "batch-agy", [annotation]);
    expect(agyResult.reply).toBe("agy reviewed batch-agy");

    for (const command of [fakeCodex, `${fakeCodex} exec`, `${fakeCodex} exec -`]) {
      config.agentCommand = command;
      const codexResult = await deliverBatch(project, "batch-codex", [annotation]);
      expect(codexResult.reply).toBe("codex reviewed batch-codex");
    }

    const previousClaudeCode = process.env.CLAUDECODE;
    process.env.CLAUDECODE = "1";
    try {
      config.agentCommand = fakeClaude;
      const claudeResult = await deliverBatch(project, "batch-claude", [annotation]);
      expect(claudeResult.reply).toBe("claude reviewed batch-claude");
    } finally {
      if (previousClaudeCode === undefined) delete process.env.CLAUDECODE;
      else process.env.CLAUDECODE = previousClaudeCode;
    }
  });

  it("surfaces stdout diagnostics when an agent exits non-zero with empty stderr", async () => {
    const binDir = await fs.mkdtemp(path.join(config.dataDir, "stdout-err-"));
    const script = path.join(binDir, "claude");
    await fs.writeFile(
      script,
      `#!/usr/bin/env node\nprocess.stdout.write("Not logged in - run claude login\\n");\nprocess.exit(1);\n`,
    );
    await fs.chmod(script, 0o755);

    config.agentCommand = `${script} -p`;
    await expect(deliverBatch(project, "batch-auth", [annotation])).rejects.toThrow(
      /Not logged in - run claude login/,
    );
  });
});

describe("resolveAgentInvocation", () => {
  const briefing = "# Prototype review request\n\n1. Note";

  it("passes the briefing as the prompt argument for Antigravity print flags and bare commands", () => {
    expect(resolveAgentInvocation("agy --print", briefing)).toEqual({
      program: "agy",
      args: ["--print", briefing],
      stdin: undefined,
    });
    expect(resolveAgentInvocation("agy -p", briefing)).toEqual({
      program: "agy",
      args: ["-p", briefing],
      stdin: undefined,
    });
    expect(resolveAgentInvocation("agy --prompt", briefing)).toEqual({
      program: "agy",
      args: ["--prompt", briefing],
      stdin: undefined,
    });
    expect(resolveAgentInvocation("/opt/homebrew/bin/agy --print --effort low", briefing)).toEqual({
      program: "/opt/homebrew/bin/agy",
      args: ["--print", briefing, "--effort", "low"],
      stdin: undefined,
    });
    expect(resolveAgentInvocation("antigravity --effort low --print", briefing)).toEqual({
      program: "antigravity",
      args: ["--effort", "low", "--print", briefing],
      stdin: undefined,
    });
    expect(resolveAgentInvocation("agy --print-timeout 60s --print", briefing)).toEqual({
      program: "agy",
      args: ["--print-timeout", "60s", "--print", briefing],
      stdin: undefined,
    });
    expect(resolveAgentInvocation("agy", briefing)).toEqual({
      program: "agy",
      args: ["--print", briefing],
      stdin: undefined,
    });
    expect(resolveAgentInvocation("agy --effort low", briefing)).toEqual({
      program: "agy",
      args: ["--print", briefing, "--effort", "low"],
      stdin: undefined,
    });
    expect(resolveAgentInvocation("agy --print=Focus", briefing)).toEqual({
      program: "agy",
      args: [`--print=Focus\n\n${briefing}`],
      stdin: undefined,
    });
    expect(resolveAgentInvocation("agy --print=", briefing)).toEqual({
      program: "agy",
      args: [`--print=${briefing}`],
      stdin: undefined,
    });
    expect(resolveAgentInvocation("agy --print Focus", briefing)).toEqual({
      program: "agy",
      args: ["--print", `Focus\n\n${briefing}`],
      stdin: undefined,
    });
  });

  it("runs Codex in non-interactive exec mode with skip-git-repo-check", () => {
    expect(resolveAgentInvocation("codex", briefing)).toEqual({
      program: "codex",
      args: ["exec", "--skip-git-repo-check"],
      stdin: briefing,
    });
    expect(resolveAgentInvocation("codex exec", briefing)).toEqual({
      program: "codex",
      args: ["exec", "--skip-git-repo-check"],
      stdin: briefing,
    });
    expect(resolveAgentInvocation("codex exec -", briefing)).toEqual({
      program: "codex",
      args: ["exec", "--skip-git-repo-check", "-"],
      stdin: briefing,
    });
    expect(resolveAgentInvocation("codex -m o3 -p review", briefing)).toEqual({
      program: "codex",
      args: ["exec", "--skip-git-repo-check", "-m", "o3", "-p", "review"],
      stdin: briefing,
    });
    expect(resolveAgentInvocation("codex -a never -m o3", briefing)).toEqual({
      program: "codex",
      args: ["-a", "never", "exec", "--skip-git-repo-check", "-m", "o3"],
      stdin: briefing,
    });
    expect(resolveAgentInvocation("/opt/homebrew/bin/codex -s read-only exec", briefing)).toEqual({
      program: "/opt/homebrew/bin/codex",
      args: ["-s", "read-only", "exec", "--skip-git-repo-check"],
      stdin: briefing,
    });
    expect(resolveAgentInvocation("codex exec --skip-git-repo-check -m o3", briefing)).toEqual({
      program: "codex",
      args: ["exec", "--skip-git-repo-check", "-m", "o3"],
      stdin: briefing,
    });
  });

  it.each(["codex login", "codex update", "codex plugin list", "codex e", "codex exec review", "codex exec resume", "codex -m o3 login"])("rejects unsupported Codex delivery command %s", (command) => {
    expect(() => resolveAgentInvocation(command, briefing)).toThrow(/Codex annotation delivery/);
  });

  it("runs Claude Code in non-interactive print mode and clears nested CLAUDECODE", () => {
    expect(resolveAgentInvocation("claude", briefing, {})).toEqual({
      program: "claude",
      args: ["-p"],
      stdin: briefing,
      env: undefined,
    });
    expect(resolveAgentInvocation("claude -p --model haiku", briefing, {})).toEqual({
      program: "claude",
      args: ["-p", "--model", "haiku"],
      stdin: briefing,
      env: undefined,
    });
    expect(resolveAgentInvocation("claude --print", briefing, {})).toEqual({
      program: "claude",
      args: ["--print"],
      stdin: briefing,
      env: undefined,
    });
    const resolved = resolveAgentInvocation("claude --model haiku", briefing, {
      PATH: "/usr/bin",
      CLAUDECODE: "1",
    });
    expect(resolved.args).toEqual(["-p", "--model", "haiku"]);
    expect(resolved.stdin).toBe(briefing);
    expect(resolved.env).toEqual({ PATH: "/usr/bin" });
  });

  it("preserves Cursor and custom commands unchanged", () => {
    expect(resolveAgentInvocation("cursor-agent -p", briefing)).toEqual({
      program: "cursor-agent",
      args: ["-p"],
      stdin: briefing,
    });
    expect(resolveAgentInvocation("node /tmp/review-agent.mjs --verbose", briefing)).toEqual({
      program: "node",
      args: ["/tmp/review-agent.mjs", "--verbose"],
      stdin: briefing,
    });
  });

  it("rejects whitespace-only commands", () => {
    expect(() => resolveAgentInvocation("   ", briefing)).toThrow(/empty/);
  });
});
