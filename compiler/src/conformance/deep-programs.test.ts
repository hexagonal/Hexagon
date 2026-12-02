import { beforeAll, describe, expect, test } from "vitest";

import { formatDocument } from "../formatting/format.js";
import { resetStandardLibraryCache, type CompiledProject } from "../project.js";
import { ChainTooLong, isStackOverflow, NESTED_TOO_DEEPLY } from "../support/stack-overflow.js";
import { compileMain, runMain } from "../support/test-project.js";

/**
 * Deep programs (#1318).
 *
 * A chain the compiler follows through a dependency rather than through the
 * syntax — a `let` made from the name above it, a `fun` member calling the
 * next, a type variable bound to the next — is followed in a loop, so it
 * compiles at any length. A program nested deeper than a pass's recursion can
 * follow runs that pass out of the engine's stack; the compile then answers
 * with one report and no module, and never throws. Where that happens depends
 * on the host's stack and on how warm the process is, so these tests assert
 * only that a shallow program compiles and that a very deep one gets its one
 * report, never the depth in between.
 *
 * No assertion here is timed; each test's budget is generous, and the sizes
 * are as small as prove the point.
 */

const BUDGET_MS = 60_000;
const rep = (n: number, line: (i: number) => string): string =>
  Array.from({ length: n }, (_, i) => line(i)).join("\n");
const nest = (n: number, open: string, core: string, close: string): string =>
  open.repeat(n) + core + close.repeat(n);
const module = (text: string): string => `module Main\n\n${text}\n`;

const messages = (project: CompiledProject): readonly string[] =>
  project.diagnostics.map(({ message }) => message);

// The standard library is built once per worker before any test reads a compile.
beforeAll(() => {
  compileMain(module("let x = 1"));
});

describe("a chain followed through dependencies compiles at any length", () => {
  // Each length is about twice where the recursion each loop replaced ran out
  // of stack in a warm process with Node's default stack.
  const LENGTH = 5_000;

  test("a chain of `let` aliases, with a dot call at its end", async () => {
    const source = module(
      "export let p(): Int =\n    let a0 = Some(1)\n" + rep(LENGTH, (i) => `    let a${i + 1} = a${i}`) +
        `\n    match a${LENGTH}.map((x) => x + 1) with\n        Some(v) => v\n        None => 0`,
    );
    const exports = await runMain(source);
    expect((exports["p"] as () => unknown)()).toBe(2);
  }, BUDGET_MS);

  test("a chain of `let` aliases of a lambda, called at its end (the issue's shape)", () => {
    const source = module(
      "export let p(): Int =\n    let a0 = (x) => x\n" + rep(LENGTH, (i) => `    let a${i + 1} = a${i}`) +
        `\n    a${LENGTH}(1)`,
    );
    expect(messages(compileMain(source))).toEqual([]);
  }, BUDGET_MS);

  test("the issue's program gets the reports a short chain of it gets", () => {
    const issue = (n: number): string =>
      module(
        "let mk(f) =\n    f()\n    () => f()\nexport let p(): Unit =\n    let a0 = mk(save0)\n" +
          rep(n, (i) => `    let a${i + 1} = a${i}`) + `\n    a${n}!()`,
      );
    const reports = (n: number): readonly string[] => [
      "unknown name `save0`",
      `this call is pure and cannot fail, so \`a${n}\` wants no mark, not \`!\` — perhaps the mark is wrong; ` +
      "or, if this call is impure and may fail, something makes it pure and unable to fail that this report does not name",
    ];
    expect(messages(compileMain(issue(3)))).toEqual(reports(3));
    expect(messages(compileMain(issue(LENGTH)))).toEqual(reports(LENGTH));
  }, BUDGET_MS);

  test("a chain of aliases in parentheses, and of `var`s, with a dot call at its end", () => {
    const grouped = module(
      "export let p(): Option(Int) =\n    let a0 = Some(1)\n" +
        rep(LENGTH, (i) => `    let a${i + 1} = (a${i})`) + `\n    a${LENGTH}.map((x) => x)`,
    );
    expect(messages(compileMain(grouped))).toEqual([]);
    const vars = module(
      "export let p(): Option(Int) =\n    var a0 = Some(1)\n" +
        rep(LENGTH, (i) => `    var a${i + 1} = a${i}`) + `\n    a${LENGTH}.map((x) => x)`,
    );
    expect(messages(compileMain(vars))).toEqual([]);
  }, BUDGET_MS);

  test("a `fun` block whose members each call the next", () => {
    const members = 2 * LENGTH;
    const source = module(
      "fun\n" + rep(members, (i) => `    f${i}(x: Int): Int = f${i + 1}(x)`) + `\n    f${members}(x: Int): Int = x`,
    );
    expect(messages(compileMain(source))).toEqual([]);
  }, BUDGET_MS);

  test("a type variable bound through a long chain of others", () => {
    // Each `if` binds the variable last bound to the next parameter's, so
    // `a1`'s type reaches the last parameter's through every one between.
    const links = 3 * LENGTH;
    const source = module(
      `let p(${rep(links + 1, (i) => `a${i}`).replaceAll("\n", ", ")}) =\n` +
        rep(links, (i) => `    let b${i} = if True then a0 else a${i + 1}`) + "\n    a1",
    );
    expect(messages(compileMain(source))).toEqual([]);
  }, BUDGET_MS);
});

/** `n` nested `match`es, each in the last one's arm, indented one column more. */
function nestedMatch(n: number): string {
  const pad = (i: number): string => " ".repeat(i + 2);
  return "let p(v: Option(Int)): Int =\n match v with\n" +
    rep(n, (i) => `${pad(i)}None => 0\n${pad(i)}Some(_) => match v with`) +
    `\n${pad(n)}None => 0\n${pad(n)}Some(_) => 1`;
}

/** A program nested by the syntax, at a depth `n`, and how deep is far past any stack. */
interface Nesting {
  readonly name: string;
  readonly program: (n: number) => string;
  readonly deep: number;
}

const DEEP = 20_000;
const NESTINGS: readonly Nesting[] = [
  { name: "a pipe chain", program: (n) => "let f(x: Int): Int = x\nlet y = 1" + " |> f".repeat(n), deep: DEEP },
  { name: "nested vectors", program: (n) => "let x = " + nest(n, "[", "1", "]"), deep: DEEP },
  // Nested `match`es indent each level, so their text grows as the square of
  // the depth: a few thousand is far past any stack and still small.
  { name: "nested `match`es", program: (n) => nestedMatch(n), deep: 3_000 },
  { name: "a `++` chain", program: (n) => 'let x = "a"' + ' ++ "a"'.repeat(n), deep: DEEP },
  { name: "an `and` chain", program: (n) => "let p(v: Bool): Bool = v" + " and v".repeat(n), deep: DEEP },
  {
    name: "an `or` chain of comparisons",
    program: (n) => "let p(v: Int): Bool = v == 0" + " or v == 1".repeat(n),
    deep: DEEP,
  },
  { name: "nested calls", program: (n) => "let f(x: Int): Int = x\nlet y = " + nest(n, "f(", "1", ")"), deep: DEEP },
  { name: "a dot chain", program: (n) => "let y = Some(1)" + ".map((x) => x)".repeat(n), deep: DEEP },
  { name: "a field chain", program: (n) => "let p(r) = r" + ".a".repeat(n), deep: DEEP },
  { name: "a `+` chain", program: (n) => "let p(v: Int): Int = v" + " + v".repeat(n), deep: DEEP },
  {
    name: "an `else if` chain",
    program: (n) =>
      "let p(v: Int): Int =\n" + rep(n, (i) => `    ${i > 0 ? "else " : ""}if v == ${i} then ${i}`) + "\n    else 0",
    deep: DEEP,
  },
  { name: "nested parentheses", program: (n) => "let x = " + nest(n, "(", "1", ")"), deep: DEEP },
  { name: "a nested type", program: (n) => "let x: " + nest(n, "Option(", "Int", ")") + " = None", deep: DEEP },
  { name: "a long function type", program: (n) => "let p(f: " + "Int -> ".repeat(n) + "Int): Int = 0", deep: DEEP },
  {
    name: "a nested pattern",
    program: (n) => "let p(v) =\n    match v with\n        " + nest(n, "Some(", "x", ")") + " => x\n        _ => 0",
    deep: DEEP,
  },
];

describe("a program nested past the stack gets one report, and no throw", () => {
  test.each(NESTINGS)("$name", ({ program, deep }) => {
    expect(messages(compileMain(module(program(30)))), "shallow").toEqual([]);
    const project = compileMain(module(program(deep)));
    expect(messages(project)).toEqual([NESTED_TOO_DEEPLY]);
    expect(project.modules).toEqual([]);
    // At the first line of the file the compile was working on.
    expect(project.diagnostics[0]!.primary).toMatchObject({
      start: { offset: 0, line: 0, column: 0 },
      end: { offset: "module Main".length, line: 0 },
    });
  }, BUDGET_MS);

  test("in a file of two modules, at the header of the one the compile was working on", () => {
    const first = "module First\n\nexport let a: Int = 1\n\nend module First\n\n";
    const project = compileMain(first + module('let x = "a"' + ' ++ "a"'.repeat(DEEP)));
    expect(messages(project)).toEqual([NESTED_TOO_DEEPLY]);
    expect(project.diagnostics[0]!.primary).toMatchObject({
      start: { offset: first.length, line: 6, column: 0 },
      end: { offset: first.length + "module Main".length, line: 6 },
    });
  }, BUDGET_MS);

  test("on a file of one line, at its header, not the whole line", () => {
    const project = compileMain("module Main; let x = " + nest(DEEP, "(", "1", ")"));
    expect(messages(project)).toEqual([NESTED_TOO_DEEPLY]);
    expect(project.diagnostics[0]!.primary).toMatchObject({
      start: { offset: 0 },
      end: { offset: "module Main".length },
    });
  }, BUDGET_MS);

  test("what the guard catches: the engines' overflows and a chain too long to be a program's", () => {
    expect(isStackOverflow(new RangeError("Maximum call stack size exceeded"))).toBe(true);
    expect(isStackOverflow(new RangeError("Maximum call stack size exceeded."))).toBe(true);
    expect(isStackOverflow(Object.assign(new Error("too much recursion"), { name: "InternalError" }))).toBe(true);
    expect(isStackOverflow(new ChainTooLong("a chain"))).toBe(true);
    expect(isStackOverflow(new RangeError("Invalid array length"))).toBe(false);
    expect(isStackOverflow(new Error("Maximum call stack size exceeded"))).toBe(false);
  });

  test("the formatter refuses such a document, and formats a shallow one", () => {
    expect(formatDocument(module("let x = " + nest(DEEP, "(", "1", ")")))).toMatchObject({ kind: "Refused" });
    expect(formatDocument(module("let x = " + nest(30, "(", "1", ")")))).toMatchObject({ kind: "Formatted" });
  }, BUDGET_MS);
});

describe("a guarded overflow leaves nothing behind", () => {
  const REFERENCE = module(
    [
      "import Map",
      "import Regex",
      "union Shape = | Circle(r: Float) | Rect(w: Float, h: Float)",
      "let area(s: Shape): Float =",
      "    match s with",
      "        Circle(r) => 3.14 * r * r",
      "        Rect(w, h) => w * h",
      "export let total(xs: Vector(Shape)): Float =",
      "    var t = 0.0",
      "    for x in xs do",
      "        t := t + area(x)",
      "    t",
      'export let names(): Vector(String) = ["a", "b"].map((s) => s ++ "!")',
      'export let m(): Option(Int) = Map.fromVector([("a", 1)]).get("a")',
      'export let bad: Int = "no"',
    ].join("\n"),
  );

  /** Everything a compile hands a host: each module's JavaScript and declarations, and every report. */
  const output = (project: CompiledProject): string =>
    [
      ...project.modules.map((each) => `${each.path}\n${each.javascript.text}\n${each.declarations.text}`),
      ...project.diagnostics.map((diagnostic) => JSON.stringify(diagnostic)),
    ].join("\n");

  /** Overflows in the parser, the resolver and the checker. */
  const overflow = (): void => {
    const overflowing = ["nested parentheses", "nested `match`es", "a `++` chain", "a `+` chain", "a dot chain"];
    for (const { program, deep } of NESTINGS.filter(({ name }) => overflowing.includes(name))) {
      expect(messages(compileMain(module(program(deep))))).toEqual([NESTED_TOO_DEEPLY]);
    }
  };

  test("the next compile is the one made before them, and the one made from an unbuilt standard library", () => {
    const before = output(compileMain(REFERENCE));
    overflow();
    expect(output(compileMain(REFERENCE))).toBe(before);
    // From a standard library not yet built: the overflow comes after its
    // modules are checked, and before the compile would keep them.
    resetStandardLibraryCache();
    overflow();
    expect(output(compileMain(REFERENCE))).toBe(before);
  }, BUDGET_MS);
});
