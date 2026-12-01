import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import type { RegistrySourceSpec } from "../server/contracts.js";
import { importRegistry, resolveClosure, resolveTemplate } from "../server/sources/registry.js";
import { fixtureRegistry } from "./fixtures.js";

const tempDirs: string[] = [];

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

async function writeTempRegistry(items: Record<string, unknown>, extraSpec: Partial<RegistrySourceSpec> = {}) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "studio-registry-test-"));
  tempDirs.push(dir);
  for (const [name, payload] of Object.entries(items)) {
    await fs.writeFile(path.join(dir, `${name}.json`), JSON.stringify(payload, null, 2));
  }
  return {
    kind: "registry" as const,
    url: pathToFileURL(dir).toString(),
    ...extraSpec,
  };
}

describe("importRegistry", () => {
  it("discovers indexed templates without explicit block probes", async () => {
    const spec = { ...fixtureRegistry, blocks: undefined };
    const imported = await importRegistry("fixture", "Fixture UI", spec);
    expect(imported.templates.map((template) => template.name)).toEqual(["console-01"]);
  });

  it("builds a catalog from the registry's own items", async () => {
    const imported = await importRegistry("fixture", "Fixture UI", fixtureRegistry);
    expect(imported.components.map((component) => component.name)).toEqual([
      "badge",
      "button",
      "card",
      "shell",
      "skeleton",
      "table",
    ]);
  });

  it("records the exports each item publishes", async () => {
    const imported = await importRegistry("fixture", "Fixture UI", fixtureRegistry);
    const table = imported.components.find((component) => component.name === "table");
    expect(table?.exports).toContain("TableHeader");
    expect(table?.exports).toContain("TableCell");
  });

  it("derives capabilities only from what an item publishes", async () => {
    const imported = await importRegistry("fixture", "Fixture UI", fixtureRegistry);
    const byName = new Map(imported.components.map((component) => [component.name, component]));
    expect(byName.get("table")?.capabilities).toContain("table");
    expect(byName.get("badge")?.capabilities).toContain("badge");
    expect(byName.get("shell")?.capabilities).toEqual([]);
  });

  it("records the item URL each entry came from", async () => {
    const imported = await importRegistry("fixture", "Fixture UI", fixtureRegistry);
    expect(imported.components[0]?.provenance).toMatch(/fixtures\/registry\/badge\.json$/);
  });

  it("reports a block the registry does not publish instead of listing it", async () => {
    const imported = await importRegistry("fixture", "Fixture UI", fixtureRegistry);
    expect(imported.templates.map((template) => template.name)).toEqual(["console-01"]);
    expect(imported.warnings.join(" ")).toContain("missing-block");
  });

  it("describes a template by the layout regions it preserves", async () => {
    const imported = await importRegistry("fixture", "Fixture UI", fixtureRegistry);
    expect(imported.templates[0]?.regions).toEqual(["Shell", "AppSidebar", "SiteHeader"]);
  });
});

describe("resolveClosure", () => {
  it("follows registry dependencies and the imports inside item files", async () => {
    const closure = await resolveClosure(fixtureRegistry, ["table"]);
    expect(closure.files.map((file) => file.path).sort()).toEqual([
      "src/registry/fixture/ui/skeleton.tsx",
      "src/registry/fixture/ui/table.tsx",
    ]);
  });

  it("leaves import aliases out of the npm package list", async () => {
    const closure = await resolveClosure(fixtureRegistry, ["table"]);
    expect(closure.packages).not.toContain("cn");
  });
});

describe("resolveTemplate", () => {
  it("keeps only the block files the layout shell still imports", async () => {
    const resolved = await resolveTemplate(fixtureRegistry, "console-01");
    const paths = resolved.files.map((file) => file.path).sort();
    expect(paths).toEqual([
      "src/registry/fixture/blocks/console/components/app-sidebar.tsx",
      "src/registry/fixture/blocks/console/components/site-header.tsx",
      "src/registry/fixture/ui/shell.tsx",
    ]);
  });

  it("drops the packages only the sample content needed", async () => {
    const resolved = await resolveTemplate(fixtureRegistry, "console-01");
    expect(resolved.packages).not.toContain("chart-lib");
  });

  it("writes the shell beside the page it came from", async () => {
    const resolved = await resolveTemplate(fixtureRegistry, "console-01");
    expect(resolved.shell.path).toBe("src/registry/fixture/blocks/console/template-shell.tsx");
  });

  it("resolves relative imports between published block files", async () => {
    const spec = await writeTempRegistry({
      shell: {
        name: "shell",
        type: "registry:ui",
        files: [
          {
            path: "registry/custom/ui/shell.tsx",
            content: 'import type { ReactNode } from "react"\nexport function Shell({ children }: { children?: ReactNode }) { return <div>{children}</div> }\n',
          },
        ],
      },
      "relative-01": {
        name: "relative-01",
        type: "registry:block",
        files: [
          {
            path: "registry/custom/blocks/console/page.tsx",
            type: "registry:page",
            content: `import { AppSidebar } from "./components/app-sidebar"
import { SampleChart } from "./components/sample-chart"
import { SampleTable } from "./components/sample-table"
import { Shell } from "@/registry/custom/ui/shell"

export default function Page() {
  return (
    <Shell>
      <AppSidebar />
      <main>
        <div className="content">
          <SampleChart />
          <SampleTable />
        </div>
      </main>
    </Shell>
  )
}
`,
          },
          {
            path: "registry/custom/blocks/console/components/app-sidebar.tsx",
            content: `import { NavMain } from "./nav-main"
export function AppSidebar() {
  return <aside><NavMain /></aside>
}
`,
          },
          {
            path: "registry/custom/blocks/console/components/nav-main.tsx",
            content: `import { NavBadge } from "../shared/nav-badge"
export function NavMain() {
  return <nav><NavBadge /></nav>
}
`,
          },
          {
            path: "registry/custom/blocks/console/shared/nav-badge/index.tsx",
            content: `export function NavBadge() { return <span>Live</span> }\n`,
          },
          {
            path: "registry/custom/blocks/console/components/sample-chart.tsx",
            content: `import { Chart } from "unused-chart-pkg"\nexport function SampleChart() { return <Chart /> }\n`,
          },
          {
            path: "registry/custom/blocks/console/components/sample-table.tsx",
            content: `export function SampleTable() { return <table /> }\n`,
          },
        ],
      },
    });

    const resolved = await resolveTemplate(spec, "relative-01");
    expect(resolved.files.map((file) => file.path).sort()).toEqual([
      "src/registry/custom/blocks/console/components/app-sidebar.tsx",
      "src/registry/custom/blocks/console/components/nav-main.tsx",
      "src/registry/custom/blocks/console/shared/nav-badge/index.tsx",
      "src/registry/custom/ui/shell.tsx",
    ]);
    expect(resolved.packages).not.toContain("unused-chart-pkg");
  });

  it("applies configured registry aliases to resolved template and closure sources", async () => {
    const spec = await writeTempRegistry(
      {
        shell: {
          name: "shell",
          type: "registry:ui",
          files: [
            {
              path: "registry/custom/ui/shell.tsx",
              content: `import type { ReactNode } from "react"
import { cn } from "helpers"
import { formatTitle } from "brand-utils"
export function Shell({ children }: { children?: ReactNode }) {
  return <div className={cn("shell")} data-title={formatTitle("ops")}>{children}</div>
}
`,
            },
          ],
        },
        "brand-utils": {
          name: "brand-utils",
          type: "registry:lib",
          files: [
            {
              path: "registry/custom/lib/brand-utils.ts",
              content: `export function formatTitle(value: string) { return value.toUpperCase() }\n`,
            },
          ],
        },
        "aliased-01": {
          name: "aliased-01",
          type: "registry:block",
          files: [
            {
              path: "registry/custom/blocks/console/page.tsx",
              type: "registry:page",
              content: `import { AppSidebar } from "@/registry/custom/blocks/console/components/app-sidebar"
import { SampleChart } from "@/registry/custom/blocks/console/components/sample-chart"
import { SampleTable } from "@/registry/custom/blocks/console/components/sample-table"
import { Shell } from "@/registry/custom/ui/shell"
import { cn } from "helpers"

export default function Page() {
  return (
    <Shell>
      <AppSidebar />
      <main className={cn("main")}>
        <SampleChart />
        <SampleTable />
      </main>
    </Shell>
  )
}
`,
            },
            {
              path: "registry/custom/blocks/console/components/app-sidebar.tsx",
              content: `import { cn } from "helpers"
export function AppSidebar() {
  return <aside className={cn("sidebar")}>Nav</aside>
}
`,
            },
          ],
        },
      },
      {
        aliases: {
          helpers: "@/lib/utils",
          "brand-utils": "@/registry/custom/lib/brand-utils",
        },
      },
    );

    const resolved = await resolveTemplate(spec, "aliased-01");
    expect(resolved.shell.content).toContain('from "@/lib/utils"');
    expect(resolved.shell.content).not.toContain('from "helpers"');
    const sidebar = resolved.files.find((file) => file.path.endsWith("app-sidebar.tsx"));
    expect(sidebar?.content).toContain('from "@/lib/utils"');
    expect(sidebar?.content).not.toContain('from "helpers"');
    const shell = resolved.files.find((file) => file.path.endsWith("ui/shell.tsx"));
    expect(shell?.content).toContain('from "@/lib/utils"');
    expect(shell?.content).toContain('from "@/registry/custom/lib/brand-utils"');
    expect(resolved.files.map((file) => file.path)).toContain("src/registry/custom/lib/brand-utils.ts");
    expect(resolved.packages).not.toContain("helpers");
    expect(resolved.packages).not.toContain("brand-utils");
  });

  it("resolves identical relative specifiers from different directories independently", async () => {
    const spec = await writeTempRegistry({
      shell: {
        name: "shell",
        type: "registry:ui",
        files: [
          {
            path: "registry/custom/ui/shell.tsx",
            content: 'import type { ReactNode } from "react"\nexport function Shell({ children }: { children?: ReactNode }) { return <div>{children}</div> }\n',
          },
        ],
      },
      "same-rel-01": {
        name: "same-rel-01",
        type: "registry:block",
        files: [
          {
            path: "registry/custom/blocks/console/page.tsx",
            type: "registry:page",
            content: `import { LeftNav } from "./left/nav"
import { RightBar } from "./right/bar"
import { SampleChart } from "./sample-chart"
import { SampleTable } from "./sample-table"
import { SampleMetrics } from "./sample-metrics"
import { Shell } from "@/registry/custom/ui/shell"

export default function Page() {
  return (
    <Shell>
      <LeftNav />
      <RightBar />
      <main>
        <SampleChart />
        <SampleTable />
        <SampleMetrics />
      </main>
    </Shell>
  )
}
`,
          },
          {
            path: "registry/custom/blocks/console/left/nav.tsx",
            content: 'import { label } from "./helper"\nexport function LeftNav() { return <nav>{label}</nav> }\n',
          },
          {
            path: "registry/custom/blocks/console/left/helper.ts",
            content: 'export const label = "left"\n',
          },
          {
            path: "registry/custom/blocks/console/right/bar.tsx",
            content: 'import { label } from "./helper"\nexport function RightBar() { return <aside>{label}</aside> }\n',
          },
          {
            path: "registry/custom/blocks/console/right/helper.ts",
            content: 'export const label = "right"\n',
          },
          {
            path: "registry/custom/blocks/console/sample-chart.tsx",
            content: "export function SampleChart() { return null }\n",
          },
          {
            path: "registry/custom/blocks/console/sample-table.tsx",
            content: "export function SampleTable() { return null }\n",
          },
          {
            path: "registry/custom/blocks/console/sample-metrics.tsx",
            content: "export function SampleMetrics() { return null }\n",
          },
        ],
      },
    });

    const resolved = await resolveTemplate(spec, "same-rel-01");
    expect(resolved.files.map((file) => file.path).sort()).toEqual([
      "src/registry/custom/blocks/console/left/helper.ts",
      "src/registry/custom/blocks/console/left/nav.tsx",
      "src/registry/custom/blocks/console/right/bar.tsx",
      "src/registry/custom/blocks/console/right/helper.ts",
      "src/registry/custom/ui/shell.tsx",
    ]);
  });

  it("rewrites package-targeted aliases and collects the target package in resolveClosure", async () => {
    const spec = await writeTempRegistry(
      {
        button: {
          name: "button",
          type: "registry:ui",
          dependencies: ["helpers", "icons@^1.0.0"],
          files: [
            {
              path: "registry/custom/ui/button.tsx",
              content: `import { cn } from "helpers"
import { Check } from "icons"
export function Button() { return <button className={cn("btn")}><Check /></button> }
`,
            },
          ],
        },
      },
      {
        aliases: {
          helpers: "@/lib/utils",
          icons: "lucide-react",
        },
      },
    );

    const closure = await resolveClosure(spec, ["button"]);
    expect(closure.files[0]?.content).toContain('from "@/lib/utils"');
    expect(closure.files[0]?.content).toContain('from "lucide-react"');
    expect(closure.packages).toEqual(["lucide-react"]);
  });
});
