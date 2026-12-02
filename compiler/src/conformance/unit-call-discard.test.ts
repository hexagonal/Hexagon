import { describe, expect, test } from "vitest";

import { compileFiles } from "../support/test-project.js";

/**
 * Conformance for **FFI Part 6 §3.2's discard at the call** (#988): every call
 * Hexagon types `Unit` discards its result, so a foreign function that returns
 * something never puts that value in a `Unit` position.
 *
 * The leak this closes reached a foreign function **value** — not a direct
 * `extern fun` call, whose module-level wrapper has always discarded — held at
 * a type whose result is `Unit`: a function-typed extern result, a record
 * field, a `Nullable`, a callback JavaScript hands over or hands back, the
 * captured-collection wrapper. Its result became the `Unit` (`const u = g(1)`
 * held `42`), a `()` pattern then threw `RangeError: Unexpected pattern.`, and
 * a Hexagon callback or export declared `-> Unit` returned the `42` to
 * JavaScript.
 *
 * Four claims, each a ruling of #988:
 *
 * - **The call discards.** In value position `void g(1)`; in a tail whose
 *   result is `Unit`, the statement `g(1);` with no `return` (`cb => { cb(1);
 *   }`); in statement position nothing changes. No wrapper: the value keeps
 *   its identity.
 * - **Where the discard is provably pointless, it is not written.** A Hexagon
 *   function definition whose own result is `Unit` (local or imported, `let`,
 *   `fun`, or a `let` bound to a lambda), an `extern fun` row (its wrapper
 *   discards), a receiver member (it discards at its own seat), `ignore`: the
 *   controls below are byte-identical to the emission before #988.
 * - **The capture wrapper discards** (§5.5: "`Unit` discards").
 * - **`()` tests nothing** (Pattern Matching §3: irrefutable), in every
 *   position, so no `Unit` value is ever observed inside Hexagon — including
 *   one §3.2's named limit lets generic code build from a foreign function's
 *   results (`Vector.map!(xs, g)`), which stays visible only to JavaScript.
 *
 * Every foreign function here answers `42`, so every `undefined` below is the
 * discard's and not the function's.
 */

/** Minimal ESM linker: rewrite compiler-owned relative imports to data-URL modules. */
function resolveModulePath(importer: string, specifier: string): string | undefined {
  if (!specifier.startsWith("./") && !specifier.startsWith("../")) return undefined;
  const directory = importer.slice(0, Math.max(0, importer.lastIndexOf("/")));
  const parts: string[] = [];
  for (const part of `${directory}/${specifier}`.split("/")) {
    if (part === "" || part === ".") continue;
    if (part === "..") parts.pop();
    else parts.push(part);
  }
  const path = `/${parts.join("/")}`;
  return path.endsWith(".js") ? `${path.slice(0, -3)}.hex` : path;
}

function link(
  javascript: string,
  importerPath: string,
  moduleUrls: ReadonlyMap<string, string>,
  foreignUrls: ReadonlyMap<string, string>,
): string {
  return javascript.replace(
    /^(\s*import(?:[^;\n]*?\sfrom)?\s+)(["'])([^"']+)\2;/gmu,
    (statement, prefix: string, _quote: string, specifier: string) => {
      const foreign = foreignUrls.get(specifier);
      if (foreign !== undefined) return `${prefix}${JSON.stringify(foreign)};`;
      const target = resolveModulePath(importerPath, specifier);
      const url = target === undefined ? undefined : moduleUrls.get(target);
      return url === undefined ? statement : `${prefix}${JSON.stringify(url)};`;
    },
  );
}

/** A fresh module identity per run, so no two runs share foreign state. */
let runTag = 0;

type Files = readonly (readonly [string, string])[];

/** Compiles a project with foreign modules and executes it, returning `/main.hex`'s exports. */
async function run(
  files: Files,
  foreign: Readonly<Record<string, string>>,
): Promise<Record<string, unknown>> {
  const project = compileFiles(files);
  expect(project.diagnostics.map(({ message }) => message)).toEqual([]);
  runTag += 1;
  const url = (text: string): string =>
    `data:text/javascript;charset=utf-8,${encodeURIComponent(text)}#run${runTag}`;
  const foreignUrls = new Map<string, string>();
  for (const [specifier, text] of Object.entries(foreign)) foreignUrls.set(specifier, url(text));
  const moduleUrls = new Map<string, string>();
  const runtimeGlobals = project.runtimeGlobals;
  if (runtimeGlobals !== undefined) {
    moduleUrls.set(runtimeGlobals.path.replace(/\.js$/u, ".hex"), url(runtimeGlobals.text));
  }
  for (const module of project.modules) {
    moduleUrls.set(
      module.path,
      url(link(module.javascript.text, module.path, moduleUrls, foreignUrls)),
    );
  }
  const main = project.modules.find(({ source }) => source.path === "/main.hex")!;
  return (await import(/* @vite-ignore */ moduleUrls.get(main.path)!)) as Record<string, unknown>;
}

/** `/main.hex`'s JavaScript, after asserting the project compiled clean. */
function emitted(files: Files): string {
  const project = compileFiles(files);
  expect(project.diagnostics.map(({ message }) => message)).toEqual([]);
  return project.modules.find(({ source }) => source.path === "/main.hex")!.javascript.text;
}

/** The emitted lines that bind or open one of `/main.hex`'s own names. */
function line(javascript: string, name: string): string {
  const found = javascript.split("\n").find((text) => text.startsWith(`const ${name} =`));
  if (found === undefined) throw new Error(`no line for ${name}`);
  return found;
}

/** Every foreign function answers `42`; the callers report what their callback answered. */
const WORLD = `
export const mk = () => (x) => 42;
export const mk0 = () => () => 42;
export const rec = () => ({ run: (x) => 42 });
export const maybe = () => (x) => 42;
export const mkA = () => (xs) => 42;
export const mkArr = () => [1];
export const withCb = (k) => k((x) => 42);
export const lit = (f) => f(1);
export const keep = (f) => f;
export const same = (a, b) => a === b;
`;

const EXTERNS = `extern from "world"
    fun mk() ->! (Int ->! Unit)
    fun mk0() ->! (() ->! Unit)
    fun rec() ->! { run: Int ->! Unit }
    fun maybe() ->! Nullable(Int ->! Unit)
    fun mkA() ->! (Array(Int) ->! Unit)
    fun mkArr() ->! Array(Int)
    fun withCb(k: (Int ->! Unit) ->! Unit) ->! JsValue
    fun lit(k: Int ->! Unit) ->! JsValue
    fun keep(k: Int ->! Unit) ->! (Int ->! Unit)
    fun same(a: Int ->! Unit, b: Int ->! Unit) -> Bool
`;

const LEAKS = `module Main

${EXTERNS}
let g = mk!()
let u: Unit = g!(1)
export let raw: Unit = u
export let viaJs: JsValue = JsValue.from(u)
export let some: Option(Unit) = Some(u)
export let pair: (Unit, Int) = (u, 1)
export let matched: String =
    match u with
        () => "unit"
export let tupleMatched: String =
    match (u, 1) with
        ((), 1) => "tuple"
        _ => "fell through"
let r = rec!()
export let field: Unit = r.run!(1)
export let nullable: Unit =
    match Nullable.toOption(maybe!()) with
        Some(f) => f!(1)
        None => ()
let ga = mkA!()
export let captured: Unit = ga!(mkArr!())
let back = keep!(g)
export let handedBack: Unit = back!(1)
export let sameObject: Bool = same(back, g)
let g0 = mk0!()
let apply<a>(f: () ->! a): a = f!()
export let generic: Unit = apply!(g0)
`;

describe("a foreign function value's `Unit` result is discarded at the call", () => {
  test("every leaking shape answers `undefined`, and `()` takes its arm", async () => {
    const main = await run([["/main.hex", LEAKS]], { world: WORLD });
    expect(main.raw).toBeUndefined();
    expect(main.viaJs).toBeUndefined();
    expect(main.some).toEqual({ tag: "Some", value: undefined });
    expect(main.pair).toEqual([undefined, 1]);
    expect(main.matched).toBe("unit");
    expect(main.tupleMatched).toBe("tuple");
    expect(main.field).toBeUndefined();
    expect(main.nullable).toBeUndefined();
    expect(main.captured).toBeUndefined();
    expect(main.handedBack).toBeUndefined();
    expect(main.generic).toBeUndefined();
    // No wrapper: the value handed back is the foreign object itself (§5.3).
    expect(main.sameObject).toBe(true);
  });

  test("value position emits `void` at the call; the value itself is untouched", () => {
    const javascript = emitted([["/main.hex", LEAKS]]);
    expect(line(javascript, "u")).toBe("const u = void g(1);");
    expect(line(javascript, "field")).toBe("const field = void (r.run)(1);");
    expect(line(javascript, "captured")).toBe("const captured = void ga(mkArr());");
    expect(line(javascript, "handedBack")).toBe("const handedBack = void back(1);");
    expect(line(javascript, "back")).toBe("const back = keep(g);");
    // A generic function whose result is a variable, called at `Unit`.
    expect(line(javascript, "generic")).toBe("const generic = void apply(g0);");
    expect(line(javascript, "apply")).toBe("const apply = f => f();");
  });

  test("the capture wrapper discards a `Unit` result (§5.5)", () => {
    const javascript = emitted([["/main.hex", LEAKS]]);
    expect(javascript).toContain(`{ k: "function", p: [1], r: null, u: true }`);
    expect(javascript).toContain("        if (__signature.u === true) return;\n");
  });
});

describe("constraint members and pipes discard too", () => {
  // A member's honor is whatever the instance wrote, so a call through a
  // member is not known to answer `undefined`; a pipe stage is the call it
  // desugars to.
  const MEMBERS = `module Main

${EXTERNS}
let g = mk!()
constraint Sink<a> =
    put(x: a) ->! Unit
honor Sink<Int> =
    put(x) = g!(x)
let send<a: Sink>(x: a): Unit = put!(x)
let one: Int = 1
export let viaMember: Unit = send!(one)
export let memberDirect: Unit = put!(one)
export let piped: Unit = one |> g!
`;

  test("each answers `undefined`", async () => {
    const main = await run([["/main.hex", MEMBERS]], { world: WORLD });
    expect(main.viaMember).toBeUndefined();
    expect(main.memberDirect).toBeUndefined();
    expect(main.piped).toBeUndefined();
    const javascript = emitted([["/main.hex", MEMBERS]]);
    expect(line(javascript, "send")).toBe("const send = (x, __Sink_a) => { put(x, __Sink_a); };");
    expect(line(javascript, "memberDirect")).toBe("const memberDirect = void __Sink_Int_put(one);");
    expect(line(javascript, "piped")).toBe("const piped = void g(one);");
  });
});

const TAILS = `module Main

${EXTERNS}
let g = mk!()
let flag = True
let run(cb: Int ->! Unit): Unit = cb!(1)
let runBlock(cb: Int ->! Unit): Unit =
    cb!(1)
    cb!(2)
let runIf(cb: Int ->! Unit): Unit = if flag then cb!(1) else cb!(2)
let runMatch(cb: Int ->! Unit): Unit =
    match Some(1) with
        Some(n) => cb!(n)
        None => ()
fun runFun(cb: Int ->! Unit): Unit = cb!(1)
export let handedLambda: JsValue = withCb!(f => f!(1))
export let named: JsValue = withCb!(run)
export let block: JsValue = withCb!(runBlock)
export let ifTail: JsValue = withCb!(runIf)
export let matchTail: JsValue = withCb!(runMatch)
export let funTail: JsValue = withCb!(runFun)
export let eta: JsValue = lit!(x => g!(x))
export let wrapped(x: Int): Unit = g!(x)
`;

describe("a Hexagon function whose result is `Unit` returns nothing to JavaScript", () => {
  test("callbacks and exports whose tail calls the foreign value answer `undefined`", async () => {
    const main = await run([["/main.hex", TAILS]], { world: WORLD });
    for (const name of ["handedLambda", "named", "block", "ifTail", "matchTail", "funTail", "eta"]) {
      expect(main[name], name).toBeUndefined();
    }
    expect((main.wrapped as (x: number) => unknown)(1)).toBeUndefined();
  });

  test("the tail is the statement, with no `return`", () => {
    const javascript = emitted([["/main.hex", TAILS]]);
    expect(line(javascript, "run")).toBe("const run = cb => { cb(1); };");
    expect(line(javascript, "handedLambda")).toBe("const handedLambda = withCb(f => { f(1); });");
    expect(line(javascript, "eta")).toBe("const eta = lit(x => { g(x); });");
    expect(line(javascript, "wrapped")).toBe("const wrapped = x => { g(x); };");
    expect(javascript).toContain("const runBlock = cb => {\n  cb(1);\n  cb(2);\n};");
    expect(javascript).toContain("function runFun(cb) {\n  cb(1);\n}");
    expect(javascript).not.toMatch(/return (?:cb|f|g)\(/u);
  });
});

describe("every colour and every `Unit` tail returns nothing", () => {
  const COLOURS = `module Main

extern from "world"
    fun mk() ->! (Int ->! Unit)
    fun mkT() ->! (Int ->^ Unit)
    fun mkQ() ->! (Int ->~ Unit)
let g = mk!()
let t = mkT!()
let q = mkQ!()
export let throwing(x: Int): Unit = t^(x)
export let quiet(x: Int): Unit = q~(x)
export let caught(x: Int): Unit =
    try t^(x) catch
        _ => ()
let us = Vector.map!([1], g)
-- A \`Unit\` read that generic code filled with a foreign result (§3.2's
-- named limit) is still not returned.
export let fromName(): Unit =
    match Vector.get(us, 1) with
        Some(w) => w
        None => ()
`;

  test("`->^`, `->~`, a `try` tail, and a `Unit` name in a tail answer `undefined`", async () => {
    const main = await run([["/main.hex", COLOURS]], {
      world: "export const mk = () => (x) => 42;\n" +
        "export const mkT = () => (x) => 42;\nexport const mkQ = () => (x) => 42;\n",
    });
    for (const name of ["throwing", "quiet", "caught", "fromName"]) {
      expect((main[name] as (x?: number) => unknown)(1), name).toBeUndefined();
    }
    const javascript = emitted([["/main.hex", COLOURS]]);
    expect(line(javascript, "throwing")).toBe("const throwing = x => { t(x); };");
    expect(line(javascript, "quiet")).toBe("const quiet = x => { q(x); };");
    // A `Unit` `try` body is a `Unit` tail: the statement, inside the `try`.
    expect(javascript).toContain("    try {\n      t(x);\n    } catch");
    expect(javascript).not.toContain("return w;");
  });
});

describe("`()` tests nothing (Pattern Matching §3)", () => {
  // §3.2's named limit: generic code that calls a foreign function at a type
  // variable keeps its results, so `us` holds two `42`s. Nothing in Hexagon
  // can see them; JavaScript can.
  const PATTERNS = `module Main

${EXTERNS}
let g = mk!()
let us = Vector.map!([1, 2], g)
let takes((): Unit): String = "parameter"
let each(): String =
    var seen = ""
    for w in us do
        let () = w
        let matched =
            match w with
                () => "match"
        let inTuple =
            match (w, 2) with
                ((), 1) | ((), 2) => "or"
                _ => "fell through"
        let inRecord =
            match { a = w, b = 1 } with
                { a = (), b = 1 } => "record"
                _ => "fell through"
        seen := "\${seen}\${matched} \${inTuple} \${inRecord} \${takes(w)} "
    for () in us do
        seen := "\${seen}for "
    seen
export let results: String = each()
export let inConstructor: String =
    match Vector.get(us, 1) with
        Some(()) => "constructor"
        _ => "fell through"
export let visibleToJs: JsValue = JsValue.from(us)
`;

  test("every `()` takes its arm against a `Unit` that is secretly `42`", async () => {
    const main = await run([["/main.hex", PATTERNS]], { world: WORLD });
    expect(main.results).toBe("match or record parameter match or record parameter for for ");
    expect(main.inConstructor).toBe("constructor");
    // The named limit, pinned as it behaves: the structure carries the
    // foreign results out to JavaScript.
    expect([...(main.visibleToJs as Iterable<unknown>)]).toEqual([42, 42]);
  });

  test("no `=== undefined` test is emitted for `()`", () => {
    const javascript = emitted([["/main.hex", PATTERNS]]);
    // The module's own code, past the runtime helpers, which test `undefined`
    // for their own reasons.
    expect(javascript.slice(javascript.indexOf("const g = mk();"))).not.toContain("undefined");
  });
});

describe("an `extern let` is no callable, whatever spells its type", () => {
  // FFI Part 6 §2.4: an extern `let` whose declared type is a function type is
  // a hard error. An alias, plain, generic or imported, is that type too. Its
  // binding is the raw import, never `extern fun`'s discarding wrapper, so a
  // call of it is not exempt: the refused module still emits the discard.
  const ALIASED: Files = [
    ["/main.hex", `module Main
import Lib
type F = Int ->! Unit
type Cb(a) = a ->! Unit
extern from "world"
    let cbv: F
    let cbg: Cb(Int)
    let cbl: Lib.G
    fun lit(k: Int ->! Unit) ->! JsValue
let u: Unit = cbv!(1)
let w(x: Int): Unit = cbg!(x)
export let handed: JsValue = lit!(w)
`],
    ["/Lib.hex", "module Lib\nexport type G = Int ->! Unit\n"],
  ];

  test("an alias of a function type is refused as the written-out arrow is", () => {
    const project = compileFiles(ALIASED);
    expect(project.diagnostics.map(({ message }) => message)).toEqual([
      "extern callable declarations use `fun`; `F` is a function type, so the binding is callable — " +
        "write `fun cbv(…)` with that type's parameters, arrow and result",
      "extern callable declarations use `fun`; `Cb(Int)` is a function type, so the binding is callable — " +
        "write `fun cbg(…)` with that type's parameters, arrow and result",
      "extern callable declarations use `fun`; `Lib.G` is a function type, so the binding is callable — " +
        "write `fun cbl(…)` with that type's parameters, arrow and result",
    ]);
    const javascript = project.modules.find(({ source }) => source.path === "/main.hex")!.javascript.text;
    expect(line(javascript, "u")).toBe("const u = void cbv(1);");
    expect(line(javascript, "w")).toBe("const w = x => { cbg(x); };");
  });

  test("a `Nullable` of one stays a value", () => {
    expect(compileFiles([["/main.hex", `module Main
type F = Int ->! Unit
extern from "world"
    let maybe: Nullable(F)
`]]).diagnostics).toEqual([]);
  });
});

describe("the discard is written once", () => {
  test("`ignore` of a discarded call, and `let ()` over one", async () => {
    const source = `module Main

${EXTERNS}
let g = mk!()
export let lam: Int ->! Unit = x => ignore(g!(x))
let s(x: Int): Int =
    let () = g!(x)
    let () = ()
    x
export let n: Int = s!(1)
`;
    const javascript = emitted([["/main.hex", source]]);
    expect(line(javascript, "lam")).toBe("const lam = x => void g(x);");
    expect(javascript).toContain("const s = x => {\n  g(x);\n  return x;\n};");
    const main = await run([["/main.hex", source]], { world: WORLD });
    expect((main.lam as (x: number) => unknown)(1)).toBeUndefined();
    expect(main.n).toBe(1);
  });
});

describe("a `widens` door typed `Unit` is a definition", () => {
  test("its direct call is exempt, and it answers `undefined`", async () => {
    const files: Files = [
      ["/main.hex", `module Main
import Lib
extern from "world"
    fun mk() ->! (Int ->! Unit)
export union Tag = Tag(n: Int)
let g = mk!()
widens Lib.put(x: Tag, k: Int): Unit = g!(k)
honor Lib.Sink<Tag> =
    put = widened
let t = Tag(1)
let k: Int = 2
export let viaDoor: Unit = put!(t, k)
export let viaMember: Unit = Lib.put!(t, 3)
`],
      ["/Lib.hex", "module Lib\nexport constraint Sink<a> =\n    put(x: a, k: Nat) ->! Unit\n"],
    ];
    const javascript = emitted(files);
    expect(line(javascript, "put")).toBe("const put = (x, k) => { g(k); };");
    expect(line(javascript, "viaDoor")).toBe("const viaDoor = put(t, k);");
    expect(line(javascript, "viaMember")).toBe("const viaMember = void __Sink_Tag_put(t, 3);");
    const main = await run(files, { world: WORLD });
    expect(main.viaDoor).toBeUndefined();
    expect(main.viaMember).toBeUndefined();
  });
});

describe("every `Unit` tail returns nothing, whatever its leaf reads", () => {
  // §3.2's named limit hands `hidden` a foreign `42` at `Unit`. A definition
  // typed `-> Unit` returns `undefined` through every tail form below, which
  // is what makes its calls exempt from the discard.
  const TAIL_FORMS: readonly (readonly [string, string, string])[] = [
    ["name", "(w: Unit): Unit = w", "tName(hidden)"],
    ["element", "(i: Int): Unit = us[i]", "tElement(1)"],
    ["field", "(r: { v: Unit }): Unit = r.v", "tField(box)"],
    ["parenthesized", "(w: Unit): Unit = (w)", "tParenthesized(hidden)"],
    ["ascribed", "(w: Unit): Unit = (w: Unit)", "tAscribed(hidden)"],
    ["if", "(w: Unit): Unit = if flag then w else ()", "tIf(hidden)"],
    ["if in an arm", "(w: Unit): Unit =\n    match 1 with\n        1 => if flag then w else ()\n        _ => ()", "tIfInAnArm(hidden)"],
    ["match", "(w: Unit): Unit =\n    match 1 with\n        1 => w\n        _ => ()", "tMatch(hidden)"],
    ["guarded arm", "(w: Unit): Unit =\n    match 1 with\n        n when n > 0 => w\n        _ => ()", "tGuardedArm(hidden)"],
    ["block", "(w: Unit): Unit =\n    let y = w\n    y", "tBlock(hidden)"],
    ["try of a name", "(w: Unit): Unit =\n    try w catch\n        fault e => ()", "tTryOfAName(hidden)"],
    ["try of an element", "(i: Int): Unit =\n    try us[i] catch\n        fault e => ()", "tTryOfAnElement(1)"],
    ["try of a field", "(r: { v: Unit }): Unit =\n    try r.v catch\n        fault e => ()", "tTryOfAField(box)"],
    ["catch arm", "(w: Unit): Unit =\n    try boom!() catch\n        _ => w", "tCatchArm~(hidden)"],
    ["match catch", "(w: Unit): Unit =\n    match boom!() with\n        () => ()\n    catch\n        _ => w", "tMatchCatch~(hidden)"],
    ["pipe", "(w: Unit): Unit = w |> tName", "tPipe(hidden)"],
  ];
  const name = (label: string): string =>
    "t" + label.split(" ").map((word) => word[0]!.toUpperCase() + word.slice(1)).join("");
  const LAMBDAS = `let lName = (w: Unit) => w
let lTry = (w: Unit) =>
    try w catch
        fault e => ()
`;
  const program = `module Main

extern from "world"
    fun mk() ->! (Int ->! Unit)
    fun boom() ->! Unit
let g = mk!()
let us: Vector(Unit) = Vector.map!([1, 2], g)
let flag = True
${TAIL_FORMS.map(([label, definition]) => `let ${name(label)}${definition}\n`).join("")}${LAMBDAS}let hidden = us[1]
let box = { v = us[1] }
export let seen: JsValue = JsValue.from(hidden)
export let results: Vector(JsValue) = [
${[...TAIL_FORMS.map(([, , call]) => call), "lName(hidden)", "lTry(hidden)"]
    .map((call) => `    JsValue.from(${call}),`).join("\n")}
]
`;

  test("each form answers `undefined` though its leaf holds `42`", async () => {
    const main = await run([["/main.hex", program]], {
      world: "export const mk = () => (x) => 42;\n" +
        "export const boom = () => { throw new Error(\"boom\"); };\n",
    });
    expect(main.seen).toBe(42);
    const results = [...(main.results as Iterable<unknown>)];
    expect(results).toHaveLength(TAIL_FORMS.length + 2);
    results.forEach((result, index) => {
      const label = TAIL_FORMS[index]?.[0] ?? ["lambda", "lambda try"][index - TAIL_FORMS.length];
      expect(result, label).toBeUndefined();
    });
  });
});

describe("an errored module still compiles to its diagnostics", () => {
  // JavaScript is emitted for a module with errors too (the playground, the
  // language server while typing), so nothing #988 added may throw there.
  const ERRORED: readonly (readonly [string, readonly string[]])[] = [
    ["let x = () + ()", ["type `Unit` has no `Num` instance"]],
    ["let x = () ++ ()", ["type `Unit` has no `Concat` instance"]],
    ["let x = -()", ["type `Unit` has no `Signed` instance"]],
    ["let x: Unit = 1 + 2", ["type `Unit` has no `Num` instance"]],
    ["let u: Unit = ()\nlet x = u ** u", [
      "type `Unit` has no `Pow` instance",
      "type mismatch: expected Int, found Unit",
    ]],
    ["let u: Unit = nope!(1)\nlet w(x: Int): Unit = nope(x)", [
      "unknown name `nope`",
      "unknown name `nope`",
    ]],
    ["let a: String =\n    match 1 with\n        () => \"x\"\nlet () = 5", [
      "type `Unit` has no `Num` instance",
      "type `Unit` has no `Num` instance",
    ]],
    ["let f(x: Int): Unit = x\nlet s: Unit = ignore()", [
      "type mismatch: expected Unit, found Int",
      "function expects 1 arguments, got 0",
    ]],
  ];

  test.each(ERRORED)("%s", (source, messages) => {
    const project = compileFiles([["/main.hex", `module Main\n${source}\n`]]);
    expect(project.diagnostics.map(({ message }) => message)).toEqual(messages);
    expect(project.modules.find(({ source: file }) => file.path === "/main.hex")).toBeDefined();
  });

  test("a mistyped call of a foreign value and a broken `try` too", () => {
    const project = compileFiles([["/main.hex", `module Main

${EXTERNS}
let g = mk!()
let u: Unit = g!(1, 2)
let h(x: Int): Unit =
    try g!(x) catch
        Nope => ()
let lam = x => g!(x) + 1
`]]);
    expect(project.diagnostics.map(({ message }) => message)).toEqual([
      "function expects 1 arguments, got 2",
      "unknown constructor `Nope`",
      "type `Unit` has no `Num` instance",
      "type `Unit` has no `Num` instance",
    ]);
  });
});

/**
 * The controls: every call here is exempt, so the module's JavaScript is the
 * text main emitted before #988, byte for byte.
 */
describe("exempt calls emit as before", () => {
  const CONTROLS: Files = [
    ["/main.hex", `module Main
import Lib
extern from "world"
    type JsArr
    fun arr() ->! JsArr
    fun direct(x: Int) ->! Unit
    method push(a: JsArr, value: Int) ->! Unit
    fun count(x: Int) ->! Int
let a = arr!()
let hexUnit(x: Int): Unit = direct!(x)
let hexBlock(x: Int): Unit =
    direct!(x)
    push!(a, x)
let viaHex(x: Int): Unit = hexUnit!(x)
let viaLib(x: Int): Unit = Lib.libUnit!(x)
let lambdaUnit = (x: Int) => hexUnit!(x)
let viaLambda(x: Int): Unit = lambdaUnit!(x)
fun countdown(n: Int): Unit = if n > 0 then countdown!(n - 1) else direct!(n)
fun
    even(n: Int): Unit = if n == 0 then direct!(0) else odd!(n - 1)
    odd(n: Int): Unit = if n == 0 then () else even!(n - 1)
let tailKnot(n: Int): Unit = even!(n)
let statements(x: Int): Int =
    direct!(x)
    hexUnit!(x)
    push!(a, x)
    Lib.libUnit!(x)
    count!(x)
export let v1: Unit = direct!(1)
export let v2: Unit = push!(a, 2)
export let v3: Unit = hexUnit!(3)
export let v4: Unit = ignore(count!(4))
export let v5: Int = count!(5)
export let v6: Unit = Lib.libUnit!(6)
export let v7: Unit = tailKnot!(7)
export let v8: Unit = viaLambda!(8)
export let v9: Int = statements!(9)
export let v10: Unit = countdown!(3)
export let v11: Unit = viaHex!(1)
export let v12: Unit = hexBlock!(1)
export let v13: Unit = viaLib!(1)
`],
    ["/Lib.hex", `module Lib
extern from "world"
    fun direct(x: Int) ->! Unit
export let libUnit(x: Int): Unit = direct!(x)
`],
  ];

  const CONTROL_WORLD = `
export const arr = () => [];
export const direct = (x) => 42;
export const count = (x) => x;
`;

  test("direct externs, receiver members, `ignore`, and Hexagon definitions keep their text", () => {
    const javascript = emitted(CONTROLS);
    const body = javascript.slice(javascript.indexOf("const direct ="), javascript.indexOf("export {"));
    expect(body).toBe(`const direct = x => { __directForeign(x); };
const push = (a, value) => { a.push(value); };
import { count } from "world";
const a = arr();
const hexUnit = x => direct(x);
const hexBlock = x => {
  direct(x);
  return void a.push(x);
};
const viaHex = x => hexUnit(x);
const viaLib = x => Lib.libUnit(x);
const lambdaUnit = x => hexUnit(x);
const viaLambda = x => lambdaUnit(x);
function countdown(n) {
  if (n > 0) {
    countdown(n - 1);
  } else {
    direct(n);
  }
}

function even(n) {
  if (n === 0) {
    direct(0);
  } else {
    odd(n - 1);
  }
}
function odd(n) {
  if (n === 0) {
  } else {
    even(n - 1);
  }
}
const tailKnot = n => even(n);
const statements = x => {
  direct(x);
  hexUnit(x);
  a.push(x);
  Lib.libUnit(x);
  return count(x);
};
const v1 = direct(1);
const v2 = void a.push(2);
const v3 = hexUnit(3);
const v4 = void count(4);
const v5 = count(5);
const v6 = Lib.libUnit(6);
const v7 = tailKnot(7);
const v8 = viaLambda(8);
const v9 = statements(9);
const v10 = countdown(3);
const v11 = viaHex(1);
const v12 = hexBlock(1);
const v13 = viaLib(1);
`);
  });

  test("and every exempt call still answers `undefined`", async () => {
    const main = await run(CONTROLS, { world: CONTROL_WORLD });
    for (let index = 1; index <= 13; index += 1) {
      if (index === 5 || index === 9) continue;
      expect(main[`v${index}`], `v${index}`).toBeUndefined();
    }
    expect(main.v5).toBe(5);
    expect(main.v9).toBe(9);
  });

  test("a statement-position call of a foreign value is the bare statement", () => {
    const javascript = emitted([["/main.hex", `module Main

${EXTERNS}
let g = mk!()
let twice(x: Int): Int =
    g!(x)
    g!(x)
    x
export let n: Int = twice!(1)
`]]);
    expect(javascript).toContain("const twice = x => {\n  g(x);\n  g(x);\n  return x;\n};");
  });
});
