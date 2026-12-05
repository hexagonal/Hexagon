import { describe, expect, test } from "vitest";

import { PlaygroundAnalysis } from "./analysis";
import { compileSource } from "./compile";
import type { BufferRange, PlaygroundTextEdit } from "./protocol";

/**
 * The header every buffer declares since #829 (Modules §2.1).
 *
 * Written into each source rather than added by a helper, because the offsets
 * these tests assert are offsets into the text the user has — and because a
 * Playground buffer is an ordinary `.hex` file now, header and all.
 */
const MAIN = "module Main\n\n";

/** The source reported on the issue: a quick fix the site offered nothing for. */
const factorial = MAIN +
  "export fun factorial(n: Int) =\n" +
  "    if n <= 1 then\n" +
  "        1\n" +
  "    else\n" +
  "        n * factorial(n - 1)\n";

/** Where a name first appears in the buffer, as an offset inside it. */
function at(source: string, name: string, occurrence = 0): number {
  let index = -1;
  for (let seen = 0; seen <= occurrence; seen += 1) {
    index = source.indexOf(name, index + 1);
    if (index < 0) throw new Error(`\`${name}\` does not occur ${occurrence + 1} times`);
  }
  return index + 1;
}

function applied(source: string, edits: readonly PlaygroundTextEdit[]): string {
  return [...edits]
    .sort((left, right) => right.startOffset - left.startOffset)
    .reduce(
      (text, edit) =>
        text.slice(0, edit.startOffset) + edit.replacement + text.slice(edit.endOffset),
      source,
    );
}

function text(source: string, range: BufferRange): string {
  return source.slice(range.startOffset, range.endOffset);
}

describe("code actions", () => {
  test("offers the reported `Infer return type` fix on a recursive export", () => {
    const analysis = new PlaygroundAnalysis();
    const caret = at(factorial, "factorial");

    const actions = analysis.codeActions(factorial, {
      startOffset: caret,
      endOffset: caret,
    });

    const fix = actions.find(({ title }) => title.startsWith("Infer return type"));
    expect(fix).toBeDefined();
    expect(fix?.disabled).toBeUndefined();
    expect(fix?.kind).toBe("quickfix");
  });

  test("writes a pipeline as calls when the dev asks, and not as the caret moves", () => {
    const analysis = new PlaygroundAnalysis();
    const source = "module Main\nlet f(x: Int): Int = x + 1\nlet a = 1 |> f |> f\n";
    const caret = at(source, "|> f\n");
    const range = { startOffset: caret, endOffset: caret };

    expect(analysis.codeActions(source, range).map(({ title }) => title)).toEqual([]);
    const [rewrite, ...rest] = analysis.codeActions(source, range, true);
    expect(rest).toEqual([]);
    expect(rewrite).toMatchObject({ title: "Write the pipeline as calls", kind: "refactor" });
    expect(applied(source, rewrite?.edits ?? [])).toBe("module Main\nlet f(x: Int): Int = x + 1\nlet a = f(f(1))\n");
  });

  test("extracts a selected expression into a `let` when the dev asks, its name one stand-in", () => {
    const analysis = new PlaygroundAnalysis();
    const source = MAIN + "export let f(a: Int): Int = a * 2 + 1\n";
    const start = source.indexOf("a * 2");
    const range = { startOffset: start, endOffset: start + "a * 2".length };

    expect(analysis.codeActions(source, range).map(({ title }) => title)).toEqual([]);
    const extract = analysis.codeActions(source, range, true).find(({ title }) => title === "Extract into a `let`");
    expect(applied(source, extract?.edits ?? [])).toBe(MAIN + "export let f(a: Int): Int =\n    let extracted = a * 2\n    extracted + 1\n");
    expect(extract?.edits.map(({ snippet }) => snippet?.text)).toEqual([
      "export let f(a: Int): Int =\n    let ${1:extracted} = a * 2\n    ${1:extracted} + 1$0",
    ]);
  });

  test("extracts a selected expression into a function when the dev asks, its name one stand-in", () => {
    const analysis = new PlaygroundAnalysis();
    const source = MAIN + "export let f(a: Int): Int = a * 2 + 1\n";
    const start = source.indexOf("a * 2");
    const range = { startOffset: start, endOffset: start + "a * 2".length };

    const extract = analysis.codeActions(source, range, true).find(({ title }) => title === "Extract into a function");
    expect(applied(source, extract?.edits ?? [])).toBe(
      MAIN + "let extracted(a) = a * 2\n\nexport let f(a: Int): Int = extracted(a) + 1\n",
    );
    expect(extract?.edits.map(({ snippet }) => snippet?.text)).toEqual([
      "let ${1:extracted}(a) = a * 2\n\nexport let f(a: Int): Int = ${1:extracted}(a)$0",
    ]);
  });

  test("a fill's edit carries its snippet, in buffer offsets, selecting each `Debug.todo`", () => {
    const analysis = new PlaygroundAnalysis();
    const source = MAIN + "export union Shape = Circle(r: Float) | Square(s: Float)\n" +
      "export let area(shape: Shape): Float =\n    match shape with\n        Circle(r) => r * r\n";
    const caret = source.indexOf("match");
    const [fill] = analysis.codeActions(source, { startOffset: caret, endOffset: caret });
    expect(fill?.title).toBe("Add the missing arm");
    expect(fill?.edits.map(({ snippet }) => snippet)).toEqual([{
      startOffset: source.length,
      endOffset: source.length,
      text: "        Square(_) => ${1:Debug.todo(\"Square(_)\")}$0\n",
    }]);
  });

  test("its edits are buffer offsets, and applying them makes the source compile", () => {
    const analysis = new PlaygroundAnalysis();
    const caret = at(factorial, "factorial");
    expect(compileSource(1, factorial).kind).toBe("compile-failure");

    const fix = analysis
      .codeActions(factorial, { startOffset: caret, endOffset: caret })
      .find(({ title }) => title.startsWith("Infer return type"));
    const repaired = applied(factorial, fix?.edits ?? []);

    expect(repaired).toContain("export fun factorial(n: Int): Int =");
    expect(compileSource(2, repaired)).toMatchObject({ kind: "compile-success" });
  });

  test("each mark's repair is preferred, and beside it the repair of every mark in the buffer", () => {
    const analysis = new PlaygroundAnalysis();
    const source = MAIN + "import Stdio\n\nexport let p(): Unit =\n    Stdio.writeLine(\"a\")\n    Stdio.writeLine(\"b\")\n";
    const caret = source.indexOf("writeLine(\"b\")");

    const actions = analysis.codeActions(source, { startOffset: caret, endOffset: caret });

    expect(actions.map(({ title, preferred }) => [title, preferred])).toEqual([
      ["Mark the call `~`", true],
      ["Correct the marks in this file", undefined],
    ]);
    const repaired = applied(source, actions[1]!.edits);
    expect(repaired).toBe(source.replaceAll("writeLine(", "writeLine~("));
    expect(compileSource(2, repaired)).toMatchObject({ kind: "compile-success" });
  });

  test("offers the rewrite a refused regex literal names, as the compiler does", () => {
    const analysis = new PlaygroundAnalysis();
    const source = MAIN + "import Hex.Regex as Regex\n\nexport let r: Regex.Regex = Regex.compile(\"a{1500}\")\n";
    const caret = source.indexOf("{1500}");
    expect(compileSource(1, source).kind).toBe("compile-failure");

    const fix = analysis
      .codeActions(source, { startOffset: caret, endOffset: caret })
      .find(({ title }) => title === "Write the run as a sequence");
    expect(fix?.kind).toBe("quickfix");
    const repaired = applied(source, fix?.edits ?? []);

    expect(repaired).toContain('Regex.compile("a{1000}a{500}")');
    expect(compileSource(2, repaired)).toMatchObject({ kind: "compile-success" });
  });

  test("files the variance offer as a refactor, since it repairs nothing", () => {
    const analysis = new PlaygroundAnalysis();
    const source = MAIN +
      "opaque record Box(a) = { get: () -> a }\nDebug.log(\"${1}\")\n";
    const caret = source.indexOf("(a)") + 1;

    const [action, ...rest] = analysis.codeActions(source, {
      startOffset: caret,
      endOffset: caret,
    });

    // The only `refactor` the session emits, and the only reason
    // `providedCodeActionKinds` lists the kind. Misfiled as `quickfix` it would
    // vanish from `Refactor…` without anything else changing.
    expect(rest).toEqual([]);
    expect(action?.kind).toBe("refactor");
    expect(action?.title).toContain("Declare `Box(+a)`");
    expect(applied(source, action?.edits ?? [])).toContain(
      "opaque record Box(+a) =",
    );
  });

  test("offers the header a buffer that declares no module is missing", () => {
    const analysis = new PlaygroundAnalysis();
    const source = 'Debug.log("hi")\n';

    const [action, ...rest] = analysis.codeActions(source, {
      startOffset: 0,
      endOffset: 0,
    });

    // Modules §2.1's applied fixit, reaching the buffer through the ordinary
    // path — the Playground mints nothing and the user is offered the line.
    expect(rest).toEqual([]);
    expect(action?.title).toBe("Write `module Main`");
    expect(applied(source, action?.edits ?? [])).toBe(
      "module Main\n\nDebug.log(\"hi\")\n",
    );
    expect(compileSource(2, applied(source, action?.edits ?? [])))
      .toMatchObject({ kind: "compile-success" });
  });

  test("passes a refused repair through, carrying the reason it was refused", () => {
    const analysis = new PlaygroundAnalysis();
    const source = MAIN + "export fun m(x: Int) = [x]\nexport fun m(y) = [m(y)]\n";
    const caret = source.indexOf("m(y)") + 1;

    const [action, ...rest] = analysis.codeActions(source, {
      startOffset: caret,
      endOffset: caret,
    });

    expect(rest).toEqual([]);
    expect(action?.title).toBe("Infer return type");
    expect(action?.edits).toEqual([]);
    expect(action?.disabled).toContain("`m` is already bound");
  });

  test("answers a selection that ends exactly where its module's closer does", () => {
    const analysis = new PlaygroundAnalysis();
    const source = "module Helper\n" +
      "\n" +
      "opaque record Box(a) = { get: () -> a }\n" +
      "\n" +
      "end module Helper\n" +
      "\n" +
      "module Main\n" +
      "\n" +
      "Debug.log(\"${1}\")\n";

    // The `end module` line is the closer of the module the selection starts
    // in, so the whole selection is inside one module — which is what the
    // session asks about. Before #829 that last offset belonged to the
    // *entry's* virtual file and the request was dropped entirely.
    const actions = analysis.codeActions(source, {
      startOffset: source.indexOf("(a)") + 1,
      endOffset: source.indexOf("end module Helper"),
    });

    expect(actions.map(({ kind }) => kind)).toEqual(["refactor"]);
  });

  test("answers about a selection running from one module into the next", () => {
    const analysis = new PlaygroundAnalysis();
    const source = "module Helper\n" +
      "\n" +
      "export fun twice(n: Int) = n * 2\n" +
      "\n" +
      "end module Helper\n" +
      "\n" +
      "module Main\n" +
      "\n" +
      "import Helper\n" +
      "\n" +
      "Debug.log(\"${Helper.twice(3)}\")\n";

    // One file, so nothing is dropped for straddling one — the request is
    // answered about every diagnostic the range touches. `twice` is an exported
    // function with no written result type, which is the repair on offer.
    const actions = analysis.codeActions(source, {
      startOffset: at(source, "twice"),
      endOffset: source.length,
    });

    expect(actions.map(({ title }) => title)).toEqual(["Infer return type"]);
  });

  test("answers what it can while a module is still being typed", () => {
    // The Playground used to refuse every request whose buffer had an unclosed
    // `module` block, because the split into files was then a guess. There is no
    // split: an unclosed module is a parse error like any other, the compile
    // pane reports it, and the services answer about the text as far as it
    // reads — which is what an editor does with every half-typed file.
    const analysis = new PlaygroundAnalysis();
    const unclosed = `module Helper\n\n${factorial}`;

    expect(analysis.hover(unclosed, at(unclosed, "factorial"))?.markdown)
      .toContain("factorial");
  });
});

describe("hover", () => {
  test("names what the value is, the way the language server does", () => {
    const analysis = new PlaygroundAnalysis();
    const source = MAIN + "let xs = [1, 2, 3]\nDebug.log(\"${Vector.length(xs)}\")\n";

    const hover = analysis.hover(source, at(source, "xs"));

    expect(hover?.markdown).toBe("value `xs: Vector(Int)`");
    expect(text(source, hover?.range ?? { startOffset: 0, endOffset: 0 })).toBe("xs");
  });

  test("carries documentation, which the occurrence table never could", () => {
    const analysis = new PlaygroundAnalysis();
    const source = MAIN +
      "{-- Doubles what it is given. -}\n" +
      "fun twice(n: Int): Int = n * 2\n" +
      "Debug.log(\"${twice(3)}\")\n";

    const hover = analysis.hover(source, at(source, "twice", 1));

    expect(hover?.markdown).toBe(
      "value `twice: (n: Int) -> Int`\n\nDoubles what it is given.",
    );
  });

  test("answers inside a module that is not the buffer's last", () => {
    const analysis = new PlaygroundAnalysis();
    const source = "module Helper\n" +
      "\n" +
      "export fun twice(n: Int): Int = n * 2\n" +
      "\n" +
      "end module Helper\n" +
      "\n" +
      "module Main\n" +
      "\n" +
      "import Helper\n" +
      "\n" +
      "Debug.log(\"${Helper.twice(3)}\")\n";

    const hover = analysis.hover(source, at(source, "twice"));

    expect(hover?.markdown).toBe("value `twice: (n: Int) -> Int`");
    expect(text(source, hover?.range ?? { startOffset: 0, endOffset: 0 })).toBe("twice");
  });
});

describe("the type of an expression", () => {
  const source = MAIN + "let scores: Seq(Int) = [1, 2]\nlet total = 1 + 2 * 3\n";

  test("a selection: the type of the expression it names, worded as the language server words it", () => {
    const analysis = new PlaygroundAnalysis();
    const start = at(source, "[1, 2]");
    const hover = analysis.hover(source, start, start + "[1, 2]".length);
    expect(hover?.markdown).toBe("`Vector(Int)`\n\nConverted to `Seq(Int)` here.");
    expect(text(source, hover?.range ?? { startOffset: 0, endOffset: 0 })).toBe("[1, 2]");
  });

  test("a selection running from one module into the next names no expression", () => {
    const analysis = new PlaygroundAnalysis();
    const blocks = "module Helper\n\nexport fun twice(n: Int) = n * 2\n\nend module Helper\n\n" +
      "module Main\n\nimport Helper\n\nlet four = Helper.twice(2) + 0\n";
    const start = at(blocks, "n * 2");
    expect(analysis.hover(blocks, start, start + "n * 2".length)?.markdown).toBe("`Int`");
    expect(analysis.hover(blocks, start, at(blocks, "+ 0"))).toBeUndefined();
    // Nor does one whose end the buffer does not hold, which is not a caret either.
    expect(analysis.hover(blocks, start, blocks.length + 5)).toBeUndefined();
  });

  test("an empty selection is a caret, and answers as a position does", () => {
    const analysis = new PlaygroundAnalysis();
    const caret = at(source, "scores");
    expect(analysis.hover(source, caret, caret)?.markdown).toBe("value `scores: Seq(Int)`");
  });

  test("an operator: the type of its expression", () => {
    const analysis = new PlaygroundAnalysis();
    const hover = analysis.hover(source, at(source, "*"));
    expect(hover?.markdown).toBe("`Int`");
    expect(text(source, hover?.range ?? { startOffset: 0, endOffset: 0 })).toBe("*");
  });

  test("selection ranges grow from each offset through the pieces around it", () => {
    const analysis = new PlaygroundAnalysis();
    const [ranges = [], outside = []] = analysis.selectionRanges(source, [at(source, "3\n"), source.length + 5]);
    expect(ranges.slice(0, 4).map((range) => text(source, range)))
      .toEqual(["3", "2 * 3", "1 + 2 * 3", "let total = 1 + 2 * 3"]);
    // Past the buffer's end there is nothing to grow from.
    expect(outside).toEqual([]);
  });
});

describe("hoverSpans", () => {
  /**
   * Documented and undocumented positions of every kind #254 measured, in a
   * buffer declaring two modules — since #829 that is one file with two
   * modules in it, and the gate has to answer at positions in both.
   */
  const source = [
    "module Shapes",
    "",
    "{-- What a shape is called. -}",
    "export record P = {",
    "    name: String,",
    "    tag: String,",
    "}",
    "",
    "opaque record Box(a) = { get: () -> a }",
    "",
    "end module Shapes",
    "",
    "module Main",
    "",
    "let one = 1",
    "Debug.log(\"${one}\")",
    "",
  ].join("\n");

  function covers(spans: readonly BufferRange[], offset: number): boolean {
    return spans.some(({ startOffset, endOffset }) =>
      offset >= startOffset && offset <= endOffset
    );
  }

  test("names every buffer offset the hover answers at, and no other", () => {
    // The property the caret-driven hover on iPadOS gates on, checked at every
    // offset rather than at a chosen few: #254 was a gate that answered a
    // different question, and its first table of positions was wrong in both
    // columns. Nothing short of exhaustive would have caught either.
    const analysis = new PlaygroundAnalysis();
    const spans = analysis.hoverSpans(source);

    const disagreements: string[] = [];
    for (let offset = 0; offset <= source.length; offset += 1) {
      const answers = analysis.hover(source, offset) !== undefined;
      if (covers(spans, offset) !== answers) {
        disagreements.push(
          `${offset} (${JSON.stringify(source.slice(Math.max(0, offset - 8), offset + 8))}): ` +
            `gate ${covers(spans, offset)}, hover ${answers}`,
        );
      }
    }
    expect(disagreements).toEqual([]);
  });

  test("opens on the positions the occurrence table never would", () => {
    // Without this the check above would pass on a document that answers
    // nowhere. Each is a position the old gate stayed shut at while a pointer
    // hover answered perfectly well.
    const analysis = new PlaygroundAnalysis();
    const spans = analysis.hoverSpans(source);

    for (const [what, offset] of [
      ["a documented record name", at(source, "P")],
      ["an opaque type parameter", at(source, "a) = { get")],
    ] as const) {
      expect(analysis.hover(source, offset), what).toBeDefined();
      expect(covers(spans, offset), what).toBe(true);
    }
  });

  test("stays shut where the hover has nothing, including an undocumented field", () => {
    const analysis = new PlaygroundAnalysis();
    const spans = analysis.hoverSpans(source);
    const undocumented = at(source, "tag");

    expect(analysis.hover(source, undocumented)).toBeUndefined();
    expect(covers(spans, undocumented)).toBe(false);
  });

  test("publishes the spans of a buffer whose last module is unclosed", () => {
    // The gate used to go dark on an unclosed block, along with `hover`. Both
    // answer now, and they must go on agreeing: the property the suite is about
    // is that the gate opens exactly where the hover speaks.
    const analysis = new PlaygroundAnalysis();
    const unclosed = `module Helper\n\n${factorial}`;
    const spans = analysis.hoverSpans(unclosed);

    expect(spans.length).toBeGreaterThan(0);
    expect(covers(spans, at(unclosed, "factorial"))).toBe(true);
  });
});

describe("definition and references", () => {
  test("goes from a use to the declaration that binds it", () => {
    const analysis = new PlaygroundAnalysis();
    const source = MAIN + "fun twice(n: Int): Int = n * 2\nDebug.log(\"${twice(3)}\")\n";

    const [definition, ...rest] = analysis.definitions(source, at(source, "twice", 1));

    expect(rest).toEqual([]);
    expect(definition?.startOffset).toBe(source.indexOf("twice"));
    expect(text(source, definition!)).toBe("twice");
  });

  test("crosses from one module of a file into another", () => {
    const analysis = new PlaygroundAnalysis();
    const source = "module Helper\n" +
      "\n" +
      "export fun twice(n: Int): Int = n * 2\n" +
      "\n" +
      "end module Helper\n" +
      "\n" +
      "module Main\n" +
      "\n" +
      "import Helper\n" +
      "\n" +
      "Debug.log(\"${Helper.twice(3)}\")\n";

    const [definition] = analysis.definitions(source, at(source, "twice", 1));

    expect(definition?.startOffset).toBe(source.indexOf("twice"));
  });

  test("reports every mention, at the offsets the user can see", () => {
    const analysis = new PlaygroundAnalysis();
    const source = MAIN +
      "fun twice(n: Int): Int = n * 2\nDebug.log(\"${twice(twice(3))}\")\n";

    const found = analysis.references(source, at(source, "twice"));

    const twice = (occurrence: number): BufferRange => ({
      startOffset: at(source, "twice", occurrence) - 1,
      endOffset: at(source, "twice", occurrence) - 1 + "twice".length,
    });
    expect(found).toEqual([twice(0), twice(1), twice(2)]);
  });

  test("orders mentions by the document, not by the order they arrive in", () => {
    const analysis = new PlaygroundAnalysis();
    // `Zed` is imported by the module below it, so the compile answers about
    // `Zed` first whatever order the buffer writes them in. Passing that order
    // through would list mentions against the way they read on screen.
    const source = "module Zed\n" +
      "\n" +
      "export fun twice(n: Int): Int = n * 2\n" +
      "\n" +
      "end module Zed\n" +
      "\n" +
      "module Main\n" +
      "\n" +
      "import Zed\n" +
      "\n" +
      "Debug.log(\"${Zed.twice(Zed.twice(3))}\")\n";

    const found = analysis.references(source, at(source, "twice"));

    expect(found.map(({ startOffset }) => startOffset)).toEqual(
      [...found.map(({ startOffset }) => startOffset)].sort((a, b) => a - b),
    );
    expect(found[0]?.startOffset).toBe(source.indexOf("twice"));
    expect(found).toHaveLength(3);
  });

  test("has nowhere to go for a name declared in an injected `Hex` module", () => {
    const analysis = new PlaygroundAnalysis();
    const source = MAIN + "Debug.log(\"${Vector.length([1, 2, 3])}\")\n";

    expect(analysis.definitions(source, at(source, "length"))).toEqual([]);
  });
});

describe("rename", () => {
  test("moves every mention, in buffer coordinates", () => {
    const analysis = new PlaygroundAnalysis();
    const source = MAIN +
      "fun twice(n: Int): Int = n * 2\nDebug.log(\"${twice(twice(3))}\")\n";

    const result = analysis.rename(source, at(source, "twice"), "double");

    expect(result).toMatchObject({ newName: "double" });
    if (result === undefined || "refused" in result) return;
    const renamed = applied(source, result.edits);
    expect(renamed).toBe(
      MAIN + "fun double(n: Int): Int = n * 2\nDebug.log(\"${double(double(3))}\")\n",
    );
    expect(compileSource(1, renamed)).toMatchObject({ kind: "compile-success" });
  });

  test("renames across two modules of one buffer", () => {
    const analysis = new PlaygroundAnalysis();
    const source = "module Helper\n" +
      "\n" +
      "export fun twice(n: Int): Int = n * 2\n" +
      "\n" +
      "end module Helper\n" +
      "\n" +
      "module Main\n" +
      "\n" +
      "import Helper\n" +
      "\n" +
      "Debug.log(\"${Helper.twice(3)}\")\n";

    const result = analysis.rename(source, at(source, "twice"), "double");

    if (result === undefined || "refused" in result) throw new Error("expected a plan");
    expect(applied(source, result.edits)).toBe(
      "module Helper\n" +
        "\n" +
        "export fun double(n: Int): Int = n * 2\n" +
        "\n" +
        "end module Helper\n" +
        "\n" +
        "module Main\n" +
        "\n" +
        "import Helper\n" +
        "\n" +
        "Debug.log(\"${Helper.double(3)}\")\n",
    );
  });

  /**
   * A rename plan's edits do not all write the same text (`RenameEdit.replacement`,
   * Foreign Enums §5.2): a literal `extern enum`'s generated `fromJsT`/`toJsT`
   * spell the type name they are derived from, so renaming the type has to write
   * `fromJsWay` where it writes `Way` everywhere else.
   *
   * Pinned here because this is where the fact is thrown away. The session
   * decides the per-edit text and this pane copies it into the buffer edit; a
   * pane that wrote `newName` for every edit produced a program that does not
   * compile, and no other test here has an edit whose text differs from the
   * plan's name — which is why `compileSource` is asserted and not only the
   * spans.
   */
  test("writes each edit's own text, so a generated conversion follows its type", () => {
    const analysis = new PlaygroundAnalysis();
    const source = MAIN +
      'extern enum Direction = "up" as Up | "down" as Down\n' +
      "let read(v: JsValue): Option(Direction) = fromJsDirection(v)\n" +
      'Debug.log("${show(1)}")\n';

    const result = analysis.rename(source, at(source, "Direction"), "Way");

    expect(result).toMatchObject({ newName: "Way" });
    if (result === undefined || "refused" in result) return;
    const renamed = applied(source, result.edits);
    expect(renamed).toBe(
      MAIN +
        'extern enum Way = "up" as Up | "down" as Down\n' +
        "let read(v: JsValue): Option(Way) = fromJsWay(v)\n" +
        'Debug.log("${show(1)}")\n',
    );
    expect(compileSource(1, renamed)).toMatchObject({ kind: "compile-success" });
  });

  /**
   * The **object-reading** form of `extern enum` (Foreign Enums §2.1, #779)
   * through the same seat. The Playground cannot load a foreign module, so this
   * is analysis only — which is the whole of what the pane offers for one: the
   * declaration analyses clean, and the type's rename carries the conversions
   * the row generates, writing each edit's own text.
   */
  test("an object-reading `extern enum` analyses, and its rename carries the conversions", () => {
    const analysis = new PlaygroundAnalysis();
    const source = MAIN +
      'extern from "keyboard"\n' +
      "    enum Key as Direction = ARROW_UP as Up | ARROW_DOWN as Down\n" +
      "let read(v: JsValue): Option(Direction) = fromJsDirection(v)\n" +
      'Debug.log("${show(1)}")\n';

    expect(compileSource(1, source)).toMatchObject({ kind: "compile-success" });

    const result = analysis.rename(source, at(source, "Direction"), "Way");
    expect(result).toMatchObject({ newName: "Way" });
    if (result === undefined || "refused" in result) return;
    const renamed = applied(source, result.edits);
    // The foreign half is untouched: renaming the local type must not change
    // which export the block reads.
    expect(renamed).toBe(
      MAIN +
        'extern from "keyboard"\n' +
        "    enum Key as Way = ARROW_UP as Up | ARROW_DOWN as Down\n" +
        "let read(v: JsValue): Option(Way) = fromJsWay(v)\n" +
        'Debug.log("${show(1)}")\n',
    );
    expect(compileSource(2, renamed)).toMatchObject({ kind: "compile-success" });
  });

  /**
   * The same across two modules of one buffer, where the declaration and the
   * uses the rename derives sit on either side of a closer.
   */
  test("carries a generated conversion into the module that imports it", () => {
    const analysis = new PlaygroundAnalysis();
    const source = "module Bindings\n" +
      "\n" +
      'export extern enum Direction = "up" as Up | "down" as Down\n' +
      "\n" +
      "end module Bindings\n" +
      "\n" +
      "module Main\n" +
      "\n" +
      "import Bindings\n" +
      "\n" +
      "let read(v: JsValue): Option(Bindings.Direction) = Bindings.fromJsDirection(v)\n" +
      'Debug.log("${show(1)}")\n';

    const result = analysis.rename(source, at(source, "Direction"), "Way");

    if (result === undefined || "refused" in result) throw new Error("expected a plan");
    expect(applied(source, result.edits)).toBe(
      "module Bindings\n" +
        "\n" +
        'export extern enum Way = "up" as Up | "down" as Down\n' +
        "\n" +
        "end module Bindings\n" +
        "\n" +
        "module Main\n" +
        "\n" +
        "import Bindings\n" +
        "\n" +
        "let read(v: JsValue): Option(Bindings.Way) = Bindings.fromJsWay(v)\n" +
        'Debug.log("${show(1)}")\n',
    );
  });

  test("refuses a name whose mentions reach an injected `Hex` module", () => {
    const analysis = new PlaygroundAnalysis();
    const source = MAIN + "Debug.log(\"${Vector.length([1, 2, 3])}\")\n";

    const result = analysis.rename(source, at(source, "length"), "size");

    expect(result).toMatchObject({ refused: expect.any(String) });
  });

  test("prepares the identifier the editor should pre-fill", () => {
    const analysis = new PlaygroundAnalysis();
    const source = MAIN + "fun twice(n: Int): Int = n * 2\nDebug.log(\"${twice(3)}\")\n";

    const subject = analysis.prepareRename(source, at(source, "twice", 1));

    expect(subject).toMatchObject({ name: "twice" });
    if (subject === undefined || "refused" in subject) return;
    expect(text(source, subject.range)).toBe("twice");
  });

  test("passes the session's own prepare refusal through, wording and all", () => {
    const analysis = new PlaygroundAnalysis();
    const source = MAIN +
      "record Person = {name: String}\n" +
      "honor Show<Person> =\n" +
      "    show(person) = person.name\n";

    // Not the Playground's `OUTSIDE_DOCUMENT`: this one is the compiler's, and
    // it is the reason the user is shown. Swallowing it and answering nothing
    // leaves the editor silent exactly where there is something to say.
    //
    // The wording is the **built-in** refusal, and this line pinned
    // ``declared in module `Hex.Ordering` `` until #836's second review found
    // it wrong: `Show` is declared in `stdlib/Show.hex`, and `stdlib/Ordering.hex`
    // holds one *mention* of the word (`derives (Eq, Show)`) — so the sentence
    // sent the reader to a module that declares nothing of the name, the fault
    // Modules §10's rename row exists to forbid. The compiler session answered
    // this same construct with the built-in refusal all along
    // (`session.test.ts`, "a name with no declaration anywhere…"); the two
    // suites disagreed about one construct and both were green. With no
    // definition anywhere there is no declaring module to name, so this is the
    // whole answer, and the not-owned sentence is pinned where a declaration
    // really is found (`session.test.ts`'s `None`).
    expect(analysis.prepareRename(source, at(source, "Show"))).toEqual({
      refused: "`Show` is built into the compiler, so it has no declaration to rename.",
    });
  });

  test("passes the session's own rename refusal through, wording and all", () => {
    const analysis = new PlaygroundAnalysis();
    const source = MAIN +
      "fun twice(n: Int): Int = n * 2\nlet one = 1\nDebug.log(\"${twice(one)}\")\n";

    // The rename is verified by re-analysing the project, so this reason is
    // the compiler's account of what the edit would have done. Replacing it
    // with silence would let the editor look as though nothing was asked.
    expect(analysis.rename(source, at(source, "one"), "twice")).toMatchObject({
      refused: expect.stringContaining("`twice` is already bound"),
    });
  });

  test("refuses at prepare time whatever `rename` would refuse afterwards", () => {
    const analysis = new PlaygroundAnalysis();
    const source = MAIN + "Debug.log(\"${Vector.length([1, 2, 3])}\")\n";
    const caret = at(source, "length");

    // The identifier itself is in the buffer, so a prepare that asked only
    // about the subject would open the rename box on a name declared in
    // `Hex.Vector` — and refuse the moment the user pressed Enter.
    //
    // The reason is the **compiler's** since #829's Ruling B, and it says more
    // than the Playground's own could: the Playground used to supply
    // `stdlib/Vector.hex` as a file of the project, so the refusal could only
    // be "this would edit code the Playground does not show" — a fact about
    // the host. `Hex.Vector` is a module of a package this project does not
    // own, which is a fact about the program, and #838's refusal names the
    // declaring module. Both seats give it, which is what this test is about.
    const refused = {
      refused: "`length` is declared in module `Hex.Vector`, which this project does not own.",
    };
    expect(analysis.prepareRename(source, caret)).toEqual(refused);
    expect(analysis.rename(source, caret, "size")).toEqual(refused);
  });
});

describe("completion", () => {
  test("lists a module's members after its dot, replacing the partial name", () => {
    const source = MAIN + "let v = Vector.le";
    const completions = new PlaygroundAnalysis().completions(source, source.length);

    // Every member, not only the ones starting `le`: the editor filters
    // against the range as the user types, so narrowing here would only make
    // a backspace lose answers.
    expect(completions.items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ name: "length", kind: "function" }),
        expect.objectContaining({ name: "append", detail: "(Vector(a), a) -> Vector(a)" }),
      ]),
    );
    expect(text(source, completions.range)).toBe("le");
    expect(completions.range.endOffset).toBe(source.length);
  });

  test("carries a declaration's type and documentation, in buffer coordinates", () => {
    const source = MAIN +
      "{-- Doubles a number. -}\n" +
      "fun twice(n: Int): Int = n * 2\n" +
      "let v = twi";
    const completions = new PlaygroundAnalysis().completions(source, source.length);

    expect(completions.items.find(({ name }) => name === "twice")).toEqual({
      name: "twice",
      kind: "function",
      detail: "Int -> Int",
      documentation: "Doubles a number.",
    });
    expect(text(source, completions.range)).toBe("twi");
  });

  test("after a value's dot: its fields and operations, and its members, marked", () => {
    const source = MAIN +
      "record Point derives (Show) = { x: Int, y: Int }\n" +
      "fun probe(p: Point): Int = p.x";
    const completions = new PlaygroundAnalysis().completions(source, source.length);

    expect(completions.items).toEqual(
      expect.arrayContaining([
        { name: "x", kind: "field", detail: "Int" },
        expect.objectContaining({ name: "show", kind: "member", mark: "Show member" }),
      ]),
    );
    expect(text(source, completions.range)).toBe("x");
  });

  test("the moment the dot is typed, with nothing after it yet", () => {
    const source = MAIN +
      "record Point = { x: Int, y: Int }\n" +
      "fun probe(p: Point): Int = p.";
    const completions = new PlaygroundAnalysis().completions(source, source.length);

    expect(completions.items.map(({ name }) => name)).toEqual(["x", "y"]);
    expect(completions.range).toEqual({ startOffset: source.length, endOffset: source.length });
  });

  test("answers an offset outside the buffer with nothing, at the caret", () => {
    const completions = new PlaygroundAnalysis().completions(MAIN, MAIN.length + 5);

    expect(completions).toEqual({
      items: [],
      range: { startOffset: MAIN.length + 5, endOffset: MAIN.length + 5 },
    });
  });
});

describe("signature help", () => {
  test("while a call is unclosed: hover's line, its parameters named, the one the caret is on", () => {
    const source = MAIN +
      "{-- Adds two numbers. -}\n" +
      "fun add(a: Int, b: Int): Int = a + b\n" +
      "let sum = add(1, ";
    const help = new PlaygroundAnalysis().signatureHelp(source, source.length);

    expect(help).toEqual({
      label: "add: (a: Int, b: Int) -> Int",
      documentation: "Adds two numbers.",
      parameters: [{ range: [6, 12] }, { range: [14, 20] }],
      activeParameter: 1,
    });
  });

  test("a dot call counts its receiver as the first argument", () => {
    const source = MAIN + "fun probe(v: Vector(Int)): Vector(Int) = v.map(";
    const help = new PlaygroundAnalysis().signatureHelp(source, source.length);

    expect(help?.label).toBe("map: (values: Vector(a), transform: a ->! b) >-> Vector(b)");
    expect(help?.activeParameter).toBe(1);
    expect(help?.parameters[1]?.range).toEqual([25, 43]);
  });

  test("answers outside any call, and outside the buffer, with nothing", () => {
    const source = MAIN + "fun add(a: Int, b: Int): Int = a + b\nlet sum = add(1, 2)\n";
    const analysis = new PlaygroundAnalysis();

    expect(analysis.signatureHelp(source, source.length)).toBeUndefined();
    expect(analysis.signatureHelp(MAIN, MAIN.length + 5)).toBeUndefined();
  });
});

describe("inlay hints", () => {
  const source = MAIN +
    'let parseRow(line) = String.split(line, " ").map^((word) => Int.parse^(word))\n';
  const after = (text: string): number => source.indexOf(text) + text.length;
  const all = { startOffset: 0, endOffset: source.length };

  test("the session's hints at buffer offsets, each face worded as the language server words it", () => {
    const face = "`parseRow: String ->^ Vector(Int)`";
    expect(new PlaygroundAnalysis().inlayHints(source, all)).toStrictEqual([
      { offset: after("parseRow(line"), label: ": String", kind: "type", tooltip: face },
      { offset: after("parseRow(line)"), label: ": Vector(Int)", kind: "type", tooltip: face },
      { offset: after("((word"), label: ": String", kind: "type", tooltip: "`String ->^ Int`" },
      { offset: after("Int.parse^(word))"), label: "pure; may fail", kind: "colour", tooltip: face },
    ]);
  });

  test("only those in the range asked about, both ends included; outside the buffer, none", () => {
    const analysis = new PlaygroundAnalysis();
    const header = { startOffset: after("parseRow(line"), endOffset: after("parseRow(line)") };

    expect(analysis.inlayHints(source, header).map(({ label }) => label))
      .toEqual([": String", ": Vector(Int)"]);
    expect(analysis.inlayHints(source, { startOffset: 0, endOffset: source.length + 1 })).toEqual([]);
  });
});

describe("a literal handed to `Regex.compile`", () => {
  const source = MAIN + 'import Hex.Regex as Regex\n\nlet r = Regex.compile("(?<year>[0-9]{4})-([0-9]{2})")\n';

  test("hover on a group names it and how a match reads it, as the language server does", () => {
    const hover = new PlaygroundAnalysis().hover(source, source.indexOf("([0-9]{2})") + 1);
    expect(hover?.markdown).toContain("group 2: `([0-9]{2})`");
    expect(hover?.markdown).toContain("Read it with `m.group(2)`.");
    expect(text(source, hover?.range ?? { startOffset: 0, endOffset: 0 })).toBe("([0-9]{2})");
  });

  test("each group's number is a hint at its `(`, with the group's hover as its tooltip", () => {
    const hints = new PlaygroundAnalysis().inlayHints(source, { startOffset: 0, endOffset: source.length })
      .filter(({ kind }) => kind === "regexGroup");
    expect(hints.map(({ offset, label }) => [source.slice(offset, offset + 3), label])).toEqual([["(?<", "1"], ["([0", "2"]]);
    expect(hints[1]?.tooltip).toBe("group 2: `([0-9]{2})`\n\nRead it with `m.group(2)`.");
  });
});

describe("the session across requests", () => {
  test("answers about the newest source it was asked about, not the first", () => {
    const analysis = new PlaygroundAnalysis();
    const before = MAIN + "fun twice(n: Int): Int = n * 2\nDebug.log(\"${twice(3)}\")\n";
    const after = MAIN + "fun thrice(n: Int): Int = n * 3\nDebug.log(\"${thrice(3)}\")\n";

    expect(analysis.hover(before, at(before, "twice"))?.markdown).toBe(
      "value `twice: (n: Int) -> Int`",
    );
    expect(analysis.hover(after, at(after, "thrice"))?.markdown).toBe(
      "value `thrice: (n: Int) -> Int`",
    );
    // Back again: the session is not a one-way ratchet, and the second answer
    // did not come from a cache keyed on anything but the text.
    expect(analysis.hover(before, at(before, "twice"))?.markdown).toBe(
      "value `twice: (n: Int) -> Int`",
    );
  });

  test("forgets a module the user deleted", () => {
    const analysis = new PlaygroundAnalysis();
    const helper = "module Helper\n" +
      "\n" +
      "export fun twice(n: Int): Int = n * 2\n" +
      "\n" +
      "end module Helper\n" +
      "\n";
    const caller = "module Extra\n" +
      "\n" +
      "import Helper\n" +
      "\n" +
      "export fun quadruple(n: Int): Int = Helper.twice(Helper.twice(n))\n";

    const both = `${helper}${caller}`;
    expect(analysis.hover(both, at(both, "twice", 1))?.markdown).toBe(
      "value `twice: (n: Int) -> Int`",
    );
    // The session is re-seated from the buffer on every request, so a module
    // the user deleted is gone the moment the text is. Answering from the last
    // analysis would report about a declaration the buffer no longer holds
    // while the compile pane reported it missing.
    expect(analysis.hover(caller, at(caller, "twice"))).toBeUndefined();
  });
});
