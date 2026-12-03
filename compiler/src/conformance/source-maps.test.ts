import { describe, expect, test } from "vitest";

import type { CompiledModule, CompiledProject, ProjectOptions } from "../project.js";
import { compileFiles } from "../support/test-project.js";

/**
 * Conformance for source maps (`spec/source-maps.md`): every emitted module
 * carries a map in the standard format (§1), with a stop at each item a block
 * runs and at each body entered apart from its item (§2), and its JavaScript
 * differs from the map-less text by one last line, the link to the map (§3).
 * Every edition of a declaration maps to the declaration (§4).
 *
 * The tests read decoded mappings (`compiler/architecture/testing.md` §3.2):
 * each stop is shown as the source text that begins at it, so a test reads as
 * the list of places a debugger can pause.
 */

const BASE64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

interface Segment {
  readonly generatedLine: number;
  readonly generatedColumn: number;
  readonly source: number;
  readonly sourceLine: number;
  readonly sourceColumn: number;
}

interface SourceMap {
  readonly version: number;
  readonly file: string;
  readonly sources: readonly string[];
  readonly sourcesContent?: readonly (string | null)[];
  readonly names: readonly string[];
  readonly mappings: string;
}

/** The format's mappings, decoded (ECMA-426 §8): four fields to a segment, each relative. */
function decode(mappings: string): readonly Segment[] {
  const segments: Segment[] = [];
  let source = 0;
  let sourceLine = 0;
  let sourceColumn = 0;
  mappings.split(";").forEach((group, generatedLine) => {
    let generatedColumn = 0;
    if (group === "") return;
    for (const segment of group.split(",")) {
      const fields: number[] = [];
      let value = 0;
      let shift = 0;
      for (const character of segment) {
        const digit = BASE64.indexOf(character);
        value += (digit & 31) << shift;
        if ((digit & 32) !== 0) {
          shift += 5;
        } else {
          fields.push((value & 1) === 1 ? -(value >> 1) : value >> 1);
          value = 0;
          shift = 0;
        }
      }
      expect(fields).toHaveLength(4);
      generatedColumn += fields[0]!;
      source += fields[1]!;
      sourceLine += fields[2]!;
      sourceColumn += fields[3]!;
      segments.push({ generatedLine, generatedColumn, source, sourceLine, sourceColumn });
    }
  });
  return segments;
}

const LINK = /\/\/# sourceMappingURL=([^\n]*)\n$/u;

function moduleNamed(project: CompiledProject, name: string): CompiledModule {
  const module = project.modules.find((candidate) => candidate.name === name);
  if (module === undefined) throw new Error(`no module ${name}`);
  return module;
}

function compile(source: string, options: ProjectOptions = {}): CompiledProject {
  const project = compileFiles([["/main.hex", source]], options);
  expect(project.diagnostics.filter(({ severity }) => severity === "error").map(({ message }) => message))
    .toEqual([]);
  return project;
}

/**
 * Each stop of `Main`'s map, in the order its code stands in the JavaScript,
 * as `line:column` in the source (counted from 1) and the source text from
 * there to the end of its line.
 */
function stops(source: string): readonly string[] {
  const main = moduleNamed(compile(source), "Main");
  const map = JSON.parse(main.sourceMap.text) as SourceMap;
  const lines = source.split("\n");
  return decode(map.mappings).map(({ source: index, sourceLine, sourceColumn }) => {
    expect(map.sources[index]).toBe("hex:///main.hex");
    return `${sourceLine + 1}:${sourceColumn + 1} ${lines[sourceLine]!.slice(sourceColumn)}`;
  });
}

/** Each stop of `Main`'s map as the JavaScript that begins at it, to the end of its line. */
function stoppedCode(source: string): readonly string[] {
  const main = moduleNamed(compile(source), "Main");
  const lines = main.javascript.text.split("\n");
  return decode((JSON.parse(main.sourceMap.text) as SourceMap).mappings)
    .map(({ generatedLine, generatedColumn }) => lines[generatedLine]!.slice(generatedColumn));
}

describe("stops (§2)", () => {
  test("the note's example: a function defines no stop, its items and arms' bodies each have one", () => {
    expect(stops(`module Main

union Shape = Circle(Float) | Square(Float)

let total(orders: Vector(Int)): Int =
    var sum = 0
    for order in orders do
        sum := sum + order
    sum

let describe(shape: Shape): String =
    match shape with
        Circle(radius) => "a circle of radius \${radius}"
        Square(side) => "a square of side \${side}"
`)).toEqual([
      "6:5 var sum = 0",
      "7:5 for order in orders do",
      "8:9 sum := sum + order",
      "9:5 sum",
      "12:5 match shape with",
      "13:27 \"a circle of radius ${radius}\"",
      "14:25 \"a square of side ${side}\"",
    ]);
  });

  test("a stop's code is the statement that carries out its item", () => {
    expect(stoppedCode(`module Main

let total(orders: Vector(Int)): Int =
    var sum = 0
    for order in orders do
        sum := sum + order
    sum
`)).toEqual([
      "let sum = 0;",
      "for (const order of orders) {",
      "sum = sum + order;",
      "return sum;",
    ]);
  });

  test("the module's block: its `let` and `Unit` items run, its declarations and functions do not", () => {
    expect(stops(`module Main

exception Oops(Int)

let twice(n: Int) = n * 2

fun countdown(n: Int): Int = if n <= 0 then 0 else countdown(n - 1)

let ten = twice(5)

let (a, b) = (1, 2)

Debug.log("\${ten} \${a} \${b} \${countdown(3)}")
`)).toEqual([
      "5:21 n * 2",
      "7:30 if n <= 0 then 0 else countdown(n - 1)",
      "7:45 0 else countdown(n - 1)",
      "7:52 countdown(n - 1)",
      "9:1 let ten = twice(5)",
      "11:1 let (a, b) = (1, 2)",
      "13:1 Debug.log(\"${ten} ${a} ${b} ${countdown(3)}\")",
    ]);
  });

  test("a lambda's body written as one expression is a stop, inside the item that holds the lambda", () => {
    expect(stops(`module Main

let doubled = [1, 2, 3].map((n) => n * 2)

let twice = (n: Int) => n * 2
`)).toEqual([
      "3:1 let doubled = [1, 2, 3].map((n) => n * 2)",
      "3:36 n * 2)",
      "5:25 n * 2",
    ]);
  });

  test("each branch of a conditional is a stop, a value conditional's included, and its condition is none", () => {
    expect(stops(`module Main

let size(large: Bool): Int = if large then 10 else 1

let sign(n: Int) =
    if n < 0 then
        Debug.log("negative")
    else if n == 0 then
        Debug.log("zero")

let deep(n: Int): Int =
    if n > 0 then
        n
    else
        let m = 0 - n
        m * 2

let sign2(n: Int): Int =
    if n < 0 then
        0 - 1
    else if n == 0 then
        0
    else
        1

let sign3(n: Int): Int = if n < 0 then 0 - 1 else if n == 0 then 0 else 1
`)).toEqual([
      "3:30 if large then 10 else 1",
      "3:44 10 else 1",
      "3:52 1",
      "6:5 if n < 0 then",
      "7:9 Debug.log(\"negative\")",
      "8:10 if n == 0 then",
      "9:9 Debug.log(\"zero\")",
      "12:5 if n > 0 then",
      "13:9 n",
      "15:9 let m = 0 - n",
      "16:9 m * 2",
      "19:5 if n < 0 then",
      "20:9 0 - 1",
      "21:10 if n == 0 then",
      "22:9 0",
      "24:9 1",
      "26:26 if n < 0 then 0 - 1 else if n == 0 then 0 else 1",
      "26:40 0 - 1 else if n == 0 then 0 else 1",
      "26:51 if n == 0 then 0 else 1",
      "26:66 0 else 1",
      "26:73 1",
    ]);
  });

  test("a `match`'s arms are stops at their bodies, and a guard is none", () => {
    expect(stops(`module Main

let grade(n: Int): String =
    match n with
        0 => "zero"
        k when k > 10 => "big"
        _ => "some"
`)).toEqual([
      "4:5 match n with",
      "5:14 \"zero\"",
      "6:26 \"big\"",
      "7:14 \"some\"",
    ]);
  });

  test("a binding's value runs as part of the binding: one stop for a block of one item, one for each item of a longer one", () => {
    expect(stops(`module Main

let one =
    1 + 2

let two =
    let a = 1
    a + 1

Debug.log("\${one} \${two}")
`)).toEqual([
      "3:1 let one =",
      "6:1 let two =",
      "7:5 let a = 1",
      "8:5 a + 1",
      "10:1 Debug.log(\"${one} ${two}\")",
    ]);
  });

  test("`try`, `attempt`, `assume` and `assert` add no stop of their own, and a written catch arm has one", () => {
    expect(stops(`module Main

exception Oops(Int)

let risky(n: Int): Int = if n > 2 then throw^(Oops(n)) else n

let safe(n: Int): Int =
    try
        risky^(n)
    catch
        Oops(k) => k * 10

let tried(n: Int): Bool =
    match attempt risky^(n) with
        Ok(_) => True
        Err(_) => False

let sure(n: Int): Int = assume risky^(n)

let checked(n: Int): Int =
    assert n > 0
    n
`)).toEqual([
      "5:26 if n > 2 then throw^(Oops(n)) else n",
      "5:40 throw^(Oops(n)) else n",
      "5:61 n",
      "8:5 try",
      "11:20 k * 10",
      "14:5 match attempt risky^(n) with",
      "15:18 True",
      "16:19 False",
      "18:25 assume risky^(n)",
      "21:5 assert n > 0",
      "22:5 n",
    ]);
  });

  test("a loop's body is a stop at each item, a one-line body's included", () => {
    expect(stops(`module Main

let count(n: Int): Int =
    var i = 0
    while i < n do i := i + 1
    i
`)).toEqual([
      "4:5 var i = 0",
      "5:5 while i < n do i := i + 1",
      "5:20 i := i + 1",
      "6:5 i",
    ]);
  });

  test("an instance's members and a constraint's default are function bodies", () => {
    expect(stops(`module Main

constraint Describe<a> =
    describe(value: a) -> String
    loud(value: a) -> String =
        describe(value) ++ "!"

honor Describe<Int> =
    describe(n) = "int \${n}"

export let shout(n: Int): String = loud(n)
`)).toEqual([
      "9:19 \"int ${n}\"",
      "6:9 describe(value) ++ \"!\"",
      "11:36 loud(n)",
    ]);
  });

  test("a body that is a block is entered at its first item, for lambdas, arms, match functions and pattern members", () => {
    expect(stops(`module Main

record Time = {hours: Int, minutes: Int}

pattern clock(hours: Int, minutes: Int): Time
    view(t) = (t.hours, t.minutes)

let sized = match
    0 => "none"
    _ => "some"

let label(n: Int): String =
    match n with
        0 =>
            let word = "zero"
            word
        _ => sized(n)

let summed = [1, 2].map((n) =>
    let m = n + 1
    m * 2
)

let hourOf(t: Time): Int =
    match t with
        (h, _)clock => h
`)).toEqual([
      "6:15 (t.hours, t.minutes)",
      "8:13 match",
      "9:10 \"none\"",
      "10:10 \"some\"",
      "13:5 match n with",
      "15:13 let word = \"zero\"",
      "16:13 word",
      "17:14 sized(n)",
      "19:1 let summed = [1, 2].map((n) =>",
      "20:5 let m = n + 1",
      "21:5 m * 2",
      "25:5 match t with",
      "26:24 h",
    ]);
  });

  test("a destructuring parameter is no item, and has no stop", () => {
    expect(stops(`module Main

let add((a, b): (Int, Int)): Int = a + b

let sum = [(1, 2)].map(((a, b)) => a + b)

let both((a, b): (Int, Int)): Int =
    let c = a + b
    c
`)).toEqual([
      "3:36 a + b",
      "5:1 let sum = [(1, 2)].map(((a, b)) => a + b)",
      "5:36 a + b)",
      "8:5 let c = a + b",
      "9:5 c",
    ]);
  });

  test("columns count UTF-16 code units in the source and in the JavaScript", () => {
    const source = `module Main

Debug.log("😀"); Debug.log("x")
`;
    expect(stops(source)).toEqual([
      "3:1 Debug.log(\"😀\"); Debug.log(\"x\")",
      "3:18 Debug.log(\"x\")",
    ]);
    expect(stoppedCode(source)).toEqual([
      "logString(\"😀\");",
      "logString(\"x\");",
    ]);
  });
});

describe("every edition maps to its declaration (§4)", () => {
  test("a specialization's stops are the declaration's", () => {
    const source = `module Main

export fun scale<a: Num>(x: a, y: a): a =
    let doubled = x + x
    doubled + y
`;
    const main = moduleNamed(compile(source), "Main");
    expect(main.javascript.generatedSections.length).toBeGreaterThan(0);
    const lines = main.javascript.text.split("\n");
    const segments = decode((JSON.parse(main.sourceMap.text) as SourceMap).mappings);
    // Each section's code holds its own stops, at the declaration's lines.
    for (const section of main.javascript.generatedSections) {
      const first = main.javascript.text.slice(0, section.startOffset).split("\n").length - 1;
      const last = main.javascript.text.slice(0, section.endOffset).split("\n").length - 1;
      const own = segments.filter(({ generatedLine }) => generatedLine >= first && generatedLine <= last);
      expect(own.map(({ sourceLine }) => sourceLine + 1)).toEqual([4, 5]);
    }
    // And so does the generic edition, beside them.
    expect(segments.filter(({ sourceLine }) => sourceLine === 3).length)
      .toBe(main.javascript.generatedSections.length + 1);
    expect(lines.length).toBeGreaterThan(0);
  });
});

describe("the map (§1)", () => {
  test("the standard format, naming a source a host supplies with no file by `hex:///` and carrying its text", () => {
    const source = "module Main\n\nDebug.log(\"hello\")\n";
    const map = JSON.parse(moduleNamed(compile(source), "Main").sourceMap.text) as SourceMap;
    expect(map).toEqual({
      version: 3,
      file: "Main.js",
      sources: ["hex:///main.hex"],
      sourcesContent: [source],
      names: [],
      mappings: decode(map.mappings).length === 1 ? map.mappings : "unexpected",
    });
  });

  test("a project file is named by its path from the map's directory, and carries no text", () => {
    const project = compileFiles([
      ["/work/app/src/main.hex", "module Main\n\nimport Render.Geometry\n\nDebug.log(Geometry.name)\n"],
      ["/work/app/src/geometry.hex", "module Render.Geometry\n\nexport let name: String = \"square\"\n"],
    ], { directory: "/work/app", outputDirectory: "/work/app/dist" });
    expect(project.diagnostics).toEqual([]);
    const main = JSON.parse(moduleNamed(project, "Main").sourceMap.text) as SourceMap;
    expect(main.sources).toEqual(["../src/main.hex"]);
    expect(main.sourcesContent).toBeUndefined();
    const geometry = JSON.parse(moduleNamed(project, "Render.Geometry").sourceMap.text) as SourceMap;
    expect(geometry.file).toBe("Geometry.js");
    expect(geometry.sources).toEqual(["../../src/geometry.hex"]);
  });

  test("a path's segments are percent-encoded", () => {
    const project = compileFiles([
      ["/work/my app/main.hex", "module Main\n\nDebug.log(\"hi\")\n"],
    ], { directory: "/work/my app", outputDirectory: "/work/out #1" });
    expect(JSON.parse(moduleNamed(project, "Main").sourceMap.text).sources)
      .toEqual(["../my%20app/main.hex"]);
  });

  test("a project file outside the project's directory is named as a host's source, with its text", () => {
    const project = compileFiles([
      ["/elsewhere/main.hex", "module Main\n\nDebug.log(\"hi\")\n"],
    ], { directory: "/work/app", outputDirectory: "/work/app/dist" });
    const map = JSON.parse(moduleNamed(project, "Main").sourceMap.text) as SourceMap;
    expect(map.sources).toEqual(["hex:///elsewhere/main.hex"]);
    expect(map.sourcesContent).toEqual(["module Main\n\nDebug.log(\"hi\")\n"]);
  });

  test("a map on another Windows drive than the project names its files as a host's, with their text", () => {
    const project = compileFiles([
      ["C:/work/app/main.hex", "module Main\n\nDebug.log(\"hi\")\n"],
    ], { directory: "C:/work/app", outputDirectory: "D:/out" });
    const map = JSON.parse(moduleNamed(project, "Main").sourceMap.text) as SourceMap;
    expect(map.sources).toEqual(["hex:///main.hex"]);
    expect(map.sourcesContent).toEqual(["module Main\n\nDebug.log(\"hi\")\n"]);
    const same = compileFiles([
      ["C:/work/app/main.hex", "module Main\n\nDebug.log(\"hi\")\n"],
    ], { directory: "C:/work/app", outputDirectory: "C:/work/app/dist" });
    expect(JSON.parse(moduleNamed(same, "Main").sourceMap.text).sources).toEqual(["../main.hex"]);
  });

  test("the standard library's sources are named under `Hex/` with their text, and no map holds an absolute path", () => {
    const project = compile("module Main\n\nDebug.log(\"${[1, 2].map((n) => n + 1)}\")\n", {
      directory: "/work/app",
      outputDirectory: "/work/app/dist",
    });
    const vector = JSON.parse(moduleNamed(project, "Hex.Vector").sourceMap.text) as SourceMap;
    expect(vector.file).toBe("Vector.js");
    expect(vector.sources).toEqual(["hex:///Hex/Vector.hex"]);
    expect(vector.sourcesContent?.[0]).toContain("module Vector");
    expect(decode(vector.mappings).length).toBeGreaterThan(0);
    for (const module of project.modules) {
      const map = JSON.parse(module.sourceMap.text) as SourceMap;
      for (const name of map.sources) {
        expect(name.startsWith("/")).toBe(false);
        expect(name).not.toContain("/work/");
      }
    }
  });
});

describe("the JavaScript (§3)", () => {
  test("every module ends with the link to the map beside it, and only that line is the map's", () => {
    const project = compile("module Main\n\nDebug.log(\"${[1, 2].map((n) => n + 1)}\")\n");
    for (const module of project.modules) {
      const link = LINK.exec(module.javascript.text);
      const file = module.path.slice(module.path.lastIndexOf("/") + 1, -".hex".length);
      expect(link?.[1]).toBe(`${file}.js.map`);
      expect(JSON.parse(module.sourceMap.text).file).toBe(`${file}.js`);
      // The marker's characters never reach the text.
      expect(module.javascript.text).not.toMatch(/[]/u);
    }
  });

  test("a comment the JavaScript keeps above an item is not where its stop stands", () => {
    const source = `module Main

-- The answer, worked out.
{-- Ten. -}
let ten =
    let five = 5
    five * 2

Debug.log("\${ten}")
`;
    expect(stops(source)).toEqual([
      "5:1 let ten =",
      "6:5 let five = 5",
      "7:5 five * 2",
      "9:1 Debug.log(\"${ten}\")",
    ]);
    expect(stoppedCode(source)[0]).toMatch(/^const ten = /u);
  });

  test("no two stops share a place in the JavaScript", () => {
    const project = compile("module Main\n\nDebug.log(\"${[1, 2].map((n) => n + 1)}\")\n");
    let segments = 0;
    for (const module of project.modules) {
      const places = decode(JSON.parse(module.sourceMap.text).mappings)
        .map(({ generatedLine, generatedColumn }) => `${generatedLine}:${generatedColumn}`);
      expect(new Set(places).size).toBe(places.length);
      segments += places.length;
    }
    expect(segments).toBeGreaterThan(100);
  });

  test("text a program writes that looks like a marker stays as written", () => {
    const main = moduleNamed(compile("module Main\n\nDebug.log(\"\\u{E000}0.0\\u{E001}\")\n"), "Main");
    expect(main.javascript.text).toContain("logString(\"0.0\");");
  });

  test("a stop's generated column is where its code begins in the finished text", () => {
    // `#emitItem`'s marker sits after the indentation, so a stop is never at
    // a column of spaces.
    const project = compile(`module Main

let f(n: Int): Int =
    let a = n + 1
    let b = a * 2
    b
`);
    const main = moduleNamed(project, "Main");
    const lines = main.javascript.text.split("\n");
    const segments = decode(JSON.parse(main.sourceMap.text).mappings);
    expect(segments).toHaveLength(3);
    for (const { generatedLine, generatedColumn } of segments) {
      expect(lines[generatedLine]![generatedColumn]).not.toBe(" ");
      expect(lines[generatedLine]!.slice(0, generatedColumn).trim()).toBe("");
    }
  });
});
