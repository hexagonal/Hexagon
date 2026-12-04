import { describe, expect, test } from "vitest";
import { AnalysisSession, type CodeAction } from "../analysis/session.js";
import { EXTRACT_LET_TITLE } from "./extract-let.js";

/** The program without its two carets, and the selection between them. */
function marked(source: string): { readonly text: string; readonly start: number; readonly end: number } {
  const start = source.indexOf("‸");
  const second = source.indexOf("‸", start + 1);
  if (start < 0 || second < 0) throw new Error("no selection in the source");
  return { text: source.replaceAll("‸", ""), start, end: second - 1 };
}

/** Other files of the program, by path. */
type Files = Readonly<Record<string, string>>;

function session(text: string, files: Files = {}): AnalysisSession {
  const opened = new AnalysisSession();
  for (const [path, written] of Object.entries(files)) opened.setFile(path, written);
  opened.setFile("/main.hex", text);
  return opened;
}

/** Two foreign functions, one impure and one that may fail. */
const WORLD = ["extern from \"./world.js\"", "    fun log(n: Int) ->~ Int", "    fun f(n: Int) ->^ Int", ""];

const program = (...lines: readonly string[]): string => ["module Main", "", ...lines, ""].join("\n");

function action(source: string, files: Files = {}): CodeAction | undefined {
  const { text, start, end } = marked(source);
  return session(text, files).codeActions("/main.hex", { start, end }, { invoked: true })
    .find(({ title }) => title === EXTRACT_LET_TITLE);
}

/** The program with the selection extracted, `refused: ` and the reason, or `not offered`. */
function extracted(source: string, files: Files = {}): string {
  const found = action(source, files);
  if (found === undefined) return "not offered";
  if (found.disabled !== undefined) return `refused: ${found.disabled}`;
  const { text } = marked(source);
  const [edit] = found.edits;
  const after = text.slice(0, edit!.span.start.offset) + edit!.replacement + text.slice(edit!.span.end.offset);
  expect(session(after, files).diagnostics("/main.hex").map(({ message }) => message)).toEqual([]);
  return after;
}

describe("Extract into a `let`", () => {
  test("names the expression above its statement, in the innermost block", () => {
    expect(extracted(program(
      "export let report(net: Int, rate: Int): String =",
      "    let total = ‸net + net * rate‸",
      "    \"Total: ${total}\"",
    ))).toBe(program(
      "export let report(net: Int, rate: Int): String =",
      "    let extracted = net + net * rate",
      "    let total = extracted",
      "    \"Total: ${total}\"",
    ));
  });

  test("a body that is not a block becomes one", () => {
    expect(extracted(program("export let f(a: Int): Int = ‸a * 2‸ + 1"))).toBe(program(
      "export let f(a: Int): Int =",
      "    let extracted = a * 2",
      "    extracted + 1",
    ));
  });

  test("a branch becomes a block, and what follows it on its line goes below", () => {
    expect(extracted(program(
      "export let f(c: Bool, a: Int, b: Int): Int =",
      "    let y = if c then ‸a + 1‸ else b",
      "    y",
    ))).toBe(program(
      "export let f(c: Bool, a: Int, b: Int): Int =",
      "    let y = if c then",
      "        let extracted = a + 1",
      "        extracted",
      "    else b",
      "    y",
    ));
  });

  test("a lambda's body, an arm's body and a `try`'s body are bodies of their own", () => {
    expect(extracted(program(
      "export let g(xs: Vector(Int)): Vector(Int) =",
      "    xs.map((x) => ‸x * 2‸ + 1)",
    ))).toBe(program(
      "export let g(xs: Vector(Int)): Vector(Int) =",
      "    xs.map((x) =>",
      "        let extracted = x * 2",
      "        extracted + 1)",
    ));
    expect(extracted(program(
      "export let m(o: Option(Int)): Int =",
      "    match o with",
      "        Some(v) => ‸v * 2‸ + 1",
      "        None => 0",
    ))).toBe(program(
      "export let m(o: Option(Int)): Int =",
      "    match o with",
      "        Some(v) =>",
      "            let extracted = v * 2",
      "            extracted + 1",
      "        None => 0",
    ));
    // Inside the `try`, where its `catch` still guards it.
    expect(extracted(program(
      ...WORLD,
      "export let t(a: Int): Int =",
      "    try ‸f^(a)‸ + 1 catch",
      "        _ => 0",
    ))).toBe(program(
      ...WORLD,
      "export let t(a: Int): Int =",
      "    try",
      "        let extracted = f^(a)",
      "        extracted + 1",
      "    catch",
      "        _ => 0",
    ));
  });

  test("a loop's body on its head's line opens lines too", () => {
    expect(extracted(program(
      "export let g(xs: Vector(Int)): Unit =",
      "    for x in xs do ignore(‸x * 2‸)",
    ))).toBe(program(
      "export let g(xs: Vector(Int)): Unit =",
      "    for x in xs do",
      "        let extracted = x * 2",
      "        ignore(extracted)",
    ));
  });

  test("a string's hole, its statement above", () => {
    expect(extracted(program("export let s(a: Int): String = \"n: ${‸a + 1‸}\""))).toBe(program(
      "export let s(a: Int): String =",
      "    let extracted = a + 1",
      "    \"n: ${extracted}\"",
    ));
  });

  test("an expression over several lines keeps its shape, and its comments go with it", () => {
    expect(extracted(program(
      "let add(p: Int, q: Int): Int = p + q",
      "export let g(a: Int): Int =",
      "    let y = ‸add(",
      "        a, -- the first",
      "        a,",
      "    )‸ + 1",
      "    y",
    ))).toBe(program(
      "let add(p: Int, q: Int): Int = p + q",
      "export let g(a: Int): Int =",
      "    let extracted = add(",
      "        a, -- the first",
      "        a,",
      "    )",
      "    let y = extracted + 1",
      "    y",
    ));
    expect(extracted(program(
      "export let g(a: Int): Int =",
      "    let y = a * 2 -- doubled",
      "    ‸y {- the y -} + 1‸",
    ))).toBe(program(
      "export let g(a: Int): Int =",
      "    let y = a * 2 -- doubled",
      "    let extracted = y {- the y -} + 1",
      "    extracted",
    ));
  });

  test("the parentheses around a selection only group, and stay behind", () => {
    expect(extracted(program("export let g(a: Int, b: Int): Int = ‸(a + b)‸ * 2"))).toBe(program(
      "export let g(a: Int, b: Int): Int =",
      "    let extracted = a + b",
      "    extracted * 2",
    ));
  });

  test("the name is one the module does not write, one stand-in in both places", () => {
    expect(extracted(program(
      "export let g(a: Int): Int =",
      "    let extracted = 1",
      "    ‸a * 2‸ + extracted",
    ))).toBe(program(
      "export let g(a: Int): Int =",
      "    let extracted = 1",
      "    let extracted2 = a * 2",
      "    extracted2 + extracted",
    ));
    expect(action(program("export let f(a: Int): Int = ‸a * 2‸ + 1"))?.edits.map(({ snippet }) => snippet?.text)).toEqual([
      "export let f(a: Int): Int =\n    let ${1:extracted} = a * 2\n    ${1:extracted} + 1$0",
    ]);
  });
});

describe("Extract into a `let`, when the expression runs", () => {
  test("refused on the right of `and`, `or` and `implies`, naming the `if`", () => {
    for (const operator of ["and", "or", "implies"]) {
      expect(extracted(program(`export let a(p: Bool, q: Int): Bool = p ${operator} ‸q > 1‸`))).toBe(
        `refused: It runs only where the left side of \`${operator}\` does not settle the answer, and a \`let\` would run it every time. Write the \`${operator}\` as an \`if\` first.`,
      );
    }
    // The left side runs every time.
    expect(extracted(program("export let a(p: Bool, q: Int): Bool = ‸q > 1‸ and p"))).toBe(program(
      "export let a(p: Bool, q: Int): Bool =",
      "    let extracted = q > 1",
      "    extracted and p",
    ));
    // A lambda on the right is a body of its own.
    expect(extracted(program("export let a(p: Bool, xs: Vector(Int)): Bool = p and xs.any((x) => ‸x > 1‸)"))).toBe(program(
      "export let a(p: Bool, xs: Vector(Int)): Bool = p and xs.any((x) =>",
      "    let extracted = x > 1",
      "    extracted)",
    ));
  });

  test("refused in a `while` head, a `when` guard and an `assert`", () => {
    expect(extracted(program(
      "export let w(n: Int): Int =",
      "    var i = 0",
      "    while ‸i < n‸ do",
      "        i := i + 1",
      "    i",
    ))).toBe("refused: It is part of a `while` head, which runs before every pass, and a `let` would run it once.");
    expect(extracted(program(
      "export let m(o: Option(Int)): Int =",
      "    match o with",
      "        Some(v) when ‸v > 2‸ => v",
      "        _ => 0",
    ))).toBe("refused: It is part of a `when` guard, which runs only where its arm's pattern matches.");
    expect(extracted(program("export let r(x: Int): Unit =", "    assert ‸x > 0‸"))).toBe(
      "refused: `assert` reports its condition's text, which would then be the new name.",
    );
  });

  test("an impure or failing expression moves only past what is pure and cannot fail", () => {
    expect(extracted(program(...WORLD, "export let g(a: Int): Int =", "    let y = log~(a) + ‸f^(a)‸", "    y"))).toBe(
      "refused: It may fail, and `log~(a)` runs before it in its statement, so the `let` would change which runs first.",
    );
    expect(extracted(program(...WORLD, "export let g(a: Int): Int =", "    let y = f^(a) + ‸log~(a)‸", "    y"))).toBe(
      "refused: It is impure, and `f^(a)` runs before it in its statement, so the `let` would change which runs first.",
    );
    expect(extracted(program(...WORLD, "export let g(a: Int): Int =", "    let y = ‸f^(a)‸ + log~(a)", "    y"))).toBe(program(
      ...WORLD,
      "export let g(a: Int): Int =",
      "    let extracted = f^(a)",
      "    let y = extracted + log~(a)",
      "    y",
    ));
    // A pure expression moves past anything.
    expect(extracted(program(...WORLD, "export let g(a: Int): Int =", "    let y = log~(a) + ‸a * 2‸", "    y"))).toBe(program(
      ...WORLD,
      "export let g(a: Int): Int =",
      "    let extracted = a * 2",
      "    let y = log~(a) + extracted",
      "    y",
    ));
    // A lambda before it runs only when called.
    expect(extracted(program(
      ...WORLD,
      "export let g(a: Int): (() -> Int, Int) =",
      "    let y = (() => 1, ‸f^(a)‸)",
      "    y",
    ))).toBe(program(
      ...WORLD,
      "export let g(a: Int): (() -> Int, Int) =",
      "    let extracted = f^(a)",
      "    let y = (() => 1, extracted)",
      "    y",
    ));
  });

  test("refused after the first comparison of a chain, which runs the rest only where it holds", () => {
    expect(extracted(program(...WORLD, "export let g(a: Int, b: Int, c: Int): Bool = a < b < ‸f^(c)‸"))).toBe(
      "refused: It runs only where the comparisons before it in the chain hold, and a `let` would run it every time.",
    );
    expect(extracted(program("export let g(a: Int, b: Int, c: Int): Bool = a < ‸b * 2‸ < c"))).toBe(program(
      "export let g(a: Int, b: Int, c: Int): Bool =",
      "    let extracted = b * 2",
      "    a < extracted < c",
    ));
  });

  test("refused where it assigns a `var` read before it in its statement", () => {
    expect(extracted(program(
      "export let g(a: Int): (Int, Unit) =",
      "    var x = a",
      "    let y = (x * 3, ‸if a > 0 then x := 2 else ()‸)",
      "    y",
    ))).toBe("refused: It assigns `x`, which is read before it in its statement, so the `let` would assign it too early.");
  });

  test("refused where a `var` it reads is assigned before it in its statement", () => {
    expect(extracted(program(
      "export let g(a: Int): (Unit, Int) =",
      "    var x = a",
      "    let y = (if a > 0 then x := 2 else (), ‸x * 3‸)",
      "    y",
    ))).toBe("refused: `x` is assigned before it in its statement, so the `let` would read it too early.");
  });

  test("refused where a `match`'s `catch` guards it", () => {
    const source = (subject: string): string =>
      program(
        "exception Boom",
        "let source(n: Int): Int = if n > 0 then throw^(Boom) else n",
        "export let run(n: Int): Int =",
        `    match ${subject} with`,
        "        0 => 0",
        "        _ => 1",
        "    catch",
        "        Boom => 2",
      );
    expect(extracted(source("‸source^(n)‸"))).toBe("refused: It runs inside the `match`'s `catch`, and a `let` would run it outside.");
    expect(extracted(source("source^(‸n + 1‸)"))).toBe(program(
      "exception Boom",
      "let source(n: Int): Int = if n > 0 then throw^(Boom) else n",
      "export let run(n: Int): Int =",
      "    let extracted = n + 1",
      "    match source^(extracted) with",
      "        0 => 0",
      "        _ => 1",
      "    catch",
      "        Boom => 2",
    ));
  });
});

describe("Extract into a `let`, the expression's type", () => {
  test("written where on its own it would have another", () => {
    // `x * y` multiplies `BigInt`s where it stands, and `Int`s on its own.
    expect(extracted(program("export let c(x: Int, y: Int): BigInt = ‸x * y‸"))).toBe(program(
      "export let c(x: Int, y: Int): BigInt =",
      "    let extracted: BigInt = x * y",
      "    extracted",
    ));
    expect(extracted(program("export let e: Rat = ‸0.1 + 0.2‸"))).toBe(program(
      "export let e: Rat =",
      "    let extracted: Rat = 0.1 + 0.2",
      "    extracted",
    ));
    // A lambda would generalize on its own.
    expect(extracted(program("export let h(xs: Vector(Int)): Vector(Int) = xs.map(‸(x) => x + 1‸)"))).toBe(program(
      "export let h(xs: Vector(Int)): Vector(Int) =",
      "    let extracted: Int -> Int = (x) => x + 1",
      "    xs.map(extracted)",
    ));
  });

  test("refused where a name inside it would change its type, and the type cannot be written", () => {
    expect(extracted(program("export let f(x: a, ys: Vector(a)): Vector(a) = ys.map(‸(y) => x‸)"))).toBe(
      "refused: Naming it with a `let` would change the type of `y` from `a` to `b`.",
    );
  });

  test("not written where it would not change", () => {
    expect(extracted(program("export let c(x: Int, y: Int): Int = ‸x * y‸ + 1"))).toBe(program(
      "export let c(x: Int, y: Int): Int =",
      "    let extracted = x * y",
      "    extracted + 1",
    ));
  });

  test("a lone integer literal left untyped: an `Int` widened where it is used is the same number", () => {
    expect(extracted(program("export let a(r: Rat): Rat = ‸1‸ + r"))).toBe(program(
      "export let a(r: Rat): Rat =",
      "    let extracted = 1",
      "    extracted + r",
    ));
    expect(extracted(program("export let a(r: Rat): Rat = ‸-1‸ + r"))).toBe(program(
      "export let a(r: Rat): Rat =",
      "    let extracted = -1",
      "    extracted + r",
    ));
  });
});

describe("Extract into a `let`, not offered or refused", () => {
  test("not offered for less or more than one whole expression, or what is assigned to", () => {
    expect(extracted(program("export let g(a: Int): Int = a ‸+ 1‸"))).toBe("not offered");
    // A caret alone selects nothing.
    expect(extracted(program("export let g(a: Int): Int = ‸‸a + 1"))).toBe("not offered");
    expect(extracted(program("export let g(a: Int): Int =", "    var x = a", "    ‸x‸ := 2", "    x"))).toBe("not offered");
  });

  test("refused for a whole block, which has statements of its own", () => {
    expect(extracted(program("export let g(a: Int): Int =", "    ‸let b = a", "    b‸"))).toBe(
      "refused: It is a block of statements. Select an expression inside it.",
    );
  });

  test("refused where the edit would parse as another program", () => {
    expect(extracted(program("export let g(a: Int): Int = ‸a‸ + 1; export let k: Int = 2"))).toBe(
      "refused: Written with a `let` here, it would parse as a different program.",
    );
  });
});
