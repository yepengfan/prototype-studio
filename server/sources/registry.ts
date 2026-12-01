import path from "node:path";
import { capabilitiesFor } from "../capabilities.js";
import type { CatalogComponent, CatalogTemplate, RegistrySourceSpec } from "../contracts.js";
import { StudioError } from "../errors.js";
import { exportedNames, extractLayout, importSpecifiers, rewriteImportSpecifiers } from "../tsx.js";
import { documentExists } from "./fetcher.js";
import { fetchIndex, fetchItem, itemUrl, type RegistryItem } from "./registry-item.js";

export type ResolvedFile = {
  /** Project-relative path, kept as the registry publishes it. */
  path: string;
  content: string;
};

export type RegistryImport = {
  components: CatalogComponent[];
  templates: CatalogTemplate[];
  warnings: string[];
};

/** Kind labels shadcn-compatible registries use for their items. */
const componentTypes = new Set(["registry:ui", "registry:component", "registry:hook", "registry:lib"]);
const blockTypes = new Set(["registry:block"]);

/**
 * Reads a shadcn-compatible registry into a catalog.
 *
 * Every listed component is fetched, not just indexed, so the catalog records
 * the exports the registry actually publishes and the import path is verified
 * against the real item rather than assumed from the index.
 */
export async function importRegistry(
  sourceId: string,
  sourceName: string,
  spec: RegistrySourceSpec,
): Promise<RegistryImport> {
  const warnings: string[] = [];
  const index = await fetchIndex(spec);
  const entries = index.filter((entry) =>
    componentTypes.has(entry.type ?? "registry:ui"),
  );

  const components: CatalogComponent[] = [];
  await inBatches(entries, 8, async (entry) => {
    try {
      const item = await fetchItem(spec, entry.name);
      const file = item.files?.find((candidate) => candidate.content !== undefined);
      if (!file?.content) {
        warnings.push(`${entry.name}: the registry publishes no file content for this item.`);
        return;
      }
      const exports = exportedNames(file.content);
      components.push({
        id: `${sourceId}:${entry.name}`,
        sourceId,
        sourceName,
        name: entry.name,
        title: titleCase(entry.name),
        kind: item.type === "registry:hook" ? "hook" : "ui",
        description: item.description ?? entry.description,
        exports,
        importPath: projectImportPath(file.path),
        capabilities: capabilitiesFor(entry.name, exports),
        provenance: itemUrl(spec, entry.name),
      });
    } catch (error) {
      warnings.push(`${entry.name}: ${error instanceof StudioError ? error.message : String(error)}`);
    }
  });
  components.sort((left, right) => left.name.localeCompare(right.name));

  if (components.length === 0)
    throw new StudioError(
      "This registry published no usable components. Check that the source URL serves a shadcn-compatible registry index.",
      422,
      warnings,
    );

  const templates: CatalogTemplate[] = [];
  for (const name of new Set([...index.filter((entry) => blockTypes.has(entry.type ?? "")).map((entry) => entry.name), ...(spec.blocks ?? [])])) {
    const url = itemUrl(spec, name);
    try {
      if (!(await documentExists(url))) {
        warnings.push(`${name}: this registry does not publish a block by that name.`);
        continue;
      }
      const item = await fetchItem(spec, name);
      if (!blockTypes.has(item.type ?? "")) {
        warnings.push(`${name}: published as ${item.type ?? "an untyped item"}, not a block.`);
        continue;
      }
      const layout = extractLayout(pageFile(item).content!);
      templates.push({
        id: `${sourceId}:${name}`,
        sourceId,
        sourceName,
        name,
        title: titleCase(name),
        description: item.description,
        provenance: url,
        regions: layout.regions,
      });
    } catch (error) {
      warnings.push(`${name}: ${error instanceof StudioError ? error.message : String(error)}`);
    }
  }

  return { components, templates, warnings };
}

/**
 * Resolves the file closure of registry items: their own files, the files of
 * every registry dependency, and everything those import from the same
 * registry. npm packages the closure needs are collected alongside.
 */
export async function resolveClosure(
  spec: RegistrySourceSpec,
  names: string[],
): Promise<{ files: ResolvedFile[]; packages: string[]; items: RegistryItem[] }> {
  const files = new Map<string, ResolvedFile>();
  const packages = new Set<string>();
  const visited = new Set<string>();
  const items: RegistryItem[] = [];
  const aliases = spec.aliases ?? {};
  const queue = [...names];

  while (queue.length) {
    const name = queue.shift()!;
    if (visited.has(name)) continue;
    visited.add(name);

    const item = await fetchItem(spec, name);
    items.push(item);
    for (const dependency of item.dependencies ?? []) {
      const resolved = resolveAlias(stripVersionRange(dependency), aliases);
      if (isPackageSpecifier(resolved)) packages.add(packageNameOf(resolved));
    }
    for (const dependency of item.registryDependencies ?? []) queue.push(dependency);

    for (const file of item.files ?? []) {
      if (file.content === undefined) continue;
      const projectPath = projectFilePath(file.path);
      const content = isModuleFile(projectPath)
        ? rewriteImportSpecifiers(file.content, (specifier) => resolveAlias(specifier, aliases), projectPath)
        : file.content;
      files.set(projectPath, { path: projectPath, content });
      if (!isModuleFile(projectPath)) continue;
      for (const specifier of importSpecifiers(content)) {
        const internal = registryNameFor(specifier);
        if (internal) queue.push(internal);
        else if (isPackageSpecifier(specifier)) packages.add(packageNameOf(specifier));
      }
    }
  }

  return { files: [...files.values()], packages: [...packages], items };
}

/** The layout shell derived from a template block, with its own file closure. */
export async function resolveTemplate(
  spec: RegistrySourceSpec,
  name: string,
): Promise<{ shell: ResolvedFile; files: ResolvedFile[]; packages: string[]; regions: string[]; items: RegistryItem[] }> {
  const item = await fetchItem(spec, name);
  const page = pageFile(item);
  const layout = extractLayout(page.content!);
  const aliases = spec.aliases ?? {};
  const shellPath = projectFilePath(page.path).replace(/[^/]+$/, "template-shell.tsx");
  const shellContent = rewriteImportSpecifiers(
    layout.source,
    (specifier) => resolveAlias(specifier, aliases),
    shellPath,
  );

  const files = new Map<string, ResolvedFile>();
  const packages = new Set<string>();
  const blockFiles = new Map<string, ResolvedFile>();
  for (const file of item.files ?? []) {
    if (file.content === undefined || file.path === page.path) continue;
    const projectPath = projectFilePath(file.path);
    const content = isModuleFile(projectPath)
      ? rewriteImportSpecifiers(file.content, (specifier) => resolveAlias(specifier, aliases), projectPath)
      : file.content;
    const resolvedFile: ResolvedFile = { path: projectPath, content };
    const exactKey = `@/${file.path.replace(/^\.?\//, "")}`;
    blockFiles.set(exactKey, resolvedFile);
    if (isModuleFile(projectPath)) blockFiles.set(stripModuleExtension(exactKey), resolvedFile);
  }

  const registryNames: string[] = [];
  const pending: { from: string; specifier: string }[] = importSpecifiers(shellContent).map((specifier) => ({
    from: shellPath,
    specifier,
  }));
  const seen = new Set<string>();
  while (pending.length) {
    const { from, specifier } = pending.shift()!;
    const resolved = resolveImportSpecifier(from, specifier);
    if (seen.has(resolved)) continue;
    seen.add(resolved);
    const block = lookupBlockFile(blockFiles, resolved);
    if (block) {
      files.set(block.path, block);
      if (isModuleFile(block.path)) {
        for (const next of importSpecifiers(block.content))
          pending.push({ from: block.path, specifier: next });
      }
      continue;
    }
    const internal = registryNameFor(resolved);
    if (internal) registryNames.push(internal);
    else if (isPackageSpecifier(resolved)) packages.add(packageNameOf(resolved));
  }

  const closure = await resolveClosure(spec, registryNames);
  for (const file of closure.files) files.set(file.path, file);
  for (const packageName of closure.packages) packages.add(packageName);

  return {
    shell: {
      path: shellPath,
      content: shellContent,
    },
    files: [...files.values()],
    packages: [...packages],
    regions: layout.regions,
    items: [item, ...closure.items],
  };
}

function pageFile(item: RegistryItem) {
  const page =
    item.files?.find((file) => file.type === "registry:page" && file.content !== undefined) ??
    item.files?.find((file) => /(^|\/)page\.tsx$/.test(file.path) && file.content !== undefined);
  if (!page?.content)
    throw new StudioError(`Block "${item.name}" publishes no page file, so there is no layout to start from.`);
  return page;
}

/**
 * Registries publish file paths rooted at their own source tree. Generated
 * projects keep that layout verbatim under `src/`, so the published
 * `@/registry/...` import paths resolve without rewriting component source.
 */
export function projectFilePath(registryPath: string): string {
  return `src/${registryPath.replace(/^\.?\//, "")}`;
}

export function projectImportPath(registryPath: string): string {
  return `@/${registryPath.replace(/^\.?\//, "").replace(/\.tsx?$/, "")}`;
}

function registryNameFor(specifier: string): string | undefined {
  const match = /^@\/registry\/[^/]+\/(?:ui|hooks|lib)\/(.+)$/.exec(specifier);
  return match ? stripModuleExtension(match[1]!) : undefined;
}

function isModuleFile(filePath: string): boolean {
  return /\.[cm]?[jt]sx?$/i.test(filePath);
}

function stripModuleExtension(specifier: string): string {
  return specifier.replace(/\.[cm]?[jt]sx?$/i, "");
}

function resolveAlias(specifier: string, aliases: Record<string, string>): string {
  if (Object.hasOwn(aliases, specifier)) return aliases[specifier]!;
  let matchedPrefix = "";
  for (const key of Object.keys(aliases)) {
    if (specifier.startsWith(`${key}/`) && key.length > matchedPrefix.length) matchedPrefix = key;
  }
  if (!matchedPrefix) return specifier;
  const target = aliases[matchedPrefix]!.replace(/\/+$/, "");
  return `${target}${specifier.slice(matchedPrefix.length)}`;
}

function resolveImportSpecifier(fromProjectPath: string, specifier: string): string {
  if (!specifier.startsWith(".")) return specifier;
  const normalized = path.posix.normalize(path.posix.join(path.posix.dirname(fromProjectPath), specifier));
  if (!normalized.startsWith("src/")) return specifier;
  return `@/${normalized.slice("src/".length)}`;
}

function lookupBlockFile(blockFiles: Map<string, ResolvedFile>, specifier: string): ResolvedFile | undefined {
  return (
    blockFiles.get(specifier) ??
    blockFiles.get(stripModuleExtension(specifier)) ??
    blockFiles.get(`${specifier.replace(/\/+$/, "")}/index`)
  );
}

function isPackageSpecifier(specifier: string): boolean {
  return !specifier.startsWith(".") && !specifier.startsWith("@/");
}

export function packageNameOf(specifier: string): string {
  const parts = specifier.split("/");
  return specifier.startsWith("@") ? parts.slice(0, 2).join("/") : parts[0]!;
}

function stripVersionRange(dependency: string): string {
  const at = dependency.lastIndexOf("@");
  return at > 0 ? dependency.slice(0, at) : dependency;
}

export function titleCase(name: string): string {
  return name
    .split(/[-_]/)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

async function inBatches<T>(items: T[], size: number, run: (item: T) => Promise<void>): Promise<void> {
  for (let index = 0; index < items.length; index += size)
    await Promise.all(items.slice(index, index + size).map(run));
}
