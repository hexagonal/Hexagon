/**
 * Compiler-owned source query: Extract into a function.
 *
 * A selected expression becomes a new function's body: a `let` at the top
 * level, just above the declaration the selection is in, and a call in the
 * expression's place. The names the expression reads from inside that
 * declaration become the function's parameters, and the call hands them on.
 * The function is `extracted`, or the first of `extracted2`, `extracted3`…
 * the module does not write, one stand-in in both places for the dev to type
 * once.
 *
 * What the rewrite may do is ruled by what the program means, and the query
 * answers only the half of that the text can: which names are handed on,
 * where the function goes, what the call's mark is, and what the edit is. The
 * other half, whether the expression keeps its type and the program
 * everything else, is the session's, which compiles the edit
 * (`AnalysisSession.codeActions`).
 *
 * - **The arguments.** A name handed on is read as it was, unless the
 *   parameter it meets is more general than the name and the call widens it
 *   there (Friendly Numerics §4): then the body would compute in the wider
 *   type, and the session refuses the candidate (`ExtractFunctionCandidate.arguments`).
 * - **The parameters.** A name the expression reads whose binding is inside
 *   the declaration and outside the expression, in the order of first use,
 *   with any whose type is a function last (Function Last). A name declared
 *   at the top level stays a name: the function goes above the declaration,
 *   where it is already declared. The call hands each on by name.
 * - **When it runs.** The call runs where the expression ran, and its
 *   arguments are names, whose reading does nothing. So nothing runs earlier,
 *   later, more often or less often than it did, and the refusals Extract
 *   into a `let` makes for that have no work here. A `var` declared outside
 *   the expression and assigned in it is refused, as a lambda that assigned
 *   it would be (Statements §6.2).
 * - **The mark.** The call wears the mark the expression's own calls make
 *   together, outside the lambdas it builds (Effects §3.1): `~` where one is
 *   impure, `^` where one may fail and no form there handles it (§3.6), `!`
 *   for both. A captured callback's call counts as written, as its colour
 *   reaches the new function's face through the parameter.
 * - **Its layout.** A body of one line that fits is written on the head's
 *   line, and so is one whose first line ends in its opening bracket, as a
 *   value's is; any other goes below the head, one step in. Its lines after
 *   the first keep where they stood against the first's line.
 * - **Its types.** The edit is written with no types, then with the result's,
 *   then with the parameters', then with both, for the session to take the
 *   first that keeps everything (`ExtractFunctionCandidate.typed`).
 */

import type * as Diagnostics from "../support/diagnostics.js";
import type * as Source from "../support/source.js";
import type * as Parsed from "../syntax/parsed/index.js";
import type * as Resolved from "../syntax/resolved/index.js";
import * as Typed from "../syntax/typed/index.js";
import { selectedExpression } from "./expression-types.js";
import {
  commentTexts,
  endOf,
  freshName,
  indentation,
  lone,
  pathTo,
  shownAlone,
  substituted,
  ungroup,
  withoutComments,
} from "./extract-let.js";
import { parsedText, sameReading, type TextEdit } from "./same-reading.js";
import { spellType, typeNamesOf, unspellable, VariableNames } from "./type-spelling.js";

export const EXTRACT_FUNCTION_TITLE = "Extract into a function";

/** The house line length the new function is laid out to (Canonical Layout §3.1). */
const LINE_LENGTH = 100;

export interface ExtractFunctionInput {
  readonly file: Source.File;
  readonly parsed: Parsed.Module;
  readonly typed: Typed.Module;
  readonly resolved: Resolved.Module;
  readonly start: number;
  readonly end: number;
  /** The file a module of this full name was compiled from (Packages §2.3). */
  readonly fileOfModule?: (moduleName: string) => Source.FileId | undefined;
}

/** Which types a candidate writes. */
export type Written = "none" | "result" | "parameters" | "both";

/** One way of writing the edit, for the session to compile. */
export interface ExtractFunctionCandidate {
  readonly edit: TextEdit;
  /** The function's two stand-ins in `edit`'s replacement, one stop. */
  readonly placeholders: readonly Diagnostics.Placeholder[];
  /** Where the call starts and ends in the edited text. */
  readonly call: { readonly start: number; readonly end: number };
  /** Where each name the call hands on stands in the edited text. */
  readonly arguments: readonly { readonly start: number; readonly end: number }[];
  /** Where an offset of the text before the edit is after it; `undefined` for text the edit removes. */
  readonly moved: (offset: number) => number | undefined;
  readonly typed: Written;
}

export type ExtractFunction =
  | {
    readonly title: string;
    readonly name: string;
    /** The candidates, the one that writes fewest types first. */
    readonly candidates: readonly ExtractFunctionCandidate[];
    /** The expression's type where it stands, as `shownAlone` shows it. */
    readonly seat: string;
    /**
     * A lone integer literal, which is left untyped wherever its type would
     * change: on its own it is an `Int`, widened where it is used.
     */
    readonly literal: boolean;
    /** Why no candidate writes the result's type, where none does. */
    readonly unwritable?: string;
    /** The text that becomes the function's body, in the text before the edit. */
    readonly body: { readonly start: number; readonly end: number };
    readonly disabled?: undefined;
  }
  | { readonly title: string; readonly disabled: string; readonly candidates?: undefined };

/** A name the expression reads from its declaration, handed on as a parameter. */
interface Captured {
  readonly name: string;
  readonly first: number;
  readonly type: Typed.Type;
  /** Whether its type has variables of its own, which a parameter's written type cannot keep. */
  readonly polymorphic: boolean;
}

/**
 * Extract into a function for a selection, or nothing where the selection is
 * not one whole expression the checker typed.
 */
export function extractFunction(input: ExtractFunctionInput): ExtractFunction | undefined {
  const { file, parsed } = input;
  const title = EXTRACT_FUNCTION_TITLE;
  const selected = selectedExpression({ file, parsed, typed: input.typed }, input.start, input.end);
  if (selected === undefined) return undefined;
  const path = pathTo(parsed.items, selected.expression);
  if (path === undefined) return undefined;
  const parent = path.at(-1);
  // What an assignment writes to is not a value a call could stand for.
  if (parent?.node.kind === "Assignment" && parent.key === "target") return undefined;
  const item = parsed.items.find(({ span }) => span.start.offset <= selected.start && selected.end <= span.end.offset);
  if (item === undefined) return undefined;
  if (path.some(({ node, key }) => node.kind === "Assert" && key === "condition")) {
    return { title, disabled: "`assert` reports its condition's text, which would then be the call." };
  }

  // A `fun` block's member and an honor group's item are items of their own
  // that start under the head (Functions §7.3, Constraints §4.8): the
  // declaration is the whole block, whose members read one another.
  const block = item.kind === "Fun" ? item.block?.id : undefined;
  const declaration = {
    start: item.kind === "Fun" && item.block !== undefined
      ? item.block.span.start.offset
      : item.kind === "Honor" && item.group !== undefined
      ? item.group.span.start.offset
      : item.span.start.offset,
    end: block !== undefined
      ? Math.max(...parsed.items.map((each) => each.kind === "Fun" && each.block?.id === block ? each.span.end.offset : 0))
      : item.kind === "Honor" && item.group !== undefined
      ? item.group.span.end.offset
      : item.span.end.offset,
  };
  const captured = capturedNames(input, declaration, selected.start, selected.end);
  const assigned = assignedNames(selected.expression).find((name) => captured.some((each) => each.name === name));
  if (assigned !== undefined) {
    return {
      title,
      disabled: `It assigns \`${assigned}\`, which is declared outside it, and a function cannot assign a \`var\` declared outside it.`,
    };
  }
  // Function Last: a parameter whose type is a function goes after the others.
  const parameters = [
    ...captured.filter(({ type }) => type.kind !== "Function"),
    ...captured.filter(({ type }) => type.kind === "Function"),
  ];

  // The declaration's first line, above the comments written on it.
  const { text } = file;
  const itemLine = text.lastIndexOf("\n", declaration.start - 1) + 1;
  if (text.slice(itemLine, declaration.start).trim() !== "") {
    return { title, disabled: "Its declaration does not begin its line, so there is no line above it for the function." };
  }
  // A comment that ends on the line above, and starts its own line, is written on it.
  let insert = itemLine;
  for (;;) {
    const comment = parsed.comments.find(({ span }) =>
      span.end.offset <= insert && text.slice(span.end.offset, insert).trim() === "" &&
      !text.slice(span.end.offset, insert).includes("\n\n") &&
      text.slice(text.lastIndexOf("\n", span.start.offset - 1) + 1, span.start.offset).trim() === ""
    );
    if (comment === undefined) break;
    insert = text.lastIndexOf("\n", comment.span.start.offset - 1) + 1;
  }

  const named = ungroup(selected.expression);
  const name = freshName(parsed);
  const literal = lone(named);
  const seat = shownAlone({ variables: [...Typed.collectTypeVariables(selected.type)], constraints: [], type: selected.type });
  const names = typeNamesOf(input.resolved, input.fileOfModule);
  const variables = new VariableNames();
  const spelled = (type: Typed.Type): string | { readonly unspellable: string } => {
    const result = spellType(type, names, variables);
    return unspellable(result) ? result : result.text;
  };
  const result = spelled(selected.type);
  const unwritable = typeof result === "string" ? undefined : result.unspellable;
  const parameterTypes = parameters.map(({ type, polymorphic }) => polymorphic ? undefined : spelled(type));
  const parametersWritable = parameters.length > 0 && parameterTypes.every((each) => typeof each === "string");

  const mark = markOf(selected.expression);
  const call = `${name}${mark}(${parameters.map(({ name }) => name).join(", ")})`;
  const body = { start: named.span.start.offset, end: endOf(file, parsed, named, selected.end) };
  const candidates: ExtractFunctionCandidate[] = [];
  const writings: readonly Written[] = ["none", "result", "parameters", "both"];
  for (const typed of writings) {
    const typesResult = typed === "result" || typed === "both";
    const typesParameters = typed === "parameters" || typed === "both";
    if (typesResult && typeof result !== "string") continue;
    if (typesParameters && !parametersWritable) continue;
    const list = parameters.map(({ name }, at) => typesParameters ? `${name}: ${parameterTypes[at] as string}` : name);
    const head = `let ${name}(${list.join(", ")})${typesResult ? `: ${result as string}` : ""} =`;
    const laid = defined(text, head, body, selected.expression.kind === "Block");
    if (laid === undefined) return { title, disabled: "Its lines are indented too little to be moved into a function." };
    const opening = insert > 0 && text.slice(text.lastIndexOf("\n", insert - 2) + 1, insert).trim() !== "" ? "\n" : "";
    const edit: TextEdit = {
      start: insert,
      end: selected.end,
      replacement: `${opening}${laid.text}\n\n${
        text.slice(insert, selected.start)
      }${call}`,
    };
    const before = edit.replacement.length - (selected.start - insert) - call.length;
    const binding = opening.length + "let ".length;
    const use = edit.replacement.length - call.length;
    const delta = edit.replacement.length - (edit.end - edit.start);
    const candidate: ExtractFunctionCandidate = {
      edit,
      placeholders: [
        { start: binding, end: binding + name.length, stop: 1 },
        { start: use, end: use + name.length, stop: 1 },
      ],
      call: { start: insert + use, end: insert + use + call.length },
      arguments: parameters.reduce<{ readonly at: number; readonly spans: { start: number; end: number }[] }>(
        ({ at, spans }, { name }) => ({ at: at + name.length + 2, spans: [...spans, { start: at, end: at + name.length }] }),
        { at: insert + use + name.length + mark.length + 1, spans: [] },
      ).spans,
      moved: (offset) =>
        offset < insert
          ? offset
          : offset < selected.start
          ? offset + before
          : offset >= edit.end
          ? offset + delta
          : body.start <= offset && offset < body.end
          ? insert + opening.length + laid.moved(offset)
          : undefined,
      typed,
    };
    if (!readsCalled(file, parsed, item, candidate, { name, binding: insert + binding, block: selected.expression.kind === "Block" })) {
      return { title, disabled: "Written as a function here, it would parse as a different program." };
    }
    candidates.push(candidate);
  }
  return { title, name, candidates, seat, literal, body, ...(unwritable === undefined ? {} : { unwritable }) };
}

/**
 * The names an expression reads whose binding is inside `declaration` and outside
 * the expression, in the order of first use, each with its type: what a
 * function above the declaration must be handed.
 */
function capturedNames(
  input: ExtractFunctionInput,
  declaration: { readonly start: number; readonly end: number },
  start: number, end: number): readonly Captured[] {
  const symbols = new Map(input.typed.symbols.map((symbol) => [symbol.id, symbol]));
  const found = new Map<string, Captured>();
  const visit = (value: unknown): void => {
    if (Array.isArray(value)) return value.forEach(visit);
    if (value === null || typeof value !== "object") return;
    const node = value as Record<string, unknown>;
    const span = node.span as Source.Span | undefined;
    if (span !== undefined && span.fileId === input.file.id && (span.end.offset <= start || span.start.offset >= end)) return;
    if (node.kind === "Name" && span !== undefined && span.start.offset >= start && span.end.offset <= end) {
      const symbol = symbols.get(node.symbol as Resolved.SymbolId);
      const binding = symbol?.bindingSpan;
      if (
        symbol !== undefined && binding !== undefined && binding.fileId === input.file.id &&
        declaration.start <= binding.start.offset && binding.end.offset <= declaration.end &&
        (binding.start.offset < start || binding.start.offset >= end)
      ) {
        const previous = found.get(symbol.name);
        if (previous === undefined || span.start.offset < previous.first) {
          found.set(symbol.name, {
            name: symbol.name,
            first: span.start.offset,
            type: symbol.scheme.type,
            polymorphic: symbol.scheme.variables.length > 0,
          });
        }
      }
    }
    for (const key of Object.keys(node)) if (key !== "span" && !key.endsWith("Span")) visit(node[key]);
  };
  visit(input.typed.items);
  return [...found.values()].sort((left, right) => left.first - right.first);
}

/** The names an expression assigns with `:=`, its lambdas' included. */
function assignedNames(expression: Parsed.Expr): readonly string[] {
  const names: string[] = [];
  const visit = (value: unknown): void => {
    if (Array.isArray(value)) return value.forEach(visit);
    if (value === null || typeof value !== "object") return;
    const node = value as Record<string, unknown>;
    if (node.kind === "Assignment" && (node.target as Parsed.Expr).kind === "Name") {
      names.push(((node.target as Parsed.NameExpr).name as Parsed.Name).text);
    }
    for (const key of Object.keys(node)) if (key !== "span" && !key.endsWith("Span")) visit(node[key]);
  };
  visit(expression);
  return names;
}

/**
 * The mark a call evaluating the expression wears: what the marks of the
 * calls it makes say together, outside the lambdas it builds, a failure that
 * a form inside it handles left out (Effects §3.1, §3.6).
 */
function markOf(expression: Parsed.Expr): "" | "~" | "^" | "!" {
  let impure = false;
  let fails = false;
  // `_`, a bare variable, or either named again with `as`.
  const everything = (pattern: Parsed.Pattern): boolean =>
    pattern.kind === "Wildcard" || pattern.kind === "Binding" || (pattern.kind === "As" && everything(pattern.pattern));
  const catchesAll = (arms: readonly Parsed.MatchArm[]): boolean =>
    arms.some((arm) => arm.fault !== true && arm.guard === undefined && everything(arm.pattern));
  const visit = (value: unknown, handled: boolean): void => {
    if (Array.isArray(value)) return value.forEach((each) => visit(each, handled));
    if (value === null || typeof value !== "object") return;
    const node = value as Record<string, unknown>;
    switch (node.kind) {
      case "Lambda":
        return;
      case "Attempt":
      case "Assume":
        return visit(node.body, true);
      case "Try":
        visit(node.body, handled || catchesAll(node.arms as readonly Parsed.MatchArm[]));
        return visit(node.arms, handled);
      case "Match":
        if (node.catchArms !== undefined) {
          visit(node.scrutinee, handled || catchesAll(node.catchArms as readonly Parsed.MatchArm[]));
          visit(node.arms, handled);
          return visit(node.catchArms, handled);
        }
        break;
      case "Call":
      case "PatternConstruction":
      case "Binary": {
        const mark = node.mark as Parsed.CallMark | undefined;
        impure ||= mark === "bang" || mark === "tilde";
        fails ||= !handled && node.reading !== true && (mark === "bang" || mark === "caret");
        break;
      }
    }
    for (const key of Object.keys(node)) if (key !== "span" && !key.endsWith("Span")) visit(node[key], handled);
  };
  visit(expression, false);
  return impure && fails ? "!" : impure ? "~" : fails ? "^" : "";
}

/**
 * The new function's text: the body on its head's line where it is one line
 * that fits there, or where its first line ends in the bracket that opens it,
 * as a value's opening bracket stands on its `=` line (Canonical Layout), each
 * line after the first kept where it stood against the first's line; and
 * otherwise below the head, indented one step. With it, where each offset of
 * the body is in it. `undefined` where a line has too little indentation to
 * take away.
 */
function defined(
  text: string,
  head: string,
  body: { readonly start: number; readonly end: number },
  block: boolean,
): { readonly text: string; readonly moved: (offset: number) => number } | undefined {
  const written = text.slice(body.start, body.end);
  const lineIndent = indentation(text, text.lastIndexOf("\n", body.start - 1) + 1);
  const first = written.split("\n")[0]!.trimEnd();
  const below = block ||
    (written.includes("\n") ? !"([{".includes(first.at(-1)!) : head.length + 1 + written.length > LINE_LENGTH);
  const shift = (below ? 4 : 0) - lineIndent;
  let out = below ? `${head}\n    ` : `${head} `;
  // Each line of the body: where it starts in the text, and in `out`.
  const lines: { readonly from: number; readonly at: number }[] = [];
  let from = body.start;
  for (const [index, line] of written.split("\n").entries()) {
    if (index > 0) out += "\n";
    if (index === 0 || line.trim() === "") {
      lines.push({ from, at: out.length });
      out += index === 0 ? line : "";
    } else if (shift >= 0) {
      out += " ".repeat(shift);
      lines.push({ from, at: out.length });
      out += line;
    } else if (line.startsWith(" ".repeat(-shift))) {
      lines.push({ from: from - shift, at: out.length });
      out += line.slice(-shift);
    } else {
      return undefined;
    }
    from += line.length + 1;
  }
  const moved = (offset: number): number => {
    const line = [...lines].reverse().find((each) => each.from <= offset) ?? lines[0]!;
    return line.at + offset - line.from;
  };
  return { text: out, moved };
}

/**
 * Whether the edited text parses as the text before it, once the call is read
 * as the new function's body and the function taken away. So the layout is
 * checked by the parser alone: the expression is where it was, and every
 * other piece of the declaration is too, comments included, compared by their
 * text.
 */
function readsCalled(
  file: Source.File,
  parsed: Parsed.Module,
  item: Parsed.Item,
  candidate: ExtractFunctionCandidate,
  written: { readonly name: string; readonly binding: number; readonly block: boolean },
): boolean {
  const { edit } = candidate;
  // To the end of the item's last line, which an item after it on that line shares.
  const lineEnd = file.text.indexOf("\n", item.span.end.offset);
  const end = lineEnd === -1 ? file.text.length : lineEnd;
  const before = file.text.slice(edit.start, end);
  const after = edit.replacement + file.text.slice(edit.end, end);
  const original = parsedText(file, before);
  const edited = parsedText(file, after);
  const binding = written.binding - edit.start;
  const use = candidate.call.start - edit.start;
  let definition: Parsed.LetItem | undefined;
  let module: Parsed.Module | undefined;
  let call: Parsed.CallExpr | undefined;
  // A block's place: the block of one line the call is written as.
  let holder: object | undefined;
  const find = (value: unknown, owner: Parsed.Module | undefined): void => {
    if (Array.isArray(value)) return value.forEach((each) => find(each, owner));
    if (value === null || typeof value !== "object") return;
    const node = value as Record<string, unknown>;
    const span = node.span as Source.Span | undefined;
    if (node.kind === "Let" && (node.name as Parsed.Name).span.start.offset === binding) {
      definition = node as unknown as Parsed.LetItem;
      module = owner;
    }
    if (node.kind === "Call" && span?.start.offset === use) {
      const callee = node.callee as Parsed.Expr;
      if (callee.kind === "Name" && callee.name.text === written.name) call = node as unknown as Parsed.CallExpr;
    }
    // A block comment is a `Block` too, with no items.
    if (node.kind === "Block" && Array.isArray(node.items)) {
      const [only, ...others] = node.items as readonly Parsed.Item[];
      if (others.length === 0 && only?.kind === "ExprItem" && only.expression.span.start.offset === use) holder = node;
    }
    for (const key of Object.keys(node)) {
      if (key !== "span" && !key.endsWith("Span")) find(node[key], node.kind === "Module" ? node as unknown as Parsed.Module : owner);
    }
  };
  find(edited, undefined);
  if (definition === undefined || module === undefined || call === undefined) return false;
  if (definition.value.kind !== "Lambda") return false;
  let restored: Parsed.Expr = definition.value.body;
  // A body below its head is a block of one expression, unless a block was moved.
  if (!written.block && restored.kind === "Block" && restored.items.length === 1 && restored.items[0]!.kind === "ExprItem") {
    restored = restored.items[0]!.expression;
  }
  const without = substituted(
    edited,
    new Map<object, unknown>([
      [module, { ...module, items: module.items.filter((each) => each !== definition) }],
      written.block && holder !== undefined ? [holder, restored] : [call, restored],
    ]),
  );
  return sameReading(withoutComments(without), withoutComments(original)) && commentTexts(without) === commentTexts(original);
}
