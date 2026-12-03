/**
 * Layout turns physical line structure into explicit virtual block tokens.
 * Deeper indentation is a continuation by default; it opens a block only
 * when the preceding logical item has a syntactic block head.
 */

import * as Diagnostics from "../../support/diagnostics.js";
import type * as Source from "../../support/source.js";
import * as LaidOut from "../../syntax/laid-out/index.js";
import type * as Lexed from "../../syntax/lexed/index.js";

interface Block {
  readonly indentation: number;
  readonly delimiterDepth: number;
  readonly item: Lexed.Token[];
  hasContent: boolean;
  /**
   * Whether this block is an **honor group** (Constraints §4.8): opened by an
   * `honor` head ending its logical item, its items are honors written without
   * the keyword, so each `C<T> =` item opens that honor's member block.
   */
  readonly honorGroup?: boolean;
  /**
   * The kind of the last unfinished head the item a `VSep` ended was left
   * with, if any (Lexer & Layout §2.4): a `do` or a `with` at the head's own
   * column begins a new item, and that item, the closing word alone, still
   * opens the block the head meant, so the parser's one report is the head's.
   */
  pending?: HeadKind | undefined;
}

/** A head that holds an expression, and so ends with a closing word (§2.4). */
type HeadKind = "If" | "For" | "While" | "Match";

type DelimiterKind = "LeftParen" | "LeftBracket" | "LeftBrace";

const openingDelimiters = new Set<Lexed.Token["kind"]>([
  "LeftParen",
  "LeftBracket",
  "LeftBrace",
]);

const closingDelimiter = new Map<Lexed.Token["kind"], DelimiterKind>([
  ["RightParen", "LeftParen"],
  ["RightBracket", "LeftBracket"],
  ["RightBrace", "LeftBrace"],
]);

const clauseContinuations = new Set<Lexed.Token["kind"]>([
  "Then",
  "Else",
  "Catch",
  "Finally",
]);

/**
 * The declaration keywords the head's visibility slot may stand before (Modules
 * §4). `union` is absent because it is contextual and needs a second token of
 * lookahead — `declarationStart` does that test itself.
 */
const opensDeclaration = new Set<Lexed.Token["kind"]>([
  "Let",
  "Fun",
  "Type",
  "Record",
  "Exception",
  "Constraint",
]);

/**
 * Tokens that can only *continue* an expression, never begin a new item. A line
 * at an open block's own indentation that starts with one of these continues the
 * preceding item instead of receiving a VSEP, so an aligned multiline chain
 * (`numbers` / `.filter(...)` / `.take(5)`) stays one expression while an
 * ordinary item on the next line still starts a new one.
 *
 * The set is closed against the current expression grammar: a token belongs only
 * while it cannot begin an expression. `Minus` is absent because it is also
 * unary negation, and `Less` is absent for the same reason since the type-parameter
 * lambda form (`<a: Ord>(x) => ...`, Functions §4.2) made `<` expression-initial.
 * `Fraction` (`//`) is absent for another reason (Lexer Layout §2.3): a line that
 * begins with it is far more often the C-family comment habit than a fraction
 * split across lines, so it begins an item, where the parser refuses it naming
 * `--` (Comments §3.1).
 */
const expressionContinuations = new Set<Lexed.Token["kind"]>([
  "Dot",
  "Pipe",
  "Plus",
  "Star",
  "Slash",
  "EqualEqual",
  "NotEqual",
  "LessEqual",
  "GreaterEqual",
  "Greater",
  "Range",
  "Arrow",
  "Comma",
  "And",
  "Or",
  "RightParen",
  "RightBracket",
  "RightBrace",
]);

/** Makes the module block and every nested offside block explicit. */
export function applyLayout(file: Lexed.File): LaidOut.File {
  const diagnostics = new Diagnostics.Bag();
  for (const diagnostic of file.diagnostics) {
    diagnostics.add(diagnostic);
  }

  const physical = file.tokens.filter(
    (token): token is Exclude<Lexed.Token, Lexed.EofToken> => token.kind !== "Eof",
  );
  const eof = file.tokens.at(-1);
  if (eof?.kind !== "Eof") {
    throw new Error("internal error: a lexed file must end with Eof");
  }

  const tokens: LaidOut.Token[] = [];
  const firstSpan = physical[0]?.span ?? eof.span;
  const blocks: Block[] = [
    {
      indentation: physical[0]?.span.start.column ?? 0,
      delimiterDepth: 0,
      item: [],
      hasContent: false,
    },
  ];
  const delimiters: DelimiterKind[] = [];
  tokens.push(virtual("VOpen", firstSpan));

  let previous: Lexed.Token | undefined;
  for (let index = 0; index < physical.length; index += 1) {
    const token = physical[index];
    if (token === undefined) {
      continue;
    }

    const beginsPhysicalLine =
      previous !== undefined && token.span.start.line > previous.span.end.line;
    if (beginsPhysicalLine) {
      beginLine(token, blocks, delimiters.length, tokens, diagnostics);
    }

    closeBlocksEndedByDelimiter(token, blocks, delimiters, tokens);

    validateSemicolon(
      token,
      physical[index - 1],
      physical[index + 1],
      delimiters.length,
      currentBlock(blocks).delimiterDepth,
      diagnostics,
    );
    tokens.push(token);

    const block = currentBlock(blocks);
    block.item.push(token);
    block.hasContent = true;

    updateDelimiters(token, delimiters);
    if (
      token.kind === "Semicolon" &&
      delimiters.length === block.delimiterDepth
    ) {
      block.item.length = 0;
      block.hasContent = false;
      block.pending = undefined;
    }

    previous = token;
  }

  const finalBlock = currentBlock(blocks);
  if (expectsBlock(finalBlock.item, finalBlock.honorGroup === true, finalBlock.pending)) {
    diagnostics.add({
      severity: "error",
      message: LaidOut.MISSING_BLOCK,
      primary: eof.span,
    });
  }

  while (blocks.length > 1) {
    blocks.pop();
    tokens.push(virtual("VClose", eof.span));
  }
  tokens.push(virtual("VClose", eof.span), eof);

  return {
    fileId: file.fileId,
    text: file.text,
    tokens,
    comments: file.comments,
    diagnostics: diagnostics.toArray(),
  };
}

function beginLine(
  token: Lexed.Token,
  blocks: Block[],
  delimiterDepth: number,
  output: LaidOut.Token[],
  diagnostics: Diagnostics.Bag,
): void {
  let block = currentBlock(blocks);
  const indentation = token.span.start.column;
  const continuesClause = clauseContinuations.has(token.kind);

  if (
    indentation > block.indentation &&
    (expectsBlock(block.item, block.honorGroup === true, block.pending) || opensClassBlock(block.item))
  ) {
    output.push(virtual("VOpen", token.span));
    const honorGroup = opensHonorGroup(block.item);
    // A block opened inside a bracket pair leaves the item outside it going on
    // (§2.2): a head that pair stands in reaches its closing word after the
    // pair closes, so the item keeps what came before.
    if (delimiterDepth === block.delimiterDepth) block.item.length = 0;
    blocks.push({
      indentation,
      delimiterDepth,
      item: [],
      hasContent: false,
      ...(honorGroup ? { honorGroup } : {}),
    });
    return;
  }

  if (delimiterDepth > block.delimiterDepth) {
    return;
  }

  if (indentation < block.indentation) {
    // A dedent that ends an honor group ends its last honor too, and that
    // honor's member block is required (§2.1's row) as at any line that ends
    // it. Any other item a dedent ends, in a group or another block, is the
    // parser's to report, in its own words.
    if (block.honorGroup === true && opensGroupHonor(block.item)) {
      diagnostics.add({
        severity: "error",
        message: LaidOut.MISSING_BLOCK,
        primary: token.span,
      });
    }
    while (blocks.length > 1 && indentation < currentBlock(blocks).indentation) {
      blocks.pop();
      output.push(virtual("VClose", token.span));
    }
    block = currentBlock(blocks);

    if (delimiterDepth > block.delimiterDepth) {
      return;
    }

    if (indentation !== block.indentation) {
      const candidates = blocks.map(({ indentation: column }) => column).join(", ");
      diagnostics.add({
        severity: "error",
        message: `inconsistent dedent; expected one of columns ${candidates}`,
        primary: token.span,
      });
    }
  }

  block = currentBlock(blocks);
  if (continuesClause) {
    block.item.length = 0;
    return;
  }

  if (indentation <= block.indentation) {
    if (expectsBlock(block.item, block.honorGroup === true, block.pending)) {
      diagnostics.add({
        severity: "error",
        message: LaidOut.MISSING_BLOCK,
        primary: token.span,
      });
    }
    if (block.hasContent && !expressionContinuations.has(token.kind)) {
      output.push(virtual("VSep", token.span));
      block.pending = scanHeads(block.item).open.at(-1)?.kind;
      block.item.length = 0;
      block.hasContent = false;
    }
  }
}

/**
 * An honor group's item ending in `=` that the parser reads as an honor —
 * `Show<Ping> =`, `<a: Show> Show<Rose(a)> =` — which opens that honor's
 * member block (§2.1's row).
 */
function opensGroupHonor(item: readonly Lexed.Token[]): boolean {
  const first = item[0];
  return item.at(-1)?.kind === "Equal" && (first?.kind === "UpperName" || first?.kind === "Less");
}

function expectsBlock(
  item: readonly Lexed.Token[],
  honorGroup = false,
  pending?: HeadKind,
): boolean {
  if (item.length === 0) {
    return false;
  }
  // *(#1227.)* An `honor` head ending its logical item — the keyword alone, or
  // with the binder list the parser refuses there — opens the honor group, a
  // member block (§2.1's row).
  if (opensHonorGroup(item)) return true;

  // Only the innermost open bracket pair's own level decides (§2.2): a line
  // that ends inside a pair opens a block for a head standing in that pair,
  // never for one outside it.
  const scan = scanHeads(item);
  const level = scan.level;
  const lastIndex = level.length - 1;
  const last = level[lastIndex];
  if (last === undefined) return false;
  const named = isNameSeat(level, lastIndex);

  // A `match` that ends its line holds nothing: it is the match function
  // (Pattern Matching §6.7), whose arms are a block.
  if (last.kind === "Match" && !named) {
    return scan.open.length === 1;
  }
  // No block opens inside an unfinished head (§2.4): its item goes on, and a
  // deeper line continues it.
  if (scan.open.length > 0) return false;

  // A line ending in an assignment's `:=` opens its value block, as a
  // binding's `=` does (§2.1's row).
  if (
    last.kind === "FatArrow" ||
    last.kind === "Assign" ||
    last.kind === "Else" ||
    last.kind === "Catch" ||
    last.kind === "Finally" ||
    ((last.kind === "Then" || last.kind === "Do") && !named)
  ) {
    return true;
  }
  // A closing `with` (§2.4), or the lone `with` that begins an item after a
  // `match` head left unfinished at its column: the head's report names it,
  // and its arms still lay out as arms.
  if (last.kind === "NonUpperName" && last.text === "with") {
    if (scan.closedAt === lastIndex) return true;
    if (pending === "Match" && level.length === 1 && scan.depth === 0) return true;
  }
  // A bare `try`, `attempt`, `assume` or `assert` opens its body block (Lexer
  // & Layout §2.1's rows); with a body on its line it opens nothing. An
  // `assert` that is a pipe stage opens none: it is the parser's one report,
  // whose fixit writes the word before the pipe (Exceptions §9).
  if (last.kind === "Assert" && level[lastIndex - 1]?.kind === "Pipe") return false;
  if ((last.kind === "Try" || last.kind === "Attempt" || last.kind === "Assume" || last.kind === "Assert") && !named) {
    return true;
  }
  // The declaration heads below stand at the head of the item, outside every
  // bracket pair.
  if (scan.depth > 0) return false;

  const head = declarationStart(item);
  const first = item[head];
  // *(#700.)* A `fun` head ending its logical item — the keyword alone, or with
  // its binder list — opens the member block (§2.1's row). `export` may stand
  // before it in the source; layout stays agnostic and the parser refuses it
  // there, which is why `declarationStart` is what this reads past.
  if (first?.kind === "Fun" && funBlockHeadEnds(item, head)) {
    return true;
  }
  // #834: `pattern name …` is a declaration head whose member block starts on
  // the next indented line. The alias spelling is the sole form with `=` on
  // its head and opens no block.
  if (
    first?.kind === "NonUpperName" && first.text === "pattern" &&
    ["NonUpperName", "UpperName"].includes(item[head + 1]?.kind ?? "") &&
    !item.some((token) => token.kind === "Equal")
  ) {
    return true;
  }
  if (
    first?.kind === "Extern" &&
    item.some((token) => token.kind === "NonUpperName" && token.text === "from") &&
    last.kind === "String"
  ) {
    return true;
  }

  if (last.kind !== "Equal") {
    return false;
  }

  if (first?.kind === "Constraint" || first?.kind === "Honor") {
    return true;
  }
  // An honor group's honor opens its member block (§2.1's row). An item that
  // is some other declaration lays out as itself, for the parser to refuse in
  // its own words.
  if (honorGroup && opensGroupHonor(item.slice(head))) {
    return true;
  }
  // A union declaration head is recognized contextually here for the same
  // reason the parser recognizes it contextually (#373): `union` is an ordinary
  // `NonUpperName` since the Set step, and the test is the token after it. A
  // *name* follows only in a declaration; a member binding spelled `union(l, r)`
  // has a `LeftParen` there and must keep opening its block like any other.
  const unionHead = first?.kind === "NonUpperName" && first.text === "union" &&
    ["UpperName", "NonUpperName"].includes(item[head + 1]?.kind ?? "");
  // A literal `extern enum` head lays out as the union head it is (Foreign
  // Enums §2.4): `extern enum T =` at the end of a line is followed by indented
  // `| lit as C` alternatives, which continue the same logical item rather than
  // opening a block. An `extern` that reaches here wrote no `from` and no
  // trailing specifier — the block rule above already returned for those — so
  // the only `extern` head ending in `=` is this one.
  const externEnumHead = first?.kind === "Extern";
  if (first?.kind === "Record" || unionHead || externEnumHead || first?.kind === "Type") {
    return false;
  }
  // Every term binding opens a block: `let x =`, `var x =`, and `fun f(...) =`
  // alike are followed by a block whose value is its final expression. (A single
  // wrapped expression is the one-item case.) Type declarations above keep their
  // continuation treatment — indented union alternatives receive no VOPEN.
  if (first?.kind === "Let" || first?.kind === "Fun" || first?.kind === "Var") {
    return true;
  }
  // A `widens` declaration is a term binding too (Constraints §4.7, #546), and
  // its head is recognized contextually here for `union`'s reason and by
  // `union`'s test: the word is an ordinary `NonUpperName`, and only a
  // declaration puts an *uppercase* module alias after it. A member binding
  // spelled `widens(l, r)` has a `LeftParen` there and keeps opening its block
  // through the parameter-list rule below.
  if (
    first?.kind === "NonUpperName" && first.text === "widens" &&
    item[head + 1]?.kind === "UpperName"
  ) {
    return true;
  }

  return hasBindingParameterList(item);
}

/**
 * Where the declaration proper begins, past whatever fills the head's
 * **visibility slot** (Modules §4, #590).
 *
 * `export` and `opaque` are two values of one slot, so layout has to look past
 * either to find the word that decides whether a block opens — and past both
 * where the refused pair `export opaque` is written, since layout runs before
 * the parser reports it and the line still has to lay out as the declaration it
 * plainly is.
 *
 * `opaque` is contextual (Lexer §4.2), recognized here on the parser's own test
 * and for its reason: a declaration keyword — or a `union` head — immediately
 * after the word, which no term named `opaque` could ever be followed by, since
 * the grammar has no juxtaposition. `let opaque = 3` and `opaque(2)` are
 * untouched.
 */
function declarationStart(item: readonly Lexed.Token[]): number {
  const index = item[0]?.kind === "Export" ? 1 : 0;
  const word = item[index];
  if (word?.kind !== "NonUpperName" || word.text !== "opaque") return index;
  const next = item[index + 1];
  if (next === undefined) return index;
  if (next.kind === "NonUpperName" && next.text === "union") {
    return ["UpperName", "NonUpperName"].includes(item[index + 2]?.kind ?? "")
      ? index + 1
      : index;
  }
  return opensDeclaration.has(next.kind) ? index + 1 : index;
}

/**
 * Whether an item is an **honor group head** (Constraints §4.8): `honor` and
 * nothing after it on the logical item but, optionally, a complete `<...>`
 * binder list — the parser's to refuse.
 */
function opensHonorGroup(item: readonly Lexed.Token[]): boolean {
  return item[0]?.kind === "Honor" && funBlockHeadEnds(item, 0);
}

/**
 * Whether a `fun` at `head` is a **block head** — nothing after it on the
 * logical item but, optionally, a complete `<...>` binder list (Functions §7.3).
 *
 * `fun` followed by a name is the fused member and is unchanged; a head that
 * runs on to anything else is not a head at all, and the parser reports what it
 * actually is.
 */
function funBlockHeadEnds(item: readonly Lexed.Token[], head: number): boolean {
  let index = head + 1;
  if (index === item.length) return true;
  if (item[index]?.kind !== "Less") return false;
  let depth = 1;
  index += 1;
  while (index < item.length && depth > 0) {
    if (item[index]?.kind === "Less") depth += 1;
    else if (item[index]?.kind === "Greater") depth -= 1;
    index += 1;
  }
  return depth === 0 && index === item.length;
}

function hasBindingParameterList(item: readonly Lexed.Token[]): boolean {
  let index = declarationStart(item);
  const first = item[index];
  if (first?.kind === "NonUpperName") {
    return item[index + 1]?.kind === "LeftParen";
  }
  if (first?.kind !== "Let" && first?.kind !== "Fun") return false;

  index += 2; // binding keyword and name
  if (item[index]?.kind === "Less") {
    let depth = 1;
    index += 1;
    while (index < item.length && depth > 0) {
      if (item[index]?.kind === "Less") depth += 1;
      else if (item[index]?.kind === "Greater") depth -= 1;
      index += 1;
    }
  }
  return item[index]?.kind === "LeftParen";
}

/**
 * The heads an item leaves unfinished, read from tokens alone (Lexer & Layout
 * §2.4), at the level of the innermost bracket pair still open at its end.
 *
 * A pair that has closed counts at its own level as its two brackets only, so a
 * head inside it is that pair's and is gone with it; a head outside a pair
 * still open is no business of a line that ends inside the pair (§2.2).
 */
function scanHeads(item: readonly Lexed.Token[]): {
  readonly open: readonly { readonly kind: HeadKind; readonly index: number }[];
  readonly level: readonly Lexed.Token[];
  /** The index in `level` of the last closing word that closed a head. */
  readonly closedAt: number;
  /** How many bracket pairs are open at the item's end. */
  readonly depth: number;
} {
  interface Frame {
    readonly tokens: Lexed.Token[];
    readonly open: { readonly kind: HeadKind; readonly index: number }[];
    closedAt: number;
  }
  const frames: Frame[] = [{ tokens: [], open: [], closedAt: -1 }];
  for (const token of item) {
    let frame = frames.at(-1)!;
    if (openingDelimiters.has(token.kind)) {
      frame.tokens.push(token);
      frames.push({ tokens: [], open: [], closedAt: -1 });
      continue;
    }
    if (closingDelimiter.has(token.kind) && frames.length > 1) {
      frames.pop();
      frame = frames.at(-1)!;
      frame.tokens.push(token);
      continue;
    }
    frame.tokens.push(token);
    const index = frame.tokens.length - 1;
    const top = frame.open.at(-1);
    // A `match` that ended its line held nothing: the match function.
    if (
      top?.kind === "Match" && top.index === index - 1 &&
      token.span.start.line > frame.tokens[top.index]!.span.end.line
    ) {
      frame.open.pop();
    }
    if (isNameSeat(frame.tokens, index)) continue;
    switch (token.kind) {
      case "If":
      case "For":
      case "While":
      case "Match":
        frame.open.push({ kind: token.kind, index });
        break;
      case "Then":
        closeNearest(frame, index, (kind) => kind === "If");
        break;
      case "Do":
        closeNearest(frame, index, (kind) => kind === "For" || kind === "While");
        break;
      case "NonUpperName": {
        const head = frame.open.at(-1);
        if (
          token.text === "with" && head?.kind === "Match" && index > head.index + 1 &&
          closesMatchHead(frame.tokens[index - 1]!, token)
        ) {
          frame.open.pop();
          frame.closedAt = index;
        }
        break;
      }
      default:
        break;
    }
  }
  const frame = frames.at(-1)!;
  return { open: frame.open, level: frame.tokens, closedAt: frame.closedAt, depth: frames.length - 1 };
}

function closeNearest(
  frame: { readonly open: { readonly kind: HeadKind; readonly index: number }[]; closedAt: number },
  index: number,
  matches: (kind: HeadKind) => boolean,
): void {
  for (let at = frame.open.length - 1; at >= 0; at -= 1) {
    if (matches(frame.open[at]!.kind)) {
      frame.open.length = at;
      frame.closedAt = index;
      return;
    }
  }
}

/** Tokens that can end an operand, after which a `with` may close a `match` head. */
const endsOperand = new Set<Lexed.Token["kind"]>([
  "NonUpperName",
  "UpperName",
  "RightParen",
  "RightBracket",
  "RightBrace",
  "Integer",
  "BigInt",
  "Dec",
  "Float",
  "String",
  "True",
  "False",
  "Bang",
  "Caret",
  "Tilde",
  "Question",
]);

/**
 * Whether a `with` closes the `match` head before it (Lexer & Layout §2.4): it
 * stands directly after a token that can end an operand, and is not written
 * against a `)`, which is a declared pattern's suffix seat (Lexer §4.2).
 */
function closesMatchHead(before: Lexed.Token, word: Lexed.Token): boolean {
  if (!endsOperand.has(before.kind)) return false;
  return !(before.kind === "RightParen" && before.span.end.offset === word.span.start.offset);
}

/**
 * Whether the keyword at `index` stands in a name seat (Lexer §4.4), where it
 * is a name and heads nothing: straight after a `.`, or as a declaration's
 * name straight after `let`, `var`, `fun`, or an FFI row's `method`, `get` or
 * `set` at the head of the item. The seats inside brackets — a label, a field pun — close with their
 * pair, which takes whatever they hold with it.
 */
function isNameSeat(level: readonly Lexed.Token[], index: number): boolean {
  const before = level[index - 1];
  if (before === undefined) return false;
  if (before.kind === "Dot" || before.kind === "Let" || before.kind === "Var" || before.kind === "Fun") {
    return true;
  }
  if (before.kind !== "NonUpperName" || !["method", "get", "set"].includes(before.text)) return false;
  // Only at the head of the item, past `export`, `static` and `default`: `for
  // x in set do` closes its head with that `do`.
  for (let at = index - 2; at >= 0; at -= 1) {
    const token = level[at]!;
    if (token.kind === "Export") continue;
    if (token.kind === "NonUpperName" && (token.text === "static" || token.text === "default")) continue;
    return false;
  }
  return true;
}

/**
 * Whether an item is an `extern class` head (FFI Part 5 §6.1, #982) — `class`
 * and a name at the head of the item, past only the modifiers a row head
 * admits — whose member block opens on a following indented line.
 *
 * Optional, unlike `expectsBlock`'s heads: a class with no members declares
 * its type alone, so a head followed by no indented line is complete and draws
 * no "expected an indented block". A `class` followed by a name is no term —
 * the `union`/`widens` disambiguation — so ordinary code never reaches this.
 */
function opensClassBlock(item: readonly Lexed.Token[]): boolean {
  let index = 0;
  while (index < item.length) {
    const token = item[index]!;
    if (token.kind === "Export") index += 1;
    else if (
      token.kind === "NonUpperName" && token.text === "default"
    ) index += 1;
    else break;
  }
  const head = item[index];
  if (head?.kind !== "NonUpperName" || head.text !== "class") return false;
  return ["UpperName", "NonUpperName"].includes(item[index + 1]?.kind ?? "");
}

function validateSemicolon(
  token: Lexed.Token,
  previous: Lexed.Token | undefined,
  next: Lexed.Token | undefined,
  delimiterDepth: number,
  blockDelimiterDepth: number,
  diagnostics: Diagnostics.Bag,
): void {
  if (token.kind !== "Semicolon") {
    return;
  }

  if (delimiterDepth > blockDelimiterDepth) {
    diagnostics.add({
      severity: "error",
      message: "did you mean `,`? `;` only separates statements",
      primary: token.span,
    });
    return;
  }

  const hasLeft =
    previous !== undefined &&
    previous.kind !== "Semicolon" &&
    previous.span.end.line === token.span.start.line;
  const hasRight =
    next !== undefined &&
    next.kind !== "Semicolon" &&
    // A group's closer is not a statement. `f(a; )` ends its block at the `)`
    // exactly as a dedent would, so the `;` is trailing and §5's diagnostic is
    // owed. Only reachable since blocks began closing at delimiters (§2.2) —
    // before that these inputs died in the parser and never got this far.
    !closingDelimiter.has(next.kind) &&
    next.span.start.line === token.span.end.line;

  const touchesSemicolon = previous?.kind === "Semicolon" || next?.kind === "Semicolon";
  if (touchesSemicolon || !hasLeft) {
    diagnostics.add({
      severity: "error",
      message: "`;` must have a statement on both sides",
      primary: token.span,
    });
  } else if (!hasRight) {
    diagnostics.add({
      severity: "error",
      message: "`;` separates statements; Hexagon lines don't end with one",
      primary: token.span,
    });
  }
}

/**
 * Closes every layout block opened inside the group a closing delimiter ends
 * (Lexer & Layout §2.2).
 *
 * The offside rule closes blocks on dedented lines, and a group's `)`/`]`/`}`
 * may share a line with the block's last item — `Seq({ pull = () => match x`
 * … `A => y })`. There is no dedent to see, so the block would otherwise still
 * be open when the parser reaches the delimiter, which reads the `}` as the
 * next match arm. Each block records the delimiter depth it was opened at, so
 * the ones this group encloses are those whose recorded depth is at least
 * `delimiters.length` — the closer has not been popped yet, so that count still
 * includes the group being closed, and deeper nesting is a larger number.
 *
 * A closer with no matching opener closes nothing: it is already an error, and
 * unwinding real blocks on it would turn one stray character into a cascade.
 */
function closeBlocksEndedByDelimiter(
  token: Lexed.Token,
  blocks: Block[],
  delimiters: readonly DelimiterKind[],
  output: LaidOut.Token[],
): void {
  const expected = closingDelimiter.get(token.kind);
  if (expected === undefined || delimiters.at(-1) !== expected) {
    return;
  }

  while (
    blocks.length > 1 &&
    currentBlock(blocks).delimiterDepth >= delimiters.length
  ) {
    blocks.pop();
    output.push(virtual("VClose", token.span));
  }
}

function updateDelimiters(token: Lexed.Token, delimiters: DelimiterKind[]): void {
  if (openingDelimiters.has(token.kind)) {
    delimiters.push(token.kind as DelimiterKind);
    return;
  }

  const expected = closingDelimiter.get(token.kind);
  if (expected !== undefined && delimiters.at(-1) === expected) {
    delimiters.pop();
  }
}

function currentBlock(blocks: readonly Block[]): Block {
  const block = blocks.at(-1);
  if (block === undefined) {
    throw new Error("internal error: layout always has a module block");
  }
  return block;
}

function virtual(kind: LaidOut.VirtualKind, anchor: Source.Span): LaidOut.VirtualToken {
  const position = anchor.start;
  return {
    kind,
    span: { fileId: anchor.fileId, start: position, end: position },
  };
}
