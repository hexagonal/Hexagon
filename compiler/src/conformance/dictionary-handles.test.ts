import { describe, expect, test } from "vitest";

import { compileProject, Source } from "../index";
import { runProject } from "../support/test-project.js";
import { typeScriptErrors } from "../support/typescript-check.js";

/**
 * Conformance for a ground instance's **public handle** (FFI Part 9 §3, §5,
 * §12; #886 stage 2, #1444).
 *
 * A ground instance — no type parameters, written or derived — whose
 * constraint publishes a dictionary interface, whose head is a fundamental
 * type or one exported from its home, and whose every base instance has a
 * handle by the same rule, publishes its dictionary under the constraint's
 * name lowered and the head's bare name (`describeBox`, `numInt`), from the
 * module the instance is written in and no other. The `.js` gains an alias
 * export of the existing dictionary, frozen at its definition; the `.d.ts`
 * declares it at `C.Dictionary<Head>`. Withheld until #992: a constraint whose
 * member names `Seq`, `Array`, `JsMap` or `JsSet`.
 */

type Files = readonly (readonly [string, string])[];

function compile(files: Files) {
  return compileProject(
    files.map(([path, text], index) => new Source.File(Source.fileId(index), path, text)),
  );
}

/** One compiled project, with its diagnostics asserted empty. */
function project(files: Files) {
  const compiled = compile(files);
  expect(compiled.diagnostics.map(({ message }) => message)).toEqual([]);
  return compiled;
}

function emitted(compiled: ReturnType<typeof compile>, path = "/main.hex") {
  const module = compiled.modules.find(({ source }) => source.path === path);
  if (module === undefined) throw new Error(`${path} was not emitted`);
  return module;
}

/** Every emitted module's declarations, plus `hex.d.ts` where one was emitted. */
function declarationSet(compiled: ReturnType<typeof compile>): Record<string, string> {
  const files: Record<string, string> = {};
  for (const module of compiled.modules) {
    files[module.path.replace(/^\//u, "").replace(/\.hex$/u, ".d.ts")] = module.declarations.text;
  }
  if (compiled.runtimeDeclarations !== undefined) {
    files["hex.d.ts"] = compiled.runtimeDeclarations.text;
  }
  return files;
}

function main(lines: readonly string[]): readonly [string, string] {
  return ["/main.hex", ["module Main", "", ...lines].join("\n")];
}

/** The handles a module's `.js` exports, in order. */
function jsHandles(javascript: string): readonly string[] {
  return [...javascript.matchAll(/^export \{ __[A-Z][A-Za-z0-9]*_[A-Za-z0-9_]+ as ([a-z][A-Za-z0-9_]*) \};$/gmu)]
    .map((match) => match[1]!);
}

/** The handles a module's `.d.ts` declares, in order. */
function dtsHandles(declarations: string): readonly string[] {
  return [...declarations.matchAll(/^export declare const ([a-z][A-Za-z0-9_]*): [A-Za-z0-9_]+\.Dictionary<.*>;$/gmu)]
    .map((match) => match[1]!);
}

const SHAPES: readonly [string, string] = ["/Shapes.hex", [
  "module Shapes",
  "export constraint Describe<a> =",
  "    describe(x: a) -> String",
  "export record Box derives (Eq) = {n: Int}",
  "honor Describe<Box> =",
  "    describe(b) = \"box\"",
  "export let label<a: Describe, b: Show>(x: a, y: b): String = describe(x) ++ show(y)",
  "export let total<a: Num>(x: a, y: a): a = x + y",
  "export let same<a: Eq>(x: a, y: a): Bool = x == y",
].join("\n")];

describe("the worked example (stage 2 plan §2)", () => {
  const compiled = project([SHAPES]);
  const shapes = emitted(compiled, "/Shapes.hex");

  test("the dictionaries that gain a handle are frozen at their definition", () => {
    const definitions = shapes.javascript.text.split("\n").filter((line) =>
      /^const __(Eq|Describe)_Box = /u.test(line)
    );
    expect(definitions).toEqual([
      "const __Eq_Box = Object.freeze({ equals: __Eq_Box_equals, notEquals: __Eq_Box_notEquals });",
      "const __Describe_Box = Object.freeze({ describe: __Describe_Box_describe });",
    ]);
  });

  test("each handle is an alias export beside the linkage export", () => {
    const exports = shapes.javascript.text.split("\n").filter((line) => line.startsWith("export "));
    expect(exports.slice(0, 9)).toEqual([
      "export { describe as __describe };",
      "export { Box };",
      "export { __Eq_Box };",
      "export { __Eq_Box as eqBox };",
      "export { __Eq_Box_equals };",
      "export { __Eq_Box_notEquals };",
      "export { __Describe_Box };",
      "export { __Describe_Box as describeBox };",
      "export { __Describe_Box_describe };",
    ]);
  });

  test("the `.d.ts` declares each handle at its constraint's interface", () => {
    expect(shapes.declarations.text).toBe([
      "import type { Eq } from \"./Hex/Eq.js\";",
      "declare const describeDictionaryBrand: unique symbol;",
      "export declare namespace Describe {",
      "  interface Dictionary<a> {",
      "    readonly [describeDictionaryBrand]: a;",
      "    readonly describe: (x: a) => string;",
      "  }",
      "}",
      "export type Box = { n: number };",
      "export declare const Box: (record: { n: number }) => Box;",
      "export declare const eqBox: Eq.Dictionary<Box>;",
      "export declare const describeBox: Describe.Dictionary<Box>;",
      "export declare function totalNat(x: number, y: number): number;",
      "export declare function totalInt(x: number, y: number): number;",
      "export declare function totalFloat(x: number, y: number): number;",
      "export declare function totalBigInt(x: bigint, y: bigint): bigint;",
      "export declare function sameNat(x: number, y: number): boolean;",
      "export declare function sameInt(x: number, y: number): boolean;",
      "export declare function sameFloat(x: number, y: number): boolean;",
      "export declare function sameBigInt(x: bigint, y: bigint): boolean;",
      "export declare function sameBool(x: boolean, y: boolean): boolean;",
      "export declare function sameString(x: string, y: string): boolean;",
      "export declare function sameUnit(x: undefined, y: undefined): boolean;",
      "",
    ].join("\n"));
    expect(shapes.declarations.unpublishedHandles).toEqual([]);
  });
});

describe("TypeScript reads a handle at its interface", () => {
  const compiled = project([SHAPES, main([
    "import Shapes",
    "import Int",
    "export let use(b: Shapes.Box): String = Shapes.describe(b)",
  ])]);
  const header = [
    "import type { Describe, Box } from \"./Shapes.js\";",
    "import { describeBox, eqBox } from \"./Shapes.js\";",
    "import { numInt } from \"./Hex/Int.js\";",
    "import type { Num } from \"./Hex/Num.js\";",
  ];

  test("a handle is a value of its interface, and evidence a generic signature accepts", async () => {
    const consumer = [
      ...header,
      "const d: Describe.Dictionary<Box> = describeBox;",
      "export const s: string = d.describe({ n: 1 });",
      "function plus<a>(x: a, y: a, numA: Num.Dictionary<a>): a { return numA.add(x, y); }",
      "export const n: number = plus(1, 2, numInt);",
      "export const e: boolean = eqBox.equals({ n: 1 }, { n: 1 });",
    ].join("\n");
    expect(await typeScriptErrors({ ...declarationSet(compiled), "consumer.ts": consumer })).toEqual([]);
  });

  test("another constraint's handle is not evidence for this one", async () => {
    const consumer = [...header, "export const d: Describe.Dictionary<Box> = eqBox;"].join("\n");
    const errors = await typeScriptErrors({ ...declarationSet(compiled), "consumer.ts": consumer });
    expect(errors.length).toBeGreaterThan(0);
    expect(errors.every((error) => error.startsWith("consumer.ts"))).toBe(true);
  });

  test("a handle's members are read-only", async () => {
    const consumer = [...header, "describeBox.describe = () => \"x\";"].join("\n");
    const errors = await typeScriptErrors({ ...declarationSet(compiled), "consumer.ts": consumer });
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain("TS2540");
  });
});

describe("run time", () => {
  test("a handle is the instance's dictionary, frozen", async () => {
    const exports = await runProject([SHAPES], { entry: "Shapes" });
    const describeBox = exports["describeBox"] as { describe: (box: unknown) => string };
    const Box = exports["Box"] as (record: { n: number }) => unknown;
    expect(describeBox.describe(Box({ n: 1 }))).toBe("box");
    expect(describeBox).toBe(exports["__Describe_Box"]);
    expect(Object.isFrozen(describeBox)).toBe(true);
    expect(Object.isFrozen(exports["eqBox"])).toBe(true);
    expect(() => {
      (describeBox as { describe: unknown }).describe = () => "x";
    }).toThrow(TypeError);
  });

  test("a base slot holds the base instance's own handle", async () => {
    const exports = await runProject([main([
      "export record P derives (Eq, Ord, Hash, Show) = {n: Int}",
    ])]);
    expect((exports["ordP"] as { Eq: unknown }).Eq).toBe(exports["eqP"]);
    expect((exports["hashP"] as { Eq: unknown }).Eq).toBe(exports["eqP"]);
  });

  test("`Bool`'s `Ord` and `Hash` hold `eqBool` itself, not a copy", async () => {
    const files = [main(["import Bool", "export let yes(x: Bool): Bool = x == True"])];
    const bool = emitted(project(files), "/Hex/Bool.hex");
    expect(bool.javascript.text).toContain(
      "const __Ord_Bool = Object.freeze({ Eq: __Eq_Bool, compare: __Ord_Bool_compare",
    );
    expect(bool.javascript.text).toContain(
      "const __Hash_Bool = Object.freeze({ Eq: __Eq_Bool, hash: __Hash_Bool_hash });",
    );
    const exports = await runProject(files, { entry: "Hex.Bool" });
    expect((exports["ordBool"] as { Eq: unknown }).Eq).toBe(exports["eqBool"]);
    expect((exports["hashBool"] as { Eq: unknown }).Eq).toBe(exports["eqBool"]);
    expect(Object.isFrozen(exports["eqBool"])).toBe(true);
  });

  test("a module that imports another's instance exports no handle for it", async () => {
    const files: Files = [
      ["/Lib.hex", [
        "module Lib",
        "export constraint Describe<a> =",
        "    describe(x: a) -> String",
        "export record Box = {n: Int}",
        "honor Describe<Box> =",
        "    describe(b) = \"box\"",
      ].join("\n")],
      main([
        "import Lib",
        "export let use(b: Lib.Box): String = Lib.describe(b)",
      ]),
    ];
    const compiled = project(files);
    expect(jsHandles(emitted(compiled, "/Lib.hex").javascript.text)).toEqual(["describeBox"]);
    const importer = emitted(compiled);
    expect(importer.javascript.text).toContain("export { __Describe_Box };");
    expect(jsHandles(importer.javascript.text)).toEqual([]);
    expect(dtsHandles(importer.declarations.text)).toEqual([]);
    const exports = await runProject(files);
    expect("describeBox" in exports).toBe(false);
    expect(exports["use"] as (box: unknown) => string).toBeDefined();
  });

  test("Hexagon code runs unchanged over frozen dictionaries", async () => {
    const exports = await runProject([main([
      "export record P derives (Eq, Ord, Hash, Show) = {n: Int}",
      "export constraint Describe<a> =",
      "    describe(x: a) -> String",
      "    twice(x: a) -> String = describe(x) ++ describe(x)",
      "honor Describe<P> =",
      "    describe(p) = \"p\" ++ show(p.n)",
      "export let sorted(): String = show(Vector.sort([P({n = 2}), P({n = 1})]))",
      "export let largest(): String = show(Vector.max([P({n = 2}), P({n = 5})]))",
      "export let flags(): String = show(Vector.sort([True, False, True]))",
      "export let distinct(): Int = Set.size(Set.add(Set.add(Set.add(Set.empty, P({n = 1})), P({n = 1})), P({n = 2})))",
      "export let keyed(): Int = Set.size(Set.add(Set.add(Set.empty, True), True))",
      "export let maybe(): String = show(Some(P({n = 3})))",
      "export let equal(): Bool = Some(P({n = 1})) == Some(P({n = 1}))",
      "export let twiceP(): String = twice(P({n = 4}))",
    ])]);
    const call = (name: string) => (exports[name] as () => unknown)();
    expect(call("sorted")).toBe("[{n = 1}, {n = 2}]");
    expect(call("largest")).toBe("Some({n = 5})");
    expect(call("flags")).toBe("[False, True, True]");
    expect(call("distinct")).toBe(2);
    expect(call("keyed")).toBe(1);
    expect(call("maybe")).toBe("Some({n = 3})");
    expect(call("equal")).toBe(true);
    expect(call("twiceP")).toBe("p4p4");
    expect(exports["describeP"]).toBeTypeOf("object");
    expect(Object.isFrozen(exports["describeP"])).toBe(true);
  });
});

describe("which instances publish", () => {
  test("derived instances publish, written or derived alike", () => {
    const module = emitted(project([main([
      "export record P derives (Eq, Ord, Hash, Show) = {n: Int}",
      "export union Color derives (Eq, Show) = | Red | Green",
    ])]));
    const handles = ["eqP", "ordP", "hashP", "showP", "eqColor", "showColor"];
    expect([...jsHandles(module.javascript.text)].sort()).toEqual([...handles].sort());
    expect([...dtsHandles(module.declarations.text)].sort()).toEqual([...handles].sort());
  });

  test("an opaque exported head publishes; a private head does not", () => {
    const module = emitted(project([main([
      "export constraint Describe<a> =",
      "    describe(x: a) -> String",
      "opaque record Token = {n: Int}",
      "record Hidden = {n: Int}",
      "honor Describe<Token> =",
      "    describe(t) = \"token\"",
      "honor Describe<Hidden> =",
      "    describe(h) = \"hidden\"",
      "export let token(): Token = Token({n = 1})",
      "export let hidden(): String = describe(Hidden({n = 1}))",
    ])]));
    expect(jsHandles(module.javascript.text)).toEqual(["describeToken"]);
    expect(module.declarations.text).toContain("export declare const describeToken: Describe.Dictionary<Token>;");
    expect(module.javascript.text).toContain("const __Describe_Hidden = { describe: __Describe_Hidden_describe };");
    expect(module.declarations.unpublishedHandles).toEqual([]);
  });

  test("a sealed constraint publishes no handle, and says nothing", () => {
    const module = emitted(project([main([
      "constraint Base<a> =",
      "    base(x: a) -> String",
      "export constraint Sealed<a: Base> =",
      "    sealed(x: a) -> String",
      "export record Box = {n: Int}",
      "honor Base<Box> =",
      "    base(b) = \"b\"",
      "honor Sealed<Box> =",
      "    sealed(b) = \"s\"",
    ])]));
    expect(jsHandles(module.javascript.text)).toEqual([]);
    expect(dtsHandles(module.declarations.text)).toEqual([]);
    expect(module.javascript.text).not.toContain("Object.freeze");
    expect(module.declarations.unpublishedHandles).toEqual([]);
  });

  test("a constraint with an implied type publishes no handle", () => {
    const module = emitted(project([main([
      "export constraint Container<c> =",
      "    type Item",
      "    first(x: c) -> Item",
      "export record Box = {n: Int}",
      "honor Container<Box> =",
      "    type Item = Int",
      "    first(b) = b.n",
    ])]));
    expect(jsHandles(module.javascript.text)).toEqual([]);
    expect(dtsHandles(module.declarations.text)).toEqual([]);
  });

  test("a parameterized instance publishes nothing and keeps its emission", () => {
    const module = emitted(project([main([
      "export constraint Describe<a> =",
      "    describe(x: a) -> String",
      "export record Bag(a) = {x: a}",
      "honor<a: Describe> Describe<Bag(a)> =",
      "    describe(b) = \"bag\"",
      "honor Describe<Int> =",
      "    describe(n) = \"int\"",
    ])]));
    expect(jsHandles(module.javascript.text)).toEqual(["describeInt"]);
    expect(module.javascript.text).toContain("const __Describe_Bag = __Describe_a => {");
    expect(module.javascript.text).toContain("  const __instance = { describe: b => \"bag\" };");
    expect(module.declarations.text).toContain("export declare const describeInt: Describe.Dictionary<number>;");
  });

  test("withheld until #992: a member naming `Seq`, `Array`, `JsMap` or `JsSet`, and what extends it", () => {
    const module = emitted(project([main([
      "export constraint Rows<a> =",
      "    rows(x: a, r: Array(Int)) -> Int",
      "export constraint MoreRows<a: Rows> =",
      "    more(x: a) -> Int",
      "export constraint Parts<a> =",
      "    parts(x: a) -> Seq(Int)",
      "export constraint Keys<a> =",
      "    keys(x: a) -> Option(JsMap(String, Int))",
      "export constraint Plain<a> =",
      "    plain(x: a) -> Int",
      "export record Box = {n: Int}",
      "honor Rows<Box> =",
      "    rows(b, r) = b.n",
      "honor MoreRows<Box> =",
      "    more(b) = 1",
      "honor Parts<Box> =",
      "    parts(b) = Seq.empty",
      "honor Keys<Box> =",
      "    keys(b) = None",
      "honor Plain<Box> =",
      "    plain(b) = b.n",
    ])]));
    expect(jsHandles(module.javascript.text)).toEqual(["plainBox"]);
    expect(dtsHandles(module.declarations.text)).toEqual(["plainBox"]);
    expect(module.declarations.unpublishedHandles).toEqual([
      { name: "rowsBox", instance: "Rows<Box>", reason: "withheld", cause: "Rows" },
      // Withheld through its base, and the record says which constraint is the cause.
      { name: "moreRowsBox", instance: "MoreRows<Box>", reason: "withheld", cause: "Rows" },
      { name: "partsBox", instance: "Parts<Box>", reason: "withheld", cause: "Parts" },
      { name: "keysBox", instance: "Keys<Box>", reason: "withheld", cause: "Keys" },
    ]);
  });

  test("an instance whose base instance has no handle publishes none, and says why", () => {
    const module = emitted(project([main([
      "export constraint Tag<a> =",
      "    tag(x: a) -> String",
      "export constraint TagInt<a> =",
      "    tagInt(x: a) -> String",
      "export constraint Loud<a: Tag> =",
      "    shout(x: a) -> String",
      "export record IntBox = {n: Int}",
      "export record Box = {n: Int}",
      "honor Tag<IntBox> =",
      "    tag(b) = \"a\"",
      "honor TagInt<Box> =",
      "    tagInt(b) = \"b\"",
      "honor Loud<IntBox> =",
      "    shout(b) = \"A\"",
    ])]));
    expect(jsHandles(module.javascript.text)).toEqual([]);
    expect(dtsHandles(module.declarations.text)).toEqual([]);
    expect(module.declarations.unpublishedHandles).toEqual([
      { name: "tagIntBox", instance: "Tag<IntBox>", reason: "tie", with: ["TagInt<Box>"] },
      { name: "tagIntBox", instance: "TagInt<Box>", reason: "tie", with: ["Tag<IntBox>"] },
      { name: "loudIntBox", instance: "Loud<IntBox>", reason: "base", with: ["Tag<IntBox>"] },
    ]);
  });

  test("an instance written apart from its constraint is exported from the instance's module only", async () => {
    const files: Files = [
      ["/Describing.hex", [
        "module Describing",
        "export constraint Describe<a> =",
        "    describe(x: a) -> String",
        "export let both<a: Describe>(x: a, y: a): String = describe(x) ++ describe(y)",
      ].join("\n")],
      main([
        "import Describing",
        "export record Box = {n: Int}",
        "honor Describing.Describe<Box> =",
        "    describe(b) = \"box\"",
        "export let use(b: Box): String = Describing.both(b, b)",
      ]),
    ];
    const compiled = project(files);
    expect(jsHandles(emitted(compiled, "/Describing.hex").javascript.text)).toEqual([]);
    const home = emitted(compiled);
    expect(jsHandles(home.javascript.text)).toEqual(["describeBox"]);
    expect(home.declarations.text).toContain("export declare const describeBox: Describe.Dictionary<Box>;");
    expect(home.declarations.text).toContain("import type { Describe } from \"./Describing.js\";");
    expect(await typeScriptErrors(declarationSet(compiled))).toEqual([]);
    const exports = await runProject(files);
    expect((exports["describeBox"] as { describe: (b: unknown) => string }).describe({ n: 1 })).toBe("box");
  });

  test("an instance written apart from its type is exported from the instance's module only", async () => {
    const files: Files = [
      ["/Types.hex", ["module Types", "export record Box = {n: Int}"].join("\n")],
      ["/Describing.hex", [
        "module Describing",
        "import Types",
        "export constraint Describe<a> =",
        "    describe(x: a) -> String",
        "honor Describe<Types.Box> =",
        "    describe(b) = \"box\"",
      ].join("\n")],
      main([
        "import Describing",
        "import Types",
        "export let use(b: Types.Box): String = Describing.describe(b)",
      ]),
    ];
    const compiled = project(files);
    expect(jsHandles(emitted(compiled, "/Types.hex").javascript.text)).toEqual([]);
    expect(jsHandles(emitted(compiled).javascript.text)).toEqual([]);
    const home = emitted(compiled, "/Describing.hex");
    expect(jsHandles(home.javascript.text)).toEqual(["describeBox"]);
    expect(home.declarations.text).toContain("export declare const describeBox: Describe.Dictionary<Box>;");
    expect(home.declarations.text).toContain("import type { Box } from \"./Types.js\";");
    expect(await typeScriptErrors(declarationSet(compiled))).toEqual([]);
    const exports = await runProject(files, { entry: "Describing" });
    expect((exports["describeBox"] as { describe: (b: unknown) => string }).describe({ n: 1 })).toBe("box");
  });
});

describe("a base slot that holds no public handle is reported (FFI Part 9 §5)", () => {
  test("a base answered by the compiler-built `Bool` evidence: no handle, a `base` record", async () => {
    const files = [main([
      "export constraint Pretty<a: Show> =",
      "    pretty(x: a) -> String",
      "honor Pretty<Bool> =",
      "    pretty(b) = \"p\"",
      "export constraint Keyed<a: Ord> =",
      "    key(x: a) -> String",
      "honor Keyed<Bool> =",
      "    key(b) = \"k\"",
      "let pr<t: Pretty>(x: t): String = show(x) ++ pretty(x)",
      "export let shown(): String = pr(True)",
    ])];
    const module = emitted(project(files));
    expect(jsHandles(module.javascript.text)).toEqual([]);
    expect(dtsHandles(module.declarations.text)).toEqual([]);
    expect(module.javascript.text).not.toContain("Object.freeze");
    // No new run-time import: the slot keeps the literal the compiler builds.
    expect(module.javascript.text).not.toContain("./Hex/Bool.js");
    expect(module.declarations.unpublishedHandles).toEqual([
      { name: "prettyBool", instance: "Pretty<Bool>", reason: "base", with: ["Show<Bool>"], builtIn: true },
      { name: "keyedBool", instance: "Keyed<Bool>", reason: "base", with: ["Ord<Bool>"], builtIn: true },
    ]);
    const exports = await runProject(files);
    expect((exports["shown"] as () => string)()).toBe("Truep");
  });

  test("a base instance that lost its handle in another module: a `base` record naming its module", () => {
    const module = emitted(project([
      ["/A.hex", ["module A", "export record Box = {n: Int}"].join("\n")],
      ["/B.hex", ["module B", "export record Box = {n: Int}"].join("\n")],
      ["/Lib.hex", [
        "module Lib",
        "import A",
        "import B",
        "export constraint Describe<a> =",
        "    describe(x: a) -> String",
        "honor Describe<A.Box> =",
        "    describe(b) = \"a\"",
        "honor Describe<B.Box> =",
        "    describe(b) = \"b\"",
      ].join("\n")],
      main([
        "import A",
        "import Lib",
        "export constraint Loud<a: Lib.Describe> =",
        "    shout(x: a) -> String",
        "honor Loud<A.Box> =",
        "    shout(b) = \"A\"",
      ]),
    ]));
    expect(jsHandles(module.javascript.text)).toEqual([]);
    expect(module.declarations.unpublishedHandles).toEqual([
      { name: "loudBox", instance: "Loud<A.Box>", reason: "base", with: ["Describe<A.Box>"], module: "Lib" },
    ]);
  });

  test("a base instance with a handle in another module is the very object the slot holds", async () => {
    const files: Files = [
      ["/Lib.hex", [
        "module Lib",
        "export constraint Describe<a> =",
        "    describe(x: a) -> String",
        "export record Box = {n: Int}",
        "honor Describe<Box> =",
        "    describe(b) = \"box\"",
      ].join("\n")],
      main([
        "import Lib",
        "export constraint Loud<a: Lib.Describe> =",
        "    shout(x: a) -> String",
        "honor Loud<Lib.Box> =",
        "    shout(b) = \"BOX\"",
        "export let use(b: Lib.Box): String = shout(b) ++ Lib.describe(b)",
      ]),
    ];
    const compiled = project(files);
    const home = emitted(compiled);
    expect(jsHandles(home.javascript.text)).toEqual(["loudBox"]);
    expect(home.declarations.text).toContain("export declare const loudBox: Loud.Dictionary<Lib.Box>;");
    expect(home.declarations.unpublishedHandles).toEqual([]);
    expect(await typeScriptErrors(declarationSet(compiled))).toEqual([]);
    // One run, one module graph: `Main` re-exports the dictionary it imported
    // from `Lib` as linkage, which is the object `Lib` publishes as `describeBox`.
    const exports = await runProject(files);
    const slot = (exports["loudBox"] as { Describe: unknown }).Describe;
    expect(slot).toBe(exports["__Describe_Box"]);
    expect(Object.isFrozen(slot)).toBe(true);
    expect(Object.isFrozen(exports["loudBox"])).toBe(true);
    expect(home.javascript.text).toContain("const __Loud_Box = Object.freeze({ Describe: __Describe_Box,");
    expect(emitted(compiled, "/Lib.hex").javascript.text)
      .toContain("export { __Describe_Box as describeBox };");
  });
});

describe("collisions (FFI Part 9 §12)", () => {
  test("a handle named as an explicit export is a hard error naming both and the rename", () => {
    const compiled = compile([main([
      "export constraint Describe<a> =",
      "    describe(x: a) -> String",
      "export record Box = {n: Int}",
      "honor Describe<Box> =",
      "    describe(b) = \"box\"",
      "export let describeBox: Int = 1",
    ])]);
    const reports = compiled.diagnostics.map(({ severity, message, labels }) => ({
      severity,
      message,
      labels: labels?.map(({ message: label }) => label),
    }));
    expect(reports).toEqual([{
      severity: "error",
      message: "the public handle `describeBox` of instance `Describe<Box>` conflicts with exported " +
        "`describeBox`; rename `describeBox`",
      labels: ["`describeBox` is exported here"],
    }]);
    expect(jsHandles(emitted(compiled).javascript.text)).toEqual([]);
  });

  test("a handle named as a generated specialization is a hard error naming both and the rename", () => {
    const compiled = compile([main([
      "export constraint Area<a> =",
      "    size(x: a) -> Int",
      "honor Area<Int> =",
      "    size(n) = n",
      "export let area<a: Area>(x: a): Int = size(x)",
    ])]);
    expect(compiled.diagnostics.map(({ severity, message }) => ({ severity, message }))).toEqual([{
      severity: "error",
      message: "the public handle `areaInt` of instance `Area<Int>` conflicts with the specialization " +
        "`areaInt` generated from `area`; rename `area`",
    }]);
    const module = emitted(compiled);
    expect(jsHandles(module.javascript.text)).toEqual([]);
    expect(module.javascript.text).toContain("function areaInt(");
  });

  test("a handle named as the generated exception guard names the parties the author can rename", () => {
    const compiled = compile([main([
      "export constraint Is<a> =",
      "    check(x: a) -> Bool",
      "export record HexError = {n: Int}",
      "honor Is<HexError> =",
      "    check(e) = True",
      "export exception Oops(n: Int)",
    ])]);
    expect(compiled.diagnostics.map(({ severity, message, labels }) => ({
      severity,
      message,
      labels: labels?.map(({ message: label }) => label),
    }))).toEqual([{
      severity: "error",
      message: "the public handle `isHexError` of instance `Is<HexError>` conflicts with the guard " +
        "`isHexError` that exporting an exception generates; rename `Is` or `HexError`",
      labels: ["`isHexError` is generated from this declaration"],
    }]);
  });

  /**
   * An `extern enum`'s conversion is named after the enum, so where the enum
   * is the instance's head, renaming it renames the conversion and the handle
   * together: only the constraint separates the two names.
   */
  describe("a handle named as an `extern enum`'s generated conversion", () => {
    const messages = (files: Files) =>
      compile(files).diagnostics.map(({ severity, message }) => ({ severity, message }));

    test("offers the constraint alone, where this module declares it", () => {
      expect(messages([main([
        "export constraint FromJs<a> =",
        "    fromJs(x: a) -> Int",
        "export extern enum Mode = \"on\" as On | \"off\" as Off",
        "honor FromJs<Mode> =",
        "    fromJs(m) = 1",
      ])])).toEqual([{
        severity: "error",
        message: "the public handle `fromJsMode` of instance `FromJs<Mode>` conflicts with the conversion " +
          "`fromJsMode` that `extern enum Mode` generates; rename `FromJs`",
      }]);
    });

    test("the same for the `toJs` conversion", () => {
      expect(messages([main([
        "export constraint ToJs<a> =",
        "    toJs(x: a) -> Int",
        "export extern enum Mode = \"on\" as On | \"off\" as Off",
        "honor ToJs<Mode> =",
        "    toJs(m) = 1",
      ])])).toEqual([{
        severity: "error",
        message: "the public handle `toJsMode` of instance `ToJs<Mode>` conflicts with the conversion " +
          "`toJsMode` that `extern enum Mode` generates; rename `ToJs`",
      }]);
    });

    test("says plainly that no rename here separates them, where the constraint is another module's", () => {
      expect(messages([
        ["/Lib.hex", ["module Lib", "export constraint FromJs<a> =", "    fromJs(x: a) -> Int"].join("\n")],
        main([
          "import Lib",
          "export extern enum Mode = \"on\" as On | \"off\" as Off",
          "honor Lib.FromJs<Mode> =",
          "    fromJs(m) = 1",
        ]),
      ])).toEqual([{
        severity: "error",
        message: "the public handle `fromJsMode` of instance `FromJs<Mode>` conflicts with the conversion " +
          "`fromJsMode` that `extern enum Mode` generates; `FromJs` is declared in module `Lib`, and no " +
          "rename in this module separates the two names",
      }]);
    });

    test("following the advice compiles, and the handle publishes", () => {
      const module = emitted(project([main([
        "export constraint FromJsValue<a> =",
        "    fromJs(x: a) -> Int",
        "export extern enum Mode = \"on\" as On | \"off\" as Off",
        "honor FromJsValue<Mode> =",
        "    fromJs(m) = 1",
      ])]));
      expect(jsHandles(module.javascript.text)).toEqual(["fromJsValueMode"]);
      expect(module.javascript.text).toContain("export { fromJsMode };");
    });

    test("renaming the enum would not: the two names move together", () => {
      expect(messages([main([
        "export constraint FromJs<a> =",
        "    fromJs(x: a) -> Int",
        "export extern enum Mode2 = \"on\" as On | \"off\" as Off",
        "honor FromJs<Mode2> =",
        "    fromJs(m) = 1",
      ])]).map(({ message }) => message)).toEqual([
        "the public handle `fromJsMode2` of instance `FromJs<Mode2>` conflicts with the conversion " +
          "`fromJsMode2` that `extern enum Mode2` generates; rename `FromJs`",
      ]);
    });
  });

  test("two handles of one name with no local rename publish neither, and are reported", () => {
    const files: Files = [
      ["/A.hex", ["module A", "export record Box = {n: Int}"].join("\n")],
      ["/B.hex", ["module B", "export record Box = {n: Int}"].join("\n")],
      main([
        "import A",
        "import B",
        "export constraint Describe<a> =",
        "    describe(x: a) -> String",
        "honor Describe<A.Box> =",
        "    describe(b) = \"a\"",
        "honor Describe<B.Box> =",
        "    describe(b) = \"b\"",
      ]),
    ];
    const module = emitted(project(files));
    expect(jsHandles(module.javascript.text)).toEqual([]);
    expect(dtsHandles(module.declarations.text)).toEqual([]);
    expect(module.javascript.text).not.toContain("Object.freeze");
    expect(module.declarations.unpublishedHandles).toEqual([
      { name: "describeBox", instance: "Describe<A.Box>", reason: "tie", with: ["Describe<B.Box>"] },
      { name: "describeBox", instance: "Describe<B.Box>", reason: "tie", with: ["Describe<A.Box>"] },
    ]);
  });

  test("a handle beside a private binding of its name is no collision", async () => {
    const files = [main([
      "export constraint Describe<a> =",
      "    describe(x: a) -> String",
      "export record Box = {n: Int}",
      "honor Describe<Box> =",
      "    describe(b) = \"box\"",
      "let describeBox: Int = 7",
      "export let seven(): Int = describeBox",
    ])];
    const compiled = project(files);
    expect(jsHandles(emitted(compiled).javascript.text)).toEqual(["describeBox"]);
    expect(await typeScriptErrors(declarationSet(compiled))).toEqual([]);
    const exports = await runProject(files);
    expect((exports["seven"] as () => number)()).toBe(7);
    expect((exports["describeBox"] as { describe: (b: unknown) => string }).describe({ n: 1 })).toBe("box");
  });
});

describe("the standard library", () => {
  const STDLIB = [
    "Array", "BigInt", "Bitwise", "Bool", "Concat", "Debug", "Dec", "Eq", "Exn", "File", "Float",
    "Frac", "FromBigInt", "FromDec", "Hash", "Int", "Integral", "Iterable", "JsConversionReason",
    "JsError", "JsKind", "JsMap", "JsPathSegment", "JsSet", "JsValue", "Map", "Math", "Nat",
    "Nullable", "NullableCase", "Num", "Option", "Ord", "Ordering", "Pow", "Process", "Range",
    "Rat", "Real", "Regex", "Result", "Seq", "Set", "Show", "Sign", "Signed", "Stdio", "Stream",
    "String", "Vector",
  ];
  const compiled = project([main([...STDLIB.map((name) => `import ${name}`), "export let z(): Int = 1"])]);
  const byName = (name: string) => {
    const module = compiled.modules.find((candidate) => candidate.name === `Hex.${name}`);
    if (module === undefined) throw new Error(`Hex.${name} was not emitted`);
    return module;
  };

  test("every stdlib declaration file still type-checks together", async () => {
    expect(await typeScriptErrors(declarationSet(compiled))).toEqual([]);
  });

  test("each qualifying instance publishes its handle from its own module", () => {
    const expected: Record<string, readonly string[]> = {
      Int: ["numInt", "signedInt", "eqInt", "ordInt", "showInt", "powInt", "hashInt", "integralInt", "realInt", "bitwiseInt"],
      Bool: ["eqBool", "ordBool", "showBool", "hashBool"],
      String: ["eqString", "ordString", "showString", "concatString", "hashString"],
      Rat: ["eqRat", "hashRat", "ordRat", "showRat", "numRat", "signedRat", "fromBigIntRat", "fromDecRat", "fracRat", "powRat", "realRat"],
      BigInt: ["numBigInt", "signedBigInt", "fromBigIntBigInt", "eqBigInt", "ordBigInt", "showBigInt", "powBigInt", "hashBigInt", "realBigInt", "integralBigInt", "bitwiseBigInt"],
      Ordering: ["eqOrdering", "showOrdering"],
      FromDec: ["fromDecDec"],
    };
    for (const [name, handles] of Object.entries(expected)) {
      const module = byName(name);
      expect([...jsHandles(module.javascript.text)].sort(), name).toEqual([...handles].sort());
      expect([...dtsHandles(module.declarations.text)].sort(), name).toEqual([...handles].sort());
    }
    expect(byName("Int").declarations.text).toContain("export declare const numInt: Num.Dictionary<number>;");
    expect(byName("Rat").declarations.text).toContain("export declare const fromBigIntRat: FromBigInt.Dictionary<Rat>;");
  });

  test("no stdlib instance is withheld, tied or collided, and `Iterable` publishes none", () => {
    let total = 0;
    for (const module of compiled.modules) {
      expect(module.declarations.unpublishedHandles, module.name).toEqual([]);
      const handles = jsHandles(module.javascript.text);
      expect(dtsHandles(module.declarations.text), module.name).toEqual(handles);
      expect(handles.filter((handle) => handle.startsWith("iterable")), module.name).toEqual([]);
      total += handles.length;
    }
    expect(total).toBe(76);
  });

  test("every published stdlib dictionary's base slots hold named dictionaries", () => {
    for (const module of compiled.modules) {
      for (const line of module.javascript.text.split("\n")) {
        if (!line.includes("Object.freeze(")) continue;
        expect(line, module.name).not.toMatch(/: \(\{/u);
      }
    }
  });
});
