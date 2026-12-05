import { describe, expect, test } from "vitest";
import { AnalysisSession, type CodeAction } from "../analysis/session.js";
import { EXTRACT_FUNCTION_TITLE } from "./extract-function.js";

/** The program without its two carets, and the selection between them. */
function marked(source: string): { readonly text: string; readonly start: number; readonly end: number } {
  const start = source.indexOf("‸");
  const second = source.indexOf("‸", start + 1);
  if (start < 0 || second < 0) throw new Error("no selection in the source");
  return { text: source.replaceAll("‸", ""), start, end: second - 1 };
}

function session(text: string): AnalysisSession {
  const opened = new AnalysisSession();
  opened.setFile("/main.hex", text);
  return opened;
}

/** Two foreign functions, one impure and one that may fail. */
const WORLD = ["extern from \"./world.js\"", "    fun log(n: Int) ->~ Int", "    fun f(n: Int) ->^ Int", ""];

/** The two, and one that is impure and may fail. */
const WORLD3 = ["extern from \"./world.js\"", "    fun log(n: Int) ->~ Int", "    fun f(n: Int) ->^ Int", "    fun save(n: Int) ->! Int", ""];

const program = (...lines: readonly string[]): string => ["module Main", "", ...lines, ""].join("\n");

function action(source: string): CodeAction | undefined {
  const { text, start, end } = marked(source);
  return session(text).codeActions("/main.hex", { start, end }, { invoked: true })
    .find(({ title }) => title === EXTRACT_FUNCTION_TITLE);
}

/** The program with the selection extracted, `refused: ` and the reason, or `not offered`. */
function extracted(source: string): string {
  const found = action(source);
  if (found === undefined) return "not offered";
  if (found.disabled !== undefined) return `refused: ${found.disabled}`;
  const { text } = marked(source);
  const [edit] = found.edits;
  const after = text.slice(0, edit!.span.start.offset) + edit!.replacement + text.slice(edit!.span.end.offset);
  expect(session(after).diagnostics("/main.hex").map(({ message }) => message)).toEqual([]);
  return after;
}

describe("Extract into a function", () => {
  test("hands on the names it reads from its declaration, in the order of first use, above the declaration", () => {
    expect(extracted(program(
      "export let report(net: Int, rate: Int): String =",
      "    let total = ‸net + net * rate‸",
      "    \"Total: ${total}\"",
    ))).toBe(program(
      "let extracted(net, rate) = net + net * rate",
      "",
      "export let report(net: Int, rate: Int): String =",
      "    let total = extracted(net, rate)",
      "    \"Total: ${total}\"",
    ));
    expect(extracted(program(
      "export let g(xs: Vector(Int), k: Int): Vector(Int) =",
      "    xs |> Vector.map((x) => ‸x * k + 1‸)",
    ))).toBe(program(
      "let extracted(x, k) = x * k + 1",
      "",
      "export let g(xs: Vector(Int), k: Int): Vector(Int) =",
      "    xs |> Vector.map((x) => extracted(x, k))",
    ));
    expect(extracted(program(
      "export let g(xs: Vector(Int), k: Int): Vector(Int) =",
      "    ‸Vector.map(xs, (x) => x * k)‸",
    ))).toBe(program(
      "let extracted(xs, k) = Vector.map(xs, (x) => x * k)",
      "",
      "export let g(xs: Vector(Int), k: Int): Vector(Int) =",
      "    extracted(xs, k)",
    ));
  });

  test("a parameter whose type is a function goes last", () => {
    expect(extracted(program("export let g(cb: (Int) -> Int, a: Int): Int = ‸cb(a) + a‸"))).toBe(program(
      "let extracted(a, cb) = cb(a) + a",
      "",
      "export let g(cb: (Int) -> Int, a: Int): Int = extracted(a, cb)",
    ));
  });

  test("names declared at the top level stay names, and nothing read is a function of no parameters", () => {
    expect(extracted(program(
      "let h(a: Int): Int = a",
      "",
      "export let g(a: Int): Int = ‸h(a) + h(1)‸",
    ))).toBe(program(
      "let h(a: Int): Int = a",
      "",
      "let extracted(a) = h(a) + h(1)",
      "",
      "export let g(a: Int): Int = extracted(a)",
    ));
    expect(extracted(program(...WORLD, "export let g(a: Int): Int = ‸log~(1)‸ + a"))).toBe(program(
      ...WORLD,
      "let extracted() = log~(1)",
      "",
      "export let g(a: Int): Int = extracted~() + a",
    ));
  });

  test("the call wears the mark its calls make together", () => {
    expect(extracted(program(...WORLD, "export let g(a: Int, cb: (Int) ->! Int): Int = ‸(log~(a) + cb!(a))‸ * 2"))).toBe(program(
      ...WORLD,
      "let extracted(a, cb) = log~(a) + cb!(a)",
      "",
      "export let g(a: Int, cb: (Int) ->! Int): Int = extracted!(a, cb) * 2",
    ));
    expect(extracted(program(...WORLD, "export let g(a: Int): Int = ‸log~(a)‸ + 1"))).toBe(program(
      ...WORLD,
      "let extracted(a) = log~(a)",
      "",
      "export let g(a: Int): Int = extracted~(a) + 1",
    ));
    expect(extracted(program(...WORLD, "export let g(a: Int): Int = ‸f^(a) * 2‸"))).toBe(program(
      ...WORLD,
      "let extracted(a) = f^(a) * 2",
      "",
      "export let g(a: Int): Int = extracted^(a)",
    ));
    expect(extracted(program("export let run(a: Int, cb: (Int) ->^ Int): Int = ‸cb^(a) + 1‸"))).toBe(program(
      "let extracted(a, cb) = cb^(a) + 1",
      "",
      "export let run(a: Int, cb: (Int) ->^ Int): Int = extracted^(a, cb)",
    ));
  });

  test("a failure handled inside it leaves the call bare of `^`", () => {
    expect(extracted(program(...WORLD, "export let g(a: Int): Option(Int) = ‸f?(a)‸"))).toBe(program(
      ...WORLD,
      "let extracted(a) = f?(a)",
      "",
      "export let g(a: Int): Option(Int) = extracted(a)",
    ));
    expect(extracted(program(...WORLD, "export let g(a: Int): Result(Int) = ‸attempt f^(a)‸"))).toBe(program(
      ...WORLD,
      "let extracted(a) = attempt f^(a)",
      "",
      "export let g(a: Int): Result(Int) = extracted(a)",
    ));
    expect(extracted(program(
      ...WORLD,
      "export let g(a: Int): Int =",
      "    ‸try f^(a)",
      "    catch",
      "        _ => 0‸",
    ))).toBe(program(
      ...WORLD,
      "let extracted(a) =",
      "    try f^(a)",
      "    catch",
      "        _ => 0",
      "",
      "export let g(a: Int): Int =",
      "    extracted(a)",
    ));
    expect(extracted(program(
      ...WORLD,
      "export let g(a: Int): Int =",
      "    ‸try f^(a)",
      "    catch",
      "        e when a > 0 => 0‸",
    ))).toBe(program(
      ...WORLD,
      "let extracted(a) =",
      "    try f^(a)",
      "    catch",
      "        e when a > 0 => 0",
      "",
      "export let g(a: Int): Int =",
      "    extracted^(a)",
    ));
  });

  test("a lambda it builds is not run by the call", () => {
    expect(extracted(program(...WORLD, "export let g(a: Int): Int = (‸(x: Int) => log~(x + a)‸)~(1)"))).toBe(program(
      ...WORLD,
      "let extracted(a) = (x: Int) => log~(x + a)",
      "",
      "export let g(a: Int): Int = (extracted(a))~(1)",
    ));
  });

  test("goes above the comments written on the declaration", () => {
    expect(extracted(program(
      "let k = 1",
      "-- A doc.",
      "-- Two lines.",
      "export let g(a: Int): Int = ‸a + k‸",
    ))).toBe(program(
      "let k = 1",
      "",
      "let extracted(a) = a + k",
      "",
      "-- A doc.",
      "-- Two lines.",
      "export let g(a: Int): Int = extracted(a)",
    ));
  });

  test("writes the types where on its own it would have another, and a call that widens what it hands on is no way to keep it", () => {
    expect(extracted(program("export let g(x: Int, y: Int): BigInt = ‸x * y‸"))).toBe(program(
      "let extracted(x: Int, y: Int): BigInt = x * y",
      "",
      "export let g(x: Int, y: Int): BigInt = extracted(x, y)",
    ));
  });

  test("a lone integer literal is left untyped", () => {
    expect(extracted(program("export let g(r: Rat): Rat = ‸1‸ + r"))).toBe(program(
      "let extracted() = 1",
      "",
      "export let g(r: Rat): Rat = extracted() + r",
    ));
  });

  test("writes the parameters' types where a dot call needs one", () => {
    expect(extracted(program("export let g(xs: Vector(Int)): Int = ‸xs.length()‸ + 1"))).toBe(program(
      "let extracted(xs: Vector(Int)) = xs.length()",
      "",
      "export let g(xs: Vector(Int)): Int = extracted(xs) + 1",
    ));
  });

  test("refuses to assign a `var` declared outside it, and hands one it reads on", () => {
    expect(extracted(program(
      "export let g(a: Int): Int =",
      "    var n = a",
      "    ‸n := n + 1‸",
      "    n",
    ))).toBe(
      "refused: It assigns `n`, which is declared outside it, and a function cannot assign a `var` declared outside it.",
    );
    expect(extracted(program(
      "export let g(a: Int): Int =",
      "    var n = a",
      "    n := ‸n * 2‸",
      "    n",
    ))).toBe(program(
      "let extracted(n) = n * 2",
      "",
      "export let g(a: Int): Int =",
      "    var n = a",
      "    n := extracted(n)",
      "    n",
    ));
  });

  test("a block becomes the body, below the head", () => {
    expect(extracted(program(
      "export let g(a: Int): Int =",
      "    let b = a + 1",
      "    if a > 0 then",
      "        ‸let c = b * 2",
      "        c + a‸",
      "    else",
      "        b",
    ))).toBe(program(
      "let extracted(b, a) =",
      "    let c = b * 2",
      "    c + a",
      "",
      "export let g(a: Int): Int =",
      "    let b = a + 1",
      "    if a > 0 then",
      "        extracted(b, a)",
      "    else",
      "        b",
    ));
  });

  test("a body over several lines whose first line opens a bracket starts on the head's line, comments with it", () => {
    expect(extracted(program(
      "export let g(a: Int): Vector(Int) =",
      "    let v = ‸[",
      "        a, -- the first",
      "        a + 1,",
      "    ]‸",
      "    v",
    ))).toBe(program(
      "let extracted(a) = [",
      "    a, -- the first",
      "    a + 1,",
      "]",
      "",
      "export let g(a: Int): Vector(Int) =",
      "    let v = extracted(a)",
      "    v",
    ));
  });

  test("a `fun` block's member hands its siblings on, and the function goes above the block", () => {
    expect(extracted(program(
      "fun",
      "    even(n: Int): Bool = if n == 0 then True else odd(n - 1)",
      "    odd(n: Int): Bool = if n == 0 then False else ‸even(n - 1)‸",
    ))).toBe(program(
      "let extracted(n, even) = even(n - 1)",
      "",
      "fun",
      "    even(n: Int): Bool = if n == 0 then True else odd(n - 1)",
      "    odd(n: Int): Bool = if n == 0 then False else extracted(n, even)",
    ));
  });

  test("the first of extracted, extracted2\u2026 the module does not write", () => {
    expect(extracted(program(
      "let extracted = 1",
      "",
      "export let g(a: Int): Int = ‸a * 2‸ + extracted",
    ))).toBe(program(
      "let extracted = 1",
      "",
      "let extracted2(a) = a * 2",
      "",
      "export let g(a: Int): Int = extracted2(a) + extracted",
    ));
  });

  test("runs where the expression ran: the right side of `and`, a `while` head, a guard, a `match` with a `catch` and a string's hole are offered", () => {
    expect(extracted(program(...WORLD, "export let g(a: Int): Bool = a > 0 and ‸log~(a) > 1‸"))).toBe(program(
      ...WORLD,
      "let extracted(a) = log~(a) > 1",
      "",
      "export let g(a: Int): Bool = a > 0 and extracted~(a)",
    ));
    expect(extracted(program(
      ...WORLD,
      "export let g(a: Int): Int =",
      "    var n = a",
      "    while ‸n > 0‸ do",
      "        n := n - 1",
      "    n",
    ))).toBe(program(
      ...WORLD,
      "let extracted(n) = n > 0",
      "",
      "export let g(a: Int): Int =",
      "    var n = a",
      "    while extracted(n) do",
      "        n := n - 1",
      "    n",
    ));
    expect(extracted(program("export let g(a: Int): String = \"${‸a + 1‸} more\""))).toBe(program(
      "let extracted(a) = a + 1",
      "",
      "export let g(a: Int): String = \"${extracted(a)} more\"",
    ));
    expect(extracted(program(
      "export let g(o: Option(Int), k: Int): Int =",
      "    match o with",
      "        Some(n) when ‸n > k‸ => n",
      "        _ => 0",
    ))).toBe(program(
      "let extracted(n, k) = n > k",
      "",
      "export let g(o: Option(Int), k: Int): Int =",
      "    match o with",
      "        Some(n) when extracted(n, k) => n",
      "        _ => 0",
    ));
    expect(extracted(program(
      ...WORLD,
      "export let g(a: Int): Int =",
      "    match ‸f^(a)‸ with",
      "        n => n",
      "    catch",
      "        _ => 0",
    ))).toBe(program(
      ...WORLD,
      "let extracted(a) = f^(a)",
      "",
      "export let g(a: Int): Int =",
      "    match extracted^(a) with",
      "        n => n",
      "    catch",
      "        _ => 0",
    ));
  });

  test("an `assert` condition is refused, and so is a declaration that does not begin its line", () => {
    expect(extracted(program("export let g(a: Int): Int =", "    assert ‸a > 0‸", "    a"))).toBe(
      "refused: `assert` reports its condition's text, which would then be the call.",
    );
    expect(extracted(program("let k = 1; export let g(a: Int): Int = ‸a + k‸"))).toBe(
      "refused: Its declaration does not begin its line, so there is no line above it for the function.",
    );
  });

  test("is not offered on part of an expression or on what an assignment writes to", () => {
    expect(extracted(program("export let g(a: Int): Int = a‸ + 1‸"))).toBe("not offered");
    expect(extracted(program("export let g(a: Int): Int =", "    var n = a", "    ‸n‸ := 2", "    n"))).toBe("not offered");
  });

  test("the name is one stand-in, in the definition and the call", () => {
    const { text, start, end } = marked(program("export let f(a: Int): Int = ‸a * 2‸ + 1"));
    const found = session(text).codeActions("/main.hex", { start, end }, { invoked: true })
      .find(({ title }) => title === EXTRACT_FUNCTION_TITLE);
    expect(found?.edits[0]?.snippet?.text).toBe(
      "let ${1:extracted}(a) = a * 2\n\nexport let f(a: Int): Int = ${1:extracted}(a)$0",
    );
  });

  test("refuses a call that would widen what it hands on, and writes the parameters' types instead", () => {
    expect(extracted(program("export let g(d: BigInt, i: Int): BigInt = ‸d + i * i‸"))).toBe(program(
      "let extracted(d: BigInt, i: Int) = d + i * i",
      "",
      "export let g(d: BigInt, i: Int): BigInt = extracted(d, i)",
    ));
    expect(extracted(program(
      "export let g(d: BigInt, i: Int): BigInt =",
      "    ‸let t = i * i",
      "    d + t‸",
    ))).toBe(program(
      "let extracted(i: Int, d: BigInt) =",
      "    let t = i * i",
      "    d + t",
      "",
      "export let g(d: BigInt, i: Int): BigInt =",
      "    extracted(i, d)",
    ));
  });

  test("refuses an edit that would take a report away", () => {
    expect(extracted(program(
      "export let g(a: Int): Int =",
      "    var n = a",
      "    let k = ‸() => n + 1‸",
      "    k()",
    ))).toBe(
      "refused: Making it a function would take away a report: `n` is a `var` and cannot be used inside a lambda; copy it to a `let` first.",
    );
  });

  test("goes above a block comment written on the declaration", () => {
    expect(extracted(program("let k = 1", "{- A doc", "   for g. -}", "export let g(a: Int): Int = ‸a + k‸"))).toBe(program(
      "let k = 1",
      "",
      "let extracted(a) = a + k",
      "",
      "{- A doc",
      "   for g. -}",
      "export let g(a: Int): Int = extracted(a)",
    ));
  });

  test("marks the call for a pipe stage's mark, a `!` call's, and a `match`'s `catch`", () => {
    expect(extracted(program(...WORLD3, "export let g(a: Int): Int = ‸a |> log~ |> f^‸"))).toBe(program(
      ...WORLD3,
      "let extracted(a) = a |> log~ |> f^",
      "",
      "export let g(a: Int): Int = extracted!(a)",
    ));
    expect(extracted(program(...WORLD3, "export let g(a: Int): Int = ‸save!(a)‸ + 1"))).toBe(program(
      ...WORLD3,
      "let extracted(a) = save!(a)",
      "",
      "export let g(a: Int): Int = extracted!(a) + 1",
    ));
    expect(extracted(program(
      ...WORLD3,
      "export let g(a: Int): Int =",
      "    ‸match save!(a) with",
      "        n => f^(n)",
      "    catch",
      "        _ as e => 0‸",
    ))).toBe(program(
      ...WORLD3,
      "let extracted(a) =",
      "    match save!(a) with",
      "        n => f^(n)",
      "    catch",
      "        _ as e => 0",
      "",
      "export let g(a: Int): Int =",
      "    extracted!(a)",
    ));
    expect(extracted(program(
      ...WORLD3,
      "export let g(a: Int): Int =",
      "    ‸try save!(a)",
      "    catch",
      "        _ as e => 0‸",
    ))).toBe(program(
      ...WORLD3,
      "let extracted(a) =",
      "    try save!(a)",
      "    catch",
      "        _ as e => 0",
      "",
      "export let g(a: Int): Int =",
      "    extracted~(a)",
    ));
  });

  test("a `fun` block's first member hands on a sibling below it", () => {
    expect(extracted(program(
      "fun",
      "    even(n: Int): Bool = if n == 0 then True else ‸odd(n - 1)‸",
      "    odd(n: Int): Bool = if n == 0 then False else even(n - 1)",
    ))).toBe(program(
      "let extracted(n, odd) = odd(n - 1)",
      "",
      "fun",
      "    even(n: Int): Bool = if n == 0 then True else extracted(n, odd)",
      "    odd(n: Int): Bool = if n == 0 then False else even(n - 1)",
    ));
  });

  test("a line too long for the head's goes below it", () => {
    const long = "a + a + a + a + a + a + a + a + a + a + a + a + a + a + a + a + a + a + a + a + a + a + a + a + a";
    expect(extracted(program(`export let g(a: Int): Int = ‸${long}‸`))).toBe(program(
      "let extracted(a) =",
      `    ${long}`,
      "",
      `export let g(a: Int): Int = extracted(a)`,
    ));
  });
});
