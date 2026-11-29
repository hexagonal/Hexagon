/**
 * A constraint member's header is a signature with no body beneath it
 * (Constraints §2, #1648), so what it writes must mean one thing at every use
 * and at every seat.
 *
 * **A bare `...` is refused there.** It is an inference variable only a body
 * solves: at the declaration it was one variable shared by every use, and each
 * honor seat re-read the header with a fresh one, so an honor body could read
 * a field no caller supplied (`NaN` at run time). A named tail `...q` is
 * declared (#520) and says what was meant.
 *
 * **A member's own type variable is declared by its header.** A name the
 * header writes that is neither the subject nor an implied type belongs to
 * that member: quantified in its scheme, so each use chooses it, and rigid in
 * every default and honor body, which must work for every choice. The header
 * gives it no constraint and v1 has no spelling for one, so a body demanding
 * one of it is refused before emission could look for the evidence.
 */

import { describe, expect, test } from "vitest";

import type { Diagnostic } from "../support/diagnostics.js";
import {
  compileFiles,
  compileMain,
  projectDiagnostics,
  runMain,
  runProject,
} from "../support/test-project.js";
import { typeScriptErrors } from "../support/typescript-check.js";

const BARE = (record: string): string =>
  `\`...\` in a member header has no body to solve it; name the tail: \`${record}\``;

const SHARED = (header: string): string =>
  "`...` in a member header has no body to solve it; name the tail, and write the same name " +
  `where the result keeps the parameter's fields: \`${header}\``;

const CLOSE = (record: string): string =>
  "`...` in a member header has no body to solve it; a record the body builds has exactly the " +
  `fields it writes, so write them in full: \`${record}\``;

const OPEN_ROW = (rendered: string): string =>
  `this record may have more fields (\`${rendered}\`), so it cannot cross the ` +
  "foreign boundary at this position: a field the declaration does not name would " +
  "cross unseen, neither copied nor refused (FFI Part 1 §5.4) — name every field the " +
  "crossing carries, declare `JsValue` where the foreign side genuinely accepts or " +
  "supplies anything, or bind an opaque extern `type`";

const DEMAND = (variable: string, member: string, constraint: string): string =>
  `\`${variable}\` is a type variable of \`${member}\`'s header, which gives it no constraints, ` +
  `so a body knows nothing of it but its name, and this one requires \`${constraint}\`; ` +
  "a member's own type variable cannot take a constraint in v1";

const FIXED = (variable: string, member: string, type: string): string =>
  `\`${variable}\` is a type variable of \`${member}\`'s header, but the body requires \`${type}\`; ` +
  `each use of \`${member}\` chooses its own \`${variable}\`, so the body must work for every \`${variable}\``;

const BINDERS = "a constraint member writes its type variables in its header, without a `<...>` list";

/** The source with every edit of the diagnostic's first fix applied. */
function repaired(source: string, diagnostic: Diagnostic): string {
  const edits = [...(diagnostic.fixes?.[0]?.edits ?? [])]
    .sort((left, right) => right.span.start.offset - left.span.start.offset);
  let text = source;
  for (const edit of edits) {
    text = text.slice(0, edit.span.start.offset) + edit.replacement + text.slice(edit.span.end.offset);
  }
  return text;
}

describe("#1648 a bare `...` in a member header is refused", () => {
  test("the unsound program: an honor read a field no caller supplied", async () => {
    const header = "    m(x: a, r: {n: Int, ...}) -> Int\n";
    const rest = "honor C<Int> =\n" +
      "    m(x, r) = r.n + x + r.zz\n" +
      "let one: Int = 1\n";
    expect(projectDiagnostics(
      "module Main\nconstraint C<a> =\n" + header + rest + "export let out: Int = m(one, {n = 1})\n",
    )).toEqual([BARE("{n: Int, ...q}")]);
    // Named, the field the honor reads is one every caller supplies.
    expect(await runMain(
      "module Main\nconstraint C<a> =\n" +
      "    m(x: a, r: {n: Int, zz: Int, ...q}) -> Int\n" + rest +
      "export let out: Int = m(one, {n = 1, zz = 2})\n" +
      "export let more: Int = m(one, {n = 1, zz = 3, w = \"s\"})\n",
    )).toMatchObject({ out: 4, more: 5 });
  });

  test("in a parameter: one report, and the offered edit compiles and runs at two shapes", async () => {
    const source = "module Main\n" +
      "constraint C<a> =\n" +
      "    m(x: a, r: {n: Int, ...}) -> Int\n" +
      "honor C<Int> =\n" +
      "    m(x, r) = r.n + x\n" +
      "let one: Int = 1\n" +
      "export let out: Int = m(one, {n = 1, z = 2})\n" +
      "export let more: Int = m(one, {n = 2, w = \"s\"})\n";
    const { diagnostics } = compileMain(source);
    expect(diagnostics.map(({ message }) => message)).toEqual([BARE("{n: Int, ...q}")]);
    const fixed = repaired(source, diagnostics[0]!);
    expect(fixed).toContain("    m(x: a, r: {n: Int, ...q}) -> Int\n");
    expect(await runMain(fixed)).toMatchObject({ out: 2, more: 3 });
  });

  test("two bare tails are two tails: the edit names each, and the named program runs", async () => {
    const source = "module Main\n" +
      "constraint C<a> =\n" +
      "    m(x: a, r: {n: Int, k: {j: Int, ...}, ...}, s: {p: Int, ...}) -> Int\n" +
      "honor C<Int> =\n" +
      "    m(x, r, s) = r.n + r.k.j + s.p + x\n" +
      "let one: Int = 1\n" +
      "export let out: Int = m(one, {n = 1, k = {j = 2, y = 0}}, {p = 3})\n" +
      "export let more: Int = m(one, {n = 1, k = {j = 1}, z = True}, {p = 1, w = \"s\"})\n";
    const { diagnostics } = compileMain(source);
    expect(diagnostics.map(({ message }) => message)).toEqual([BARE("{n: Int, k: {j: Int, ...r}, ...q}")]);
    const fixed = repaired(source, diagnostics[0]!);
    expect(fixed).toContain("m(x: a, r: {n: Int, k: {j: Int, ...r}, ...q}, s: {p: Int, ...s}) -> Int\n");
    expect(await runMain(fixed)).toMatchObject({ out: 7, more: 4 });
  });

  test("a fresh name skips the names the header already writes", () => {
    const { diagnostics } = compileMain(
      "module Main\nconstraint C<q> =\n    m(x: q, r: {n: Int, ...r}, s: {p: Int, ...}) -> Int\n",
    );
    expect(diagnostics.map(({ message }) => message)).toEqual([BARE("{p: Int, ...s}")]);
  });

  // A row the body must *make* — the result, or one it hands a callback — is
  // one no fresh name could describe (no body builds every extension), so the
  // advice keeps the parameter's tail where there is one, and closes the row
  // where there is none. Each is followed literally, and an honor for it runs.
  describe("a row the body makes", () => {
    const HONOR_RETURNS_R = "honor C<Int> =\n" +
      "    m(x, r) = r\n" +
      "let one: Int = 1\n" +
      "export let out: Int = m(one, {n = 1, z = 5}).z\n" +
      "export let more: String = m(one, {n = 2, w = \"s\"}).w\n";

    test("in the result, beside a bare parameter tail: one name for both, and the edit writes it", async () => {
      const source = "module Main\nconstraint C<a> =\n" +
        "    m(x: a, r: {n: Int, ...}) -> {n: Int, ...}\n" + HONOR_RETURNS_R;
      const { diagnostics } = compileMain(source);
      expect(diagnostics.map(({ message }) => message)).toEqual([SHARED("m(x: a, r: {n: Int, ...q}) -> {n: Int, ...q}")]);
      const fixed = repaired(source, diagnostics[0]!);
      expect(fixed).toContain("    m(x: a, r: {n: Int, ...q}) -> {n: Int, ...q}\n");
      expect(await runMain(fixed)).toMatchObject({ out: 5, more: "s" });
    });

    test("in the result, beside a named parameter tail: that name, and an update keeps it", async () => {
      const source = "module Main\nconstraint C<a> =\n" +
        "    m(x: a, r: {n: Int, ...p}) -> {n: Int, ...}\n" +
        "honor C<Int> =\n" +
        "    m(x, r) = {r with n = r.n + x}\n" +
        "let one: Int = 1\n" +
        "export let out: Int = m(one, {n = 1, z = 5}).z + m(one, {n = 1, z = 5}).n\n" +
        "export let more: String = m(one, {n = 2, w = \"s\"}).w\n";
      const { diagnostics } = compileMain(source);
      expect(diagnostics.map(({ message }) => message)).toEqual([SHARED("m(x: a, r: {n: Int, ...p}) -> {n: Int, ...p}")]);
      expect(await runMain(repaired(source, diagnostics[0]!))).toMatchObject({ out: 7, more: "s" });
    });

    test("two parameter tails: the advice names the first, and no edit chooses", async () => {
      const source = "module Main\nconstraint C<a> =\n" +
        "    m(x: a, r: {n: Int, ...}, s: {p: Int, ...}) -> {n: Int, ...}\n";
      const { diagnostics } = compileMain(source);
      const header = "m(x: a, r: {n: Int, ...q}, s: {p: Int, ...r}) -> {n: Int, ...q}";
      expect(diagnostics.map(({ message }) => message)).toEqual([SHARED(header)]);
      expect(diagnostics[0]!.fixes).toBeUndefined();
      expect(await runMain(
        "module Main\nconstraint C<a> =\n    " + header + "\n" +
        "honor C<Int> =\n    m(x, r, s) = r\n" +
        "let one: Int = 1\n" +
        "export let out: Int = m(one, {n = 1, z = 5}, {p = 1}).z\n" +
        "export let more: Bool = m(one, {n = 2, w = True}, {p = 1, y = 0}).w\n",
      )).toMatchObject({ out: 5, more: true });
    });

    test("in the result with no parameter tail: the record closes", async () => {
      const source = "module Main\nconstraint C<a> =\n    m(x: a) -> {n: Int, ...}\n";
      const { diagnostics } = compileMain(source);
      expect(diagnostics.map(({ message }) => message)).toEqual([CLOSE("{n: Int}")]);
      expect(diagnostics[0]!.fixes).toBeUndefined();
      expect(await runMain(
        "module Main\nconstraint C<a> =\n    m(x: a) -> {n: Int}\n" +
        "honor C<Int> =\n    m(x) = {n = x + 1}\n" +
        "honor C<String> =\n    m(x) = {n = 7}\n" +
        "let one: Int = 1\n" +
        "export let out: Int = m(one).n + m(\"s\").n\n",
      )).toMatchObject({ out: 9 });
    });

    test("under a callback's parameter with no parameter tail: the record closes", async () => {
      const source = "module Main\nconstraint C<a> =\n    m(x: a, f: ({n: Int, ...}) -> Int) -> Int\n";
      const { diagnostics } = compileMain(source);
      expect(diagnostics.map(({ message }) => message)).toEqual([CLOSE("{n: Int}")]);
      expect(diagnostics[0]!.fixes).toBeUndefined();
      expect(await runMain(
        "module Main\nconstraint C<a> =\n    m(x: a, f: ({n: Int}) -> Int) -> Int\n" +
        "honor C<Int> =\n    m(x, f) = f({n = x})\n" +
        "let one: Int = 1\n" +
        "export let out: Int = m(one, (r) => r.n + 1)\n",
      )).toMatchObject({ out: 2 });
    });
  });

  test("two members: one report each, and the default body under one adds none", () => {
    expect(projectDiagnostics(
      "module Main\n" +
      "constraint C<a> =\n" +
      "    m(x: a, r: {n: Int, ...}) -> Int\n" +
      "    k(x: a, r: {p: Int, ...}) -> Int = r.p + r.nope\n" +
      "honor C<Int> =\n" +
      "    m(x, r) = r.n + r.zz\n" +
      "let one: Int = 1\n" +
      "export let out: Int = m(one, {n = 1}) + k(one, {p = 2})\n",
    )).toEqual([BARE("{n: Int, ...q}"), BARE("{p: Int, ...q}")]);
  });

  test("through a `type` alias: one report naming the alias, no edit", async () => {
    const diagnostics = compileMain(
      "module Main\n" +
      "type Row = {n: Int, ...}\n" +
      "constraint C<a> =\n" +
      "    m(x: a, r: Row) -> Int\n" +
      "honor C<Int> =\n" +
      "    m(x, r) = r.n + r.zz\n" +
      "let one: Int = 1\n" +
      "export let out: Int = m(one, {n = 1})\n",
    ).diagnostics;
    expect(diagnostics.map(({ message }) => message)).toEqual([
      "`...` in a member header has no body to solve it, and `Row` writes one; " +
        "write the record here with its tail named, as `...q`",
    ]);
    expect(diagnostics[0]!.fixes).toBeUndefined();
    expect(await runMain(
      "module Main\n" +
      "constraint C<a> =\n" +
      "    m(x: a, r: {n: Int, ...q}) -> Int\n" +
      "honor C<Int> =\n" +
      "    m(x, r) = r.n + x\n" +
      "let one: Int = 1\n" +
      "export let out: Int = m(one, {n = 1, zz = 2}) + m(one, {n = 2, y = True})\n",
    )).toMatchObject({ out: 5 });
  });

  test("a subject written only inside the refused row draws no second report", () => {
    expect(projectDiagnostics(
      "module Main\nconstraint C<a> =\n    m(r: {n: a, ...}) -> Int\nhonor C<Int> =\n    m(r) = r.n\n",
    )).toEqual([BARE("{n: a, ...q}")]);
  });

  test("an exported constraint: item 7's report alone, once per header", () => {
    expect(projectDiagnostics(
      "module Main\n" +
      "export constraint C<a> =\n" +
      "    m(x: a, r: {n: Int, ...}) -> {n: Int, ...}\n" +
      "    k(x: a, r: {n: Int, ...}, s: {p: Int, ...}) -> Int\n" +
      "honor C<Int> =\n" +
      "    m(x, r) = r\n" +
      "    k(x, r, s) = r.n + s.zz\n",
    )).toEqual([OPEN_ROW("{ n: Int, ... }"), OPEN_ROW("{ n: Int, ... }")]);
  });

  describe("unchanged", () => {
    test("a pattern head's bare `...`, at two shapes", async () => {
      expect(await runMain(
        "module Main\n" +
        "pattern wrapped(value: {n: Int, ...}): {inner: {n: Int, ...}}\n" +
        "    view(w) = w.inner\n" +
        "    build(value) = {inner = value}\n" +
        "export let out: Int =\n" +
        "    let (v)wrapped = {inner = {n = 1, z = 2}}\n" +
        "    let (u)wrapped = {inner = {n = 1, y = 3}}\n" +
        "    v.z + u.y\n",
      )).toMatchObject({ out: 5 });
    });

    test("a bare `...` in a `let` annotation", async () => {
      expect(await runMain(
        "module Main\n" +
        "let widest(r: {n: Int, ...}): Int = r.n\n" +
        "export let out: Int = widest({n = 1, m = 2}) + widest({n = 3, s = \"s\"})\n",
      )).toMatchObject({ out: 4 });
    });

    test("a hole in a member header", () => {
      expect(projectDiagnostics(
        "module Main\nconstraint C<a> =\n    m(x: a, y: _) -> Int\n",
      )).toEqual(["a `constraint` declaration writes its types in full; replace `_` with the intended type"]);
    });
  });
});

describe("#1648 a member's own type variable", () => {
  test("one member used at two types", async () => {
    expect(await runMain(
      "module Main\n" +
      "constraint C<a> =\n" +
      "    m(x: a, y: b) -> b\n" +
      "honor C<Int> =\n" +
      "    m(x, y) = y\n" +
      "let one: Int = 1\n" +
      "export let s: String = m(one, \"s\")\n" +
      "export let n: Int = m(one, 5)\n" +
      "export let u: Int =\n" +
      "    let z = m(one, 1)\n" +
      "    z + 1\n",
    )).toMatchObject({ s: "s", n: 5, u: 2 });
  });

  test("two members each writing `b`, in the result only and nested", async () => {
    expect(await runMain(
      "module Main\n" +
      "constraint C<a> =\n" +
      "    none(x: a) -> Option(b)\n" +
      "    nest(x: a, f: Int -> (b, Vector(b))) -> Vector(b)\n" +
      "    pair(x: a, y: b) -> (b, b)\n" +
      "honor C<Int> =\n" +
      "    none(x) = None\n" +
      "    nest(x, f) =\n" +
      "        let (_, v) = f(x)\n" +
      "        v\n" +
      "    pair(x, y) = (y, y)\n" +
      "let one: Int = 1\n" +
      "export let o: Option(String) = none(one)\n" +
      "export let o2: Int = Option.defaultValue(none(one), 7)\n" +
      "export let n: Int = Vector.length(nest(one, (i) => (\"a\", [\"b\", show(i)])))\n" +
      "export let n2: Bool = Vector.length(nest(one, (i) => (True, [False]))) == 1\n" +
      "export let pp: (String, String) = pair(one, \"z\")\n" +
      "export let pq: (Int, Int) = pair(one, 4)\n",
    )).toMatchObject({ o2: 7, n: 2, n2: true, pp: ["z", "z"], pq: [4, 4] });
  });

  test("in a callback: a fold with two honors and two uses at different types", async () => {
    expect(await runMain(
      "module Main\n" +
      "record Bag = {xs: Vector(Int)}\n" +
      "record Two = {p: Int, q: Int}\n" +
      "constraint Fold<c> =\n" +
      "    fold(xs: c, init: b, f: (b, Int) -> b) -> b\n" +
      "honor Fold<Bag> =\n" +
      "    fold(bag, init, f) = Vector.fold(bag.xs, init, f)\n" +
      "honor Fold<Two> =\n" +
      "    fold(t, init, f) = f(f(init, t.p), t.q)\n" +
      "export let s: Int = fold(Bag({xs = [1, 2, 3]}), 0, (acc, x) => acc + x)\n" +
      "export let t: String = fold(Two({p = 1, q = 2}), \"\", (acc, x) => acc ++ show(x))\n" +
      "export let u: String = fold(Bag({xs = [4]}), \"<\", (acc, x) => acc ++ show(x))\n" +
      "export let v: Int = fold(Two({p = 2, q = 3}), 10, (acc, x) => acc * x)\n",
    )).toMatchObject({ s: 6, t: "12", u: "<4", v: 60 });
  });

  test("a default body passing it through to a sibling, a generic forwarder, a parameterized instance", async () => {
    expect(await runMain(
      "module Main\n" +
      "record Box(t) = {v: t}\n" +
      "constraint C<a> =\n" +
      "    m(x: a, y: b) -> b\n" +
      "    k(x: a, y: b, z: c) -> (b, c) = (m(x, y), m(x, z))\n" +
      "honor C<Int> =\n" +
      "    m(x, y) = y\n" +
      "honor<t: C> C<Box(t)> =\n" +
      "    m(x, y) = m(x.v, y)\n" +
      "let use<t: C, u>(x: t, y: u): u = m(x, y)\n" +
      "let one: Int = 1\n" +
      "export let p: (String, Int) = k(one, \"s\", 2)\n" +
      "export let q: Bool = use(Box({v = one}), True)\n" +
      "export let r: String = use(one, \"r\")\n" +
      "export let w: (Int, Bool) = k(Box({v = Box({v = one})}), 3, False)\n",
    )).toMatchObject({ p: ["s", 2], q: true, r: "r", w: [3, false] });
  });

  test("a default body may call itself at another type", async () => {
    expect(await runMain(
      "module Main\n" +
      "constraint C<a> =\n" +
      "    m(x: a, y: b) -> b\n" +
      "    k(x: a, n: Int, y: b) -> b = if n == 0 then m(x, y) else k(x, n - 1, y)\n" +
      "honor C<Int> =\n" +
      "    m(x, y) = y\n" +
      "let one: Int = 1\n" +
      "export let p: String = k(one, 2, \"s\")\n" +
      "export let q: Int = k(one, 1, 9)\n",
    )).toMatchObject({ p: "s", q: 9 });
  });

  test("beside a named tail, which is a variable of its own however it is spelled", async () => {
    expect(await runMain(
      "module Main\n" +
      "constraint C<a> =\n" +
      "    m(x: a, y: b, r: {n: Int, ...b}) -> (b, {n: Int, ...b})\n" +
      "honor C<Int> =\n" +
      "    m(x, y, r) = (y, {r with n = r.n + x})\n" +
      "let one: Int = 1\n" +
      "export let out: Int =\n" +
      "    let (s, r) = m(one, \"s\", {n = 1, z = 7})\n" +
      "    let (t, r2) = m(one, 2, {n = 1, w = 9})\n" +
      "    r.z + r.n + t + r2.w\n",
    )).toMatchObject({ out: 20 });
  });

  describe("across modules", () => {
    const LIB = "module Lib\n" +
      "export constraint C<a> =\n" +
      "    m(x: a, y: b) -> b\n" +
      "    k(x: a, y: b, z: c) -> (b, c) = (m(x, y), m(x, z))\n" +
      "    fold(x: a, init: b, f: (b, Int) -> b) -> b\n" +
      "honor C<Int> =\n" +
      "    m(x, y) = y\n" +
      "    fold(x, init, f) = f(init, x)\n";

    test("an importer uses it at two types, and honors it for its own type", async () => {
      expect(await runProject([
        ["/main.hex",
          "module Main\n" +
          "import Lib\n" +
          "record Mine = {k: Int}\n" +
          "honor Lib.C<Mine> =\n" +
          "    m(x, y) = y\n" +
          "    fold(x, init, f) = f(f(init, x.k), x.k)\n" +
          "let one: Int = 1\n" +
          "let mine: Mine = Mine({k = 3})\n" +
          "export let a: String = Lib.m(one, \"s\")\n" +
          "export let b: Int = Lib.m(one, 5)\n" +
          "export let c: Bool = Lib.m(mine, True)\n" +
          "export let d: (Int, String) = Lib.k(mine, 1, \"x\")\n" +
          "export let e: (String, Int) = Lib.k(one, \"y\", 2)\n" +
          "export let f: Int = Lib.fold(mine, 1, (acc, x) => acc + x)\n" +
          "export let g: String = Lib.fold(one, \"n\", (acc, x) => acc ++ show(x))\n"],
        ["/lib.hex", LIB],
      ])).toMatchObject({ a: "s", b: 5, c: true, d: [1, "x"], e: ["y", 2], f: 7, g: "n1" });
    });

    test("an importer's honor body is held to it", () => {
      expect(compileFiles([
        ["/main.hex",
          "module Main\nimport Lib\nrecord Mine = {k: Int}\n" +
          "honor Lib.C<Mine> =\n    m(x, y) = y + 1\n    fold(x, init, f) = init\n"],
        ["/lib.hex", LIB],
      ]).diagnostics.map(({ message }) => message)).toEqual([DEMAND("b", "m", "Num")]);
    });

    test("the `.d.ts` face: the property's own generic, tsc-clean", async () => {
      const project = compileFiles([["/lib.hex", LIB]]);
      expect(project.diagnostics.map(({ message }) => message)).toEqual([]);
      const text = project.modules.find(({ source }) => source.path === "/lib.hex")!.declarations.text;
      expect(text).toContain(
        "  interface Dictionary<a> {\n" +
        "    readonly [cDictionaryBrand]: a;\n" +
        "    readonly m: <b>(x: a, y: b) => b;\n" +
        "    readonly k: <b, c>(x: a, y: b, z: c) => [b, c];\n" +
        "    readonly fold: <b>(x: a, init: b, f: (arg0: b, arg1: number) => b) => b;\n" +
        "  }\n",
      );
      const files: Record<string, string> = {};
      for (const module of project.modules) {
        files[module.path.replace(/^\//u, "").replace(/\.hex$/u, ".d.ts")] = module.declarations.text;
      }
      if (project.runtimeDeclarations !== undefined) files["hex.d.ts"] = project.runtimeDeclarations.text;
      expect(await typeScriptErrors({
        ...files,
        "use.ts": "import type { C } from \"./Lib.js\";\n" +
          "declare const c: C.Dictionary<number>;\n" +
          "const kept: string = c.m(1, \"s\");\n" +
          "const both: [boolean, number] = c.k(1, true, 2);\n" +
          "export { kept, both };\n",
      })).toEqual([]);
    });
  });

  describe("refused, once each", () => {
    const C = "module Main\nconstraint C<a> =\n";

    test.each([
      ["an honor body fixes it", "    m(x: a, y: b) -> b\nhonor C<Int> =\n    m(x, y) = \"s\"\n", FIXED("b", "m", "String")],
      ["an honor body returns the subject", "    m(x: a, y: b) -> b\nhonor C<Int> =\n    m(x, y) = x\n", FIXED("b", "m", "Int")],
      ["a default body fixes it", "    m(x: a, y: b) -> b = x\n", FIXED("b", "m", "a")],
      ["a default body returns another of its own", "    k(x: a, y: b, z: c) -> b = z\n", FIXED("b", "k", "c")],
      ["an honor body demands `Num`", "    m(x: a, y: b) -> b\nhonor C<Int> =\n    m(x, y) = y + 1\n", DEMAND("b", "m", "Num")],
      ["an honor body demands `Show`", "    m(x: a, y: b) -> String\nhonor C<Int> =\n    m(x, y) = show(y)\n", DEMAND("b", "m", "Show")],
      ["a default body demands `Show`", "    m(x: a, y: b) -> String = show(y)\n", DEMAND("b", "m", "Show")],
      ["a default body demands `Eq`", "    m(x: a, y: b) -> Bool = y == y\n", DEMAND("b", "m", "Eq")],
      ["a default body demands `Num`", "    m(x: a, y: b) -> b = y + y\n", DEMAND("b", "m", "Num")],
    ])("%s", (_what, body, message) => {
      // A use besides, so the honor's dictionary would be emitted were the
      // module accepted: the refusal is the checker's, never an emitter crash.
      expect(projectDiagnostics(C + body + "let one: Int = 1\nexport let out: Int = one\n")).toEqual([message]);
    });

    test("a binder list after the member's name: one report, and the edit removes it", async () => {
      const source = C + "    m<b>(x: a, y: b) -> b\nhonor C<Int> =\n    m(x, y) = y\n" +
        "let one: Int = 1\nexport let out: String = m(one, \"s\")\n";
      const { diagnostics } = compileMain(source);
      expect(diagnostics.map(({ message }) => message)).toEqual([BINDERS]);
      expect(await runMain(repaired(source, diagnostics[0]!))).toMatchObject({ out: "s" });
    });

    test("a constrained binder list: one report, no edit", () => {
      const { diagnostics } = compileMain(C + "    m<b: Show>(x: a, y: b) -> b\nhonor C<Int> =\n    m(x, y) = y\n");
      expect(diagnostics.map(({ message }) => message)).toEqual([
        `${BINDERS}; a member's own type variable cannot take a constraint in v1`,
      ]);
      expect(diagnostics[0]!.fixes).toBeUndefined();
    });
  });
});
