import { describe, expect, test } from "vitest";
import {
  AnalysisSession,
  menuTitle,
  refused,
  type RenamePlan,
  type RenameResult,
  type RenameSubject,
} from "./session.js";

/** Offset of the `nth` occurrence of `needle`, counting from one. */
function at(text: string, needle: string, nth = 1): number {
  let offset = -1;
  for (let found = 0; found < nth; found += 1) {
    offset = text.indexOf(needle, offset + 1);
    if (offset < 0) throw new Error(`no occurrence ${nth} of ${JSON.stringify(needle)}`);
  }
  return offset;
}

/** Renders locations as `path:text` against the session's own file texts. */
function show(
  texts: ReadonlyMap<string, string>,
  locations: readonly { path: string; span: { start: { offset: number }; end: { offset: number } } }[],
): readonly string[] {
  return locations.map((location) =>
    `${location.path}:${
      (texts.get(location.path) ?? "").slice(location.span.start.offset, location.span.end.offset)
    }`
  );
}

function sessionOf(files: Record<string, string>): {
  readonly session: AnalysisSession;
  readonly texts: ReadonlyMap<string, string>;
} {
  const session = new AnalysisSession();
  const texts = new Map(Object.entries(files));
  for (const [path, text] of texts) session.setFile(path, text);
  return { session, texts };
}

const HELPER = "module Helper\n\n" + [
  "export union Colour =",
  "    | Red",
  "    | Green",
  "",
  "export let brighten(colour: Colour): Colour = colour",
  "",
].join("\n");

const MAIN = "module Main\n\n" + [
  'import Helper',
  "",
  "let start: Helper.Colour = Helper.Red",
  "let finish: Helper.Colour = Helper.brighten(start)",
  "",
].join("\n");

describe("AnalysisSession", () => {
  test("reports diagnostics per file, and an entry for the clean ones", () => {
    const { session } = sessionOf({
      "/main.hex": "let broken: Int = \n",
      "/other.hex": "module Other\n\nlet fine: Int = 1\n",
    });
    const all = session.allDiagnostics();
    expect([...all.keys()].sort()).toEqual(["/main.hex", "/other.hex"]);
    expect(all.get("/main.hex")!.length).toBeGreaterThan(0);
    // An editor clears stale squiggles by being told a file has none, so the
    // clean file has to appear with an empty list rather than be absent.
    expect(all.get("/other.hex")).toEqual([]);
    expect(session.diagnostics("/main.hex")).toEqual(all.get("/main.hex"));
  });

  /**
   * A report against a file that compiled **no module**.
   *
   * `compileProject` seats one unit per address (Packages §6), so the second
   * `module Dup` is dropped — and Modules §2.2's duplicate report is drawn
   * against that second header, in the second file. The analysis indexed paths
   * by compiled module alone, so this report named a file the index could not
   * place and was dropped on the floor: the batch compiler refused the program
   * while an editor showed nothing at all, in a file the session was holding
   * and publishing an empty list for.
   */
  test("a file that compiled no module still publishes its report", () => {
    const { session } = sessionOf({
      "/a.hex": "module Dup\n\nexport let n: Int = 1\n",
      "/b.hex": "module Dup\n\nexport let m: Int = 2\n",
    });
    expect(session.diagnostics("/a.hex")).toEqual([]);
    expect(session.diagnostics("/b.hex").map(({ message }) => message)).toEqual([
      "module `Dup` is declared twice: `/a.hex` (line 1) and `/b.hex` (line 1)",
    ]);
    // And the file its span names can be named, which is what a host needs to
    // publish the report at all — and what resolves a label pointing into it.
    const report = session.diagnostics("/b.hex")[0]!;
    expect(session.pathOfFile(report.primary.fileId)).toBe("/b.hex");
  });

  test("a diagnostic lands in the file its span names", () => {
    const { session } = sessionOf({
      "/main.hex": "module Main\n\n" + 'import Helper\nlet n: Int = Helper.missing\n',
      "/helper.hex": "module Helper\n\n" + "export let present: Int = 1\n",
    });
    expect(session.diagnostics("/helper.hex")).toEqual([]);
    expect(session.diagnostics("/main.hex").map(({ message }) => message)).toEqual([
      "module `Helper` does not export `missing`",
    ]);
  });

  test("go-to-definition crosses modules", () => {
    const { session, texts } = sessionOf({ "/helper.hex": HELPER, "/main.hex": MAIN });
    const use = at(MAIN, "brighten");
    expect(show(texts, session.definitions("/main.hex", use))).toEqual(["/helper.hex:brighten"]);

    const type = at(MAIN, "Colour");
    expect(show(texts, session.definitions("/main.hex", type))).toEqual(["/helper.hex:Colour"]);
  });

  test("go-to-definition on an import name lands on the module's header", () => {
    // #829: the import line names a module and carries no path, so the name is
    // the only thing there is to follow — and what it leads to is the header
    // that declares it, not the first declaration in the file.
    const { session, texts } = sessionOf({ "/helper.hex": HELPER, "/main.hex": MAIN });
    expect(show(texts, session.definitions("/main.hex", at(MAIN, "Helper", 1))))
      .toEqual(["/helper.hex:Helper"]);
    const found = session.definitions("/main.hex", at(MAIN, "Helper", 1));
    expect(found.map(({ target }) => target)).toEqual([{ kind: "module", name: "Helper" }]);
    // And the header answers with itself, so find-references over it reaches
    // every importer.
    expect(session.references("/helper.hex", at(HELPER, "Helper", 1), {
      includeDeclaration: true,
    }).map(({ path }) => path).sort()).toEqual(["/helper.hex", "/main.hex"]);
  });

  test("an import of a module a project also names by package reaches one header", () => {
    // One module, three spellings (Packages §3.4): the target is keyed by the
    // full name, so `import Hex.Option` is the prelude's module and never the
    // project's own `Option`.
    const text = "module Main\n\n" + "import Option\nimport Hex.Option as Opt\n" +
      "let n: Int = Option.mine\n";
    const { session } = sessionOf({
      "/option.hex": "module Option\n\nexport let mine: Int = 1\n",
      "/main.hex": text,
    });
    expect(session.diagnostics("/main.hex")).toEqual([]);
    expect(session.definitions("/main.hex", at(text, "Option", 1)).map(({ path }) => path))
      .toEqual(["/option.hex"]);
    expect(session.definitions("/main.hex", at(text, "Hex.Option", 1)).map(({ target }) => target))
      .toEqual([{ kind: "module", name: "Hex.Option" }]);
  });

  test("two imports colliding on one alias each follow their own module", () => {
    // §5.2's one import collision, an error state — and the index is keyed by
    // the import **line**, not by the alias spelling, so each head still leads
    // to the module it names. Keyed by alias, both heads became references to
    // whichever of them resolved last, and go-to-definition on one sent the
    // reader to the other's header (#836 review NB1).
    const text = "module Main\n\n" + "import Render.Geometry\nimport Physics.Geometry\n";
    const { session } = sessionOf({
      "/r.hex": "module Render.Geometry\n\nexport let a: Int = 1\n",
      "/p.hex": "module Physics.Geometry\n\nexport let b: Int = 2\n",
      "/main.hex": text,
    });
    expect(session.definitions("/main.hex", at(text, "Render.Geometry", 1)).map(({ path }) => path))
      .toEqual(["/r.hex"]);
    expect(session.definitions("/main.hex", at(text, "Physics.Geometry", 1)).map(({ path }) => path))
      .toEqual(["/p.hex"]);
  });

  test("a refused stale head publishes no module reference over the line it refused", () => {
    // The parser recovers an import from `import Geo from "./geometry"` so uses
    // below it resolve (§3.1), but the *name* in it is derived and never
    // written: offering go-to-definition over the whole refused line would send
    // a reader to a header from text that has to change (#836 review NB2).
    const text = "module Main\n\n" + 'import Geo from "./geometry"\n';
    const { session } = sessionOf({
      "/geometry.hex": "module Geometry\n\nexport let a: Int = 1\n",
      "/main.hex": text,
    });
    expect(session.definitions("/main.hex", at(text, "Geo"))).toEqual([]);
  });

  test("the definition of a declaration is itself", () => {
    const { session, texts } = sessionOf({ "/helper.hex": HELPER, "/main.hex": MAIN });
    const declaration = at(HELPER, "brighten");
    expect(show(texts, session.definitions("/helper.hex", declaration))).toEqual([
      "/helper.hex:brighten",
    ]);
  });

  test("find-references gathers every module and includes the declaration", () => {
    const { session, texts } = sessionOf({ "/helper.hex": HELPER, "/main.hex": MAIN });
    // Two mentions in `/main.hex` now, not three: no import clause carries a
    // name any more, so the only occurrences are the two annotations (#762).
    const found = session.references("/main.hex", at(MAIN, "Colour"));
    expect(show(texts, found)).toEqual([
      "/helper.hex:Colour",
      "/helper.hex:Colour",
      "/helper.hex:Colour",
      "/main.hex:Colour",
      "/main.hex:Colour",
    ]);
    expect(found.filter(({ isDefinition }) => isDefinition)).toHaveLength(1);

    const withoutDeclaration = session.references("/main.hex", at(MAIN, "Colour"), {
      includeDeclaration: false,
    });
    expect(withoutDeclaration).toHaveLength(found.length - 1);
    expect(withoutDeclaration.every(({ isDefinition }) => !isDefinition)).toBe(true);
  });

  test("a request from either end of a reference sees the same set", () => {
    const { session } = sessionOf({ "/helper.hex": HELPER, "/main.hex": MAIN });
    const fromUse = session.references("/main.hex", at(MAIN, "brighten"));
    const fromDeclaration = session.references("/helper.hex", at(HELPER, "brighten"));
    expect(fromDeclaration).toEqual(fromUse);
  });

  test("an imported face keeps the caller's choice as the constant (#1184)", () => {
    // Exported without a signature, which is refused at home; the importer
    // still reads the face home shows.
    const lib = "module Lib\n\n" + "export record Sink(a) = { put: (a) ->! Unit }\n" +
      "export fun mk() = Sink({ put = (h) => h!(() => ()) })\n";
    const main = "module Main\n\n" + "import Lib\n\n" + "let made = Lib.mk()\n";
    const { session } = sessionOf({ "/lib.hex": lib, "/main.hex": main });
    expect(session.hover("/lib.hex", at(lib, "mk"))?.displayedType).toBe("() -> Sink((() -> Unit) ->! Unit)");
    expect(session.hover("/main.hex", at(main, "mk"))?.displayedType).toBe("() -> Sink((() -> Unit) ->! Unit)");
  });

  test("hover carries the checker's type for a value", () => {
    const { session } = sessionOf({ "/helper.hex": HELPER, "/main.hex": MAIN });
    const hover = session.hover("/main.hex", at(MAIN, "brighten"));
    expect(hover?.name).toBe("brighten");
    expect(hover?.target?.kind).toBe("value");
    expect(hover?.displayedType).toBe("Colour -> Colour");
  });

  /**
   * An open record's row tail, hovered (#959, under #649's rule that no
   * user-facing rendering shows a numbered inference variable).
   *
   * An unquantified tail used to fall to an internal number —
   * `{n: Int, ...t487}` — in the channel a user reads most; it renders as the
   * bare `...` instead, wherever the row stands, and a tail takes a letter
   * exactly when the scheme quantifies it. `syntax/typed/display.test.ts`
   * pins both sides of that directly.
   *
   * The three programs are three ways the row arrives at hover: an extern
   * declaration (the issue's own, refused at the foreign boundary — hover
   * answers over broken code, which is when it matters most), an ordinary
   * exported binding that compiles clean, and a function whose tail is
   * quantified and keeps its letter.
   */
  test("hover renders an unquantified row tail as `...`, never a number", () => {
    const externed = "module Main\n\n" + [
      'extern from "./m.js"',
      "    let handlers: Vector(({n: Int, ...}) -> Unit)",
      "",
    ].join("\n");
    const { session: externSession } = sessionOf({ "/main.hex": externed });
    const externHover = externSession.hover("/main.hex", at(externed, "handlers"));
    expect(externHover?.displayedType).toBe("Vector({ n: Int, ... } -> Unit)");

    const bound = "module Main\n\n" + [
      "export let handlers: Vector(({n: Int, ...}) -> Unit) = []",
      "",
    ].join("\n");
    const { session: boundSession } = sessionOf({ "/main.hex": bound });
    expect(boundSession.diagnostics("/main.hex")).toEqual([]);
    const boundHover = boundSession.hover("/main.hex", at(bound, "handlers"));
    expect(boundHover?.displayedType).toBe("Vector({ n: Int, ... } -> Unit)");

    const generic = "module Main\n\n" + [
      "let each(rows: Vector({n: Int, ...})) = rows",
      "",
    ].join("\n");
    const { session: genericSession } = sessionOf({ "/main.hex": generic });
    expect(genericSession.diagnostics("/main.hex")).toEqual([]);
    const genericHover = genericSession.hover("/main.hex", at(generic, "each"));
    expect(genericHover?.displayedType)
      .toBe("Vector({ n: Int, ...a }) -> Vector({ n: Int, ...a })");

    for (const rendered of [externHover, boundHover, genericHover]) {
      expect(rendered?.displayedType).not.toMatch(/t\d/);
    }
  });

  test("hover on a type names the type without inventing one", () => {
    const { session } = sessionOf({ "/helper.hex": HELPER, "/main.hex": MAIN });
    const hover = session.hover("/main.hex", at(MAIN, "Colour"));
    expect(hover?.name).toBe("Colour");
    expect(hover?.target?.kind).toBe("union");
    expect(hover?.displayedType).toBeUndefined();
  });

  /**
   * A literal `extern enum` (Foreign Enums §2.4) is a union inside Hexagon, so
   * every editor service reads it as one: the type hovers as a union and colours
   * as an `enum`, and its members hover as values and colour as `enumMember`.
   * Nothing here knows the form exists, which is the point of representing it as
   * a union rather than as a kind of its own.
   */
  test("a literal `extern enum` answers as the union it is", () => {
    const source = "module Main\n\n" + [
      'export extern enum Direction = "up" as Up | "down" as Down',
      "let start: Direction = Up",
      "",
    ].join("\n");
    const { session } = sessionOf({ "/main.hex": source });
    expect(session.diagnostics("/main.hex")).toEqual([]);

    const type = session.hover("/main.hex", at(source, "Direction", 2));
    expect(type?.name).toBe("Direction");
    expect(type?.target?.kind).toBe("union");

    const member = session.hover("/main.hex", at(source, "Up", 2));
    expect(member?.name).toBe("Up");
    expect(member?.displayedType).toBe("Direction");

    const tokens = session.semanticTokens("/main.hex");
    const spelling = (token: { span: { start: { offset: number }; end: { offset: number } } }) =>
      source.slice(token.span.start.offset, token.span.end.offset);
    expect(tokens.filter((token) => spelling(token) === "Direction")
      .map(({ type: kind }) => kind)).toEqual(["enum", "enum"]);
    expect(tokens.filter((token) => spelling(token) === "Up")
      .map(({ type: kind }) => kind)).toEqual(["enumMember", "enumMember"]);
  });

  /**
   * The **object-reading** form (Foreign Enums §2.1, #779) answers the same way,
   * and the reason is the same: the parser hoists the row out of its `extern
   * from` block into an ordinary module-level union, so nothing downstream —
   * hover, semantic tokens, rename — knows the form exists.
   *
   * The two foreign names it carries are *not* Hexagon seats (Part 4 §3.2), so
   * neither the enum object's export name nor a member's property name colours
   * or hovers: only the local type and the local constructors do.
   */
  test("an object-reading `extern enum` answers as the union it is", () => {
    const source = "module Main\n\n" + [
      'extern from "keyboard"',
      "    export enum Key as Direction = ARROW_UP as Up | ARROW_DOWN as Down",
      "let start: Direction = Up",
      "",
    ].join("\n");
    const { session } = sessionOf({ "/main.hex": source });
    expect(session.diagnostics("/main.hex")).toEqual([]);

    const type = session.hover("/main.hex", at(source, "Direction", 2));
    expect(type?.name).toBe("Direction");
    expect(type?.target?.kind).toBe("union");

    const member = session.hover("/main.hex", at(source, "Up", 2));
    expect(member?.name).toBe("Up");
    expect(member?.displayedType).toBe("Direction");

    const tokens = session.semanticTokens("/main.hex");
    const spelling = (token: { span: { start: { offset: number }; end: { offset: number } } }) =>
      source.slice(token.span.start.offset, token.span.end.offset);
    expect(tokens.map((token) => [spelling(token), token.type])).toEqual([
      ["Direction", "enum"],
      ["Up", "enumMember"],
      ["Down", "enumMember"],
      ["start", "variable"],
      ["Direction", "enum"],
      ["Up", "enumMember"],
    ]);
    // The foreign halves colour as nothing: `Key` and `ARROW_UP` name JavaScript,
    // not Hexagon.
    expect(tokens.some((token) => spelling(token) === "Key")).toBe(false);
    expect(tokens.some((token) => spelling(token) === "ARROW_UP")).toBe(false);
  });

  /**
   * §5.2's conversions ride the object-reading form exactly as they ride the
   * literal one, so the type's rename carries them here too.
   */
  test("renaming an object-reading enum's type carries its conversions", () => {
    const source = "module Main\n\n" + [
      'extern from "keyboard"',
      "    export enum Key as Direction = ARROW_UP as Up",
      "let read(v: JsValue): Option(Direction) = fromJsDirection(v)",
      "",
    ].join("\n");
    const { session } = sessionOf({ "/main.hex": source });
    const plan = session.rename("/main.hex", at(source, "Direction"), "Way");
    expect(plan).toBeDefined();
    expect(refused(plan!)).toBe(false);
    const renamed = plan as RenamePlan;
    expect(renamed.edits.map(({ span, replacement }) =>
      `${source.slice(span.start.offset, span.end.offset)} -> ${replacement ?? renamed.newName}`
    )).toEqual([
      "Direction -> Way",
      "Direction -> Way",
      "fromJsDirection -> fromJsWay",
    ]);
    // The foreign name the head aliases is untouched: renaming the local type
    // must not rewrite which export the block reads.
    expect(renamed.edits.some(({ span }) =>
      source.slice(span.start.offset, span.end.offset) === "Key"
    )).toBe(false);
  });

  /**
   * **At the declaration**, which is the position the generated conversions
   * borrow their span from and therefore the only one where they could be
   * mistaken for declarations of their own (`Resolved.Symbol.generated`).
   *
   * Every service has to answer about the *type* there: one definition, a hover
   * with no value signature on it, and references that count the type's two
   * mentions and nothing else. Before the marker this seat answered with three
   * definitions, `JsValue -> Option(Direction)` as the hover's type, and six
   * references with three definitions stacked on one span.
   */
  test("the declaration's own name answers about the type alone", () => {
    const source = "module Main\n\n" + [
      'export extern enum Direction = "up" as Up | "down" as Down',
      "let read(v: JsValue): Option(Direction) = fromJsDirection(v)",
      "let out(d: Direction): JsValue = toJsDirection(d)",
      "",
    ].join("\n");
    const { session } = sessionOf({ "/main.hex": source });
    expect(session.diagnostics("/main.hex")).toEqual([]);
    const declaration = at(source, "Direction");

    expect(session.definitions("/main.hex", declaration).map(({ target, name }) =>
      `${target.kind}:${name}`
    )).toEqual(["union:Direction"]);

    const hover = session.hover("/main.hex", declaration);
    expect(hover?.name).toBe("Direction");
    expect(hover?.target?.kind).toBe("union");
    expect(hover?.displayedType).toBeUndefined();

    // The type's own three mentions: the declaration and the two annotations.
    // The conversions' uses spell a different name and are not among them.
    expect(session.references("/main.hex", declaration).map(({ isDefinition }) => isDefinition))
      .toEqual([true, false, false]);
  });

  /**
   * The conversions §5.2 generates are ordinary term bindings, so a reference to
   * one hovers with the signature the declaration gave it — and *only* a
   * reference: the definition occurrence is withheld, because the span it would
   * claim is the type's.
   */
  test("a generated conversion hovers with its signature and declares nothing", () => {
    const source = "module Main\n\n" + [
      'export extern enum Direction = "up" as Up | "down" as Down',
      "let read(v: JsValue): Option(Direction) = fromJsDirection(v)",
      "",
    ].join("\n");
    const { session } = sessionOf({ "/main.hex": source });
    expect(session.diagnostics("/main.hex")).toEqual([]);
    const use = at(source, "fromJsDirection");
    const hover = session.hover("/main.hex", use);
    expect(hover?.name).toBe("fromJsDirection");
    expect(hover?.displayedType).toBe("JsValue -> Option(Direction)");
    expect(session.definitions("/main.hex", use)).toEqual([]);
  });

  /**
   * Foreign Enums §5.2: the conversions' names are derived from the enum's local
   * type name and are not chosen. So renaming the *type* rewrites every use of
   * them, to the names the new type name derives — which is the honest reading
   * of "the binding author must rename the local enum type".
   */
  test("renaming a literal enum's type carries its generated conversions", () => {
    const source = "module Main\n\n" + [
      'export extern enum Direction = "up" as Up | "down" as Down',
      "let read(v: JsValue): Option(Direction) = fromJsDirection(v)",
      "let out(d: Direction): JsValue = toJsDirection(d)",
      "",
    ].join("\n");
    const { session, texts } = sessionOf({ "/main.hex": source });
    const plan = session.rename("/main.hex", at(source, "Direction"), "Way");
    expect(plan).toBeDefined();
    expect(refused(plan!)).toBe(false);
    const renamed = plan as RenamePlan;
    expect(renamed.newName).toBe("Way");
    // Five edits: three mentions of the type, and one use of each conversion,
    // each carrying the text its own prefix derives.
    expect(renamed.edits.map(({ span, replacement }) =>
      `${source.slice(span.start.offset, span.end.offset)} -> ${replacement ?? renamed.newName}`
    )).toEqual([
      "Direction -> Way",
      "Direction -> Way",
      "fromJsDirection -> fromJsWay",
      "Direction -> Way",
      "toJsDirection -> toJsWay",
    ]);
    // The plan applied is a program that still compiles, which is the point of
    // carrying the conversions rather than refusing.
    const edited = [...renamed.edits]
      .sort((left, right) => right.span.start.offset - left.span.start.offset)
      .reduce(
        (text, { span, replacement }) =>
          text.slice(0, span.start.offset) + (replacement ?? renamed.newName) +
          text.slice(span.end.offset),
        texts.get("/main.hex")!,
      );
    const after = sessionOf({ "/main.hex": edited });
    expect(after.session.diagnostics("/main.hex")).toEqual([]);
    expect(edited).toContain("fromJsWay(v)");
    expect(edited).toContain("toJsWay(d)");
  });

  /**
   * And renaming a conversion *itself* is refused in §5.2's own terms, naming
   * the type to rename instead. It used to be offered and then refused with
   * "`extern enum` requires an uppercase type name" — the compiler's complaint
   * about the edit it had made to the shared span, which is nonsense to read.
   */
  test("renaming a generated conversion redirects to its type", () => {
    const source = "module Main\n\n" + [
      'export extern enum Direction = "up" as Up | "down" as Down',
      "let read(v: JsValue): Option(Direction) = fromJsDirection(v)",
      "",
    ].join("\n");
    const { session } = sessionOf({ "/main.hex": source });
    const use = at(source, "fromJsDirection");
    const expected =
      "`fromJsDirection` is generated from `extern enum Direction` " +
      "(Foreign Enums §5.2), so its spelling is not chosen — rename the type " +
      "`Direction`, and every use of this name follows.";
    expect(session.prepareRename("/main.hex", use)).toEqual({ refused: expected });
    expect(session.rename("/main.hex", use, "grab")).toEqual({ refused: expected });
  });

  /**
   * The two fixes composing: a rename that carries the conversions can carry
   * them **onto a name that is already taken**, and verification catches it in
   * the collision's own §5.2 words rather than in a paraphrase.
   *
   * Nothing about this seat is special-cased. The plan is built, applied to a
   * probe, and refused because the probe reports a diagnostic the original did
   * not — which is the general rule `#verifyRename` exists to enforce, reaching
   * a name the author never wrote.
   *
   * The line the refusal names is the **enum's**, not the explicit binding's:
   * after the rename it is the enum that bound `fromJsWay` first, and the
   * explicit `let` three lines down is the one that collides with it.
   */
  test("a rename whose derived name is already bound is refused in §5.2's words", () => {
    const source = "module Main\n\n" + [
      'export extern enum Direction = "up" as Up | "down" as Down',
      "let read(v: JsValue): Option(Direction) = fromJsDirection(v)",
      "let fromJsWay(n: Int): Int = n",
      "",
    ].join("\n");
    const { session } = sessionOf({ "/main.hex": source });
    expect(session.diagnostics("/main.hex")).toEqual([]);
    expect(session.rename("/main.hex", at(source, "Direction"), "Way")).toEqual({
      refused:
        "Renaming `Direction` to `Way` would break `/main.hex`: " +
        "`fromJsWay` is already bound (line 3); `extern enum Way` generates it " +
        "(Foreign Enums §5.2) — rename the enum type, or the other declaration.",
    });
  });

  /**
   * The same abroad, which is what `Resolved.Symbol.generated` riding the
   * *symbol* buys: an importer holds symbols, not items, so a use of
   * `Bindings.fromJsDirection` in another module answers as its declaring
   * module's does.
   */
  test("a generated conversion is redirected abroad too", () => {
    const bindings = "module Bindings\n\n" + 'export extern enum Direction = "up" as Up | "down" as Down\n';
    const main = "module Main\n\n" + [
      'import Bindings',
      "let read(v: JsValue): Option(Bindings.Direction) = Bindings.fromJsDirection(v)",
      "",
    ].join("\n");
    const { session } = sessionOf({ "/bindings.hex": bindings, "/main.hex": main });
    expect(session.diagnostics("/main.hex")).toEqual([]);
    const abroad = session.prepareRename("/main.hex", at(main, "fromJsDirection"));
    expect(abroad).toEqual({
      refused:
        "`fromJsDirection` is generated from `extern enum Direction` " +
        "(Foreign Enums §5.2), so its spelling is not chosen — rename the type " +
        "`Direction`, and every use of this name follows.",
    });
    // And hovering it abroad still answers with the signature: only the
    // *definition* was withheld, never the references.
    expect(session.hover("/main.hex", at(main, "fromJsDirection"))?.displayedType)
      .toBe("JsValue -> Option(Direction)");
  });

  test("a position with nothing at it answers nothing", () => {
    const source = "module Main\n\n" + "let value: Int = 1\n";
    const { session } = sessionOf({ "/main.hex": source });
    const inWhitespace = at(source, "let value") + "let".length;
    expect(session.hover("/main.hex", inWhitespace)).toBeUndefined();
    expect(session.definitions("/main.hex", inWhitespace)).toEqual([]);
    expect(session.references("/main.hex", inWhitespace)).toEqual([]);
  });

  test("the caret just past a name still lands on it", () => {
    const source = "module Main\n\n" + "let value: Int = 1\n";
    const { session } = sessionOf({ "/main.hex": source });
    const justPast = at(source, "value") + "value".length;
    expect(session.hover("/main.hex", justPast)?.name).toBe("value");
  });

  test("an unknown file answers empty rather than throwing", () => {
    const { session } = sessionOf({ "/main.hex": "module Main\n\nlet value: Int = 1\n" });
    expect(session.diagnostics("/absent.hex")).toEqual([]);
    expect(session.hover("/absent.hex", 0)).toBeUndefined();
    expect(session.definitions("/absent.hex", 0)).toEqual([]);
    expect(session.references("/absent.hex", 0)).toEqual([]);
  });

  test("edits change the answers, and bump the version that dates them", () => {
    const { session } = sessionOf({ "/helper.hex": HELPER, "/main.hex": MAIN });
    const before = session.version;
    expect(session.diagnostics("/main.hex")).toEqual([]);

    session.setFile(
      "/main.hex",
      "module Main\n\n" + 'import Helper\n\nlet start: Helper.Colour = Purple\n',
    );
    expect(session.version).toBeGreaterThan(before);
    expect(session.diagnostics("/main.hex").map(({ message }) => message)).toEqual([
      "unknown name `Purple`",
    ]);

    // Writing identical text is not an edit; a host that re-sends unchanged
    // content must not invalidate every answer already in flight.
    const settled = session.version;
    session.setFile("/helper.hex", HELPER);
    expect(session.version).toBe(settled);
  });

  test("removing a file removes its answers and re-breaks its dependents", () => {
    const { session } = sessionOf({ "/helper.hex": HELPER, "/main.hex": MAIN });
    expect(session.diagnostics("/main.hex")).toEqual([]);
    session.removeFile("/helper.hex");
    expect(session.paths).toEqual(["/main.hex"]);
    // #829: a module is named, not pathed — the unknown-module report names the
    // module, never a file path (Modules §10).
    expect(session.diagnostics("/main.hex").map(({ message }) => message)).toContain(
      "no module `Helper`",
    );
    expect(session.diagnostics("/helper.hex")).toEqual([]);
  });

  test("a path keeps one identity across removal and re-adding", () => {
    const one = "module Main\n\n" + "let value: Int = 1\n";
    const two = "module Main\n\n" + "let value: Int = 2\n";
    const { session } = sessionOf({ "/main.hex": one });
    const first = session.definitions("/main.hex", at(one, "value"))[0]!;
    session.removeFile("/main.hex");
    session.setFile("/main.hex", two);
    const second = session.definitions("/main.hex", at(two, "value"))[0]!;
    // Spans are compared by file id throughout the compiler, so a path that
    // changed identity when it was closed and reopened would make two spans in
    // one file look like spans in two. Answers going stale is `version`'s job.
    expect(second.span.fileId).toBe(first.span.fileId);
  });

  test("a record's declaration answers for both of its meanings", () => {
    const source = "module Main\n\n" + ["record Box(a) = {", "    item: a,", "}", "", "let one = Box({item = 1})", ""]
      .join("\n");
    const { session, texts } = sessionOf({ "/main.hex": source });
    const declaration = session.definitions("/main.hex", at(source, "Box"));
    expect(show(texts, declaration)).toEqual(["/main.hex:Box", "/main.hex:Box"]);
    expect(new Set(declaration.map(({ target }) => target.kind))).toEqual(
      new Set(["record", "value"]),
    );
    // A use in value position means only the constructor, so it must not drag
    // the type along: one meaning is present there, and one answer is right.
    const use = session.definitions("/main.hex", at(source, "Box", 2));
    expect(use.map(({ target }) => target.kind)).toEqual(["value"]);
  });

  test("a constraint's declaration, honour and bound are one identity", () => {
    const source = "module Main\n\n" + [
      "constraint Show2<a> =",
      "    show2(value: a) -> String",
      "",
      "record Wrapper = {",
      "    inner: Int,",
      "}",
      "",
      "honor Show2<Wrapper> =",
      '    show2(value) = "wrapped"',
      "",
      "let describe<a: Show2>(value: a): String = show2(value)",
      "",
    ].join("\n");
    const { session, texts } = sessionOf({ "/main.hex": source });
    expect(session.allDiagnostics().get("/main.hex")).toEqual([]);
    // A constraint has no id — a constraint is its name — so the declaration,
    // the `honor` head and the type-parameter bound have to meet on the name.
    const fromBound = at(source, "Show2", 3);
    expect(show(texts, session.definitions("/main.hex", fromBound))).toEqual(["/main.hex:Show2"]);
    expect(show(texts, session.references("/main.hex", fromBound))).toEqual([
      "/main.hex:Show2",
      "/main.hex:Show2",
      "/main.hex:Show2",
    ]);
    expect(session.hover("/main.hex", fromBound)?.target?.kind).toBe("constraint");
  });

  test("a built-in constraint has uses but no declaration to jump to", () => {
    const source = "module Main\n\n" + ["union Colour derives (Eq, Show) =", "    | Red", "    | Green", ""].join("\n");
    const { session, texts } = sessionOf({ "/main.hex": source });
    expect(session.allDiagnostics().get("/main.hex")).toEqual([]);
    // `Eq`, `Ord`, `Show` and `Hash` are known to the checker rather than
    // declared in Hexagon, so there is honestly nowhere to go. Reporting the
    // use we can see beats inventing a definition we cannot.
    expect(session.definitions("/main.hex", at(source, "Eq"))).toEqual([]);
    expect(show(texts, session.references("/main.hex", at(source, "Eq")))).toEqual(["/main.hex:Eq"]);
    expect(session.hover("/main.hex", at(source, "Eq"))?.name).toBe("Eq");
  });

  test("two modules exporting one type name stay apart", () => {
    const shade = ["export union Shade =", "    | Pale", "    | Deep", ""].join("\n");
    const other = ["export union Shade =", "    | Faint", "    | Vivid", ""].join("\n");
    const main = "module Main\n\n" + [
      'import A as Shade',
      'import B as Other',
      "",
      "let p(x: Shade): Shade = x",
      "let q(y: Other.Shade): Other.Shade = y",
      "",
    ].join("\n");
    const { session, texts } = sessionOf({
      "/a.hex": "module A\n\n" + shade,
      "/b.hex": "module B\n\n" + other,
      "/main.hex": main,
    });
    expect(session.allDiagnostics().get("/main.hex")).toEqual([]);

    // Both imports spell the same type name, so a lookup that only asks "is it
    // declared somewhere other than here?" picks whichever comes first and is
    // wrong half the time — with no diagnostic, because the program is valid.
    // Only the specifier says which module a name came from.
    expect(show(texts, session.definitions("/main.hex", at(main, "Shade", 2)))).toEqual([
      "/a.hex:Shade",
    ]);
    expect(show(texts, session.definitions("/main.hex", at(main, "Shade", 4)))).toEqual([
      "/b.hex:Shade",
    ]);
    const fromClause = session.references("/main.hex", at(main, "Other"));
    const fromUse = session.references("/main.hex", at(main, "Other", 2));
    expect(fromClause).toEqual(fromUse);
  });

  test("options can be set after the session is open, and change the answers", () => {
    // A host learns what kind of project it has by reading a file *in* the
    // project, so the configuration arrives after the session does — and can
    // then change while it is open. The observable here is the project's own
    // package name: a module whose first segment is it is lawful while the
    // project has no name and refused the moment it declares one (Modules §2.2,
    // Packages §2.5).
    const source = "module Acme.Geometry\n\n" + "let value: Int = 1\n";
    const session = new AnalysisSession();
    session.setFile("/geo.hex", source);
    expect(session.diagnostics("/geo.hex")).toEqual([]);

    const before = session.version;
    session.configure({ packageName: "Acme" });
    expect(session.version).toBeGreaterThan(before);
    expect(session.diagnostics("/geo.hex").length).toBeGreaterThan(0);

    // Withdrawing the name has to withdraw the refusal too.
    session.configure({});
    expect(session.diagnostics("/geo.hex")).toEqual([]);
    // Analysed, not merely quiet.
    expect(session.hover("/geo.hex", at(source, "value"))?.name).toBe("value");
  });

  test("reconfiguring with the same options keeps the analysis", () => {
    const session = new AnalysisSession({ dependencies: ["Acme", "Bolt"] });
    session.setFile("/main.hex", "let value: Int = 1\n");
    const settled = session.version;
    session.configure({ dependencies: ["Acme", "Bolt"] });
    expect(session.version).toBe(settled);
    // Order is not meaningful — `compileProject` reads the list as a set — so a
    // host that rebuilds it in a different order must not discard analysis it is
    // about to ask questions of.
    session.configure({ dependencies: ["Bolt", "Acme"] });
    expect(session.version).toBe(settled);
  });

  test("standard-library trust grants participate in the session cache key as a set", () => {
    const session = new AnalysisSession();
    session.setFile("/main.hex", "module Main\n\nlet value: Int = 1\n");
    const settled = session.version;

    session.configure({ trustedStandardLibraryModules: new Set(["Option", "Rat"]) });
    expect(session.version).toBeGreaterThan(settled);
    const configured = session.version;

    session.configure({ trustedStandardLibraryModules: new Set(["Rat", "Option"]) });
    expect(session.version).toBe(configured);
    session.configure({ trustedStandardLibraryModules: new Set(["Option"]) });
    expect(session.version).toBeGreaterThan(configured);
  });

  test("paths arriving in Windows spelling are the same file", () => {
    const session = new AnalysisSession();
    session.setFile("\\main.hex", "let value: Int = 1\n");
    expect(session.paths).toEqual(["/main.hex"]);
    expect(session.hover("/main.hex", 4)?.name).toBe("value");
    expect(session.hover("\\main.hex", 4)?.name).toBe("value");
  });
});

/**
 * `spec/doc-comments.md` §8: attached documentation reaches hover, at every
 * documentable position — including the ones that reach neither emitted
 * artifact, which is the whole reason the attachment exists for them.
 */
/**
 * Hover's first line names a function's parameters as its declaration does
 * (Functions §5.1, Effects §10). Names belong to a declaration that writes a
 * parameter list; anything else is the type alone, since a function type
 * carries no names and its text writes none. The face itself stays the face.
 */
describe("AnalysisSession.hover: parameters under their declared names", () => {
  /** The line hover shows: the signature where there is one, the face otherwise. */
  const hovered = (text: string, needle: string, nth = 1): string | undefined => {
    const { session } = sessionOf({ "/main.hex": text });
    const hover = session.hover("/main.hex", at(text, needle, nth));
    return hover?.signature ?? hover?.displayedType;
  };

  test("a function from another module, called qualified or by the dot", () => {
    const text = [
      "module Main",
      "",
      "let a = Vector.map([1], n => n + 1)",
      "let b = [1].map(n => n + 1)",
      "let c = IndexFault(1, 2)",
      "",
    ].join("\n");
    expect(hovered(text, "map", 1)).toBe("(values: Vector(a), transform: a ->! b) >-> Vector(b)");
    expect(hovered(text, "map", 2)).toBe("(values: Vector(a), transform: a ->! b) >-> Vector(b)");
    expect(hovered(text, "IndexFault")).toBe("(index: Int, size: Int) -> Exn");
  });

  test("at its declaration and at a use, a sole parameter in parentheses; the face stays the face", () => {
    const text = "module Main\n\nlet twice(n: Int): Int = n * 2\nlet four = twice(2)\n";
    expect(hovered(text, "twice", 1)).toBe("(n: Int) -> Int");
    expect(hovered(text, "twice", 2)).toBe("(n: Int) -> Int");
    const { session } = sessionOf({ "/main.hex": text });
    expect(session.hover("/main.hex", at(text, "twice", 2))).toMatchObject({
      displayedType: "Int -> Int",
      signature: "(n: Int) -> Int",
    });
  });

  test("a `let` bound to a lambda writes its names where it is written", () => {
    const text = "module Main\n\nlet double = n => n * 2\nlet add = (left: Int, right: Int) => left + right\n";
    expect(hovered(text, "double")).toBe("<a: Num> (n: a) -> a");
    expect(hovered(text, "add")).toBe("(left: Int, right: Int) -> Int");
  });

  test("constructors and exceptions with named slots; an unnamed slot is its type alone", () => {
    const text = [
      "module Main",
      "",
      "union Shape =",
      "    | Rect(w: Int, h: Int)",
      "    | Dot(Int, Int)",
      "exception Oops(code: Int)",
      "let r = Rect(1, 2)",
      "let d = Dot(1, 2)",
      "let o = Oops(1)",
      "",
    ].join("\n");
    expect(hovered(text, "Rect", 2)).toBe("(w: Int, h: Int) -> Shape");
    expect(hovered(text, "Oops", 2)).toBe("(code: Int) -> Exn");
    // Nothing named, so no signature beside the face.
    const { session } = sessionOf({ "/main.hex": text });
    const dot = session.hover("/main.hex", at(text, "Dot", 2));
    expect([dot?.displayedType, dot?.signature]).toEqual(["(Int, Int) -> Shape", undefined]);
  });

  test("a pattern parameter has no name, and its named siblings keep theirs", () => {
    const text = "module Main\n\nlet pair((x, y): (Int, Int), c: Int): Int = x + y + c\n";
    expect(hovered(text, "pair")).toBe("((Int, Int), c: Int) -> Int");
    // A sole pattern parameter leaves nothing named.
    const sole = "module Main\n\nlet sum((x, y): (Int, Int)): Int = x + y\n";
    const { session } = sessionOf({ "/main.hex": sole });
    const hover = session.hover("/main.hex", at(sole, "sum"));
    expect([hover?.displayedType, hover?.signature]).toEqual(["((Int, Int)) -> Int", undefined]);
  });

  test("no declared names, no names: another name, a parameter, a call's result", () => {
    const text = [
      "module Main",
      "",
      "let twice(n: Int): Int = n * 2",
      "let again = twice",
      "let apply(f: (Int) -> Int): Int = f(1)",
      "let pick(k: Int): (Int) -> Int = twice",
      "let picked = pick(1)",
      "",
    ].join("\n");
    expect(hovered(text, "twice", 2)).toBe("(n: Int) -> Int");
    for (const [needle, nth] of [["again", 1], ["f(1)", 1], ["picked", 1]] as const) {
      const { session } = sessionOf({ "/main.hex": text });
      const hover = session.hover("/main.hex", at(text, needle, nth));
      expect([needle, hover?.displayedType, hover?.signature]).toEqual([needle, "Int -> Int", undefined]);
    }
  });
});

describe("AnalysisSession.hover documentation", () => {
  const DOCUMENTED = "module Helper\n\n" + [
    "{-- A colour, as the light leaves it. -}",
    "export union Colour =",
    "    {-- The warm one. -}",
    "    | Red",
    "    | Green",
    "",
    "{-- Brightens a colour.",
    "",
    "    Twice, if you ask twice. -}",
    "export let brighten(colour: Colour): Colour = colour",
    "",
  ].join("\n");

  const USES = "module Main\n\n" + [
    'import Helper',
    "",
    "let start: Helper.Colour = Helper.Red",
    "let finish: Helper.Colour = Helper.brighten(start)",
    "",
  ].join("\n");

  test("a declaration under the cursor carries its own documentation", () => {
    const { session } = sessionOf({ "/helper.hex": DOCUMENTED });
    const hover = session.hover("/helper.hex", at(DOCUMENTED, "brighten"));
    expect(hover?.name).toBe("brighten");
    expect(hover?.displayedType).toBe("Colour -> Colour");
    // Content arrives as the author wrote it, paragraph break included: it is
    // Markdown (§6), and rendering it is the client's job.
    expect(hover?.documentation).toBe(
      "Brightens a colour.\n\nTwice, if you ask twice.",
    );
  });

  test("a use carries what its declaration documents, across modules", () => {
    const { session } = sessionOf({ "/helper.hex": DOCUMENTED, "/main.hex": USES });
    expect(session.hover("/main.hex", at(USES, "brighten"))?.documentation)
      .toBe("Brightens a colour.\n\nTwice, if you ask twice.");
    expect(session.hover("/main.hex", at(USES, "Colour"))?.documentation)
      .toBe("A colour, as the light leaves it.");
    expect(session.hover("/main.hex", at(USES, "Red"))?.documentation)
      .toBe("The warm one.");
  });

  test("an undocumented declaration says nothing about documentation", () => {
    const source = "module Main\n\n" + "let value: Int = 1\n";
    const { session } = sessionOf({ "/main.hex": source });
    const hover = session.hover("/main.hex", at(source, "value"));
    expect(hover?.name).toBe("value");
    expect(hover?.documentation).toBeUndefined();
  });

  test("an empty doc block is documentation nobody shows", () => {
    // §3.2: an empty block attaches and contributes empty content, which
    // tooling treats as absent — not as an empty hover section.
    const source = "module Main\n\n" + "{-- -}\nlet value: Int = 1\n";
    const { session } = sessionOf({ "/main.hex": source });
    expect(session.diagnostics("/main.hex")).toEqual([]);
    expect(session.hover("/main.hex", at(source, "value"))?.documentation).toBeUndefined();
  });

  test("a position the occurrence index cannot name is still answered", () => {
    // A record field, a `type` alias and an `honor` member have no identity in
    // the occurrence index — a field is not a symbol, an alias is expanded
    // away, and a member implementation's name is a bare string in the resolved
    // tree. Hover answers each with the documentation alone, which for these
    // three is the only thing anything can say about them.
    const source = "module Main\n\n" + [
      "constraint Sized<a> =",
      "    {-- How big it is. -}",
      "    size(value: a) -> Int",
      "",
      "export record Box = {",
      "    {-- How wide. -}",
      "    width: Int,",
      "}",
      "",
      "{-- A width, named. -}",
      "export type Width = Int",
      "",
      "honor Sized<Box> =",
      "    {-- A box is one wide. -}",
      "    size(value) = 1",
      "",
    ].join("\n");
    const { session } = sessionOf({ "/main.hex": source });
    expect(session.diagnostics("/main.hex")).toEqual([]);

    const field = session.hover("/main.hex", at(source, "width"));
    expect(field?.name).toBe("width");
    expect(field?.target).toBeUndefined();
    expect(field?.documentation).toBe("How wide.");
    // Inclusive at the end, like every other position query here: the caret an
    // editor leaves after typing a name is one past it.
    expect(session.hover("/main.hex", at(source, "width") + "width".length)?.documentation)
      .toBe("How wide.");

    expect(session.hover("/main.hex", at(source, "Width"))?.documentation)
      .toBe("A width, named.");

    // The member implementation's own documentation, not the constraint
    // member's: the reader is pointing at the implementation.
    expect(session.hover("/main.hex", at(source, "size", 2))?.documentation)
      .toBe("A box is one wide.");
    // And the constraint member still answers with its own.
    expect(session.hover("/main.hex", at(source, "size"))?.documentation)
      .toBe("How big it is.");
  });

  test("an undocumented position with no identity is still nothing", () => {
    // The fallback reaches documented names only. Without that it would be a
    // second, weaker hover for everything the index has no answer for.
    const source = "module Main\n\n" + ["export record Box = {", "    width: Int,", "}", ""].join("\n");
    const { session } = sessionOf({ "/main.hex": source });
    expect(session.hover("/main.hex", at(source, "width"))).toBeUndefined();
  });

  test("an empty doc block does not conjure a hover where there was none", () => {
    // The same §3.2 rule as above, at the position that has nothing *but* the
    // documentation: empty content must leave the field as silent as an
    // undocumented one, not answer with an empty hover.
    const source = "module Main\n\n" + ["export record Box = {", "    {-- -}", "    width: Int,", "}", ""].join("\n");
    const { session } = sessionOf({ "/main.hex": source });
    expect(session.diagnostics("/main.hex")).toEqual([]);
    expect(session.hover("/main.hex", at(source, "width"))).toBeUndefined();
  });

  test("a destructuring `let` documents every binder it introduces", () => {
    // One block over several names: §4.2 makes the `let` documentable and says
    // nothing about arity. The binders are ordinary symbols — the resolver
    // declares one each — so each is reachable by name; what only the
    // attachment knows is which names one block covers.
    const source = "module Main\n\n" + [
      "{-- Both halves. -}",
      "let (first, second) = (1, 2)",
      "",
      "export let use(): Int = first + second",
      "",
    ].join("\n");
    const { session } = sessionOf({ "/main.hex": source });
    expect(session.diagnostics("/main.hex")).toEqual([]);
    const binder = session.hover("/main.hex", at(source, "first"));
    // A real identity, not a documentation-only answer: this is the key the
    // documentation is filed under, and what makes completion find it too.
    expect(binder?.target?.kind).toBe("value");
    expect(binder?.documentation).toBe("Both halves.");
    expect(session.hover("/main.hex", at(source, "second"))?.documentation).toBe("Both halves.");
    // And at a use, which reaches the same block through the same key.
    expect(session.hover("/main.hex", at(source, "first", 2))?.documentation).toBe("Both halves.");
  });

  test("a pattern that binds nothing has no name to document", () => {
    // §5 does not fire — the block is followed by a declaration — and there is
    // no name to file the content under, so it reaches no reader. Pinned so the
    // silence stays a decision rather than becoming a surprise.
    const source = "module Main\n\n" + ["{-- Nothing to point at. -}", "let (_, _) = (1, 2)", ""].join("\n");
    const { session } = sessionOf({ "/main.hex": source });
    expect(session.diagnostics("/main.hex")).toEqual([]);
    expect(session.hover("/main.hex", at(source, "let"))).toBeUndefined();
    expect(session.hover("/main.hex", at(source, "_"))).toBeUndefined();
  });

  test("an `honor` block's documentation answers on the constraint it names", () => {
    // The block introduces no name of its own, so the constraint in its head is
    // where a reader points to ask what the instance is for. Answering there is
    // also what the lookup order is for: the same span is a *reference* to the
    // constraint, whose own documentation is the other answer, and the block the
    // cursor is inside wins.
    const source = "module Main\n\n" + [
      "{-- Things with a size. -}",
      "constraint Sized<a> =",
      "    size(value: a) -> Int",
      "",
      "export record Box = { width: Int }",
      "",
      "{-- A box sizes by its width. -}",
      "honor Sized<Box> =",
      "    size(value) = value.width",
      "",
    ].join("\n");
    const { session } = sessionOf({ "/main.hex": source });
    expect(session.diagnostics("/main.hex")).toEqual([]);
    expect(session.hover("/main.hex", at(source, "Sized", 2))?.documentation)
      .toBe("A box sizes by its width.");
    expect(session.hover("/main.hex", at(source, "Sized"))?.documentation)
      .toBe("Things with a size.");
  });

  test("a `type` member and its implied-type binding are answered too", () => {
    // §4.2's two newest documentable positions (#394), and both are the
    // documentation-alone case: a constraint's `type` member and an `honor`
    // block's implied-type binding are never published to the occurrence index
    // (neither `collectOccurrences` nor the type-occurrence walk visits an
    // implied type's *name*; the honor binding's annotation is all either sees),
    // so `covering` is the whole of what hover can say about them.
    const source = "module Main\n\n" + [
      "export constraint Keyed<c> =",
      "    {-- The type of one key, chosen by each instance. -}",
      "    type Key",
      "    {-- The key of `x`. -}",
      "    keyOf(x: c) -> Key",
      "",
      "honor Keyed<Int> =",
      "    {-- An `Int` keys itself. -}",
      "    type Key = Int",
      "    keyOf(x) = x",
      "",
    ].join("\n");
    const { session } = sessionOf({ "/main.hex": source });
    expect(session.diagnostics("/main.hex")).toEqual([]);

    const member = session.hover("/main.hex", at(source, "type Key") + "type ".length);
    expect(member?.name).toBe("Key");
    expect(member?.target).toBeUndefined();
    expect(member?.documentation).toBe("The type of one key, chosen by each instance.");

    const binding = session.hover("/main.hex", at(source, "type Key", 2) + "type ".length);
    expect(binding?.name).toBe("Key");
    expect(binding?.target).toBeUndefined();
    expect(binding?.documentation).toBe("An `Int` keys itself.");
  });

  test("a constraint does not borrow a namesake's documentation from another module", () => {
    // A constraint *is* its name project-wide (`targetKey`), so two unrelated
    // modules declaring `Shown` share one target and `byTarget` returns both
    // declarations. Answering with whichever is documented would put one
    // module's prose on another module's undocumented declaration.
    const documented = "module Alpha\n\n" + [
      "{-- ALPHA doc. -}",
      "constraint Shown<a> =",
      "    render(value: a) -> Int",
      "",
    ].join("\n");
    const bare = "module Beta\n\n" + [
      "constraint Shown<a> =",
      "    render(value: a) -> Int",
      "",
      "export record Box = { width: Int }",
      "",
      "honor Shown<Box> =",
      "    render(value) = value.width",
      "",
    ].join("\n");
    const { session } = sessionOf({ "/alpha.hex": documented, "/beta.hex": bare });
    expect(session.diagnostics("/beta.hex")).toEqual([]);
    expect(session.hover("/beta.hex", at(bare, "Shown"))?.target?.kind).toBe("constraint");
    expect(session.hover("/beta.hex", at(bare, "Shown"))?.documentation).toBeUndefined();
    expect(session.hover("/alpha.hex", at(documented, "Shown"))?.documentation)
      .toBe("ALPHA doc.");
  });
});

/** Applies a plan to the files it names, so a test can read the result. */
function applied(
  texts: ReadonlyMap<string, string>,
  result: RenameResult | undefined,
): Record<string, string> {
  if (result === undefined || refused(result)) throw new Error(`no plan: ${JSON.stringify(result)}`);
  const byPath = new Map<string, { start: number; end: number }[]>();
  for (const edit of result.edits) {
    const bucket = byPath.get(edit.path) ?? [];
    bucket.push({ start: edit.span.start.offset, end: edit.span.end.offset });
    byPath.set(edit.path, bucket);
  }
  const output: Record<string, string> = {};
  for (const [path, spans] of byPath) {
    let text = texts.get(path)!;
    for (const { start, end } of [...spans].sort((left, right) => right.start - left.start)) {
      text = text.slice(0, start) + result.newName + text.slice(end);
    }
    output[path] = text;
  }
  return output;
}

/** The reason a rename was refused, failing loudly when it was not. */
function refusal(result: RenameResult | RenameSubject | undefined): string {
  if (result === undefined || !refused(result)) {
    throw new Error(`expected a refusal, got ${JSON.stringify(result)}`);
  }
  return result.refused;
}

describe("AnalysisSession.rename", () => {
  test("rewrites the declaration, every use, and the import clauses that name it", () => {
    const { session, texts } = sessionOf({ "/helper.hex": HELPER, "/main.hex": MAIN });
    const plan = session.rename("/helper.hex", at(HELPER, "brighten"), "lighten");
    expect(applied(texts, plan)).toEqual({
      "/helper.hex": HELPER.replaceAll("brighten", "lighten"),
      "/main.hex": MAIN.replaceAll("brighten", "lighten"),
    });
  });

  test("a record's name moves as its type and its constructor together", () => {
    const source = "module Main\n\n" + [
      "record Box(a) = {",
      "    item: a,",
      "}",
      "",
      "let boxed: Box(Int) = Box(1)",
      "",
    ].join("\n");
    const { session, texts } = sessionOf({ "/main.hex": source });
    // The declaration is one span carrying two identities. Moving only the type
    // would leave `Box(1)` calling a constructor that no longer exists.
    const plan = session.rename("/main.hex", at(source, "Box"), "Crate");
    expect(applied(texts, plan)["/main.hex"]).toBe(source.replaceAll("Box", "Crate"));
  });

  test("a namespace-qualified use is rewritten past its qualifier", () => {
    const helper = "module Helper\n\n" + "export let two: Int = 2\n";
    const main = "module Main\n\n" + ['import Helper as H', "", "let four: Int = H.two + H.two", ""]
      .join("\n");
    const { session, texts } = sessionOf({ "/helper.hex": helper, "/main.hex": main });
    const plan = session.rename("/helper.hex", at(helper, "two"), "pair");
    // `H` names the module and does not move; only the member does.
    expect(applied(texts, plan)).toEqual({
      "/helper.hex": "module Helper\n\n" + "export let pair: Int = 2\n",
      "/main.hex": main.replaceAll("H.two", "H.pair"),
    });
  });

  test("a rename moves a constructor pattern the door reached, and the qualified one", () => {
    // The resolved pattern carries two strings since #468 — the spelling
    // written here and the declared tag — and only the first belongs to a
    // rename. Since #762 there is no route by which the two can differ, and
    // what the rename must still get right is the *qualified* pattern's halves:
    // the constructor moves, the module alias does not.
    const shapes = "module Shapes\n\n" + "export union Shape =\n    | Circle\n    | Square\n";
    const main = "module Main\n\n" + [
      'import Shapes',
      "",
      "let name(s: Shapes.Shape): Int =",
      "    match s with",
      "        Circle => 1",
      "        Shapes.Square => 2",
      "",
    ].join("\n");
    const { session, texts } = sessionOf({ "/shapes.hex": shapes, "/main.hex": main });
    expect(session.allDiagnostics().get("/main.hex")).toEqual([]);

    const declaration = session.rename("/shapes.hex", at(shapes, "Circle"), "Disc");
    expect(applied(texts, declaration)).toEqual({
      "/shapes.hex": shapes.replace("Circle", "Disc"),
      "/main.hex": main.replace("        Circle => 1", "        Disc => 1"),
    });

    const qualified = session.rename("/main.hex", at(main, "Shapes.Square") + "Shapes.".length, "Boxy");
    expect(applied(texts, qualified)).toEqual({
      "/shapes.hex": shapes.replace("Square", "Boxy"),
      "/main.hex": main.replace("Shapes.Square", "Shapes.Boxy"),
    });
  });

  test("refuses a spelling that is not one identifier, and says which", () => {
    const source = "module Main\n\n" + "let value: Int = 1\n";
    const { session } = sessionOf({ "/main.hex": source });
    const start = at(source, "value");
    // Every one of these is decided by the lexer rather than by a pattern kept
    // in the session, which is the only way the two cannot drift apart.
    expect(refusal(session.rename("/main.hex", start, "let"))).toContain("not a name Hexagon can read");
    expect(refusal(session.rename("/main.hex", start, "two words"))).toContain("one identifier");
    expect(refusal(session.rename("/main.hex", start, "a.b"))).toContain("one identifier");
    expect(refusal(session.rename("/main.hex", start, ""))).toContain("one identifier");
    // …except the reserved `__` prefix, which the lexer no longer refuses: it is
    // position-dependent, so the parser selects it (#425) and a bare spelling
    // has no position. A rename target is always a Hexagon name seat, and the
    // refusal says so in its own words.
    expect(refusal(session.rename("/main.hex", start, "__x")))
      .toContain("reserved for compiler-generated names");
    expect(refusal(session.rename("/main.hex", start, "value "))).toContain("one identifier");
  });

  test("refuses to change a name's capitalization class", () => {
    const source = "module Main\n\n" + ["union Shade =", "    | Pale", "", "let tone: Shade = Pale", ""].join("\n");
    const { session } = sessionOf({ "/main.hex": source });
    expect(refusal(session.rename("/main.hex", at(source, "tone"), "Tone")))
      .toContain("two different kinds of name");
    expect(refusal(session.rename("/main.hex", at(source, "Shade"), "shade")))
      .toContain("two different kinds of name");
    // A non-ASCII capital is still a capital: the classification is the lexer's
    // Unicode one, not `A`-to-`Z`.
    expect(refusal(session.rename("/main.hex", at(source, "tone"), "Ünion")))
      .toContain("two different kinds of name");
  });

  test("refuses a name the project does not own, naming the declaring module in full", () => {
    const source = "module Main\n\n" + "let maybe: Option(Int) = None\n";
    const { session } = sessionOf({ "/main.hex": source });
    // `None` is the prelude's, injected rather than read; the workspace has no
    // file to edit and rewriting the use alone would break it.
    //
    // The module by its **full name** (Packages §2.3): this sentence says the
    // module is not the project's, and the package segment is what says whose
    // it is (Modules §10's rename row, #838).
    expect(refusal(session.rename("/main.hex", at(source, "None"), "Nothing")))
      .toBe("`None` is declared in module `Hex.Option`, which this project does not own.");
  });

  test("a name with no declaration anywhere takes the built-in refusal, not a mentioner's", () => {
    // The two refusals are not alternatives: a checker-known constraint has no
    // declaring module to name, so naming whichever module mentioned it first
    // is the fault §10's row forbids.
    // At `Unit`, whose instance is compiler-built: a companion's instance
    // would bring `Hex/Show.hex` into the program, since its public handle is
    // declared at `Show.Dictionary` (FFI Part 9 §3), and `show` would then be
    // that module's member rather than a name declared nowhere.
    const source = "module Main\n\n" + "export let word: String = show(())\n";
    const { session } = sessionOf({ "/main.hex": source });
    expect(refusal(session.rename("/main.hex", at(source, "show"), "display")))
      .toBe("`show` is built into the compiler, so it has no declaration to rename.");

    // The **constraint** at an `honor` head, which is where the two refusals
    // used to race: whichever fired first won, and the not-owned one names a
    // module only if a declaration was found — which here it is not. Answered
    // before the mention walk, so the walk never reaches a mentioner to name
    // (Modules §1, §10's rename row; #836 review B4).
    const honored = "module Main\n\n" + "record Person = {name: String}\n" +
      "honor Show<Person> =\n    show(person) = person.name\n";
    const { session: honoring } = sessionOf({ "/main.hex": honored });
    expect(refusal(honoring.rename("/main.hex", at(honored, "Show"), "Display")))
      .toBe("`Show` is built into the compiler, so it has no declaration to rename.");

    // **The arrangement, not only the answer.** The two fixtures above give the
    // built-in refusal whichever order the checks run in, because no `Show`
    // occurrence outside the workspace is ever *reached* — so they cannot tell
    // a definition-first walk from a mentioner-first one, and #836's third
    // review found the guard alive only in `playground`.
    //
    // One line changes that: naming `Ordering` puts the prelude module that
    // *mentions* `Show` — `stdlib/Ordering.hex`'s `derives (Eq, Show)` — into
    // the occurrence set, in a file no workspace holds. A walk that asked for
    // the declaring module only once it had stopped at a not-owned occurrence
    // answers ``declared in module `Hex.Ordering` ``, which is a module that
    // declares nothing of the name — Modules §1 and §10's rename row's "a
    // module that merely mentions the name is never the one named". Asking
    // first is what makes the sentence unreachable, and this fixture is what
    // makes asking first testable here rather than one package over.
    const reaching = "module Main\n\n" + "record Person = {name: String}\n" +
      "honor Show<Person> =\n    show(person) = person.name\n" +
      "let ordering: Ordering = Ordering.Less\n";
    //
    // Since FFI Part 9 §3 (#886 stage 2) `Ordering.hex`'s declaration file
    // declares `showOrdering: Show.Dictionary<Ordering>`, which brings
    // `Show.hex` — the declaring module — into the program beside the
    // mentioner. The refusal then names the declaration's module, and still
    // never the mentioner's.
    const { session: reachingSession } = sessionOf({ "/main.hex": reaching });
    expect(refusal(reachingSession.rename("/main.hex", at(reaching, "Show"), "Display")))
      .toBe("`Show` is declared in module `Hex.Show`, which this project does not own.");
    // The same caret through `prepareRename`, the query an editor asks first:
    // one arrangement answers both, and the refusal a user reads is this one.
    expect(refusal(reachingSession.prepareRename("/main.hex", at(reaching, "Show"))))
      .toBe("`Show` is declared in module `Hex.Show`, which this project does not own.");
  });

  test("a not-owned name is its declaring module's, with a mentioner in the set", () => {
    // The guard's **other** half — the module named is the definition's, not
    // whichever not-owned occurrence the walk stopped at — is pinned as far as
    // this package can pin it, and no further, which is worth saying plainly.
    //
    // `Seq.find` puts `Hex.Seq` in the program, and `Seq.hex` mentions `None`
    // in its own body: the answer below is the declaring module with a
    // mentioning one compiled beside it. It does **not** distinguish the two
    // readings, because with `{project, Hex}` they cannot disagree. Every module
    // outside the workspace is an injected one, and an injected module sees the
    // injected modules before it and only those (Modules §5.5, `weaveInjected`)
    // — so a mention outside the workspace is always compiled *after* the
    // declaration it mentions, and the walk reaches the definition first
    // whichever fact the sentence reads. The two part company only when a real
    // dependency package is in the program, where one dependency's module may
    // mention another's; that is out of this slice's reach (`Contested` and
    // `NotADependency` are unreachable from `compileProject` here for the same
    // reason). `#renameSubject` settles the declaring module from the definition
    // before the walk begins, so there is no occurrence in scope for the
    // sentence to read even if one disagreed.
    const source = "module Main\n\n" +
      "let found: Option(Int) = Seq.find(Vector.toSeq(Vector.empty()), (n) => True)\n" +
      "let missing: Option(Int) = None\n";
    const { session } = sessionOf({ "/main.hex": source });
    expect(refusal(session.rename("/main.hex", at(source, "None"), "Nothing")))
      .toBe("`None` is declared in module `Hex.Option`, which this project does not own.");
  });

  test("rewrites a dot call, which only the checker knows the meaning of", () => {
    // `Pale.brighten()` is companion dispatch. The resolved tree has only an
    // `Access` whose field nobody has decided the meaning of yet — the checker
    // settles it against `Shade`'s companion — so without the typed tree in the
    // index this call site is a mention of nothing, and the rename walks
    // straight past it.
    //
    // Both declarations are exported because Method Syntax §4.2 admits only
    // exported functions to a companion's operation set, home module included;
    // they were private while dispatch ran off a flat name table (#267).
    const source = "module Main\n\n" + [
      "export union Shade =",
      "    | Pale",
      "",
      "export fun brighten(s: Shade): Shade = s",
      "",
      "let x: Shade = Pale.brighten()",
      "",
    ].join("\n");
    const { session, texts } = sessionOf({ "/main.hex": source });
    expect(session.diagnostics("/main.hex")).toEqual([]);
    const plan = session.rename("/main.hex", at(source, "brighten"), "lighten");
    expect(applied(texts, plan)["/main.hex"]).toBe(source.replaceAll("brighten", "lighten"));
  });

  test("a rename outside the receiver's home module cannot move a dot call", () => {
    // This test used to *refuse* this rename, and refusing was right while
    // dispatch ran off a flat by-name table: giving `/b.hex`'s function the name
    // `tag` moved `Pale.tag()` from `/a.hex`'s function to `/b.hex`'s, with every
    // type still checking and no diagnostic anywhere — the emitted `x` changed
    // from `tag(Pale)` to `m(Pale)`.
    //
    // #267 made dispatch type-directed (Method Syntax §4.1/§4.2): `Shade`'s
    // companion is the module that declares `Shade`, so a subject-first function
    // written anywhere else is not a candidate however it is spelled. There is
    // nothing left for the rename to move, and refusing it would now be a refusal
    // with no cause. The whole-project sweep that caught the old case stays —
    // capture still moves names that mention neither spelling — and its other
    // clients are the refusal tests below.
    const a = "module A\n\n" + ["export union Shade =", "    | Pale", "", "export fun tag(s: Shade): Int = 1", ""]
      .join("\n");
    const b = "module B\n\n" + ['import A', "", "export fun mark(s: A.Shade): Int = 2", ""].join("\n");
    const main = "module Main\n\n" + [
      'import A',
      'import B',
      "",
      "let m = B.mark",
      "let x: Int = A.Pale.tag()",
      "",
    ].join("\n");
    const { session, texts } = sessionOf({ "/a.hex": a, "/b.hex": b, "/main.hex": main });
    expect(session.allDiagnostics().get("/main.hex")).toEqual([]);
    const plan = session.rename("/b.hex", at(b, "mark"), "tag");
    const after = applied(texts, plan);
    expect(after["/b.hex"]).toBe(b.replace("mark", "tag"));
    // `/main.hex` renames only its own qualified reference to `/b.hex`'s
    // function; the dot call is left alone because it never meant that
    // function.
    expect(after["/main.hex"]).toContain("let m = B.tag");
    expect(after["/main.hex"]).toContain("let x: Int = A.Pale.tag()");
  });

  test("a dot call reached through an alias keeps its own spelling", () => {
    // A dot call dispatches on the *declared* name, so `Pale.brighten()` is
    // legal in a module that imported `brighten as b` — and the checker's typed
    // name for it is the local spelling `b`, not the eight characters the source
    // wrote. Published under that name, the occurrence lands over the last
    // character of the field and every consumer reads a name that disagrees with
    // its own span.
    const helper = "module Helper\n\n" + [
      "export union Shade =",
      "    | Pale",
      "",
      "export fun brighten(s: Shade): Int = 1",
      "",
    ].join("\n");
    const main = "module Main\n\n" + [
      'import Helper as H',
      "let b = H.brighten",
      "",
      "let x: Int = H.Pale.brighten()",
      "",
    ].join("\n");
    const { session, texts } = sessionOf({ "/helper.hex": helper, "/main.hex": main });
    expect(session.allDiagnostics().get("/main.hex")).toEqual([]);
    const call = at(main, "brighten", 2);
    expect(session.prepareRename("/main.hex", call)).toEqual({
      name: "brighten",
      span: expect.objectContaining({
        start: expect.objectContaining({ offset: call }),
        end: expect.objectContaining({ offset: call + "brighten".length }),
      }),
    });
    // Renaming the declaration moves the call with it, and the qualified
    // reference beside it. The local binding `b` does not move: it is a name of
    // this module's own.
    const plan = session.rename("/helper.hex", at(helper, "brighten"), "lighten");
    expect(applied(texts, plan)).toEqual({
      "/helper.hex": helper.replace("fun brighten", "fun lighten"),
      "/main.hex": main
        .replace("H.brighten", "H.lighten")
        .replace("Pale.brighten()", "Pale.lighten()"),
    });
  });

  test("renaming the alias leaves the dot call alone", () => {
    // The mirror. `b` and `Pale.brighten()` name one thing under two spellings,
    // and only the one under the cursor moves.
    const helper = "module Helper\n\n" + [
      "export union Shade =",
      "    | Pale",
      "",
      "export fun brighten(s: Shade): Int = 1",
      "",
    ].join("\n");
    const main = "module Main\n\n" + [
      'import Helper as H',
      "let b = H.brighten",
      "",
      "let x: Int = H.Pale.brighten()",
      "let y: Int = b(H.Pale)",
      "",
    ].join("\n");
    const { session, texts } = sessionOf({ "/helper.hex": helper, "/main.hex": main });
    const plan = session.rename("/main.hex", at(main, "b(H.Pale)"), "bb");
    expect(applied(texts, plan)["/main.hex"]).toBe(
      main.replace("let b = H.brighten", "let bb = H.brighten").replace("b(H.Pale)", "bb(H.Pale)"),
    );
  });

  test("a pre-existing error elsewhere that spells the new name is not breakage", () => {
    // The message is unchanged by the rename, but each side used to blank only
    // its own spelling, so an untouched `unknown name \`bar\`` read as new the
    // moment `bar` became the name being renamed to.
    const helper = "module Helper\n\n" + "export fun foo(v: Int): Int = v\n";
    const other = "module Other\n\n" + "let q: Int = bar\n";
    const { session, texts } = sessionOf({ "/helper.hex": helper, "/other.hex": other });
    expect(session.diagnostics("/other.hex").map(({ message }) => message)).toEqual([
      "unknown name `bar`",
    ]);
    const plan = session.rename("/helper.hex", at(helper, "foo"), "bar");
    expect(applied(texts, plan)).toEqual({
      "/helper.hex": "module Helper\n\n" + "export fun bar(v: Int): Int = v\n",
    });
  });

  test("refuses when a name that resolved to nothing would start resolving", () => {
    // The other direction of the denotation comparison: a site that means
    // nothing today and would mean the renamed declaration afterwards. No
    // diagnostic *appears* — one disappears — so only this test sees it.
    const source = "module Main\n\n" + ["let colour: Int = 1", "let use: Int = tone", ""].join("\n");
    const { session } = sessionOf({ "/main.hex": source });
    expect(session.diagnostics("/main.hex").map(({ message }) => message)).toEqual([
      "unknown name `tone`",
    ]);
    expect(refusal(session.rename("/main.hex", at(source, "colour"), "tone")))
      .toContain("would change what the code means");
  });

  test("a pre-existing error that mentions the name is not a reason to refuse", () => {
    // The error re-renders under the new spelling and looks new. Renaming while
    // a file holds an unrelated error mentioning that name is ordinary.
    const source = "module Main\n\n" + [
      "union Shade =",
      "    | Pale",
      "",
      "let bad: Int = Pale",
      "let ok: Shade = Pale",
      "",
    ].join("\n");
    const { session, texts } = sessionOf({ "/main.hex": source });
    expect(session.diagnostics("/main.hex").map(({ message }) => message)).toContain(
      "type mismatch: expected Int, found Shade",
    );
    const plan = session.rename("/main.hex", at(source, "Shade"), "Tint");
    expect(applied(texts, plan)["/main.hex"]).toBe(source.replaceAll("Shade", "Tint"));
  });

  test("renaming to a spelling an importer already binds locally is allowed", () => {
    // `let deux = H.two` becomes `let deux = H.deux` — legal, and the same
    // program. The local binding already denoted this declaration, so nothing
    // merged with anything.
    const helper = "module Helper\n\n" + "export let two: Int = 2\n";
    const main = "module Main\n\n" + [
      'import Helper as H',
      "let deux: Int = H.two",
      "",
      "let four: Int = deux + deux",
      "",
    ].join("\n");
    const { session, texts } = sessionOf({ "/helper.hex": helper, "/main.hex": main });
    const plan = session.rename("/helper.hex", at(helper, "two"), "deux");
    expect(applied(texts, plan)).toEqual({
      "/helper.hex": "module Helper\n\n" + "export let deux: Int = 2\n",
      "/main.hex": main.replace("H.two", "H.deux"),
    });
  });

  test("renames a constraint the project declared, everywhere it is named", () => {
    const source = "module Main\n\n" + [
      "constraint Same<a> =",
      "    same(left: a, right: a) -> Bool",
      "",
      "record Token = {value: Int}",
      "",
      "honor Same<Token> =",
      "    same(left, right) = left.value == right.value",
      "",
      "fun agrees<a: Same>(left: a, right: a): Bool = same(left, right)",
      "",
    ].join("\n");
    const { session, texts } = sessionOf({ "/main.hex": source });
    const plan = session.rename("/main.hex", at(source, "Same"), "Alike");
    // The declaration, the `honor`, and the type-parameter bound. A constraint
    // has no identity beyond its name, so all three are one thing.
    expect(applied(texts, plan)["/main.hex"]).toBe(source.replaceAll("Same", "Alike"));
  });

  test("refuses a constraint the checker owns rather than Hexagon", () => {
    const source = "module Main\n\n" + ["union Shade derives (Eq) =", "    | Pale", ""].join("\n");
    const { session } = sessionOf({ "/main.hex": source });
    expect(refusal(session.rename("/main.hex", at(source, "Eq"), "Same")))
      .toContain("built into the compiler");
  });

  test("refuses a rename the compiler would reject, in the compiler's own words", () => {
    const source = "module Main\n\n" + ["let tone: Int = 1", "let colour: Int = 2", ""].join("\n");
    const { session } = sessionOf({ "/main.hex": source });
    const reason = refusal(session.rename("/main.hex", at(source, "colour"), "tone"));
    expect(reason).toContain("would break `/main.hex`");
    // The message is the compiler's, not a paraphrase invented here.
    expect(reason).toContain("tone");
  });

  test("refuses a capture that produces no diagnostic at all", () => {
    // The arm binder shadows the module-level `tone` legally (Statements §5.1
    // rule 2), so after the rename `tone + tone` type-checks perfectly and the
    // second `tone` has quietly stopped meaning the module-level one. Nothing
    // in the diagnostics changes; only the occurrence sets do.
    const source = "module Main\n\n" + [
      "let tone: Int = 1",
      "let f(x: Int): Int = match x with",
      "    colour => colour + tone",
      "",
    ].join("\n");
    const { session } = sessionOf({ "/main.hex": source });
    expect(session.diagnostics("/main.hex")).toEqual([]);
    const reason = refusal(session.rename("/main.hex", at(source, "colour"), "tone"));
    expect(reason).toContain("would change what the code means");
    expect(reason).toContain("line 5");
  });

  test("allows a shadowing rename that changes nothing", () => {
    // The mirror of the case above: the arm binder still shadows a module-level
    // `tone`, but nothing inside the arm refers to the outer one, so the rename
    // is meaning-preserving and must not be refused out of caution.
    const source = "module Main\n\n" + [
      "let tone: Int = 1",
      "let f(x: Int): Int = match x with",
      "    colour => colour + 1",
      "",
    ].join("\n");
    const { session, texts } = sessionOf({ "/main.hex": source });
    const plan = session.rename("/main.hex", at(source, "colour"), "tone");
    expect(applied(texts, plan)["/main.hex"]).toBe(source.replaceAll("colour", "tone"));
  });

  test("refuses a collision whose message differs only by the line it names", () => {
    // The two spellings are blanked out of every message before it is counted,
    // so `\`q\` is already bound (line 2)` and `\`p\` is already bound (line 1)`
    // are the same sentence with one number of difference — and that number is
    // all that is left to tell a collision the rename caused from the one that
    // was already there. Positions are not decoration here.
    const source = "module Main\n\n" + [
      "let p: Int = 0",
      "let q: Int = 1",
      "let q: Int = 2",
      "export fun use(): Int = p",
      "",
    ].join("\n");
    const { session } = sessionOf({ "/main.hex": source });
    expect(refusal(session.rename("/main.hex", at(source, "q", 2), "p")))
      .toContain("`p` is already bound (line 3)");
  });

  test("renaming to the same name is a plan with nothing in it", () => {
    const source = "module Main\n\n" + "let value: Int = 1\n";
    const { session } = sessionOf({ "/main.hex": source });
    const plan = session.rename("/main.hex", at(source, "value"), "value");
    expect(plan).toEqual({ newName: "value", edits: [] });
  });

  test("prepareRename answers with the identifier, and says nothing where there is none", () => {
    const source = "module Main\n\n" + "let value: Int = 1\n";
    const { session } = sessionOf({ "/main.hex": source });
    const subject = session.prepareRename("/main.hex", at(source, "value"));
    expect(subject).toEqual({
      name: "value",
      span: expect.objectContaining({
        start: expect.objectContaining({ offset: at(source, "value") }),
      }),
    });
    // On the `=`, where there is no name at all: an editor should say nothing
    // rather than report a problem, which is a different answer from a refusal.
    expect(session.prepareRename("/main.hex", at(source, "="))).toBeUndefined();
  });

  test("prepareRename refuses what rename would refuse, before the user types", () => {
    const source = "module Main\n\n" + "let maybe: Option(Int) = None\n";
    const { session } = sessionOf({ "/main.hex": source });
    expect(refusal(session.prepareRename("/main.hex", at(source, "None"))))
      .toContain("this project does not own");
  });

  test("leaves the session's own analysis untouched", () => {
    const source = "module Main\n\n" + ["let tone: Int = 1", "let colour: Int = 2", ""].join("\n");
    const { session } = sessionOf({ "/main.hex": source });
    const settled = session.version;
    session.rename("/main.hex", at(source, "colour"), "tone");
    session.rename("/main.hex", at(source, "colour"), "shade");
    // Verification compiles an edited copy of the project. Doing that on the
    // real file set would leave the user's session holding text they never
    // typed, and would invalidate analysis on a request that only asked.
    expect(session.version).toBe(settled);
    expect(session.diagnostics("/main.hex")).toEqual([]);
  });
});

describe("hover: a parameterized opaque type's variance (#205)", () => {
  test("shows the declared claim and what the representation supports", () => {
    const source = "module Main\n\n" + "opaque record Box(+a) = { get: () -> a }\n";
    const { session } = sessionOf({ "/main.hex": source });
    const hover = session.hover("/main.hex", at(source, "+a"));
    expect(hover?.name).toBe("a");
    expect(hover?.documentation).toContain("**Declared:** covariant");
    expect(hover?.documentation).toContain("**Representation:** covariant");
  });

  test("a bare parameter says so, and says what it costs", () => {
    // The empty claim is a claim, and the two lines together are the whole
    // teaching surface: this is what you wrote, this is what you could write.
    const source = "module Main\n\n" + "opaque record Box(a) = { get: () -> a }\n";
    const { session } = sessionOf({ "/main.hex": source });
    const hover = session.hover("/main.hex", at(source, "a) = {"));
    expect(hover?.documentation).toContain("no claim (bare, so invariant outside this module)");
    expect(hover?.documentation).toContain("**Representation:** covariant");
  });

  test("a parameter the representation never mentions reads as unused", () => {
    const source = "module Main\n\n" + "opaque record Tag(a) = { name: String }\n";
    const { session } = sessionOf({ "/main.hex": source });
    expect(session.hover("/main.hex", at(source, "a) = {"))?.documentation)
      .toContain("unused");
  });

  test("a transparent declaration's parameter is not a variance site", () => {
    // Variance is inferred there and nothing is declared, so there are no two
    // facts to hold apart.
    const source = "module Main\n\n" + "record Box(a) = { get: () -> a }\n";
    const { session } = sessionOf({ "/main.hex": source });
    expect(session.hover("/main.hex", at(source, "a) = {"))?.documentation)
      .toBeUndefined();
  });
});

describe("hoverSpans (#254)", () => {
  /**
   * Every position the issue measured a disagreement at, in one file: a record
   * field and an `honor` member (no occurrence identity, documented and
   * undocumented), an `opaque` type parameter (a variance site and
   * nothing else), a union declaration name, and a constraint named in an
   * `honor` head.
   */
  const SOURCE = "module Main\n\n" + [
    "constraint Shown<a> =",
    "    show(value: a) -> String",
    "",
    "record P = {",
    "    {-- The one it answers to. -}",
    "    name: String,",
    "    tag: String,",
    "}",
    "",
    "honor Shown<P> =",
    "    show(value) = value.name",
    "",
    "opaque record Box(a) = { get: () -> a }",
    "",
    "union Shade =",
    "    | Pale",
    "    | Dark",
    "",
  ].join("\n");

  /** Whether the published set of spans covers an offset, as a host reads it. */
  function covers(spans: readonly { start: number; end: number }[], offset: number): boolean {
    return spans.some(({ start, end }) => offset >= start && offset <= end);
  }

  test("names every offset hover answers at, and no other", () => {
    // The property the gate exists for, checked exhaustively rather than at a
    // list of positions someone chose: at *every* offset in the document, the
    // published spans and `hover` agree. A gate derived from anything but the
    // answer fails this somewhere, which is how #254 was found.
    const { session } = sessionOf({ "/main.hex": SOURCE });
    expect(session.diagnostics("/main.hex")).toEqual([]);
    const spans = session.hoverSpans("/main.hex");

    const disagreements: string[] = [];
    for (let offset = 0; offset <= SOURCE.length; offset += 1) {
      const answers = session.hover("/main.hex", offset) !== undefined;
      if (covers(spans, offset) !== answers) {
        disagreements.push(
          `${offset} (${JSON.stringify(SOURCE.slice(Math.max(0, offset - 6), offset + 6))}): ` +
            `gate ${covers(spans, offset)}, hover ${answers}`,
        );
      }
    }
    expect(disagreements).toEqual([]);
  });

  test("covers the three sources hover reads, so the test above is not vacuous", () => {
    // Without this the exhaustive check would pass just as happily on a
    // document where hover answers nowhere. Each of these is one of `hover`'s
    // three branches, and each is a position #254 measured the old gate wrong
    // at: a documented field the occurrence index cannot name, an opaque type
    // parameter that is a variance site and nothing else, and a union name.
    const { session } = sessionOf({ "/main.hex": SOURCE });
    const spans = session.hoverSpans("/main.hex");

    for (const needle of ["name: String", "a) = { get", "Shade"]) {
      const offset = at(SOURCE, needle);
      expect(session.hover("/main.hex", offset)).toBeDefined();
      expect(covers(spans, offset)).toBe(true);
    }
    // And an undocumented field still answers nowhere, in both.
    const undocumented = at(SOURCE, "tag");
    expect(session.hover("/main.hex", undocumented)).toBeUndefined();
    expect(covers(spans, undocumented)).toBe(false);
  });

  test("a file the session does not hold has no spans rather than throwing", () => {
    const { session } = sessionOf({ "/main.hex": SOURCE });
    expect(session.hoverSpans("/absent.hex")).toEqual([]);
  });
});

/**
 * Every editor service, over a file that declares more than one module.
 *
 * A file holds as many modules as it writes (Modules §2.2), and every index the
 * session keeps is keyed by *path*. Keeping one tree per path made a file's last
 * module the only one with a tree: hover, definition, references, rename, the
 * completions and the quick fixes all answered about the bottom of such a file
 * and about nothing above it, silently — a name declared in the first module had
 * no local occurrences at all, so every request over it came back empty.
 *
 * The subject below is deliberately a *local* of the first module. A name the
 * second module imports is listed in that module's own occurrences too, so it
 * would answer either way and prove nothing.
 */
describe("a file declaring several modules (Modules §2.2)", () => {
  const SOURCE = [
    "module Helper",
    "",
    "export fun twice(n: Int): Int = n * 2",
    "",
    "end module Helper",
    "",
    "module Main",
    "",
    "import Helper",
    "",
    'Debug.log("${Helper.twice(3)}")',
    "",
  ].join("\n");

  function covers(
    spans: readonly { start: number; end: number }[],
    offset: number,
  ): boolean {
    return spans.some(({ start, end }) => offset >= start && offset <= end);
  }

  test("compiles both modules, and reports nothing", () => {
    const { session } = sessionOf({ "/main.hex": SOURCE });
    expect(session.diagnostics("/main.hex")).toEqual([]);
  });

  test("hovers a binder inside the module that is not the file's last", () => {
    const { session } = sessionOf({ "/main.hex": SOURCE });

    expect(session.hover("/main.hex", at(SOURCE, "n: Int"))).toMatchObject({
      name: "n",
      displayedType: "Int",
    });
    expect(session.hover("/main.hex", at(SOURCE, "n * 2"))).toMatchObject({ name: "n" });
  });

  test("goes to a definition and finds references inside the earlier module", () => {
    const { session, texts } = sessionOf({ "/main.hex": SOURCE });
    const use = at(SOURCE, "n * 2");

    expect(show(texts, session.definitions("/main.hex", use))).toEqual(["/main.hex:n"]);
    expect(show(texts, session.references("/main.hex", use))).toEqual([
      "/main.hex:n",
      "/main.hex:n",
    ]);
  });

  test("renames inside the earlier module, moving every mention and no other", () => {
    const { session } = sessionOf({ "/main.hex": SOURCE });

    const result = session.rename("/main.hex", at(SOURCE, "n: Int"), "value");
    expect(result).toMatchObject({ newName: "value" });
    if (result === undefined || "refused" in result) return;
    expect(result.edits).toHaveLength(2);
  });

  test("completes against the scope of the module the caret is in", () => {
    const { session } = sessionOf({ "/main.hex": SOURCE });
    const inHelper = session.completions("/main.hex", at(SOURCE, "n * 2") + 1)
      .map(({ name }) => name);
    const inMain = session.completions("/main.hex", at(SOURCE, "twice(3)") + 1)
      .map(({ name }) => name);

    // `Helper`'s own body sees its parameter and its own function.
    expect(inHelper).toContain("twice");
    expect(inHelper).toContain("n");
    // `Main` sees `Helper`'s export only through the alias its import binds,
    // and never `Helper`'s parameter: the two are strangers sharing a file
    // (§2.2). Answered against `Main`'s scope — asked against `Helper`'s, the
    // qualifier names no alias at all and nothing is offered.
    expect(inMain).toContain("twice");
    expect(inMain).not.toContain("n");
  });

  test("publishes hover spans for both modules, each exactly once", () => {
    const { session } = sessionOf({ "/main.hex": SOURCE });
    const spans = session.hoverSpans("/main.hex");

    for (const needle of ["twice(n", "n: Int", "n * 2", "twice(3)"]) {
      const offset = at(SOURCE, needle);
      expect(session.hover("/main.hex", offset), needle).toBeDefined();
      expect(covers(spans, offset), needle).toBe(true);
    }
    // The declaration of `twice` is listed by `Helper`, which declares it, and
    // by `Main`, which imports it. One span, not two: a duplicate would publish
    // two semantic tokens over one identifier.
    const declaration = at(SOURCE, "twice(n");
    expect(spans.filter(({ start }) => start === declaration)).toHaveLength(1);
  });

  test("offers a repair in either module, and writes that module's own edit", () => {
    const source = [
      "module Helper",
      "",
      "export fun twice(n: Int) = n * 2",
      "",
      "end module Helper",
      "",
      "module Main",
      "",
      'export fun greet(who: String) = "hello, " ++ who',
      "",
    ].join("\n");
    const { session } = sessionOf({ "/main.hex": source });

    for (const [needle, written] of [["twice", ": Int"], ["greet", ": String"]] as const) {
      const caret = at(source, needle);
      const actions = session.codeActions("/main.hex", { start: caret, end: caret });

      expect(actions.map(({ title }) => title), needle).toEqual(["Infer return type"]);
      expect(actions[0]?.edits.map(({ replacement }) => replacement), needle)
        .toEqual([written]);
    }
  });

  /**
   * The two whole-file loops that read a module's **typed tree**, pinned here
   * rather than only in the Playground's suite (#829 review round 1, N3).
   *
   * `hoverSpans`' variance and hole loop and `codeActions`' under-claim loop
   * both walk `modulesIn`, and restricting either to the file's last module
   * leaves the whole `compiler/src/analysis/` suite green — the occurrence
   * index answers for every *name*, and these two answer for what has no
   * occurrence at all. A multi-module `.hex` file in VS Code is the stated
   * motivation for the change, so the pin belongs where the claim is.
   */
  const TYPED = [
    "module Shapes",
    "",
    "opaque record Box(a) = { get: () -> a }",
    "",
    "end module Shapes",
    "",
    "module Main",
    "",
    "export let n: Int = 1",
    "",
  ].join("\n");

  test("publishes the hover spans of a variance site in the file's first module", () => {
    const { session } = sessionOf({ "/main.hex": TYPED });
    const site = at(TYPED, "a) = {");
    // A parameterized opaque type's parameter is a variance site and nothing
    // else: no occurrence names it, so only the typed loop can reach it.
    expect(session.hover("/main.hex", site)).toBeDefined();
    expect(covers(session.hoverSpans("/main.hex"), site)).toBe(true);
  });

  /**
   * `moduleAt`'s three outside-every-module offsets, and the asymmetry they
   * produce (#829 review round 1, N4). Documented at `moduleAt`; pinned here,
   * because "documented" without a test is a sentence that can go stale.
   */
  test("outside every module, occurrence queries answer and tree queries stand down", () => {
    const closed = [
      "module Helper",
      "",
      "export fun twice(n: Int): Int = n * 2",
      "",
      "end module Helper",
      "",
    ].join("\n");
    const { session } = sessionOf({ "/main.hex": closed });
    // End of file, after the closer: in no module.
    expect(session.completions("/main.hex", closed.length)).toEqual([]);
    // A file leaving its last module open runs to EOF and completes normally,
    // which is the asymmetry: the tidier shape is the one that loses.
    const open = closed.replace("end module Helper\n", "");
    const { session: unclosed } = sessionOf({ "/main.hex": open });
    expect(unclosed.completions("/main.hex", open.length).length).toBeGreaterThan(0);

    // Above the first header: the parser folds the stray item into the module
    // the header opens, so the occurrence index holds it and hover answers —
    // while the section's span starts at the header, so completions do not.
    const stray = "let stray: Int = 1\n\nmodule Main\n\nexport let n: Int = 1\n";
    const { session: strayed } = sessionOf({ "/main.hex": stray });
    expect(strayed.hover("/main.hex", at(stray, "stray"))).toMatchObject({ name: "stray" });
    expect(strayed.completions("/main.hex", at(stray, "stray"))).toEqual([]);
  });

  test("offers the under-claim refactor in the file's first module", () => {
    const { session } = sessionOf({ "/main.hex": TYPED });
    const site = at(TYPED, "a) = {");
    const actions = session.codeActions("/main.hex", { start: site, end: site });
    expect(actions.map(({ title }) => title.slice(0, 20)))
      .toEqual(["Declare `Box(+a)` — "]);
    expect(actions[0]?.kind).toBe("refactor");
  });
});

describe("menuTitle (Declarations Preamble §1.3)", () => {
  test("capitalises a lower-case first letter, Unicode-aware", () => {
    expect(menuTitle("import `Rat`")).toBe("Import `Rat`");
    expect(menuTitle("write `->!`")).toBe("Write `->!`");
    expect(menuTitle("écrire")).toBe("Écrire");
  });

  test("leaves a title that opens with code or a capital as written", () => {
    expect(menuTitle("`x` as a pun")).toBe("`x` as a pun");
    expect(menuTitle("Infer return type")).toBe("Infer return type");
  });

  test("strips one closing period and keeps a closing ellipsis", () => {
    expect(menuTitle("rename `x`.")).toBe("Rename `x`");
    expect(menuTitle("extract to function...")).toBe("Extract to function...");
    expect(menuTitle("extract to function…")).toBe("Extract to function…");
  });
});
