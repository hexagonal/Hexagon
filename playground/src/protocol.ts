/** Messages exchanged with the compiler worker.
 *
 * The browser UI and compiler deliberately communicate through serializable
 * values. This keeps worker ownership clear and prevents editor objects from
 * leaking into the platform-neutral compiler API.
 */

export interface CompileRequest {
  readonly kind: "compile";
  readonly version: number;
  readonly source: string;
}

/** One instance that publishes no public handle; see `CompileSuccess.unpublishedHandles`. */
export interface UnpublishedHandle {
  /** The handle it would have published, e.g. `describeBox`. */
  readonly name: string;
  /** The instance, as `Describe<Box>`. */
  readonly instance: string;
  readonly reason: "withheld" | "tie" | "base";
  /** For `tie`, the other instances; for `base`, the base instance. */
  readonly with?: readonly string[];
  /** For `base`: the base instance's module, where it is another module's. */
  readonly module?: string;
  /** For `base`: the slot holds a dictionary the compiler builds here. */
  readonly builtIn?: true;
  /**
   * For `withheld`: the constraint whose members use `Seq`, `Array`, `JsMap`
   * or `JsSet` — the instance's own, or a base it is withheld through.
   */
  readonly cause?: string;
  /** The module the instance is written in, set where the buffer declares several. */
  readonly inModule?: string;
}

export interface PlaygroundDiagnostic {
  readonly severity: "error" | "warning" | "information";
  readonly message: string;
  readonly startOffset: number;
  readonly endOffset: number;
}

export interface TypeOccurrence {
  readonly name: string;
  readonly displayedType: string;
  readonly startOffset: number;
  readonly endOffset: number;
}

/**
 * One emitted edition of a constrained export, located in the artefact it was
 * rendered into — `Emitted.GeneratedSection` crossing the worker boundary
 * unchanged.
 *
 * One name for both artefacts because it is one shape and one plan read twice:
 * a generated *body* in the JavaScript, a generated *face with its own
 * documentation block* in the `.d.ts`. What differs between the two rows for an
 * edition is `bytes`, which is the whole point of Zero-Cost Fundamental Exports
 * §10 asking for two sizes rather than a total.
 *
 * `bytes` is UTF-8 — what the artefact weighs on disk — while the offsets index
 * `text` the way JavaScript does. The two are not interchangeable, so a size is
 * only ever read from `bytes` and never computed as `endOffset - startOffset`.
 */
export interface GeneratedSection {
  readonly kind: "FundamentalSpecialization" | "Copy";
  readonly sourceName: string;
  readonly generatedName: string;
  readonly typeArguments: readonly string[];
  readonly startOffset: number;
  readonly endOffset: number;
  readonly bytes: number;
}

export interface ExecutableModule {
  readonly path: string;
  readonly javascript: string;
  /**
   * The module's source map (`spec/source-maps.md` §1), naming its `.hex`
   * sources by `hex:///` and carrying their text. Absent for the runtime
   * module, which has no Hexagon source.
   */
  readonly sourceMap?: string;
}

export interface CompileSuccess {
  readonly kind: "compile-success";
  readonly version: number;
  readonly javascript: string;
  readonly executionModules: readonly ExecutableModule[];
  readonly entryPath: string;
  readonly generatedJavaScript: readonly GeneratedSection[];
  /**
   * The `.d.ts` half of the same accounting (Zero-Cost Fundamental Exports §10):
   * the main module's rendered edition faces, each spanning the face and the
   * documentation block re-emitted above it.
   *
   * Not derivable from `generatedJavaScript`, which is why it travels: the two
   * artefacts grow differently, and §10 asks for both sizes.
   *
   * The relation to `generatedJavaScript` is containment and not equality: this
   * pane previews *private* editions and a private declaration reaches no
   * `.d.ts` at all, and §8.3's copies publish no face either, so every row here
   * has a JavaScript counterpart and the reverse fails for exactly the private
   * editions and the copies. The two lists measure equal on a module whose
   * constrained declarations are all exported and which writes no copy, which
   * is why nothing downstream may read either length as evidence about the
   * other.
   */
  readonly generatedDeclarations: readonly GeneratedSection[];
  /**
   * The main module's exports that publish no typed entry point — Zero-Cost
   * Fundamental Exports §3.4's list, the visibility half of that exception's
   * bargain, so an author targeting JS consumers reads the absence here rather
   * than discovering it from a missing import.
   *
   * Read off the *declarations*, where §3.4's absence is literal: the emitted
   * ESM beside them may still carry the export's evidence-taking form as
   * cross-module plumbing, and what the exception removes is the typed surface.
   */
  readonly zeroEntryPointExports: readonly string[];
  /**
   * The ground instances of the project's own modules that would publish a
   * public handle (FFI Part 9 §3) but do not, and why — the compiler's
   * `Declarations.unpublishedHandles`, gathered from every module the buffer
   * declares, since a tie can sit in a module other than the entry.
   */
  readonly unpublishedHandles: readonly UnpublishedHandle[];
  /**
   * The main module's shipped `.d.ts`: the text the compiler emits for it, byte
   * for byte, import lines included (FFI Part 1 §8.3 obligation 6). It declares
   * exported bindings only; the JavaScript beside it holds the rest.
   */
  readonly declarationFile: string;
  /**
   * The main module exports nothing, so `declarationFile` declares
   * nothing (it is `export {};`). The pane says so in a note of its own rather
   * than show that line as the file. When this is false and the file is still
   * `export {};` alone, the module's exports publish no declaration, and the
   * pane says that in a second note.
   */
  readonly exportsNothing: boolean;
  readonly types: readonly TypeOccurrence[];
  readonly diagnostics: readonly PlaygroundDiagnostic[];
}

export interface CompileFailure {
  readonly kind: "compile-failure";
  readonly version: number;
  readonly diagnostics: readonly PlaygroundDiagnostic[];
}

/**
 * A region of the editor buffer. Every coordinate crossing this boundary is a
 * buffer offset: the virtual files the compiler sees are the worker's business
 * and the UI has no way to name one.
 */
export interface BufferRange {
  readonly startOffset: number;
  readonly endOffset: number;
}

/** Markdown, already rendered — the same sentence the language server sends. */
export interface PlaygroundHover {
  readonly markdown: string;
  readonly range: BufferRange;
}

export interface PlaygroundTextEdit extends BufferRange {
  readonly replacement: string;
  /** The same edit as a snippet, its stand-ins selected in turn (the session's `snippet`). */
  readonly snippet?: PlaygroundSnippet;
}

/** A snippet and the range it replaces, in buffer coordinates. */
export interface PlaygroundSnippet extends BufferRange {
  readonly text: string;
}

/**
 * A repair the session offers.
 *
 * `disabled` carries the reason a repair must not be made, and an action that
 * has one has no edits. It is sent because it is the session's answer and this
 * is the shape that answer has; see `registerLanguageProviders` in `monaco.ts`
 * for how much of it a user currently sees, which is less than it should be.
 */
export interface PlaygroundCodeAction {
  readonly title: string;
  readonly kind: "quickfix" | "refactor";
  readonly edits: readonly PlaygroundTextEdit[];
  readonly disabled?: string;
  /** The repair the editor may apply on its own: the session's `preferred`. */
  readonly preferred?: true;
}

/**
 * One name that could be written at the caret — the compiler's `Completion`
 * crossing the worker boundary.
 *
 * `kind` is a plain string rather than the compiler's `CompletionKind` union on
 * purpose: the session gains kinds over time, and a kind the editor has no icon
 * for should still be offered (with a default icon) rather than refused. See
 * `completionKindOf` in `monaco-mapping.ts`.
 */
export interface PlaygroundCompletion {
  readonly name: string;
  readonly kind: string;
  /** The checker's type, for the ones that have one. */
  readonly detail?: string;
  /** The declaration's documentation as Markdown, for the ones that carry any. */
  readonly documentation?: string;
  /**
   * Shown beside the label: for a constraint member after a dot, whose member
   * it is (Method Syntax §8.4's "marked as members"), worded by the compiler's
   * `completionMark`, as the language server words it.
   */
  readonly mark?: string;
}

/**
 * Every name offered at one caret, and the text they would replace.
 *
 * `range` is the partial identifier the user has typed so far, ending at the
 * caret — empty right after a `.` or a space. It travels with the items because
 * the editor filters the list against it as the user keeps typing, and the
 * worker is the side that knows what a Hexagon identifier is (`spec/lexer.md`
 * §3); Monaco's own word pattern is not that.
 */
export interface PlaygroundCompletions {
  readonly items: readonly PlaygroundCompletion[];
  readonly range: BufferRange;
}

/**
 * The call whose arguments the caret is in — the compiler's `SignatureHelp`
 * crossing the worker boundary, its text already worded by the compiler's
 * `signatureMarkdown`, as the language server words it.
 *
 * A parameter's `range` is a place in `label`, not in the buffer, so it
 * crosses unmapped.
 */
export interface PlaygroundSignatureHelp {
  /** `name: face`, the line hover shows for the callee. */
  readonly label: string;
  /** The gloss and the declaration's documentation, as Markdown. */
  readonly documentation?: string;
  readonly parameters: readonly PlaygroundSignatureParameter[];
  /** The parameter the caret is on; past the last one when more are written than taken. */
  readonly activeParameter: number;
}

export interface PlaygroundSignatureParameter {
  /** Where the parameter stands in the label, `[start, end)`, its name included. */
  readonly range: readonly [number, number];
}

/**
 * A piece of a face drawn between the characters of the buffer — the
 * compiler's `InlayHint` crossing the worker boundary, at a buffer offset, its
 * tooltip already worded by the compiler's `inlayHintTooltipMarkdown`, as the
 * language server words it.
 */
export interface PlaygroundInlayHint {
  /** The buffer offset the hint is drawn at, before the text there. */
  readonly offset: number;
  readonly label: string;
  /**
   * `type`: a type, where one could be written. `colour`: a function's colour in
   * words. `regexGroup`: a capturing group's number, at its `(` in a literal.
   */
  readonly kind: "type" | "colour" | "regexGroup";
  /** The face the hint is a piece of, as Markdown. */
  readonly tooltip: string;
}

export interface PlaygroundRenameSubject {
  readonly name: string;
  readonly range: BufferRange;
}

export interface PlaygroundRenameRefusal {
  readonly refused: string;
}

export interface PlaygroundRenamePlan {
  readonly newName: string;
  readonly edits: readonly PlaygroundTextEdit[];
}

/**
 * Every request that asks the session about one position or region.
 *
 * The source travels with the request rather than being accumulated from edits,
 * so an answer is always computed against text the caller named exactly. The
 * `version` is what the caller does with it afterwards: a reply about text the
 * user has since changed is dropped rather than applied.
 */
interface ServiceRequest {
  readonly id: number;
  readonly version: number;
  readonly source: string;
}

export interface HoverRequest extends ServiceRequest {
  readonly kind: "hover";
  readonly offset: number;
  /**
   * Where a selection the pointer is inside ends, when there is one: the
   * selection is `[offset, end)`, and the hover answers with the type of the
   * expression it names (`AnalysisSession.hoverSelection`).
   */
  readonly end?: number;
}

/** What "Expand Selection" grows through from each offset. */
export interface SelectionRangesRequest extends ServiceRequest {
  readonly kind: "selection-ranges";
  readonly offsets: readonly number[];
}

/**
 * Where a hover would answer, for the whole document at once.
 *
 * The only request here that names no position: it is asked by the host that has
 * to open the hover itself, which needs the answer before there is a position to
 * ask about. See `PlaygroundAnalysis.hoverSpans`.
 */
export interface HoverSpansRequest extends ServiceRequest {
  readonly kind: "hover-spans";
}

export interface CodeActionsRequest extends ServiceRequest, BufferRange {
  readonly kind: "code-actions";
  /**
   * The dev asked, from a menu or a key, rather than the editor asking on its
   * own as the caret moves: the rewrites between forms come only then.
   */
  readonly invoked: boolean;
}

export interface CompletionRequest extends ServiceRequest {
  readonly kind: "completion";
  readonly offset: number;
}

export interface SignatureHelpRequest extends ServiceRequest {
  readonly kind: "signature-help";
  readonly offset: number;
}

/** The hints whose offsets fall in a region of the buffer, ends included. */
export interface InlayHintsRequest extends ServiceRequest, BufferRange {
  readonly kind: "inlay-hints";
}

/** The options Format document and Format selection run with (Canonical Layout §3). */
export interface PlaygroundFormatOptions {
  /** A number of characters, or `undefined` for Unlimited. */
  readonly maximumLineLength: number | undefined;
  readonly collapseExtraSpaces: boolean;
  readonly leaveTrailingCommasAsWritten: boolean;
  readonly applyWidthLimits: boolean;
}

/** Format document, or, with `range`, Format selection (Canonical Layout §2). */
export interface FormatRequest extends ServiceRequest {
  readonly kind: "format";
  readonly options: PlaygroundFormatOptions;
  readonly range?: BufferRange;
}

/**
 * The formatter's answer: its edits, or none, with a refusal's words. A
 * syntax error carries no words, since the error is already shown (§2.3).
 */
export type PlaygroundFormatResult =
  /** Each edit a run of whitespace, with no snippet. */
  | { readonly kind: "formatted"; readonly edits: readonly PlaygroundTextEdit[] }
  | { readonly kind: "syntax-error" }
  | { readonly kind: "refused"; readonly message: string };

export interface DefinitionRequest extends ServiceRequest {
  readonly kind: "definition";
  readonly offset: number;
}

export interface ReferencesRequest extends ServiceRequest {
  readonly kind: "references";
  readonly offset: number;
}

export interface PrepareRenameRequest extends ServiceRequest {
  readonly kind: "prepare-rename";
  readonly offset: number;
}

export interface RenameRequest extends ServiceRequest {
  readonly kind: "rename";
  readonly offset: number;
  readonly newName: string;
}

interface ServiceReply {
  readonly id: number;
  readonly version: number;
}

export interface HoverReply extends ServiceReply {
  readonly kind: "hover";
  readonly hover: PlaygroundHover | undefined;
}

export interface SelectionRangesReply extends ServiceReply {
  readonly kind: "selection-ranges";
  /** For each offset asked about, the ranges around it, innermost first. */
  readonly ranges: readonly (readonly BufferRange[])[];
}

export interface HoverSpansReply extends ServiceReply {
  readonly kind: "hover-spans";
  readonly ranges: readonly BufferRange[];
}

export interface CodeActionsReply extends ServiceReply {
  readonly kind: "code-actions";
  readonly actions: readonly PlaygroundCodeAction[];
}

export interface CompletionReply extends ServiceReply {
  readonly kind: "completion";
  readonly completions: PlaygroundCompletions;
}

export interface SignatureHelpReply extends ServiceReply {
  readonly kind: "signature-help";
  readonly help: PlaygroundSignatureHelp | undefined;
}

export interface InlayHintsReply extends ServiceReply {
  readonly kind: "inlay-hints";
  readonly hints: readonly PlaygroundInlayHint[];
}

export interface FormatReply extends ServiceReply {
  readonly kind: "format";
  readonly result: PlaygroundFormatResult;
}

export interface DefinitionReply extends ServiceReply {
  readonly kind: "definition";
  readonly ranges: readonly BufferRange[];
}

export interface ReferencesReply extends ServiceReply {
  readonly kind: "references";
  readonly ranges: readonly BufferRange[];
}

export interface PrepareRenameReply extends ServiceReply {
  readonly kind: "prepare-rename";
  readonly subject: PlaygroundRenameSubject | PlaygroundRenameRefusal | undefined;
}

export interface RenameReply extends ServiceReply {
  readonly kind: "rename";
  readonly result: PlaygroundRenamePlan | PlaygroundRenameRefusal | undefined;
}

/**
 * A request the worker could not answer at all, as opposed to one it answered
 * with nothing.
 *
 * The user sees the same thing either way — the editor draws nothing — and that
 * is not the point of keeping them apart. The point is the console: a service
 * that has started throwing is otherwise indistinguishable from a service with
 * nothing to say, and the difference only becomes visible if something says so.
 */
export interface ServiceFailure extends ServiceReply {
  readonly kind: "service-failure";
  readonly message: string;
}

export type CompilerRequest =
  | CompileRequest
  | HoverRequest
  | HoverSpansRequest
  | SelectionRangesRequest
  | CodeActionsRequest
  | CompletionRequest
  | SignatureHelpRequest
  | InlayHintsRequest
  | FormatRequest
  | DefinitionRequest
  | ReferencesRequest
  | PrepareRenameRequest
  | RenameRequest;

export type ServiceReplyMessage =
  | HoverReply
  | HoverSpansReply
  | SelectionRangesReply
  | CodeActionsReply
  | CompletionReply
  | SignatureHelpReply
  | InlayHintsReply
  | FormatReply
  | DefinitionReply
  | ReferencesReply
  | PrepareRenameReply
  | RenameReply
  | ServiceFailure;

export type CompilerResponse = CompileSuccess | CompileFailure;
export type CompilerMessage = CompilerResponse | ServiceReplyMessage;

export interface ExecuteRequest {
  readonly kind: "execute";
  readonly version: number;
  readonly modules: readonly ExecutableModule[];
  readonly entryPath: string;
  /** The input box's text, which the run reads as its standard input. */
  readonly input: string;
}

export interface ExecuteSuccess {
  readonly kind: "execute-success";
  readonly version: number;
  /** The status the program reports, as Node would: 0 unless it set one. */
  readonly exitStatus: number;
}

/**
 * Text a run wrote, in the order it wrote it: a `Debug.log` line with its line
 * feed, or what one `Stdio` write handed its descriptor (`spec/program-io.md`
 * §6). Text need not end a line.
 */
export interface ExecuteOutput {
  readonly kind: "execute-output";
  readonly version: number;
  readonly stream: "stdout" | "stderr";
  readonly text: string;
}

export interface ExecuteFailure {
  readonly kind: "execute-failure";
  readonly version: number;
  readonly message: string;
}

export type ExecutionRequest = ExecuteRequest;
export type ExecutionResponse = ExecuteSuccess | ExecuteFailure;
export type ExecutionEvent = ExecuteOutput | ExecutionResponse;
