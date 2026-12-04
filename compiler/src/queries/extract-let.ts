/**
 * Compiler-owned source query: Extract into a `let`.
 *
 * A selected expression gets a name: a new `let` in the innermost body that
 * holds it, just above the statement it is in, and the name in its place. The
 * name is `extracted`, or the first of `extracted2`, `extracted3`… the module
 * does not write, one stand-in in both places for the dev to type once.
 *
 * What the rewrite may do is ruled by what the program means, and the query
 * answers only the half of that the text can: where the `let` goes, whether the
 * expression would still run exactly when it ran, and what the edit is. The
 * other half, whether the extracted expression keeps its type and the
 * program everything else, is the session's, which compiles the edit
 * (`AnalysisSession.codeActions`).
 *
 * - **The innermost body.** A block's statements, a lambda's or function's
 *   body, an `if`'s branches, a `match` or `try` arm's body, a loop's body, a
 *   `try`'s or `attempt`'s or `assume`'s body. A body that is not a block
 *   becomes one, the `let` its first line.
 * - **When it runs.** A `let` runs where it stands, once. So an expression
 *   that runs only sometimes, or more than once, within its statement is
 *   refused, with the reason: the right side of `and`, `or` and `implies`
 *   (write the operator as an `if` first), a `while` head, and a `when`
 *   guard. An expression that is impure or may fail moves only where nothing
 *   before it in its statement is impure, may fail, or assigns a `var` it
 *   reads, and is refused where a `match`'s `catch` guards it. Any expression
 *   is refused where something before it in its statement assigns a `var` it
 *   reads, which it would read too early.
 * - **Its type.** The edit is written twice, without the type and with the
 *   type the expression has where it stands, for the session to take the
 *   first that keeps everything (`ExtractLetCandidate.typed`).
 */

import type * as Diagnostics from "../support/diagnostics.js";
import type * as Source from "../support/source.js";
import type * as Parsed from "../syntax/parsed/index.js";
import type * as Resolved from "../syntax/resolved/index.js";
import * as Typed from "../syntax/typed/index.js";
import { selectedExpression } from "./expression-types.js";
import { namesIn, parsedText, sameReading, type TextEdit } from "./same-reading.js";
import { spellType, typeNamesOf, unspellable, VariableNames } from "./type-spelling.js";

export const EXTRACT_LET_TITLE = "Extract into a `let`";

export interface ExtractLetInput {
  readonly file: Source.File;
  readonly parsed: Parsed.Module;
  readonly typed: Typed.Module;
  readonly resolved: Resolved.Module;
  readonly start: number;
  readonly end: number;
  /** The file a module of this full name was compiled from (Packages §2.3). */
  readonly fileOfModule?: (moduleName: string) => Source.FileId | undefined;
}

/** One way of writing the edit, for the session to compile. */
export interface ExtractLetCandidate {
  readonly edit: TextEdit;
  /** The name's two stand-ins in `edit`'s replacement, one stop. */
  readonly placeholders: readonly Diagnostics.Placeholder[];
  /** Where the new name's binding starts in the edited text. */
  readonly binding: number;
  /** Where the new name's use, in the expression's place, starts in the edited text. */
  readonly use: number;
  /** Where an offset of the text before the edit is after it; `undefined` for text the edit removes. */
  readonly moved: (offset: number) => number | undefined;
  /** Whether the `let` writes the expression's type. */
  readonly typed: boolean;
}

export type ExtractLet =
  | {
    readonly title: string;
    readonly name: string;
    /** The candidates, the one without a type first. */
    readonly candidates: readonly ExtractLetCandidate[];
    /** The expression's type where it stands, as `shownAlone` shows it. */
    readonly seat: string;
    /**
     * A lone integer literal, which is left untyped wherever its type would
     * change: on its own it is an `Int`, widened where it is used.
     */
    readonly literal: boolean;
    /** Why no candidate writes the type, where none does. */
    readonly unwritable?: string;
    readonly disabled?: undefined;
  }
  | { readonly title: string; readonly disabled: string; readonly candidates?: undefined };

/** A parsed node, and the field of its parent it stands in. */
export interface Step {
  readonly node: Record<string, unknown>;
  readonly key: string;
}

/**
 * Extract into a `let` for a selection, or nothing where the selection is not
 * one whole expression the checker typed.
 */
export function extractLet(input: ExtractLetInput): ExtractLet | undefined {
  const { file, parsed } = input;
  const title = EXTRACT_LET_TITLE;
  const selected = selectedExpression({ file, parsed, typed: input.typed }, input.start, input.end);
  if (selected === undefined) return undefined;
  const path = pathTo(parsed.items, selected.expression);
  if (path === undefined) return undefined;
  const parent = path.at(-1);
  // What an assignment writes to is not a value that could be named first.
  if (parent?.node.kind === "Assignment" && parent.key === "target") return undefined;
  if (selected.expression.kind === "Block") {
    return { title, disabled: "It is a block of statements. Select an expression inside it." };
  }

  // The innermost body, walking out from the selection, and what lies between.
  const effects = effectsOf(selected.expression);
  let body: { readonly kind: "block"; readonly item: Parsed.Item; readonly items: readonly Parsed.Item[] } | { readonly kind: "slot"; readonly expression: Parsed.Expr } | undefined;
  let inner: object = selected.expression;
  for (let at = path.length - 1; at >= 0 && body === undefined; at -= 1) {
    const { node, key } = path[at]!;
    const refused = refusalAt(node, key, inner, effects);
    if (refused !== undefined) return { title, disabled: refused };
    if (node.kind === "Block" && key === "items") body = { kind: "block", item: inner as Parsed.Item, items: node.items as readonly Parsed.Item[] };
    else if (isBodySlot(node, key, path[at - 1])) body = { kind: "slot", expression: inner as Parsed.Expr };
    inner = node;
  }
  if (body === undefined) {
    // An item's own value: a top-level `let`'s or `var`'s.
    const item = path[0]?.node;
    const value = item?.value as Parsed.Expr | undefined;
    if ((item?.kind !== "Let" && item?.kind !== "Var") || value === undefined || value.kind === "Lambda") {
      return { title, disabled: "There is no body around it for a `let` to go in." };
    }
    body = { kind: "slot", expression: value };
  }
  const statement = body.kind === "block" ? body.item : body.expression;
  // A block written on its head's line, as a one-line loop body is, opens lines like a body that is not a block.
  const before = file.text.slice(file.text.lastIndexOf("\n", statement.span.start.offset - 1) + 1, statement.span.start.offset);
  const oneLine = body.kind === "block" && body.items.length === 1 && before.trim() !== "";

  // What runs before it in its statement.
  const earlier = effectsBefore(statement, selected.start);
  const reads = namesRead(selected.expression);
  const assigned = earlier.assigned.find((name) => reads.has(name));
  if (assigned !== undefined) {
    return {
      title,
      disabled: `\`${assigned}\` is assigned before it in its statement, so the \`let\` would read it too early.`,
    };
  }
  const overwritten = effects.assigns?.find((name) => earlier.read.has(name));
  if (overwritten !== undefined) {
    return {
      title,
      disabled: `It assigns \`${overwritten}\`, which is read before it in its statement, so the \`let\` would assign it too early.`,
    };
  }
  if (effects.impure || effects.fails) {
    const first = earlier.impure ?? earlier.fails ?? earlier.assigning;
    if (first !== undefined) {
      return {
        title,
        disabled: `It ${describe(effects)}, and \`${short(file, first)}\` runs before it in its statement, so the \`let\` would change which runs first.`,
      };
    }
  }

  // A group is named without its parentheses, which only group.
  const named = ungroup(selected.expression);
  const name = freshName(parsed);
  const literal = lone(named);
  const seat = shownAlone({ variables: [...Typed.collectTypeVariables(selected.type)], constraints: [], type: selected.type });
  let annotation: string | undefined;
  let unwritable: string | undefined;
  if (Typed.collectTypeVariables(selected.type).size > 0 || Typed.collectEffectVariables(selected.type).size > 0) {
    unwritable = `its type here, \`${seat}\`, has variables, which a \`let\` inside the function cannot write`;
  } else {
    const spelled = spellType(selected.type, typeNamesOf(input.resolved, input.fileOfModule), new VariableNames());
    if (unspellable(spelled)) unwritable = spelled.unspellable;
    else annotation = spelled.text;
  }

  const candidates: ExtractLetCandidate[] = [];
  for (const typed of annotation === undefined ? [false] : [false, true]) {
    const head = `let ${name}${typed ? `: ${annotation}` : ""} = `;
    const written = layouts(file, parsed, {
      statement,
      wraps: body.kind === "slot" || oneLine,
      opens: body.kind === "slot",
      selection: { start: selected.start, end: selected.end },
      named: { start: named.span.start.offset, end: endOf(file, parsed, named, selected.end) },
      head,
      name,
    });
    if (written === undefined) {
      return { title, disabled: "Written with a `let` here, it would parse as a different program." };
    }
    candidates.push({ ...written, typed });
  }
  return {
    title,
    name,
    candidates,
    seat,
    literal,
    ...(unwritable === undefined ? {} : { unwritable }),
  };
}

/**
 * A type shown on its own, every variable lettered: how the session compares
 * the type the new name's use has with the type the expression had there.
 */
export function shownAlone(scheme: Typed.Scheme): string {
  const decided = [...Typed.collectEffectVariables(scheme.type)].filter((variable) => !scheme.variables.includes(variable));
  const free = [...Typed.collectTypeVariables(scheme.type)].filter((variable) => !scheme.variables.includes(variable));
  return Typed.displayCallFace(
    { ...scheme, variables: [...scheme.variables, ...free], callersChoice: [...(scheme.callersChoice ?? []), ...decided] },
    undefined,
    new Typed.Letters(),
  ).type;
}

/** The objects from a module's items down to `target`, each with the field that holds the next. */
export function pathTo(items: readonly Parsed.Item[], target: object): readonly Step[] | undefined {
  const steps: Step[] = [];
  const walk = (value: unknown, owner: Record<string, unknown> | undefined, key: string): boolean => {
    if (value === target) return true;
    if (Array.isArray(value)) return value.some((each) => walk(each, owner, key));
    if (value === null || typeof value !== "object") return false;
    const node = value as Record<string, unknown>;
    if (owner !== undefined) steps.push({ node: owner, key });
    for (const field of Object.keys(node)) {
      if (field === "span" || field.endsWith("Span")) continue;
      if (walkField(node, field)) return true;
    }
    if (owner !== undefined) steps.pop();
    return false;
  };
  // Each field of `node` walked with `node` as its owner.
  const walkField = (node: Record<string, unknown>, field: string): boolean => {
    const value = node[field];
    if (value === target) {
      steps.push({ node, key: field });
      return true;
    }
    if (Array.isArray(value)) {
      for (const each of value) {
        if (each === target) {
          steps.push({ node, key: field });
          return true;
        }
        if (each !== null && typeof each === "object" && walk(each, node, field)) return true;
      }
      return false;
    }
    return value !== null && typeof value === "object" && walk(value, node, field);
  };
  for (const item of items) {
    if (item === target) return [];
    if (walk(item, undefined, "")) return steps;
  }
  return undefined;
}

/**
 * Whether `key` of `node` is a body: where what is written runs on its own
 * terms, not as a part of the expression around it. `outer` is the step
 * above, for a `match` arm, whose body is a body of the `match`.
 */
function isBodySlot(node: Record<string, unknown>, key: string, outer: Step | undefined): boolean {
  switch (node.kind) {
    case "Lambda":
    case "While":
    case "For":
    case "Attempt":
    case "Assume":
      return key === "body";
    case "Try":
      return key === "body";
    case "If":
      return key === "consequence" || key === "alternative";
    default:
      // A `match` or `try` arm, which carries no `kind`.
      return node.kind === undefined && "pattern" in node && key === "body" &&
        (outer?.node.kind === "Match" || outer?.node.kind === "Try");
  }
}

/**
 * Why the selection cannot be named before its statement, judged at one step
 * out from it: `inner`, which holds it, stands in `key` of `node`.
 */
function refusalAt(node: Record<string, unknown>, key: string, inner: object, effects: Effects): string | undefined {
  if (node.kind === "Binary" && key === "right") {
    const operator = node.operator === "And" ? "and" : node.operator === "Or" ? "or" : node.operator === "Implies" ? "implies" : undefined;
    if (operator !== undefined) {
      return `It runs only where the left side of \`${operator}\` does not settle the answer, and a \`let\` would run it every time. Write the \`${operator}\` as an \`if\` first.`;
    }
  }
  // A chain's third and later operands run only where the comparisons before them hold.
  if (node.kind === "Comparison" && key === "operands" && (node.operands as readonly object[]).indexOf(inner) >= 2) {
    return "It runs only where the comparisons before it in the chain hold, and a `let` would run it every time.";
  }
  if (node.kind === "While" && key === "condition") {
    return "It is part of a `while` head, which runs before every pass, and a `let` would run it once.";
  }
  if (node.kind === undefined && "pattern" in node && key === "guard") {
    return "It is part of a `when` guard, which runs only where its arm's pattern matches.";
  }
  if (node.kind === "Assert" && key === "condition") {
    return "`assert` reports its condition's text, which would then be the new name.";
  }
  if (node.kind === "Match" && key === "scrutinee" && node.catchArms !== undefined && (effects.impure || effects.fails)) {
    return "It runs inside the `match`'s `catch`, and a `let` would run it outside.";
  }
  return undefined;
}

interface Effects {
  readonly impure: boolean;
  readonly fails: boolean;
  /** The `var`s it assigns. */
  readonly assigns?: readonly string[];
}

/** What an expression's own evaluation does: what the marks it writes say, outside the lambdas it builds. */
function effectsOf(expression: Parsed.Expr): Effects {
  let impure = false;
  let fails = false;
  const assigns: string[] = [];
  visitEvaluated(expression, (node) => {
    const effect = effectOf(node);
    impure ||= effect.impure;
    fails ||= effect.fails;
    if (effect.assigns !== undefined) assigns.push(effect.assigns);
  });
  return { impure, fails, assigns };
}

/** One node's own effect: its mark, an `assert`'s failure, an assignment's write. */
function effectOf(node: Record<string, unknown>): { readonly impure: boolean; readonly fails: boolean; readonly assigns?: string } {
  if (node.kind === "Call" || node.kind === "PatternConstruction" || (node.kind === "Binary" && node.operator === "Pipe")) {
    const mark = node.mark as Parsed.CallMark | undefined;
    const reading = node.reading === true;
    return { impure: mark === "bang" || mark === "tilde", fails: !reading && (mark === "bang" || mark === "caret") };
  }
  if (node.kind === "Assert") return { impure: false, fails: true };
  if (node.kind === "Assignment") {
    const target = node.target as Parsed.Expr;
    // An element or field written is a write to what another name may hold.
    return target.kind === "Name" ? { impure: false, fails: false, assigns: target.name.text } : { impure: true, fails: false };
  }
  return { impure: false, fails: false };
}

/**
 * What runs in `statement` before the text at `start`: the first piece that is
 * impure, the first that may fail, the first assignment, and the names
 * assigned. A piece runs before the selection where its text ends before it,
 * outside the lambdas the statement builds, which run only when called.
 */
function effectsBefore(statement: object, start: number): {
  readonly impure?: Source.Span;
  readonly fails?: Source.Span;
  readonly assigning?: Source.Span;
  readonly assigned: readonly string[];
  /** The names read before it. */
  readonly read: ReadonlySet<string>;
} {
  let impure: Source.Span | undefined;
  let fails: Source.Span | undefined;
  let assigning: Source.Span | undefined;
  const assigned: string[] = [];
  const read = new Set<string>();
  const visit = (value: unknown): void => {
    if (Array.isArray(value)) return value.forEach(visit);
    if (value === null || typeof value !== "object") return;
    const node = value as Record<string, unknown>;
    const span = node.span as Source.Span | undefined;
    if (span !== undefined && span.start.offset >= start) return;
    if (node.kind === "Lambda") return;
    if (span !== undefined && span.end.offset <= start) {
      const effect = effectOf(node);
      if (effect.impure) impure ??= span;
      if (effect.fails) fails ??= span;
      if (effect.assigns !== undefined) {
        assigning ??= span;
        assigned.push(effect.assigns);
      }
      if (node.kind === "Name") read.add((node.name as Parsed.Name).text);
    }
    for (const key of Object.keys(node)) if (key !== "span" && !key.endsWith("Span")) visit(node[key]);
  };
  visit(statement);
  return {
    ...(impure === undefined ? {} : { impure }),
    ...(fails === undefined ? {} : { fails }),
    ...(assigning === undefined ? {} : { assigning }),
    assigned,
    read,
  };
}

/** Every node an expression's evaluation reaches, outside the lambdas it builds. */
function visitEvaluated(value: unknown, visit: (node: Record<string, unknown>) => void): void {
  if (Array.isArray(value)) return value.forEach((each) => visitEvaluated(each, visit));
  if (value === null || typeof value !== "object") return;
  const node = value as Record<string, unknown>;
  if (node.kind === "Lambda") return;
  visit(node);
  for (const key of Object.keys(node)) if (key !== "span" && !key.endsWith("Span")) visitEvaluated(node[key], visit);
}

/** The names an expression reads, its lambdas' included. */
function namesRead(expression: Parsed.Expr): ReadonlySet<string> {
  const names = new Set<string>();
  const visit = (value: unknown): void => {
    if (Array.isArray(value)) return value.forEach(visit);
    if (value === null || typeof value !== "object") return;
    const node = value as Record<string, unknown>;
    if (node.kind === "Name") names.add((node.name as Parsed.Name).text);
    for (const key of Object.keys(node)) if (key !== "span" && !key.endsWith("Span")) visit(node[key]);
  };
  visit(expression);
  return names;
}

function describe(effects: Effects): string {
  return effects.impure && effects.fails ? "is impure and may fail" : effects.impure ? "is impure" : "may fail";
}

/** A piece's text for a sentence: its first line, shortened. */
function short(file: Source.File, span: Source.Span): string {
  const line = file.text.slice(span.start.offset, span.end.offset).split("\n")[0]!.trim();
  return line.length > 40 ? `${line.slice(0, 39)}…` : line;
}

export function ungroup(expression: Parsed.Expr): Parsed.Expr {
  return expression.kind === "Group" ? ungroup(expression.expression) : expression;
}

/** A lone integer literal, negated or not. */
export function lone(expression: Parsed.Expr): boolean {
  const bare = ungroup(expression);
  return bare.kind === "Integer" || (bare.kind === "Unary" && bare.operator === "Negate" && ungroup(bare.operand).kind === "Integer");
}

/** An expression's text's end, without the spaces and line breaks its span can carry, and never past `limit`. */
export function endOf(file: Source.File, parsed: Parsed.Module, expression: Parsed.Expr, limit: number): number {
  let at = Math.min(expression.span.end.offset, limit);
  const inComment = (offset: number): boolean =>
    parsed.comments.some(({ span }) => span.start.offset <= offset && offset < span.end.offset);
  while (at > expression.span.start.offset && (" \t\r\n".includes(file.text[at - 1]!) || inComment(at - 1))) at -= 1;
  return at;
}

/** `extracted`, or the first of `extracted2`, `extracted3`, … the module does not write. */
export function freshName(parsed: Parsed.Module): string {
  const written = namesIn(parsed.items);
  for (let count = 1;; count += 1) {
    const name = count === 1 ? "extracted" : `extracted${count}`;
    if (!written.has(name)) return name;
  }
}

interface Layout {
  /** The statement the `let` goes above, or the body it opens. */
  readonly statement: { readonly span: Source.Span };
  /** Whether the `let` opens lines below the line the body began on, rather than going above a statement that starts its line or after a `;`. */
  readonly wraps: boolean;
  /** Whether the body is an expression that becomes a block, rather than a block's statement. */
  readonly opens: boolean;
  /** The text the name replaces. */
  readonly selection: { readonly start: number; readonly end: number };
  /** The text the `let` names: the selection, without parentheses around it. */
  readonly named: { readonly start: number; readonly end: number };
  /** `let extracted = `, or with the type. */
  readonly head: string;
  readonly name: string;
}

/**
 * The edit, laid out the first way that parses as the program before it with
 * the expression named: each way of placing what the body's line holds after
 * the body, where it becomes a block.
 */
function layouts(
  file: Source.File,
  parsed: Parsed.Module,
  layout: Layout,
): Omit<ExtractLetCandidate, "typed"> | undefined {
  const { text } = file;
  const start = layout.statement.span.start.offset;
  const lineStart = text.lastIndexOf("\n", start - 1) + 1;
  const startsLine = text.slice(lineStart, start).trim() === "";
  const lineIndent = indentation(text, lineStart);
  const namedLine = text.lastIndexOf("\n", layout.named.start - 1) + 1;
  const namedIndent = indentation(text, namedLine);

  const tries: Omit<ExtractLetCandidate, "typed">[] = [];
  const build = (rest: "same" | "below" | "none"): void => {
    const out = new Built(text);
    out.copy(lineStart, start, 0);
    // Where the `let` line begins, and the indentation of the lines that follow it.
    let indent: number;
    if (startsLine) {
      indent = start - lineStart;
    } else if (layout.wraps) {
      indent = lineIndent + 4;
      out.trimEnd();
      out.write(`\n${" ".repeat(indent)}`);
    } else {
      // A statement after another on its line, after `;`: the `let` is one more.
      indent = -1;
    }
    out.write(layout.head);
    const binding = out.length - layout.head.length + "let ".length;
    if (indent >= 0) {
      if (!out.copy(layout.named.start, layout.named.end, indent - namedIndent)) return;
      out.write(`\n${" ".repeat(indent)}`);
    } else {
      if (!out.copy(layout.named.start, layout.named.end, 0)) return;
      out.write("; ");
    }
    const shift = startsLine || indent < 0 ? 0 : indent - lineIndent;
    if (!out.copy(start, layout.selection.start, shift)) return;
    const use = out.length;
    out.write(layout.name);
    let end = layout.selection.end;
    if (layout.wraps && !startsLine) {
      const statementEnd = Math.max(endOfText(text, parsed, layout.statement.span), end);
      if (!out.copy(end, statementEnd, shift)) return;
      end = statementEnd;
      const lineEnd = text.indexOf("\n", end) === -1 ? text.length : text.indexOf("\n", end);
      const after = text.slice(end, lineEnd);
      const solidAfter = after.trim() !== "" && !after.trim().startsWith("--");
      if (rest === "below") {
        if (!solidAfter) return;
        const spaces = after.length - after.trimStart().length;
        out.write(`\n${" ".repeat(lineIndent)}`);
        end += spaces;
      }
    }
    const replacement = out.text;
    const placeholders: Diagnostics.Placeholder[] = [
      { start: binding - lineStart, end: binding - lineStart + layout.name.length, stop: 1 },
      { start: use - lineStart, end: use - lineStart + layout.name.length, stop: 1 },
    ].sort((left, right) => left.start - right.start);
    const edit = { start: lineStart, end, replacement: replacement.slice(lineStart) };
    const delta = edit.replacement.length - (end - lineStart);
    const moved = (offset: number): number | undefined =>
      offset < lineStart ? offset : offset >= end ? offset + delta : out.moved(offset);
    tries.push({ edit, placeholders, binding, use, moved });
  };
  for (const rest of ["same", "below"] as const) build(rest);
  return tries.find((each) => readsNamed(file, parsed, layout, each));
}

/** The text an edit's output starts from: everything before the edit, so offsets in it are the edited file's. */
export class Built {
  text: string;
  readonly #source: string;
  readonly #runs: { readonly from: number; readonly to: number; readonly at: number }[] = [];

  constructor(source: string) {
    this.#source = source;
    this.text = "";
  }

  get length(): number {
    return this.text.length;
  }

  write(text: string): void {
    this.text += text;
  }

  /** Takes away the spaces the text ends in. */
  trimEnd(): void {
    this.text = this.text.replace(/[ \t]+$/, "");
  }

  /**
   * Copies `[from, to)` of the source, each line after the first indented by
   * `shift` more spaces, or fewer; false where a line has fewer spaces to
   * take away.
   */
  copy(from: number, to: number, shift: number): boolean {
    if (this.text === "" && from > 0) this.text = this.#source.slice(0, from);
    let at = from;
    while (at < to) {
      const lineEnd = this.#source.indexOf("\n", at);
      const stop = lineEnd === -1 || lineEnd >= to ? to : lineEnd + 1;
      this.#runs.push({ from: at, to: stop, at: this.text.length });
      this.text += this.#source.slice(at, stop);
      at = stop;
      if (at < to && this.#source[at - 1] === "\n") {
        if (shift > 0) this.text += " ".repeat(shift);
        else if (shift < 0) {
          if (!this.#source.startsWith(" ".repeat(-shift), at)) {
            // A blank line has nothing to take away.
            const blank = /^[ \t]*(\r?\n|$)/.exec(this.#source.slice(at, to));
            if (blank === null) return false;
            continue;
          }
          at += -shift;
        }
      }
    }
    return true;
  }

  moved(offset: number): number | undefined {
    const run = this.#runs.find(({ from, to }) => from <= offset && offset < to);
    return run === undefined ? undefined : run.at + offset - run.from;
  }
}

/** The number of spaces a line begins with. */
export function indentation(text: string, lineStart: number): number {
  let at = lineStart;
  while (text[at] === " ") at += 1;
  return at - lineStart;
}

/** A span's end without the spaces, line breaks and comments it can carry at its end. */
function endOfText(text: string, parsed: Parsed.Module, span: Source.Span): number {
  let at = span.end.offset;
  const inComment = (offset: number): boolean =>
    parsed.comments.some((comment) => comment.span.start.offset <= offset && offset < comment.span.end.offset);
  while (at > span.start.offset && (" \t\r\n".includes(text[at - 1]!) || inComment(at - 1))) at -= 1;
  return at;
}

/**
 * Whether the edited text parses as the text before it, once the new name's
 * use is read as the `let`'s value, the `let` taken away, and a body it opened
 * read as the expression it was. So the layout is checked by the parser alone:
 * the expression is where it was, and every other piece of the item is too,
 * comments included, compared by their text.
 */
function readsNamed(
  file: Source.File,
  parsed: Parsed.Module,
  layout: Layout,
  candidate: Omit<ExtractLetCandidate, "typed">,
): boolean {
  const { edit } = candidate;
  const item = parsed.items.find(({ span }) => span.start.offset <= edit.start && edit.end <= span.end.offset);
  if (item === undefined) return false;
  const start = item.kind === "Fun" && item.block !== undefined
    ? item.block.span.start.offset
    : item.kind === "Honor" && item.group !== undefined
    ? item.group.span.start.offset
    : item.span.start.offset;
  // To the end of the item's last line, which an item after it on that line shares.
  const lineEnd = file.text.indexOf("\n", Math.max(item.span.end.offset, edit.end));
  const before = file.text.slice(start, lineEnd === -1 ? file.text.length : lineEnd);
  const afterText = before.slice(0, edit.start - start) + edit.replacement + before.slice(edit.end - start);
  const original = parsedText(file, before);
  const edited = parsedText(file, afterText);
  const binding = candidate.binding - start;
  const use = candidate.use - start;
  let letItem: Parsed.LetItem | undefined;
  let block: Parsed.BlockExpr | undefined;
  let name: Parsed.NameExpr | undefined;
  const find = (value: unknown, owner: unknown): void => {
    if (Array.isArray(value)) return value.forEach((each) => find(each, owner));
    if (value === null || typeof value !== "object") return;
    const node = value as Record<string, unknown>;
    const span = node.span as Source.Span | undefined;
    if (node.kind === "Let" && (node.name as Parsed.Name).span.start.offset === binding) {
      letItem = node as unknown as Parsed.LetItem;
      block = (owner as Record<string, unknown> | undefined)?.kind === "Block" ? owner as Parsed.BlockExpr : undefined;
    }
    if (node.kind === "Name" && span?.start.offset === use && (node.name as Parsed.Name).text === layout.name) {
      name = node as unknown as Parsed.NameExpr;
    }
    for (const key of Object.keys(node)) if (key !== "span" && !key.endsWith("Span")) find(node[key], node);
  };
  find(edited, undefined);
  if (letItem === undefined || block === undefined || name === undefined) return false;
  const others = block.items.filter((each) => each !== letItem);
  const opened = others[0];
  if (layout.opens && (block.items[0] !== letItem || others.length !== 1 || opened?.kind !== "ExprItem")) return false;
  const restored = substituted(
    edited,
    new Map<object, unknown>([
      [block, layout.opens && opened?.kind === "ExprItem" ? opened.expression : { ...block, items: others }],
      [name, letItem.value],
    ]),
  );
  return sameReading(withoutComments(restored), withoutComments(original)) &&
    commentTexts(restored) === commentTexts(original);
}

/** A parsed value with each node `by` names, found by identity, taken for what it maps to, in one pass. */
export function substituted(value: unknown, by: ReadonlyMap<object, unknown>): unknown {
  if (value !== null && typeof value === "object" && by.has(value)) return substituted(by.get(value), by);
  if (Array.isArray(value)) return value.map((each) => substituted(each, by));
  if (value === null || typeof value !== "object") return value;
  const copy: Record<string, unknown> = {};
  for (const [key, each] of Object.entries(value)) copy[key] = substituted(each, by);
  return copy;
}

export function withoutComments(modules: unknown): unknown {
  return (modules as readonly Record<string, unknown>[]).map(({ comments: _, ...rest }) => rest);
}

export function commentTexts(modules: unknown): string {
  return JSON.stringify(
    (modules as readonly Parsed.Module[]).flatMap(({ comments }) => comments.map(({ text }) => text)).sort(),
  );
}
