import ts from "typescript";
import { StudioError } from "./errors.js";

export function parseModule(source: string, fileName = "module.tsx"): ts.SourceFile {
  return ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
}

/** Every module specifier the file imports, in source order. */
export function importSpecifiers(source: string): string[] {
  const file = parseModule(source);
  const found: string[] = [];
  for (const statement of file.statements)
    if (
      (ts.isImportDeclaration(statement) || ts.isExportDeclaration(statement)) &&
      statement.moduleSpecifier &&
      ts.isStringLiteral(statement.moduleSpecifier)
    )
      found.push(statement.moduleSpecifier.text);
  return found;
}

/** Rewrites module specifiers in top-level import and export declarations. */
export function rewriteImportSpecifiers(
  source: string,
  rewrite: (specifier: string) => string,
  fileName = "module.tsx",
): string {
  const file = parseModule(source, fileName);
  const edits: { start: number; end: number; text: string }[] = [];
  for (const statement of file.statements) {
    if (
      (ts.isImportDeclaration(statement) || ts.isExportDeclaration(statement)) &&
      statement.moduleSpecifier &&
      ts.isStringLiteral(statement.moduleSpecifier)
    ) {
      const current = statement.moduleSpecifier.text;
      const next = rewrite(current);
      if (next !== current)
        edits.push({
          start: statement.moduleSpecifier.getStart(file),
          end: statement.moduleSpecifier.getEnd(),
          text: JSON.stringify(next),
        });
    }
  }
  if (edits.length === 0) return source;
  let rewritten = source;
  for (let index = edits.length - 1; index >= 0; index -= 1) {
    const edit = edits[index]!;
    rewritten = rewritten.slice(0, edit.start) + edit.text + rewritten.slice(edit.end);
  }
  return rewritten;
}

/** Names exported declarations and named export clauses, without resolving re-exports. */
export function exportedNames(source: string): string[] {
  const file = parseModule(source);
  const names = new Set<string>();
  const exported = (node: ts.Node) =>
    ts.canHaveModifiers(node) &&
    ts
      .getModifiers(node)
      ?.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword);

  for (const statement of file.statements) {
    if (ts.isVariableStatement(statement) && exported(statement))
      for (const declaration of statement.declarationList.declarations)
        if (ts.isIdentifier(declaration.name)) names.add(declaration.name.text);
    if (
      (ts.isFunctionDeclaration(statement) || ts.isClassDeclaration(statement)) &&
      exported(statement) &&
      statement.name
    )
      names.add(statement.name.text);
    if (ts.isExportDeclaration(statement) && statement.exportClause && ts.isNamedExports(statement.exportClause))
      for (const element of statement.exportClause.elements) names.add(element.name.text);
  }
  return [...names];
}

export type LayoutExtraction = {
  /** TSX source of a shell component that renders `children` in the content region. */
  source: string;
  /** Layout regions preserved from the template, outermost first. */
  regions: string[];
  /** Module specifiers the shell still imports after unused ones are pruned. */
  imports: string[];
};

/**
 * Rewrites a template page into a layout shell with a content slot.
 *
 * A template block ships chrome (sidebar, header) wrapped around sample content.
 * The chrome is what a designer picks the template for, so it is preserved, and
 * the sample content is replaced by `{children}`.
 *
 * The content region is found by descending the JSX spine: at each element the
 * walk follows the single child, or the one child holding a strict majority of
 * the component references below it. Siblings passed on the way are chrome. The
 * walk stops at the first element whose component references are spread across
 * several children, because that element is the one holding sample content
 * rather than more layout.
 */
export function extractLayout(source: string, componentName = "TemplateShell"): LayoutExtraction {
  const file = parseModule(source, "page.tsx");
  const root = defaultExportedJsx(file);
  const regions: string[] = [];

  let current = root;
  for (;;) {
    const tag = tagName(current);
    if (tag && /^[A-Z]/.test(tag)) regions.push(tag);
    const children = elementChildren(current);
    if (children.length === 0) break;
    if (children.length === 1) {
      current = children[0]!;
      continue;
    }
    const counts = children.map(componentReferenceCount);
    const total = counts.reduce((sum, value) => sum + value, 0);
    const dominant = counts.findIndex((count) => count * 2 > total);
    if (dominant === -1) break;
    for (const [index, child] of children.entries()) {
      if (index === dominant) continue;
      const name = tagName(child);
      if (name && /^[A-Z]/.test(name)) regions.push(name);
    }
    current = children[dominant]!;
  }

  const slotChildren = childrenRange(current, file);
  const defaultStatement = defaultComponentStatement(file, componentName);
  const body =
    source.slice(defaultStatement.body.getStart(file), slotChildren.start) +
    "{children}" +
    source.slice(slotChildren.end, defaultStatement.body.getEnd());

  const declaration = `export function ${componentName}({ children }: { children?: ReactNode }) ${body}`;
  const directives = leadingDirectives(file);
  const { declarations: keptDeclarations, used } = keepUsedDeclarations(
    file,
    source,
    defaultStatement,
    directives,
    referencedIdentifiers(declaration),
  );
  const keptImports = keepUsedImports(file, source, used);
  const needsReactTypes = !keptImports.some((line) => /\bReactNode\b/.test(line));
  const imports = [...(needsReactTypes ? ['import type { ReactNode } from "react"'] : []), ...keptImports];
  const hasUseClient = [...directives].some(
    (statement) =>
      ts.isExpressionStatement(statement) &&
      ts.isStringLiteral(statement.expression) &&
      statement.expression.text === "use client",
  );
  const sections = [
    ...(hasUseClient ? ['"use client"'] : []),
    imports.join("\n"),
    ...keptDeclarations,
    declaration,
  ].filter(Boolean);

  return {
    source: `${sections.join("\n\n")}\n`,
    regions: [...new Set(regions)],
    imports: imports.flatMap((line) => importSpecifiers(line)),
  };
}

function defaultExportedJsx(file: ts.SourceFile): ts.JsxElement | ts.JsxSelfClosingElement | ts.JsxFragment {
  for (const statement of file.statements) {
    const isDefault =
      ts.canHaveModifiers(statement) &&
      ts.getModifiers(statement)?.some((modifier) => modifier.kind === ts.SyntaxKind.DefaultKeyword);
    if (ts.isFunctionDeclaration(statement) && isDefault && statement.body) {
      const jsx = findReturnedJsx(statement.body);
      if (jsx) return jsx;
    }
  }
  throw new StudioError(
    "This template does not export a default page component returning JSX, so its layout cannot be reused.",
  );
}

function findReturnedJsx(body: ts.Block): ts.JsxElement | ts.JsxSelfClosingElement | ts.JsxFragment | undefined {
  for (const statement of body.statements)
    if (ts.isReturnStatement(statement) && statement.expression) {
      const expression = unwrap(statement.expression);
      if (ts.isJsxElement(expression) || ts.isJsxSelfClosingElement(expression) || ts.isJsxFragment(expression))
        return expression;
    }
  return undefined;
}

function unwrap(node: ts.Expression): ts.Expression {
  return ts.isParenthesizedExpression(node) ? unwrap(node.expression) : node;
}

type JsxNode = ts.JsxElement | ts.JsxSelfClosingElement | ts.JsxFragment;

function tagName(node: JsxNode): string | undefined {
  if (ts.isJsxFragment(node)) return undefined;
  const opening = ts.isJsxElement(node) ? node.openingElement : node;
  return opening.tagName.getText();
}

function elementChildren(node: JsxNode): JsxNode[] {
  if (ts.isJsxSelfClosingElement(node)) return [];
  return node.children.filter(
    (child): child is JsxNode =>
      ts.isJsxElement(child) || ts.isJsxSelfClosingElement(child) || ts.isJsxFragment(child),
  );
}

/** Number of capitalised JSX tags in the subtree, the node included. */
function componentReferenceCount(node: JsxNode): number {
  const tag = tagName(node);
  const self = tag && /^[A-Z]/.test(tag) ? 1 : 0;
  return elementChildren(node).reduce((sum, child) => sum + componentReferenceCount(child), self);
}

function childrenRange(node: JsxNode, file: ts.SourceFile): { start: number; end: number } {
  if (ts.isJsxSelfClosingElement(node))
    throw new StudioError("This template has no content region to generate into.");
  const open = ts.isJsxElement(node) ? node.openingElement : node.openingFragment;
  const close = ts.isJsxElement(node) ? node.closingElement : node.closingFragment;
  return { start: open.getEnd(), end: close.getStart(file) };
}

function defaultComponentStatement(
  file: ts.SourceFile,
  componentName: string,
): ts.FunctionDeclaration & { body: ts.Block } {
  for (const statement of file.statements)
    if (
      ts.isFunctionDeclaration(statement) &&
      statement.body &&
      ts.canHaveModifiers(statement) &&
      ts.getModifiers(statement)?.some((modifier) => modifier.kind === ts.SyntaxKind.DefaultKeyword)
    )
      return statement as ts.FunctionDeclaration & { body: ts.Block };
  throw new StudioError(`This template has no default component to rename to ${componentName}.`);
}

function collectBindingNames(name: ts.BindingName, out: Set<string>): void {
  if (ts.isIdentifier(name)) {
    out.add(name.text);
  } else if (ts.isObjectBindingPattern(name) || ts.isArrayBindingPattern(name)) {
    for (const element of name.elements) {
      if (ts.isBindingElement(element)) collectBindingNames(element.name, out);
    }
  }
}

function declaredStatementNames(statement: ts.Statement): Set<string> {
  const names = new Set<string>();
  if (ts.isVariableStatement(statement)) {
    for (const declaration of statement.declarationList.declarations)
      collectBindingNames(declaration.name, names);
  } else if (
    (ts.isFunctionDeclaration(statement) ||
      ts.isClassDeclaration(statement) ||
      ts.isInterfaceDeclaration(statement) ||
      ts.isTypeAliasDeclaration(statement) ||
      ts.isEnumDeclaration(statement) ||
      ts.isModuleDeclaration(statement)) &&
    statement.name &&
    ts.isIdentifier(statement.name)
  ) {
    names.add(statement.name.text);
  }
  return names;
}

function collectScopeBindings(statements: readonly ts.Statement[], out: Set<string>): void {
  for (const statement of statements) {
    for (const name of declaredStatementNames(statement)) out.add(name);
  }
}

/** Free value and type identifiers the snippet references, JSX component tags included. */
function referencedIdentifiers(snippet: string): Set<string> {
  const used = new Set<string>();
  const file = parseModule(snippet, "snippet.tsx");

  const recordIfFree = (name: string, scope: Set<string>) => {
    if (!scope.has(name)) used.add(name);
  };

  const visitBindingDefaults = (name: ts.BindingName, scope: Set<string>) => {
    if (ts.isObjectBindingPattern(name) || ts.isArrayBindingPattern(name)) {
      for (const element of name.elements) {
        if (!ts.isBindingElement(element)) continue;
        if (element.propertyName && ts.isComputedPropertyName(element.propertyName))
          visit(element.propertyName.expression, scope);
        visitBindingDefaults(element.name, scope);
        if (element.initializer) visit(element.initializer, scope);
      }
    }
  };

  const visitQualifiedName = (node: ts.EntityName, scope: Set<string>) => {
    if (ts.isIdentifier(node)) recordIfFree(node.text, scope);
    else visitQualifiedName(node.left, scope);
  };

  const visitJsxTagName = (tagName: ts.JsxTagNameExpression, scope: Set<string>) => {
    if (ts.isIdentifier(tagName)) {
      if (/^[A-Z]/.test(tagName.text)) recordIfFree(tagName.text, scope);
    } else {
      visit(tagName, scope);
    }
  };

  const visit = (node: ts.Node, scope: Set<string>) => {
    if (ts.isIdentifier(node)) {
      recordIfFree(node.text, scope);
      return;
    }

    if (ts.isPropertyAccessExpression(node)) {
      visit(node.expression, scope);
      return;
    }

    if (ts.isQualifiedName(node)) {
      visitQualifiedName(node, scope);
      return;
    }

    if (ts.isTypeReferenceNode(node)) {
      visitQualifiedName(node.typeName, scope);
      if (node.typeArguments) for (const arg of node.typeArguments) visit(arg, scope);
      return;
    }

    if (ts.isPropertyAssignment(node)) {
      if (ts.isComputedPropertyName(node.name)) visit(node.name.expression, scope);
      visit(node.initializer, scope);
      return;
    }

    if (ts.isShorthandPropertyAssignment(node)) {
      recordIfFree(node.name.text, scope);
      if (node.objectAssignmentInitializer) visit(node.objectAssignmentInitializer, scope);
      return;
    }

    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      visitJsxTagName(node.tagName, scope);
      if (node.typeArguments) for (const arg of node.typeArguments) visit(arg, scope);
      visit(node.attributes, scope);
      return;
    }

    if (ts.isJsxClosingElement(node)) {
      visitJsxTagName(node.tagName, scope);
      return;
    }

    if (ts.isJsxAttribute(node)) {
      if (node.initializer) visit(node.initializer, scope);
      return;
    }

    if (ts.isVariableDeclaration(node)) {
      visitBindingDefaults(node.name, scope);
      if (node.type) visit(node.type, scope);
      if (node.initializer) visit(node.initializer, scope);
      return;
    }

    if (ts.isParameter(node)) {
      visitBindingDefaults(node.name, scope);
      if (node.type) visit(node.type, scope);
      if (node.initializer) visit(node.initializer, scope);
      return;
    }

    if (
      ts.isFunctionDeclaration(node) ||
      ts.isFunctionExpression(node) ||
      ts.isArrowFunction(node) ||
      ts.isMethodDeclaration(node) ||
      ts.isGetAccessorDeclaration(node) ||
      ts.isSetAccessorDeclaration(node) ||
      ts.isConstructorDeclaration(node)
    ) {
      if (
        (ts.isMethodDeclaration(node) || ts.isGetAccessorDeclaration(node) || ts.isSetAccessorDeclaration(node)) &&
        ts.isComputedPropertyName(node.name)
      )
        visit(node.name.expression, scope);

      const inner = new Set(scope);
      if (
        (ts.isFunctionDeclaration(node) || ts.isFunctionExpression(node)) &&
        node.name &&
        ts.isIdentifier(node.name)
      )
        inner.add(node.name.text);
      if (node.typeParameters) {
        for (const tp of node.typeParameters) inner.add(tp.name.text);
        for (const tp of node.typeParameters) {
          if (tp.constraint) visit(tp.constraint, inner);
          if (tp.default) visit(tp.default, inner);
        }
      }
      for (const param of node.parameters) collectBindingNames(param.name, inner);
      for (const param of node.parameters) visit(param, inner);
      if (node.type) visit(node.type, inner);
      if (node.body) visit(node.body, inner);
      return;
    }

    if (ts.isBlock(node) || ts.isModuleBlock(node)) {
      const inner = new Set(scope);
      collectScopeBindings(node.statements, inner);
      for (const statement of node.statements) visit(statement, inner);
      return;
    }

    if (ts.isForStatement(node) || ts.isForInStatement(node) || ts.isForOfStatement(node)) {
      const inner = new Set(scope);
      if (node.initializer && ts.isVariableDeclarationList(node.initializer)) {
        for (const declaration of node.initializer.declarations) collectBindingNames(declaration.name, inner);
      }
      ts.forEachChild(node, (child) => visit(child, inner));
      return;
    }

    if (ts.isCatchClause(node)) {
      const inner = new Set(scope);
      if (node.variableDeclaration) collectBindingNames(node.variableDeclaration.name, inner);
      if (node.variableDeclaration) visit(node.variableDeclaration, inner);
      visit(node.block, inner);
      return;
    }

    if (
      ts.isClassDeclaration(node) ||
      ts.isClassExpression(node) ||
      ts.isInterfaceDeclaration(node) ||
      ts.isTypeAliasDeclaration(node)
    ) {
      const inner = new Set(scope);
      if (node.name && ts.isIdentifier(node.name)) inner.add(node.name.text);
      if (node.typeParameters) {
        for (const tp of node.typeParameters) inner.add(tp.name.text);
      }
      ts.forEachChild(node, (child) => {
        if (child === node.name) return;
        visit(child, inner);
      });
      return;
    }

    if (ts.isEnumDeclaration(node)) {
      for (const member of node.members) {
        if (member.initializer) visit(member.initializer, scope);
      }
      return;
    }

    if (ts.isPropertyDeclaration(node) || ts.isPropertySignature(node) || ts.isMethodSignature(node)) {
      if (ts.isComputedPropertyName(node.name)) visit(node.name.expression, scope);
      if ("typeParameters" in node && node.typeParameters) {
        const inner = new Set(scope);
        for (const tp of node.typeParameters) inner.add(tp.name.text);
        ts.forEachChild(node, (child) => {
          if (child === node.name) return;
          visit(child, inner);
        });
        return;
      }
      ts.forEachChild(node, (child) => {
        if (child === node.name) return;
        visit(child, scope);
      });
      return;
    }

    if (ts.isLabeledStatement(node)) {
      visit(node.statement, scope);
      return;
    }

    if (ts.isBreakStatement(node) || ts.isContinueStatement(node)) return;

    ts.forEachChild(node, (child) => visit(child, scope));
  };

  const rootScope = new Set<string>();
  collectScopeBindings(file.statements, rootScope);
  for (const statement of file.statements) visit(statement, rootScope);
  return used;
}

/** Leading directive prologue statements (such as `"use client"` or `"use strict"`). */
function leadingDirectives(file: ts.SourceFile): Set<ts.Statement> {
  const directives = new Set<ts.Statement>();
  for (const statement of file.statements) {
    if (ts.isExpressionStatement(statement) && ts.isStringLiteral(statement.expression))
      directives.add(statement);
    else break;
  }
  return directives;
}

/** Module-level declarations transitively referenced by the rewritten component. */
function keepUsedDeclarations(
  file: ts.SourceFile,
  source: string,
  defaultStatement: ts.Statement,
  directives: Set<ts.Statement>,
  initialUsed: Set<string>,
): { declarations: string[]; used: Set<string> } {
  const candidates = file.statements
    .filter(
      (statement) =>
        statement !== defaultStatement &&
        !directives.has(statement) &&
        !ts.isImportDeclaration(statement),
    )
    .map((statement) => {
      const names = declaredStatementNames(statement);
      if (names.size === 0 && !ts.isExportDeclaration(statement) && !ts.isEmptyStatement(statement))
        throw new StudioError(
          "This template contains module-level setup statements, so its layout cannot be safely reused.",
        );
      return {
        statement,
        names,
        text: source.slice(statement.getStart(file), statement.getEnd()).trim(),
        kept: false,
      };
    })
    .filter((candidate) => candidate.names.size > 0);

  const used = new Set(initialUsed);
  let changed = true;
  while (changed) {
    changed = false;
    for (const candidate of candidates) {
      if (candidate.kept) continue;
      if ([...candidate.names].some((name) => used.has(name))) {
        candidate.kept = true;
        changed = true;
        for (const ref of referencedIdentifiers(candidate.text)) used.add(ref);
      }
    }
  }

  for (const candidate of candidates)
    if (!candidate.kept && !isInertDeclaration(candidate.statement))
      throw new StudioError(
        "This template contains module-level setup statements, so its layout cannot be safely reused.",
      );

  return {
    declarations: candidates.filter((candidate) => candidate.kept).map((candidate) => candidate.text),
    used,
  };
}

function isInertDeclaration(statement: ts.Statement): boolean {
  if (
    ts.isFunctionDeclaration(statement) ||
    ts.isInterfaceDeclaration(statement) ||
    ts.isTypeAliasDeclaration(statement)
  ) return true;
  if (!ts.isVariableStatement(statement) || (statement.declarationList.flags & ts.NodeFlags.Using) !== 0)
    return false;
  return statement.declarationList.declarations.every((declaration) =>
    ts.isIdentifier(declaration.name) &&
    (!declaration.initializer || isInertExpression(declaration.initializer)),
  );
}

function isInertExpression(expression: ts.Expression): boolean {
  if (
    ts.isIdentifier(expression) ||
    ts.isLiteralExpression(expression) ||
    ts.isArrowFunction(expression) ||
    ts.isFunctionExpression(expression) ||
    expression.kind === ts.SyntaxKind.TrueKeyword ||
    expression.kind === ts.SyntaxKind.FalseKeyword ||
    expression.kind === ts.SyntaxKind.NullKeyword
  ) return true;
  if (
    ts.isParenthesizedExpression(expression) ||
    ts.isAsExpression(expression) ||
    ts.isTypeAssertionExpression(expression) ||
    ts.isSatisfiesExpression(expression) ||
    ts.isNonNullExpression(expression)
  ) return isInertExpression(expression.expression);
  if (ts.isArrayLiteralExpression(expression))
    return expression.elements.every((element) => ts.isOmittedExpression(element) || isInertExpression(element));
  if (ts.isObjectLiteralExpression(expression))
    return expression.properties.every((property) =>
      (ts.isShorthandPropertyAssignment(property) && !property.objectAssignmentInitializer) ||
      (ts.isPropertyAssignment(property) && !ts.isComputedPropertyName(property.name) &&
        isInertExpression(property.initializer)),
    );
  return false;
}

/** Import lines whose bindings are still referenced by the rewritten component or its kept helpers. */
function keepUsedImports(file: ts.SourceFile, source: string, used: Set<string>): string[] {
  const kept: string[] = [];
  for (const statement of file.statements) {
    if (!ts.isImportDeclaration(statement) || !statement.importClause) continue;
    const clause = statement.importClause;
    const names: string[] = [];
    if (clause.name) names.push(clause.name.text);
    if (clause.namedBindings) {
      if (ts.isNamespaceImport(clause.namedBindings)) names.push(clause.namedBindings.name.text);
      else for (const element of clause.namedBindings.elements) names.push(element.name.text);
    }
    if (names.some((name) => used.has(name)))
      kept.push(source.slice(statement.getStart(file), statement.getEnd()).trim());
  }
  return kept;
}
