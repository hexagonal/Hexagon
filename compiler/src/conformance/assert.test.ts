import { describe, expect, test } from "vitest";

import { AnalysisSession } from "../analysis/session.js";
import { formatDocument } from "../formatting/format.js";
import { type ProjectPackage } from "../project.js";
import * as Source from "../support/source.js";
import { compileFiles, runProject } from "../support/test-project.js";

/**
 * Conformance for `assert` (Exceptions §8.7, §9; Lexer §4.1; Lexer & Layout
 * §2.1; Operators §3.2): the body form that checks a condition and throws the
 * prelude's `AssertionFault`, whose message is the condition's text on one
 * line and the place of the word `assert`, counted from its package's
 * directory.
 */

const HEADER = "module Main\n\n";

const text = (source: string): string => HEADER + source;

function diagnostics(source: string) {
  return compileFiles([["/main.hex", text(source)]]).diagnostics;
}

/** Each report as `[the text its primary spans, its message]`. */
function reports(source: string): readonly (readonly [string, string])[] {
  const whole = text(source);
  return diagnostics(source).map(({ primary, message }) =>
    [whole.slice(primary.start.offset, primary.end.offset), message] as const
  );
}

function messages(source: string): readonly string[] {
  return diagnostics(source).map(({ message }) => message);
}

/** Each report's fixits as `[message, the source with its edits applied]`. */
function repairs(source: string): readonly (readonly [string, string])[] {
  const whole = text(source);
  return diagnostics(source).flatMap(({ fixes }) =>
    (fixes ?? []).map(({ message, edits }) => {
      let result = whole;
      for (const { span, replacement } of [...edits].sort((a, b) => b.span.start.offset - a.span.start.offset)) {
        result = result.slice(0, span.start.offset) + replacement + result.slice(span.end.offset);
      }
      return [message, result.slice(HEADER.length)] as const;
    })
  );
}

/** What calling `name` with `argument` threw, or `undefined` where it returned. */
function thrownBy(exports: Record<string, unknown>, name: string, argument?: unknown) {
  try {
    (exports[name] as (value: unknown) => unknown)(argument);
    return undefined;
  } catch (error) {
    return error as { name?: string; message?: string; $hex?: string };
  }
}

const run = (source: string) => runProject([["/main.hex", text(source)]]);

describe("Exceptions §8.7: `assert c` is `if c then () else throw(AssertionFault(report))`", () => {
  test("it is `Unit`, and holds without a sound", async () => {
    const exports = await run("export let check(n: Int): Unit = assert n > 0\n");
    expect(thrownBy(exports, "check", 1)).toBeUndefined();
    expect((exports["check"] as (n: number) => unknown)(1)).toBeUndefined();
  });

  test("where the condition is false it throws the prelude's `AssertionFault`, its message the text and place", async () => {
    const exports = await run("export let check(n: Int): Unit = assert n > 0\n");
    const thrown = thrownBy(exports, "check", 0);
    expect(thrown?.name).toBe("AssertionFault");
    expect(thrown?.$hex).toBe("Hex.Prelude");
    expect(thrown?.message).toBe("n > 0, at main.hex:3:34");
    expect(String(thrown)).toBe("AssertionFault: n > 0, at main.hex:3:34");
  });

  test("it eats to the right, so it checks the whole of what follows it", async () => {
    const exports = await run(
      "export let both(n: Int): Unit = assert n > 0 and n < 10\n" +
        "export let piped(n: Int): Unit = assert n |> ((m) => m > 0)\n",
    );
    expect(thrownBy(exports, "both", 5)).toBeUndefined();
    expect(thrownBy(exports, "both", 50)?.message).toBe("n > 0 and n < 10, at main.hex:3:33");
    expect(thrownBy(exports, "piped", 1)).toBeUndefined();
    expect(thrownBy(exports, "piped", -1)?.message).toBe("n |> ((m) => m > 0), at main.hex:4:34");
  });

  test("it stands as a statement, the block going on after it", async () => {
    const exports = await run(
      "export let twice(n: Int): Int =\n" +
        "    assert n > 0\n" +
        "    let m = n * 2\n" +
        "    assert m < 100\n" +
        "    m\n",
    );
    expect((exports["twice"] as (n: number) => number)(3)).toBe(6);
    expect(thrownBy(exports, "twice", 0)?.message).toBe("n > 0, at main.hex:4:5");
    expect(thrownBy(exports, "twice", 60)?.message).toBe("m < 100, at main.hex:6:5");
  });

  test("the module's own `AssertionFault` is not the one it throws, and a catch arm reads the report", async () => {
    const exports = await run(
      "fault AssertionFault(message: String)\n" +
        "export let caught(n: Int): String =\n" +
        "    try\n" +
        "        assert n > 0\n" +
        "        \"held\"\n" +
        "    catch\n" +
        "        Prelude.AssertionFault(message) => message\n",
    );
    expect((exports["caught"] as (n: number) => string)(1)).toBe("held");
    expect((exports["caught"] as (n: number) => string)(0)).toBe("n > 0, at main.hex:6:9");
  });

  test("a failure in the condition passes through untouched, and its call keeps its mark", async () => {
    const source = "exception Oops\n" +
      "let valid(n: Int): Bool = if n == 0 then throw^(Oops) else if n < 0 then throw(IndexFault(n, 0)) else True\n" +
      "export let check(n: Int): Unit = assert valid^(n)\n";
    expect(messages(source)).toEqual([]);
    const exports = await run(source);
    expect(thrownBy(exports, "check", 0)?.name).toBe("Oops");
    expect(thrownBy(exports, "check", -1)?.name).toBe("IndexFault");
    expect(thrownBy(exports, "check", 1)).toBeUndefined();
  });

  test("it adds no colour: a pure condition leaves its function pure, a failing one is the function's", () => {
    const whole = text("exception Oops\nlet valid(n: Int): Bool = if n == 0 then throw^(Oops) else True\n" +
      "let check(n: Int) = assert n > 0\nlet fails(n: Int) = assert valid^(n)\n");
    const session = new AnalysisSession();
    session.setFile("/main.hex", whole);
    expect(session.hover("/main.hex", whole.indexOf("check(") + 1)?.displayedType).toBe("Int -> Unit");
    expect(session.hover("/main.hex", whole.indexOf("fails(") + 1)?.displayedType).toBe("Int ->^ Unit");
    expect(session.diagnostics("/main.hex").map(({ message }) => message)).toEqual([]);
  });
});

describe("Exceptions §8.7: the text is the condition on one line", () => {
  test("gaps become one space, touching tokens stay touching, and a comment is a gap", async () => {
    const exports = await run(
      "export let check(xs: Vector(Int)): Unit =\n" +
        "    assert xs.length()>0   and {- here -} xs[0]  ==  1\n",
    );
    expect(thrownBy(exports, "check", [])?.message).toBe("xs.length()>0 and xs[0] == 1, at main.hex:4:5");
  });

  test("a block's items are joined with `; `, and a line carried on is one space", async () => {
    const exports = await run(
      "export let check(amounts: Vector(Int), expected: Int): Unit =\n" +
        "    assert\n" +
        "        let total = amounts.sum() -- the whole\n" +
        "        total\n" +
        "            == expected\n",
    );
    const check = exports["check"] as (amounts: readonly number[], expected: number) => unknown;
    expect(check([1, 2], 3)).toBeUndefined();
    let thrown: { message?: string } | undefined;
    try {
      check([1, 2], 4);
    } catch (error) {
      thrown = error as { message?: string };
    }
    expect(thrown?.message).toBe("let total = amounts.sum(); total == expected, at main.hex:4:5");
  });

  test("a line break in a string is written `\\n`, and a hole's code is spaced as code", async () => {
    const exports = await run(
      "export let check(n: Int): Unit = assert \"a\nb${  n  }\".length() == 0\n",
    );
    expect(thrownBy(exports, "check", 1)?.message).toBe("\"a\\nb${ n }\".length() == 0, at main.hex:3:34");
  });

  test("a grouped condition keeps its parentheses, and a tuple that only begins it is ordinary", async () => {
    const exports = await run(
      "export let grouped(n: Int): Unit = assert(n > 0)\n" +
        "export let pairs(n: Int): Unit = assert (n, 1) == (1, n)\n",
    );
    expect(thrownBy(exports, "grouped", 0)?.message).toBe("(n > 0), at main.hex:3:36");
    expect(thrownBy(exports, "pairs", 1)).toBeUndefined();
    expect(thrownBy(exports, "pairs", 2)?.message).toBe("(n, 1) == (1, n), at main.hex:4:34");
  });

  test("every spelling of a line break in a string is written `\\n`, a nested string's too", async () => {
    const exports = await run(
      "export let crlf(n: Int): Unit = assert \"a\r\nb\" == \"\"\n" +
        "export let cr(n: Int): Unit = assert \"a\rb\" == \"\"\n" +
        "export let nested(n: Int): Unit = assert \"a${ \"x\ny${n}\" }b\" == \"\"\n" +
        "export let tail(n: Int): Unit = assert \"a${n}\nb\" == \"\"\n",
    );
    expect(thrownBy(exports, "crlf", 1)?.message).toBe("\"a\\nb\" == \"\", at main.hex:3:33");
    expect(thrownBy(exports, "cr", 1)?.message).toBe("\"a\\nb\" == \"\", at main.hex:5:31");
    expect(thrownBy(exports, "nested", 1)?.message).toBe("\"a${ \"x\\ny${n}\" }b\" == \"\", at main.hex:7:35");
    expect(thrownBy(exports, "tail", 1)?.message).toBe("\"a${n}\\nb\" == \"\", at main.hex:9:33");
  });

  test("a hole's tokens that touch still touch, its gaps are one space, and a comment in it is a gap", async () => {
    const exports = await run(
      "export let check(n: Int): Unit = assert \"a${n+1}b${ n  +  1 }c${n}d${ n {- } -} }\" == \"\"\n",
    );
    expect(thrownBy(exports, "check", 1)?.message)
      .toBe("\"a${n+1}b${ n + 1 }c${n}d${ n }\" == \"\", at main.hex:3:34");
  });

  test("an empty hole is the string's own report, and the form reads past it", () => {
    expect(messages("let c(n: Int): Unit = assert \"a${}b${ }\" == \"\"\n").length).toBeGreaterThan(0);
  });

  test("the column counts UTF-16 code units, from 1", async () => {
    const exports = await run("export let check(n: Int): Unit = if \"😀\" == \"\" then () else assert n > 0\n");
    expect(thrownBy(exports, "check", 0)?.message).toBe("n > 0, at main.hex:3:61");
  });
});

describe("Exceptions §8.7: the place is the file's path from its package's directory", () => {
  const SOURCE = "module Bank.Accounts\n\nexport let check(balance: Int): Unit =\n    assert balance >= 0\n";

  test("a project's file is named from the project's directory, never the machine's", () => {
    const project = compileFiles([["/home/someone/bank/src/Bank/Accounts.hex", SOURCE]], {
      directory: "/home/someone/bank",
    });
    expect(project.diagnostics).toEqual([]);
    const javascript = project.modules.find(({ name }) => name === "Bank.Accounts")!.javascript.text;
    expect(javascript).toContain("\"balance >= 0, at src/Bank/Accounts.hex:4:5\"");
    expect(javascript).not.toContain("/home/someone");
  });

  test("a dependency's file is named under its package's name", () => {
    const dependency: ProjectPackage = {
      record: { name: "Acme", dependencies: [], installed: new Set() },
      files: [new Source.File(Source.fileId(100), "/work/node_modules/acme/src/Geometry.hex",
        "module Geometry\n\nexport let check(n: Int): Unit = assert n > 0\n")],
      directory: "/work/node_modules/acme",
    };
    const project = compileFiles([["/work/app/main.hex", text("import Acme.Geometry\n\nexport let c: Unit = Geometry.check(1)\n")]], {
      directory: "/work/app",
      dependencies: ["Acme"],
      installed: new Set(["Acme"]),
      packages: [dependency],
    });
    expect(project.diagnostics).toEqual([]);
    const javascript = project.modules.find(({ name }) => name === "Acme.Geometry")!.javascript.text;
    expect(javascript).toContain("\"n > 0, at Acme/src/Geometry.hex:3:34\"");
  });

  test("a directory written with a trailing slash names the same path", () => {
    const javascript = compileFiles([["/home/a/proj/src/main.hex", text("export let c(n: Int): Unit = assert n > 0\n")]], {
      directory: "/home/a/proj/",
    }).modules.find(({ name }) => name === "Main")!.javascript.text;
    expect(javascript).toContain("\"n > 0, at src/main.hex:3:30\"");
  });

  test("a file outside the directory, even one sharing its prefix, is named by the host's path", () => {
    const javascript = compileFiles([["/home/a/proj2/main.hex", text("export let c(n: Int): Unit = assert n > 0\n")]], {
      directory: "/home/a/proj",
    }).modules.find(({ name }) => name === "Main")!.javascript.text;
    expect(javascript).toContain("\"n > 0, at home/a/proj2/main.hex:3:30\"");
  });

  test("a source with no file is named as the host names it", () => {
    const javascript = compileFiles([["/main.hex", text("export let c(n: Int): Unit = assert n > 0\n")]])
      .modules.find(({ name }) => name === "Main")!.javascript.text;
    expect(javascript).toContain("\"n > 0, at main.hex:3:30\"");
  });
});

describe("Exceptions §9: the reports", () => {
  const NO_CONDITION = "`assert` is followed by the condition it checks, on the same line or in an indented block";

  test("with no condition, or named as a value, it is the one parse error", () => {
    expect(messages("let a(): Unit = assert\n")).toContain(NO_CONDITION);
    expect(messages("let b(): Unit = ignore(assert)\n")).toEqual([NO_CONDITION]);
  });

  test("as a pipe stage it is that error, with the fixit that writes the word before the pipe", () => {
    const source = "let isSorted(xs: Vector(Int)): Bool = True\nlet c(xs: Vector(Int)): Unit = xs |> isSorted |> assert\n";
    expect(reports(source)).toEqual([["assert", NO_CONDITION]]);
    expect(repairs(source)).toEqual([[
      "write `assert` before the pipe: `assert xs |> isSorted`",
      "let isSorted(xs: Vector(Int)): Bool = True\nlet c(xs: Vector(Int)): Unit = assert xs |> isSorted\n",
    ]]);
  });

  test("a pipe stage that has its condition, or an `assert` after another operator, takes no pipe fixit", () => {
    expect(repairs("let c(n: Bool): Unit = n |> assert n\n")).toEqual([]);
    expect(repairs("let c(n: Bool): Bool = n and assert\n")).toEqual([]);
    expect(messages("let c(n: Bool): Bool = n and assert\n")).toContain(NO_CONDITION);
  });

  test("a multi-line pipe's fixit message is one line", () => {
    const source = "let isSorted(xs: Vector(Int)): Bool = True\nlet c(xs: Vector(Int)): Unit = xs\n    |> isSorted |> assert\n";
    expect(repairs(source).map(([message]) => message)).toEqual(["write `assert` before the pipe: `assert xs |> isSorted`"]);
  });

  test("one body form may stand as another's body", () => {
    expect(messages("let d(n: Int): Unit = assume assert n > 0\n")).toEqual([
      "nothing here may fail, so there is nothing to assume",
    ]);
  });

  test("a condition that is not `Bool` is the conditional's mismatch, never a conversion", () => {
    const conditional = messages("let c(n: Int): Unit = if n then () else ()\n");
    expect(messages("let c(n: Int): Unit = assert n\n")).toEqual(conditional);
    expect(reports("let c(n: Int): Unit = assert n\n")).toEqual([["n", conditional[0]!]]);
  });

  test("a condition that is wholly a tuple is refused at the tuple, in place of the mismatch", () => {
    const source = "let c(n: Int): Unit = assert(n > 0, \"n is positive\")\n";
    expect(reports(source)).toEqual([[
      "(n > 0, \"n is positive\")",
      "`assert` takes a condition and no message; a failure shows the condition's text and place",
    ]]);
    expect(repairs(source)).toEqual([["keep the condition: `assert n > 0`", "let c(n: Int): Unit = assert n > 0\n"]]);
    expect(messages("let d(n: Int): Unit = assert (n > 0, n < 9, 1)\n")).toEqual([
      "`assert` takes a condition and no message; a failure shows the condition's text and place",
    ]);
  });

  test("a tuple in more parentheses, or alone in a block, is the same refusal", () => {
    const refusal = "`assert` takes a condition and no message; a failure shows the condition's text and place";
    expect(messages("let c(n: Int): Unit = assert ((n > 0, \"m\"))\n")).toEqual([refusal]);
    expect(repairs("let c(n: Int): Unit = assert ((n > 0, \"m\"))\n"))
      .toEqual([["keep the condition: `assert n > 0`", "let c(n: Int): Unit = assert n > 0\n"]]);
    expect(messages("let d(n: Int): Unit =\n    assert\n        (n > 0, \"m\")\n")).toEqual([refusal]);
    expect(repairs("let e(n: Int): Unit = assert (n > 0, \"m\")\n"))
      .toEqual([["keep the condition: `assert n > 0`", "let e(n: Int): Unit = assert n > 0\n"]]);
  });

  test("the refusal sees through any depth of parentheses, and only a block that holds the tuple alone", () => {
    const refusal = "`assert` takes a condition and no message; a failure shows the condition's text and place";
    expect(messages("let c(n: Int): Unit = assert (((n > 0, \"m\", 3)))\n")).toEqual([refusal]);
    expect(messages("let d(n: Int): Unit =\n    assert\n        ((n > 0, \"m\"))\n")).toEqual([refusal]);
    expect(messages("let e(n: Int): Unit =\n    assert\n        let m = n\n        (m > 0, \"m\")\n"))
      .toEqual(["type mismatch: expected (Bool, String), found Bool"]);
    expect(messages("let f(n: Int): Unit =\n    assert\n        (n > 0, \"m\")\n        n > 1\n")).not.toContain(refusal);
  });

  test("a condition in parentheses that is no tuple is reported where it is written", () => {
    expect(reports("let c(n: Int): Unit = assert ((n))\n")).toEqual([["((n))", "type mismatch: expected Int, found Bool"]]);
  });

  test("the names in a refused tuple are still read", () => {
    expect(messages("let c(n: Int): Unit = assert(nope > 0, alsoNope)\n").filter((message) => message.includes("nope") || message.includes("Nope")))
      .toHaveLength(2);
  });

  test("a value the form's `Unit` does not fit is reported at the form", () => {
    expect(reports("let c(n: Int): Int = assert n > 0\n")).toEqual([["assert n > 0", "type mismatch: expected Int, found Unit"]]);
  });
});

describe("Lexer §4.1, §4.4: `assert` is a hard keyword, a name only in a name seat", () => {
  test("a local, a parameter or an unexported declaration named `assert` is refused with its rewrite", () => {
    expect(messages("let assert = 1\n")).toEqual([
      "`assert` is reserved; a declaration named `assert` is reached only through a dot, from an importer or " +
        "on its home type — export it, or choose another name",
    ]);
    expect(messages("let f(assert: Int): Int = 1\n")).toEqual([
      "`assert` is reserved; a local or parameter name is only ever written bare — choose another name",
    ]);
  });

  test("an exported declaration named `assert` is reached through a dot", async () => {
    const exports = await runProject([
      ["/main.hex", text("import Checks\n\nexport let c(n: Int): Int = Checks.assert(n)\n")],
      ["/checks.hex", "module Checks\n\nexport let assert(n: Int): Int = n + 1\n"],
    ]);
    expect((exports["c"] as (n: number) => number)(1)).toBe(2);
  });

  test("a foreign `assert` keeps its name on an exported row, or takes an alias", () => {
    const project = compileFiles([["/main.hex", text(
      "extern from \"node:assert\"\n" +
        "    export fun assert(value: Bool) -> Unit\n" +
        "    fun assert as check(value: Bool) -> Unit\n" +
        "export let c(n: Int): Unit =\n" +
        "    check(n > 0)\n" +
        "    assert n > 1\n",
    )]]);
    expect(project.diagnostics).toEqual([]);
    const javascript = project.modules.find(({ name }) => name === "Main")!.javascript.text;
    expect(javascript).toContain("\"n > 1, at main.hex:8:5\"");
  });

  test("the keyword is no name: hover shows the form's type, and nothing is defined or referenced there", () => {
    const whole = text("export let c(n: Int): Unit = assert n > 0\n");
    const session = new AnalysisSession();
    session.setFile("/main.hex", whole);
    const at = whole.indexOf("assert");
    const hover = session.hover("/main.hex", at);
    expect(hover?.name).toBeUndefined();
    expect(hover?.displayedType).toBe("Unit");
    expect(session.definitions("/main.hex", at)).toEqual([]);
    expect(session.prepareRename("/main.hex", at)).toBeUndefined();
    expect(session.references("/main.hex", at)).toEqual([]);
    expect(session.semanticTokens("/main.hex").every(({ span }) => span.start.offset !== span.end.offset)).toBe(true);
  });
});

describe("Canonical Layout §5.3: Format document leaves an assertion's meaning alone", () => {
  test("it respaces a condition and keeps a bare `assert`'s block", () => {
    expect(formatDocument(text("export let c(n: Int): Unit = assert n>0\n"))).toMatchObject({
      kind: "Formatted",
      text: text("export let c(n: Int): Unit = assert n > 0\n"),
    });
    expect(formatDocument(text("export let c(n: Int): Unit = assert(n>0)\n"))).toMatchObject({
      kind: "Formatted",
      text: text("export let c(n: Int): Unit = assert (n > 0)\n"),
    });
    expect(formatDocument(text("export let c(n: Int): Unit = assert\n    n > 0\n"))).toMatchObject({
      kind: "Formatted",
      text: text("export let c(n: Int): Unit = assert\n    n > 0\n"),
    });
    const block = text("export let c(n: Int): Unit =\n    assert\n        let m = n+1\n        m > 0\n");
    expect(formatDocument(block)).toMatchObject({
      kind: "Formatted",
      text: text("export let c(n: Int): Unit =\n    assert\n        let m = n + 1\n        m > 0\n"),
    });
  });
});
