// A consumer cannot deep-import past the `exports` map, so a type that an exported
// signature names has to be exported too, or nobody can write its name.
import assert from "node:assert/strict";
import { dirname, join, sep } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const dist = join(dirname(fileURLToPath(import.meta.url)), "..", "dist");

test("every type a public signature names can be imported", () => {
  const roots = ["index.d.ts", join("specimen", "render.d.ts")].map((file) => join(dist, file));
  const program = ts.createProgram(roots, { module: ts.ModuleKind.NodeNext, moduleResolution: ts.ModuleResolutionKind.NodeNext, target: ts.ScriptTarget.ES2022, skipLibCheck: true });
  const checker = program.getTypeChecker();
  const real = (symbol) => (symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol);

  const exported = new Set();
  for (const root of roots) {
    const module = checker.getSymbolAtLocation(program.getSourceFile(root));
    for (const symbol of checker.getExportsOfModule(module)) exported.add(real(symbol));
  }
  // `export * as craft` exports a namespace: what it holds is public under its name.
  for (const symbol of exported) {
    if (symbol.flags & ts.SymbolFlags.Module) for (const member of checker.getExportsOfModule(symbol)) exported.add(real(member));
  }

  const own = (symbol) => symbol.declarations?.some((d) => d.getSourceFile().fileName.startsWith(dist.split(sep).join("/")));
  const unnameable = new Set();
  let references = 0;
  const walk = (node, from) => {
    const name = ts.isTypeReferenceNode(node) ? node.typeName : ts.isTypeQueryNode(node) ? node.exprName : ts.isExpressionWithTypeArguments(node) ? node.expression : ts.isImportTypeNode(node) ? node.qualifier : undefined;
    const found = name && checker.getSymbolAtLocation(name);
    // What cannot be read cannot be checked, so it fails too.
    if (name && !found) unnameable.add(`an unresolved reference ${name.getText()}, named by ${from}`);
    if (ts.isImportTypeNode(node) && !node.qualifier) unnameable.add(`a whole module ${node.argument.getText()}, named by ${from}`);
    if (found) {
      const symbol = real(found);
      if (own(symbol) && !(symbol.flags & ts.SymbolFlags.TypeParameter)) {
        references += 1;
        if (!exported.has(symbol)) unnameable.add(`${symbol.name}, named by ${from}`);
      }
    }
    ts.forEachChild(node, (child) => walk(child, from));
  };
  for (const symbol of exported) {
    if (symbol.flags & ts.SymbolFlags.Module) continue;
    for (const declaration of symbol.declarations ?? []) walk(declaration, symbol.name);
  }

  assert.ok(references > 0, "no type reference was resolved, so nothing was checked");
  assert.deepEqual([...unnameable].sort(), []);
});
