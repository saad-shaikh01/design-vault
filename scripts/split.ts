import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, relative, resolve } from "node:path";
import { parseArgs } from "node:util";
import { pathToFileURL } from "node:url";
import ts from "typescript";
import * as esbuild from "esbuild";
import * as prettier from "prettier";

/**
 * Component splitter, safe mode (docs/studio-v3/PLAN.md, T2).
 * Moves top-level <section>/<header>/<footer> blocks of a page component into
 * sections/*.tsx. Default is --dry-run. --write applies the change only when
 * all proofs pass: the structure is unambiguous, no block depends on anything
 * local to the page, the type check does not gain diagnostics, and the page
 * renders to identical static HTML before and after. Otherwise it prints why
 * and changes nothing.
 */
export type SplitOpts = { file: string; write: boolean; sectionsDir?: string };
export type SplitResult = { code: number; out: string };

class Refuse extends Error {}
const refuse = (m: string): never => {
  throw new Refuse(m);
};

const BLOCK_TAGS = new Set(["section", "header", "footer"]);
const REPO = resolve(import.meta.dirname, "..");
const norm = (p: string) => p.replace(/\\/g, "/");
const relSpec = (from: string, to: string) => {
  const r = norm(relative(from, to));
  return r.startsWith(".") ? r : "./" + r;
};

type Block = {
  node: ts.JsxElement | ts.JsxSelfClosingElement;
  name: string;
  line: number;
};

function pascal(s: string): string {
  const w = s.split(/[^A-Za-z0-9]+/).filter(Boolean);
  const n = w.map((x) => x[0].toUpperCase() + x.slice(1)).join("");
  return /^[0-9]/.test(n) ? "Section" + n : n;
}

function tagOf(n: ts.JsxElement | ts.JsxSelfClosingElement): string {
  return (ts.isJsxElement(n) ? n.openingElement : n).tagName.getText();
}

function attrString(
  n: ts.JsxElement | ts.JsxSelfClosingElement,
  name: string,
): string | undefined {
  const el = ts.isJsxElement(n) ? n.openingElement : n;
  for (const a of el.attributes.properties) {
    if (
      ts.isJsxAttribute(a) &&
      a.name.getText() === name &&
      a.initializer &&
      ts.isStringLiteral(a.initializer)
    )
      return a.initializer.text;
  }
  return undefined;
}

/** Resolve the default-exported component's function node. */
function findComponent(sf: ts.SourceFile): ts.FunctionLikeDeclaration {
  let found: ts.FunctionLikeDeclaration | undefined;
  let exportedName: string | undefined;
  for (const st of sf.statements) {
    if (
      ts.isFunctionDeclaration(st) &&
      st.modifiers?.some((m) => m.kind === ts.SyntaxKind.DefaultKeyword)
    )
      found = st;
    if (ts.isExportAssignment(st) && !st.isExportEquals) {
      if (ts.isIdentifier(st.expression)) exportedName = st.expression.text;
      else if (
        ts.isArrowFunction(st.expression) ||
        ts.isFunctionExpression(st.expression)
      )
        found = st.expression;
    }
  }
  if (!found && exportedName) {
    for (const st of sf.statements) {
      if (ts.isFunctionDeclaration(st) && st.name?.text === exportedName)
        found = st;
      if (ts.isVariableStatement(st))
        for (const d of st.declarationList.declarations)
          if (
            ts.isIdentifier(d.name) &&
            d.name.text === exportedName &&
            d.initializer &&
            (ts.isArrowFunction(d.initializer) ||
              ts.isFunctionExpression(d.initializer))
          )
            found = d.initializer;
    }
  }
  if (!found) refuse("no default-exported function component found");
  return found!;
}

function singleReturn(fn: ts.FunctionLikeDeclaration): ts.Expression {
  if (fn.modifiers?.some((m) => m.kind === ts.SyntaxKind.AsyncKeyword))
    refuse("component is async; render proof cannot cover it");
  if (fn.parameters.length > 0)
    refuse("component takes props or params; safe mode only splits parameterless pages");
  const body = fn.body;
  if (!body) return refuse("component has no body");
  if (!ts.isBlock(body!)) return body as ts.Expression;
  const returns: ts.ReturnStatement[] = [];
  const visit = (n: ts.Node) => {
    if (ts.isFunctionLike(n) && n !== fn) return;
    if (ts.isReturnStatement(n)) returns.push(n);
    ts.forEachChild(n, visit);
  };
  visit(body);
  const last = body.statements[body.statements.length - 1];
  if (returns.length !== 1 || last !== returns[0] || !returns[0].expression)
    refuse("component must have exactly one return, as its last statement");
  return returns[0].expression!;
}

const unparen = (e: ts.Expression): ts.Expression =>
  ts.isParenthesizedExpression(e) ? unparen(e.expression) : e;

function jsxChildren(n: ts.Node): readonly ts.JsxChild[] {
  if (ts.isJsxElement(n) || ts.isJsxFragment(n)) return n.children;
  return [];
}

function containsBlockTag(n: ts.Node): boolean {
  let hit = false;
  const v = (x: ts.Node) => {
    if (hit) return;
    if (
      (ts.isJsxElement(x) || ts.isJsxSelfClosingElement(x)) &&
      BLOCK_TAGS.has(tagOf(x))
    )
      hit = true;
    else ts.forEachChild(x, v);
  };
  v(n);
  return hit;
}

function findBlocks(sf: ts.SourceFile, root: ts.Expression): Block[] {
  const top = unparen(root);
  if (!ts.isJsxElement(top) && !ts.isJsxFragment(top))
    return refuse("page does not return a JSX element or fragment");
  const found: (ts.JsxElement | ts.JsxSelfClosingElement)[] = [];
  const walk = (n: ts.Node) => {
    for (const c of jsxChildren(n)) {
      if (ts.isJsxElement(c) || ts.isJsxSelfClosingElement(c)) {
        if (BLOCK_TAGS.has(tagOf(c))) found.push(c);
        else walk(c);
      } else if (ts.isJsxFragment(c)) walk(c);
      else if (ts.isJsxExpression(c) && containsBlockTag(c))
        refuse(
          `ambiguous: a section is produced by an expression at line ${sf.getLineAndCharacterOfPosition(c.getStart()).line + 1}`,
        );
    }
  };
  walk(top);
  if (found.length === 0)
    refuse("no top-level <section>, <header> or <footer> blocks found");
  return nameBlocks(sf, found);
}

function nameBlocks(
  sf: ts.SourceFile,
  nodes: (ts.JsxElement | ts.JsxSelfClosingElement)[],
): Block[] {
  if (nodes.length < 2) refuse("fewer than two blocks; nothing worth splitting");
  const used = new Set<string>();
  const seenTags = new Map<string, number>();
  return nodes.map((node) => {
    const tag = tagOf(node);
    const line = sf.getLineAndCharacterOfPosition(node.getStart()).line + 1;
    const raw =
      attrString(node, "id")?.replace(/^section[-_]/i, "") ??
      attrString(node, "data-section");
    let name = raw ? pascal(raw) : "";
    if (!name) {
      const c = (seenTags.get(tag) ?? 0) + 1;
      seenTags.set(tag, c);
      if (tag === "section" || c > 1)
        refuse(
          `ambiguous: <${tag}> at line ${line} has no id or data-section to name it`,
        );
      name = pascal(tag);
    }
    if (!/^[A-Z][A-Za-z0-9]*$/.test(name))
      refuse(`cannot derive a component name for the block at line ${line}`);
    if (used.has(name)) refuse(`ambiguous: two blocks would be named ${name}`);
    used.add(name);
    return { node, name, line };
  });
}

type Analysis = {
  uses: Map<ts.ImportDeclaration, Set<ts.Node>>; // import binding nodes used per block
  perBlock: Map<Block, Map<ts.ImportDeclaration, ts.Node[]>>;
  outside: Set<ts.Node>; // import bindings referenced outside the blocks
};

function bindingNode(decl: ts.Declaration): {
  imp: ts.ImportDeclaration;
  node: ts.Node;
} | null {
  if (
    ts.isImportSpecifier(decl) ||
    ts.isImportClause(decl) ||
    ts.isNamespaceImport(decl)
  ) {
    let p: ts.Node = decl;
    while (p && !ts.isImportDeclaration(p)) p = p.parent;
    return p ? { imp: p as ts.ImportDeclaration, node: decl } : null;
  }
  return null;
}

function analyse(
  sf: ts.SourceFile,
  checker: ts.TypeChecker,
  blocks: Block[],
): Analysis {
  const perBlock = new Map<Block, Map<ts.ImportDeclaration, ts.Node[]>>();
  const outside = new Set<ts.Node>();
  const inside = (n: ts.Node, b: Block) =>
    n.getStart() >= b.node.getStart() && n.end <= b.node.end;
  const visit = (n: ts.Node) => {
    if (ts.isImportDeclaration(n)) return;
    if (ts.isIdentifier(n) && isReference(n)) {
      const sym = ts.isShorthandPropertyAssignment(n.parent)
        ? checker.getShorthandAssignmentValueSymbol(n.parent)
        : checker.getSymbolAtLocation(n);
      const owner = blocks.find((b) => inside(n, b));
      if (!sym) {
        if (owner && !isIntrinsicTag(n))
          refuse(
            `block ${owner.name} (line ${owner.line}) uses unresolved name "${n.text}"`,
          );
      } else {
        for (const d of sym.declarations ?? []) {
          const bn = bindingNode(d);
          if (bn) {
            if (owner) {
              const m = perBlock.get(owner) ?? new Map();
              const arr = m.get(bn.imp) ?? [];
              if (!arr.includes(bn.node)) arr.push(bn.node);
              m.set(bn.imp, arr);
              perBlock.set(owner, m);
            } else outside.add(bn.node);
          } else if (owner) {
            const dsf = d.getSourceFile();
            if (dsf === sf && !inside(d, owner))
              refuse(
                `block ${owner.name} (line ${owner.line}) depends on "${n.text}", declared locally in the page`,
              );
          }
        }
      }
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return { uses: new Map(), perBlock, outside };
}

function isIntrinsicTag(n: ts.Identifier): boolean {
  const p = n.parent;
  return (
    (ts.isJsxOpeningElement(p) ||
      ts.isJsxSelfClosingElement(p) ||
      ts.isJsxClosingElement(p)) &&
    p.tagName === n &&
    /^[a-z]/.test(n.text)
  );
}

function isReference(n: ts.Identifier): boolean {
  const p = n.parent;
  if (ts.isPropertyAccessExpression(p) && p.name === n) return false;
  if (ts.isQualifiedName(p) && p.right === n) return false;
  if (ts.isJsxAttribute(p) && p.name === n) return false;
  if (ts.isPropertyAssignment(p) && p.name === n) return false;
  if (ts.isPropertySignature(p) && p.name === n) return false;
  if (ts.isJsxNamespacedName(p)) return false;
  if (ts.isBindingElement(p) && p.propertyName === n) return false;
  return !isIntrinsicTag(n);
}

function importLine(
  imp: ts.ImportDeclaration,
  keep: ts.Node[],
  spec: string,
): string {
  const c = imp.importClause!;
  const parts: string[] = [];
  let def = "";
  let ns = "";
  const named: string[] = [];
  for (const k of keep) {
    if (ts.isImportClause(k)) def = k.name!.text;
    else if (ts.isNamespaceImport(k)) ns = "* as " + k.name.text;
    else if (ts.isImportSpecifier(k))
      named.push(
        (k.isTypeOnly ? "type " : "") +
          (k.propertyName ? k.propertyName.text + " as " : "") +
          k.name.text,
      );
  }
  if (def) parts.push(def);
  if (ns) parts.push(ns);
  if (named.length) parts.push("{ " + named.join(", ") + " }");
  return `import ${c.isTypeOnly ? "type " : ""}${parts.join(", ")} from ${JSON.stringify(spec)};`;
}

function allBindings(imp: ts.ImportDeclaration): ts.Node[] {
  const c = imp.importClause;
  if (!c) return [];
  const out: ts.Node[] = [];
  if (c.name) out.push(c);
  if (c.namedBindings) {
    if (ts.isNamespaceImport(c.namedBindings)) out.push(c.namedBindings);
    else out.push(...c.namedBindings.elements);
  }
  return out;
}

/** Binding nodes: ImportClause stands for the default binding only. */
function isDefaultBinding(n: ts.Node) {
  return ts.isImportClause(n);
}

type Plan = {
  files: Map<string, string>; // absolute path -> new content
  created: string[];
};

async function format(path: string, text: string): Promise<string> {
  try {
    const cfg = (await prettier.resolveConfig(path)) ?? {};
    return await prettier.format(text, { ...cfg, filepath: path });
  } catch {
    return text;
  }
}

async function buildPlan(
  file: string,
  src: string,
  sectionsDir: string,
  program: ts.Program,
): Promise<Plan> {
  const sf = program.getSourceFile(file)!;
  const checker = program.getTypeChecker();
  const fn = findComponent(sf);
  const blocks = findBlocks(sf, singleReturn(fn));
  const a = analyse(sf, checker, blocks);

  const idents = new Set<string>();
  const collect = (n: ts.Node) => {
    if (ts.isIdentifier(n)) idents.add(n.text);
    ts.forEachChild(n, collect);
  };
  collect(sf);
  for (const b of blocks)
    if (idents.has(b.name))
      refuse(`name ${b.name} already used in the page; rename the block id`);

  const pageDir = dirname(file);
  const clientDir =
    sf.statements[0] &&
    ts.isExpressionStatement(sf.statements[0]) &&
    ts.isStringLiteral(sf.statements[0].expression) &&
    sf.statements[0].expression.text === "use client";

  const files = new Map<string, string>();
  const created: string[] = [];
  for (const b of blocks) {
    const target = join(sectionsDir, b.name + ".tsx");
    if (existsSync(target)) refuse(`${norm(relative(REPO, target))} already exists`);
    const lines: string[] = [];
    for (const [imp, keep] of a.perBlock.get(b) ?? []) {
      const s = (imp.moduleSpecifier as ts.StringLiteral).text;
      const spec = s.startsWith(".")
        ? relSpec(sectionsDir, resolve(pageDir, s))
        : s;
      lines.push(importLine(imp, keep, spec));
    }
    const body = b.node.getText(sf);
    files.set(
      target,
      (clientDir ? '"use client";\n\n' : "") +
        lines.join("\n") +
        `\n\nexport default function ${b.name}() {\n  return (\n    ${body}\n  );\n}\n`,
    );
    created.push(target);
  }

  // page edits
  type Edit = { start: number; end: number; text: string };
  const edits: Edit[] = [];
  for (const b of blocks)
    edits.push({
      start: b.node.getStart(),
      end: b.node.end,
      text: `<${b.name} />`,
    });
  const imports = sf.statements.filter(ts.isImportDeclaration);
  const usedInBlocks = new Set<ts.Node>();
  for (const m of a.perBlock.values())
    for (const arr of m.values()) arr.forEach((x) => usedInBlocks.add(x));
  const newImports = blocks
    .map(
      (b) =>
        `import ${b.name} from ${JSON.stringify(relSpec(pageDir, join(sectionsDir, b.name)))};`,
    )
    .join("\n");
  const last = imports[imports.length - 1];
  for (const imp of imports) {
    const all = allBindings(imp);
    const drop = all.filter((x) => usedInBlocks.has(x) && !a.outside.has(x));
    let text: string | null = null;
    if (drop.length === all.length && drop.length > 0) text = "";
    else if (drop.length > 0) {
      const keep = all.filter((x) => !drop.includes(x));
      text = importLine(imp, keep, (imp.moduleSpecifier as ts.StringLiteral).text);
    }
    const isLast = imp === last;
    if (text !== null || isLast)
      edits.push({
        start: imp.getStart(),
        end: imp.end,
        text:
          (text ?? imp.getText(sf)) +
          (isLast ? (text === "" ? "" : "\n") + newImports : ""),
      });
  }
  if (!last) {
    const first = sf.statements[0];
    const at = clientDir ? first.end : 0;
    edits.push({
      start: at,
      end: at,
      text: (clientDir ? "\n\n" : "") + newImports + "\n\n",
    });
  }
  let out = src;
  for (const e of edits.sort((x, y) => y.start - x.start))
    out = out.slice(0, e.start) + e.text + out.slice(e.end);
  files.set(file, out);
  void isDefaultBinding;
  return { files, created };
}

function compilerOptions(): ts.CompilerOptions {
  const cfgPath = join(REPO, "tsconfig.json");
  const raw = ts.readConfigFile(cfgPath, ts.sys.readFile);
  const parsed = ts.parseJsonConfigFileContent(raw.config, ts.sys, REPO);
  return {
    ...parsed.options,
    noEmit: true,
    incremental: false,
    composite: false,
    plugins: undefined,
  };
}

function makeProgram(
  roots: string[],
  virt: Map<string, string>,
): ts.Program {
  const options = compilerOptions();
  const host = ts.createCompilerHost(options);
  const k = (p: string) => norm(resolve(p));
  const AMB = k(join(REPO, "split-ambient.d.ts"));
  const v = new Map([...virt].map(([p, t]) => [k(p), t]));
  v.set(
    AMB,
    'declare module "*.module.css" { const c: Record<string, string>; export default c; }\n' +
      'declare module "*.css";\n' +
      'declare module "*.svg" { const s: { src: string } | string; export default s; }\n' +
      'declare module "*.png" { const s: { src: string } | string; export default s; }\n' +
      'declare module "*.jpg" { const s: { src: string } | string; export default s; }\n' +
      'declare module "*.webp" { const s: { src: string } | string; export default s; }\n',
  );
  const gs = host.getSourceFile.bind(host);
  host.getSourceFile = (name, lang, ...rest) => {
    const t = v.get(k(name));
    return t !== undefined
      ? ts.createSourceFile(name, t, lang, true)
      : gs(name, lang, ...rest);
  };
  const fe = host.fileExists.bind(host);
  host.fileExists = (n) => v.has(k(n)) || fe(n);
  const de = host.directoryExists?.bind(host);
  host.directoryExists = (d) =>
    [...v.keys()].some((x) => x.startsWith(k(d) + "/")) || (de ? de(d) : true);
  const rf = host.readFile.bind(host);
  host.readFile = (n) => v.get(k(n)) ?? rf(n);
  return ts.createProgram([...roots, AMB], options, host);
}

function diagCounts(program: ts.Program, files: string[]): Map<number, number> {
  const m = new Map<number, number>();
  for (const f of files) {
    const sf = program.getSourceFile(f);
    if (!sf) continue;
    for (const d of [
      ...program.getSyntacticDiagnostics(sf),
      ...program.getSemanticDiagnostics(sf),
    ])
      m.set(d.code, (m.get(d.code) ?? 0) + 1);
  }
  return m;
}

async function render(
  entry: string,
  virt: Map<string, string>,
): Promise<string> {
  const k = (p: string) => norm(resolve(p));
  const v = new Map([...virt].map(([p, t]) => [k(p), t]));
  const stub = (body: string) => ({ contents: body, loader: "js" as const });
  const plugin: esbuild.Plugin = {
    name: "split-proof",
    setup(b) {
      b.onResolve({ filter: /.*/ }, (args) => {
        if (args.kind === "entry-point") return { path: k(entry), namespace: "virt" };
        const s = args.path;
        if (/\.(css|scss|sass)$/.test(s)) return { path: s, namespace: "stub-css" };
        if (/\.(png|jpe?g|webp|avif|gif|svg|ico|woff2?|ttf|mp4|webm)$/.test(s))
          return { path: s, namespace: "stub-asset" };
        if (/^next\/(link|image|navigation|font\/.*|dynamic|script)$/.test(s))
          return { path: s, namespace: "stub-next" };
        if (s.startsWith(".") || s.startsWith("@/")) {
          const base = s.startsWith("@/")
            ? resolve(REPO, s.slice(2))
            : resolve(args.resolveDir, s);
          for (const ext of ["", ".tsx", ".ts", "/index.tsx", "/index.ts"]) {
            const c = k(base + ext);
            if (v.has(c)) return { path: c, namespace: "virt" };
          }
          for (const ext of ["", ".tsx", ".ts", ".js", ".json", "/index.tsx", "/index.ts"]) {
            const c = base + ext;
            if (existsSync(c) && !/[\\/]$/.test(c) && statSync(c).isFile())
              return { path: resolve(c) };
          }
        }
        return undefined;
      });
      b.onLoad({ filter: /.*/, namespace: "virt" }, (args) => ({
        contents: v.get(args.path)!,
        loader: "tsx",
        resolveDir: dirname(args.path),
      }));
      b.onLoad({ filter: /.*/, namespace: "stub-css" }, () =>
        stub(
          `module.exports = new Proxy({}, { get: (_, k) => k === "__esModule" ? false : String(k) });`,
        ),
      );
      b.onLoad({ filter: /.*/, namespace: "stub-asset" }, (a) =>
        stub(`module.exports = { src: ${JSON.stringify(a.path)}, default: ${JSON.stringify(a.path)} };`),
      );
      b.onLoad({ filter: /.*/, namespace: "stub-next" }, (a) =>
        stub(
          `const R = require("react");
const Link = ({ href, children, ...p }) => R.createElement("a", { href: String(href), ...p }, children);
const Image = ({ src, alt, ...p }) => R.createElement("img", { src: typeof src === "string" ? src : src?.src, alt, ...p });
const font = () => ({ className: "font", variable: "font", style: {} });
module.exports = new Proxy({ default: ${/link/.test(a.path) ? "Link" : /image/.test(a.path) ? "Image" : "(() => null)"}, __esModule: true }, {
  get: (t, k) => k in t ? t[k] : font,
});`,
        ),
      );
    },
  };
  const res = await esbuild.build({
    entryPoints: [k(entry)],
    bundle: true,
    write: false,
    platform: "node",
    format: "cjs",
    jsx: "automatic",
    external: ["react", "react-dom", "react/jsx-runtime", "react/jsx-dev-runtime"],
    plugins: [plugin],
    logLevel: "silent",
    tsconfig: join(REPO, "tsconfig.json"),
  });
  const code = res.outputFiles[0].text;
  const req = createRequire(join(REPO, "package.json"));
  const mod = { exports: {} as Record<string, unknown> };
  new Function("module", "exports", "require", code)(mod, mod.exports, req);
  const Comp = (mod.exports.default ?? mod.exports) as () => unknown;
  const React = req("react");
  const { renderToStaticMarkup } = req("react-dom/server");
  return renderToStaticMarkup(React.createElement(Comp));
}

function errText(e: unknown): string {
  const er = (e as { errors?: { text: string }[] }).errors?.[0]?.text;
  return (er ?? (e as Error).message).split("\n")[0];
}

export async function split(o: SplitOpts): Promise<SplitResult> {
  const file = resolve(o.file);
  const lines: string[] = [];
  try {
    if (!existsSync(file) || !/\.tsx$/.test(file))
      refuse(`${o.file} is not an existing .tsx file`);
    const src = readFileSync(file, "utf8");
    const sectionsDir = resolve(o.sectionsDir ?? join(dirname(file), "sections"));
    const orig = new Map([[file, src]]);
    const p0 = makeProgram([file], orig);
    const plan = await buildPlan(file, src, sectionsDir, p0);

    // format everything that will be written
    const next = new Map<string, string>();
    for (const [p, t] of plan.files) next.set(p, await format(p, t));

    // proof 1: type check must not gain diagnostics
    const base = diagCounts(p0, [file]);
    const p1 = makeProgram([...next.keys()], next);
    const after = diagCounts(p1, [...next.keys()]);
    for (const [code, n] of after)
      if (n > (base.get(code) ?? 0))
        refuse(`type check would gain TS${code} diagnostics (${n} vs ${base.get(code) ?? 0}); nothing changed`);
    const baseTotal = [...base.values()].reduce((x, y) => x + y, 0);

    // proof 2: identical static render
    let before: string;
    let afterHtml: string;
    try {
      before = await render(file, orig);
    } catch (e) {
      return refuse(`render proof unavailable for the original page: ${errText(e)}`);
    }
    try {
      afterHtml = await render(file, next);
    } catch (e) {
      return refuse(`split page fails to render: ${errText(e)}`);
    }
    if (before !== afterHtml)
      refuse("rendered HTML differs after the split; nothing changed");

    lines.push(
      `split: ${norm(relative(process.cwd(), file))} -> ${plan.created.length} sections`,
    );
    for (const c of plan.created) lines.push(`  + ${norm(relative(process.cwd(), c))}`);
    lines.push(
      `proof: type check ok (${baseTotal} baseline diagnostics, none added), render identical (${before.length} bytes)`,
    );
    if (o.write) {
      mkdirSync(sectionsDir, { recursive: true });
      for (const [p, t] of next) writeFileSync(p, t);
      lines.push("written.");
    } else lines.push("dry-run: nothing written. Re-run with --write to apply.");
    return { code: 0, out: lines.join("\n") };
  } catch (e) {
    if (e instanceof Refuse)
      return { code: 1, out: `refused: ${e.message}\nnothing changed.` };
    return { code: 1, out: `refused: unexpected error: ${(e as Error).message}\nnothing changed.` };
  }
}

export async function run(argv: string[]): Promise<SplitResult> {
  let values;
  try {
    values = parseArgs({
      args: argv,
      options: {
        file: { type: "string" },
        "dry-run": { type: "boolean", default: false },
        write: { type: "boolean", default: false },
        "sections-dir": { type: "string" },
      },
    }).values;
  } catch (e) {
    return { code: 2, out: (e as Error).message };
  }
  if (!values.file) return { code: 2, out: "usage: npm run split -- --file path/to/Page.tsx [--dry-run | --write] [--sections-dir DIR]" };
  if (values.write && values["dry-run"])
    return { code: 2, out: "use either --dry-run or --write, not both" };
  return split({
    file: values.file,
    write: !!values.write,
    sectionsDir: values["sections-dir"],
  });
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  run(process.argv.slice(2)).then((r) => {
    console.log(r.out);
    process.exitCode = r.code;
  });
}
