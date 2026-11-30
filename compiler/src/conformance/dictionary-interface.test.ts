import { describe, expect, test } from "vitest";

import { compileProject, Source } from "../index";
import { typeScriptErrors } from "../support/typescript-check.js";

/**
 * Conformance for an exported constraint's **dictionary interface** in the
 * `.d.ts` (FFI Part 9 §2, §7.1; #886, #725).
 *
 * Every exported constraint publishes a type-only namespace named for it,
 * holding `Dictionary<a>`: a brand whose slot carries the subject, each base
 * constraint's slot as a nested `Base.Dictionary<a>`, and every member in
 * declaration order, defaulted ones included. A reference reads
 * `Describe.Dictionary<a>` in its own file and, through a minted type-only
 * named import of the namespace, in every other.
 *
 * A ground instance's public handle is typed by it (§3, stage 2; see
 * `dictionary-handles.test.ts`); no factory or generic edition is yet, and the
 * interface itself changes no JavaScript. Each shape is checked by text and by
 * real `tsc` over the whole emitted set.
 */

/** One compiled project, with its diagnostics asserted empty. */
function project(files: readonly (readonly [string, string])[]) {
  const compiled = compileProject(
    files.map(([path, text], index) => new Source.File(Source.fileId(index), path, text)),
  );
  expect(compiled.diagnostics.map(({ message }) => message)).toEqual([]);
  return compiled;
}

/** Every emitted module's declarations, plus `hex.d.ts` where one was emitted. */
function declarationSet(compiled: ReturnType<typeof project>): Record<string, string> {
  const files: Record<string, string> = {};
  for (const module of compiled.modules) {
    files[module.path.replace(/^\//u, "").replace(/\.hex$/u, ".d.ts")] = module.declarations.text;
  }
  if (compiled.runtimeDeclarations !== undefined) {
    files["hex.d.ts"] = compiled.runtimeDeclarations.text;
  }
  return files;
}

function emitted(compiled: ReturnType<typeof project>, path = "/main.hex") {
  const module = compiled.modules.find(({ source }) => source.path === path);
  if (module === undefined) throw new Error(`${path} was not emitted`);
  return module;
}

function main(body: string): readonly [string, string] {
  return ["/main.hex", `module Main\n\n${body}`];
}

/** The property names of one emitted interface, brand excluded, in order. */
function interfaceKeys(text: string, constraint: string): readonly string[] {
  const start = text.indexOf(`export declare namespace ${constraint} {`);
  if (start === -1) throw new Error(`no interface for ${constraint}`);
  const body = text.slice(start, text.indexOf("\n}", start));
  return [...body.matchAll(/^ {4}readonly ([A-Za-z_][A-Za-z0-9_]*):/gmu)].map((match) => match[1]!);
}

/** The keys of one emitted JavaScript dictionary object literal, in order. */
function dictionaryKeys(javascript: string, dictionary: string): readonly string[] {
  // A dictionary that publishes a handle is frozen at its definition (§3.4).
  const line = javascript.split("\n").find((text) =>
    text.startsWith(`const ${dictionary} = {`) ||
    text.startsWith(`const ${dictionary} = Object.freeze({`)
  );
  if (line === undefined) throw new Error(`no dictionary ${dictionary}`);
  return [...line.matchAll(/[{,] ([A-Za-z_][A-Za-z0-9_]*):/gu)].map((match) => match[1]!);
}

const SAMPLE = main([
  "export constraint Describe<a> =",
  "    describe(x: a) -> String",
  "    twice(x: a) -> String = describe(x) ++ describe(x)",
  "export constraint Loud<a: Describe> =",
  "    shout(x: a) -> String",
  "    each(x: a, f: String ->! Unit) ->! Unit",
  "export record Box = {n: Int}",
  "export union Bag(a) = | Bag(a)",
  "honor Describe<Box> =",
  "    describe(b) = \"box\"",
  "honor<a: Describe> Describe<Bag(a)> =",
  "    describe(b) =",
  "        match b with",
  "            Bag(x) => describe(x)",
  "honor Loud<Box> =",
  "    shout(b) = describe(b) ++ \"!\"",
  "    each(b, f) = f!(\"box\")",
  "export let both<t: Describe>(x: t, y: t): String = describe(x) ++ twice(y)",
  "export let known(b: Box): String = describe(b)",
  "",
].join("\n"));

const SAMPLE_DECLARATIONS = [
  "declare const describeDictionaryBrand: unique symbol;",
  "export declare namespace Describe {",
  "  interface Dictionary<a> {",
  "    readonly [describeDictionaryBrand]: a;",
  "    readonly describe: (x: a) => string;",
  "    readonly twice: (x: a) => string;",
  "  }",
  "}",
  "declare const loudDictionaryBrand: unique symbol;",
  "export declare namespace Loud {",
  "  interface Dictionary<a> {",
  "    readonly [loudDictionaryBrand]: a;",
  "    readonly Describe: Describe.Dictionary<a>;",
  "    readonly shout: (x: a) => string;",
  "    /** Hexagon: `(a, String ->! Unit) ->! Unit` */",
  "    readonly each: (x: a, f: (arg0: string) => void) => void;",
  "  }",
  "}",
  "export type Box = { n: number };",
  "export declare const Box: (record: { n: number }) => Box;",
  "export type Bag<a> = { tag: \"Bag\"; item1: a };",
  "export declare const Bag: <a>(item1: a) => Bag<a>;",
  "export declare const describeBox: Describe.Dictionary<Box>;",
  "export declare const loudBox: Loud.Dictionary<Box>;",
  "export declare const known: (b: Box) => string;",
  "",
].join("\n");

describe("the interface's shape (§2.2, §7.1)", () => {
  test("brand, base slot, every member with defaults, the coloured member's Hexagon line", () => {
    // `both` is a constrained generic export of a user constraint: it still
    // has no face at all (Part 8 §3.2), and this stage does not give it one.
    expect(emitted(project([SAMPLE])).declarations.text).toBe(SAMPLE_DECLARATIONS);
  });

  test("the emitted set is TypeScript", async () => {
    expect(await typeScriptErrors(declarationSet(project([SAMPLE])))).toEqual([]);
  });

  test("the members are the JavaScript dictionary's keys, defaults included", () => {
    const module = emitted(project([SAMPLE]));
    expect(interfaceKeys(module.declarations.text, "Describe"))
      .toEqual(dictionaryKeys(module.javascript.text, "__Describe_Box"));
    expect(interfaceKeys(module.declarations.text, "Loud"))
      .toEqual(dictionaryKeys(module.javascript.text, "__Loud_Box"));
  });
});

describe("the brand keeps fabricated and mismatched evidence out (§2.2, §10)", () => {
  const consumer = (lines: readonly string[]): Record<string, string> => ({
    ...declarationSet(project([SAMPLE])),
    "use.ts": [
      "import type { Box, Describe } from \"./Main.js\";",
      "declare const box: Box;",
      ...lines,
      "",
    ].join("\n"),
  });

  test("an object literal with every member is not a dictionary: the brand is missing", async () => {
    const errors = await typeScriptErrors(consumer([
      "const fake: Describe.Dictionary<Box> = { describe: (x) => \"\", twice: (x) => \"\" };",
    ]));
    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatch(/^use\.ts\(3,7\): error TS2741: .*describeDictionaryBrand/u);
  });

  test("evidence at one type is not evidence at another", async () => {
    const errors = await typeScriptErrors(consumer([
      "declare const numbers: Describe.Dictionary<number>;",
      "const wrong: Describe.Dictionary<Box> = numbers;",
    ]));
    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatch(/^use\.ts\(4,7\): error TS2322: /u);
  });

  test("a value of the interface exposes its members at their types", async () => {
    expect(await typeScriptErrors(consumer([
      "declare const evidence: Describe.Dictionary<Box>;",
      "const once: string = evidence.describe(box);",
      "const twice: string = evidence.twice(box);",
      "export { once, twice };",
    ]))).toEqual([]);
  });
});

describe("several constraints, and a name a type shares", () => {
  test("two exported constraints in one module each get their own namespace", async () => {
    const compiled = project([main([
      "export constraint Alpha<a> =",
      "    alpha(x: a) -> Int",
      "export constraint Beta<a> =",
      "    beta(x: a) -> Bool",
      "",
    ].join("\n"))]);
    expect(emitted(compiled).declarations.text).toBe([
      "declare const alphaDictionaryBrand: unique symbol;",
      "export declare namespace Alpha {",
      "  interface Dictionary<a> {",
      "    readonly [alphaDictionaryBrand]: a;",
      "    readonly alpha: (x: a) => number;",
      "  }",
      "}",
      "declare const betaDictionaryBrand: unique symbol;",
      "export declare namespace Beta {",
      "  interface Dictionary<a> {",
      "    readonly [betaDictionaryBrand]: a;",
      "    readonly beta: (x: a) => boolean;",
      "  }",
      "}",
      "",
    ].join("\n"));
    expect(await typeScriptErrors({
      ...declarationSet(compiled),
      "use.ts": "import type { Alpha, Beta } from \"./Main.js\";\n" +
        "declare const alpha: Alpha.Dictionary<number>;\n" +
        "const beta: Beta.Dictionary<number> = alpha;\n",
    })).toEqual([expect.stringMatching(/^use\.ts\(3,7\): error TS2739: .*\[betaDictionaryBrand\], beta$/u)]);
  });

  test("a constraint and a record sharing a name are one namespace, one type and one value", async () => {
    const compiled = project([main([
      "export constraint Loud<a> =",
      "    shout(x: a) -> String",
      "export record Loud = {volume: Int}",
      "honor Loud<Loud> =",
      "    shout(l) = \"loud\"",
      "",
    ].join("\n"))]);
    const text = emitted(compiled).declarations.text;
    expect(text).toContain("export declare namespace Loud {");
    expect(text).toContain("export type Loud = { volume: number };");
    expect(await typeScriptErrors({
      ...declarationSet(compiled),
      "use.ts": "import { Loud } from \"./Main.js\";\n" +
        "declare const evidence: Loud.Dictionary<Loud>;\n" +
        "const shouted: string = evidence.shout(Loud({ volume: 1 }));\n" +
        "export { shouted };\n",
    })).toEqual([]);
  });

  test("a brand moves aside for a name the module binds", () => {
    const text = emitted(project([main([
      "export constraint Tagger<a> =",
      "    tag(x: a) -> String",
      "export let taggerDictionaryBrand: Int = 1",
      "",
    ].join("\n"))])).declarations.text;
    expect(text).toContain("declare const taggerDictionaryBrand_1: unique symbol;");
    expect(text).toContain("    readonly [taggerDictionaryBrand_1]: a;");
  });
});

describe("base slots are the JavaScript dictionary's keys (#725)", () => {
  const files = [
    main([
      "import A",
      "import B",
      "export constraint Both<a: (A.Tag, B.Tag, Eq)> =",
      "    both(x: a) -> String",
      "export record Box = {n: Int}",
      "honor A.Tag<Box> =",
      "    tag(b) = \"a\"",
      "honor B.Tag<Box> =",
      "    tag(b) = \"b\"",
      "honor Eq<Box> =",
      "    equals(x, y) = True",
      "honor Both<Box> =",
      "    both(b) = A.tag(b) ++ B.tag(b)",
      "",
    ].join("\n")),
    ["/A.hex", "module A\n\nexport constraint Tag<a> =\n    tag(x: a) -> String\n"],
    ["/B.hex", "module B\n\nexport constraint Tag<a> =\n    tag(x: a) -> String\n    untag(x: a) -> Int = 0\n"],
  ] as const;

  test("a contested base list: the slot each base took in the JavaScript, and its own interface", async () => {
    const compiled = project(files);
    const module = emitted(compiled);
    // Read off the emitted dictionary, never typed by hand: the two seats are
    // one minting (Constraints §6.2), and this is what would show them part.
    const keys = dictionaryKeys(module.javascript.text, "__Both_Box");
    expect(keys).toEqual(["Tag", "Tag_1", "Eq", "both"]);
    expect(interfaceKeys(module.declarations.text, "Both")).toEqual(keys);
    expect(module.declarations.text).toContain(
      "import type { Tag } from \"./A.js\";\n" +
        "import type { Tag as Tag_1 } from \"./B.js\";\n" +
        "import type { Eq } from \"./Hex/Eq.js\";\n",
    );
    expect(module.declarations.text).toContain(
      "    readonly Tag: Tag.Dictionary<a>;\n" +
        "    readonly Tag_1: Tag_1.Dictionary<a>;\n" +
        "    readonly Eq: Eq.Dictionary<a>;\n",
    );
    expect(await typeScriptErrors(declarationSet(compiled))).toEqual([]);
  });
});

describe("a base declared in another module (§7.1)", () => {
  const files = [
    main([
      "import Lib",
      "export constraint Loud<a: Lib.Describe> =",
      "    shout(x: a) -> String",
      "export record Box = {n: Int}",
      "honor Lib.Describe<Box> =",
      "    describe(b) = \"box\"",
      "honor Loud<Box> =",
      "    shout(b) = Lib.describe(b) ++ \"!\"",
      "",
    ].join("\n")),
    ["/Lib.hex", [
      "module Lib",
      "",
      "export constraint Describe<a> =",
      "    describe(x: a) -> String",
      "    twice(x: a) -> String = describe(x) ++ describe(x)",
      "",
    ].join("\n")],
  ] as const;

  test("the base's namespace is imported by name from its home, and the slot names it", async () => {
    const compiled = project(files);
    const text = emitted(compiled).declarations.text;
    expect(text.startsWith("import type { Describe } from \"./Lib.js\";\n")).toBe(true);
    expect(text).toContain("    readonly Describe: Describe.Dictionary<a>;\n");
    expect(interfaceKeys(emitted(compiled, "/Lib.hex").declarations.text, "Describe"))
      .toEqual(["describe", "twice"]);
    expect(await typeScriptErrors(declarationSet(compiled))).toEqual([]);
  });
});

describe("a member's face spells a nominal as every face does (Part 7 §2.4)", () => {
  test("a type the source qualified through a module alias keeps the alias", async () => {
    // The walk of the faces a file renders (`renderedFaceTypes`) reads the
    // members: without it the alias would not qualify, and the face would
    // mint `import type { Size }` instead.
    const compiled = project([
      main([
        "import Shapes",
        "export constraint Area<a> =",
        "    area(x: a) -> Shapes.Size",
        "    grow(x: a, s: Shapes.Size) -> a",
        "",
      ].join("\n")),
      ["/Shapes.hex", "module Shapes\n\nexport record Size = {w: Int}\n"],
    ]);
    const text = emitted(compiled).declarations.text;
    expect(text.startsWith("import type * as Shapes from \"./Shapes.js\";\n")).toBe(true);
    expect(text).toContain("    readonly grow: (x: a, s: Shapes.Size) => a;\n");
    expect(await typeScriptErrors(declarationSet(compiled))).toEqual([]);
  });
});

describe("documentation (§2.2; Effects §10)", () => {
  test("the author's doc comments ride the namespace and each member, beside a colour's Hexagon line", async () => {
    const compiled = project([main([
      "{-- A thing that speaks. -}",
      "export constraint Speak<a> =",
      "    {-- Say it once. -}",
      "    speak(x: a) -> String",
      "    {-- Say it while doing something. -}",
      "    act(x: a, f: () ->! Unit) ->! String",
      "",
    ].join("\n"))]);
    expect(emitted(compiled).declarations.text).toBe([
      "declare const speakDictionaryBrand: unique symbol;",
      "/** A thing that speaks. */",
      "export declare namespace Speak {",
      "  interface Dictionary<a> {",
      "    readonly [speakDictionaryBrand]: a;",
      "    /** Say it once. */",
      "    readonly speak: (x: a) => string;",
      "    /**",
      "     * Say it while doing something.",
      "     *",
      "     * Hexagon: `(a, () ->! Unit) ->! String`",
      "     */",
      "    readonly act: (x: a, f: () => void) => string;",
      "  }",
      "}",
      "",
    ].join("\n"));
    expect(await typeScriptErrors(declarationSet(compiled))).toEqual([]);
  });

  test("a coloured member's line prints no bound of the constraint's own", () => {
    const text = emitted(project([main([
      "export constraint Run<a> =",
      "    run(x: a, f: (a) ->! Unit) >-> Unit",
      "",
    ].join("\n"))])).declarations.text;
    expect(text).toContain("    /** Hexagon: `(a, a ->! Unit) >-> Unit` */\n");
    expect(text).not.toContain("<a: Run>");
  });
});

describe("a member's own type variable is the property's own generic (D4)", () => {
  test("one, two, and one the source spells like the subject", async () => {
    const compiled = project([main([
      "export constraint Own<a> =",
      "    one(x: a, y: b) -> b",
      "    two(x: a, y: b, z: c) -> (b, c)",
      "export constraint Renamed<x> =",
      "    m(v: x, y: a) -> a",
      "    n(v: x, y: b, z: a) -> (a, b)",
      "honor Own<Int> =",
      "    one(x, y) = y",
      "    two(x, y, z) = (y, z)",
      "",
    ].join("\n"))]);
    const text = emitted(compiled).declarations.text;
    expect(text).toContain("    readonly one: <b>(x: a, y: b) => b;\n");
    expect(text).toContain("    readonly two: <b, c>(x: a, y: b, z: c) => [b, c];\n");
    // The interface's parameter is `a` whatever the source called the subject,
    // so a written `a` that is not the subject is lettered after it.
    expect(text).toContain("  interface Dictionary<a> {\n    readonly [renamedDictionaryBrand]: a;\n");
    expect(text).toContain("    readonly m: <b>(v: a, y: b) => b;\n");
    expect(text).toContain("    readonly n: <b, c>(v: a, y: b, z: c) => [c, b];\n");
    expect(await typeScriptErrors({
      ...declarationSet(compiled),
      "use.ts": "import type { Own } from \"./Main.js\";\n" +
        "declare const own: Own.Dictionary<number>;\n" +
        "const kept: string = own.one(1, \"s\");\n" +
        "export { kept };\n",
    })).toEqual([]);
  });
});

describe("a type the file spells `Dictionary` is not the interface (#886 review)", () => {
  test("a generic union: reached through a file-level alias, and the consumer's parameter is the union", async () => {
    const compiled = project([main([
      "export union Dictionary(k) = | Entry(k)",
      "export constraint Lookup<a> =",
      "    find(x: a, d: Dictionary(a)) -> Dictionary(Int)",
      "    act(x: a, f: () ->! Unit) ->! Dictionary(a)",
      "",
    ].join("\n"))]);
    expect(emitted(compiled).declarations.text).toBe([
      "export type Dictionary<a> = { tag: \"Entry\"; item1: a };",
      "export declare const Entry: <a>(item1: a) => Dictionary<a>;",
      "type Dictionary_1<a> = Dictionary<a>;",
      "declare const lookupDictionaryBrand: unique symbol;",
      "export declare namespace Lookup {",
      "  interface Dictionary<a> {",
      "    readonly [lookupDictionaryBrand]: a;",
      "    readonly find: (x: a, d: Dictionary_1<a>) => Dictionary_1<number>;",
      // The Hexagon line is the Hexagon face, untouched by the alias.
      "    /** Hexagon: `(a, () ->! Unit) ->! Dictionary(a)` */",
      "    readonly act: (x: a, f: () => void) => Dictionary_1<a>;",
      "  }",
      "}",
      "",
    ].join("\n"));
    expect(await typeScriptErrors({
      ...declarationSet(compiled),
      "use.ts": "import { Entry, type Dictionary, type Lookup } from \"./Main.js\";\n" +
        "declare const lookup: Lookup.Dictionary<string>;\n" +
        "const entry: Dictionary<string> = Entry(\"k\");\n" +
        "const found: Dictionary<number> = lookup.find(\"k\", entry);\n" +
        "export { found };\n",
    })).toEqual([]);
  });

  test("a non-generic record, also used outside the namespace, which keeps its own name", async () => {
    const compiled = project([main([
      "export record Dictionary = {words: Int}",
      "export constraint Lookup<a> =",
      "    find(x: a, d: Dictionary) -> Int",
      "export let mk(n: Int): Dictionary = Dictionary({words = n})",
      "",
    ].join("\n"))]);
    const text = emitted(compiled).declarations.text;
    expect(text).toContain("type Dictionary_1 = Dictionary;\ndeclare const lookupDictionaryBrand: unique symbol;\n");
    expect(text).toContain("    readonly find: (x: a, d: Dictionary_1) => number;\n");
    expect(text).toContain("export declare const mk: (n: number) => Dictionary;\n");
    expect(await typeScriptErrors(declarationSet(compiled))).toEqual([]);
  });

  test("an imported type the file mints an import for", async () => {
    const compiled = project([
      main("import Dictionary\nexport constraint Lookup<a> =\n    find(x: a, d: Dictionary) -> Int\n"),
      ["/Dictionary.hex", "module Dictionary\n\nexport record Dictionary = {n: Int}\n"],
    ]);
    const text = emitted(compiled).declarations.text;
    expect(text.startsWith(
      "import type { Dictionary } from \"./Dictionary.js\";\ntype Dictionary_1 = Dictionary;\n",
    )).toBe(true);
    expect(text).toContain("    readonly find: (x: a, d: Dictionary_1) => number;\n");
    expect(await typeScriptErrors(declarationSet(compiled))).toEqual([]);
  });

  test("a qualified spelling and a base constraint named `Dictionary` need no alias", async () => {
    const compiled = project([
      main([
        "import Words",
        "export constraint Dictionary<a> =",
        "    look(x: a) -> Int",
        "export constraint Lookup<a: Dictionary> =",
        "    find(x: a, d: Words.Dictionary) -> Int",
        "",
      ].join("\n")),
      ["/Words.hex", "module Words\n\nexport record Dictionary = {n: Int}\n"],
    ]);
    const text = emitted(compiled).declarations.text;
    expect(text).not.toContain("Dictionary_1");
    expect(text).toContain("    readonly Dictionary: Dictionary.Dictionary<a>;\n");
    expect(text).toContain("    readonly find: (x: a, d: Words.Dictionary) => number;\n");
    expect(await typeScriptErrors(declarationSet(compiled))).toEqual([]);
  });
});

describe("a constraint over a base that publishes no interface publishes none", () => {
  test("a private base, and a base over a private base", async () => {
    const compiled = project([main([
      "constraint Hidden<a> =",
      "    h(x: a) -> Int",
      "export constraint Loud<a: Hidden> =",
      "    shout(x: a) -> String",
      "export constraint Louder<a: Loud> =",
      "    yell(x: a) -> String",
      "export constraint Fine<a> =",
      "    ok(x: a) -> Int",
      "",
    ].join("\n"))]);
    const text = emitted(compiled).declarations.text;
    expect(text).not.toContain("Hidden");
    expect(text).not.toContain("Loud");
    expect(text).toContain("export declare namespace Fine {");
    expect(await typeScriptErrors(declarationSet(compiled))).toEqual([]);
  });

  test("across modules: a base whose own base is private in its home", async () => {
    const compiled = project([
      main([
        "import Lib",
        "export constraint Top<a: Lib.Mid> =",
        "    top(x: a) -> Int",
        "export constraint Ok<a: Lib.Base> =",
        "    ok(x: a) -> Int",
        "",
      ].join("\n")),
      ["/Lib.hex", [
        "module Lib",
        "",
        "constraint Hidden<a> =",
        "    h(x: a) -> Int",
        "export constraint Base<a> =",
        "    b(x: a) -> Int",
        "export constraint Mid<a: Hidden> =",
        "    mid(x: a) -> Int",
        "",
      ].join("\n")],
    ]);
    const text = emitted(compiled).declarations.text;
    expect(text).not.toContain("Top");
    expect(text).not.toContain("Mid");
    expect(text).toContain("    readonly Base: Base.Dictionary<a>;\n");
    const lib = emitted(compiled, "/Lib.hex").declarations.text;
    expect(lib).toContain("export declare namespace Base {");
    expect(lib).not.toContain("Mid");
    expect(await typeScriptErrors(declarationSet(compiled))).toEqual([]);
  });
});

describe("one home, one binding (#886 review)", () => {
  test("a home's type and constraint spelled alike are one import", async () => {
    const compiled = project([
      main([
        "import Describe",
        "export constraint Loud<a: Describe.Describe> =",
        "    shout(x: a, d: Describe) -> String",
        "",
      ].join("\n")),
      ["/Describe.hex", [
        "module Describe",
        "",
        "export record Describe = {n: Int}",
        "export constraint Describe<a> =",
        "    describe(x: a) -> String",
        "",
      ].join("\n")],
    ]);
    const text = emitted(compiled).declarations.text;
    expect(text.split("\n").filter((line) => line.startsWith("import "))).toEqual([
      "import type { Describe } from \"./Describe.js\";",
    ]);
    expect(text).toContain("    readonly Describe: Describe.Dictionary<a>;\n");
    expect(text).toContain("    readonly shout: (x: a, d: Describe) => string;\n");
    expect(await typeScriptErrors(declarationSet(compiled))).toEqual([]);
  });
});

describe("what publishes nothing", () => {
  test("a constraint declaring an implied type publishes no interface (D3), silently", () => {
    const compiled = project([main([
      "export constraint Parts<c> =",
      "    type Part",
      "    parts(x: c) -> Vector(Part)",
      "export record Box = {n: Int}",
      "honor Parts<Box> =",
      "    type Part = Int",
      "    parts(b) = [b.n]",
      "",
    ].join("\n"))]);
    expect(emitted(compiled).declarations.text).toBe(
      "export type Box = { n: number };\n" +
        "export declare const Box: (record: { n: number }) => Box;\n",
    );
  });

  test("an unexported constraint publishes nothing", () => {
    expect(emitted(project([main([
      "constraint Hidden<a> =",
      "    hidden(x: a) -> Int",
      "honor Hidden<Int> =",
      "    hidden(x) = x",
      "export let useHidden(n: Int): Int = hidden(n)",
      "",
    ].join("\n"))])).declarations.text).toBe("export declare const useHidden: (n: number) => number;\n");
  });
});

describe("the standard library's constraints go through the same emitter", () => {
  const compiled = project([main([
    "import Signed",
    "import Hash",
    "import Eq",
    "import Frac",
    "import Real",
    "import Concat",
    "import Bitwise",
    "import FromDec",
    "import Iterable",
    "import FromBigInt",
    "export let a<t: Signed>(x: t): t = Signed.negate(x)",
    "export let b<t: Show>(x: t): String = show(x)",
    "export let c<t: Hash>(x: t): Int = Hash.hash(x)",
    "export let d<t: Frac>(x: t): t = x",
    "export let e<t: Real>(x: t): t = x",
    "export let f<t: Concat>(x: t): t = x",
    "export let g<t: Bitwise>(x: t): t = x",
    "export let h<t: FromDec>(x: t): t = x",
    "export let i<t: Pow>(x: t): t = x",
    "export let j<t: Integral>(x: t): t = x",
    "export let k<t: FromBigInt>(x: t): t = x",
    "export let l<t: Eq>(x: t): Bool = Eq.equals(x, x)",
    "",
  ].join("\n"))]);

  test("`Eq`, `Ord` (a base from another module), `Num` and `Signed`", () => {
    const text = (name: string) => emitted(compiled, `/Hex/${name}.hex`).declarations.text;
    expect(text("Eq").startsWith("declare const eqDictionaryBrand: unique symbol;\n")).toBe(true);
    expect(text("Eq")).toContain(
      "export declare namespace Eq {\n  interface Dictionary<a> {\n    readonly [eqDictionaryBrand]: a;\n",
    );
    expect(interfaceKeys(text("Eq"), "Eq")).toEqual(["equals", "notEquals"]);
    expect(text("Ord")).toContain("import type { Eq } from \"./Eq.js\";\n");
    expect(text("Ord")).toContain("    readonly Eq: Eq.Dictionary<a>;\n");
    expect(interfaceKeys(text("Ord"), "Ord")).toEqual(["Eq", "compare", "max", "min"]);
    expect(interfaceKeys(text("Num"), "Num")).toEqual(["add", "multiply", "fromNat"]);
    expect(text("Signed")).toContain("import type { Num } from \"./Num.js\";\n");
    expect(interfaceKeys(text("Signed"), "Signed")).toEqual(["Num", "subtract", "negate", "fromInt"]);
    // `Iterable` declares an implied type, so it publishes nothing (D3).
    expect(text("Iterable")).not.toContain("Dictionary");
  });

  test("the whole emitted set, every constraint module included, is TypeScript", async () => {
    expect(await typeScriptErrors(declarationSet(compiled))).toEqual([]);
  });
});

describe("a member header's written tail is refused once (#886)", () => {
  test("`...q` written in a parameter and the result is one mistake", () => {
    const compiled = compileProject([new Source.File(Source.fileId(0), "/main.hex", [
      "module Main",
      "",
      "export constraint C<a> =",
      "    m(x: a, r: {n: Int, ...q}) -> {n: Int, ...q}",
      "    k(x: a, r: {n: Int, ...q}, s: {k: Int, ...p}) -> {n: Int, ...q}",
      "",
    ].join("\n"))]);
    const messages = compiled.diagnostics.map(({ message }) => message);
    // One report for `m`'s tail, and one for each of `k`'s two tails.
    expect(messages).toHaveLength(3);
    expect(messages.every((message) => message.startsWith("this record may have more fields"))).toBe(true);
  });
});
