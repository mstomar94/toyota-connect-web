import fs from "node:fs";
import path from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";

const root = path.resolve(import.meta.dirname, "../src");
/** Enumerate production modules so new imports receive the same boundary and cycle checks. */
function modules(directory: string): string[] {
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const file = path.join(directory, entry.name);
    return entry.isDirectory()
      ? modules(file)
      : /\.tsx?$/.test(file) && !file.includes(".test.")
        ? [file]
        : [];
  });
}
const files = modules(root);
const edges = new Map<string, string[]>();
for (const file of files) {
  const source = ts.createSourceFile(
    file,
    fs.readFileSync(file, "utf8"),
    ts.ScriptTarget.Latest,
    true,
  );
  const dependencies: string[] = [];
  /** Inspect imports, re-exports, and dynamic imports so cycles cannot hide behind compatibility facades. */
  function visit(node: ts.Node) {
    const specifier =
      ts.isImportDeclaration(node) || ts.isExportDeclaration(node)
        ? node.moduleSpecifier
        : ts.isCallExpression(node) &&
            node.expression.kind === ts.SyntaxKind.ImportKeyword
          ? node.arguments[0]
          : undefined;
    if (
      specifier &&
      ts.isStringLiteral(specifier) &&
      specifier.text.startsWith(".")
    ) {
      const target = path.resolve(path.dirname(file), specifier.text);
      const resolved = [
        target,
        target + ".ts",
        target + ".tsx",
        path.join(target, "index.ts"),
        path.join(target, "index.tsx"),
      ].find((candidate) => files.includes(candidate));
      if (resolved) dependencies.push(resolved);
      else if (!specifier.text.endsWith(".css"))
        throw new Error(
          `Unresolved production dependency: ${file} -> ${specifier.text}`,
        );
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
  edges.set(file, dependencies);
}
/** Compare portable relative module paths in actionable assertion messages. */
function relative(file: string) {
  return path.relative(root, file).replaceAll(path.sep, "/");
}

describe("application dependency boundaries", () => {
  it("keeps domain, service, and shared layers independent of composition and feature owners", () => {
    const violations: string[] = [];
    for (const [file, dependencies] of edges) {
      const source = relative(file).split("/")[0];
      const allowed =
        source === "domain"
          ? ["domain"]
          : source === "services"
            ? ["services", "domain"]
            : source === "shared"
              ? ["shared", "domain", "services"]
              : source === "features"
                ? ["features", "shared", "domain", "services"]
                : null;
      if (allowed)
        for (const dependency of dependencies)
          if (!allowed.includes(relative(dependency).split("/")[0]))
            violations.push(`${relative(file)} -> ${relative(dependency)}`);
    }
    expect(violations).toEqual([]);
  });
  it("allows only the established explicit feature composition dependencies", () => {
    const allowed = new Set([
      "account:auth",
      "account:catalog",
      "garage:catalog",
    ]);
    const violations: string[] = [];
    for (const [file, dependencies] of edges) {
      const [, feature] = relative(file).split("/");
      if (!relative(file).startsWith("features/")) continue;
      for (const dependency of dependencies) {
        const [layer, target] = relative(dependency).split("/");
        if (
          layer === "features" &&
          feature !== target &&
          !allowed.has(`${feature}:${target}`)
        )
          violations.push(`${relative(file)} -> ${relative(dependency)}`);
      }
    }
    expect(violations).toEqual([]);
  });
  it("has no circular production imports, including type-only edges and compatibility exports", () => {
    const visited = new Set<string>();
    const active: string[] = [];
    /** Traverse each dependency once and report the complete cycle rather than an arbitrary file-size rule. */
    function visit(file: string) {
      const index = active.indexOf(file);
      if (index >= 0)
        throw new Error(
          active.slice(index).concat(file).map(relative).join(" -> "),
        );
      if (visited.has(file)) return;
      active.push(file);
      for (const dependency of edges.get(file) || []) visit(dependency);
      active.pop();
      visited.add(file);
    }
    for (const file of files) visit(file);
  });
  it("keeps the application entry limited to composition and excludes synthetic adapters from production", () => {
    expect(
      edges
        .get(path.join(root, "App.tsx"))
        ?.every((file) => relative(file).startsWith("app/")),
    ).toBe(true);
    expect(
      files.filter((file) =>
        /(?:^|\/)(?:demo|mocks?|fixtures)(?:\/|\.)/i.test(relative(file)),
      ),
    ).toEqual([]);
  });
});
