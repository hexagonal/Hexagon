/**
 * A reference to a constraint member is a syntactic value (#1648, part B).
 *
 * Constraints §2.2 makes a member an ordinary module-scope term, and Functions
 * §8.2's value list names a reference to an immutable term binding, so `let f
 * = m` generalizes exactly as `let twice = double` does: in the constraint's
 * subject, and in a member's named tails and own type variables. The reference
 * computes nothing and allocates nothing — it names the member's module-level
 * forwarder, whose trailing evidence parameter each use of the alias fills, as
 * each use of `twice` fills `double`'s (Constraints §6.1's bare-alias case).
 *
 * What stays pinned is what stayed pinned for `twice`: a value whose type is
 * not a function has no seat for the evidence (Functions §8.2's evidence-seat
 * rule), so a record or a destructured tuple holding a member is pinned by its
 * first use; a `var` holds no function; an exported binding still needs its
 * annotation.
 */

import { describe, expect, test } from "vitest";

import {
  compileFiles,
  projectDiagnostics,
  runMain,
  runProject,
} from "../support/test-project.js";

const C = "constraint C<a> =\n" +
  "    m(x: a) -> Int\n" +
  "honor C<Int> =\n" +
  "    m(x) = x\n" +
  "honor C<String> =\n" +
  "    m(x) = 7\n";

/** `/main.hex`'s JavaScript, after asserting the project compiled clean. */
function emitted(source: string): string {
  return emittedFrom([["/main.hex", source]]);
}

function emittedFrom(files: readonly (readonly [string, string])[]): string {
  const project = compileFiles(files);
  expect(project.diagnostics.map(({ message }) => message)).toEqual([]);
  const module = project.modules.find(({ source }) => source.path === "/main.hex");
  if (module === undefined) throw new Error("/main.hex was not emitted");
  return module.javascript.text;
}

const MISMATCH = "type mismatch: expected Int, found String";

describe("#1648 a member alias generalizes", () => {
  test("the program: one alias at two subjects", async () => {
    const source = "module Main\n" + C +
      "let f = m\n" +
      "let one: Int = 1\n" +
      "export let out: Int = f(one) + f(\"s\")\n";
    const text = emitted(source);
    // The forwarder itself, and each use hands over its own dictionary.
    expect(text).toContain("const m = (x, __C_a) => __C_a.m(x);");
    expect(text).toContain("const f = m;");
    expect(text).toContain("const out = f(one, __C_Int) + f(\"s\", __C_String);");
    expect(await runMain(source)).toMatchObject({ out: 8 });
  });

  test("an alias of a member with a named tail, at two record shapes", async () => {
    const source = "module Main\n" +
      "constraint C<a> =\n" +
      "    m(x: a, r: {n: Int, ...q}) -> Int\n" +
      "honor C<Int> =\n" +
      "    m(x, r) = r.n + x\n" +
      "let f = m\n" +
      "let one: Int = 1\n" +
      "export let out: Int = f(one, {n = 1, z = 2})\n" +
      "export let more: Int = f(one, {n = 2, w = \"s\"})\n";
    const text = emitted(source);
    expect(text).toContain("const f = m;");
    expect(text).toContain("const more = f(one, { n: 2, w: \"s\" }, __C_Int);");
    expect(await runMain(source)).toMatchObject({ out: 2, more: 3 });
  });

  test("an alias of a member with its own type variable, at two types", async () => {
    const source = "module Main\n" +
      "record Bag = { xs: Vector(Int) }\n" +
      "constraint Fold<c> =\n" +
      "    fold(xs: c, init: b, f: (b, Int) -> b) -> b\n" +
      "honor Fold<Bag> =\n" +
      "    fold(bag, init, f) = Vector.fold(bag.xs, init, f)\n" +
      "let fo = fold\n" +
      "let numbers: Bag = Bag({ xs = [1, 2, 3] })\n" +
      "export let total: Int = fo(numbers, 0, (acc, x) => acc + x)\n" +
      "export let digits: String = fo(numbers, \"\", (acc, x) => acc ++ show(x))\n";
    expect(emitted(source)).toContain("const fo = fold;");
    expect(await runMain(source)).toMatchObject({ total: 6, digits: "123" });
  });

  test("a prelude member, qualified, at two instances", async () => {
    const source = "module Main\n" +
      "let add = Num.add\n" +
      "let neg = Signed.negate\n" +
      "let cmp = Ord.compare\n" +
      "let eq = Eq.equals\n" +
      "let s = show\n" +
      "let i: Int = 2\n" +
      "let x: Float = 1.5\n" +
      "export let a: Int = add(i, i)\n" +
      "export let b: Float = add(x, x)\n" +
      "export let c: Float = neg(x)\n" +
      "export let d: Int = neg(i)\n" +
      "export let e: Bool = cmp(\"b\", \"a\") == Ordering.Greater and cmp(i, 3) == Ordering.Less\n" +
      "export let g: Bool = eq(i, i) and not eq(\"a\", \"b\")\n" +
      "export let h: String = s(i) ++ s(\"x\")\n";
    const text = emitted(source);
    // A member whose call at a known instance is an operator or the instance's
    // seat is, as a value, its forwarder: the call through the alias hands
    // over the dictionary.
    expect(text).toContain("const add = __prelude_add;");
    expect(text).toContain("const a = add(i, i, __Num_Int);");
    expect(text).toContain("const b = add(x, x, __Num_Float);");
    expect(await runMain(source)).toMatchObject({
      a: 4, b: 3, c: -1.5, d: -2, e: true, g: true, h: "2x",
    });
  });

  test("an imported member, through two module aliases", async () => {
    const lib = "module Lib\n" +
      "export constraint C<a> =\n" +
      "    m(x: a) -> Int\n" +
      "honor C<Int> =\n" +
      "    m(x) = x\n" +
      "honor C<String> =\n" +
      "    m(x) = 7\n";
    const main = "module Main\n" +
      "import Lib\n" +
      "import Lib as L\n" +
      "let f = Lib.m\n" +
      "let g = L.m\n" +
      "let one: Int = 1\n" +
      "export let out: Int = f(one) + f(\"s\") + g(one) + g(\"s\")\n";
    const files = [["/main.hex", main], ["/lib.hex", lib]] as const;
    const text = emittedFrom(files);
    expect(text).toContain("const f = __m;");
    expect(text).toContain("const g = __m;");
    // One binding of the forwarder, however many routes reach it: two would be
    // a `SyntaxError` at load.
    expect(text.match(/import \{ __m \}/gu)).toHaveLength(1);
    expect(await runProject(files)).toMatchObject({ out: 16 });
  });

  test("a member reached by two module aliases as an annotated value binds its forwarder once", async () => {
    const lib = "module Lib\nexport constraint C<a> =\n    m(x: a) -> Int\nhonor C<Int> =\n    m(x) = x\n";
    const main = "module Main\nimport Lib\nimport Lib as L\n" +
      "export let h: (Int) -> Int = Lib.m\nexport let k: (Int) -> Int = L.m\n" +
      "let one: Int = 1\nexport let out: Int = h(one) + k(one)\n";
    const files = [["/main.hex", main], ["/lib.hex", lib]] as const;
    expect(emittedFrom(files).match(/import \{ __m \}/gu)).toHaveLength(1);
    expect(await runProject(files)).toMatchObject({ out: 2 });
  });

  test("inherited defaults reached by two module aliases bind each default helper once", async () => {
    const lib = "module Lib\n" +
      "export constraint C<a> =\n" +
      "    m(x: a) -> Int\n" +
      "    d(x: a) -> Int = m(x) + 100\n" +
      "export constraint D<a> =\n" +
      "    k(x: a) -> Int\n" +
      "    e(x: a) -> Int = k(x) + 1000\n";
    const main = "module Main\n" +
      "import Lib\n" +
      "import Lib as L\n" +
      "record P = {n: Int}\n" +
      "honor Lib.C<P> =\n" +
      "    m(p) = p.n\n" +
      "honor L.D<P> =\n" +
      "    k(p) = p.n\n";
    const helpers = [["/main.hex", main +
      "let f = Lib.d\n" +
      "let g = L.e\n" +
      "export let out: Int = f(P({n = 1})) + g(P({n = 2}))\n"], ["/lib.hex", lib]] as const;
    const text = emittedFrom(helpers);
    expect(text.match(/__default_d\b(?! as)/gu)?.length).toBeGreaterThan(0);
    expect(text.match(/import \{[^}]*\b__default_d\b/gu)).toHaveLength(1);
    expect(text.match(/import \{[^}]*\b__default_e\b/gu)).toHaveLength(1);
    expect(await runProject(helpers)).toMatchObject({ out: 1103 });
    // Four aliases over one module's forwarders and helper, two routes each.
    const four = [["/main.hex", main +
      "let a = Lib.d\n" +
      "let b = L.d\n" +
      "let c = Lib.m\n" +
      "let q = L.m\n" +
      "export let out: Int = a(P({n = 1})) + b(P({n = 2})) + c(P({n = 3})) + q(P({n = 4}))\n"],
    ["/lib.hex", lib]] as const;
    const mixed = emittedFrom(four);
    for (const name of ["__m", "__d", "__default_d"]) {
      expect(mixed.match(new RegExp(`import \\{[^}]*\\b${name}\\b[^}]*\\}`, "gu"))).toHaveLength(1);
    }
    expect(mixed).toContain("const a = __d;\nconst b = __d;\nconst c = __m;\nconst q = __m;");
    expect(await runProject(four)).toMatchObject({ out: 210 });
  });

  test("an exported generic alias of a member is the function-alias twin", async () => {
    const lib = "module Lib\n" +
      "export constraint C<a> =\n" +
      "    m(x: a) -> Int\n" +
      "honor C<Int> =\n" +
      "    m(x) = x\n" +
      "honor C<String> =\n" +
      "    m(x) = 7\n" +
      "let dbl<t: C>(x: t): Int = m(x)\n" +
      "export let k<t: C>: (t) -> Int = m\n" +
      "export let k2<t: C>: (t) -> Int = dbl\n";
    const project = compileFiles([["/lib.hex", lib]]);
    expect(project.diagnostics.map(({ message }) => message)).toEqual([]);
    const module = project.modules.find(({ source }) => source.path === "/lib.hex")!;
    const js = module.javascript.text;
    expect(js).toContain("const k = m;\nconst k2 = dbl;");
    expect(js).toContain("export { k as __k };\nexport { k2 as __k2 };");
    // The same `.d.ts` face for both: neither is declared there.
    const dts = module.declarations.text;
    expect(dts).not.toMatch(/\bk2?\b\s*:/u);
    expect(dts).not.toMatch(/const k2?\b/u);
    expect(await runProject([
      ["/main.hex", "module Main\nimport Lib\nlet one: Int = 1\n" +
        "export let out: Int = Lib.k(one) + Lib.k(\"s\") + Lib.k2(one) + Lib.k2(\"s\")\n"],
      ["/lib.hex", lib],
    ])).toMatchObject({ out: 16 });
  });

  test("inside a bounded function, at its own variable and at a known type", async () => {
    const source = "module Main\n" + C +
      "let both<t: C>(x: t): Int =\n" +
      "    let k = m\n" +
      "    k(x) + k(\"s\")\n" +
      "let one: Int = 1\n" +
      "export let out: Int = both(one)\n";
    const text = emitted(source);
    expect(text).toContain("const k = m;");
    expect(text).toContain("return k(x, __C_a) + k(\"s\", __C_String);");
    expect(await runMain(source)).toMatchObject({ out: 8 });
  });

  test("a member with an implied type: annotated, the alias resolves it at the instance", async () => {
    const coll = "module Main\n" +
      "record Bag = {x: Int}\n" +
      "union S = S\n" +
      "constraint Coll2<c> =\n" +
      "    type Elem\n" +
      "    head(xs: c) -> Elem\n" +
      "honor Coll2<Bag> =\n" +
      "    type Elem = Int\n" +
      "    head(b) = b.x\n" +
      "honor Coll2<S> =\n" +
      "    type Elem = String\n" +
      "    head(s) = \"s\"\n";
    expect(await runMain(
      coll +
      "let h: (Bag) -> Int = head\n" +
      "let k: (S) -> String = head\n" +
      "export let r: Int = h(Bag({x = 1}))\n" +
      "export let q: String = k(S)\n",
    )).toMatchObject({ r: 1, q: "s" });
    // Unannotated, it is what it was before #1648: a constraint with an implied
    // type constrains no variable in v1 (Collections Part 2 §7.2.1), so the
    // binding's close is the demand's deadline, value or not.
    expect(projectDiagnostics(coll + "let h = head\nexport let r: Int = h(Bag({x = 1}))\n")).toEqual([
      "`Coll2` declares an implied type and cannot constrain a type variable in v1, but `h` leaves open " +
        "which type `head` is used at; add a type annotation",
    ]);
  });

  test("a coloured member: the alias carries the contract's colour", async () => {
    const source = "module Main\n" +
      "constraint R<a> =\n" +
      "    read(x: a) ->! Int\n" +
      "honor R<Int> =\n" +
      "    read(x) = x\n" +
      "honor R<String> =\n" +
      "    read(x) = 3\n" +
      "let rd = read\n" +
      "let one: Int = 1\n" +
      "export let go(): Int = rd!(one) + rd!(\"s\")\n";
    const text = emitted(source);
    expect(text).toContain("const rd = read;");
    expect(text).toContain("const go = () => rd(one, __R_Int) + rd(\"s\", __R_String);");
    expect(projectDiagnostics(source.replace("rd!(one)", "rd(one)"))).toEqual([
      "this call is impure and may fail, so `rd` wants `!`, not no mark",
    ]);
  });

  test("a member with a default body, an alias of the alias, a higher-order use, a local alias", async () => {
    const source = "module Main\n" +
      "constraint C<a> =\n" +
      "    m(x: a) -> Int\n" +
      "    d(x: a) -> Int = m(x) + 100\n" +
      "honor C<Int> =\n" +
      "    m(x) = x\n" +
      "honor C<String> =\n" +
      "    m(x) = 7\n" +
      "    d(x) = 1\n" +
      "let f = d\n" +
      "let g = f\n" +
      "let apply(h: (Int) -> Int, v: Int): Int = h(v)\n" +
      "let one: Int = 1\n" +
      "let inner(): Int =\n" +
      "    let k = m\n" +
      "    k(one) + k(\"s\")\n" +
      "export let out: Int = g(one) + g(\"s\")\n" +
      "export let ho: Int = apply(f, 5)\n" +
      "export let loc: Int = inner()\n";
    const text = emitted(source);
    expect(text).toContain("const f = d;");
    expect(text).toContain("const g = f;");
    expect(text).toContain("const out = g(one, __C_Int) + g(\"s\", __C_String);");
    // Handed on, the alias is a reference at a known type: closed over its
    // evidence, as `double` would be.
    expect(text).toContain("const ho = apply(__arg0 => f(__arg0, __C_Int), 5);");
    expect(text).toContain("const k = m;");
    expect(await runMain(source)).toMatchObject({ out: 102, ho: 105, loc: 8 });
  });

  test("a parameterized instance: the alias builds no dictionary of its own", async () => {
    const source = "module Main\n" +
      "union Box(t) = Box(t)\n" +
      "constraint C<a> =\n" +
      "    m(x: a) -> Int\n" +
      "honor C<Int> =\n" +
      "    m(x) = x\n" +
      "honor<t: C> C<Box(t)> =\n" +
      "    m(b) =\n" +
      "        match b with\n" +
      "            Box(v) => m(v) + 10\n" +
      "let f = m\n" +
      "let one: Int = 1\n" +
      "export let out: Int = f(Box(one)) + f(one) + f(Box(Box(one)))\n";
    const text = emitted(source);
    expect(text).toContain("const f = m;");
    // The ground applications are hoisted once, as for a direct call.
    expect(text).toContain("const __C_Box_Int = __C_Box(__C_Int);");
    expect(text).toContain("f({ tag: \"Box\", item1: one }, __C_Box_Int)");
    expect(await runMain(source)).toMatchObject({ out: 33 });
  });
});

describe("#1648 what stays as it was", () => {
  test("a record holding a member has no seat for the evidence: pinned by its first use", async () => {
    const holder = "module Main\n" + C + "let h = { g = m }\nlet one: Int = 1\n";
    expect(projectDiagnostics(holder + "export let out: Int = h.g(one) + h.g(\"s\")\n")).toEqual([MISMATCH]);
    const source = holder + "export let out: Int = h.g(one)\n";
    expect(emitted(source)).toContain("const h = { g: __arg0 => m(__arg0, __C_Int) };");
    expect(await runMain(source)).toMatchObject({ out: 1 });
  });

  test("a destructured tuple is pinned", () => {
    expect(projectDiagnostics(
      "module Main\n" + C + "let (g, n) = (m, 1)\nlet one: Int = 1\n" +
      "export let out: Int = g(one) + g(\"s\") + n\n",
    )).toEqual([MISMATCH]);
  });

  test("a `var` holds no function", () => {
    expect(projectDiagnostics(
      "module Main\n" + C + "let one: Int = 1\nlet go(): Int =\n    var v = m\n    v(one)\n" +
      "export let out: Int = go()\n",
    )).toEqual([
      "`v` is a `var`, and a `var` cannot hold a function — vars accumulate data; model changing behavior " +
        "as a union and `match` on it",
    ]);
  });

  test("an exported alias still needs its annotation", () => {
    expect(projectDiagnostics(
      "module Main\n" + C + "export let f = m\nlet one: Int = 1\nexport let out: Int = f(one)\n",
    )).toEqual(["exported value `f` requires a type annotation"]);
  });

  test("`let twice = double` emits as it did", () => {
    expect(emitted(
      "module Main\nlet double(x: Int) = x * 2\nlet twice = double\nexport let out: Int = twice(3)\n",
    )).toBe(
      "const double = x => x * 2;\nconst twice = double;\nconst out = twice(3);\nexport { out };\n" +
        "//# sourceMappingURL=Main.js.map\n",
    );
  });

  test("a result-only subject defaults at the alias, as at an alias of a function", () => {
    // `fromNat`'s subject is in its result only, so Numeric Literals §4
    // defaults it at the binding, exactly as for `let g = fz` below.
    const text = emitted(
      "module Main\nlet fz<t: Num>(n: Nat): t = Num.fromNat(n)\nlet g = fz\nlet fn = Num.fromNat\n" +
      "export let d: Int = fn(3)\nexport let e: Int = g(3)\n",
    );
    expect(text).toContain("const fn = __arg0 => fromNat(__arg0, __Num_Int);");
    expect(text).toContain("const g = __arg0 => fz(__arg0, __Num_Int);");
  });
});

