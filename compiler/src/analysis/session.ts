/**
 * A persistent analysis session: the compiler-side service an editor talks to.
 *
 * `compileProject` is a batch: hand it every file, get a whole project back. An
 * editor instead holds a file set that changes one keystroke at a time and asks
 * questions about positions. This class is the adapter between those two shapes,
 * and it is the API `language-server/README.md` reserves for the compiler — the
 * server owns the protocol, this owns the language.
 *
 * It is deliberately free of any filesystem or process API. The host decides
 * what a workspace contains and pushes text in; the session never reads a file.
 *
 * ## Positions
 *
 * Every position crossing this API is a UTF-16 offset into the named file, which
 * is the compiler's own coordinate system (`Source.File`). Converting an editor's
 * line/character pair happens once, in the host, so this layer never carries two
 * coordinate systems at the same time.
 *
 * ## Staleness
 *
 * Analysis is recomputed lazily and wholly: any file change discards it, and the
 * next question rebuilds it. `version` increments on every mutation, so a host
 * that started a request before an edit can tell that the answer it is holding
 * no longer describes the text the user is looking at.
 *
 * Whole-project recompilation is the deliberate starting point rather than a
 * placeholder, and most of what it used to cost is gone. Every compile carries
 * all of `Hex` (#829), which was the bulk of the work; `compileProject` keeps
 * that checked prefix for the life of the process (#987), so an edit re-checks
 * the workspace's own modules and — in a workspace that *is* the standard
 * library — the member it edited and the seats after it.
 *
 * Reusing the workspace's own modules is the next step and not this one: it
 * would have to guess at what is worth keeping before any query exists to say.
 * When a real workspace makes that false, the seam is here: only `#analyze`
 * decides what to rebuild.
 */

import * as Diagnostics from "../support/diagnostics.js";
import * as Source from "../support/source.js";
import type * as LaidOut from "../syntax/laid-out/index.js";
import type * as Lexed from "../syntax/lexed/index.js";
import type * as Resolved from "../syntax/resolved/index.js";
import * as Typed from "../syntax/typed/index.js";
import { lex } from "../passes/lexer/lexer.js";
import { applyLayout } from "../passes/layout/layout.js";
import { codePointBefore, isIdentifierContinue } from "../support/identifiers.js";
import { importInsertionOffset, insertedLine } from "../support/import-placement.js";
import {
  compileProject,
  specifierFor,
  type CompiledModule,
  type ProjectOptions,
} from "../project.js";
import type { ProgramPackage } from "../packages.js";
import { moduleInterface } from "../passes/resolver/resolver.js";
import { displayModuleName, moduleImportLine } from "../packages.js";

/** One module that exports a spelling, as `exportersOf` answers (Modules §5.1). */
export interface ModuleExporter {
  /** The source file the module was written in, for the `#texts` filter. */
  readonly path: string;
  /** Its full name (Packages §2.3) — what the offered import line names. */
  readonly name: string;
}
import {
  collectOccurrences,
  targetKey,
  type Occurrence,
  type Target,
} from "../queries/occurrences.js";
import { collectTypeOccurrences, type TypeOccurrence } from "../queries/type-occurrences.js";
import { DocumentationIndex } from "../queries/documentation.js";
import { collectSemanticTokens, type SemanticToken } from "../queries/semantic-tokens.js";
import { collectParameterNames, type ParameterNames } from "../queries/parameter-names.js";
import { collectSymbolFacts, type SymbolFacts } from "../queries/symbol-facts.js";
import {
  parameterSites,
  siteAt,
  underClaims,
  underClaimTitle,
  varianceHover,
} from "../queries/variance-claims.js";
import { collectCompletions, type Completion } from "../queries/completions.js";
import { signatureHelpAt, type SignatureHelp } from "../queries/signature-help.js";
import { inlayHints, type InlayHint } from "../queries/inlay-hints.js";
import { regexGroupHints, regexHoverAt } from "../queries/regex-groups.js";
import type { RegexGroup } from "../regex-literals.js";
import {
  type ExpressionType,
  type ExpressionTypeInput,
  expressionHoverRanges,
  expressionTypeAt,
  expressionTypeOfSelection,
  selectedExpression,
} from "../queries/expression-types.js";
import { forEachTypedExpression } from "../queries/typed-walk.js";
import { selectionRangesAt } from "../queries/syntax-nodes.js";
import { matchFunctionRefactorings } from "../queries/match-function.js";
import { recordPunRefactorings } from "../queries/record-puns.js";
import { matchArmRefactorings } from "../queries/match-arms.js";
import { typeAliasRefactorings } from "../queries/type-aliases.js";
import { type WrittenTypeRefactoring, writtenTypeRefactorings } from "../queries/written-types.js";
import { dotQualifiedRefactorings } from "../queries/dot-qualified.js";
import { pipeCallRefactorings } from "../queries/pipe-calls.js";
import { type ExtractLet, extractLet, shownAlone } from "../queries/extract-let.js";
import { type ExtractFunction, extractFunction } from "../queries/extract-function.js";
import { snippetOf, type Snippet } from "./snippet.js";
import { EMPTY_ARM_BLOCK } from "../passes/parser/parser.js";
import { destructSplits } from "../passes/checker/checker.js";
import {
  planReturnAnnotation,
  refusedAnnotation,
  type ReturnAnnotationPlan,
  type ReturnAnnotationResult,
} from "../queries/return-annotation.js";

/** A span together with the path of the file it lies in. */
export interface Location {
  readonly path: string;
  readonly span: Source.Span;
}

export interface Definition extends Location {
  readonly target: Target;
  readonly name: string;
}

export interface Reference extends Location {
  readonly target: Target;
  readonly name: string;
  readonly isDefinition: boolean;
}

export interface Hover {
  /**
   * The name the answer describes; absent when the answer is an expression's
   * type, at an operator, a bracket, a literal or a keyword, or for a selection
   * (`hoverSelection`).
   */
  readonly name?: string;
  /**
   * What the name denotes, absent for a name the occurrence index has no
   * identity for — an `honor` member, a record field, a `type` alias, a
   * constraint's `type` member, an implied-type binding. Those are
   * documentable positions (`spec/doc-comments.md` §4.2) whose documentation is
   * the whole of what there is to say about them; see `hover`.
   */
  readonly target?: Target;
  /** Present for values the checker gave a scheme; absent for types themselves. */
  readonly displayedType?: string;
  /**
   * `displayedType` with its parameters under the names the declaration gives
   * them, the line hover shows (Functions §5.1): `(n: Int) -> Int` beside
   * `Int -> Int`. Absent where the declaration names none, or where nothing
   * declares a parameter list — `let g = f`, a parameter that holds a function.
   */
  readonly signature?: string;
  /**
   * The gloss (Effects §10): the outer arrow's two colours in words, naming
   * the callbacks a colour passes through, captured ones by their owners;
   * absent for a face whose outer arrow is `->`.
   */
  readonly colourOwners?: readonly string[];
  /** The declaration's documentation as Markdown, when it carries any. */
  readonly documentation?: string;
  /**
   * For an expression's type: the type the checker converted the expression to
   * where it stands, when it did (`Vector(Int)` taken as a `Seq(Int)`).
   */
  readonly convertedTo?: string;
  /**
   * The text the answer describes, for the editor to highlight: the identifier,
   * the expression a selection names, or the run of text under the pointer.
   */
  readonly span: Source.Span;
}

/** One replacement, and the file it lies in. An insertion is an empty span. */
export interface ActionEdit extends Location {
  readonly replacement: string;
  /**
   * The same edit as a snippet, its stand-ins selected in turn, for an editor
   * that takes one (`snippetOf`): present where the repair writes stand-ins
   * and a snippet can write what it writes.
   */
  readonly snippet?: Snippet;
}

/**
 * A repair the session offers against a diagnostic.
 *
 * `disabled` is the code-action shape of a `RenameRefusal`, and exists for the
 * same reason: the interesting answers are the ones where the repair is real,
 * obvious to the user, and not safe to make. Dropping those silently leaves a
 * user waiting for a lightbulb that never comes with nothing to explain why, so
 * a refused action is still returned, carrying the sentence that says what
 * stopped it. An action that carries `disabled` carries no edits.
 */
export interface CodeAction {
  readonly title: string;
  /**
   * The diagnostic this answers, for a host that shows the two together.
   *
   * Absent for an action that answers no diagnostic: a refactor. One is the
   * offer to claim the variance an opaque type's representation supports,
   * which exists because Hexagon has no warning tier: an under-claim is not
   * wrong, so nothing reports it, and the offer has nothing to attach itself to
   * (closure doc §8.2). The others are the rewrites the dev asks for.
   */
  readonly diagnostic?: Diagnostics.Diagnostic;
  /**
   * Which family the action belongs to. A repair for a diagnostic is a quick
   * fix. The variance offer is a refactor, since it changes what a declaration
   * promises rather than fixing something broken, and so is a rewrite between
   * forms the spec defines as one another.
   */
  readonly kind?: "quickfix" | "refactor";
  readonly edits: readonly ActionEdit[];
  readonly disabled?: string;
  /** A repair the compiler offered only as a suggestion (`Diagnostics.Fix.suggestion`): never preferred. */
  readonly suggestion?: true;
  /** A repair that writes stand-ins (`Diagnostics.Fix.placeholders`): never preferred. */
  readonly placeholders?: true;
  /**
   * The repair an editor may apply on its own ("Auto Fix"): every quick fix that
   * can be applied and is neither a suggestion nor a writer of stand-ins. A report with a fix for each side
   * of a contradiction has two, and the editor asks which (doctrine 8): it never
   * picks a side, and never a "perhaps" (Declarations Preamble §1.1).
   */
  readonly preferred?: true;
}

/** How a host asks for code actions. */
export interface CodeActionRequest {
  /**
   * The dev asked for them, from a menu or a key, rather than the editor asking
   * on its own as the caret moves to decide whether to show its light bulb.
   * The rewrites between forms the spec defines as one another are offered
   * only then, as TypeScript offers its own rewrites.
   */
  readonly invoked?: boolean;
}

/**
 * A region of one file, in the session's own coordinates, closed at both ends —
 * a caret is `start === end`, and one sitting immediately after a name is still
 * on it, as everywhere else here.
 */
export interface OffsetRange {
  readonly start: number;
  readonly end: number;
}

/**
 * A rename the session will not perform, with the reason to show the user.
 *
 * A refusal is a result, not an error: every one of them describes something the
 * user can act on — a name the project does not own, a spelling Hexagon will not
 * read as the same kind of name, an edit that would change what the code means.
 * Silently doing the rename anyway is the failure mode this type exists to
 * prevent, because a rename is the one request whose damage is invisible until
 * much later.
 */
export interface RenameRefusal {
  readonly refused: string;
}

/** One span to replace, and the file it lies in. */
export interface RenameEdit extends Location {
  /**
   * The text to write, where it is **not** the plan's `newName`.
   *
   * Present only on an edit to a name **derived** from the one being renamed:
   * a literal `extern enum`'s generated `fromJsT`/`toJsT` (Foreign Enums §5.2)
   * spell the type name they were derived from, so renaming `Direction` to
   * `Way` has to write `fromJsWay` at every use of `fromJsDirection`. Absent
   * everywhere else, which is every edit a rename made before this existed.
   */
  readonly replacement?: string;
}

export interface RenamePlan {
  readonly newName: string;
  /**
   * Ordered by file, then by position; never overlapping. Each edit writes
   * `newName` unless it carries a `replacement` of its own.
   */
  readonly edits: readonly RenameEdit[];
}

export type RenameResult = RenamePlan | RenameRefusal;

/** The identifier a rename would start from, for the editor to pre-fill. */
export interface RenameSubject {
  readonly name: string;
  readonly span: Source.Span;
}

export function refused(result: RenameResult | RenameSubject): result is RenameRefusal {
  return "refused" in result;
}

/**
 * One package of the dependency closure, as a *session* holds it.
 *
 * `ProjectOptions` takes each package's files; a session takes their **paths**,
 * because the session owns file identity: a path it holds has one
 * `Source.FileId` for the life of the session (see `#fileIds`), and a host
 * minting a second `Source.File` for the same text would make two spans in one
 * file look like spans in two. So a dependency's sources are pushed in with
 * `setFile` like every other file, and this says which of them belong to which
 * package.
 */
export interface SessionPackage {
  readonly record: ProgramPackage;
  /** The session paths of this package's own source files. */
  readonly paths: readonly string[];
}

/** `ProjectOptions` as a session takes them — its packages by path, above. */
export interface SessionOptions extends Omit<ProjectOptions, "packages" | "roots"> {
  readonly packages?: readonly SessionPackage[];
}

export class AnalysisSession {
  #options: SessionOptions;
  readonly #texts = new Map<string, string>();
  /**
   * One identity per path, held even across a removal. Spans are compared by
   * file id all through the compiler, so a path that changed identity whenever
   * it was closed and reopened would make two spans in the same file look like
   * spans in different ones. Staleness is `version`'s job, not the id's.
   */
  readonly #fileIds = new Map<string, Source.FileId>();
  /** Files with an identity here that are not compiled — see `referenceFile`. */
  readonly #references = new Map<number, Source.File>();
  #nextFileId = 0;
  #version = 0;
  #analysis: Analysis | undefined;
  /** See `#packageNameOf`; rebuilt when the option set changes and never else. */
  #packageNameByPath: Map<string, string | undefined> | undefined;

  constructor(options: SessionOptions = {}) {
    this.#options = options;
  }

  /** Increments on every file-set mutation; stable while only queries run. */
  get version(): number {
    return this.#version;
  }

  /**
   * Replaces the compilation options.
   *
   * A host usually learns what kind of project it has *after* opening a session
   * on it — the configuration is a file in the workspace, so it has to be read
   * like any other — and that file can then change while the session is open.
   * Options are therefore not fixed at construction. Changing them invalidates
   * analysis exactly as a file change does, because they can change what every
   * answer is: `packageName` is the first segment of every module's full name
   * (Packages §2.3), and `dependencies` is what Modules §2.2's first-segment
   * rule reads.
   */
  configure(options: SessionOptions): void {
    if (sameOptions(this.#options, options)) return;
    this.#options = options;
    this.#packageNameByPath = undefined;
    this.#invalidate();
  }

  /**
   * The package whose **own source** a file is, by name (Packages §2.2), or the
   * project's `packageName` for a file no package claims.
   *
   * A session holds a dependency's sources beside the project's, and a sentence
   * or a repair drawn about one of them is read inside *that* package: §3.3
   * refuses a package qualifying its own module, so `import Acme.Lib` offered
   * inside `Acme` is a line the next compile rejects. Anything this session
   * says about a *file* therefore asks this, rather than reaching for the
   * project's own name — which is the right answer only for the project's own
   * files.
   */
  #packageNameOf(path: string): string | undefined {
    if (this.#packageNameByPath === undefined) {
      const byPath = new Map<string, string | undefined>();
      for (const { record, paths } of this.#options.packages ?? []) {
        for (const held of paths) byPath.set(normalizePath(held), record.name);
      }
      this.#packageNameByPath = byPath;
    }
    const normalized = normalizePath(path);
    return this.#packageNameByPath.has(normalized)
      ? this.#packageNameByPath.get(normalized)
      : this.#options.packageName;
  }

  get paths(): readonly string[] {
    return [...this.#texts.keys()];
  }

  /** Adds a file or replaces its text. A no-op change still invalidates nothing. */
  setFile(path: string, text: string): void {
    const normalized = normalizePath(path);
    if (this.#texts.get(normalized) === text) return;
    this.#texts.set(normalized, text);
    if (!this.#fileIds.has(normalized)) {
      this.#fileIds.set(normalized, Source.fileId(this.#nextFileId));
      this.#nextFileId += 1;
    }
    this.#invalidate();
  }

  removeFile(path: string): void {
    const normalized = normalizePath(path);
    if (!this.#texts.delete(normalized)) return;
    this.#invalidate();
  }

  /**
   * Gives a file an identity here **without compiling it** — a `hexagon.json`
   * a report has to point at (Packages §7's whole-program seat, D3).
   *
   * A report about a package other than the one being read has one place to
   * send its reader, and it is that package's manifest: the offending package
   * has no source the reader can act on, and its `name` is the thing to change.
   * A label is a span, a span names its file by number, and `pathOfFile` has to
   * answer for that number or the editor silently drops the related
   * information — so the manifest needs an identity in this session, and it
   * must not become a compilation unit, being JSON.
   *
   * Registering the same path again re-reads it under the identity it already
   * has, so a manifest edited while the workspace is open keeps one identity
   * for the life of the session, exactly as a source file does.
   */
  referenceFile(path: string, text: string): Source.File {
    const normalized = normalizePath(path);
    let id = this.#fileIds.get(normalized);
    if (id === undefined) {
      id = Source.fileId(this.#nextFileId);
      this.#fileIds.set(normalized, id);
      this.#nextFileId += 1;
    }
    const file = new Source.File(id, normalized, text);
    this.#references.set(Number(id), file);
    // Registering a path invalidates nothing, new or not: nothing here is
    // compiled, and a span into it reaches the compiler as an *option*, whose
    // own change is what invalidates. A fresh identity used to be different —
    // it raised the floor the compile minted injected modules above — and since
    // #987 the members of `Hex` take their file identities from a reserved
    // range instead, so the two allocators cannot meet.
    return file;
  }

  /**
   * The path a compiler file identity belongs to. Spans name files by number,
   * so a host rendering a span that points somewhere else — a diagnostic's
   * secondary label, most often — needs this to say where.
   */
  pathOfFile(fileId: Source.FileId): string | undefined {
    return this.#analyze().pathOf(fileId) ?? this.#references.get(Number(fileId))?.path;
  }

  /** Diagnostics for one file, empty for a file the session does not hold. */
  diagnostics(path: string): readonly Diagnostics.Diagnostic[] {
    return this.#analyze().diagnosticsByPath.get(normalizePath(path)) ?? [];
  }

  /**
   * Diagnostics for every file the session holds, including the files that
   * produced none. A host publishing diagnostics needs the empty entries too:
   * they are how an editor learns that a file's previous errors are gone.
   */
  allDiagnostics(): ReadonlyMap<string, readonly Diagnostics.Diagnostic[]> {
    const analysis = this.#analyze();
    const result = new Map<string, readonly Diagnostics.Diagnostic[]>();
    for (const path of this.#texts.keys()) {
      result.set(path, analysis.diagnosticsByPath.get(path) ?? []);
    }
    return result;
  }

  /**
   * Where the name at this offset is declared.
   *
   * More than one answer is possible and correct: a record name denotes both a
   * type and its constructor, and a constraint name can in principle be declared
   * in several modules. Returning both beats picking one silently.
   */
  definitions(path: string, offset: number): readonly Definition[] {
    const analysis = this.#analyze();
    const found: Definition[] = [];
    const seen = new Set<string>();
    for (const occurrence of analysis.occurrencesAt(normalizePath(path), offset)) {
      for (const definition of analysis.byTarget(occurrence.target)) {
        if (definition.role !== "definition") continue;
        const key = `${targetKey(definition.target)}@${spanKey(definition.span)}`;
        if (seen.has(key)) continue;
        seen.add(key);
        found.push({
          target: definition.target,
          name: definition.name,
          path: analysis.pathOf(definition.span.fileId) ?? "",
          span: definition.span,
        });
      }
    }
    return found.filter(({ path: found }) => found !== "");
  }

  /** Every occurrence of what the name at this offset denotes, declaration included. */
  references(
    path: string,
    offset: number,
    options: { readonly includeDeclaration?: boolean } = {},
  ): readonly Reference[] {
    const includeDeclaration = options.includeDeclaration ?? true;
    const analysis = this.#analyze();
    const found: Reference[] = [];
    const seen = new Set<string>();
    for (const occurrence of analysis.occurrencesAt(normalizePath(path), offset)) {
      for (const other of analysis.byTarget(occurrence.target)) {
        const isDefinition = other.role === "definition";
        if (isDefinition && !includeDeclaration) continue;
        const key = `${targetKey(other.target)}@${spanKey(other.span)}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const owner = analysis.pathOf(other.span.fileId);
        if (owner === undefined) continue;
        found.push({ target: other.target, name: other.name, path: owner, span: other.span, isDefinition });
      }
    }
    return found.sort((left, right) =>
      left.path.localeCompare(right.path) ||
      left.span.start.offset - right.span.start.offset
    );
  }

  /**
   * What the name at this offset is. When several occurrences share the offset —
   * a record's name is its type and its constructor — the one carrying a type
   * wins, because that is the answer with something to say.
   *
   * Documentation joins whatever the occurrence index found: the declaration
   * under the cursor when the cursor is on one, and otherwise the declaration
   * this name denotes, so a use site shows what its definition documents
   * (`spec/doc-comments.md` §8). The order matters because the second question
   * is answered by identity, and one identity in Hexagon is not always one
   * declaration: a constraint *is* its name project-wide (`targetKey`), so
   * `byTarget` on one returns every same-named constraint in the workspace. It
   * also matters where the two disagree honestly — the constraint in an `honor`
   * head is a reference to the constraint *and* the name the block's own
   * documentation is filed under, and the block the cursor is inside wins.
   *
   * A documented name the index has no identity for is still answered, with the
   * documentation alone. That is the only way §8's "every documentable
   * position" holds: an `honor` member, a record field, a `type` alias, and an
   * implied type's name on either side of `honor` all
   * resolve to nothing the index can name, so hover would otherwise be silent
   * exactly where the `.d.ts` is silent too and documentation is all there is.
   */
  hover(path: string, offset: number): Hover | undefined {
    const normalized = normalizePath(path);
    const analysis = this.#analyze();
    const candidates = analysis.occurrencesAt(normalized, offset);
    // Ahead of the occurrence index because a type parameter in a declaration
    // head has no occurrence identity at all — it is a name in a binder, not a
    // reference — so nothing else here can answer about one. Hover shows both
    // facts: the declared claim, and what the representation supports (§8.2).
    const variance = this.#varianceHover(analysis, normalized, offset);
    if (variance !== undefined) return variance;
    // For the same reason: a hole is not a name, so nothing in the occurrence
    // index denotes one, and hover is the hole's only reporting channel.
    const hole = this.#holeHover(analysis, normalized, offset);
    if (hole !== undefined) return hole;
    if (candidates.length === 0) {
      // Last, because a name is hover's own (what it denotes, documented): an
      // expression's type answers only where nothing above does, at an
      // operator, a bracket, a literal or a keyword.
      return this.#documentedName(analysis, normalized, offset) ?? this.#literalHover(
        analysis,
        normalized,
        offset,
        this.#expressionHover(analysis, normalized, offset, (input) => expressionTypeAt(input, offset)),
      );
    }
    const typed = candidates
      .map((occurrence) => {
        const shown = analysis.typeOccurrenceAt(normalized, occurrence.span);
        return {
          occurrence,
          displayedType: shown?.displayedType,
          signature: shown === undefined ? undefined : signatureOf(analysis, occurrence.target, shown),
          colourOwners: shown?.colourOwners,
        };
      })
      .sort((left, right) => Number(right.displayedType !== undefined) - Number(left.displayedType !== undefined));
    const best = typed[0]!;
    const documentation = analysis.documentation.at(best.occurrence.span) ??
      this.#documentationOf(analysis, best.occurrence.target, best.occurrence.span.fileId);
    return {
      name: best.occurrence.name,
      target: best.occurrence.target,
      span: best.occurrence.span,
      ...(best.displayedType === undefined ? {} : { displayedType: best.displayedType }),
      ...(best.signature === undefined ? {} : { signature: best.signature }),
      ...(best.colourOwners === undefined ? {} : { colourOwners: best.colourOwners }),
      ...(documentation === undefined ? {} : { documentation }),
    };
  }

  /**
   * The type of the expression a selection names, `[start, end)`: Rust's range
   * hover, OCaml's type enclosing (`queries/expression-types.ts`).
   *
   * A host asks this instead of `hover` when the pointer is inside a selection
   * that is not empty. The protocol's hover carries only a position, so the
   * host sends the selection itself: the VS Code extension, as Rust's does, and
   * the Playground. The answer is the type alone, at this place: a name
   * selected whole shows the type it has here, its instance, where `hover`
   * shows its declaration's face and documentation. A selection drawn
   * backwards, its end before its start, is the same text.
   */
  hoverSelection(path: string, start: number, end: number): Hover | undefined {
    const normalized = normalizePath(path);
    const analysis = this.#analyze();
    const [from, to] = start <= end ? [start, end] : [end, start];
    return this.#expressionHover(
      analysis,
      normalized,
      from,
      (input) => expressionTypeOfSelection(input, from, to),
    );
  }

  /**
   * What "Expand Selection" grows through from each offset: the pieces of the
   * text around it, innermost first, each wider than the one before
   * (`selectionRangesAt`). An offset outside every module has none.
   */
  selectionRanges(path: string, offsets: readonly number[]): readonly (readonly OffsetRange[])[] {
    const normalized = normalizePath(path);
    const analysis = this.#analyze();
    return offsets.map((offset) => {
      const module = analysis.moduleAt(normalized, offset);
      return module === undefined ? [] : selectionRangesAt(module.source, module.parsed, offset).map(offsetsOf);
    });
  }

  /**
   * A literal handed to `Regex.compile` answers about its groups (`regex.md`
   * §5, `queries/regex-groups.ts`): on a group, that group, over its own span;
   * elsewhere in the literal, its groups in order. The literal's type stays
   * the first line. Anywhere else, the expression's hover as it is.
   */
  #literalHover(analysis: Analysis, path: string, offset: number, expression: Hover | undefined): Hover | undefined {
    const module = analysis.moduleAt(path, offset);
    if (module === undefined || expression === undefined) return expression;
    const regex = regexHoverAt(module.source, module, analysis.regexGroups, offset);
    return regex === undefined ? expression : { ...expression, span: regex.span, documentation: regex.documentation };
  }

  /** An expression's type, read from the module the offset is in, as a hover. */
  #expressionHover(
    analysis: Analysis,
    path: string,
    offset: number,
    answer: (input: ExpressionTypeInput) => ExpressionType | undefined,
  ): Hover | undefined {
    const module = analysis.moduleAt(path, offset);
    if (module === undefined) return undefined;
    const found = answer({ file: module.source, parsed: module.parsed, typed: module.typed });
    if (found === undefined) return undefined;
    return {
      span: found.span,
      displayedType: found.displayedType,
      ...(found.colourOwners === undefined ? {} : { colourOwners: found.colourOwners }),
      ...(found.convertedTo === undefined ? {} : { convertedTo: found.convertedTo }),
    };
  }

  /**
   * A parameterized `opaque` declaration's parameter, hovered.
   *
   * Only for a declaration written in *this* file: the spans come from the
   * declaration head, and an imported declaration's head is in another file.
   */
  #varianceHover(analysis: Analysis, path: string, offset: number): Hover | undefined {
    const fileId = this.#fileIds.get(path);
    const typed = analysis.moduleAt(path, offset)?.typed;
    if (fileId === undefined || typed === undefined) return undefined;
    const site = siteAt(typed, fileId, offset);
    if (site === undefined) return undefined;
    return {
      name: site.parameter.name,
      span: site.span,
      documentation: varianceHover(site),
    };
  }

  /**
   * A type hole, hovered: what inference filled it with
   * (`decisions-ml-dialect-annotations-2026-08.md` §7).
   *
   * The answer has no `target` — a hole denotes nothing the index can name — so
   * it renders as the bare `_: T`, which is exactly the sentence wanted. There
   * is no documentation to attach: a hole is not a declaration.
   */
  #holeHover(analysis: Analysis, path: string, offset: number): Hover | undefined {
    const fileId = this.#fileIds.get(path);
    const typed = analysis.moduleAt(path, offset)?.typed;
    if (fileId === undefined || typed === undefined) return undefined;
    // A hole with no width is one the compiler wrote (`throw` named as a value).
    const hole = typed.typeHoles.find(({ span }) =>
      span.fileId === fileId && span.start.offset !== span.end.offset &&
      offset >= span.start.offset && offset <= span.end.offset
    );
    if (hole === undefined) return undefined;
    // Displayed where the hole stands (Effects §10, #873).
    const face = Typed.displayFace(
      hole.scheme,
      Typed.colourContextAt(typed),
    );
    return {
      name: "_",
      span: hole.span,
      displayedType: face.type,
      ...(face.owners.length === 0 ? {} : { colourOwners: face.owners }),
    };
  }

  /**
   * What the declaration of an identity documents, wherever it was declared.
   *
   * The asking file's own declarations are preferred over any other file's, and
   * that is not a tie-break for tidiness. A value, a union, a record and a
   * foreign type each have an identity minted once for the project, so their
   * `byTarget` sets name one declaration and the preference never fires. A
   * *constraint* has no identity beyond its spelling — `targetKey` keys it by
   * name — so two unrelated modules declaring `Shown` share one target, and
   * without this an undocumented constraint would hover with a stranger's
   * documentation, which is worse than hovering with none. A file that declares
   * the name nowhere still falls back to the rest, since that is the only
   * reading under which the compiler resolved the name at all.
   */
  #documentationOf(
    analysis: Analysis,
    target: Target,
    asking: Source.FileId,
  ): string | undefined {
    const definitions = analysis
      .byTarget(target)
      .filter(({ role }) => role === "definition");
    const here = definitions.filter(({ span }) => span.fileId === asking);
    for (const occurrence of here.length > 0 ? here : definitions) {
      const found = analysis.documentation.at(occurrence.span);
      if (found !== undefined) return found;
    }
    return undefined;
  }

  /**
   * A documented declaration's own name at this offset, and nothing else.
   *
   * The name is read from the text rather than carried on the documentation:
   * the span is the name, so slicing it is not a guess about meaning — and a
   * file this session no longer holds is answered with nothing rather than with
   * an empty name.
   */
  #documentedName(analysis: Analysis, path: string, offset: number): Hover | undefined {
    const fileId = this.#fileIds.get(path);
    const text = this.#texts.get(path);
    if (fileId === undefined || text === undefined) return undefined;
    const found = analysis.documentation.covering(fileId, offset);
    if (found === undefined) return undefined;
    return {
      name: text.slice(found.span.start.offset, found.span.end.offset),
      span: found.span,
      documentation: found.content,
    };
  }

  /**
   * Where in one file `hover` has something to say — the whole set, so a host
   * can ask once instead of once per position.
   *
   * For a host with a pointer this is not needed: the user hovers, the provider
   * asks, and an empty answer draws nothing. It exists for a host that has to
   * open the hover *itself* — the Playground on iPadOS, where there is no
   * pointer and the caret is the only thing that moves — and which therefore has
   * to decide whether to open one before it has an answer to show.
   *
   * The five sources below are `hover`'s own five, read from the same arrays
   * with the same containment rule, so the two agree by construction. That is
   * the whole point of the method: the Playground previously gated on the type
   * occurrence table, which answers a different question and so both over- and
   * under-fired (#254). A gate derived from anything but the answer drifts from
   * it, and this one cannot be derived from anything else without saying so
   * here.
   *
   * Order is not reproduced. `hover` short-circuits — a variance site wins
   * outright, and a documented name is consulted only where the occurrence index
   * is silent — but the *set of offsets it answers at* is the plain union of the
   * five, and that set is all a gate needs.
   *
   * The fifth, an expression's type, answers in runs of text rather than at
   * names, and `expressionHoverRanges` gives exactly the offsets it answers at:
   * a run's characters, and the offset just past it where a caret rests after a
   * `)`.
   *
   * Every span returned lies in the queried file, which is worth knowing rather
   * than assuming: `collectOccurrences` drops any span whose file is not the
   * module's (`#publish`), a variance site's span is checked against `fileId`,
   * and the documentation index is bucketed by file. A host may therefore map
   * these back to its own coordinates using the path it asked about. They are
   * not deduplicated or merged: a record's name is both a type and a
   * constructor, so overlap is normal and a gate does not care.
   */
  hoverSpans(path: string): readonly OffsetRange[] {
    const normalized = normalizePath(path);
    const analysis = this.#analyze();
    const spans: OffsetRange[] = [];
    const fileId = this.#fileIds.get(normalized);
    if (fileId !== undefined) {
      // Each branch carries the guard its answer carries — `#varianceHover` and
      // `#holeHover` need a typed tree, `#documentedName` needs the text it
      // slices the name out of — rather than one guard covering both, so a file
      // the session holds only half of gates exactly where it would answer. The
      // typed half runs over **every** module the file declares (Modules §2.2),
      // since a variance site or a hole in any of them is a position the hover
      // answers at.
      for (const { source, parsed, typed } of analysis.modulesIn(normalized)) {
        for (const site of parameterSites(typed, fileId)) spans.push(offsetsOf(site.span));
        for (const hole of typed.typeHoles) {
          if (hole.span.fileId === fileId && hole.span.start.offset !== hole.span.end.offset) {
            spans.push(offsetsOf(hole.span));
          }
        }
        for (const range of expressionHoverRanges({ file: source, parsed, typed })) spans.push(range);
      }
      if (this.#texts.has(normalized)) {
        for (const name of analysis.documentation.namesIn(fileId)) {
          spans.push(offsetsOf(name.span));
        }
      }
    }
    for (const occurrence of analysis.occurrencesIn(normalized)) {
      spans.push(offsetsOf(occurrence.span));
    }
    return spans;
  }

  /**
   * What each name in one file means, for colouring by resolution.
   *
   * Empty for a file the session does not hold, which is the same answer a file
   * with no names gives — an editor that asked about a file this session has
   * never seen should get its grammar's colours, not an error.
   */
  semanticTokens(path: string): readonly SemanticToken[] {
    const analysis = this.#analyze();
    return collectSemanticTokens(
      analysis.occurrencesIn(normalizePath(path)),
      analysis.symbolFacts,
    );
  }

  /**
   * What could be written at this offset.
   *
   * Answered against whatever the last analysis produced, which for a buffer
   * mid-keystroke is a tree with errors in it — that is the normal case for this
   * request rather than a degraded one, and the scope record survives it because
   * the resolver writes each region down as it opens it.
   */
  completions(path: string, offset: number): readonly Completion[] {
    const normalized = normalizePath(path);
    const text = this.#texts.get(normalized);
    if (text === undefined) return [];
    const analysis = this.#analyze();
    // The module the caret is inside (Modules §2.2): what may be written here is
    // that module's scope, and a file's other modules are strangers to it.
    const module = analysis.moduleAt(normalized, offset);
    const resolved = module?.resolved;
    if (resolved === undefined) return [];
    return collectCompletions({
      text,
      offset,
      resolved,
      facts: analysis.symbolFacts,
      docs: analysis.documentation,
      ...(module?.typed === undefined ? {} : { typed: module.typed }),
    });
  }

  /**
   * The call whose arguments the caret is in: the callee's face as hover shows
   * it, its parameters, and which one the caret is on (`signatureHelpAt`).
   *
   * Like `completions`, asked of a buffer mid-keystroke, and for the same
   * reason it can answer: the parser keeps a call it could not close, and the
   * checker types it.
   */
  signatureHelp(path: string, offset: number): SignatureHelp | undefined {
    const normalized = normalizePath(path);
    const text = this.#texts.get(normalized);
    if (text === undefined) return undefined;
    const analysis = this.#analyze();
    const typed = analysis.moduleAt(normalized, offset)?.typed;
    if (typed === undefined) return undefined;
    return signatureHelpAt({
      text,
      offset,
      typed,
      typeOccurrenceAt: (span) => analysis.typeOccurrenceAt(normalized, span),
      documentationOf: (symbol) => analysis.symbolFacts.get(Number(symbol))?.documentation,
      parameterNamesOf: (symbol) => analysis.parameterNamesOf(symbol),
    });
  }

  /**
   * The inlay hints of one file, or of the offsets `[start, end]` of it a host
   * shows (`queries/inlay-hints.ts`): each declaration's types where they could
   * be written, and its colour in words where they could not
   * (LANGUAGE-SERVER-D3.md), and each capturing group's number in a literal
   * handed to `Regex.compile` (`queries/regex-groups.ts`). A file of several
   * modules has each one's.
   */
  inlayHints(path: string, range?: OffsetRange): readonly InlayHint[] {
    const normalized = normalizePath(path);
    const text = this.#texts.get(normalized);
    const fileId = this.#fileIds.get(normalized);
    if (text === undefined || fileId === undefined) return [];
    const analysis = this.#analyze();
    const modules = analysis.modulesIn(normalized);
    if (modules.length === 0) return [];
    const lexed = lex(new Source.File(fileId, normalized, text));
    // A literal's group numbers (`regex.md` §5) join the types and colours,
    // in the order of the text.
    const groups = modules.flatMap((module) => regexGroupHints(module, analysis.regexGroups))
      .filter(({ offset }) => range === undefined || (range.start <= offset && offset <= range.end))
      .map(({ offset, label, tooltip }): InlayHint => ({ offset, label, kind: "regexGroup", tooltip }));
    const faces = modules.flatMap(({ parsed, typed }) =>
      inlayHints({ parsed, typed, lexed, ...(range === undefined ? {} : { range }) })
    );
    return groups.length === 0 ? faces : [...faces, ...groups].sort((left, right) => left.offset - right.offset);
  }

  /**
   * What could be repaired, or rewritten, in this region of one file.
   *
   * The repairs answer diagnostics, so their work is bounded by the errors the
   * user can already see. That bound is what makes the expensive one
   * affordable: an inferred return type is offered only after being compiled and
   * compared, and nothing compiles unless the caret is on the error it fixes.
   *
   * Two sources feed it. A diagnostic may carry its own `fixes`, written where
   * the problem was found — the lexer's redirect from a JavaScript-spelled block
   * comment to `{- … -}` is one — and those are decided already, so they pass
   * straight through. The rest are computed here, needing the whole project.
   *
   * The refactorings answer none: the variance an opaque type could claim, and
   * the rewrites between forms the spec defines as one another, offered where
   * the range is on the form (`queries/pipe-calls.ts`).
   */
  codeActions(path: string, range: OffsetRange, request: CodeActionRequest = {}): readonly CodeAction[] {
    const normalized = normalizePath(path);
    const analysis = this.#analyze();
    const here = analysis.diagnosticsByPath.get(normalized) ?? [];
    const actions: CodeAction[] = [];
    const asked = here.filter((diagnostic) => touches(diagnostic.primary, range));

    // The import insert is asked once per *spelling*, the way the annotation
    // planner below is asked once per place: one range can hold several
    // refusals of one name — `<a: Scale, b: Scale>` is two, and a file with
    // three uses of an unimported type is three — and every one of them wants
    // the identical line. Keeping the **first** is what makes the dedupe more
    // than tidying: `asked` is in source order, so the surviving offer is the
    // one seated above the earliest refused use, and therefore above all of
    // them (see `importInsertionOffset` on the local reading of §5.1).
    const offered = new Set<string>();
    // The same dedupe one tier down, for the fixes the **compiler** wrote.
    // Since #829 every seat of one refused spelling carries the same insert —
    // same range, same text (Modules §5.1's one edit per module) — so a range
    // covering two of them holds two identical repairs, and offering both would
    // put two indistinguishable lightbulbs on one line. Keyed by the edit
    // rather than by the title, because two repairs sharing a title and
    // differing in what they write are two repairs.
    const written = new Set<string>();
    for (const diagnostic of asked) {
      for (const fix of diagnostic.fixes ?? []) {
        const edits = locate(analysis, fix.edits, (path) => this.#texts.get(path));
        // Every fix a diagnostic carries is a repair for that diagnostic, so
        // the family is settled here rather than at each seat that writes one.
        if (edits === undefined) continue;
        const key = `${fix.message}\u0000${
          edits.map(({ path, span, replacement }) =>
            `${path}:${span.start.offset}:${span.end.offset}:${replacement}`
          ).join("\u0000")
        }`;
        if (written.has(key)) continue;
        written.add(key);
        actions.push({
          title: fix.message,
          diagnostic,
          kind: "quickfix",
          edits,
          ...(fix.suggestion ? { suggestion: true } : {}),
          ...(fix.placeholders ? { placeholders: true } : {}),
        });
      }
      // Destruct on a `match` with no arms (the checker's `destructs`): the
      // arms, as the repair for the parser's report of the missing block,
      // which stands on the `match` and its subject.
      if (diagnostic.message === EMPTY_ARM_BLOCK) {
        for (const { typed } of analysis.modulesIn(normalized)) {
          for (const { span, fix } of typed.destructs ?? []) {
            if (span.start.offset !== diagnostic.primary.start.offset) continue;
            const edits = locate(analysis, fix.edits, (path) => this.#texts.get(path));
            if (edits !== undefined) actions.push({ title: fix.message, diagnostic, kind: "quickfix", edits, placeholders: true });
          }
        }
      }
      if (diagnostic.renameRepair !== undefined) {
        const rename = this.#renameAction(normalized, diagnostic, diagnostic.renameRepair.newName);
        if (rename !== undefined) actions.push(rename);
      }
      const repair = diagnostic.importModuleRepair;
      if (repair === undefined) continue;
      const spelling = `${repair.namespace}:${repair.name}`;
      if (offered.has(spelling)) continue;
      offered.add(spelling);
      // The compiler tier already wrote this line, and it came through `fixes`
      // above (§5.1's applied-edit obligation, #829): the workspace tier's one
      // question — *which module* — is answered, and a second offer would write
      // the import twice.
      if (repair.applied === true) continue;
      const insert = this.#importModuleAction(analysis, normalized, diagnostic);
      if (insert !== undefined) actions.push(insert);
    }

    // Asked once per *place* rather than once per diagnostic. More than one
    // error can caret one declaration — a missing signature and an undeclared
    // constraint both do — so the same repair is reachable from either, and
    // computing it twice would mean lexing and compiling twice to offer it once.
    const planning = this.#annotationPlanner(analysis, normalized, here);
    const planned = new Set<number>();
    for (const diagnostic of asked) {
      const plan = planning(diagnostic.primary.start.offset);
      if (plan === undefined || !plan.exported) continue;
      if (planned.has(plan.binding.start.offset)) continue;
      planned.add(plan.binding.start.offset);
      if (refusedAnnotation(plan)) {
        actions.push({ title: RETURN_ANNOTATION_TITLE, diagnostic, edits: [], disabled: plan.refused });
        continue;
      }
      const objection = this.#verifyAnnotation(normalized, plan);
      actions.push({
        title: RETURN_ANNOTATION_TITLE,
        diagnostic,
        edits: objection === undefined
          ? plan.edits.map((edit) => ({ path: normalized, ...edit }))
          : [],
        ...(objection === undefined ? {} : { disabled: objection }),
      });
    }

    // The variance offer, which answers no diagnostic (closure doc §8.2). The fix
    // text is the computed truth the compiler already holds from §6.3's
    // machinery, so applying it is one keystroke and cannot be wrong: the claim
    // being offered is exactly the one verification would accept.
    const fileId = this.#fileIds.get(normalized);
    if (fileId !== undefined) {
      for (const { typed } of analysis.modulesIn(normalized)) {
        for (
          const site of underClaims(
            typed,
            fileId,
            (span) => touches(span, range),
          )
        ) {
          actions.push({
            title: underClaimTitle(site),
            kind: "refactor",
            edits: [{
              path: normalized,
              span: site.span,
              replacement: `${site.parameter.computed === "co" ? "+" : "-"}${site.parameter.name}`,
            }],
          });
        }
      }
      // The refactorings that trade one form for another the spec defines as
      // the same (a pipe is its call, Operators §8), each checked by
      // parsing what it leaves (`queries/same-reading.ts`). Only when asked:
      // nearly every line has a call, so offered unasked they would light the
      // editor's bulb on every line.
      for (const { source, parsed, resolved, typed, name } of request.invoked === true ? analysis.modulesIn(normalized) : []) {
        // Destruct on a variable or `_` in an arm's pattern: the arm once per
        // case that reaches it there (the checker's `destructSplits`).
        for (const { fix } of destructSplits(typed, range.start, range.end)) {
          const edits = locate(analysis, fix.edits, (path) => this.#texts.get(path));
          if (edits !== undefined) actions.push({ title: fix.message, kind: "refactor", edits });
        }
        for (
          const refactoring of [
            ...pipeCallRefactorings(source, parsed, range.start, range.end),
            ...matchFunctionRefactorings(source, parsed, range.start, range.end),
            ...recordPunRefactorings(source, parsed, range.start, range.end),
            ...matchArmRefactorings(source, parsed, typed, range.start, range.end),
            ...typeAliasRefactorings(source, parsed, range.start, range.end, {
              resolved,
              moduleNamed: (fullName) => analysis.moduleNamed(fullName),
              importName: (fullName) => displayModuleName(fullName, this.#packageNameOf(normalized)),
            }),
            ...dotQualifiedRefactorings(source, parsed, typed, range.start, range.end, {
              here: name,
              homeOf: (symbol) => analysis.homeOf(symbol),
              importName: (fullName) => displayModuleName(fullName, this.#packageNameOf(normalized)),
            }),
          ]
        ) {
          if (refactoring.edit === undefined) {
            actions.push({ title: refactoring.title, kind: "refactor", edits: [], disabled: refactoring.disabled });
            continue;
          }
          const { edit, elsewhere = [], placeholders } = refactoring;
          const span = source.span(edit.start, edit.end);
          const snippet = placeholders === undefined
            ? undefined
            : snippetOf(source, { span, replacement: edit.replacement, placeholders });
          actions.push({
            title: refactoring.title,
            kind: "refactor",
            edits: [
              { path: normalized, span, replacement: edit.replacement, ...(snippet === undefined ? {} : { snippet }) },
              ...elsewhere.map(({ start, end, replacement }) => ({ path: normalized, span: source.span(start, end), replacement })),
            ],
          });
        }
        // The selected expression named by a `let` (`queries/extract-let.ts`),
        // checked by compiling it.
        if (range.start < range.end) {
          const extract = extractLet({
            file: source,
            parsed,
            typed,
            resolved,
            start: range.start,
            end: range.end,
            fileOfModule: (moduleName) => analysis.fileIdOfModule(moduleName),
          });
          if (extract !== undefined) actions.push(this.#extractAction(normalized, source, letExtract(extract)));
          // The selected expression made a function's body (`queries/extract-function.ts`).
          const lifted = extractFunction({
            file: source,
            parsed,
            typed,
            resolved,
            start: range.start,
            end: range.end,
            fileOfModule: (moduleName) => analysis.fileIdOfModule(moduleName),
          });
          if (lifted !== undefined) actions.push(this.#extractAction(normalized, source, functionExtract(lifted)));
        }
        // A type written down where a hint stands, or a written one removed
        // (`queries/written-types.ts`): each checked by compiling it.
        const text = this.#texts.get(normalized);
        if (text === undefined) continue;
        const lexed = lex(new Source.File(fileId, normalized, text));
        for (
          const refactoring of writtenTypeRefactorings({
            parsed,
            typed,
            resolved,
            lexed,
            laidOut: applyLayout(lexed),
            diagnostics: here,
            offset: range.start,
            fileOfModule: (moduleName) => analysis.fileIdOfModule(moduleName),
          })
        ) {
          if (refactoring.edits === undefined) {
            actions.push({ title: refactoring.title, kind: "refactor", edits: [], disabled: refactoring.disabled });
            continue;
          }
          const edits = refactoring.edits.map(({ start, end, replacement }) => ({
            path: normalized,
            span: source.span(start, end),
            replacement,
          }));
          const objection = this.#verifyWrittenTypes(normalized, refactoring);
          actions.push({
            title: refactoring.title,
            kind: "refactor",
            edits: objection === undefined ? edits : [],
            ...(objection === undefined ? {} : { disabled: objection }),
          });
        }
      }
    }
    const answered = actions.map((action): CodeAction =>
      action.kind === "refactor" || action.disabled !== undefined || action.suggestion === true ||
        action.placeholders === true
        ? action
        : { ...action, preferred: true }
    );

    // Every repair of one family in the file at once, offered beside each of
    // them once there are two. Each is the one repair its report offers: a
    // report with a repair for each side of a contradiction is the writer's
    // to choose (doctrine 8), and where only one side can be repaired from the
    // call, as where a written type binds (#1314), that side is the report's
    // own. Each rewrites only its own calls' marks, and wraps a reading's
    // value where its `?` goes, so they compose: what the file then reports
    // is what the program with them applied one by one reports (Effects
    // §4.4). A further report the repaired program draws is its own, answered
    // as any is.
    const asker = asked.find((diagnostic) => familyRepair(diagnostic) !== undefined);
    if (asker !== undefined) {
      const { family: kind } = familyRepair(asker)!;
      const family = here.filter((diagnostic) => familyRepair(diagnostic)?.family === kind);
      if (family.length > 1) {
        answered.push({
          title: FIX_ALL_TITLES[kind],
          diagnostic: asker,
          kind: "quickfix",
          edits: family
            .flatMap((diagnostic) => locate(analysis, familyRepair(diagnostic)!.edits) ?? [])
            .sort((left, right) => left.span.start.offset - right.span.start.offset),
        });
      }
    }
    // Every action is a menu item, so its title is a title (Declarations
    // Preamble §1.3), whatever wrote it: a fix's message is a phrase where it
    // was written, and only here does it become one.
    return answered.map((action) => ({ ...action, title: menuTitle(action.title) }));
  }

  /**
   * The rename a refusal names as its repair (`Diagnostic.renameRepair`;
   * Exceptions §2's ending rule): the declaration under the report and every
   * use of it, planned and verified exactly as an editor's own rename is. A
   * rename the session will not make is offered refused, with its reason,
   * rather than dropped — the repair is real and the report names it.
   */
  #renameAction(
    path: string,
    diagnostic: Diagnostics.Diagnostic,
    newName: string,
  ): CodeAction | undefined {
    const result = this.rename(path, diagnostic.primary.start.offset, newName);
    if (result === undefined) return undefined;
    const title = `rename to \`${newName}\``;
    if (refused(result)) {
      return { title, diagnostic, kind: "quickfix", edits: [], disabled: result.refused };
    }
    return {
      title,
      diagnostic,
      kind: "quickfix",
      edits: result.edits.map(({ path: owner, span, replacement }) => ({
        path: owner,
        span,
        replacement: replacement ?? result.newName,
      })),
    };
  }

  /**
   * The workspace tier of Modules §5.1's **module-import repair family** — the
   * one code action all three seats share (#577).
   *
   * The split the two tiers are drawn on is what makes this method small. The
   * compiler already decided that this refusal names the module import as a
   * repair, and said so in a marker rather than in a sentence to be re-read
   * (`Diagnostics.Diagnostic.importModuleRepair`); the only thing left that the
   * compiler could not know is *which module* — a question about the workspace,
   * which is exactly what a session holds and a batch compile does not.
   *
   * Which is why the tier is **skipped** where the compiler did know: a
   * type-not-module refusal that reached the type's home names the module in
   * its message and now carries the line as an applied edit of its own (§5.1,
   * §10's row; the marker's `applied`). Nothing here could improve on that, and
   * offering a second lightbulb would write the import twice. What is left for
   * this tier is the arm §10 leaves it — "a spelling no reached module exports
   * → the workspace tier names the candidates".
   *
   * The inventory rule is the family's own, followed here as it is in every
   * message that names repairs: **one** exporter is the case worth acting on,
   * and the edit is offered applied. Several make the choice the author's, so
   * the action is returned refused rather than dropped, naming the candidates —
   * the `disabled` shape this file already uses for a repair that is real,
   * obvious, and not the tooling's to make. None at all is silence: there is no
   * import line to write, and a wrong guess would be worse than a lightbulb that
   * never comes.
   *
   * **A candidate is a file the workspace supplied.** `#texts` is exactly that
   * set, and testing membership in it is the filter — not a classification by
   * *basename*, which would drop a user's own `/lib/Prelude.hex` along with the
   * compiler's. The distinction is load-bearing rather than defensive:
   * `compileProject` returns every module the program *reached*, and
   * a program that reaches `Prelude.hex` — one mention of a prelude name does
   * it — puts a compiler-injected module in the inventory. Offering it would
   * write `import Prelude as Ordering` into the user's source,
   * which repairs nothing (`` module `Ordering` does not export `rank` ``) and
   * emits `import * as Ordering from "./Hex/Prelude.js"` into their JavaScript.
   * Injected sources are not what the user wrote, and nothing here may hand one
   * to them to type.
   *
   * The module being edited is never its own candidate either. A module cannot
   * import itself, and a spelling it exports *and* fails to resolve is a
   * different fault than a missing import (a `Name.` seat over its own type is
   * rule 1's message, and its repair is not an import at all).
   */
  #importModuleAction(
    analysis: Analysis,
    path: string,
    diagnostic: Diagnostics.Diagnostic,
  ): CodeAction | undefined {
    const repair = diagnostic.importModuleRepair;
    const text = this.#texts.get(path);
    if (repair === undefined || text === undefined) return undefined;
    const exporters = analysis
      .exportersOf(repair.name, repair.namespace)
      .filter((exporter) => exporter.path !== path && this.#texts.has(exporter.path));
    if (exporters.length === 0) return undefined;
    // The package this action's reader is in — every module name below is
    // spelled as they must write it.
    const requesting = this.#packageNameOf(path);
    const title = `import \`${repair.name}\``;
    if (exporters.length > 1) {
      return {
        title,
        diagnostic,
        kind: "quickfix",
        edits: [],
        disabled: `${exporters.length} modules export a ${repair.namespace} ` +
          `\`${repair.name}\`: ` +
          exporters
            .map((exporter) => `\`${displayModuleName(exporter.name, requesting)}\``)
            .join(", ") +
          " — write the import for the one you mean.",
      };
    }
    // #829: a module import names a module and carries no path, so the line is
    // complete as written — the workspace tier's remaining job is *which*
    // module, not where its file sits.
    //
    // The alias is the **refused spelling**, and carrying it is what makes the
    // edit a repair rather than a gesture at one (#577): the caret is on a bare
    // `Scale`, and only `import Metric as Scale` makes that bare name resolve —
    // through §5.1 rule 2's companion fallback, whose door is the alias.
    // `moduleImportLine` drops the clause where the module's declared name is
    // already the spelling, so the companion idiom's line stays `import Scale`.
    // The package whose source **this file** is (`#packageNameOf`), not the
    // project's: a session holds a dependency's sources too, and Packages §3.3
    // refuses a package qualifying its own module — `import Acme.Lib` inside
    // `Acme` is a line the compiler rejects, so the segment §3.2 elides is
    // elided here.
    const importLine = moduleImportLine(exporters[0]!.name, repair.name, requesting);
    // Placed inside the **refused use's own** module (Modules §2.2): a file's
    // modules are strangers, so the line belongs under the header of the one
    // that cannot resolve the name, never under the file's first. And no
    // placement at all in a headerless file (`importInsertionOffset`): the line
    // has no module to sit in, and the seat it would take is the one the
    // parser's own "every file declares its module" repair writes at.
    const offset = insertionOffsetOf(
      analysis.moduleAt(path, diagnostic.primary.start.offset)?.resolved,
      text,
      diagnostic.primary.start.offset,
    );
    if (offset === undefined) return undefined;
    const file = new Source.File(this.#fileIds.get(path)!, path, text);
    return {
      title,
      diagnostic,
      kind: "quickfix",
      edits: [{
        path,
        span: file.span(offset, offset),
        // A whole line (`insertedLine`), as the compiler tier writes it: one
        // rule for the line, one rule for how it ends, and one rule for the
        // file whose last line ends with nothing.
        replacement: insertedLine(text, offset, importLine),
      }],
    };
  }

  /**
   * Asks about the return type of the declaration at an offset, lexing the file
   * at most once however many times it is asked.
   *
   * The token stream is the only record of where a parameter list closes and
   * nothing keeps one: compilation discards it, and holding every file's would
   * cost the whole workspace to answer about one line. Once per request is the
   * middle position, and it is not paid at all by a request that turns out to
   * have no declaration under it.
   */
  #annotationPlanner(
    analysis: Analysis,
    path: string,
    diagnostics: readonly Diagnostics.Diagnostic[],
  ): (offset: number) => ReturnAnnotationResult | undefined {
    const text = this.#texts.get(path);
    const fileId = this.#fileIds.get(path);
    if (text === undefined || fileId === undefined) return () => undefined;
    let lexed: Lexed.File | undefined;
    let laidOut: LaidOut.File | undefined;
    // The trees are read per offset rather than once for the file: a file
    // declares as many modules as it likes (Modules §2.2), and the declaration
    // being annotated belongs to the one the offset is inside. The lexing below
    // stays per *file*, which is what it was measured to be worth.
    return (offset) => {
      const module = analysis.moduleAt(path, offset);
      if (module === undefined) return undefined;
      lexed ??= lex(new Source.File(fileId, path, text));
      laidOut ??= applyLayout(lexed);
      return planReturnAnnotation({
        resolved: module.resolved,
        typed: module.typed,
        lexed,
        laidOut,
        diagnostics,
        offset,
        fileOfModule: (moduleName) => analysis.fileIdOfModule(moduleName),
      });
    };
  }

  /**
   * Re-analyses the project with the annotation written, and objects unless it
   * changed nothing but the error it repairs.
   *
   * The same doctrine as `#verifyRename`, for a related reason. A type
   * annotation is not a comment: **a type variable written in an annotation is
   * rigid while that definition is checked** (Functions §4.1), so writing down
   * what inference derived can restrict what the definition is allowed to mean.
   * Deciding by hand when that matters means reimplementing generalization in a
   * place nothing keeps honest, so the edit is made and the compiler is asked.
   *
   * Two things have to hold. **The function's type must not change** — compared
   * as the checker renders it, which normalizes variable names, so an
   * alpha-equivalent scheme compares equal. And **no diagnostic may appear that
   * was not there before**, anywhere in the project, since a signature is a
   * promise to every caller.
   *
   * Diagnostics carreting the declaration's own name are the exception, and are
   * counted rather than compared: the whole point of the edit is to change one
   * of them, since the checker's message names what is *still* missing, so
   * completing a signature that also lacks parameter types rewrites the message
   * instead of removing it. Comparing those messages would read the repair as a
   * new error every time it half-worked.
   *
   * The count is what keeps that exception from being a hole, and it is a weak
   * guard rather than a strong one: an error that *replaced* another on the same
   * name passes it. Telling the two apart means knowing which diagnostic is the
   * one being repaired, and a `Diagnostic` has no identity beyond its text — so
   * the honest fix is a code on the diagnostic itself, which is worth having for
   * more than this and belongs to no one slice. No input found so far reaches
   * even the weak version; it is here because the exception above is real, not
   * because a failure was observed.
   */
  #verifyAnnotation(path: string, plan: ReturnAnnotationPlan): string | undefined {
    const probe = new AnalysisSession(this.#options);
    for (const [owner, text] of this.#texts) {
      probe.setFile(owner, owner === path ? applyEdits(text, plan.edits) : text);
    }
    const written = `Writing \`: ${plan.annotation}\``;

    const declaration = plan.binding.start.offset;
    // Both halves matter, though only one of them can be reached today: an
    // offset names a place only together with a file, and a diagnostic in
    // another module can start at the same one. Nothing currently gets there,
    // because an edit that leaves this function's type alone cannot add a
    // diagnostic to a module that only sees the type.
    const onDeclaration = (owner: string, diagnostic: Diagnostics.Diagnostic): boolean =>
      owner === path && diagnostic.primary.start.offset === declaration;
    const split = (all: ReadonlyMap<string, readonly Diagnostics.Diagnostic[]>) => {
      const elsewhere = new Map<string, readonly Diagnostics.Diagnostic[]>();
      const here: string[] = [];
      for (const [owner, diagnostics] of all) {
        elsewhere.set(owner, diagnostics.filter((diagnostic) => !onDeclaration(owner, diagnostic)));
        for (const diagnostic of diagnostics) {
          if (onDeclaration(owner, diagnostic)) here.push(diagnostic.message);
        }
      }
      return { elsewhere, here };
    };

    const before = split(this.allDiagnostics());
    const after = split(probe.allDiagnostics());
    const was = diagnosticTally(before.elsewhere, []);
    for (const [key, appearance] of diagnosticTally(after.elsewhere, [])) {
      if ((was.get(key)?.count ?? 0) >= appearance.count) continue;
      return Diagnostics.closeSentence(`${written} would break \`${appearance.path}\`: ${appearance.message}`);
    }
    if (after.here.length > before.here.length) {
      const fresh = after.here.find((message) => !before.here.includes(message));
      return Diagnostics.closeSentence(
        `${written} would report a new problem with \`${plan.name}\`` + (fresh === undefined ? "" : `: ${fresh}`),
      );
    }

    const now = probe.#analyze().schemeAt(path, declaration);
    const meant = this.#analyze().schemeAt(path, declaration);
    if (now === undefined) {
      // The declaration stopped existing: no input reaches this, since a broken
      // body is refused before any of it is compiled, and the two shapes of edit
      // add an annotation to a signature that already parsed. It is the answer
      // to "compare the two types" when there is no second type, and guessing
      // that no news is good news is the wrong default for that question.
      return `${written} would leave \`${plan.name}\` without a type at all.`;
    }
    if (meant !== undefined && now !== meant) {
      return `${written} would change the type of \`${plan.name}\` from \`${meant}\` to \`${now}\`.`;
    }
    return undefined;
  }

  /**
   * Re-analyses the project with a type written down or removed, and objects
   * unless all three hold (WRITE-DOWN-TYPES.md, reading 2): no report appears
   * anywhere that was not there before; every face in the module renders as
   * it did; and the type of every name the module declares is the same.
   *
   * `#verifyAnnotation`'s doctrine, widened. A written type binds, so writing
   * one can change what a definition means, and removing one hands a decision
   * from the text to inference, which can decide otherwise with no report and
   * no change of face: removing `: Float` from `let m: Float = n` makes `m` an
   * `Int`. So every name the module declares is compared, its locals and
   * parameters as well as its faces, each found again where the edit moved
   * it.
   *
   * Each declaration's names are lettered as one (`Typed.Letters`), so a tie
   * between two of them is compared too: removing `: a` from `y` in
   * `(x: a, y: a) => x` leaves `x` and `y` each `a` on its own, and unties
   * them.
   *
   * The reports that a signature is incomplete are counted rather than
   * compared, as `#verifyAnnotation`'s on its declaration are: writing a piece
   * of an exported function's signature changes what that report says, and
   * may end it.
   */
  #verifyWrittenTypes(path: string, refactoring: Extract<WrittenTypeRefactoring, { edits: readonly unknown[] }>): string | undefined {
    const text = this.#texts.get(path);
    const fileId = this.#fileIds.get(path);
    if (text === undefined || fileId === undefined) return undefined;
    const source = new Source.File(fileId, path, text);
    const edits = refactoring.edits.map(({ start, end, replacement }) => ({ span: source.span(start, end), replacement }));
    const probe = new AnalysisSession(this.#options);
    for (const [owner, written] of this.#texts) {
      probe.setFile(owner, owner === path ? applyEdits(written, edits) : written);
    }
    const { doing } = refactoring;

    const split = (all: ReadonlyMap<string, readonly Diagnostics.Diagnostic[]>) => {
      const others = new Map<string, readonly Diagnostics.Diagnostic[]>();
      const incomplete: string[] = [];
      for (const [owner, diagnostics] of all) {
        others.set(owner, diagnostics.filter(({ incompleteSignature }) => incompleteSignature !== true));
        for (const diagnostic of diagnostics) {
          if (diagnostic.incompleteSignature === true) incomplete.push(diagnostic.message);
        }
      }
      return { others, incomplete };
    };
    const before = split(this.allDiagnostics());
    const after = split(probe.allDiagnostics());
    const was = diagnosticTally(before.others, []);
    for (const [key, appearance] of diagnosticTally(after.others, [])) {
      if ((was.get(key)?.count ?? 0) >= appearance.count) continue;
      return Diagnostics.closeSentence(
        appearance.path === path
          ? `${doing} would report a new problem: ${appearance.message}`
          : `${doing} would break \`${appearance.path}\`: ${appearance.message}`,
      );
    }
    if (after.incomplete.length > before.incomplete.length) {
      const fresh = after.incomplete.find((message) => !before.incomplete.includes(message)) ?? after.incomplete[0]!;
      return Diagnostics.closeSentence(`${doing} would report a new problem: ${fresh}`);
    }

    // Where the edit moved each name: past every edit that ends at or before it.
    const moved = (offset: number): number =>
      refactoring.edits.reduce(
        (at, { start, end, replacement }) => end <= offset ? at + replacement.length - (end - start) : at,
        offset,
      );
    const now = namesByOffset(probe.#analyze().modulesIn(path));
    for (const declaration of declaredNames(this.#analyze().modulesIn(path))) {
      const after = declaration.map(({ bindingSpan }) => now.get(moved(bindingSpan.start.offset)));
      const was = shownTogether(declaration);
      const is = shownTogether(after);
      for (const [at, symbol] of declaration.entries()) {
        // A name the edit took away would have been reported: the edits write
        // and remove types, never names.
        if (is[at] !== was[at]) {
          return `${doing} would change the type of \`${symbol.name}\` from \`${was[at]}\` to \`${is[at] ?? "nothing"}\`.`;
        }
      }
    }
    return undefined;
  }

  /**
   * Why a call an edit writes converts an argument where it hands it on, if
   * it does: a name handed to a parameter its body made more general is
   * widened at the call (Friendly Numerics §4), so what the body computes in
   * one type it would compute in the wider one. `let extracted(d, i) = d + i *
   * i`, called with an `Int` `i` and a `BigInt` `d`, would square `i` as a
   * `BigInt`, where it stood it squared an `Int`.
   */
  #convertedArgument(
    probe: AnalysisSession,
    path: string,
    spans: readonly { readonly start: number; readonly end: number }[],
    doing: string,
  ): string | undefined {
    if (spans.length === 0) return undefined;
    const wanted = new Set(spans.map(({ start, end }) => `${start}:${end}`));
    let found: string | undefined;
    for (const { typed, source } of probe.#analyze().modulesIn(path)) {
      forEachTypedExpression(typed, (expression) => {
        if (found !== undefined || !wanted.has(`${expression.span.start.offset}:${expression.span.end.offset}`)) return;
        const inner = expression.kind === "WidenNat" || expression.kind === "WidenInt" ||
            expression.kind === "WidenBigInt" || expression.kind === "WidenDec"
          ? expression.value
          : expression.kind === "Call" && expression.callee.span.start.offset === expression.callee.span.end.offset
          ? expression.arguments[0]
          : undefined;
        if (inner === undefined) return;
        const shown = (type: Typed.Type): string =>
          shownAlone({ variables: [...Typed.collectTypeVariables(type)], constraints: [], type });
        const name = source.text.slice(expression.span.start.offset, expression.span.end.offset);
        found = `${doing} would widen \`${name}\` where the call hands it on, from \`${shown(inner.type)}\` to \`${
          shown(expression.type)
        }\`, so the body would compute in the wider type.`;
      });
    }
    return found;
  }

  /**
   * Extract into a `let` or into a function as an action: the first of its
   * candidates that compiles keeping everything, or refused with the reason.
   *
   * Each candidate is compiled, and kept only where no report appears anywhere
   * that was not there before, every name the module declares keeps its type,
   * each found again where the edit moved it, as `#verifyWrittenTypes` asks,
   * and the new name's use, or the call, has the type the expression had
   * there (plan decision 3). At the use, not at the definition: a `let` that
   * generalizes is instantiated again at its use, which is no change. So too
   * the names a function's body declares, which its parameters generalize
   * there and its call instantiates again at the types it is handed. The
   * candidate that writes fewest types comes first, so a type is written only
   * where the expression on its own would have another: `x * y` named in a
   * function whose result is a `BigInt` multiplies `BigInt`s where it stands
   * and `Int`s on its own. A lone integer literal is the exception, its type
   * left unwritten: on its own it is an `Int`, widened where it is used, which
   * is the same number.
   */
  #extractAction(path: string, source: Source.File, extract: Extraction): CodeAction {
    const { title } = extract;
    if (extract.candidates === undefined) return { title, kind: "refactor", edits: [], disabled: extract.disabled };
    let objection: string | undefined;
    for (const candidate of extract.candidates) {
      const { doing } = extract;
      const { start, end, replacement } = candidate.edit;
      const probe = new AnalysisSession(this.#options);
      for (const [owner, written] of this.#texts) {
        probe.setFile(owner, owner === path ? written.slice(0, start) + replacement + written.slice(end) : written);
      }
      const before = diagnosticTally(this.allDiagnostics(), []);
      const after = diagnosticTally(probe.allDiagnostics(), []);
      let refused: string | undefined;
      for (const [key, appearance] of after) {
        if ((before.get(key)?.count ?? 0) >= appearance.count) continue;
        refused = Diagnostics.closeSentence(
          appearance.path === path
            ? `${doing} would report a new problem: ${appearance.message}`
            : `${doing} would break \`${appearance.path}\`: ${appearance.message}`,
        );
        break;
      }
      // A report that goes away is a program read another way too.
      if (refused === undefined && extract.keepsReports) {
        for (const [key, appearance] of before) {
          if ((after.get(key)?.count ?? 0) >= appearance.count) continue;
          refused = Diagnostics.closeSentence(`${doing} would take away a report: ${appearance.message}`);
          break;
        }
      }
      if (refused === undefined) refused = this.#convertedArgument(probe, path, candidate.arguments, doing);
      const now = namesByOffset(probe.#analyze().modulesIn(path));
      if (refused === undefined) {
        for (const declared of declaredNames(this.#analyze().modulesIn(path))) {
          const declaration = declared.filter(({ bindingSpan }) => !extract.body(bindingSpan.start.offset));
          const after = declaration.map(({ bindingSpan }) => {
            const moved = candidate.moved(bindingSpan.start.offset);
            return moved === undefined ? undefined : now.get(moved);
          });
          const was = shownTogether(declaration);
          const is = shownTogether(after);
          const changed = declaration.findIndex((_, at) => is[at] !== was[at]);
          if (changed === -1) continue;
          refused = `${doing} would change the type of \`${declaration[changed]!.name}\` from \`${was[changed]}\` to \`${is[changed] ?? "nothing"}\`.`;
          break;
        }
      }
      if (refused === undefined) {
        // At the use, where a definition that generalizes is instantiated again.
        const [module] = probe.#analyze().modulesIn(path);
        const use = module === undefined
          ? undefined
          : selectedExpression({ file: module.source, parsed: module.parsed, typed: module.typed }, candidate.use.start, candidate.use.end);
        const alone = use === undefined
          ? undefined
          : shownAlone({ variables: [...Typed.collectTypeVariables(use.type)], constraints: [], type: use.type });
        if (alone !== extract.seat && !(extract.literal && !candidate.typesResult)) {
          refused = `On its own its type would be \`${alone ?? "nothing"}\`, not the \`${extract.seat}\` it has here` +
            (extract.unwritable === undefined ? "." : `, and the type cannot be written: ${extract.unwritable}.`);
        }
      }
      if (refused === undefined) {
        const span = source.span(start, end);
        const snippet = snippetOf(source, { span, replacement, placeholders: candidate.placeholders });
        return {
          title,
          kind: "refactor",
          edits: [{ path, span, replacement, ...(snippet === undefined ? {} : { snippet }) }],
        };
      }
      // The last refusal is the one to show: a written type's says why writing it did not help.
      objection = refused;
    }
    return { title, kind: "refactor", edits: [], disabled: objection ?? "It could not be checked." };
  }

  /**
   * The identifier a rename at this offset would rewrite, or the reason it
   * cannot be.
   *
   * `undefined` and a refusal are different answers and the host must keep them
   * apart: `undefined` means there is no name here, where an editor should say
   * nothing at all, while a refusal means there is one and something is wrong
   * with renaming it, which the user needs told.
   */
  prepareRename(path: string, offset: number): RenameSubject | RenameRefusal | undefined {
    const subject = this.#renameSubject(path, offset);
    if (subject === undefined || "refused" in subject) return subject;
    return { name: subject.name, span: subject.span };
  }

  /**
   * Every edit that renaming the name at this offset would make, or the reason
   * the session will not make them.
   */
  rename(path: string, offset: number, newName: string): RenameResult | undefined {
    const subject = this.#renameSubject(path, offset);
    if (subject === undefined || "refused" in subject) return subject;
    if (newName === subject.name) return { newName, edits: [] };

    const spelling = checkNewName(subject.name, newName);
    if (spelling !== undefined) return spelling;

    // The subject's own mentions take `newName`; a derived name's take their own
    // prefix plus it (Foreign Enums §5.2 — `fromJsDirection` becomes
    // `fromJsWay`). Both go into one map so verification, offset mapping and the
    // published plan all see one edit list.
    const byPath = new Map<string, Rewrite[]>();
    const record = (mention: RenameEdit, replacement: string): void => {
      const bucket = byPath.get(mention.path);
      if (bucket === undefined) byPath.set(mention.path, [{ span: mention.span, replacement }]);
      else bucket.push({ span: mention.span, replacement });
    };
    for (const mention of subject.mentions) record(mention, newName);
    for (const group of subject.derived ?? []) {
      for (const mention of group.mentions) record(mention, `${group.prefix}${newName}`);
    }
    for (const rewrites of byPath.values()) {
      rewrites.sort((left, right) => left.span.start.offset - right.span.start.offset);
    }

    const objection = this.#verifyRename(subject.name, byPath, newName);
    if (objection !== undefined) return objection;

    return {
      newName,
      edits: [...byPath]
        .sort(([left], [right]) => left.localeCompare(right))
        .flatMap(([owner, rewrites]) =>
          rewrites.map(({ span, replacement }) => ({
            path: owner,
            span,
            ...(replacement === newName ? {} : { replacement }),
          }))
        ),
    };
  }

  /**
   * What a rename at this offset would move: the identities under the cursor and
   * every mention of them this project owns.
   */
  #renameSubject(path: string, offset: number): SubjectOfRename | RenameRefusal | undefined {
    const analysis = this.#analyze();
    const normalized = normalizePath(path);
    const innermost = analysis.occurrencesAt(normalized, offset)[0];
    if (innermost === undefined) return undefined;
    const name = innermost.name;
    // Foreign Enums §5.2: a generated conversion's name is derived from the
    // enum's local type name and is not chosen, so the name under the cursor
    // cannot move on its own — the type it comes from is the thing to rename,
    // and renaming that rewrites this site (see `#derivedMentions`). Answered
    // here rather than left to the "no declaration" refusal below, which is
    // about the compiler's built-in constraints and says nothing an author of
    // one of these could act on.
    const generated = this.#generatedOrigin(analysis, normalized, innermost.target);
    if (generated !== undefined) {
      return {
        refused:
          `\`${name}\` is generated from \`extern enum ${generated}\` ` +
          "(Foreign Enums §5.2), so its spelling is not chosen — rename the " +
          `type \`${generated}\`, and every use of this name follows.`,
      };
    }
    // One offset can carry more than one identity — a record's name is its type
    // and its constructor — and both have to move, or the declaration stops
    // agreeing with itself.
    const targets = analysis
      .occurrencesAt(normalized, offset)
      .filter((occurrence) => occurrence.name === name)
      .map(({ target }) => target);
    const mentions: RenameEdit[] = [];
    const seen = new Set<string>();
    // A name with **no definition occurrence anywhere the session can see** has
    // no declaration to rename. The pre-registered constraints are the case
    // that reaches it in practice (Constraints §5.1.1): `Eq`, `Ord`, `Show` and
    // `Hash` are declared in Hexagon — `stdlib/Eq.hex` and its siblings, each
    // an `export constraint` — *and* known to the checker, which is what lets a
    // project name them without importing anything and why a compile that never
    // loaded their module still resolves every mention. What the refusal
    // reports is the second fact: nothing here holds their declaration, so
    // rewriting the mentions would detach every instance from a declaration
    // this session cannot move.
    //
    // Asked of every spelling, not only the one under the cursor. An alias's
    // declaration is spelled differently *by definition* — that is what makes it
    // an alias — so testing the filtered set would report `import {two as deux}`
    // as having no declaration and refuse a rename that is perfectly ordinary.
    //
    // And asked **before** the mention walk, because the walk's own refusal
    // needs the answer: with no definition occurrence there is no declaring
    // module, and the not-owned sentence below would have only a *mentioner* to
    // name — the fault Modules §1 and §10's row exist to forbid ("a module that
    // merely mentions the name is never the one named"). A checker-known
    // constraint reached that arm and was told it is declared in
    // `Hex.Ordering`, whose `derives (Eq, Show)` is one mention of the word.
    const definition = this.#definitionOf(analysis, targets);
    if (definition === undefined) {
      return {
        refused: `\`${name}\` is built into the compiler, so it has no declaration to rename.`,
      };
    }
    // The declaring module, worked out **here** rather than at the seat that
    // prints it: it is a fact about the declaration, and nothing the walk finds
    // can change it. Settled outside the loop, the refusal below has no
    // occurrence-derived module name within reach to print — which is the fault
    // §10's row forbids, kept as an absence rather than as a rule the loop has
    // to remember.
    //
    // By its **full name** (Packages §2.3), which is the one place a report
    // spells `Hex.` rather than dropping it (§7.6): the sentence says the module
    // is not the project's, and the package segment is what says whose it is.
    //
    // No path fallback beside it: §10's row says the declaring **module** is
    // named, "never its file", and every compiled module has a full name, so a
    // fallback to a path could only ever print the spelling the row forbids.
    // `undefined` is closed at the seat with the occurrence's own path, which is
    // reachable only if a module were ever compiled without a name — nothing
    // `compileProject` can do.
    const declaring = analysis.fullModuleNameOf(definition);
    for (const target of targets) {
      for (const occurrence of analysis.byTarget(target)) {
        // An alias gives one identity two spellings. `import {Shade as Other}`
        // makes `Other` a mention of `Shade`, but renaming `Shade` must leave it
        // alone: the clause goes on aliasing, it just aliases a declaration that
        // is now spelled differently. Restricting to the spelling under the
        // cursor is exactly what makes each of the two sets complete on its own,
        // rather than making this a partial rename.
        if (occurrence.name !== name) continue;
        const owner = analysis.pathOf(occurrence.span.fileId);
        if (owner === undefined) continue;
        if (!this.#texts.has(owner)) {
          // The **module**, never the path (Modules §1): the file this
          // declaration sits in may be one the host synthesized — the standard
          // library's own source arrives that way — and a sentence naming it
          // would send the reader to a path nothing in their project has.
          //
          // And the **declaring** module, never merely a mentioning one: the
          // occurrence stopped at here is whichever came first, and a mention
          // is as likely as the definition — `Ordering.hex`'s `derives (Eq,
          // Show)` mentions `compare`, and naming `Ordering` would send the
          // reader to a module that does not declare it (§1, §10). Which is why
          // the name printed is `declaring`, settled above from the definition,
          // and not anything this loop reached.
          //
          // With `{project, Hex}` the two can never disagree, and that is a
          // fact about the injected set rather than about this walk: an
          // injected module sees the injected modules before it and only those
          // (Modules §5.5, `weaveInjected`), so no module outside the workspace
          // can mention a name whose declaration is compiled after it. The
          // disagreement becomes reachable the moment a real dependency package
          // is in the program, where one dependency's module may mention
          // another's — which is why this reads the definition even though no
          // program this slice compiles could tell the difference.
          return {
            refused: `\`${name}\` is declared in module \`${declaring ?? owner}\`, ` +
              "which this project does not own.",
          };
        }
        const key = `${owner}@${occurrence.span.start.offset}:${occurrence.span.end.offset}`;
        if (seen.has(key)) continue;
        seen.add(key);
        mentions.push({ path: owner, span: occurrence.span });
      }
    }
    const derived = this.#derivedMentions(analysis, normalized, targets);
    return {
      name,
      span: innermost.span,
      targets,
      mentions,
      ...(derived.length === 0 ? {} : { derived }),
    };
  }

  /**
   * The file the **definition** of these targets sits in — what a report
   * naming the declaring module reads (Modules §1, §10).
   *
   * The occurrence index holds definitions and references alike, and a module
   * that merely mentions a name is never the one that declares it; asking for
   * the definition is the whole difference between naming `Hex.Ord` and naming
   * whichever prelude module happens to `derives` from it first.
   *
   * The **spelling** is not filtered, unlike the mention walk's: an alias is
   * one identity under two spellings, and the declaration an alias aliases is
   * spelled differently by definition — filtering would lose exactly the
   * declaring module the caller asked for.
   *
   * The `undefined` arm is **not** defensive: it is the built-in constraints'
   * own answer, and its caller takes the built-in refusal there rather than
   * falling back to whichever file the walk reached first. A fallback is
   * exactly what would name a mentioner (Modules §1).
   */
  #definitionOf(
    analysis: Analysis,
    targets: readonly Target[],
  ): Source.FileId | undefined {
    for (const target of targets) {
      for (const occurrence of analysis.byTarget(target)) {
        if (occurrence.role === "definition") return occurrence.span.fileId;
      }
    }
    return undefined;
  }

  /**
   * The declaration a name at this target is **generated** from, or `undefined`
   * where the author wrote the name (`Resolved.Symbol.generated`).
   *
   * Read from the resolved modules the cursor's file declares, each of which
   * carries every symbol it can see — imported ones included — so a use of
   * `fromJsDirection` abroad answers as its declaring module's does. A symbol
   * identity is minted once for the project, so whichever of a file's modules
   * holds it holds the same answer.
   */
  #generatedOrigin(
    analysis: Analysis,
    path: string,
    target: Target,
  ): string | undefined {
    if (target.kind !== "value") return undefined;
    for (const { resolved } of analysis.modulesIn(path)) {
      const generated = resolved.symbols.find(({ id }) => id === target.symbol)?.generated;
      if (generated !== undefined) return generated;
    }
    return undefined;
  }

  /**
   * The mentions a rename of these targets has to rewrite **beside** its own —
   * today, a literal `extern enum`'s generated `fromJsT`/`toJsT` (Foreign Enums
   * §5.2), whose spellings prefix the type name being renamed.
   *
   * Grouped by prefix rather than flattened, because each group writes a
   * different text and only `rename` knows what the new name is. The prefix is
   * taken off the generated spelling rather than written as a constant here, so
   * this stays true to whatever §5.2's naming rule produces.
   *
   * Only *reference* occurrences exist to collect: the definition one is
   * withheld (`queries/occurrences.ts`), which is the whole reason the type's
   * own rename is the route.
   */
  #derivedMentions(
    analysis: Analysis,
    path: string,
    targets: readonly Target[],
  ): readonly { readonly prefix: string; readonly mentions: readonly RenameEdit[] }[] {
    const groups: { prefix: string; mentions: RenameEdit[] }[] = [];
    for (const target of targets) {
      if (target.kind !== "union") continue;
      const union = analysis.modulesIn(path)
        .flatMap(({ resolved }) => resolved.unions)
        .find(({ id }) => id === target.union);
      const conversions = union?.conversions;
      if (union === undefined || conversions === undefined) continue;
      for (const binding of [conversions.fromJs, conversions.toJs]) {
        if (!binding.name.endsWith(union.name)) continue;
        const prefix = binding.name.slice(0, binding.name.length - union.name.length);
        const mentions: RenameEdit[] = [];
        for (const occurrence of analysis.byTarget({ kind: "value", symbol: binding.symbol })) {
          if (occurrence.name !== binding.name) continue;
          const owner = analysis.pathOf(occurrence.span.fileId);
          if (owner === undefined || !this.#texts.has(owner)) continue;
          mentions.push({ path: owner, span: occurrence.span });
        }
        if (mentions.length > 0) groups.push({ prefix, mentions });
      }
    }
    return groups;
  }

  /**
   * Re-analyses the project with the rename applied, and refuses unless the
   * result means exactly what the original did.
   *
   * This is why a rename from this session can be trusted, and it is
   * deliberately not a scope calculation. Working out by hand which binder a
   * moved name would fall under means writing Hexagon's scoping rules a second
   * time, in a place nothing keeps honest — the copy that matters is the
   * resolver's. So the edit is made and the compiler is asked what it now sees.
   *
   * Two things have to hold. **No diagnostic may appear that was not there
   * before**: Statements §5.1 makes most collisions an error, so this catches
   * them in the compiler's own words rather than in a paraphrase. And **every
   * name in the project must go on denoting what it denotes now**. That second
   * test is the one that matters, because capture produces no diagnostic at all.
   *
   * It is deliberately asked of *every* site rather than only of the renamed
   * identity's own mentions. A site that mentions neither spelling can still
   * change meaning: shadowing moves a reference to an *outer* binding the moment
   * a rename gives an inner one that name, and the moved reference spells only
   * the new name, never the old.
   *
   * The case that originally motivated the width was narrower and no longer
   * exists: `x.op()` used to be settled **by name** against every operation in
   * scope, so introducing a second `tag` anywhere moved `Pale.tag()` from one
   * function to another. #267 made dispatch type-directed — one companion,
   * decided by the receiver's head — so no rename outside the receiver's home
   * module can reach a dot call at all.
   */
  #verifyRename(
    name: string,
    byPath: ReadonlyMap<string, readonly Rewrite[]>,
    newName: string,
  ): RenameRefusal | undefined {
    const probe = new AnalysisSession(this.#options);
    for (const [owner, text] of this.#texts) {
      const rewrites = byPath.get(owner);
      probe.setFile(owner, rewrites === undefined ? text : replaceSpans(text, rewrites));
    }

    // Both spellings are blanked from both sides. Blanking only each side's own
    // name would key an *unchanged* message differently on the two runs: a
    // pre-existing `unknown name \`bar\`` elsewhere in the project survives the
    // rename untouched, yet reads as new the moment `bar` is the name being
    // renamed to.
    const spellings = [name, newName];
    const before = diagnosticTally(this.allDiagnostics(), spellings);
    for (const [key, appearance] of diagnosticTally(probe.allDiagnostics(), spellings)) {
      if ((before.get(key)?.count ?? 0) >= appearance.count) continue;
      return {
        refused: Diagnostics.closeSentence(
          `Renaming \`${name}\` to \`${newName}\` would break \`${appearance.path}\`: ` +
            appearance.message,
        ),
      };
    }

    // Every rewritten span moves everything after it in its own file by its own
    // difference in length, so an old offset maps forward by the sum of the
    // differences that begin before it. Summed over each edit's own difference
    // rather than counted against one, because an edit's replacement is now its
    // own text (`RenameEdit.replacement`). Today's only derived family happens
    // to shift by the same amount as the subject — a prefix is added to both
    // sides, so `Direction` → `Way` and `fromJsDirection` → `fromJsWay` are both
    // −6 — and nothing here rests on that. Lines do not move: an identifier
    // replaces an identifier and neither contains a line break.
    const moved = (owner: string, offset: number): number => {
      const rewrites = byPath.get(owner);
      if (rewrites === undefined) return offset;
      let shift = 0;
      for (const { span, replacement } of rewrites) {
        if (span.start.offset >= offset) continue;
        shift += replacement.length - (span.end.offset - span.start.offset);
      }
      return offset + shift;
    };

    const wasMeant = this.#denotations(this.#analyze(), moved);
    const isMeant = this.#denotations(probe.#analyze(), () => 0, true);
    for (const [site, meaning] of wasMeant) {
      const now = isMeant.get(site);
      if (now === meaning) continue;
      const [owner, line] = readSite(site);
      return {
        refused:
          `Renaming \`${name}\` to \`${newName}\` would change what the code means: ` +
          `the name at \`${owner}\` line ${line} would stop meaning what it means now.`,
      };
    }
    for (const site of isMeant.keys()) {
      if (wasMeant.has(site)) continue;
      const [owner, line] = readSite(site);
      return {
        refused:
          `Renaming \`${name}\` to \`${newName}\` would change what the code means: ` +
          `\`${owner}\` line ${line} would become a name the compiler resolves, ` +
          "where today it resolves to nothing.",
      };
    }
    return undefined;
  }

  /**
   * What every name in the project's own files denotes, keyed by where it is.
   *
   * A denotation is written as the *place its declaration sits*, not as a symbol
   * number: identities are minted per compilation, so two runs cannot be
   * compared by them. Declarations move under a rename like everything else, so
   * both sides of the comparison are put through the same offset mapping and the
   * two agree exactly when nothing changed meaning.
   *
   * Prelude files are left out. They are not the project's to edit, they cannot
   * be reached by any offset mapping, and a prelude module that a rename makes
   * unreferenced simply stops being compiled — a difference about reachability
   * rather than about meaning.
   */
  #denotations(
    analysis: Analysis,
    moved: (path: string, offset: number) => number,
    identity = false,
  ): ReadonlyMap<string, string> {
    const place = (path: string, span: Source.Span): string =>
      `${path}@${identity ? span.start.offset : moved(path, span.start.offset)}` +
      `:${identity ? span.end.offset : moved(path, span.end.offset)}#${span.start.line + 1}`;
    const declaredAt = new Map<string, string>();
    const declarationsOf = (target: Target): string => {
      const key = targetKey(target);
      const known = declaredAt.get(key);
      if (known !== undefined) return known;
      const places: string[] = [];
      for (const occurrence of analysis.byTarget(target)) {
        if (occurrence.role !== "definition") continue;
        const owner = analysis.pathOf(occurrence.span.fileId);
        // A declaration outside the project is still a stable answer: the path
        // does not move, so naming it unmapped compares correctly on both sides.
        if (owner === undefined) continue;
        places.push(
          this.#texts.has(owner)
            ? place(owner, occurrence.span)
            : `${owner}@${occurrence.span.start.offset}`,
        );
      }
      places.sort();
      const answer = places.join(",");
      declaredAt.set(key, answer);
      return answer;
    };

    const denotations = new Map<string, string>();
    for (const path of this.#texts.keys()) {
      for (const occurrence of analysis.occurrencesIn(path)) {
        const site = place(path, occurrence.span);
        const meaning = declarationsOf(occurrence.target);
        const existing = denotations.get(site);
        // One span can carry more than one identity — a record's name is its
        // type and its constructor — so the site's meaning is all of them.
        denotations.set(site, existing === undefined ? meaning : `${existing}|${meaning}`);
      }
    }
    return denotations;
  }

  #invalidate(): void {
    this.#version += 1;
    this.#analysis = undefined;
  }

  #analyze(): Analysis {
    if (this.#analysis === undefined) {
      const files = new Map(
        [...this.#texts].map(([path, text]) =>
          [path, new Source.File(this.#fileIds.get(path)!, path, text)] as const
        ),
      );
      // A dependency's sources are held like every other file and claimed here,
      // so the project's own file list is what is left over. A path a package
      // claims that the session does not hold is simply absent — the walk that
      // named it and the reader that lost it disagree, and the compile answers
      // over what it has rather than over what it was promised.
      const claimed = new Set<string>();
      const { packages: named, ...rest } = this.#options;
      const packages = (named ?? []).map(({ record, paths }) => {
        const own = paths.flatMap((path) => {
          const normalized = normalizePath(path);
          const file = files.get(normalized);
          if (file === undefined) return [];
          claimed.add(normalized);
          return [file];
        });
        return { record, files: own };
      });
      const project = [...files].flatMap(([path, file]) => claimed.has(path) ? [] : [file]);
      this.#analysis = new Analysis(
        compileProject(project, packages.length === 0 ? rest : { ...rest, packages }),
        files,
      );
    }
    return this.#analysis;
  }
}

/**
 * One whole-project compilation, indexed for position and identity lookup.
 *
 * **A path holds as many modules as its file declares** (Modules §2.2). Every
 * index here is therefore keyed by path and *accumulated* across the modules at
 * it: a file's second module is not a second file, and the map that once held
 * one tree per path silently kept the last one, so every editor service —
 * hover, definition, references, rename, the quick fixes — answered about the
 * bottom module of a multi-module file and about nothing above it. Only the
 * queries that read one module's own tree need to say *which* module, and they
 * ask `moduleAt` for the one the offset is inside.
 */
class Analysis {
  readonly diagnosticsByPath = new Map<string, Diagnostics.Diagnostic[]>();
  readonly #pathsByFileId = new Map<number, string>();
  readonly #occurrencesByPath = new Map<string, Occurrence[]>();
  readonly #occurrencesByTarget = new Map<string, Occurrence[]>();
  readonly #typesByPath = new Map<string, Map<string, TypeOccurrence>>();
  /**
   * The modules each file declares, accumulated as `record` walks
   * `CompiledProject.modules` — which is **compile order**, dependency-first
   * (Modules §8.1), not the order the file wrote them.
   */
  readonly #modulesByPath = new Map<string, CompiledModule[]>();
  readonly #fileIdsByPath: ReadonlyMap<string, Source.FileId>;
  /**
   * Each compiled module's file, by its **full name** (Packages §2.3) — how a
   * query reaches the declaring file of a module an import *names*.
   *
   * The name and not the specifier: since #829 an import's `specifier` is the
   * JavaScript path the edge emits (Modules §11.2), and no source file sits at
   * it, so a lookup through it answers nothing for every import there is.
   */
  readonly #fileIdsByModuleName: ReadonlyMap<string, Source.FileId>;
  /** The full name each compiled file declares — `fileIdsByModuleName` inverted. */
  readonly #moduleNamesByFileId: ReadonlyMap<number, string>;
  /** The project's modules, for the export inventory built on demand below. */
  readonly #modules: readonly CompiledModule[];
  #exporters: Map<string, readonly ModuleExporter[]> | undefined;
  /** Every tree the compile checked, for the parameter names built on demand below. */
  readonly #trees: readonly Typed.Module[];
  #parameterNames: ReadonlyMap<number, ParameterNames> | undefined;
  /** Gathered once for the whole project — see `collectSymbolFacts`. */
  readonly symbolFacts: ReadonlyMap<number, SymbolFacts>;
  /** Attached documentation, indexed for lookup by name and by position. */
  readonly documentation: DocumentationIndex;
  /** The program's own reading of a `compile` literal's groups (`CompiledProject.regexGroups`). */
  readonly regexGroups: (pattern: string) => readonly RegexGroup[] | undefined;

  constructor(
    project: {
      readonly modules: readonly CompiledModule[];
      readonly typedModules?: readonly Typed.Module[];
      readonly diagnostics: readonly Diagnostics.Diagnostic[];
      readonly regexGroups?: (pattern: string) => readonly RegexGroup[] | undefined;
    },
    /** Every file the compile was handed, by path — see the loop below. */
    supplied: ReadonlyMap<string, Source.File>,
  ) {
    // **Every file the session handed over**, before the compiled ones, because
    // a file the host holds can draw a report and appear in `modules` nowhere.
    // The loop below drops a diagnostic whose file it cannot name, so such a
    // report was published against nothing at all. Two ways in, both ordinary:
    //
    // - `compileProject` seats one unit per address (Packages §6), so the
    //   *second* `module Geo` is dropped — and Modules §2.2's duplicate report
    //   is drawn against that second header, in that second file. Two files
    //   declaring one module drew nothing in an editor while the batch compiler
    //   refused the program;
    // - `modules` is the **emitted** closure, so a prelude or runtime module is
    //   in it only where something reaches it — and a project developing the
    //   standard library supplies explicitly trusted replacements
    //   (`gatherModules`). Its own `Runtime/VectorTrie.hex` reported nothing at all,
    //   type errors included, until some module in the project used a `Vector`.
    //
    // A file that compiled nothing overwrites nothing here: the module loop
    // sets the same path for the same identity.
    for (const [path, file] of supplied) this.#pathsByFileId.set(Number(file.id), path);
    // Before the facts, which carry each symbol's documentation with them: a
    // completion asks about a symbol, not about a place.
    //
    // Over every module the compile *checked*, not only the emitted ones. A
    // prelude companion nothing has reached yet is not emitted, but its members
    // are offered all the same — after `Vector.`, and after a value's dot — and
    // their documentation lives in its doc blocks. Indexing only the emitted
    // closure left every one of them undocumented until the program happened to
    // use the module, while an imported module, always emitted, documented its
    // own. The emitted modules come first, so a symbol's facts are what they
    // were; the rest only fill in symbols nothing emitted declares.
    // A tree in both lists is one object, and is indexed once.
    const trees = [
      ...new Set([
        ...project.modules.map(({ typed }) => typed),
        ...(project.typedModules ?? []),
      ]),
    ];
    this.#trees = trees;
    this.regexGroups = project.regexGroups ?? (() => undefined);
    this.documentation = DocumentationIndex.of(trees);
    this.symbolFacts = collectSymbolFacts(trees.map((typed) => ({ typed })), this.documentation);
    // Built before the indexing loop: an import may name a module compiled after
    // this one, and a type name in an import list can only be resolved once the
    // specifier's target file is known.
    const fileIdsByPath = new Map(
      project.modules.map((module) => [module.source.path, module.source.id]),
    );
    this.#fileIdsByPath = fileIdsByPath;
    this.#fileIdsByModuleName = new Map(
      project.modules.map((module) => [module.name, module.source.id]),
    );
    this.#moduleNamesByFileId = new Map(
      project.modules.map((module) => [Number(module.source.id), module.name]),
    );
    this.#modules = project.modules;
    /** Occurrences already seated at a path, so a file's modules do not double them. */
    const seated = new Map<string, Set<string>>();
    for (const module of project.modules) {
      const path = module.source.path;
      this.#pathsByFileId.set(Number(module.source.id), path);
      const siblings = this.#modulesByPath.get(path);
      if (siblings === undefined) this.#modulesByPath.set(path, [module]);
      else siblings.push(module);
      const types = collectTypeOccurrences(module.typed);
      const occurrences = this.#occurrencesByPath.get(path) ??
        this.#occurrencesByPath.set(path, []).get(path)!;
      const already = seated.get(path) ?? seated.set(path, new Set()).get(path)!;
      for (const occurrence of collectOccurrences(module, { typeOccurrences: types })) {
        // A module lists the declarations it *imported* as well as its own, and
        // an import that stays inside one file lands on a span this file's own
        // module already published. One seat per (identity, span, role), then:
        // the same fact told twice is one occurrence, and a duplicate would
        // publish two semantic tokens over one identifier.
        const key = `${targetKey(occurrence.target)}@${spanKey(occurrence.span)}#${occurrence.role}`;
        if (already.has(key)) continue;
        already.add(key);
        occurrences.push(occurrence);
        const target = targetKey(occurrence.target);
        const bucket = this.#occurrencesByTarget.get(target);
        if (bucket === undefined) this.#occurrencesByTarget.set(target, [occurrence]);
        else bucket.push(occurrence);
      }
      const byPath = this.#typesByPath.get(path) ??
        this.#typesByPath.set(path, new Map()).get(path)!;
      for (const type of types) byPath.set(spanKey(type.span), type);
    }
    // A diagnostic belongs to the file its primary span names, which is not
    // always the file being edited: a module rejects an import by pointing at
    // its own text, but a checker error can caret a declaration a dependency
    // owns. Grouping by the span keeps each diagnostic where a user can see it.
    for (const diagnostic of project.diagnostics) {
      const path = this.#pathsByFileId.get(Number(diagnostic.primary.fileId));
      if (path === undefined) continue;
      const bucket = this.diagnosticsByPath.get(path);
      if (bucket === undefined) this.diagnosticsByPath.set(path, [diagnostic]);
      else bucket.push(diagnostic);
    }
  }

  pathOf(fileId: Source.FileId): string | undefined {
    return this.#pathsByFileId.get(Number(fileId));
  }

  /**
   * One file's occurrences, empty for a file not compiled.
   *
   * **Not in source order**, and no consumer asks for it: a file's modules are
   * compiled dependency-first (Modules §8.1), so one whose second module is
   * imported by its first hands its occurrences over in that order. Every reader
   * either sorts — `collectSemanticTokens` for the protocol's encoding,
   * `occurrencesAt` by span width — or does not care. A sort here would be one
   * nothing could observe, so there is none.
   */
  occurrencesIn(path: string): readonly Occurrence[] {
    return this.#occurrencesByPath.get(path) ?? [];
  }

  /**
   * Every module one file declares, **in compile order**; empty for a file not
   * compiled.
   *
   * Compile order and not source order, for `occurrencesIn`'s reason exactly
   * (six lines up): the project hands its modules over dependency-first, so a
   * file whose second module is imported by its first hands them over in that
   * order. This said "in source order" until #829's review round 1 measured it,
   * and the two comments contradicting each other in one class is the near miss
   * worth naming rather than the behaviour.
   *
   * No consumer depends on the order, which is why the correction is a
   * correction and not a sort: `moduleAt` finds by disjoint span, the two
   * whole-file loops in `hoverSpans` and `codeActions` visit every module, and
   * `#generatedOrigin` and `schemeAt` take the first hit of an identity minted
   * once. A sort here would be one nothing could observe.
   */
  modulesIn(path: string): readonly CompiledModule[] {
    return this.#modulesByPath.get(path) ?? [];
  }

  /** The module of this full name (Packages §2.3), where the program has one. */
  moduleNamed(fullName: string): CompiledModule | undefined {
    return this.#modules.find(({ name }) => name === fullName);
  }

  /**
   * The full name of the module that declares a symbol: the one whose text
   * holds its binding. For a refusal that names the import a rewrite needs.
   */
  homeOf(symbol: Resolved.SymbolId): string | undefined {
    for (const { typed } of this.#modules) {
      const declared = typed.symbols.find(({ id }) => id === symbol);
      if (declared === undefined) continue;
      const { fileId, start } = declared.bindingSpan;
      const path = this.#pathsByFileId.get(Number(fileId));
      return path === undefined ? undefined : this.moduleAt(path, start.offset)?.name;
    }
    return undefined;
  }

  /**
   * The module an offset is inside, or `undefined` outside every one of them.
   *
   * A module's span runs from its header to its closer (Modules §2.1, §2.2) and
   * the spans in one file are disjoint, so at most one answers. The gap between
   * a closer and the next header is in no module, and that is reported as it is
   * rather than resolved to a neighbour: a request seated there is a request
   * about code outside a module, which the language refuses too (§2.2).
   *
   * **Three offsets are outside every module**, and the asymmetry they produce
   * is stated rather than left to be met (#829 review round 1, N4):
   *
   * - the gap between a closer and the next header;
   * - an offset **above the first header**, where the parser folds stray items
   *   into the module that header opens while the section's span still starts
   *   at the header;
   * - **end of file after a closed last module** — the tidier shape, and the
   *   one more likely to be met, since a file leaving its last module open runs
   *   to EOF and answers there.
   *
   * At all three, the queries that read one module's own tree stand down:
   * `completions` offers nothing, and the workspace-tier import repair takes
   * its headerless placement path. The queries built on the **occurrence**
   * index — hover, definition, references, rename — answer as usual, because
   * occurrences are accumulated per file and no occurrence needs to know which
   * module it is in. Both halves are correct and they disagree at one offset,
   * which is what makes it worth writing down: the position is an error state
   * either way (§2.2 has no code outside a module), and a `moduleAt` that
   * resolved it to a neighbour would answer completions from a stranger's
   * scope.
   */
  moduleAt(path: string, offset: number): CompiledModule | undefined {
    return this.modulesIn(path).find(({ parsed }) =>
      offset >= parsed.span.start.offset && offset <= parsed.span.end.offset
    );
  }

  /** The compiler identity of a path, for reading a span's file back. */
  fileIdOf(path: string): Source.FileId | undefined {
    return this.#fileIdsByPath.get(path);
  }

  /** The file a module of this full name was compiled from (Packages §2.3). */
  fileIdOfModule(moduleName: string): Source.FileId | undefined {
    return this.#fileIdsByModuleName.get(moduleName);
  }

  /**
   * The module a file declares, by its **full name** (Packages §2.3) — the
   * spelling a report naming a module *the project does not own* uses (Modules
   * §10's rename row).
   *
   * The bare spelling above is what a reader who can reach the module knows it
   * by; this one is for the report that says they cannot. `Hex.Ord` names the
   * package and the module in one, which is what a reader asking why their
   * rename was refused needs, and what a bare `Ord` would leave them to guess.
   */
  fullModuleNameOf(fileId: Source.FileId): string | undefined {
    return this.#moduleNamesByFileId.get(Number(fileId));
  }

  /**
   * The names a symbol's declaration gives its parameters, for hover and
   * signature help, or nothing for one no declaration with a parameter list
   * binds. Built for the whole project the first time a reader asks, so a
   * recheck nobody hovers after pays nothing for it.
   */
  parameterNamesOf(symbol: Typed.Symbol["id"]): ParameterNames | undefined {
    this.#parameterNames ??= collectParameterNames(this.#trees);
    return this.#parameterNames.get(Number(symbol));
  }

  /**
   * Which of the project's modules **export** a type or constraint of this
   * spelling, in path order (#577's workspace tier).
   *
   * Read through `moduleInterface`, which is the compiler's own answer to what a
   * module exports, rather than through a second reading of the items: an
   * inventory that drifted from the resolver's would offer an import line for a
   * name no importer could bind.
   *
   * **Every** module the project compiled is read, injected sources included:
   * `compileProject` returns the modules the program *reached*, which drops only
   * the injected sources nothing reached, so `Prelude.hex` is in here the moment
   * one prelude name is mentioned. This index therefore answers about the module
   * graph and nothing else — deciding which of its answers a *user* may be
   * offered is `#importModuleAction`'s, which keeps that decision next to the
   * edit it governs and next to the `#texts` set that settles it.
   *
   * Built on the first ask and kept for the life of the analysis. Nothing else
   * needs it, and a workspace's whole export surface is not worth computing for
   * the hovers and completions that make up nearly every request.
   */
  exportersOf(name: string, namespace: "type" | "constraint"): readonly ModuleExporter[] {
    if (this.#exporters === undefined) {
      const exporters = new Map<string, ModuleExporter[]>();
      for (const module of this.#modules) {
        const iface = moduleInterface(module.resolved);
        const seen = new Set<string>();
        const entry = { path: module.source.path, name: module.name };
        const record = (namespaceKey: string, spelling: string): void => {
          const key = `${namespaceKey}:${spelling}`;
          if (seen.has(key)) return;
          seen.add(key);
          const bucket = exporters.get(key);
          if (bucket === undefined) exporters.set(key, [entry]);
          else bucket.push(entry);
        };
        for (const spelling of iface.unions.keys()) record("type", spelling);
        for (const spelling of iface.records.keys()) record("type", spelling);
        for (const spelling of iface.aliases.keys()) record("type", spelling);
        for (const spelling of iface.externTypes.keys()) record("type", spelling);
        for (const spelling of iface.constraints.keys()) record("constraint", spelling);
      }
      for (const bucket of exporters.values()) {
        bucket.sort((left, right) => left.name.localeCompare(right.name));
      }
      this.#exporters = exporters;
    }
    return this.#exporters.get(`${namespace}:${name}`) ?? [];
  }

  /**
   * The type of the value declared at this offset, as the checker renders it.
   *
   * Rendered rather than returned, because it exists to be *compared* across two
   * compilations: type identities are minted per run, where `displayScheme`
   * names variables by the order they appear and so compares equal for schemes
   * that differ only in which variables they happened to allocate.
   */
  schemeAt(path: string, offset: number): string | undefined {
    for (const { typed } of this.modulesIn(path)) {
      const symbol = typed.symbols.find(({ bindingSpan }) =>
        bindingSpan.fileId === typed.fileId && bindingSpan.start.offset === offset
      );
      if (symbol !== undefined) return Typed.displayScheme(symbol.scheme);
    }
    return undefined;
  }

  /**
   * Occurrences covering an offset, innermost first. The range is half-open at
   * the end *except* that the caret sitting just past an identifier still counts
   * as being on it, which is where an editor leaves the cursor after typing a
   * name and where users expect a request to answer.
   */
  occurrencesAt(path: string, offset: number): readonly Occurrence[] {
    const occurrences = this.#occurrencesByPath.get(path) ?? [];
    return occurrences
      .filter(({ span }) => offset >= span.start.offset && offset <= span.end.offset)
      .sort((left, right) =>
        (left.span.end.offset - left.span.start.offset) -
        (right.span.end.offset - right.span.start.offset)
      );
  }

  byTarget(target: Target): readonly Occurrence[] {
    return this.#occurrencesByTarget.get(targetKey(target)) ?? [];
  }

  displayedTypeAt(path: string, span: Source.Span): string | undefined {
    return this.typeOccurrenceAt(path, span)?.displayedType;
  }

  typeOccurrenceAt(path: string, span: Source.Span): TypeOccurrence | undefined {
    return this.#typesByPath.get(path)?.get(spanKey(span));
  }
}

/**
 * A name's face with its parameters under the names the declaration of what it
 * denotes gives them (Functions §5.1), or nothing where that declaration names
 * none, or where no declaration writes a parameter list for it — `let g = f`,
 * a parameter that holds a function, a value a call returned.
 */
function signatureOf(analysis: Analysis, target: Target, shown: TypeOccurrence): string | undefined {
  if (target.kind !== "value" || shown.scheme === undefined) return undefined;
  const names = analysis.parameterNamesOf(target.symbol);
  if (names === undefined) return undefined;
  const signature = Typed.displayCallFace(shown.scheme, undefined, undefined, names).type;
  return signature === shown.displayedType ? undefined : signature;
}

function spanKey(span: Source.Span): string {
  return `${Number(span.fileId)}:${span.start.offset}:${span.end.offset}`;
}

/** One span and the exact text a rename writes over it. */
interface Rewrite {
  readonly span: Source.Span;
  readonly replacement: string;
}

/** What `#renameSubject` works out, of which only part is the host's business. */
interface SubjectOfRename extends RenameSubject {
  readonly targets: readonly Target[];
  /** Every mention this project owns, spelled as the cursor spells it. */
  readonly mentions: readonly RenameEdit[];
  /**
   * Mentions of names **derived** from the subject, grouped by the prefix that
   * derives them — `fromJs` and `toJs` for a literal `extern enum` (Foreign
   * Enums §5.2). Each one is rewritten to its prefix plus the new name, which
   * `#renameSubject` cannot spell because it does not know the new name yet.
   */
  readonly derived?: readonly {
    readonly prefix: string;
    readonly mentions: readonly RenameEdit[];
  }[];
}


/**
 * Whether a proposed spelling is a name at all, and the same *kind* of name as
 * the one it replaces — decided by lexing both rather than by restating
 * `spec/lexer.md` §3 here.
 *
 * The lexer is where a keyword and the capitalized/uncapitalized split are
 * actually decided. A copy of those rules in this file would be one more thing
 * to keep in step, and the copy is the one that would silently fall behind —
 * which is how `TRésultat` came to truncate to `TR` in the first slice's index.
 *
 * Lexer §3.2's reserved `__` prefix is the one rule that cannot be borrowed that
 * way. It is position-dependent — the foreign side of an FFI `as` alias is
 * exempt — so the lexer emits the token and a *parser* selects the message
 * (#425), and a bare name in isolation has no position to read. A rename target
 * is unambiguously a Hexagon name seat, so the answer here is a flat refusal
 * with its own sentence.
 */
function checkNewName(current: string, proposed: string): RenameRefusal | undefined {
  const token = soleNameToken(proposed);
  if (token === undefined) {
    return {
      refused:
        `\`${proposed}\` is not a name Hexagon can read: it has to be one identifier, ` +
        "and not a keyword.",
    };
  }
  if (token.text.startsWith("__")) {
    return {
      refused:
        `\`${proposed}\` begins with \`__\`, which is reserved for compiler-generated ` +
        "names — a binding spelled that way could collide with one the compiler writes.",
    };
  }
  const existing = soleNameToken(current);
  if (existing === undefined || existing.kind === token.kind) return undefined;
  const [capitalized, plain] = token.kind === "UpperName"
    ? [proposed, current]
    : [current, proposed];
  return {
    refused:
      `\`${capitalized}\` starts with a capital letter and \`${plain}\` does not. ` +
      "Hexagon reads those as two different kinds of name, so this would not be " +
      "a rename but a different declaration.",
  };
}

/** The one name token a string consists of, or nothing if it is anything else. */
function soleNameToken(candidate: string): Lexed.NameToken | undefined {
  const lexed = lex(new Source.File(Source.fileId(0), "<name>", candidate));
  if (lexed.diagnostics.length > 0) return undefined;
  const [token, ...rest] = lexed.tokens;
  if (token === undefined) return undefined;
  if (token.kind !== "NonUpperName" && token.kind !== "UpperName") return undefined;
  // Whitespace lexes to nothing, so `"foo "` produces the same single token as
  // `"foo"`; comparing the text is what tells them apart. Anything else that
  // lexed — `a b`, `a.b` — leaves a token behind after the name.
  if (token.text !== candidate) return undefined;
  return rest.every(({ kind }) => kind === "Eof") ? token : undefined;
}

/**
 * Text as a menu shows it (Declarations Preamble §1.3): a capital first letter,
 * and no closing period. A title that opens with code, or with a capital
 * already, keeps its opening as written.
 */
export function menuTitle(text: string): string {
  const opened = text.replace(/^\p{Ll}/u, (letter) => letter.toUpperCase());
  return opened.endsWith(".") && !opened.endsWith("...") ? opened.slice(0, -1) : opened;
}

/**
 * One title for the repair, wherever it is offered from.
 *
 * Named for what it does rather than for what it produces: the type itself is in
 * the edit the editor previews, and a title that carried it would change every
 * time the body did, which is not what a menu entry is for.
 */
const RETURN_ANNOTATION_TITLE = "Infer return type";

type FixFamily = NonNullable<Diagnostics.Fix["family"]>;

/** What applying every repair of a family in a file does, by family. */
const FIX_ALL_TITLES: Readonly<Record<FixFamily, string>> = {
  mark: "correct the marks in this file",
};

/**
 * A report's one repair, where it is of a family an editor may apply across a
 * file. A report with more than one offers a repair for each side of a
 * contradiction, which only the writer can choose between (doctrine 8); a
 * suggestion is no repair to apply unasked (Declarations Preamble §1.1).
 */
function familyRepair(
  diagnostic: Diagnostics.Diagnostic,
): (Diagnostics.Fix & { readonly family: FixFamily }) | undefined {
  const plain = (diagnostic.fixes ?? []).filter((fix) => fix.suggestion !== true);
  const only = plain.length === 1 ? plain[0]! : undefined;
  return only?.family === undefined ? undefined : { ...only, family: only.family };
}

/**
 * Whether a diagnostic's span is close enough to the region the host asked
 * about to be what the user means.
 *
 * Inclusive at both ends, like every other position query here: a caret is an
 * empty range, and one sitting immediately after a name is still on it.
 */
function touches(span: Source.Span, range: OffsetRange): boolean {
  return span.start.offset <= range.end && span.end.offset >= range.start;
}

/**
 * A compiler-authored fix's edits, addressed by path.
 *
 * All or nothing: an edit naming a file this session cannot place would produce
 * a partial repair, which for a fix that spans two points — the lexer's comment
 * redirect rewrites an opener and its closer — leaves the source worse than it
 * found it. No fix today reaches outside the file its diagnostic is reported
 * against, so nothing currently takes that branch; it is here because the
 * property is about the *fixes*, which are written elsewhere and will grow.
 */
function locate(
  analysis: Analysis,
  edits: readonly Diagnostics.Edit[],
  textOf: (path: string) => string | undefined = () => undefined,
): readonly ActionEdit[] | undefined {
  const located: ActionEdit[] = [];
  for (const edit of edits) {
    const path = analysis.pathOf(edit.span.fileId);
    if (path === undefined) return undefined;
    const text = edit.placeholders === undefined ? undefined : textOf(path);
    const snippet = text === undefined ? undefined : snippetOf(new Source.File(edit.span.fileId, path, text), edit);
    located.push({ path, span: edit.span, replacement: edit.replacement, ...(snippet === undefined ? {} : { snippet }) });
  }
  return located;
}

/**
 * `importInsertionOffset` asked of a resolved module — the workspace tier's
 * half of Modules §5.1's placement rule, which `support/import-placement.ts`
 * states once for both tiers.
 */
function insertionOffsetOf(
  resolved: Resolved.Module | undefined,
  text: string,
  before: number,
): number | undefined {
  return importInsertionOffset(
    {
      header: resolved?.header,
      imports: (resolved?.items ?? []).flatMap((item) =>
        item.kind === "Import" && !item.synthesized ? [item.span] : []
      ),
    },
    text,
    before,
  );
}

/** Applies edits back to front, so an earlier one cannot move a later one. */
function applyEdits(text: string, edits: readonly Diagnostics.Edit[]): string {
  const ordered = [...edits].sort((left, right) =>
    left.span.start.offset - right.span.start.offset
  );
  let result = text;
  for (let index = ordered.length - 1; index >= 0; index -= 1) {
    const { span, replacement } = ordered[index]!;
    result = result.slice(0, span.start.offset) + replacement + result.slice(span.end.offset);
  }
  return result;
}

/** Replaces spans back to front, so an earlier edit cannot move a later one. */
function replaceSpans(text: string, rewrites: readonly Rewrite[]): string {
  let result = text;
  for (let index = rewrites.length - 1; index >= 0; index -= 1) {
    const { span, replacement } = rewrites[index]!;
    result = result.slice(0, span.start.offset) + replacement + result.slice(span.end.offset);
  }
  return result;
}

/**
 * A diagnostic's message with one identifier blanked out.
 *
 * Whole occurrences only: a message saying `Shade` must lose that word, while
 * one saying `Shades` keeps it, or two genuinely different diagnostics would
 * count as one. Messages quote identifiers in several ways — inside backticks,
 * and bare, as in "expected Int, found Shade" — so the test is on the characters
 * either side rather than on any quoting convention.
 */
function withoutName(message: string, spelling: string): string {
  if (spelling === "") return message;
  let result = "";
  let at = 0;
  for (;;) {
    const found = message.indexOf(spelling, at);
    if (found < 0) return result + message.slice(at);
    const after = found + spelling.length;
    const before = codePointBefore(message, found)?.character ?? "";
    const following = String.fromCodePoint(message.codePointAt(after) ?? 32);
    const bounded = !isIdentifierContinue(before) &&
      (after >= message.length || !isIdentifierContinue(following));
    result += message.slice(at, found) + (bounded ? "‹renamed›" : spelling);
    at = after;
  }
}

/**
 * A message with any *column* it quotes blanked out, and every line number left
 * exactly as it is.
 *
 * A diagnostic that names where something started — `unterminated block comment;
 * opened at line 1, column 26` — re-renders with a different column when an edit
 * earlier on that line moves what it points at, although it is the same
 * diagnostic and just as pre-existing. Counted without this, that reads as a
 * diagnostic the edit introduced, and a repair is refused for breaking something
 * it never touched.
 *
 * The line is a different matter and is load-bearing. Neither edit this session
 * makes — an identifier for an identifier, a type annotation with no newline in
 * it — moves anything to another line, so a line number that changed means a
 * genuinely different diagnostic. `\`x\` is already bound (line 3)` is the case
 * that proves it: renaming `q` to `p` where `p` is already bound produces a
 * collision quoting a different line from the one the file had before, and with
 * both spellings already blanked out of the message, that number is the only
 * thing left distinguishing the new error from the old.
 *
 * One singular `column`, deliberately. The layout pass writes a plural — `expected
 * one of columns 1, 5` — about *indentation*, which is a property of a line and
 * so is exactly as immovable as the line itself. Widening this to catch it would
 * blank a number that cannot change.
 */
function withoutPositions(message: string): string {
  return message.replaceAll(/\bcolumn \d+/g, "column ‹moved›");
}

/** The file and one-based line a denotation key names. */
function readSite(site: string): readonly [string, string] {
  const [place = "", line = "?"] = site.split("#");
  return [place.slice(0, place.lastIndexOf("@")), line];
}

/**
 * One declaration's names shown together: with one set of letters
 * (`Typed.Letters`), so a tie between two of them shows, a row's tail's
 * included. The letters are the comparison's, minted in order, not always
 * the ones the source writes. A colour a name's
 * own type does not quantify is decided outside it, by its declaration, so it
 * is shown as the constant it accepts (Effects §10), as one a caller chooses
 * is (#1184): a parameter's callback `() ->! a`, whether its colour is
 * written or inferred. A colour that does change shows in the type of the
 * name that quantifies it, or in a mark the edit leaves wrong.
 */
function shownTogether(symbols: readonly (Typed.Symbol | undefined)[]): readonly (string | undefined)[] {
  const letters = new Typed.Letters();
  return symbols.map((symbol) => {
    if (symbol === undefined) return undefined;
    const { scheme } = symbol;
    const decided = [...Typed.collectEffectVariables(scheme.type)].filter((variable) => !scheme.variables.includes(variable));
    const callersChoice = [...(scheme.callersChoice ?? []), ...decided];
    // Every variable lettered, a row's tail the scheme does not quantify
    // included, which a display alone shows bare, `{...}`.
    const free = [...Typed.collectTypeVariables(scheme.type)].filter((variable) => !scheme.variables.includes(variable));
    const variables = [...scheme.variables, ...free];
    return Typed.displayCallFace({ ...scheme, variables, callersChoice }, undefined, letters).type;
  });
}

/**
 * Every name a file's modules declare, by where its binding starts. A module's
 * symbols include names it reached in other files, whose offsets mean nothing
 * here.
 */
function namesByOffset(modules: readonly CompiledModule[]): ReadonlyMap<number, Typed.Symbol> {
  const found = new Map<number, Typed.Symbol>();
  for (const { typed } of modules) {
    for (const symbol of typed.symbols) {
      if (symbol.bindingSpan.fileId === typed.fileId) found.set(symbol.bindingSpan.start.offset, symbol);
    }
  }
  return found;
}

/**
 * Every name a file's modules declare, grouped by the module item that
 * declares it, in the order of the text (`#verifyWrittenTypes`). A change
 * reaches only what is read after it, since a module is read top-down and a
 * `fun` block's members together, so the first name it changes is the edited
 * declaration's own, or a member's of its block.
 */
function declaredNames(modules: readonly CompiledModule[]): readonly (readonly Typed.Symbol[])[] {
  const symbols = [...namesByOffset(modules).values()]
    .sort((left, right) => left.bindingSpan.start.offset - right.bindingSpan.start.offset);
  return modules.flatMap(({ parsed }) =>
    parsed.items.map(({ span }) =>
      symbols.filter(({ bindingSpan }) => span.start.offset <= bindingSpan.start.offset && bindingSpan.end.offset <= span.end.offset)
    )
  );
}

/**
 * How many times each diagnostic is reported against each file, counted rather
 * than collected: an edit shifts positions, so two runs are compared by what
 * they say and where, never by the exact span they said it at.
 *
 * Diagnostics quote identifiers, so the renamed one is blanked out of the
 * message before counting. Without that, a *pre-existing* error that happens to
 * mention the name re-renders under the new spelling, looks like a diagnostic
 * that was never there before, and the rename is refused although nothing broke.
 * Renaming while a file holds an unrelated error mentioning that name is an
 * ordinary thing to be doing.
 *
 * A diagnostic that quotes the *column* something opened at moves the same way
 * and with the same consequence, so that number is blanked too — but only that
 * one, and never a line. See `withoutPositions`. Counting is what makes both
 * blankings safe: two diagnostics differing only in the blanked part collapse to
 * one key, and a genuinely new one still raises that key's count.
 */
function diagnosticTally(
  all: ReadonlyMap<string, readonly Diagnostics.Diagnostic[]>,
  spellings: readonly string[],
): ReadonlyMap<string, { readonly path: string; readonly message: string; count: number }> {
  const tally = new Map<string, { path: string; message: string; count: number }>();
  const blanked = (message: string): string =>
    withoutPositions(spellings.reduce((text, spelling) => withoutName(text, spelling), message));
  for (const [path, diagnostics] of all) {
    for (const { severity, message } of diagnostics) {
      const key = `${path} ${severity} ${blanked(message)}`;
      const entry = tally.get(key);
      if (entry === undefined) tally.set(key, { path, message, count: 1 });
      else entry.count += 1;
    }
  }
  return tally;
}

/**
 * Whether two option sets would compile the same way. Order within
 * `dependencies` is not meaningful — `compileProject` reads it as a set — so
 * reordering must not throw away analysis a host is about to ask questions of.
 *
 * The destructuring is load-bearing rather than stylistic. A field added to
 * `ProjectOptions` and not handled here would compare equal to itself forever:
 * `configure` would return early, the host would get answers from the old
 * options, and nothing would report it — the worst shape a cache bug takes.
 * Binding the rest to `Record<string, never>` makes that a compile error at the
 * moment the field is added, which is the only moment anyone is looking.
 */
function sameOptions(left: SessionOptions, right: SessionOptions): boolean {
  const compared = (
    {
      packageName,
      dependencies,
      installed,
      packages,
      trustedStandardLibraryModules,
      directory,
      outputDirectory,
      ...rest
    }: SessionOptions,
  ): readonly string[] => {
    const exhaustive: Record<string, never> = rest;
    void exhaustive;
    return [
      `name:${packageName ?? ""}`,
      // An assertion's report names its file from here (Exceptions §8.7).
      `directory:${directory ?? ""}`,
      // A source map names the project's files from here (`source-maps.md` §1).
      `outputDirectory:${outputDirectory ?? ""}`,
      ...[...(dependencies ?? [])].sort().map((name) => `dependency:${name}`),
      // A set, like `dependencies`: what a lookup answers with has no order.
      ...[...(installed ?? [])].sort().map((name) => `installed:${name}`),
      ...[...(trustedStandardLibraryModules ?? [])].sort().map((name) => `trusted-stdlib:${name}`),
      // The closure's order *is* meaningful — `validatePackageSet` fixes it —
      // so it is compared as written, and every field of every record with it:
      // a package whose `dependencies` changed compiles differently under the
      // same name, and one whose file list changed holds different modules.
      ...(packages ?? []).flatMap(({ record, paths }) => [
        `package:${record.name ?? ""}`,
        ...record.dependencies.map((name) => `package-dependency:${name}`),
        ...[...record.installed].sort().map((name) => `package-installed:${name}`),
        `package-manifest:${
          record.manifest === undefined
            ? ""
            : `${record.manifest.fileId}:${record.manifest.start.offset}:${record.manifest.end.offset}`
        }`,
        ...paths.map((path) => `package-file:${path}`),
      ]),
    ];
  };
  const [before, after] = [compared(left), compared(right)];
  return before.length === after.length && before.every((path, at) => path === after[at]);
}

/** A span as the closed offset range every position query here compares against. */
function offsetsOf(span: Source.Span): OffsetRange {
  return { start: span.start.offset, end: span.end.offset };
}

/**
 * The compiler's module graph resolves specifiers against `/`-separated paths,
 * so a host on Windows has to arrive in that shape. Normalizing here rather than
 * asking every caller to keeps one spelling of a file inside the session.
 */
function normalizePath(path: string): string {
  const absolute = path.startsWith("/") || path.replaceAll("\\", "/").startsWith("/");
  const parts: string[] = [];
  for (const part of path.replaceAll("\\", "/").split("/")) {
    if (part === "" || part === ".") continue;
    if (part === "..") parts.pop();
    else parts.push(part);
  }
  return `${absolute ? "/" : ""}${parts.join("/")}`;
}

/** Extract into a `let` or into a function, as `#extractAction` checks it. */
type Extraction =
  | {
    readonly title: string;
    /** What the edit does, to open a refusal's sentence. */
    readonly doing: string;
    readonly candidates: readonly {
      readonly edit: { readonly start: number; readonly end: number; readonly replacement: string };
      readonly placeholders: readonly Diagnostics.Placeholder[];
      readonly moved: (offset: number) => number | undefined;
      /** Where the new name's use, or the call, stands in the edited text. */
      readonly use: { readonly start: number; readonly end: number };
      /** Whether the expression's type is written. */
      readonly typesResult: boolean;
      /** The names a call hands on, in the edited text. */
      readonly arguments: readonly { readonly start: number; readonly end: number }[];
    }[];
    readonly seat: string;
    readonly literal: boolean;
    readonly unwritable?: string;
    /** Whether an offset of the text before the edit is in a new function's body, whose names are not compared. */
    readonly body: (offset: number) => boolean;
    /** Whether a report that goes away refuses the edit. */
    readonly keepsReports: boolean;
    readonly disabled?: undefined;
  }
  | { readonly title: string; readonly disabled: string; readonly candidates?: undefined };

function letExtract(extract: ExtractLet): Extraction {
  if (extract.candidates === undefined) return extract;
  return {
    ...extract,
    doing: "Naming it with a `let`",
    body: () => false,
    keepsReports: false,
    candidates: extract.candidates.map((candidate) => ({
      ...candidate,
      use: { start: candidate.use, end: candidate.use + extract.name.length },
      typesResult: candidate.typed,
      arguments: [],
    })),
  };
}

function functionExtract(extract: ExtractFunction): Extraction {
  if (extract.candidates === undefined) return extract;
  return {
    ...extract,
    doing: "Making it a function",
    body: (offset) => extract.body.start <= offset && offset < extract.body.end,
    keepsReports: true,
    candidates: extract.candidates.map((candidate) => ({
      ...candidate,
      use: candidate.call,
      typesResult: candidate.typed === "result" || candidate.typed === "both",
    })),
  };
}
