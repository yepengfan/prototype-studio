import vm from "node:vm";
import { describe, expect, it } from "vitest";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import { exportedNames, extractLayout, importSpecifiers } from "../server/tsx.js";

const dashboardPage = `import { AppSidebar } from "@/registry/style/blocks/console/components/app-sidebar"
import { SiteHeader } from "@/registry/style/blocks/console/components/site-header"
import { SectionCards } from "@/registry/style/blocks/console/components/section-cards"
import { DataTable } from "@/registry/style/blocks/console/components/data-table"
import { SidebarInset, SidebarProvider } from "@/registry/style/ui/sidebar"

import data from "./data.json"

export default function Page() {
  return (
    <SidebarProvider>
      <AppSidebar variant="inset" />
      <SidebarInset>
        <SiteHeader />
        <div className="flex flex-1 flex-col">
          <div className="main flex flex-1 flex-col gap-2">
            <div className="flex flex-col gap-4 py-4">
              <SectionCards />
              <DataTable data={data} />
            </div>
          </div>
        </div>
      </SidebarInset>
    </SidebarProvider>
  )
}
`;

describe("extractLayout", () => {
  const layout = extractLayout(dashboardPage);

  function renderComponent(source: string, exportName: string): string {
    const { outputText } = ts.transpileModule(source, {
      compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React },
    });
    const exports: Record<string, React.ComponentType<React.PropsWithChildren>> = {};
    vm.runInNewContext(outputText, { exports, React });
    return renderToStaticMarkup(React.createElement(exports[exportName]!, null, "Generated content"));
  }

  it.each([
    'sidebarProps.title = "Operations";',
    'Object.assign(sidebarProps, { title: "Operations" });',
    'if (!sidebarProps.title) sidebarProps.title = "Operations";',
    'for (const title of ["Operations"]) sidebarProps.title = title;',
    'function initialize() { sidebarProps.title = "Operations"; } initialize();',
    'const initialized = Object.assign(sidebarProps, { title: "Operations" });',
    'const initialized = (sidebarProps.title = "Operations");',
    'const initialized = { value: Object.assign(sidebarProps, { title: "Operations" }) };',
    'const initialized = [Object.assign(sidebarProps, { title: "Operations" })];',
    'const initialized = { [sidebarProps.title = "Operations"]: true };',
    'const setup = { get title() { sidebarProps.title = "Operations"; return "Operations"; } }; const initialized = setup.title;',
    'const setup = { get title() { sidebarProps.title = "Operations"; return "Operations"; } }; const { title } = setup;',
    'class Setup { static { sidebarProps.title = "Operations"; } }',
    'enum Setup { Title = (sidebarProps.title = "Operations").length }',
  ])("rejects module setup instead of silently losing initialized chrome: %s", (setup) => {
    const page = `const sidebarProps = { title: "" };
${setup}
function AppSidebar({ title }) { return <aside>{title}</aside> }
export default function Page() {
  return <section><AppSidebar {...sidebarProps} /><main><Card /><Table /></main></section>
}`;
    expect(renderComponent(page.replace("<Card /><Table />", "Sample"), "default"))
      .toBe("<section><aside>Operations</aside><main>Sample</main></section>");
    expect(() => extractLayout(page)).toThrow(/module-level setup statements/);
  });

  it("renders declaration-initialized chrome with generated content", () => {
    const page = `const sidebarProps = { title: "Operations" };
function AppSidebar({ title }) { return <aside>{title}</aside> }
export default function Page() {
  return <section><AppSidebar {...sidebarProps} /><main><Card /><Table /></main></section>
}`;
    expect(renderComponent(extractLayout(page).source, "TemplateShell"))
      .toBe("<section><aside>Operations</aside><main>Generated content</main></section>");
  });

  it("allows leading directive prologues and carries use client into the generated shell", () => {
    const clientPage = `"use strict";
"use client"

const sidebarProps = { title: "Operations" };
function AppSidebar({ title }: { title: string }) { return <aside>{title}</aside> }
export default function Page() {
  return <section><AppSidebar {...sidebarProps} /><main><Card /><Table /></main></section>
}
`;
    const extracted = extractLayout(clientPage);
    expect(extracted.source.startsWith('"use client"\n\n')).toBe(true);
    expect(renderComponent(extracted.source, "TemplateShell"))
      .toBe("<section><aside>Operations</aside><main>Generated content</main></section>");
  });

  it("allows a standalone use strict directive without emitting use client", () => {
    const strictPage = `'use strict';
function AppSidebar() { return <aside>Nav</aside> }
export default function Page() {
  return <section><AppSidebar /><main><Card /><Table /></main></section>
}
`;
    const extracted = extractLayout(strictPage);
    expect(extracted.source).not.toContain("use client");
    expect(renderComponent(extracted.source, "TemplateShell"))
      .toBe("<section><aside>Nav</aside><main>Generated content</main></section>");
  });

  it("keeps the chrome a designer chose the template for", () => {
    expect(layout.regions).toEqual(["SidebarProvider", "AppSidebar", "SidebarInset", "SiteHeader"]);
    expect(layout.source).toContain("<AppSidebar variant=\"inset\" />");
    expect(layout.source).toContain("<SiteHeader />");
  });

  it("replaces the template's sample content with the content slot", () => {
    expect(layout.source).toContain("{children}");
    expect(layout.source).not.toContain("SectionCards");
    expect(layout.source).not.toContain("DataTable");
  });

  it("preserves the layout wrappers around the slot", () => {
    expect(layout.source).toContain('<div className="main flex flex-1 flex-col gap-2">');
    expect(layout.source).toContain('<div className="flex flex-col gap-4 py-4">{children}</div>');
  });

  it("drops imports the shell no longer uses", () => {
    expect(layout.imports).not.toContain("./data.json");
    expect(layout.imports).toContain("@/registry/style/ui/sidebar");
    expect(layout.imports).toContain("@/registry/style/blocks/console/components/app-sidebar");
  });

  it("exports a shell component that accepts children", () => {
    expect(layout.source).toContain("export function TemplateShell({ children }: { children?: ReactNode })");
    expect(layout.source).toContain('import type { ReactNode } from "react"');
  });

  it("explains a template with no default page component", () => {
    expect(() => extractLayout("export const x = 1")).toThrow(/does not export a default page component/);
  });

  it("explains a template whose content region cannot hold children", () => {
    expect(() =>
      extractLayout(`export default function Page() {\n  return <Shell />\n}\n`),
    ).toThrow(/no content region/);
  });

  it("preserves module-level declarations and transitive imports used by retained chrome", () => {
    const pageWithHelpers = `import { AppSidebar } from "@/registry/style/blocks/console/components/app-sidebar"
import { SiteHeader } from "@/registry/style/blocks/console/components/site-header"
import { DataTable } from "@/registry/style/blocks/console/components/data-table"
import { SidebarInset, SidebarProvider } from "@/registry/style/ui/sidebar"
import { Home } from "lucide-react"
import data from "./data.json"

type SidebarConfig = {
  variant: "inset"
  title: string
  icon: typeof Home
}

const defaultTitle = "Operations"

function createSidebarProps(): SidebarConfig {
  return { variant: "inset", title: defaultTitle, icon: Home }
}

const sidebarProps = createSidebarProps()
const unusedTableOptions = { rows: data }

export default function Page() {
  return (
    <SidebarProvider>
      <AppSidebar {...sidebarProps} />
      <SidebarInset>
        <SiteHeader />
        <div className="flex flex-1 flex-col">
          <DataTable options={unusedTableOptions} />
        </div>
      </SidebarInset>
    </SidebarProvider>
  )
}
`;
    const extracted = extractLayout(pageWithHelpers);
    expect(extracted.source).toContain('import { Home } from "lucide-react"');
    expect(extracted.source).toContain('const defaultTitle = "Operations"');
    expect(extracted.source).toContain("function createSidebarProps(): SidebarConfig");
    expect(extracted.source).toContain("const sidebarProps = createSidebarProps()");
    expect(extracted.source).toContain("type SidebarConfig =");
    expect(extracted.source).not.toContain("unusedTableOptions");
    expect(extracted.imports).toContain("lucide-react");
    expect(extracted.imports).not.toContain("./data.json");
  });

  it("preserves destructured module-level bindings referenced by retained chrome", () => {
    const pageWithDestructuring = `import { AppSidebar } from "@/registry/style/blocks/console/components/app-sidebar"
import { SectionCards } from "@/registry/style/blocks/console/components/section-cards"
import { DataTable } from "@/registry/style/blocks/console/components/data-table"
import { Shell } from "@/registry/style/ui/shell"

const chromeConfig = { sidebarVariant: "inset" as const }
const { sidebarVariant } = chromeConfig

export default function Page() {
  return (
    <Shell>
      <AppSidebar variant={sidebarVariant} />
      <main>
        <SectionCards />
        <DataTable />
      </main>
    </Shell>
  )
}
`;
    const extracted = extractLayout(pageWithDestructuring);
    expect(extracted.source).toContain('const chromeConfig = { sidebarVariant: "inset" as const }');
    expect(extracted.source).toContain("const { sidebarVariant } = chromeConfig");
    expect(extracted.source).toContain("<AppSidebar variant={sidebarVariant} />");
  });

  it("ignores local parameter shadowing when pruning unused module declarations and imports", () => {
    const pageWithShadowing = `import { useState } from "react"
import { AppSidebar } from "@/registry/style/blocks/console/components/app-sidebar"
import { SectionCards } from "@/registry/style/blocks/console/components/section-cards"
import { DataTable } from "@/registry/style/blocks/console/components/data-table"
import { Shell } from "@/registry/style/ui/shell"
import data from "./data.json"

function formatLabel(data: string) {
  return data.trim()
}

const sidebarTitle = formatLabel("Ops")

export default function Page() {
  const [open] = useState(true)
  return (
    <Shell>
      <AppSidebar title={sidebarTitle} open={open} />
      <main>
        <SectionCards />
        <DataTable data={data} />
      </main>
    </Shell>
  )
}
`;
    const extracted = extractLayout(pageWithShadowing);
    expect(extracted.source).toContain('import type { ReactNode } from "react"');
    expect(extracted.source).toContain('import { useState } from "react"');
    expect(extracted.source).toContain("function formatLabel(data: string)");
    expect(extracted.source).toContain('const sidebarTitle = formatLabel("Ops")');
    expect(extracted.imports).not.toContain("./data.json");
  });
});

describe("module reading", () => {
  it("lists import specifiers in source order", () => {
    expect(importSpecifiers(dashboardPage)).toEqual([
      "@/registry/style/blocks/console/components/app-sidebar",
      "@/registry/style/blocks/console/components/site-header",
      "@/registry/style/blocks/console/components/section-cards",
      "@/registry/style/blocks/console/components/data-table",
      "@/registry/style/ui/sidebar",
      "./data.json",
    ]);
  });

  it("lists the names a component module exports", () => {
    const source = `export function Table() { return null }
export const TableBody = () => null
function TableCell() { return null }
export { TableCell }
`;
    expect(exportedNames(source).sort()).toEqual(["Table", "TableBody", "TableCell"]);
  });
});
