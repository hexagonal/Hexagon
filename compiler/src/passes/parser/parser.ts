/**
 * The parser turns LaidOut.File into Parsed.Module. It owns block items and the
 * core expression grammar, including precedence and recovery at layout
 * separators. Tuple patterns, nullary unions and matches, annotations, tuple
 * values, local mutation, inclusive ranges, `while`, `for..in`, and directly recursive
 * `fun` bindings are present; the remaining
 * declarations, patterns, and richer type syntax remain future work. Constraint
 * bodies include the owner-scoped implied type forms from Collections Part 2 §5.
 */

import { isFollowing, writtenArrowText } from "../../support/arrows.js";
import * as Diagnostics from "../../support/diagnostics.js";
import { isIntrinsicScheme } from "../../intrinsics.js";
import * as Source from "../../support/source.js";
import {
  insertedLine,
  lineStart,
  newlineOf,
  pastBlankLines,
  pastLineEnd,
} from "../../support/import-placement.js";
import { displayParameterName, syntheticParameterName } from "../../support/synthetic.js";
import {
  type ForeignLiteral,
  foreignLiteralKey,
} from "../../support/foreign-literal.js";
import * as LaidOut from "../../syntax/laid-out/index.js";
import type * as Lexed from "../../syntax/lexed/index.js";
import { hardKeywordSpellings, keywordKinds } from "../../syntax/lexed/token.js";
import * as Parsed from "../../syntax/parsed/index.js";
import { DOC_COMMENT_REPORT, DocBlocks, widenedLineTakesNoDoc } from "./doc-blocks.js";

type TokenKind = LaidOut.Token["kind"];

interface Infix {
  readonly operator?: Parsed.BinaryOperator;
  readonly comparison?: Parsed.ComparisonOperator;
  readonly leftBindingPower: number;
  readonly rightBindingPower: number;
  readonly assignment?: true;
}

/** Lexer & Layout §5: a comma after the one item of grouping parentheses (§7). */
const oneItemTuple = "Hexagon has no one-item tuple; remove this comma";
/** Lexer & Layout §5: a comma with no item before it (§7). */
const itemlessComma = "a comma follows an item; remove this comma";
/** The tokens a list's trailing comma may stand before (§7). */
const listClosers: ReadonlySet<TokenKind> = new Set(["RightParen", "RightBracket", "RightBrace", "Greater"]);

// Operators §3's table as binding powers, loosest first. Only the order is
// meaning; the numbers leave room between levels for nothing in particular.
const infix = new Map<TokenKind, Infix>([
  ["Assign", { leftBindingPower: 0, rightBindingPower: 1, assignment: true }],
  ["Pipe", { operator: "Pipe", leftBindingPower: 1, rightBindingPower: 2 }],
  ["Iff", { operator: "Iff", leftBindingPower: 2, rightBindingPower: 3 }],
  ["Implies", { operator: "Implies", leftBindingPower: 3, rightBindingPower: 3 }],
  ["Or", { operator: "Or", leftBindingPower: 4, rightBindingPower: 5 }],
  ["And", { operator: "And", leftBindingPower: 5, rightBindingPower: 6 }],
  ["EqualEqual", { comparison: "Equal", leftBindingPower: 6, rightBindingPower: 7 }],
  ["NotEqual", { comparison: "NotEqual", leftBindingPower: 6, rightBindingPower: 7 }],
  ["Less", { comparison: "Less", leftBindingPower: 6, rightBindingPower: 7 }],
  ["Greater", { comparison: "Greater", leftBindingPower: 6, rightBindingPower: 7 }],
  ["LessEqual", { comparison: "LessEqual", leftBindingPower: 6, rightBindingPower: 7 }],
  ["GreaterEqual", { comparison: "GreaterEqual", leftBindingPower: 6, rightBindingPower: 7 }],
  ["Range", { operator: "Range", leftBindingPower: 7, rightBindingPower: 8 }],
  ["Plus", { operator: "Add", leftBindingPower: 11, rightBindingPower: 12 }],
  ["Minus", { operator: "Subtract", leftBindingPower: 11, rightBindingPower: 12 }],
  ["Concat", { operator: "Concat", leftBindingPower: 11, rightBindingPower: 12 }],
  ["Star", { operator: "Multiply", leftBindingPower: 12, rightBindingPower: 13 }],
  ["Slash", { operator: "Divide", leftBindingPower: 12, rightBindingPower: 13 }],
  ["Power", { operator: "Power", leftBindingPower: 14, rightBindingPower: 14 }],
]);

/**
 * `//`, the fraction (Operators §6.4): level 5, between unary minus and `*` `/`,
 * and non-associative — its right side is read at one power above its left, so
 * a second `//` returns to the loop, which refuses the chain.
 */
const FRACTION_LEFT_POWER = 13;
const FRACTION_RIGHT_POWER = 14;

/** Comments §3.1: the note a syntax error after a `//` on its line gains. */
const FRACTION_COMMENT_NOTE = "for a comment, write `--`";

/** Operators §6.4's chain refusal, for the expression and the pattern alike. */
const FRACTION_CHAIN =
  "`//` does not chain; a fraction has one top and one bottom — to divide one, write `(1//2) / 3`";

/**
 * `bitwise.md` §3: the contextual bitwise words, operators only in the seat
 * straight after a complete operand — which is exactly where this loop asks —
 * between the additive level and `..`, `band` tightest (Lean's levels).
 */
const bitwiseInfix = new Map<string, Infix>([
  ["bor", { operator: "BitOr", leftBindingPower: 8, rightBindingPower: 9 }],
  ["bxor", { operator: "BitXor", leftBindingPower: 9, rightBindingPower: 10 }],
  ["band", { operator: "BitAnd", leftBindingPower: 10, rightBindingPower: 11 }],
]);

/**
 * Tokens that begin an operand and cannot continue a suffix construction — so a
 * glued bitwise word before one is never a construction that compiles. `-` and
 * `[` are absent: after a construction they are subtraction and indexing.
 */
const operandStarts: ReadonlySet<TokenKind> = new Set<TokenKind>([
  "NonUpperName", "UpperName", "Integer", "BigInt", "Float", "Dec", "String",
  "LeftParen", "LeftBrace", "Not", "Bnot",
]);

/**
 * Unary minus's operand: tighter than `*` and `//`, looser than `**` (Operators
 * §6.2, §6.4), so `-1 // 3` is `(-1) // 3` and `-2 ** 2` is `-(2 ** 2)`.
 */
const NEGATE_OPERAND_POWER = 14;
/** `bnot`'s operand: above `**`, below the postfix forms (`bitwise.md` §3.2). */
const BNOT_OPERAND_POWER = 15;
/** The postfix forms — call, access, index — bind at every level up to this. */
const POSTFIX_POWER = 15;

const itemEnds = new Set<TokenKind>(["VSep", "Semicolon", "VClose", "Eof"]);

/**
 * Foreign Enums §2.4's closed list, verbatim. Every non-member — a float
 * (`NaN` and signed zero separate `Object.is` from `===`, which §4's `switch`
 * rests on), an interpolated string, an expression, a bare name — is refused
 * with this one sentence, because what the author wrote is never the point:
 * what may stand there is.
 */
const LITERAL_ENUM_MEMBER =
  "a literal enum member is a string, integer, boolean, `null` or `undefined` literal";

/**
 * A literal written where an `extern from` block's `enum` row expects a foreign
 * member name (Foreign Enums §2.4, §9 test 17).
 *
 * The two forms of `extern enum` differ in where the runtime values come from,
 * and a block **reads** them off the module export its head names. A value
 * written here is therefore the module-scope head put in the wrong place, and
 * the rewrite is that head rather than a list of what may stand in a block.
 */
const FOREIGN_ENUM_LITERAL_MEMBER =
  "an `extern from` block reads members, never writes them — a literal enum is the " +
  'module-scope form `extern enum T = "up" as Up`';

/**
 * The slot a refused import head names where the specifier yields no
 * uppercase-start identifier — `import <Alias> from "./2d-utils"` (Modules
 * §3.1). The rewrite names the seat rather than a spelling the language would
 * refuse a second time.
 */
const ALIAS_SLOT = "<Alias>";

/**
 * The alias a refused import head is told to write: the specifier's basename,
 * each `-`, `_`, or `.`-separated segment upper-cased at its start and joined
 * (Modules §3.1, §10). `geometry` → `Geometry`, `search-params` →
 * `SearchParams`; where the derivation yields no uppercase-start identifier
 * the message names the slot instead.
 *
 * The derivation reads the *specifier*, never the file system: the parser has
 * no module graph, and the rewrite has to be spellable from the one line the
 * author wrote. It is deliberately not a general identifier sanitiser — a
 * segment that is not already identifier-shaped fails the whole derivation
 * rather than being mangled into something the author never chose.
 */
function derivedAlias(specifier: string): string {
  const basename = specifier.split("/").at(-1) ?? "";
  const alias = basename
    .split(/[-_.]/)
    .map((segment) => segment.charAt(0).toUpperCase() + segment.slice(1))
    .join("");
  return /^[A-Z][A-Za-z0-9_]*$/.test(alias) ? alias : ALIAS_SLOT;
}

/**
 * The slot a refused head or a headerless file names where the derivation
 * yields no uppercase-start identifier — `module <Name>` (Modules §2.1),
 * `import <Name> as Geo` (§3.1). The message names the seat rather than a
 * spelling the language would refuse a second time.
 */
const MODULE_NAME_SLOT = "<Name>";

/**
 * The module **name** derived from a file basename or an import specifier's:
 * the `.hex` extension dropped, each `-`, `_`, or `.`-separated segment
 * upper-cased at its start and joined (Modules §2.1, §3.1, §10). `geometry`
 * → `Geometry`, `search-params.hex` → `SearchParams`; where the derivation
 * yields no uppercase-start identifier the caller names the slot instead.
 *
 * The derivation serves the **fixit only**: the compiler never reads a
 * module's name off a path (Modules §2.1, §9.2), so nothing can drift. It is
 * deliberately not a general identifier sanitiser — a segment that is not
 * already identifier-shaped fails the whole derivation rather than being
 * mangled into something the author never chose.
 */
export function derivedModuleName(pathOrSpecifier: string): string {
  const basename = (pathOrSpecifier.split("/").at(-1) ?? "").replace(/\.hex$/u, "");
  const name = basename
    .split(/[-_.]/)
    .map((segment) => segment.charAt(0).toUpperCase() + segment.slice(1))
    .join("");
  return /^[A-Z][A-Za-z0-9_]*$/.test(name) ? name : MODULE_NAME_SLOT;
}

/**
 * Modules §2.1's casing **rewrite** for a written module name: each
 * dot-separated segment upper-cased at its start, the dots kept —
 * `render.geometry` → `Render.Geometry`. Never the basename joiner
 * `derivedModuleName` uses, which would answer `RenderGeometry` and name a
 * module the program has not got: a dotted name is one name whose segments are
 * the author's (§2.3).
 *
 * `undefined` where upper-casing yields no uppercase-start identifier —
 * `import 用户`, `import _x`, where the operation is a no-op — and the caller
 * names the slot instead, carrying no applied edit.
 */
function capitalisedModuleName(
  segments: readonly { readonly text: string }[],
): string | undefined {
  const capitalised = segments
    .map(({ text }) => text.charAt(0).toUpperCase() + text.slice(1))
    .join(".");
  return segments.length > 0 && lawfulModuleName(capitalised) ? capitalised : undefined;
}

/** One segment of a module name: an uppercase-start identifier (Modules §2.1). */
const MODULE_NAME_SEGMENT = /^[A-Z][A-Za-z0-9_]*$/u;

/**
 * Whether a written module name is one §2.1 admits: every dot-separated segment
 * an uppercase-start identifier.
 *
 * The test `capitalisedModuleName` answers `undefined` against — "upper-casing
 * yields no lawful module name" — hoisted out and exported for the one rule
 * downstream of the casing recovery that must tell a lawful declared name from
 * the **slot**'s (§2.1, #838): §2.2's duplicate report, whose dotted hint is
 * itself unspellable at a name no dotting could make lawful, and which says
 * "rename the module" there instead (§10).
 */
export function lawfulModuleName(name: string): boolean {
  return name.split(".").every((segment) => MODULE_NAME_SEGMENT.test(segment));
}

/** Whether every segment of a written module name is uppercase-start (§2.1). */
function uppercaseStartName(name: Parsed.ModuleName): boolean {
  return name.segments.every(({ startClass }) => startClass === "upper");
}

/**
 * The **alias** a refused head's rewrite carries: the spelling that stood in the
 * alias seat, reduced to what an alias may be (Modules §3.1) — its last dotted
 * segment, upper-cased at its start — or `undefined` where nothing stood there
 * and where that yields no lawful alias (`import Render.用户 from "./geometry"`).
 *
 * A stale head's alias seat can hold a spelling no alias may be, because the
 * heads this serves are the half-migrated ones: `import Render.Geometry from
 * "./geometry"` is a module name written into v1's alias slot. Handing the
 * written text back — `import Geometry as Render.Geometry` — printed a line the
 * language refuses at once, which is the one thing Declarations Preamble §1.1's
 * Rewrite Rule forbids a rewrite to do. The segments before the last are the
 * *name*'s and never bind (§2.3), so the last segment is the whole of what the
 * author asked to bind; `#importRewrite` then drops the clause where it is the
 * derived name's own last segment, and `import Geometry` is what is offered.
 *
 * The **recovery binds this same alias**, never the written one: a lowercase
 * `geometry` bound as a module alias is a binding the alias rule forbids and
 * nothing downstream would report.
 */
function rewriteAlias(written: Parsed.ModuleName | undefined): string | undefined {
  const last = written?.segments.at(-1)?.text;
  if (last === undefined) return undefined;
  const capitalised = last.charAt(0).toUpperCase() + last.slice(1);
  return MODULE_NAME_SEGMENT.test(capitalised) ? capitalised : undefined;
}

/** One module header or closer, with where in the item list it stood. */
interface ModuleMarker {
  readonly kind: "header" | "closer";
  readonly name: Parsed.ModuleName;
  readonly span: Source.Span;
  readonly index: number;
  /**
   * Whether §2.1's casing refusal published an **edit** over this marker's name
   * (`module geometry`, and not `module 用户`, where the operation is a no-op
   * and the message names the slot instead).
   *
   * Recorded rather than re-derived, because the one reader of it — §2.2's
   * header move, which stands down where its own edit would overlap this one —
   * is asking whether an edit exists, and every test *about the text* that
   * comes close to answering that is a different question wearing the same
   * answer. Comparing the written spelling against the canonical one is the
   * near miss: it is also true of `module Acme . Geometry`, a header nothing
   * refused, and withholding the move there is a fixit §2.2 states, silently
   * absent on a file that is otherwise clean.
   */
  readonly rewritten: boolean;
}

/** A derived (never written) module name, for a refused head's recovery. */
function derivedModuleNameReference(name: string, span: Source.Span): Parsed.ModuleName {
  return {
    text: name,
    segments: [{ text: name, startClass: "upper", span }],
    span,
    declared: false,
  };
}

/**
 * The lead of Functions §10's three retirement rows: `fun` has no `name = …`
 * production, in a block or fused (#700). One sentence, three rewrites.
 */
const FUN_HEADER_ONLY = "`fun` defines functions by header";

/** Functions §7.3's empty-block refusal (§10's row). */
const EMPTY_FUN_BLOCK =
  "a `fun` block needs at least one member; write one, or remove the head";

/** Modules §4.1's head-export refusal — the marker belongs on each member. */
const FUN_BLOCK_HEAD_EXPORT =
  "`export` marks members: put it on each member to export";

/** Modules §4.1/§10: `export` is module-level only (#700). */
const EXPORT_BELOW_MODULE_LEVEL =
  "`export` marks module-level declarations; a local binding cannot be exported";

/**
 * Constraints §8's row for a member header written with the `:` separator
 * *(#867)*. A member is a contract with no body to infer from, so its header
 * writes the arrow the contract is about; `:` is the implementation header's
 * separator — a `let`, a `fun` member, an `honor` member, a `widens` door.
 */
const MEMBER_COLON_SEPARATOR =
  "a constraint member declares its effect — write `show(x: a) -> String` " +
  "(`->!` for a member whose instances may perform effects, `>->` for one as " +
  "effectful as a callback it is handed)";

/**
 * FFI Part 4 §13's row for a callable extern row written with the retired `:`
 * separator *(#869)*. The three arrows are named in the order §4.5 names them,
 * and the fixit is the conservative one: `->!` promises nothing in either
 * direction, and it is what the retired impure default supplied silently.
 */
const EXTERN_COLON_SEPARATOR =
  "an extern callable declares its effect — write `->` for a function that " +
  "is pure and never throws, `->^` for one that may throw, `->~` for one that is " +
  "impure and never throws, `->!` for one that may do both, `>->` for one exactly " +
  "as effectful as a callback it is handed; when in doubt, `->!`";

/**
 * FFI Part 4 §13's missing-annotation row for a callable *(#869)*: an extern
 * declaration has no body to infer from, so a row that stops at its parameter
 * list is missing both its arrow and its result.
 */
const EXTERN_MISSING_RESULT =
  "extern functions require an effect arrow and a result type; write `->! T` " +
  "when in doubt";

/**
 * The parameter names §13's function-type rewrite invents, a function type
 * carrying none. Past the list a rewrite spells `x4`, `x5`, … — a signature that
 * wide has left the territory where a quoted exemplar helps anyone.
 */
const PARAMETER_PLACEHOLDERS = ["x", "y", "z"] as const;

/**
 * FFI Part 5's instance-member keywords (#982): each introduces a callable row
 * whose first parameter is the JavaScript receiver.
 */
const RECEIVER_MEMBER_KEYWORDS = ["method", "get", "set"] as const;
type ReceiverMemberKeyword = (typeof RECEIVER_MEMBER_KEYWORDS)[number];

/** An `extern class` block's context for one member row (FFI Part 5 §6, #982). */
interface ExternClassContext {
  readonly owner: Parsed.ExternTypeDeclaration;
  readonly isStatic: boolean;
  /** The header as written, for the diagnostics that quote it. */
  readonly className: string;
}

/** An `extern class` lowered to its rows (§6.1): the type, then its members. */
interface ExternClassRows {
  readonly kind: "ExternClassRows";
  readonly header: Parsed.ExternTypeDeclaration;
  readonly members: readonly Parsed.ExternFunDeclaration[];
}

/** Constraints §4.8's honor-group refusals (§8's rows, #1227). */
const HONOR_GROUP_HOLDS_HONORS = "an honor group holds honors only";
const EMPTY_HONOR_GROUP = "an honor group needs at least one honor";
const HONOR_GROUP_ITEM_KEYWORD =
  "an honor group's items are honors written without the keyword — write this item without `honor`";
const HONOR_GROUP_HEAD_DOC =
  "documentation attaches to an honor group's instances, not to the group — move " +
  "it above the instance it describes, or make it an ordinary comment " +
  "(`{- ... -}`)";

/** Doc Comments §5: the head binds no name, so it documents nothing (#700). */
const FUN_BLOCK_HEAD_DOC =
  "documentation attaches to a `fun` block's members, not to the block — move " +
  "it above the member it describes, or make it an ordinary comment " +
  "(`{- ... -}`)";

/** A written binder as its author spelled it, for the member-binder advice. */
function writtenTypeParameter(parameter: Parsed.TypeParameter): string {
  const names = parameter.constraints.map(({ text }) => text);
  if (names.length === 0) return parameter.name.text;
  const list = names.length === 1 ? names[0]! : `(${names.join(", ")})`;
  return `${parameter.name.text}: ${list}`;
}

/**
 * The declaration keywords a filled visibility slot may stand before (Modules
 * §4). `union` is absent because it is contextual and costs a second token of
 * lookahead — `#atUnionHead` owns that test.
 */
/** Exceptions §5.2, §9: where a `fault` pattern stands other than as a whole catch arm's. */
const FAULT_PATTERN_SEAT = "a `fault` pattern is a whole catch arm's pattern";

/** An edit a parentheses-only refusal makes (`#refuseBareTypes`). */
interface BareEdit {
  readonly span: Source.Span;
  readonly replacement: string;
}

const opensVisibleDeclaration = new Set<TokenKind>([
  "Let",
  "Fun",
  "Type",
  "Record",
  "Exception",
  "Constraint",
]);

/** A pattern parameter's binder, paired with the pattern it destructures. */
type Destructuring = Parsed.ParameterDestructuring;

interface ParsedParameters {
  readonly parameters: readonly Parsed.Parameter[];
  readonly destructurings: readonly Destructuring[];
}
const structuralEnds: readonly TokenKind[] = ["VSep", "Semicolon", "VClose", "Eof"];

/** Everything a `<...>` type-parameter list may contain, for the lambda-form lookahead. */
const typeParameterListKinds = new Set<TokenKind>([
  "NonUpperName",
  "UpperName",
  "Colon",
  "Comma",
  "LeftParen",
  "RightParen",
]);

/**
 * Tokens that can begin a type operand (`#parseTypeOperand`'s own arms). Read by
 * the parenthesized element rule, which needs to know whether a term stands
 * where the ascribed type must (Products §2.2's named-tuple hint) before the
 * type parser reports a less specific failure — and by the lambda lookahead's
 * type skipper.
 */
const typeOperandStarts = new Set<TokenKind>([
  "LeftBrace",
  "LeftParen",
  "Wildcard",
  "NonUpperName",
  "UpperName",
]);

/**
 * The prelude constraints `Int` honors, by name, and of them the ones that
 * say a binder is a number: a binder list refused on a `let` pattern
 * (`#refusePatternBinders`) names `Int` as the concrete type it means only for
 * a binder its constraints call a number, every one of them one `Int`
 * honors, as `<t: Num>`'s does. A user's constraint of the same name is not
 * told apart here, which can only cost the example, never the refusal.
 */
const intConstraints = new Set(["Num", "Eq", "Ord", "Show", "Hash", "Signed", "Integral"]);
const numberConstraints = new Set(["Num", "Signed", "Integral"]);

/** The spans where an annotation writes one of `names` as a type variable. */
function typeVariableSpans(
  annotation: Parsed.TypeAnnotation,
  names: ReadonlySet<string>,
): readonly Source.Span[] {
  switch (annotation.kind) {
    case "TypeVariable":
      return names.has(annotation.name.text) ? [annotation.span] : [];
    case "NamedType":
    case "Hole":
      return [];
    case "AppliedType":
      return annotation.arguments.flatMap((argument) => typeVariableSpans(argument, names));
    case "Tuple":
      return annotation.elements.flatMap((element) => typeVariableSpans(element, names));
    case "Record":
      return annotation.fields.flatMap(({ annotation: field }) => typeVariableSpans(field, names));
    case "Function":
      return [...annotation.parameters, annotation.result]
        .flatMap((part) => typeVariableSpans(part, names));
  }
}

/** Nesting bracketry, so the record-update scan reads only its own brace's depth. */
const opensNesting = new Set<TokenKind>(["LeftParen", "LeftBracket", "LeftBrace", "VOpen"]);

/** The tokens an expression can begin with, which a body form's body must (Exceptions §8.2). */
const bodyStarts = new Set<TokenKind>([
  ...operandStarts, "LeftBracket", "Minus", "If", "While", "For", "Match", "Try", "Attempt", "Assume", "Assert",
]);

/** Exceptions §9's row for an `assert` with no condition, or named as a value. */
const ASSERT_WITHOUT_CONDITION =
  "`assert` is followed by the condition it checks, on the same line or in an indented block";

/** A line break written in a token's text, as the escape that writes it (Lexer §6.2). */
function oneLine(written: string): string {
  return written.replace(/\r\n|\r|\n/gu, "\\n");
}

/**
 * Exceptions §8.7's text of an `assert` condition: its tokens as written, those
 * that touch still touching, one space wherever spaces, a line break or a
 * comment stand between two, and `; ` where a line break ends an item of a
 * block. Code in a string's holes is read the same way, and the string's own
 * text is kept, a line break in it written `\n`.
 */
function conditionText(text: string, tokens: readonly LaidOut.Token[]): string {
  let written = "";
  let previous: Source.Span | undefined;
  let itemEnded = false;
  for (const token of tokens) {
    if (token.kind === "VSep") {
      itemEnded = previous !== undefined;
      continue;
    }
    if (isVirtual(token) || token.kind === "Eof") continue;
    if (previous !== undefined) {
      written += itemEnded ? "; " : previous.end.offset === token.span.start.offset ? "" : " ";
    }
    written += tokenText(text, token);
    previous = token.span;
    itemEnded = false;
  }
  return written;
}

/** One token's text for `conditionText`, a string's holes read as code. */
function tokenText(text: string, token: LaidOut.Token | Lexed.Token): string {
  if (token.kind !== "String") return oneLine(text.slice(token.span.start.offset, token.span.end.offset));
  let written = "";
  let from = token.span.start.offset;
  for (const part of token.parts) {
    if (part.kind !== "Interpolation" || part.tokens.length === 0) continue;
    const inner = part.tokens.filter((each) => each.kind !== "Eof");
    if (inner.length === 0) continue;
    // `${` and the hole's first token, and its last token and `}`, with
    // whatever stood between them made one space.
    written += oneLine(text.slice(from, inner[0]!.span.start.offset)).replace(/\s+$/u, " ");
    let previous: Source.Span | undefined;
    for (const each of inner) {
      if (previous !== undefined) written += previous.end.offset === each.span.start.offset ? "" : " ";
      written += tokenText(text, each);
      previous = each.span;
    }
    from = previous!.end.offset;
    const rest = text.slice(from, part.span.end.offset);
    const close = rest.lastIndexOf("}");
    if (close >= 0) {
      written += rest.slice(0, close).length > 0 ? " " : "";
      from += close;
    }
  }
  return written + oneLine(text.slice(from, token.span.end.offset));
}

/** Lexer §8.1: `?` is the reading, and no type. */
const questionInType = "`?` reads a call's failure and is no type; an optional value's type is `Option(a)`";
const closesNesting = new Set<TokenKind>(["RightParen", "RightBracket", "RightBrace", "VClose"]);

/**
 * Tokens that can begin a paren-free pattern parameter (Pattern Matching §6.5). Literal
 * patterns are deliberately absent: as a sole parameter they are refutable without
 * exception, so reading one as a lambda head could only trade one error for another,
 * and the tokens that begin them overwhelmingly begin ordinary expressions.
 */
const parenFreePatternStarts = new Set<TokenKind>([
  "NonUpperName",
  "Wildcard",
  "UpperName",
  "LeftBrace",
  "LeftBracket",
]);

/**
 * Token kinds that can end an expression. A contextual `with` opens a record update only
 * when one of these precedes it; otherwise `with` is the field name or the value it looks
 * like (Products §3.3).
 */
const endsExpression = new Set<TokenKind>([
  "NonUpperName",
  "UpperName",
  "RightParen",
  "RightBracket",
  "RightBrace",
  "Integer",
  "BigInt",
  "Float",
  "String",
  "True",
  "False",
]);

/**
 * Effects §9's mark-position row: the one report every mark outside its two
 * grammatical seats takes. A mark before a `(` it is not glued to is in this
 * family too — Lexer §8.1 spells the seat "glued immediately before `(`", so a
 * spaced mark is a mark with no argument list it belongs to.
 */
const markSeatError =
  "a call mark governs an argument list; write it immediately before `(`, " +
  "or (in a `|>` stage) at the end of the stage — a reference carries no colour";

/** A mark token's text. */
function markText(kind: TokenKind): string {
  return kind === "Caret" ? "^" : kind === "Tilde" ? "~" : "!";
}

/**
 * Exceptions §9's match-function row (Pattern Matching §6.7): what *every*
 * `catch` reaching a match function gets, at whichever column it was written.
 *
 * The clause observes the scrutinee's evaluation, and a match function's
 * scrutinee is its parameter — a value already produced, under other handlers,
 * before the function was entered. So there is nothing to weaken here and
 * nothing to widen: the message names the composition that does what the writer
 * wanted, and that composition's one legal layout.
 */
const matchFunctionCatchError =
  "a match function's parameter is already a value; there is nothing here for " +
  "`catch` to observe — to guard the arm bodies, write a lambda whose body is " +
  "`try match x with …` with `catch` aligned to the `try`";

/** A `match` whose line ends with no arms below it (`#reportEmptyBlock`). */
export const EMPTY_ARM_BLOCK = "expected an indented block of match arms";

/**
 * Parses one layout-aware file into the modules it declares, retaining
 * diagnostics from earlier passes.
 *
 * A file holds one module or several (Modules §2.2), so this returns a list.
 * The list is never empty: a file that declares nothing recovers under the
 * name §2.1's fixit offers, so every later pass has a module to work with.
 *
 * `path` is read for that derivation and for nothing else — the compiler never
 * reads a module's *name* off a path (§2.1, §9.2).
 */
export function parseFile(file: LaidOut.File, path = ""): readonly Parsed.Module[] {
  const diagnostics = new Diagnostics.Bag();
  for (const diagnostic of file.diagnostics) {
    diagnostics.add(diagnostic);
  }

  const tokens = withoutItemComments(file.tokens, diagnostics);
  return new Parser(
    tokens,
    diagnostics,
    new DocBlocks(tokens, file.comments, diagnostics),
    file.text,
    file.diagnostics.map(({ primary }) => primary),
  ).parseFile(file.fileId, file.comments, path);
}

/** Comments §3.1's first refusal, in the parser's words. */
const FRACTION_NEEDS_TOP = "a fraction needs a top; for a comment, write `--`";

/**
 * Comments §3.1's first refusal wherever an item begins, in every block: a line
 * that begins with `//` at its block's own indentation begins an item (Lexer
 * Layout §2.3), and a `//` there has no top, so it is never a fraction —
 * whether the block holds bindings, match arms, record fields or constructors.
 * The line is reported once, its slashes fixed into dashes, and then read as
 * the comment it was meant to be: its tokens leave the stream with one of the
 * separators around it, so the items on either side parse as if it were not
 * there. The same holds where no operand has begun at all — after an opening
 * bracket, a comma or an `=` — so `1, // one` and `= // doubles` read on. A
 * `//` anywhere else is the parser's, which knows where an operand stands.
 */
function withoutItemComments(
  tokens: readonly LaidOut.Token[],
  diagnostics: Diagnostics.Bag,
): readonly LaidOut.Token[] {
  const itemStarts = new Set(["VOpen", "VSep", "Semicolon"]);
  // Where no operand has begun either: after an opening bracket, a comma, or
  // an `=` whose body the rest of the line was meant to annotate.
  const noTop = new Set([...itemStarts, "LeftBrace", "LeftBracket", "LeftParen", "Comma", "Equal"]);
  const virtual = new Set(["VOpen", "VSep", "VClose", "Eof"]);
  const kept: LaidOut.Token[] = [];
  let index = 0;
  while (index < tokens.length) {
    const token = tokens[index]!;
    const previous = kept.at(-1);
    if (token.kind !== "Fraction" || previous === undefined || !noTop.has(previous.kind)) {
      kept.push(token);
      index += 1;
      continue;
    }
    let end = token.span;
    let next = index + 1;
    while (
      (tokens[next]?.kind === "Fraction" || tokens[next]?.kind === "Slash") &&
      tokens[next]!.span.start.offset === end.end.offset
    ) {
      end = tokens[next]!.span;
      next += 1;
    }
    const run = spanFrom(token.span, end);
    diagnostics.add({
      severity: "error",
      message: FRACTION_NEEDS_TOP,
      primary: run,
      fixes: [{
        message: "use the Hexagon line comment spelling",
        edits: [{ span: run, replacement: "-".repeat(run.end.offset - run.start.offset) }],
      }],
    });
    while (
      next < tokens.length && !virtual.has(tokens[next]!.kind) &&
      tokens[next]!.span.start.line === token.span.start.line
    ) {
      next += 1;
    }
    // One separator goes with the line: the one before it, unless that opened
    // the block, in which case the one after it.
    const following = tokens[next];
    if (previous.kind === "VSep" || previous.kind === "Semicolon") {
      kept.pop();
    } else if (previous.kind === "VOpen" && following?.kind === "VSep") {
      next += 1;
    }
    index = next;
  }
  return kept;
}

/**
 * The first module a file declares — the single-module convenience over
 * `parseFile`, for the pass-level harnesses that compile one module with no
 * project around it.
 */
export function parse(file: LaidOut.File, path = ""): Parsed.Module {
  return parseFile(file, path)[0]!;
}

class Parser {
  readonly #tokens: readonly LaidOut.Token[];
  readonly #diagnostics: Diagnostics.Bag;
  /**
   * Every refused import head's rewrite alias, with the span it was written at
   * (`Parsed.Module.refusedImportAliases`). The span is kept for two readers:
   * the list is cut per module the way the comment list is — a file's modules
   * are strangers — and §5.1's suppression is positional within a module, so a
   * seat asks where the head stands rather than whether one exists.
   */
  readonly #refusedImportAliases: Parsed.RefusedImportHead[] = [];
  /**
   * Each block read as missing, by the offset and the words of its one report,
   * at the token that ends its line: an empty honor's, which layout reports,
   * and an empty `match`'s. Each is the one error a fill repairs, which leaves
   * the code read as written (`Parsed.Module.readAsWritten`).
   */
  readonly #emptyBlocks: { readonly offset: number; readonly message: string }[] = [];
  /**
   * Every `//` read as a fraction, value or pattern: a syntax error after one
   * on its line gains Comments §3.1's note, added once the module is parsed.
   */
  readonly #fractionTokens: Source.Span[] = [];
  /**
   * Doc-comment bookkeeping (spec/doc-comments.md §4). Declaration parsers claim
   * the block sitting before their first token; the blocks nobody claims are
   * §5's hard errors, reported when the module closes.
   */
  readonly #docs: DocBlocks;
  /**
   * The module headers and closers this file wrote, in source order, each
   * carrying the item count that stood when it was read (Modules §2.2).
   * `#sectionModules` cuts the item list at those counts.
   */
  readonly #moduleMarkers: ModuleMarker[] = [];
  /**
   * The file's own source text — read by one fixit (Modules §2.2's header move)
   * and by one rewrite that quotes the row a writer wrote back to them (FFI
   * Part 4 §13's `let`-with-parameters redirect, `#writtenText`); see
   * `Lexed.File.text`. Every other *decision* this parser makes is over tokens
   * and spans, and stays that way — what the text serves is advice, never a
   * reading.
   */
  readonly #text: string;
  #index = 0;
  /**
   * Type-parameter lambdas awaiting their position check (Functions §4.2). The grammar
   * parses `<a: Ord>(x: a) => …` wherever an expression may start, because a leading `<`
   * has no other reading; the *restriction* to `let`/`fun` right-hand sides is enforced by
   * `#parseBinding` discharging its own value here, and whatever is left over at the end of
   * the module was written somewhere the restriction forbids.
   */
  readonly #pendingTypeParameterLambdas = new Map<Parsed.Expr, Source.Span>();
  /**
   * The spans the lexer and the layout pass already reported on — read by one
   * seat, `#parseAtomicPattern`'s stand-down (Pattern Matching §2.5, §12).
   *
   * A token the lexer refused is *dropped*, leaving no trace in the stream, so
   * the seat's question has to be positional: an overflowing `Float` literal
   * (`1.0e309 =>`) is source the parser never saw, and "a construct the lexer
   * has already diagnosed draws no further report from the pattern seat" can
   * only be honored by asking whether a report already covers the gap.
   */
  readonly #lexicalSpans: readonly Source.Span[];

  /**
   * The mark a pipe stage wore with no argument list of its own — `x |> save!`
   * (Effects §3.2). The postfix loop parks it here and the `|>` arm collects
   * it one step later, because the mark is consumed while the stage's own
   * expression is still being parsed. Cleared on collection; a mark that
   * reaches any other position is a parse error raised where it was found.
   */
  #stageMark: {
    readonly mark: Parsed.CallMark;
    readonly span: Source.Span;
    readonly reading?: true;
    readonly markInError?: true;
  } | undefined;

  /**
   * Token positions the reserved-`__` sweep must leave alone (Lexer §3.2, #425).
   *
   * The reservation governs *Hexagon's own name seats*, and only a parser knows
   * which seats those are — so the lexer emits the token and this records the
   * exceptions as they are parsed: the foreign side of an FFI `as` alias, which
   * is outside the seats entirely (FFI Part 4 §3.2), and an unaliased extern
   * name seat, which gets that part's alias rewrite instead of a rename and so
   * has already been reported by the time the sweep runs.
   */
  readonly #reservedNameExemptions = new Set<number>();

  /**
   * Token positions of field and slot labels (Lexer §4.4's label seat) — the
   * one label-shaped seat that may hold a keyword, where a parameter's does not.
   * Read by `#reportKeywordNames`, which refuses every other keyword-spelled
   * name it is not told about.
   */
  readonly #keywordLabels = new Set<number>();

  /** Offsets of keyword puns `#takeFieldLabel` refused, whose fields are kept as errors. */
  readonly #refusedPuns = new Set<number>();

  /**
   * Items an item head produced that are **not** it — today, exactly the
   * object-reading `extern enum`s an `extern from` block hoisted to module level
   * (Foreign Enums §2.1). Drained by `#parseItems` immediately after the head it
   * came from, so the union sits directly below its block in source order and
   * the queue is empty across every other item.
   */
  readonly #hoisted: Parsed.Item[] = [];

  /**
   * The token index the current logical item began at (Exceptions §5.4, #500).
   *
   * Layout continues a `catch` after *any* item and stays agnostic about who
   * owns it (Lexer & Layout §2); ownership is decided here, by item head. `try`
   * claims its clause from `#parseTry` — it heads the item even when its body is
   * a `match` — and a `match` claims one only when its own head is the item's
   * first token. Every other head leaves the `catch` unclaimed, and an
   * unclaimed one is §9's alignment error.
   *
   * `-1` while no item is being parsed, so nothing can accidentally match.
   */
  #itemStart = -1;
  /**
   * The `fun` block heads seen so far, so each gets an identity (#700). The head
   * binds no name, and identity is what replaces adjacency: two blocks written
   * back to back are two heads, and nothing groups their members together.
   */
  #funBlockId = 0;
  #honorGroupId = 0;
  /**
   * The lambdas a **match function** desugared to (Pattern Matching §6.7).
   *
   * Read by one diagnostic: §10's retired-`fun`-RHS rows split the lambda
   * spelling from the match-function spelling, and after the desugar the two are
   * the same node kind.
   */
  readonly #matchFunctions = new WeakSet<Parsed.Expr>();

  /**
   * The token index the most recently parsed match function's desugar ended at
   * (Pattern Matching §6.7), or `-1`.
   *
   * Exceptions §9 short-circuits the alignment seat: when the item a `catch`
   * continues ends in a *scrutinee-less* match, the alignment message is the
   * wrong advice — no column would attach a clause there — so the seat reports
   * §6.7's message instead. "Ends in" is exactly this equality: the match
   * function's parse stopped where the `catch` now stands, with nothing
   * consumed in between.
   */
  #matchFunctionEnd = -1;
  /**
   * The token at which the catch arm being read begins its pattern, while that
   * pattern is read (Exceptions §5.2): the one seat a `fault` pattern may
   * claim. `#armFault` is the `fault` pattern read there, if one was.
   */
  #catchArmHead: number | undefined;
  #armFault: Source.Span | undefined;
  /** Where each `fault` pattern refused where it was read begins (`#headedByRefusedFault`). */
  readonly #refusedFaults = new Set<number>();
  /** The edits the parentheses-only refusals have made so far (`#refuseBareTypes`). */
  readonly #bareEdits: BareEdit[] = [];

  constructor(
    tokens: readonly LaidOut.Token[],
    diagnostics: Diagnostics.Bag,
    docs: DocBlocks,
    text: string,
    lexicalSpans: readonly Source.Span[] = [],
  ) {
    this.#tokens = tokens;
    this.#diagnostics = diagnostics;
    this.#docs = docs;
    this.#text = text;
    this.#lexicalSpans = lexicalSpans;
  }

  /**
   * Consumes the file's implicit layout block, requires a final Eof, and cuts
   * the items into the modules their headers and closers mark (Modules §2.2).
   */
  parseFile(
    fileId: Source.FileId,
    comments: readonly Source.Comment[],
    path: string,
  ): readonly Parsed.Module[] {
    const opening = this.#expect("VOpen", "expected the module layout block");
    const items = this.#parseItems(true);
    const closing = this.#expect("VClose", "expected the module layout block to close");
    const eof = this.#expect("Eof", "expected end of file");
    this.#reportMisplacedTypeParameterLambdas();
    this.#reportReservedNames();
    this.#reportKeywordNames(items);
    this.#noteFractionComments();
    const first = opening ?? items[0] ?? closing ?? eof ?? this.#current();
    const last = eof ?? closing ?? items.at(-1) ?? first;
    const fileSpan = spanFrom(first.span, last.span);

    // After the items: `finish` reports every block nobody claimed (§5), and
    // those diagnostics have to be in the bag before it is drained.
    const docs = this.#docs.finish();

    const sections = this.#sectionModules(items, fileId, path, fileSpan);
    const diagnostics = this.#diagnostics.toArray();
    // Every error in the code, a doc comment's being about the comment, must
    // be an empty block's one report, one each (another error at the same
    // token is that line's own). An empty honor layout reported nothing for is
    // one it read otherwise.
    const emptyBlocks = [...this.#emptyBlocks];
    let readAsWritten = true;
    for (let index = 0; index < this.#diagnostics.count; index += 1) {
      if (this.#diagnostics.tagAt(index) === DOC_COMMENT_REPORT) continue;
      const { message, primary } = this.#diagnostics.at(index)!;
      const own = emptyBlocks.findIndex((block) => block.offset === primary.start.offset && block.message === message);
      if (own === -1) readAsWritten = false;
      else emptyBlocks.splice(own, 1);
    }
    if (emptyBlocks.length > 0) readAsWritten = false;
    // Comments and doc blocks are the file's, and they are **cut with the
    // items**. Modules §11 emits one JavaScript file per module and Comments §6
    // preserves a module's own comments in it, so a file's whole comment list
    // handed to every section put every module's comments — and the blank runs
    // measured against their spans, where the other modules' items stood — into
    // every module's emission. The cut is by offset, at each section's **end**:
    // a comment written above a file's first header belongs to the module that
    // header opens, as the items above it do (§2.2), and a comment between one
    // module's closer and the next module's header was written about the module
    // it stands above.
    //
    // The doc list is cut by the same boundaries, for the same reason and with
    // no emission difference today: every consumer looks a block up by its
    // `target` — the documented declaration's own span start — so a block of
    // another module's answers nobody. It is cut because the two lists are one
    // fact about the file and a reader who found them cut differently would
    // have to work out which of the two was deliberate.
    //
    // The **one-section** file takes the same path and gets the same lists:
    // `sectionOf` answers `0` at every offset there, whether the `findIndex`
    // hits or falls through to `sections.length - 1`. A short-circuit for it
    // would be two arms that are equal by construction — a carve reading as
    // though it meant something, which no test could ever tell apart.
    const bounds = sections.map(({ span }) => span.end.offset);
    const sectionOf = (offset: number): number => {
      const index = bounds.findIndex((end) => offset < end);
      return index === -1 ? sections.length - 1 : index;
    };
    return sections.map((section, index) => ({
      kind: "Module" as const,
      fileId,
      // Partitioned by span like the comments below, so a use in one module
      // never stands down because a *stranger* above it wrote a refused head.
      refusedImportAliases: this.#refusedImportAliases
        .filter(({ span }) => sectionOf(span.start.offset) === index),
      name: section.name,
      items: section.items,
      comments: comments.filter(({ span }) => sectionOf(span.start.offset) === index),
      docs: docs.filter(({ span }) => sectionOf(span.start.offset) === index),
      span: section.span,
      // Every module a file declares carries the file's diagnostics. The bag is
      // the file's, and a diagnostic reported inside one module's items is no
      // less the file's report for the file having declared two — a host that
      // showed one module's share would drop the rest.
      diagnostics,
      readAsWritten,
    }));
  }

  /**
   * §2.2's fixit for an item standing above the first header: **the header
   * moved above the item** — "*the same error, its fixit the header moved above
   * the item*".
   *
   * A move, and therefore two edits: the header's line is lifted from where it
   * stands and inserted at the top of the file. What is lifted is the whole
   * line plus the blank run beneath it — the same run `importInsertionOffset`
   * steps over, from the same helpers — so the text put back is the text taken
   * out, byte for byte, and a CRLF file's line endings travel with their lines
   * instead of being reconstructed. That is what the file's own text is carried
   * this far for: nothing in a token stream says how many blank lines the
   * author left under their header, and a fixit that guessed would reformat the
   * file it was asked to repair.
   *
   * The insert goes at the **top of the file**, not at the stray item's own
   * line. Above the item is what the row asks for and the top satisfies it for
   * every item at once; a doc comment sits immediately above the declaration it
   * documents (`spec/doc-comments.md` §2.1), so the item's line start is a
   * position an edit must never take. The top is above every comment there is.
   *
   * The items above the header are folded into the module it opens, so the
   * repaired file declares exactly the modules the refused one did — the edit
   * moves a line and moves nothing else.
   *
   * What is lifted is **verbatim**, and the three shapes where a verbatim lift
   * would not repair the file are the three the move stands down at, message
   * only, as the placement helper stands down for a headerless file:
   *
   * **The header sharing its line with an item.** `;` separates block items, so
   * `let stray: Int = 1; module Geometry` is a lawful line that draws this row,
   * and its "header's line" is the item's line too — lifting it and putting it
   * back at the top is a fix that changes nothing, and lifting the header alone
   * would leave a dangling separator behind. The item list settles it: any item
   * touching the header's line and the move declines. What sits *after* the
   * header on its line is a different matter and travels with it — a trailing
   * comment belongs to the line it was written on, and text the parse refused
   * to read as an item at all (`module Geometry export let n: Int = 2` has no
   * separator, so the second half is never an item here) leaves the file drawing
   * the report it already drew for its own reason, wherever the line stands.
   *
   * **A header whose own name was refused.** The name is the one part of the
   * line a verbatim lift gets wrong — `module geometry` moved unchanged leaves
   * the casing refusal standing in the file the repair produced — and writing
   * the recovered spelling instead is an edit *inside* the line this move also
   * deletes, which is a span the casing rewrite already owns. Two overlapping
   * edits have no defined "fix all", so the collision is removed rather than
   * ordered around (review round 3's NB3, at the seat round 4 found it): the
   * header's own repair goes first, and this row is recomputed against the file
   * that repair produces, where the header is spelled as it should be and this
   * move is a plain lift again.
   *
   * The condition is **whether that seat published an edit**, carried on the
   * marker (`ModuleMarker.rewritten`), and not whether the header's written
   * text differs from its canonical spelling. The two agree on every header
   * §2.1 refuses and part company on ones it does not: `module Acme . Geometry`
   * and `module Acme .Geometry` are lawful headers whose written text is not
   * the name's, nothing refuses them, there is no second repair to collide
   * with, and a verbatim lift repairs them exactly as it repairs
   * `module Acme.Geometry`. A spelling comparison withholds §2.2's fixit there
   * for no reason the file gives.
   *
   * **A header spanning more than one line.** `module Acme.\n    Geometry` is
   * one name across two lines (§2.3), and what this move lifts is a *line* —
   * so the header's own extent is not a thing the line arithmetic can carry,
   * and the lift is declined rather than made to guess where the name ends.
   * This is a condition in its own right and not the casing test's shadow: the
   * spelling comparison happened to refuse these too, and replacing it with the
   * casing flag alone would have offered a lift that welds the name's halves to
   * whatever stands around them.
   */
  #headerMoveFix(
    header: ModuleMarker,
    items: readonly Parsed.Item[],
    fileId: Source.FileId,
    path: string,
  ): Diagnostics.Fix | undefined {
    const text = this.#text;
    const from = lineStart(text, header.span.start.offset);
    const lineEnd = pastLineEnd(text, header.span.end.offset);
    const shared = items.some(({ span }) =>
      span.start.offset < lineEnd && span.end.offset > from
    );
    const spread = text
      .slice(header.span.start.offset, header.span.end.offset)
      .includes("\n");
    if (shared || header.rewritten || spread) return undefined;
    const to = pastBlankLines(text, lineEnd);
    const file = new Source.File(fileId, path, text);
    // The top of the file is past its byte-order mark (Lexer §2.1), which has
    // to stay at offset zero.
    const top = Source.textStart(text);
    return {
      message: `move \`module ${header.name.text}\` above this item`,
      edits: [
        // A whole line (`insertedLine`): the last line of a file need not be
        // ended by anything, and a header lifted from one would otherwise be
        // welded to whatever stands where it lands — which is the file an
        // author has while they are still typing the header.
        {
          span: file.span(top, top),
          replacement: insertedLine(text, top, text.slice(from, to)),
        },
        { span: file.span(from, to), replacement: "" },
      ],
    };
  }

  /**
   * Cuts one file's items into modules at the headers and closers `#parseItems`
   * recorded (Modules §2.2), reporting every way the marks can be wrong.
   *
   * The markers are held beside the item list rather than in it because a
   * header is no declaration: it names the container the declarations sit in,
   * and no pass below this one has a use for a marker item it would have to
   * skip.
   */
  #sectionModules(
    items: readonly Parsed.Item[],
    fileId: Source.FileId,
    path: string,
    fileSpan: Source.Span,
  ): readonly {
    readonly name: Parsed.ModuleName;
    readonly items: readonly Parsed.Item[];
    readonly span: Source.Span;
  }[] {
    const markers = this.#moduleMarkers;
    const sections: {
      name: Parsed.ModuleName;
      items: readonly Parsed.Item[];
      span: Source.Span;
    }[] = [];
    const firstHeader = markers.find(({ kind }) => kind === "header");
    // Items standing before any header — the whole file where it declares no
    // module at all. §2.1: every file declares its module, and the fixit
    // inserts the line the basename derives.
    const leading = items.slice(0, firstHeader?.index ?? items.length);
    if (firstHeader !== undefined) {
      if (leading.length > 0) {
        // §2.2's family, not §2.1's: this file *does* declare its module, and
        // the fault is the item standing above the header — so the report says
        // so, and names no name derived from the path, which is a spelling the
        // language never reads (§2.1, §9.2). The sentence is §10's own row,
        // as `8e5c7fc` (#835) settled it: the repair moves the **header**, the
        // direction §2.2 states ("its fixit the header moved above the item").
        // The items are folded into the module the header opens, so one
        // misplaced line unbinds nothing.
        //
        // The *edit* stands down for the two shapes a verbatim lift cannot
        // repair (`#headerMoveFix`); the report is the row either way, since
        // what it says is true of the file whether or not an edit can be
        // offered for it.
        const move = this.#headerMoveFix(firstHeader, items, fileId, path);
        this.#diagnostics.add({
          severity: "error",
          message: "code outside a module: a module begins with its header; move " +
            `\`module ${firstHeader.name.text}\` above this item`,
          primary: leading[0]!.span,
          ...(move === undefined ? {} : { fixes: [move] }),
        });
      }
    } else {
      const derived = derivedModuleName(path);
      const insertAt = { fileId, start: fileSpan.start, end: fileSpan.start };
      this.#diagnostics.add({
        severity: "error",
        message: `every file declares its module; write \`module ${derived}\``,
        primary: leading[0]?.span ?? fileSpan,
        // The applied edit is the whole repair here — a file that declares
        // nothing — and is withheld only where the derivation names the slot.
        ...(derived === MODULE_NAME_SLOT ? {} : {
          fixes: [{
            message: `write \`module ${derived}\``,
            edits: [{
              span: insertAt,
              // The file's own line ending, not `\n`: an inserted line matches the
              // lines around it or the repair shows up as a whitespace diff.
              replacement: `module ${derived}${newlineOf(this.#text).repeat(2)}`,
            }],
          }],
        }),
      });
      sections.push({
        name: {
          text: derived,
          segments: [{ text: derived, startClass: "upper", span: fileSpan }],
          span: fileSpan,
          declared: false,
        },
        items: leading,
        span: fileSpan,
      });
    }
    // Items before the first header join the module that header opens, so a
    // file with one misplaced line still binds every name it declares.
    let open: { name: Parsed.ModuleName; start: number; span: Source.Span } | undefined;
    for (const [ordinal, marker] of markers.entries()) {
      const next = markers[ordinal + 1];
      if (marker.kind === "header") {
        if (open !== undefined) {
          // §2.2: a second header met with the module before it still open.
          this.#diagnostics.add({
            severity: "error",
            message: "a file holding several modules closes each with " +
              `\`end module ${open.name.text}\``,
            primary: marker.span,
            fixes: [{
              message: `write \`end module ${open.name.text}\``,
              edits: [{
                span: { fileId, start: marker.span.start, end: marker.span.start },
                replacement: `end module ${open.name.text}${newlineOf(this.#text).repeat(2)}`,
              }],
            }],
          });
          sections.push({
            name: open.name,
            items: items.slice(open.start, marker.index),
            span: spanFrom(open.span, marker.span),
          });
        }
        open = {
          name: marker.name,
          start: marker === firstHeader ? 0 : marker.index,
          span: marker.span,
        };
        continue;
      }
      // A closer.
      if (open === undefined) {
        this.#diagnostics.add({
          severity: "error",
          message: `\`end module ${marker.name.text}\` closes no module; ` +
            "open one with `module Name`",
          primary: marker.span,
        });
        continue;
      }
      if (marker.name.text !== open.name.text) {
        // §2.2: the closer names the module it closes.
        this.#diagnostics.add({
          severity: "error",
          message: `\`end module ${marker.name.text}\` closes \`module ${open.name.text}\`; ` +
            `write \`end module ${open.name.text}\``,
          primary: marker.name.span,
          fixes: [{
            message: `write \`end module ${open.name.text}\``,
            edits: [{ span: marker.name.span, replacement: open.name.text }],
          }],
        });
      }
      const trailing = items.slice(marker.index, next?.index ?? items.length);
      if (trailing.length > 0) {
        // §2.2: anything after a closer that is not a header is code outside a
        // module. Reported once, at the first such item; the items stay with
        // the module that just closed so one stray line does not unbind a file.
        this.#diagnostics.add({
          severity: "error",
          message: `code outside a module: \`end module ${open.name.text}\` ended the ` +
            "module above; open another with `module Name`",
          primary: trailing[0]!.span,
        });
      }
      sections.push({
        name: open.name,
        items: items.slice(open.start, next?.index ?? items.length),
        span: spanFrom(open.span, marker.span),
      });
      open = undefined;
    }
    if (open !== undefined) {
      sections.push({
        name: open.name,
        items: items.slice(open.start),
        span: spanFrom(open.span, fileSpan),
      });
    }
    return sections;
  }

  /** Parses one interpolation's expression-only token stream. */
  parseStandaloneExpression(): Parsed.Expr {
    const expression = this.#parseExpression();
    if (!this.#at("Eof")) {
      this.#error("expected one expression inside string interpolation");
      this.#synchronize(new Set(["Eof"]));
    }
    this.#expect("Eof", "expected the end of string interpolation");
    // An interpolation has its own token stream, so it needs its own sweep: the
    // module-level one never sees these tokens. Every seat inside one is an
    // ordinary Hexagon seat — no extern declaration can appear here — so there
    // is nothing to exempt.
    this.#reportReservedNames();
    this.#reportKeywordNames([]);
    return expression;
  }

  #parseItems(moduleItems = false): readonly Parsed.Item[] {
    const items: Parsed.Item[] = [];
    // A nested block's items are items of their own, so `#itemStart` belongs to
    // whichever block is being read; the enclosing item resumes on the way out.
    const enclosingItemStart = this.#itemStart;
    this.#skipSeparators();

    while (!this.#at("VClose") && !this.#at("Eof")) {
      // The item's first physical token, captured before it is consumed: a doc
      // block claims its declaration by the token the declaration begins with
      // (§4.1), and virtual tokens are invisible to that (§4).
      const start = this.#current().span.start.offset;
      this.#itemStart = this.#index;
      // *(#700.)* A `fun` head opens a member block, and its members are items
      // of the enclosing block: the head binds no name, and to code outside it
      // a block is ordinary (Functions §7.3). So one head yields several items
      // here, and every later pass reads the run it produced.
      // Modules §2.1–§2.2's head words. They mark the container, not an item,
      // so they are recorded beside the list and `#sectionModules` cuts it.
      if (
        moduleItems &&
        (this.#atModuleHeader() || this.#atMiscasedModuleHeader() || this.#atModuleCloser())
      ) {
        this.#moduleMarkers.push(this.#parseModuleMarker(items.length));
      } else if (this.#atFunBlockHead()) {
        items.push(...this.#parseFunBlock(moduleItems, start));
      } else if (moduleItems && this.#atHonorGroupHead()) {
        items.push(...this.#parseHonorGroup(start));
      } else {
        const item = this.#parseItem(moduleItems);
        this.#documentItem(start, item);
        items.push(item);
        // An `extern from` block's `enum` rows, which are module-level unions
        // (Foreign Enums §2.1); see `#hoisted`. Their documentation was claimed
        // row by row inside the block, so `#documentItem` is not repeated here.
        items.push(...this.#hoisted.splice(0));
      }
      this.#itemStart = enclosingItemStart;

      // A `catch` still standing here belongs to no construct: layout continued
      // it after this item, `try` and a line-initial `match` head both consume
      // their own, and everything else is Exceptions §9's alignment error.
      if (this.#at("Catch")) {
        this.#reportUnattachedCatch();
        continue;
      }

      if (this.#commaEndingBlock()) continue;
      if (this.#at("VSep") || this.#at("Semicolon")) {
        this.#skipSeparators();
      } else if (!this.#at("VClose") && !this.#at("Eof")) {
        this.#error("expected a newline or `;` between block items");
        this.#synchronize(itemEnds);
        this.#skipSeparators();
      }
    }

    this.#itemStart = enclosingItemStart;
    return items;
  }

  /**
   * Exceptions §9's alignment error, with the clause consumed for recovery so
   * one misplaced `catch` does not cascade into its own arms.
   *
   * Called from **every** loop that reads a block of items — `#parseItems` and
   * the three member blocks that have their own loops (`extern`, `constraint`,
   * `honor`). Layout continues a `catch` after any item in any of them, so a
   * loop that does not ask reads the keyword as whatever comes next in its own
   * grammar and reports that instead, truncating the module. The question
   * belongs wherever an item can end.
   *
   * *Where* in the loop differs by what else the loop does. `#parseItems` and
   * the `extern` block both complain about a missing separator between items,
   * and that complaint would fire first and synchronize past the clause — so
   * they ask right after the item, ahead of it. The `constraint` and `honor`
   * loops have no such step and ask at the top.
   */
  #reportUnattachedCatch(): void {
    // Exceptions §9's short-circuit: an item whose trailing construct is a match
    // function has no clause to align anything to, so it takes §6.7's message
    // rather than advice about a column that would not help.
    const matchFunction = this.#trailingMatchFunction();
    const clause = this.#advance();
    this.#errorAt(
      clause.span,
      matchFunction
        ? matchFunctionCatchError
        : "a `catch` clause must align with a `match` that begins its line — " +
          "align the `catch` with the `match`'s column; if the `match` head is " +
          "mid-line, move it onto its own line",
    );
    if (this.#at("VOpen")) this.#parseCatchArms();
    this.#skipSeparators();
  }

  /**
   * Whether the item this `catch` continues ends in a match function — the test
   * Exceptions §9's short-circuit turns on.
   *
   * **VCLOSE-transparent.** A match function may be the last item of a block
   * that the `catch`'s dedent closes on its way out: `let describe =` with the
   * `match` on the next line, the clause back at the binding's column. Those
   * closes sit between where the desugar's parse stopped and where the keyword
   * now stands, and a bare index equality would miss the case — leaving the
   * writer the alignment advice, which on being followed produces §6.7's refusal
   * on the next compile. A two-hop trap is worse than either message alone.
   *
   * Transparent to VCLOSE and nothing else, which is what keeps it honest: those
   * closes exist only because the match function ended each of those blocks, so
   * the item genuinely trails in it. Any other token in the gap means something
   * was parsed after the arms, and this is not that item's trailing construct.
   */
  #trailingMatchFunction(): boolean {
    if (this.#matchFunctionEnd === -1 || this.#matchFunctionEnd > this.#index) {
      return false;
    }
    for (let index = this.#matchFunctionEnd; index < this.#index; index += 1) {
      if (this.#tokens[index]?.kind !== "VClose") return false;
    }
    return true;
  }

  /**
   * Hands the doc block before an item to that item, when the item is one of
   * §4.2's documentable declarations. The forms that are not — `import`,
   * `extern import`, the `extern from` header, a module-level effect statement
   * — leave the block unclaimed on purpose: §5 owns the message each of them
   * gets, and `DocBlocks` chooses it from the code token, not from here.
   *
   * An `ErrorItem` claims and drops its block instead. The declaration it would
   * have documented failed to parse; one syntax error is the whole story.
   *
   * The names each form introduces go with the block, for the editor services
   * that look documentation up by one. A destructuring `let` introduces all of
   * its binders; an `honor` block introduces none, and hands over the
   * constraint in its head — the only name it writes, and the one a reader
   * points at to ask what the instance is for.
   */
  #documentItem(start: number, item: Parsed.Item): void {
    switch (item.kind) {
      case "Let":
      case "Var":
      case "Fun":
      case "TypeAlias":
      case "RecordDeclaration":
      case "Exception":
      case "ConstraintDeclaration":
      case "Union":
        this.#docs.attach(start, item.span, [item.name.span]);
        return;
      case "LetPattern":
        this.#docs.attach(
          start,
          item.span,
          Parsed.patternNames(item.pattern).map(({ span }) => span),
        );
        return;
      case "Honor":
        this.#docs.attach(start, item.span, [item.constraint.span]);
        return;
      case "PatternDeclaration":
      case "PatternAlias":
        this.#docs.attach(start, item.span, [item.name.span]);
        return;
      case "ErrorItem":
        this.#docs.discard(start);
        return;
      default:
        return;
    }
  }

  /**
   * Whether a `fun` **block head** stands here — the keyword alone, or carrying
   * its binder list, and nothing else on the logical item (Functions §7.3).
   *
   * `export` before it is admitted so the refusal can carry the author's own
   * line rather than let the head fall out of the item grammar as a nameless
   * `fun` (Modules §4.1). `fun` followed by a name on the same line is the fused
   * member and never reaches here.
   */
  #atFunBlockHead(): boolean {
    let index = this.#index;
    if (this.#tokens[index]?.kind === "Export") index += 1;
    if (this.#tokens[index]?.kind !== "Fun") return false;
    index += 1;
    if (this.#tokens[index]?.kind === "Less") {
      let depth = 1;
      index += 1;
      while (depth > 0) {
        const kind = this.#tokens[index]?.kind;
        if (kind === undefined || kind === "Eof") return false;
        if (kind === "Less") depth += 1;
        else if (kind === "Greater") depth -= 1;
        index += 1;
      }
    }
    const next = this.#tokens[index]?.kind;
    return next === "VOpen" || next === "VSep" || next === "VClose" ||
      next === "Semicolon" || next === "Eof";
  }

  /**
   * One `fun` block: the head, then its member lines (Functions §7.3, #700).
   *
   * The members are returned as items of the enclosing block, because that is
   * where their names bind. The head itself survives only on each member's
   * `block` field, which is what the resolver groups on and what the block-head
   * diagnostics locate themselves by.
   */
  #parseFunBlock(moduleItems: boolean, docStart: number): readonly Parsed.Item[] {
    const exportToken = this.#at("Export") ? this.#advance() : undefined;
    const funToken = this.#advance();
    let typeParameters: readonly Parsed.TypeParameter[] | undefined;
    if (this.#at("Less")) typeParameters = this.#parseTypeParameters();
    const headSpan = spanFrom(funToken.span, this.#previous().span);

    // Head-export sugar is binned (Modules §4.1, Functions §7.3): the marker
    // belongs on the line that names what crosses. Below module level the
    // per-member advice would be wrong twice over — an inner block's members
    // take no marker either — so that seat takes §4.1's own refusal instead.
    if (exportToken !== undefined) {
      this.#errorAt(
        exportToken.span,
        moduleItems ? FUN_BLOCK_HEAD_EXPORT : EXPORT_BELOW_MODULE_LEVEL,
      );
    }
    // Doc Comments §4.2: the head introduces no name, so a block before it
    // documents nothing and is refused rather than swallowed.
    this.#docs.refuse(docStart, FUN_BLOCK_HEAD_DOC);

    this.#funBlockId += 1;
    const head: Parsed.FunBlockHead = {
      id: this.#funBlockId,
      ...(typeParameters === undefined ? {} : { typeParameters }),
      span: headSpan,
    };

    if (!this.#at("VOpen")) {
      this.#errorAt(headSpan, EMPTY_FUN_BLOCK);
      return [];
    }
    this.#advance();

    const members: Parsed.Item[] = [];
    const enclosingItemStart = this.#itemStart;
    this.#skipSeparators();
    while (!this.#at("VClose") && !this.#at("Eof")) {
      const start = this.#current().span.start.offset;
      this.#itemStart = this.#index;
      const member = this.#parseFunMember(head, moduleItems);
      this.#itemStart = enclosingItemStart;
      this.#documentItem(start, member);
      members.push(member);

      if (this.#at("Catch")) {
        this.#reportUnattachedCatch();
        continue;
      }
      if (this.#at("VSep") || this.#at("Semicolon")) {
        this.#skipSeparators();
      } else if (!this.#at("VClose") && !this.#at("Eof")) {
        this.#error("expected a newline or `;` between block items");
        this.#synchronize(itemEnds);
        this.#skipSeparators();
      }
    }
    this.#itemStart = enclosingItemStart;
    this.#expect("VClose", "expected the `fun` block to close");
    if (members.length === 0) this.#errorAt(headSpan, EMPTY_FUN_BLOCK);
    return members;
  }

  /**
   * One member line: `[export] name(params)[: T] = body` (Functions §7.3).
   *
   * No `fun` repetition and no `name = lambda` line — the member grammar is the
   * fused spelling's, minus the binder list §3.3 refuses.
   */
  #parseFunMember(
    head: Parsed.FunBlockHead,
    moduleItems: boolean,
  ): Parsed.Item {
    // The member's own left margin, marker included: what a doc block attaches
    // to, and what the item's span runs from.
    const itemStart = this.#current().span;
    let exported = false;
    if (this.#at("Export")) {
      const exportToken = this.#advance();
      // Modules §4.1: the marker is module-level only, and an inner block's
      // member is below module level like any function-body binding.
      if (moduleItems) exported = true;
      else this.#errorAt(exportToken.span, EXPORT_BELOW_MODULE_LEVEL);
    }
    if (this.#at("Fun")) {
      const repeated = this.#advance();
      this.#errorAt(
        repeated.span,
        "a `fun` block's members repeat no `fun`; write the header alone: " +
          "`name(params) = …`",
      );
    }
    const nameToken = this.#takeName(
      "NonUpperName",
      "a `fun` block's members are function headers; write `name(params) = …`",
    );
    if (nameToken === undefined) {
      this.#synchronize(itemEnds);
      return { kind: "ErrorItem", span: spanFrom(itemStart, this.#previous().span) };
    }
    return this.#parseFunDefinition(nameToken, exported, itemStart, head);
  }

  #parseItem(moduleItems: boolean): Parsed.Item {
    if (!moduleItems && (this.#atModuleHeader() || this.#atModuleCloser())) {
      // Modules §2.2's last bullet: the head words mark a module at a file's
      // top level, and this seat is below one.
      const start = this.#current().span;
      this.#parseModuleMarker(0);
      this.#errorAt(
        start,
        "`module` and `end module` mark a module at a file's top level; " +
          "a module cannot be declared or closed inside a block",
      );
      return { kind: "ErrorItem", span: spanFrom(start, this.#previous().span) };
    }
    if (this.#at("Extern")) {
      if (!moduleItems) {
        const start = this.#advance();
        this.#errorAt(start.span, "foreign declarations are made at module level");
        this.#synchronize(itemEnds);
        return { kind: "ErrorItem", span: spanFrom(start.span, this.#previous().span) };
      }
      return this.#parseExtern();
    }
    if (this.#at("Import")) {
      if (!moduleItems) {
        const start = this.#advance();
        this.#errorAt(start.span, "imports are declared at module level");
        this.#synchronize(itemEnds);
        return { kind: "ErrorItem", span: spanFrom(start.span, this.#previous().span) };
      }
      return this.#parseImport();
    }
    if (this.#at("Constraint")) {
      if (!moduleItems) {
        const start = this.#advance();
        this.#errorAt(start.span, "constraints are declared at module level");
        this.#synchronize(itemEnds);
        return { kind: "ErrorItem", span: spanFrom(start.span, this.#previous().span) };
      }
      return this.#parseConstraint();
    }
    if (this.#at("Honor")) {
      if (!moduleItems) {
        const start = this.#advance();
        this.#errorAt(start.span, "instances are declared at module level");
        this.#synchronize(itemEnds);
        return { kind: "ErrorItem", span: spanFrom(start.span, this.#previous().span) };
      }
      return this.#parseHonor();
    }
    if (this.#atPatternHead()) {
      if (!moduleItems) {
        const start = this.#advance();
        this.#errorAt(start.span, "declarations live at module level");
        this.#synchronize(itemEnds);
        return { kind: "ErrorItem", span: spanFrom(start.span, this.#previous().span) };
      }
      return this.#parsePatternDeclaration(false);
    }
    if (this.#at("Export")) {
      const exportToken = this.#advance();
      if (!moduleItems) {
        // Modules §4.1/§10's row (#700): one wording for every seat below
        // module level — a function-body binding and an inner block's member.
        this.#errorAt(exportToken.span, EXPORT_BELOW_MODULE_LEVEL);
        this.#synchronize(itemEnds);
        return {
          kind: "ErrorItem",
          span: spanFrom(exportToken.span, this.#previous().span),
        };
      }
      // Admitted only to be refused (#590). The head has one visibility slot
      // with three values (Modules §4), so `export opaque` writes two of them
      // into it; the word is read here so the refusal below can carry the
      // author's own line rather than let it fall out of the item grammar.
      const opaqueToken = this.#atContextual("opaque") ? this.#advance() : undefined;
      // `honor` is admitted here only to be refused with Modules §4.1's own
      // wording. Left out of the list, it would fall to the generic "must be
      // followed by a declaration" — which is false, and unhelpful precisely
      // where the author believed instances were an export surface.
      if (this.#at("Honor")) {
        this.#errorAt(
          exportToken.span,
          "an instance is never exported; `export` does not apply",
        );
        this.#synchronize(itemEnds);
        return {
          kind: "ErrorItem",
          span: spanFrom(exportToken.span, this.#previous().span),
        };
      }
      // Admitted here only to be refused in the form's own words (Constraints
      // §4.7: "no `export` modifier, and none admitted"), exactly as `honor` is
      // just above. The generic "must be followed by a declaration" would be
      // false precisely where the author believed a door was an export surface
      // — which, before #546, it was.
      if (this.#atWidensHead()) {
        this.#errorAt(
          exportToken.span,
          "a `widens` declaration is qualifiable, not a bare export; `export` does not apply",
        );
        this.#synchronize(itemEnds);
        return {
          kind: "ErrorItem",
          span: spanFrom(exportToken.span, this.#previous().span),
        };
      }
      if (
        !opensVisibleDeclaration.has(this.#current().kind) && !this.#atPatternHead() &&
        !this.#atUnionHead() && !this.#atFaultHead() && !this.#atExternEnumHead()
      ) {
        this.#errorAt(
          exportToken.span,
          "`export` must be followed by a declaration",
        );
        this.#synchronize(itemEnds);
        return {
          kind: "ErrorItem",
          span: spanFrom(exportToken.span, this.#previous().span),
        };
      }
      const opaque = opaqueToken !== undefined && this.#atOpaqueSubject();
      if (opaqueToken !== undefined) {
        if (opaque) this.#refuseExportOpaque(exportToken, opaqueToken);
        else this.#refuseOpaqueSubject(opaqueToken.span);
      }
      return this.#parseVisibleDeclaration(exportToken.span, opaque);
    }
    // The `opaque` head (Modules §4.2, #590): one word filling the visibility
    // slot by itself, recognized by `union`'s contextual mechanism.
    if (this.#atOpaqueHead()) {
      const opaqueToken = this.#advance();
      if (!moduleItems) {
        this.#errorAt(opaqueToken.span, "`opaque` is only allowed at module top level");
        this.#synchronize(itemEnds);
        return {
          kind: "ErrorItem",
          span: spanFrom(opaqueToken.span, this.#previous().span),
        };
      }
      const opaque = this.#atOpaqueSubject();
      if (!opaque) this.#refuseOpaqueSubject(opaqueToken.span);
      // **A refused word claims nothing** (Modules §4.2), so a refused slot
      // recovers to the slot's neutral value rather than to its other written
      // one. The argument rests on the refusal alone and not on what the repair
      // would produce, which differs by seat and is sometimes an export: the
      // `type` redirect asks for a `record` or single-constructor `union`, and
      // `opaque record` crosses.
      //
      // Recovering as exported would invent a crossing the author never wrote,
      // and the invention is not inert: the phantom export draws the
      // signature-completeness errors an export owes — advice about a promise
      // that was never made — and resolves from an importing module. The
      // `export` head above keeps the default, because there the crossing *is*
      // written and only `opaque` is refused.
      return this.#parseVisibleDeclaration(opaqueToken.span, opaque, opaque);
    }
    if (this.#at("Type")) {
      if (!moduleItems) {
        const start = this.#advance();
        this.#errorAt(start.span, "type aliases are declared at module level");
        this.#synchronize(itemEnds);
        return { kind: "ErrorItem", span: spanFrom(start.span, this.#previous().span) };
      }
      return this.#parseTypeAlias(false);
    }
    if (this.#at("Let")) {
      if (
        // No `True`/`False` here (#147): those token kinds are the *lowercase*
        // reserved words, which used to open a literal pattern and no longer
        // open anything. Routing them to the pattern binding would answer
        // `let true = 1` with the value-position redirect ("write `True`"),
        // which is wrong advice in a binder — `let True = ...` is a refutable
        // constructor pattern and errors again. Falling through to the ordinary
        // binding path gets the plain reserved-name message the spec requires
        // (Lexer §10). The constructors themselves are `UpperName`s, already
        // listed.
        //
        // `LeftBracket` opens the vector pattern (Collections Part 3 §3.1).
        // `let` is one of Pattern Matching §1's five positions, and the vector
        // pattern is "one form in the single pattern grammar … subject to every
        // existing rule" (Collections Part 3 §3) — so the opener list carries it
        // like `(` and `{`. §3.4 spells out both verdicts this reaches:
        // `let [...all] = xs` is legal, `let [x, ...rest] = xs` draws §5.3's
        // gate. There is no vector *expression* an ordinary `let` binder could
        // want here: a binder is a name or a pattern, never `[`.
        ["LeftParen", "LeftBrace", "LeftBracket", "UpperName", "Wildcard"]
          .includes(this.#peek(1).kind) ||
        // A `fault` pattern is no binder either (Exceptions §5.2), nor is
        // `fault` before a constructor: routed to the pattern reader, which
        // answers each with its own sentence. (`let fault(x) = …` stays the
        // function binding it is.)
        this.#atFaultPattern(1) || (this.#atFaultSlip(1) && this.#peek(2).kind === "UpperName") ||
        // A fraction pattern, `let n // d = r` (Pattern Matching §2.10): its
        // top may be a name or a literal, signed or not.
        this.#fractionHeadAt(this.#index + 1)
      ) {
        return this.#parsePatternBinding();
      }
      return this.#parseBinding("Let", false);
    }
    if (this.#at("Fun")) {
      return this.#parseBinding("Fun", false);
    }
    if (this.#at("Var")) {
      return this.#parseVar();
    }
    if (this.#atUnionHead()) {
      if (!moduleItems) {
        const start = this.#advance();
        this.#errorAt(start.span, "`union` is only allowed at module top level");
        this.#synchronize(itemEnds);
        return { kind: "ErrorItem", span: spanFrom(start.span, this.#previous().span) };
      }
      return this.#parseUnion(false, undefined, false);
    }
    if (this.#atWidensHead()) {
      if (!moduleItems) {
        const start = this.#advance();
        this.#errorAt(start.span, "`widens` declarations are made at module level");
        this.#synchronize(itemEnds);
        return { kind: "ErrorItem", span: spanFrom(start.span, this.#previous().span) };
      }
      return this.#parseWidens();
    }
    if (this.#at("Record")) {
      if (!moduleItems) {
        const start = this.#advance();
        this.#errorAt(start.span, "`record` is only allowed at module top level");
        this.#synchronize(itemEnds);
        return { kind: "ErrorItem", span: spanFrom(start.span, this.#previous().span) };
      }
      return this.#parseRecordDeclaration(false, undefined, false);
    }
    if (this.#at("Exception") || this.#atFaultHead()) {
      if (!moduleItems) {
        const start = this.#advance();
        this.#errorAt(start.span, "exceptions and faults are declared at module level");
        this.#synchronize(itemEnds);
        return { kind: "ErrorItem", span: spanFrom(start.span, this.#previous().span) };
      }
      return this.#parseException(false);
    }
    const expression = this.#parseExpression();
    return { kind: "ExprItem", expression, span: expression.span };
  }

  /**
   * The declaration standing under a filled visibility slot, read once for both
   * spellings that fill one (Modules §4, #590).
   *
   * `export` and `opaque` are two values of the same slot, not a keyword and a
   * modifier, so the declaration below them is the same grammar either way and
   * is parsed in one place. Only what the head *claims* differs, and both claims
   * are settled by the time this is called: whether the thing crosses, and
   * whether its representation stays home.
   *
   * `exported` defaults to true because that is what both *written* heads claim
   * — `opaque` crosses the type name (§4.2), which is the whole of #590 — and it
   * is a parameter rather than a constant because a **refused** head claims
   * neither, and recovery must not put a word in the author's mouth.
   *
   * The caller has checked that a declaration is actually here; the trailing
   * `Fun` is the last of the seven and needs no test of its own.
   */
  #parseVisibleDeclaration(
    itemStart: Source.Span,
    opaque: boolean,
    exported = true,
  ): Parsed.Item {
    if (this.#at("Constraint")) return this.#parseConstraint(exported, itemStart);
    if (this.#atPatternHead()) return this.#parsePatternDeclaration(exported, itemStart);
    if (this.#at("Type")) return this.#parseTypeAlias(exported, itemStart);
    if (this.#atExternEnumHead()) {
      // `export extern enum T = …` (Foreign Enums §2.3): `export` is the
      // ordinary declaration prefix here, not the block's per-declaration one,
      // because the head stands alone and is a declaration of this module.
      const externToken = this.#advance();
      return this.#parseExternEnum(externToken.span, exported, itemStart);
    }
    if (this.#atUnionHead()) return this.#parseUnion(exported, itemStart, opaque);
    if (this.#at("Record")) return this.#parseRecordDeclaration(exported, itemStart, opaque);
    if (this.#at("Exception") || this.#atFaultHead()) return this.#parseException(exported, itemStart);
    return this.#at("Let")
      ? this.#parseBinding("Let", exported, itemStart)
      : this.#parseBinding("Fun", exported, itemStart);
  }

  /** Whether a lawful subject for `opaque` — a `record` or a `union` — is here. */
  #atOpaqueSubject(): boolean {
    return this.#atUnionHead() || this.#at("Record");
  }

  /**
   * `export opaque`, the pre-#590 spelling, refused under the Rewrite Rule
   * (Modules §4.2, §10; Declarations Preamble §1.1).
   *
   * Opacity of a private thing is vacuous, so `opaque` already claims the
   * crossing and the second word could never assert anything the first did not.
   * The rewrite is therefore mechanical and required, and it is the `import * as`
   * division of labour again: the message shows the spec's exemplar — chosen by
   * the introducer the author actually wrote, so a union head is told to write a
   * union — while the fix-it edits the author's own two head words down to one,
   * leaving name, parameters and body exactly as typed.
   *
   * The edit spans the pair *and the gap between them*, which is what `* as`
   * does and is why the two spellings read alike. The gap is whitespace in every
   * line anyone writes, but it is not whitespace by construction: a comment may
   * stand there — `export {- why -} opaque record` — and applying the fix would
   * take it with the word. Narrowing to two edits would keep it, at the cost of
   * spending trivia spans this pass does not otherwise carry, on an input no
   * corpus has produced. Recorded rather than repaired, so the trade is visible
   * if one ever does.
   *
   * Reporting does not stop the parse. The declaration below is read as the
   * `opaque` head it was meant to be, so one stale spelling costs one diagnostic
   * and the module still resolves — which is also what keeps a whole file of the
   * old spelling from cascading during a migration.
   */
  #refuseExportOpaque(exportToken: LaidOut.Token, opaqueToken: LaidOut.Token): void {
    const span = spanFrom(exportToken.span, opaqueToken.span);
    const exemplar = this.#at("Record")
      ? "opaque record Point = …"
      : "opaque union Handle = …";
    this.#diagnostics.add({
      severity: "error",
      message: `\`opaque\` already exports the type name; write \`${exemplar}\``,
      primary: span,
      fixes: [{ message: "write `opaque`", edits: [{ span, replacement: "opaque" }] }],
    });
  }

  /**
   * `opaque` on something that is not a `record` or a `union` (Modules §4.2,
   * §10). The caret is on the word that does not apply, not on the head it was
   * written beside, so the same sentence serves the `opaque` head and the
   * refused `export opaque` pair alike.
   *
   * `type` gets its own redirect rather than the general refusal: an alias is
   * transparent by definition, so the author wanting a hidden representation
   * needs a different *declaration*, and naming which one is the Declarations
   * Preamble §4 redirect family's whole job.
   */
  #refuseOpaqueSubject(span: Source.Span): void {
    this.#errorAt(
      span,
      this.#at("Type")
        ? "aliases are transparent; make it a `record` or single-constructor `union`"
        : "`opaque` applies to `record` and `union` declarations",
    );
  }

  /**
   * `import Geometry`, `import Render.Geometry as Geo` — the one binding form
   * (Modules §3.1, #762, #829).
   *
   * An `import` names a module and binds it, and nothing smaller, so the
   * grammar is a module name and an optional alias, and there is no path.
   * Five heads a reader's muscle memory produces reach here and are refused
   * under the Rewrite Rule (Declarations Preamble §1.1), each naming the
   * module form: the **path form** `import Geometry as Geo`, which is
   * Hexagon's own v1 head (§9.14); JavaScript's named list and its namespace
   * glob; the earlier spelling `import module` (#565); and the effect import
   * `import "./telemetry"` (§3.3). The alias's mandatory uppercase start is
   * the sixth refusal.
   *
   * Recovery differs by what the head wrote, and the difference is the one
   * this parser makes everywhere: a head from which a module name is
   * derivable recovers as the import it was reaching for — one diagnostic,
   * and the module still resolves once the file it named declares that name,
   * which is what keeps a whole file of a stale spelling from cascading
   * during a migration — while a head that names none has nothing to bind and
   * recovers as an `ErrorItem`.
   */
  #parseImport(): Parsed.ImportItem | Parsed.ErrorItem {
    const start = this.#advance();
    if (this.#at("String")) {
      const specifier = this.#parseImportSpecifier();
      const span = spanFrom(start.span, specifier.span);
      this.#errorAt(
        span,
        "Hexagon has no effect import; a module is imported for its names — " +
          `\`import ${derivedModuleName(specifier.value)}\`` +
          " — or run as a root",
      );
      return { kind: "ErrorItem", span };
    }
    if (this.#at("LeftBrace")) return this.#refuseNamedList(start);
    if (this.#at("Star")) return this.#refuseStaleHead(start, this.#refuseJavaScriptNamespaceHead());
    if (this.#atContextual("module")) {
      // Modules §3.1 / Lexer §4.2: the word is gone from the grammar with the
      // head that carried it, so `module` is an ordinary name everywhere and
      // is recognised here only to redirect. Recognition is unconditional
      // rather than gated on a name ahead, because the position admits no
      // term at all.
      return this.#refuseStaleHead(start, this.#advance().span);
    }
    if (!this.#atName()) {
      // Nothing that could be a name at all: the slot, with no head to read.
      return this.#refuseModuleNameCasing(start, undefined, undefined);
    }
    if (this.#at("NonUpperName") && this.#peekContextual(1, "from")) {
      // A non-uppercase head is a module name that is not one (§2.1). The
      // path form is the likelier fault when `from` follows, so it leads.
      return this.#refuseStaleHead(start, undefined);
    }
    // The whole dotted name is read before its case is judged, miscased
    // segments included: `import Render.geometry` is one name with one wrong
    // segment (§2.3), and stopping at the dot would spend the rest of the line
    // on a second, unrelated report.
    const module = this.#parseModuleNameReference();
    if (this.#atContextual("from") && this.#peek(1).kind === "String") {
      // The path form, `import Geometry as Geo` — v1's own head, with
      // an uppercase alias standing where the module name now stands.
      return this.#refusePathForm(start, module);
    }
    let aliasToken: Lexed.NameToken | undefined;
    if (this.#atContextual("as")) {
      this.#advance();
      if (this.#atName()) {
        aliasToken = this.#advance() as Lexed.NameToken;
      } else {
        this.#error("expected a module alias after `as`");
      }
    }
    if (!uppercaseStartName(module)) {
      // §3.1: one report and one rewrite correcting both seats — the alias's
      // own rule never fires beside this one, since the rewrite this prints
      // already spells the alias the way that rule would.
      return this.#refuseModuleNameCasing(start, module, aliasToken);
    }
    let alias: Parsed.Name = module.segments.at(-1)!;
    if (aliasToken !== undefined) {
      alias = parsedName(aliasToken);
      if (aliasToken.kind !== "UpperName") this.#refuseAliasSeat(module, alias);
    }
    return {
      kind: "Import",
      module,
      alias,
      span: spanFrom(start.span, this.#previous().span),
    };
  }

  /**
   * A written module name — one uppercase-start segment, or several joined by
   * `.` (Modules §2.1). The dotted name is **one** name: its segments are not
   * modules and bind nothing (§2.3).
   *
   * A **miscased** segment is read here rather than refused here: both seats
   * that write a module name — the import head (§3.1) and the header (§2.1) —
   * judge the case of the whole name they got, and each has its own rewrite to
   * print. Reading `Render.geometry` as `Render` and leaving `.geometry` to the
   * item grammar would cost the seat its rewrite and the reader a second,
   * unrelated report.
   */
  #parseModuleNameReference(): Parsed.ModuleName {
    const segments: Parsed.Name[] = [parsedName(this.#advance() as Lexed.NameToken)];
    while (this.#at("Dot") && this.#peekIsName(1)) {
      this.#advance();
      segments.push(parsedName(this.#advance() as Lexed.NameToken));
    }
    return {
      text: segments.map(({ text }) => text).join("."),
      segments,
      span: spanFrom(segments[0]!.span, segments.at(-1)!.span),
      declared: true,
    };
  }

  /**
   * The rewrite one refused head prints: `import Geometry`, or
   * `import Geometry as Geo` where the alias differs from the name (§3.1).
   *
   * "Differs" is measured against the **default alias** — the name's last
   * segment (§3.1) — so a rewrite never writes the `as` clause the source
   * would bind anyway: `import Render.Geometry as Geometry` prints as
   * `import Render.Geometry`, which is the rule `moduleImportLine` keeps for
   * every other tier's line.
   */
  #importRewrite(name: string, alias: string | undefined): string {
    return alias === undefined || alias === name.split(".").at(-1)
      ? `import ${name}`
      : `import ${name} as ${alias}`;
  }

  /**
   * The namespace glob and the `import module` head, and the path form written
   * with a lowercase alias: each spends its own tokens, then an alias, `from`,
   * and a specifier the rewrite is derived from (Modules §3.1, §10).
   *
   * `staleSpan` is the head's own tokens where it wrote some, and `undefined`
   * where the fault is the path alone.
   */
  #refuseStaleHead(
    start: LaidOut.Token,
    staleSpan: Source.Span | undefined,
  ): Parsed.ImportItem | Parsed.ErrorItem {
    // The alias seat is empty where `from` stands in it — `import module from
    // "./x"` wrote no alias — and reading the word as one would spend the
    // token the specifier clause needs and draw a second report for a head
    // §13(n) pins with one.
    //
    // The whole **dotted** spelling is read where one stands there, for the
    // reason the head's own name is (`#parseModuleNameReference`): stopping at
    // the dot leaves `.Geometry` to the item grammar, and `import * as
    // Render.Geometry from "./x"` drew four reports where §13(n) pins one.
    const written = this.#atName() && !(this.#atContextual("from") && this.#peek(1).kind === "String")
      ? this.#parseModuleNameReference()
      : undefined;
    this.#expectContextual("from", "expected `from` before the module path");
    const specifier = this.#parseImportSpecifier();
    const span = spanFrom(start.span, specifier.span);
    const name = derivedModuleName(specifier.value);
    // The written alias reduced to one an alias may be, and kept only where it
    // differs from the derived name (§3.1 — "kept where it differs from that
    // name, dropped where it does not"): `rewriteAlias`.
    const alias = rewriteAlias(written);
    this.#diagnostics.add({
      severity: "error",
      message: `Hexagon imports name modules: write \`${this.#importRewrite(name, alias)}\``,
      primary: staleSpan ?? span,
      fixes: name === MODULE_NAME_SLOT ? [] : [{
        message: `write \`${this.#importRewrite(name, alias)}\``,
        edits: [{ span, replacement: this.#importRewrite(name, alias) }],
      }],
    });
    if (name === MODULE_NAME_SLOT) return { kind: "ErrorItem", span };
    return {
      kind: "Import",
      module: derivedModuleNameReference(name, span),
      alias: {
        text: alias ?? name,
        startClass: "upper",
        span: written?.span ?? span,
      },
      span,
    };
  }

  /**
   * The path form with an uppercase head, `import Geometry as Geo` —
   * v1's own head (Modules §9.14), refused with the rewrite (§3.1, §13(n)).
   */
  #refusePathForm(
    start: LaidOut.Token,
    written: Parsed.ModuleName,
  ): Parsed.ImportItem | Parsed.ErrorItem {
    this.#advance();
    const specifier = this.#parseImportSpecifier();
    const span = spanFrom(start.span, specifier.span);
    const name = derivedModuleName(specifier.value);
    // The written spelling reduced to an alias (`rewriteAlias`), so the message
    // and the recovery say one thing and the line offered is a line: a
    // half-migrated `import Render.Geometry from "./geometry"` is offered
    // `import Geometry`, never `import Geometry as Render.Geometry`.
    const alias = rewriteAlias(written);
    const rewrite = this.#importRewrite(name, alias);
    this.#diagnostics.add({
      severity: "error",
      message: `Hexagon imports name modules: write \`${rewrite}\``,
      primary: span,
      fixes: name === MODULE_NAME_SLOT
        ? []
        : [{ message: `write \`${rewrite}\``, edits: [{ span, replacement: rewrite }] }],
    });
    if (name === MODULE_NAME_SLOT) return { kind: "ErrorItem", span };
    return {
      kind: "Import",
      module: derivedModuleNameReference(name, span),
      alias: { text: alias ?? name, startClass: "upper", span: written.span },
      span,
    };
  }

  /**
   * `import geometry` — a module name is uppercase-start (Modules §2.1, §3.1,
   * §10), refused at the head before any resolution.
   *
   * The whole head is read before anything is reported, because all three of
   * its parts govern the rewrite. A **dotted** spelling is one name (§2.3), so
   * every segment is upper-cased at its start and the dots are kept —
   * `render.geometry` → `Render.Geometry`, never the basename joiner the
   * *specifier* derivation uses (§2.1), which would answer `RenderGeometry`
   * and name a module the program has not got. The **alias** the author wrote
   * is kept: it is the importer's own choice, and a rewrite that dropped it
   * would change what the file binds. And where upper-casing yields no
   * uppercase-start identifier — `import 用户`, `import _x`, where the
   * operation is a no-op — the message names the slot, `import <Name>`, and
   * carries no applied edit, exactly as the specifier derivation does.
   *
   * A head tripping this rule *and* the alias rule (`import geometry as geo`)
   * draws **one** report whose rewrite corrects both seats, "write `import
   * Geometry as Geo`" (§3.1): two reports for one line would each name a
   * repair that leaves the other fault standing, and the applied edit here
   * spans both seats so the message and the edit say the same thing.
   */
  #refuseModuleNameCasing(
    start: LaidOut.Token,
    module: Parsed.ModuleName | undefined,
    aliasToken: Lexed.NameToken | undefined,
  ): Parsed.ErrorItem {
    const capitalised = module === undefined
      ? undefined
      : capitalisedModuleName(module.segments);
    const alias = aliasToken === undefined
      ? undefined
      : aliasToken.text.charAt(0).toUpperCase() + aliasToken.text.slice(1);
    const rewrite = this.#importRewrite(capitalised ?? MODULE_NAME_SLOT, alias);
    const span = spanFrom(start.span, this.#previous().span);
    this.#diagnostics.add({
      severity: "error",
      message: `a module name is uppercase-start; write \`${rewrite}\``,
      primary: span,
      ...(capitalised === undefined || module === undefined ? {} : {
        fixes: [{
          message: `write \`${rewrite}\``,
          // Both seats in one edit: the redundant-alias rule can drop the
          // whole `as` clause (`import geometry as Geometry`), which no edit
          // confined to the name's own span could do.
          edits: [{
            span: spanFrom(module.span, aliasToken?.span ?? module.span),
            replacement: rewrite.slice("import ".length),
          }],
        }],
      }),
    });
    // §5.1: the seats below this head carry no edit of their own, because this
    // rewrite already offers the line they would write. Recorded under the
    // alias the rewrite *binds*, which is what a use below spells.
    if (capitalised !== undefined) {
      this.#refusedImportAliases.push({
        alias: alias ?? capitalised.split(".").at(-1)!,
        span,
      });
    }
    this.#synchronize(itemEnds);
    return { kind: "ErrorItem", span };
  }

  /**
   * `module geometry` at the head of a top-level item — the same rule at the
   * **header** seat (Modules §2.1, §10). No header by the contextual-word rule
   * and no lawful item either, since Hexagon has no juxtaposition, so the seat
   * is claimed for the refusal.
   *
   * Answers the name the reading recovers under: the rewrite's own spelling,
   * so the rest of the file is read under `Geometry` and §2.2's rules — the
   * closer's naming, a second header, a duplicate name — apply to it as at any
   * header, each with its own report and fixit at its own seat. Nothing is
   * suppressed: a file whose header is miscased is a file with a header, so no
   * headerless report follows, and everything else stands on its own fault.
   *
   * Where upper-casing is a no-op the message names the slot and the written
   * spelling is what recovers: there is no other spelling to read the file
   * under, and the reports below it are better keyed to the name on the page
   * than to `<Name>`.
   *
   * Answers whether an **edit** was published beside the message, which is the
   * fact §2.2's header move stands down at (`ModuleMarker.rewritten`): the
   * two repairs overlap only where this seat has one to overlap with.
   */
  #refuseHeaderNameCasing(
    start: LaidOut.Token,
    written: Parsed.ModuleName,
  ): { readonly name: Parsed.ModuleName; readonly rewritten: boolean } {
    const capitalised = capitalisedModuleName(written.segments);
    const rewrite = `module ${capitalised ?? MODULE_NAME_SLOT}`;
    this.#diagnostics.add({
      severity: "error",
      message: `a module name is uppercase-start; write \`${rewrite}\``,
      primary: spanFrom(start.span, written.span),
      ...(capitalised === undefined ? {} : {
        fixes: [{
          message: `write \`${rewrite}\``,
          edits: [{ span: written.span, replacement: capitalised }],
        }],
      }),
    });
    if (capitalised === undefined) return { name: written, rewritten: false };
    const segments = written.segments.map((segment) => ({
      text: segment.text.charAt(0).toUpperCase() + segment.text.slice(1),
      startClass: "upper" as const,
      span: segment.span,
    }));
    return {
      name: { text: capitalised, segments, span: written.span, declared: true },
      rewritten: true,
    };
  }

  /**
   * JavaScript's named list, refused under the Rewrite Rule with the module
   * form named (Modules §3.1, §10; #762, #829).
   *
   * The message names the first listed item and the module name derived from
   * the specifier's basename, which is the whole rewrite the author needs: the
   * one line they wrote becomes one line that works, and the item they named
   * becomes the qualified spelling that reaches it. The list binds nothing,
   * so the item recovers as an `ErrorItem` — there is no alias here to
   * recover a binding under, and minting the derived one would put a name in
   * scope that the source never wrote.
   */
  #refuseNamedList(start: LaidOut.Token): Parsed.ErrorItem {
    this.#advance();
    let first: string | undefined;
    while (!this.#at("RightBrace") && !this.#at("Eof")) {
      const token = this.#current();
      if (token.kind !== "NonUpperName" && token.kind !== "UpperName") break;
      this.#advance();
      first ??= token.text;
      if (this.#atContextual("as")) {
        this.#advance();
        if (this.#at("NonUpperName") || this.#at("UpperName")) this.#advance();
      }
      if (!this.#at("Comma")) break;
      this.#advance();
    }
    if (this.#at("RightBrace")) this.#advance();
    if (this.#atContextual("from")) this.#advance();
    const specifier = this.#at("String") ? this.#parseImportSpecifier() : undefined;
    const span = spanFrom(start.span, this.#previous().span);
    const name = derivedModuleName(specifier?.value ?? "");
    this.#diagnostics.add({
      severity: "error",
      message: `Hexagon imports name modules: write \`import ${name}\`` +
        (first === undefined ? "" : ` and reach \`${first}\` as \`${name}.${first}\``),
      primary: span,
    });
    return { kind: "ErrorItem", span };
  }

  /**
   * A non-uppercase-start alias (Modules §3.1, §10) — `import Geometry as geo`.
   * The rewrite upper-cases the word the author wrote, which is the one edit
   * the seat admits.
   *
   * Where upper-casing lands on the **default** alias — `import Geometry as
   * geometry` — the clause is redundant and the rewrite drops it, the rule
   * `moduleImportLine` keeps for every line a tier writes: the message and the
   * applied edit say the same thing, and neither writes `as Geometry` after
   * `import Geometry`.
   */
  #refuseAliasSeat(module: Parsed.ModuleName, alias: Parsed.Name): void {
    const derived = alias.text.charAt(0).toUpperCase() + alias.text.slice(1);
    const redundant = derived === module.text.split(".").at(-1);
    this.#diagnostics.add({
      severity: "error",
      message: "a module alias is uppercase-start; write " +
        `\`${this.#importRewrite(module.text, derived)}\``,
      primary: alias.span,
      fixes: [{
        message: redundant ? "drop the alias" : `write \`${derived}\``,
        edits: [
          redundant
            // The whole ` as geometry` clause, from the module name's end.
            ? {
              span: { fileId: alias.span.fileId, start: module.span.end, end: alias.span.end },
              replacement: "",
            }
            : { span: alias.span, replacement: derived },
        ],
      }],
    });
  }

  /**
   * JavaScript's namespace head, refused under the Rewrite Rule (Modules
   * §3.1, §10; #762). `*` no longer appears in the import grammar at all, so
   * the one place a JS author's muscle memory fires gets a redirect rather
   * than a bare "expected an alias".
   *
   * The span returned covers `* as` — the two tokens the head spends,
   * whitespace between them included — so the caller can report against it
   * once the rewrite is spellable: the message names the specifier, and the
   * specifier is three tokens further on. With no `as` to pair with there is
   * no two-token span and the star's own stands, the same restraint the
   * lexer's JavaScript-block-comment redirect shows when it finds no closer.
   */
  #refuseJavaScriptNamespaceHead(): Source.Span {
    const star = this.#advance();
    if (!this.#atContextual("as")) return star.span;
    const as = this.#advance();
    return spanFrom(star.span, as.span);
  }

  #parseExtern(): Parsed.Item {
    const start = this.#advance();
    if (this.#at("Import")) {
      this.#advance();
      const specifier = this.#parseImportSpecifier();
      return {
        kind: "ExternImport",
        specifier: specifier.value,
        span: spanFrom(start.span, specifier.span),
      };
    }
    if (this.#atContextual("enum")) {
      return this.#parseExternEnum(start.span, false, undefined);
    }
    if (!this.#atContextual("from")) {
      // Three continuations, since #773: the block's `from`, the module effect's
      // `import`, and the literal enum's `enum` — the FFI's one module-free
      // `extern` head (Part 4 §2.2). A bare `extern` opening an indented block
      // is not a fourth (Foreign Enums §2.4), and this is the sentence that says
      // so.
      this.#error("expected `from`, `import` or `enum` after `extern`");
      this.#synchronize(itemEnds);
      return { kind: "ErrorItem", span: spanFrom(start.span, this.#previous().span) };
    }
    this.#advance();
    const specifier = this.#parseImportSpecifier();
    // The intrinsic door reuses this grammar wholesale except for the deltas
    // `spec/intrinsics.md` §3.3–§3.4 state, which are keyed off the specifier
    // alone. Whether the module may *use* the door is the resolver's question
    // (§5.2's privilege gate); the shape of what it wrote is this pass's.
    const intrinsic = isIntrinsicScheme(specifier.value);
    this.#expect("VOpen", "expected an indented extern block");
    const declarations: Parsed.ExternDeclaration[] = [];
    this.#skipSeparators();
    while (!this.#at("VClose") && !this.#at("Eof")) {
      const declarationStart = this.#current().span.start.offset;
      const declaration = this.#parseExternDeclaration(intrinsic, specifier.value);
      // Every item form the block admits introduces a name, so every one is
      // documentable (§4.2). A form that failed to parse claims and drops its
      // block, like an `ErrorItem` does.
      if (declaration === undefined) this.#docs.discard(declarationStart);
      else if (declaration.kind === "ExternClassRows") {
        // FFI Part 5 §6.1: the class is its type row and its members' rows, flat
        // in the block (§8); the members' documentation attached as they parsed.
        declarations.push(declaration.header, ...declaration.members);
        this.#docs.attach(declarationStart, declaration.header.span, [declaration.header.localName.span]);
      } else if (declaration.kind === "Union") {
        // Foreign Enums §2.1's object-reading form is **hoisted out of the
        // block**: inside Hexagon it is an ordinary nominal union (§1, §4), and
        // the block's contribution to it — the specifier — is carried on
        // `foreign` instead. Every pass after this one therefore reads the very
        // declaration a module-scope `union` produces, with no block-nested
        // declaration form to teach the resolver's pre-passes, the type
        // registration, exhaustiveness, derivation or the editor services
        // about. `#parseFunBlock` is the precedent: one head, several items.
        this.#hoisted.push(declaration);
        this.#docs.attach(declarationStart, declaration.span, [declaration.name.span]);
      } else {
        declarations.push(declaration);
        this.#docs.attach(declarationStart, declaration.span, [declaration.localName.span]);
      }
      if (this.#at("VSep") || this.#at("Semicolon")) this.#skipSeparators();
      // Before the separator complaint, exactly as in `#parseItems`: layout
      // continued this `catch` after the declaration rather than separating it,
      // so "expected a newline" is a description of the wrong defect — and its
      // `#synchronize` would then swallow the clause's own block and the rest
      // of the file with it.
      else if (this.#at("Catch")) this.#reportUnattachedCatch();
      else if (!this.#at("VClose") && !this.#at("Eof")) {
        this.#error("expected a newline or `;` between extern declarations");
        this.#synchronize(new Set(["VSep", "VClose", "Eof"]));
        this.#skipSeparators();
      }
    }
    const closing = this.#expect("VClose", "expected the extern block to close");
    return {
      kind: "ExternBlock",
      specifier: specifier.value,
      declarations,
      span: spanFrom(start.span, closing?.span ?? declarations.at(-1)?.span ?? specifier.span),
    };
  }

  /**
   * One row of an `extern from` block.
   *
   * Answers a `UnionItem` for Foreign Enums §2.1's `enum` row, which the caller
   * hoists to module level: the row introduces an ordinary union and carries the
   * block's `specifier` on it rather than staying nested.
   */
  #parseExternDeclaration(
    intrinsic: boolean,
    specifier: string,
  ): Parsed.ExternDeclaration | Parsed.UnionItem | ExternClassRows | undefined {
    const start = this.#current();
    const exported = this.#at("Export");
    if (exported) this.#advance();
    const defaultBinding = this.#atContextual("default");
    if (defaultBinding) {
      // `default` names a foreign module's default export. There is no foreign
      // module behind the intrinsic door (§8.3 emits no import), so the modifier
      // has nothing to name — it falls under §3.3's `fun`-only admission.
      if (intrinsic) this.#errorAt(this.#current().span, intrinsicFormError("default"));
      this.#advance();
    }
    const kind = this.#current().kind;
    // Foreign Enums §2.1's `enum` row: contextual foreign-description
    // vocabulary like `class`, lexed as an ordinary `NonUpperName`.
    const foreignEnum = this.#atContextual("enum");
    // FFI Part 5's instance members — `method`, `get`, `set` (#982) — are read
    // below as callable rows on the `fun` path. `new` and `static` are refused.
    const member = RECEIVER_MEMBER_KEYWORDS.find((word) => this.#atContextual(word));
    const part5Class = this.#atContextual("class");
    // §3.3 admits two forms and no more: `fun`, and — since #927 — `type`, the
    // compiler-implemented type whose values only the block's `fun` rows
    // construct and inspect. Everything else is a hard error naming the ordinary
    // declaration it should have been.
    if (intrinsic && kind !== "Fun" && kind !== "Type") {
      const label = this.#current();
      this.#errorAt(label.span, intrinsicFormError(externDeclarationKeyword(label)));
      this.#synchronize(new Set(["VSep", "VClose", "Eof"]));
      return undefined;
    }
    // FFI Part 5 §11 (#982): `static` and `new` describe a foreign class's
    // constructor object, which only an `extern class` block names. At block
    // level there is no class for either to reach, whatever grammar follows.
    if (this.#atContextual("static") || this.#atContextual("new")) {
      const label = this.#current();
      this.#errorAt(
        label.span,
        label.kind === "NonUpperName" && label.text === "new"
          ? "`new` constructs a foreign class; declare it inside that class's `extern class` block"
          : "a `static` member targets the foreign class's constructor object; " +
            "declare it inside the `extern class` it belongs to",
      );
      this.#synchronize(new Set(["VSep", "VClose", "Eof"]));
      return undefined;
    }
    if (member !== undefined) {
      return this.#parseExternMember(member, start, exported, defaultBinding);
    }
    if (part5Class) return this.#parseExternClass(start, exported, defaultBinding);
    // Every word that is none of the forms above keeps the refusal below.
    if (kind !== "Fun" && kind !== "Let" && kind !== "Type" && !foreignEnum) {
      const label = this.#current();
      const text = label.kind === "NonUpperName" || label.kind === "UpperName"
        ? `extern \`${label.text}\` declarations belong to a later FFI slice`
        : "extern blocks contain `fun`, `let`, `type`, or `enum` declarations";
      this.#errorAt(label.span, text);
      this.#synchronize(new Set(["VSep", "VClose", "Eof"]));
      return undefined;
    }
    this.#advance();
    if ((kind === "Type" || foreignEnum) && defaultBinding) {
      this.#errorAt(start.span, "`default` applies to foreign functions and values, not types");
    }
    if (foreignEnum) return this.#parseForeignEnum(start.span, exported, specifier);
    const expected = kind === "Type" || !defaultBinding ? undefined : "NonUpperName";
    const nameIndex = this.#index;
    const nameToken = expected === undefined
      ? this.#takeAnyName("extern declarations require a name")
      : this.#takeName(expected, "default extern bindings require a non-uppercase-start local name");
    if (nameToken === undefined) {
      this.#synchronize(new Set(["VSep", "VClose", "Eof"]));
      return undefined;
    }
    const firstName = parsedName(nameToken);
    let foreignName: Parsed.Name | undefined = defaultBinding ? undefined : firstName;
    let localName = firstName;
    let aliased = false;
    if (this.#atContextual("as")) {
      const asToken = this.#advance();
      const aliasToken = this.#takeAnyName("expected a local name after `as`");
      if (defaultBinding) {
        this.#errorAt(
          asToken.span,
          "`as` aliases a foreign export name; a `default` binding has none — name the binding directly",
        );
      } else if (aliasToken !== undefined) {
        localName = parsedName(aliasToken);
        aliased = true;
      }
    }
    // FFI Part 4 §3.2, the reservation half. The foreign side of `as` is not a
    // Hexagon name seat, so a foreign export named `__foo` — a common JavaScript
    // internals convention — stays bindable and is exempted from the sweep. An
    // *unaliased* seat is both sides at once, and the repair is the one that
    // part names for every other illegal foreign spelling: an alias, never a
    // rename of the foreign name, which would bind a different export. (The
    // local side of `as` is an ordinary seat and takes the sweep's rename.)
    let reservedForeignSeat = false;
    if (!defaultBinding && firstName.text.startsWith("__")) {
      this.#reservedNameExemptions.add(nameIndex);
      if (!aliased) {
        reservedForeignSeat = true;
        const keyword = kind === "Type" ? "type" : kind === "Fun" ? "fun" : "let";
        const alias = firstName.text.replace(/^_+/, "");
        this.#errorAt(
          firstName.span,
          `foreign ${kind === "Type" ? "type" : "term"} \`${firstName.text}\` uses the reserved \`__\` ` +
            `prefix; bind it with an alias: \`${keyword} ${firstName.text} as ` +
            `${kind === "Type" ? upperInitial(alias) : lowerInitial(alias)}\``,
        );
      }
    }
    if (kind === "Type") {
      // One rewrite per seat: the reservation message above already names the
      // alias this would ask for a second time, with the same repair. *(#927.)*
      // Inside the reserved boundary the row's left side is an intrinsic **key**
      // rather than a foreign export name, so the noun follows the boundary —
      // calling a door row's key "foreign" names the one thing it is not.
      if (localName.startClass !== "upper" && !reservedForeignSeat) {
        const noun = intrinsic ? "intrinsic" : "foreign";
        this.#errorAt(
          localName.span,
          `${noun} type \`${foreignName?.text ?? localName.text}\` needs an uppercase-start local alias; write \`type ${foreignName?.text ?? localName.text} as T${localName.text}\``,
        );
      }
      // *(#927.)* A type row inside the reserved boundary may be parameterized:
      // §3.4's genericity grant covers it for the reason it covers a `fun` row
      // — the implementer is the compiler, which owns the representation of
      // every instantiation, so Part 4 §12.4's representation question does not
      // arise. The parameters are written in the *declaration* shape, a
      // parenthesised list like a record's head, because that is what they are
      // — `type buffer as Buffer(a)` declares `Buffer`'s arity. A foreign row
      // keeps Part 4 §12.4's refusal below, unchanged and for both bracket
      // shapes.
      let parameters: readonly Parsed.DeclaredTypeParameter[] | undefined;
      if (intrinsic && this.#at("Less")) {
        // The door's own wrong-bracket refusal (#927). Part 4 §12.4's
        // "generic extern declarations are not part of Hexagon v1" is **false**
        // here — §3.4 grants genericity inside the reserved boundary — so the
        // row gets one message of its own naming the shape it should have been
        // written in, and nothing about v1.
        //
        // The binders are **kept** as the row's parameters, which is what keeps
        // one typo to one report: a row whose arity was right in the wrong
        // brackets would otherwise draw the arity refusal as well, a second
        // complaint about a list the author did write.
        const brackets = this.#parseTypeParameters();
        parameters = brackets.map((binder) => ({ name: binder.name.text, span: binder.span }));
        this.#errorAt(
          this.#previous().span,
          "an intrinsic type declares its parameters in a declaration head; write " +
            `\`type ${foreignName?.text ?? localName.text} as ${localName.text}(${
              brackets.map(({ name }) => name.text).join(", ")
            })\``,
        );
      } else if (intrinsic && this.#at("LeftParen")) {
        parameters = this.#parseIntrinsicTypeParameters();
      }
      if (this.#at("LeftParen") || this.#at("Less")) {
        this.#errorAt(this.#current().span, "generic extern declarations are not part of Hexagon v1");
        this.#synchronize(new Set(["VSep", "VClose", "Eof"]));
      }
      return {
        kind: "ExternType",
        exported,
        default: false,
        ...(foreignName === undefined ? {} : { foreignName }),
        localName,
        ...(parameters === undefined ? {} : { parameters }),
        span: spanFrom(start.span, this.#previous().span),
      };
    }
    if (localName.startClass !== "non-upper") {
      const declaration = kind === "Fun" ? "fun" : "let";
      this.#errorAt(
        localName.span,
        `foreign term \`${foreignName?.text ?? localName.text}\` is not a legal Hexagon term name; bind it with an alias: \`${declaration} ${foreignName?.text ?? localName.text} as ${lowerInitial(localName.text)}\``,
      );
    }
    let typeParameters: readonly Parsed.TypeParameter[] | undefined;
    if (this.#at("Less")) {
      // Genericity is granted inside the reserved boundary only (§3.4): the
      // implementer here is the compiler, which owns the representation of every
      // instantiation, so Part 4 §12.4's representation question does not arise.
      //
      // The list used to be parsed for its scoping shape alone — the annotations
      // carry the variables, so an unbounded binder records nothing the checker
      // needs. #370 widened §3.4 to *constraint* brackets, and a bound is not
      // recoverable from an annotation, so the list is now recorded. Foreign
      // externs stay monomorphic and unconstrained: the refusal below is the one
      // that has always fired, and dropping the list on that path keeps a refused
      // declaration from carrying a bound into the scheme behind the diagnostic.
      if (!intrinsic) {
        this.#errorAt(this.#current().span, "generic extern declarations are not part of Hexagon v1");
        this.#parseTypeParameters();
      } else {
        typeParameters = this.#parseTypeParameters();
      }
    }
    if (kind === "Fun") {
      const {
        parameters,
        effect,
        arrowSpan,
        returnAnnotation,
      } = this.#parseExternSignature(localName);
      this.#rejectExternBody();
      return {
        kind: "ExternFun",
        exported,
        default: defaultBinding,
        ...(foreignName === undefined ? {} : { foreignName }),
        localName,
        ...(typeParameters === undefined || typeParameters.length === 0
          ? {}
          : { typeParameters }),
        parameters,
        ...(effect === undefined ? {} : { effect }),
        ...(arrowSpan === undefined ? {} : { arrowSpan }),
        returnAnnotation,
        span: spanFrom(start.span, returnAnnotation.span),
      };
    }
    // FFI Part 4 §13's first row, which *fires first*: a `let` carrying a
    // parameter list is a callable written with the value keyword, and the
    // rewrite it names already spells the arrow — so the colon row below is not
    // also reported, and neither is the value form's missing-`:` complaint when
    // the author reached for an arrow. The report waits for the annotation, so
    // the rewrite can quote the row the author actually wrote.
    const callableSeat = this.#at("LeftParen") ? this.#current().span : undefined;
    if (callableSeat !== undefined) {
      const rowParameters = this.#parseParameters().parameters;
      // An unclosed list has no spelling worth quoting: the source between the
      // parenthesis and wherever the parser stopped is not a parameter list, and
      // a rewrite that reproduced it would not be Hexagon.
      const parameterText = this.#previously("RightParen")
        ? this.#writtenText(callableSeat, this.#previous().span)
        : undefined;
      let letWritten: string | undefined;
      if (this.#arrowAt() !== undefined) {
        const token = this.#advance();
        letWritten = this.#writtenText(token.span, token.span);
      } else {
        this.#expect("Colon", "extern values require a type annotation");
      }
      const annotation = this.#parseTypeAnnotation(true) ?? invalidType(localName);
      // The row spells the `fun` and keeps whatever arrow its author already
      // wrote; where the author wrote `:`, the conservative `->!` (§4.5).
      const letArrow = letWritten ?? "->!";
      this.#errorAt(
        localName.span,
        "extern callable declarations use `fun` and write their effect arrow; write " +
          `\`fun ${localName.text}${parameterText ?? "(…)"} ${letArrow} ` +
          `${this.#writtenAnnotation(annotation) ?? "T"}\``,
      );
      this.#rejectExternBody();
      return {
        kind: "ExternLet",
        exported,
        default: defaultBinding,
        ...(foreignName === undefined ? {} : { foreignName }),
        localName,
        annotation,
        span: spanFrom(start.span, annotation.span),
      };
    }
    this.#expect("Colon", "extern values require a type annotation");
    const annotation = this.#parseTypeAnnotation(true) ?? invalidType(localName);
    if (annotation.kind === "Function") {
      // §13's second row. The rewrite is the callable the *type* describes, so
      // it spells that type's own arrow — never `->!`, which would overwrite a
      // colour the author already wrote — and names its parameters, which a
      // function type does not carry: `x`, `y`, … in order, the placeholders a
      // reader fills in.
      const written = this.#writtenAnnotation(annotation);
      const slots = annotation.parameters.map((parameter, at) =>
        `${PARAMETER_PLACEHOLDERS[at] ?? `x${at + 1}`}: ${
          this.#writtenAnnotation(parameter) ?? "T"
        }`
      );
      const result = this.#writtenAnnotation(annotation.result);
      const arrow = writtenArrowText(annotation.effect);
      this.#errorAt(
        annotation.span,
        "extern callable declarations use `fun`; " +
          (written === undefined ? "this binding's type" : `a binding of type \`${written}\``) +
          " is callable — write " +
          (result === undefined
            ? `\`fun ${localName.text}(…) ${arrow} T\``
            : `\`fun ${localName.text}(${slots.join(", ")}) ${arrow} ${result}\``),
      );
    }
    this.#rejectExternBody();
    return {
      kind: "ExternLet",
      exported,
      default: defaultBinding,
      ...(foreignName === undefined ? {} : { foreignName }),
      localName,
      annotation,
      span: spanFrom(start.span, annotation.span),
    };
  }

  /**
   * FFI Part 5's instance member rows (#982): `method`, `get`, `set`, standalone
   * in an `extern from` block. Each is a callable row of the `fun` shape — the
   * signature is read by `#parseExternSignature` — whose first parameter is the
   * JavaScript receiver; what the keyword adds is the calling convention the
   * emitter reproduces and the arity each convention fixes.
   */
  #parseExternMember(
    member: ReceiverMemberKeyword,
    start: LaidOut.Token,
    exported: boolean,
    defaultBinding: boolean,
    inClass?: ExternClassContext,
  ): Parsed.ExternFunDeclaration | undefined {
    if (defaultBinding) {
      // §11: `default` names a module's default export, and a member is a
      // property of a receiver, not an export. Read on as the member it is.
      this.#errorAt(
        start.span,
        "`default` selects a foreign module's default export, and a member is not an export; drop `default`" +
          (inClass === undefined ? "" : "; to make the class the default export, write `default class`"),
      );
    }
    const isStatic = inClass?.isStatic === true;
    this.#advance();
    // §2.4: the foreign side is a JavaScript property name, so the `_` token
    // stands there as the name it spells, and a hard keyword (`then`, `catch`,
    // `match`) arrives already a name — the member seat is one of Lexer §4.4's,
    // and a keyword-named member binds unaliased (#1014).
    const nameIndex = this.#index;
    const nameToken = this.#current();
    let foreignText: string;
    if (nameToken.kind === "NonUpperName" || nameToken.kind === "UpperName") {
      foreignText = nameToken.text;
    } else if (nameToken.kind === "Wildcard") {
      foreignText = "_";
    } else {
      this.#error(`an extern \`${member}\` names the foreign member it reaches; write its name after the keyword`);
      this.#synchronize(new Set(["VSep", "VClose", "Eof"]));
      return undefined;
    }
    this.#advance();
    const foreignName: Parsed.Name = {
      text: foreignText,
      startClass: nameToken.kind === "UpperName" ? "upper" : "non-upper",
      span: nameToken.span,
    };
    let localName = foreignName;
    let aliased = false;
    if (this.#atContextual("as")) {
      this.#advance();
      const aliasToken = this.#takeAnyName("expected a local name after `as`");
      if (aliasToken !== undefined) {
        localName = parsedName(aliasToken);
        aliased = true;
      }
    }
    if (foreignText.startsWith("__")) this.#reservedNameExemptions.add(nameIndex);
    if (!aliased && (nameToken.kind === "Wildcard" || foreignText === "true" || foreignText === "false")) {
      // The author chooses the alias, so no fixit applies one. `true`/`false`
      // never name a declaration (Lexer §4.1's redirect), though they name a
      // JavaScript property on the foreign side.
      this.#errorAt(
        nameToken.span,
        (nameToken.kind === "Wildcard"
          ? "`_` is a Hexagon wildcard and cannot name a binding"
          : `\`${foreignText}\` is reserved and cannot be used as a name`) +
          `; bind the member under an alias: \`${member} ${foreignText} as …\``,
      );
    } else if (!aliased && foreignText.startsWith("__")) {
      const alias = lowerInitial(foreignText.replace(/^_+/, ""));
      this.#errorAt(
        nameToken.span,
        `foreign member \`${foreignText}\` uses the reserved \`__\` prefix; bind it ` +
          `with an alias: \`${member} ${foreignText} as ${alias}\``,
      );
    } else if (localName.startClass !== "non-upper") {
      this.#errorAt(
        localName.span,
        `foreign member \`${foreignText}\` is not a legal Hexagon term name; bind it with an alias: ` +
          `\`${member} ${foreignText} as ${lowerInitial(localName.text)}\``,
      );
    }
    if (this.#at("Less")) {
      this.#errorAt(this.#current().span, "generic extern declarations are not part of Hexagon v1");
      this.#parseTypeParameters();
    }
    const signature = this.#parseExternSignature(localName, member);
    let { effect } = signature;
    const { parameters, arrowSpan, returnAnnotation } = signature;
    const head = `${isStatic ? "static " : ""}${member} ${foreignText}${
      aliased ? ` as ${localName.text}` : ""
    }`;
    const result = this.#writtenAnnotation(returnAnnotation) ?? "Result";
    if (isStatic) {
      // §6.3: a static member's receiver is the constructor object, fixed, so
      // the subject parameter is dropped; the property forms keep their arity.
      // Every callable row writes its parameter list, an empty one included
      // (Part 4 §4.1): there is no subject whose absence would say so.
      if (signature.missingParameterList) {
        this.#errorAt(
          localName.span,
          `a static member takes a parameter list, even an empty one; write \`${head}(${
            member === "set" ? "value: Value" : ""
          }) ->! ${member === "set" ? "Unit" : result}\``,
        );
      } else if (member === "get" && parameters.length > 0) {
        this.#errorAt(
          parameters[0]!.span,
          `a static property read takes no parameters; write \`${head}() ->! ${result}\``,
        );
      } else if (member === "set" && parameters.length !== 1) {
        this.#errorAt(
          (parameters[1] ?? { span: localName.span }).span,
          `a static property write takes exactly the assigned value; write \`${head}(${
            // The row's own value parameter, where it wrote one after the others.
            (parameters.length > 1
              ? this.#writtenText(parameters.at(-1)!.span, parameters.at(-1)!.span)
              : undefined) ?? "value: Value"
          }) ->! Unit\``,
        );
      }
    } else if (parameters.length === 0) {
      // §5: the subject is explicit and first; Hexagon has no receiver to supply.
      this.#errorAt(
        localName.span,
        `an extern \`${member}\` takes its receiver as an explicit first parameter; write \`${head}(${
          member === "set" ? "subject: Subject, value: Value" : "subject: Subject"
        }) ->! ${member === "set" ? "Unit" : result}\``,
      );
    } else if (member === "get" && parameters.length > 1) {
      // §3.1: a property read takes its subject and nothing else.
      this.#errorAt(
        parameters[1]!.span,
        "a property read takes no arguments beyond its subject; for a receiver call, use `method`",
      );
    } else if (member === "set" && parameters.length !== 2) {
      // §4.1: the subject first, the assigned value last.
      const subject = this.#writtenText(parameters[0]!.span, parameters[0]!.span) ?? "subject: Subject";
      this.#errorAt(
        (parameters[2] ?? parameters[0]!).span,
        `an extern \`set\` takes the subject and the assigned value: \`${head}(${subject}, value: Value) ->! Unit\``,
      );
    }
    // §4.1: a `set` row's arrow is `->!` and only `->!` — the write capability
    // the row grants, stated conservatively, never a claim slot.
    if (member === "set" && effect !== "bang") {
      if (signature.statedArrow === "written" && arrowSpan !== undefined) {
        this.#diagnostics.add({
          severity: "error",
          message:
            "an extern `set` grants write capability, and a write to foreign state is an effect — " +
            `its arrow is \`->!\`; write \`${head}(…) ->! Unit\``,
          primary: arrowSpan,
          fixes: [{
            message: "write `->!`",
            edits: [{ span: arrowSpan, replacement: "->!" }],
          }],
        });
      }
    }
    if (member === "set") effect = "bang";
    this.#rejectExternBody();
    return {
      kind: "ExternFun",
      exported,
      default: false,
      foreignName,
      localName,
      convention: member,
      ...(isStatic ? { static: true as const } : {}),
      ...(inClass === undefined ? {} : { owner: inClass.owner }),
      parameters,
      ...(effect === undefined ? {} : { effect }),
      ...(arrowSpan === undefined ? {} : { arrowSpan }),
      returnAnnotation,
      span: spanFrom(start.span, returnAnnotation.span),
    };
  }

  /**
   * FFI Part 5 §6's `extern class` (#982): a header naming an opaque foreign
   * type, and an optional block of that class's members. Lowered here, as the
   * spec lowers it — "an opaque foreign type plus ordinary companion functions"
   * (§6.1) — into a `type` row carrying the class's linkage and one callable
   * row per member, flat in the block: members are module-level bindings
   * (§8), exported with the class and only with it (§7).
   */
  #parseExternClass(
    start: LaidOut.Token,
    exported: boolean,
    defaultBinding: boolean,
  ): ExternClassRows | undefined {
    this.#advance();
    const nameIndex = this.#index;
    const nameToken = this.#takeAnyName("an extern `class` requires the foreign class's name");
    if (nameToken === undefined) {
      this.#synchronize(new Set(["VSep", "VClose", "Eof"]));
      return undefined;
    }
    const first = parsedName(nameToken);
    let foreignName: Parsed.Name | undefined = defaultBinding ? undefined : first;
    let localName = first;
    let aliased = false;
    if (this.#atContextual("as")) {
      const asToken = this.#advance();
      const aliasToken = this.#takeAnyName("expected a local name after `as`");
      if (defaultBinding) {
        // §6.4, Part 4 §6's rule: a default export has no foreign name to alias.
        this.#errorAt(
          asToken.span,
          "`as` aliases a foreign export name; a `default class` has none — name the class directly: " +
            `\`default class ${aliasToken?.text ?? first.text}\``,
        );
        if (aliasToken !== undefined) localName = parsedName(aliasToken);
      } else if (aliasToken !== undefined) {
        localName = parsedName(aliasToken);
        aliased = true;
      }
    }
    if (!defaultBinding && first.text.startsWith("__")) {
      this.#reservedNameExemptions.add(nameIndex);
      if (!aliased) {
        this.#errorAt(
          first.span,
          `foreign class \`${first.text}\` uses the reserved \`__\` prefix; bind it with an alias: ` +
            `\`class ${first.text} as ${upperInitial(first.text.replace(/^_+/, ""))}\``,
        );
      }
    } else if (localName.startClass !== "upper" || localName.text.startsWith("__")) {
      const wanted = upperInitial(localName.text.replace(/^_+/, ""));
      this.#errorAt(
        localName.span,
        defaultBinding
          // §6.4: a default class names its local type directly.
          ? `a class's local type name is uppercase-start; write \`default class ${wanted}\``
          : `foreign class \`${foreignName?.text ?? localName.text}\` needs an uppercase-start local alias; ` +
            `write \`class ${foreignName?.text ?? localName.text} as ${wanted}\``,
      );
    }
    if (this.#at("Less") || this.#at("LeftParen")) {
      this.#errorAt(this.#current().span, "generic extern declarations are not part of Hexagon v1");
      this.#synchronize(new Set(["VOpen", "VSep", "VClose", "Eof"]));
    }
    if (this.#atContextual("extends")) {
      // §10: foreign inheritance is flattened by the binding author.
      this.#errorAt(
        this.#current().span,
        "Hexagon does not model foreign inheritance; declare the subclass as its own `extern class`",
      );
      this.#synchronize(new Set(["VOpen", "VSep", "VClose", "Eof"]));
    }
    const header: Parsed.ExternTypeDeclaration = {
      kind: "ExternType",
      exported,
      default: false,
      ...(foreignName === undefined ? {} : { foreignName }),
      localName,
      foreignClass: { default: defaultBinding },
      span: spanFrom(start.span, this.#previous().span),
    };
    const members: Parsed.ExternFunDeclaration[] = [];
    if (!this.#at("VOpen")) return { kind: "ExternClassRows", header, members };
    this.#advance();
    this.#skipSeparators();
    const className = foreignName === undefined || !aliased
      ? `class ${localName.text}`
      : `class ${foreignName.text} as ${localName.text}`;
    while (!this.#at("VClose") && !this.#at("Eof")) {
      const rowStart = this.#current();
      const member = this.#parseExternClassMember(header, className, exported);
      if (member === undefined) this.#docs.discard(rowStart.span.start.offset);
      else {
        members.push(member);
        this.#docs.attach(rowStart.span.start.offset, member.span, [member.localName.span]);
      }
      if (this.#at("VSep") || this.#at("Semicolon")) this.#skipSeparators();
      else if (!this.#at("VClose") && !this.#at("Eof")) {
        this.#error("expected a newline or `;` between extern class members");
        this.#synchronize(new Set(["VSep", "VClose", "Eof"]));
        this.#skipSeparators();
      }
    }
    this.#expect("VClose", "expected the extern class block to close");
    return { kind: "ExternClassRows", header, members };
  }

  /** One row of an `extern class` block (§6): `new`, or a member, `static` or not. */
  #parseExternClassMember(
    owner: Parsed.ExternTypeDeclaration,
    className: string,
    exported: boolean,
  ): Parsed.ExternFunDeclaration | undefined {
    const start = this.#current();
    if (this.#at("Export")) {
      // §7: visibility is all-or-nothing per class.
      this.#errorAt(
        this.#current().span,
        "`export class` exports every declared member; export the class, or declare the member at block level",
      );
      this.#advance();
    }
    const defaultBinding = this.#atContextual("default");
    if (defaultBinding) this.#advance();
    let isStatic = false;
    if (this.#atContextual("static")) {
      isStatic = true;
      const staticToken = this.#advance();
      if (this.#atContextual("new")) {
        // §6.2: the constructor is already the class's own operation.
        this.#errorAt(
          staticToken.span,
          `a constructor is already the class's own operation; drop \`static\`: \`new as create(...) -> ${owner.localName.text}\``,
        );
      }
    }
    if (this.#atContextual("new")) {
      if (defaultBinding) {
        this.#errorAt(
          start.span,
          "`default` selects a foreign module's default export, and a member is not an export; drop `default`; " +
            "to make the class the default export, write `default class`",
        );
      }
      return this.#parseExternConstructor(owner, exported);
    }
    const member = RECEIVER_MEMBER_KEYWORDS.find((word) => this.#atContextual(word));
    if (member !== undefined) {
      return this.#parseExternMember(member, start, exported, defaultBinding, {
        owner,
        isStatic,
        className,
      });
    }
    this.#errorAt(
      this.#current().span,
      "extern class members are `new`, `method`, `get`, `set`, and their `static` forms; declare this at block level",
    );
    this.#synchronize(new Set(["VSep", "VClose", "Eof"]));
    return undefined;
  }

  /**
   * §6.2's `new as create(...) -> Url`: the constructor, bound under the local
   * name `as` gives it — `new` itself names an operation, not a binding.
   */
  #parseExternConstructor(
    owner: Parsed.ExternTypeDeclaration,
    exported: boolean,
  ): Parsed.ExternFunDeclaration | undefined {
    const start = this.#advance();
    const type = owner.localName.text;
    let localName: Parsed.Name;
    if (this.#atContextual("as")) {
      this.#advance();
      const aliasToken = this.#takeAnyName("expected the constructor's local name after `as`");
      if (aliasToken === undefined) {
        this.#synchronize(new Set(["VSep", "VClose", "Eof"]));
        return undefined;
      }
      localName = parsedName(aliasToken);
      if (localName.startClass !== "non-upper") {
        this.#errorAt(
          localName.span,
          `\`${localName.text}\` is not a legal Hexagon term name; write \`new as ${lowerInitial(localName.text)}(...)\``,
        );
      }
    } else {
      this.#errorAt(
        start.span,
        `name the companion constructor: \`new as create(...) -> ${type}\``,
      );
      localName = { text: "create", startClass: "non-upper", span: start.span };
    }
    if (this.#at("Less")) {
      this.#errorAt(this.#current().span, "generic extern declarations are not part of Hexagon v1");
      this.#parseTypeParameters();
    }
    const signature = this.#parseExternSignature(
      localName,
      "new",
      `\`new\` constructs \`${type}\`; write \`new as ${localName.text}(…) ->! ${type}\` ` +
        "(`->` only where construction is pure)",
    );
    if (signature.missingParameterList) {
      // Part 4 §4.1: a callable row writes its parameter list, empty or not.
      this.#errorAt(
        localName.span,
        `\`new\` takes a parameter list, even an empty one; write \`new as ${localName.text}() ->! ${type}\``,
      );
    }
    this.#rejectExternBody();
    return {
      kind: "ExternFun",
      exported,
      default: false,
      localName,
      convention: "new",
      owner,
      parameters: signature.parameters,
      ...(signature.effect === undefined ? {} : { effect: signature.effect }),
      ...(signature.arrowSpan === undefined ? {} : { arrowSpan: signature.arrowSpan }),
      returnAnnotation: signature.returnAnnotation,
      span: spanFrom(start.span, signature.returnAnnotation.span),
    };
  }

  /**
   * A callable extern row's signature — parameters, outer arrow, result — shared
   * by `fun` and FFI Part 5's instance members (#982), which are callable rows
   * of the same shape (Part 4 §4.5's partition). What differs is read by the
   * caller: a member's arity, and a `set` row's fixed arrow.
   */
  #parseExternSignature(
    localName: Parsed.Name,
    member?: ReceiverMemberKeyword | "new",
    // A row with its own sentence for a missing arrow: §6.2's `new`.
    missingResult?: string,
  ): {
    readonly parameters: readonly Parsed.Parameter[];
    readonly missingParameterList: boolean;
    readonly effect: Parsed.ArrowEffect | undefined;
    readonly arrowSpan: Source.Span | undefined;
    readonly statedArrow: "written" | "unstated";
    readonly returnAnnotation: Parsed.TypeAnnotation;
  } {
    // §13's paramless row. The report waits for the annotation, so its rewrite
    // can name the type the author wrote (`let version: String`) rather than a
    // placeholder — and because that rewrite is a `let`, which keeps `:`, the
    // arrow seat below stays silent on this path: this row's repair is the
    // other keyword, not an arrow it would not have.
    const missingParameterList = !this.#at("LeftParen");
    const parameterOpen = missingParameterList ? undefined : this.#current().span;
    const parsedParameters = missingParameterList
      ? { parameters: [], destructurings: [] }
      : this.#parseParameters();
    const parameters = parsedParameters.parameters;
    this.#rejectDestructurings(parsedParameters.destructurings, "extern functions");
    for (const parameter of parameters) {
      if (parameter.annotation === undefined) {
        this.#errorAt(parameter.span, "extern function parameters require type annotations");
      }
    }
    // *(#869.)* A callable extern row writes its **outer arrow** between its
    // parameters and its result (FFI Part 4 §4.5) — a contract with no body
    // to infer from, exactly as a constraint member header is, and that
    // header's seat is the model this one follows. `:` is the retired form
    // and takes §13's colon row; the conservative arrow is its fixit and its
    // recovery, so a row written the old way keeps the face the old default
    // gave it behind one report.
    const arrow = this.#arrowAt();
    // Whether the row validly wrote its arrow. A row that wrote `:`, no result
    // separator at all, or a refused `=>` states none.
    let statedArrow: "written" | "unstated" = "unstated";
    // **Every failure at this seat recovers as `->!`** — §4.5's "never a
    // silent claim in either direction". A row that did not validly write its
    // arrow has claimed nothing, and the impure constant is the only reading
    // that claims nothing back: it is the colon row's fixit, the
    // missing-result row's advice, and the recovery here, one answer three
    // times. Purity is reachable from a written `->` and from nowhere else.
    let effect: Parsed.ArrowEffect | undefined = "bang";
    let arrowSpan: Source.Span | undefined;
    let missingArrow = false;
    if (arrow === undefined) {
      const separator = this.#current();
      if (separator.kind === "Colon") {
        // The paramless row above suppresses this one: its rewrite is a `let`,
        // and a `let` keeps its `:`, so the row owes one report *(§13)*.
        if (member !== undefined || !missingParameterList) {
          this.#diagnostics.add({
            severity: "error",
            message: EXTERN_COLON_SEPARATOR,
            primary: separator.span,
            fixes: [{
              message: "write `->!`",
              edits: [{ span: separator.span, replacement: "->!" }],
            }],
          });
        }
        arrowSpan = separator.span;
        this.#advance();
      } else if (separator.kind === "FatArrow") {
        // Effects §9's type-arrow redirect (#410): a fat arrow at a row's
        // arrow seat can have no other reading — an extern declaration has no
        // body to begin. What it spells is retained only where the spelling
        // is not a claim — `=>?` — because a refused arrow may not hand a row
        // the purity it did not write.
        const redirected = this.#redirectTypeArrow();
        arrowSpan = redirected.span;
        if (isFollowing(redirected.effect)) effect = redirected.effect;
      } else {
        this.#errorAt(separator.span, missingResult ?? EXTERN_MISSING_RESULT);
        missingArrow = true;
      }
    } else {
      arrowSpan = this.#current().span;
      effect = arrow === "pure" ? undefined : arrow;
      statedArrow = "written";
      this.#advance();
    }
    // One typo, one report — the member header's rule (#867): a row that ended
    // at its parameter list has already been told it has no result, and is not
    // asked for a type annotation a second time.
    const ended = missingArrow &&
      (this.#at("VSep") || this.#at("VClose") || this.#at("Eof"));
    const returnAnnotation = (ended ? undefined : this.#parseTypeAnnotation(true)) ??
      invalidType(localName);
    if (missingParameterList && member === undefined) {
      this.#errorAt(
        localName.span,
        "extern `fun` declares a callable and requires a parameter list; for a " +
          `foreign value, write \`let ${localName.text}: ` +
          `${this.#writtenAnnotation(returnAnnotation) ?? "Type"}\``,
      );
    }
    return {
      parameters,
      missingParameterList,
      effect,
      arrowSpan,
      statedArrow,
      returnAnnotation,
    };
  }

  /**
   * The source a span covers, for a rewrite that quotes what the author wrote
   * rather than a placeholder. Absent where the text would not read as one
   * spelling — a row broken across lines, or one long enough to bury the advice.
   */
  #writtenText(from: Source.Span, to: Source.Span): string | undefined {
    const text = this.#text.slice(from.start.offset, to.end.offset);
    return text.includes("\n") || text.length > 60 ? undefined : text;
  }

  /**
   * One annotation as its author spelled it, for the rewrites that quote a type.
   *
   * A **synthesized** annotation was never written: it is the placeholder a
   * failed parse left behind, and it carries the *name's* span, so quoting it
   * would put the row's own name where its result type belongs (`write \`fun
   * parse(text: String) ->! parse\``). The caller's placeholder is the honest
   * answer there, exactly as it is at a member header (#867).
   */
  #writtenAnnotation(annotation: Parsed.TypeAnnotation): string | undefined {
    if (annotation.kind === "NamedType" && annotation.synthesized === true) return undefined;
    return this.#writtenText(annotation.span, annotation.span);
  }

  /** Whether the token just consumed was of this kind — the closer a rewrite needs. */
  #previously(kind: TokenKind): boolean {
    return this.#index > 0 && this.#previous().kind === kind;
  }

  #rejectExternBody(): void {
    if (!this.#at("Equal")) return;
    const equal = this.#advance();
    this.#errorAt(equal.span, "extern declarations have no bodies");
    this.#parseExpression();
  }

  #parseConstraint(
    exported = false,
    itemStart?: Source.Span,
  ): Parsed.ConstraintItem {
    const start = this.#advance();
    const nameToken = this.#takeName("UpperName", "`constraint` requires an uppercase-start name");
    const fallbackName: Parsed.Name = {
      text: "Invalid",
      startClass: "upper",
      span: nameToken?.span ?? start.span,
    };
    const head = this.#at("Less") ? this.#parseTypeParameters() : [];
    if (head.length !== 1) {
      this.#errorAt(start.span, "a constraint head introduces exactly one type variable");
    }
    const subject = head[0]?.name ?? {
      text: "a",
      startClass: "non-upper" as const,
      span: this.#current().span,
    };
    const baseConstraints = head[0]?.constraints ?? [];
    this.#expect("Equal", "expected `=` after constraint head");
    this.#expect("VOpen", "expected an indented constraint body");
    const impliedTypes: Parsed.ConstraintImpliedType[] = [];
    const members: Parsed.ConstraintMember[] = [];
    this.#skipSeparators();
    while (!this.#at("VClose") && !this.#at("Eof")) {
      if (this.#at("Catch")) {
        this.#reportUnattachedCatch();
        continue;
      }
      if (this.#at("Type")) {
        const memberStart = this.#current().span.start.offset;
        const type = this.#advance();
        const typeName = this.#takeName("UpperName", "implied types require an uppercase-start name");
        if (typeName === undefined) {
          // The member this block would document failed to parse (§5's error
          // would be a second complaint about one typo).
          this.#docs.discard(memberStart);
          this.#skipSeparators();
          continue;
        }
        const impliedType = {
          name: parsedName(typeName),
          span: spanFrom(type.span, typeName.span),
        };
        impliedTypes.push(impliedType);
        // §4.2: a `type` member is a constraint member and documentable like
        // any other. Its seat is nowhere — an instance's choice is a type, and
        // types are gone before the boundary (§7.1) — so the attachment is for
        // tooling (§8), and for the §5 error not to fire.
        this.#docs.attach(memberStart, impliedType.span, [impliedType.name.span]);
        this.#skipSeparators();
        continue;
      }
      const memberStart = this.#current().span.start.offset;
      const memberToken = this.#takeName("NonUpperName", "constraint members are non-uppercase-start names");
      if (memberToken === undefined) {
        this.#synchronize(new Set(["VSep", "VClose", "Eof"]));
        this.#skipSeparators();
        continue;
      }
      // A member writes its own type variables in its header, with no binder
      // list (Constraints §2, #1648): the list is read and dropped, so one
      // report stands for it and the header parses as if it were not there.
      if (this.#at("Less")) {
        const opening = this.#current();
        const binders = this.#parseTypeParameters();
        const listSpan = spanFrom(opening.span, this.#previous().span);
        const constrained = binders.some(({ constraints }) => constraints.length > 0);
        this.#diagnostics.add({
          severity: "error",
          message: "a constraint member writes its type variables in its header, without a `<...>` list" +
            (constrained ? "; a member's own type variable cannot take a constraint in v1" : ""),
          primary: listSpan,
          ...(constrained
            ? {}
            : { fixes: [{ message: "remove the list", edits: [{ span: listSpan, replacement: "" }] }] }),
        });
      }
      const memberParameters = this.#parseParameters();
      const parameters = memberParameters.parameters;
      this.#rejectDestructurings(memberParameters.destructurings, "constraint members");
      for (const parameter of parameters) {
        if (parameter.annotation === undefined) {
          this.#errorAt(parameter.span, "constraint member parameters require type annotations");
        }
      }
      // *(#867.)* A member header writes its **outer arrow** — it is a
      // *contract*, with no body beneath it to infer from (Constraints §2;
      // Effects §13.1). The `:` result separator belongs to implementation
      // headers, which write `:` and infer; written on a member it is a parse
      // error whose fixit is the arrow (Constraints §8).
      const memberArrow = this.#arrowAt();
      let memberEffect: Parsed.ArrowEffect | undefined;
      let memberArrowSpan: Source.Span | undefined;
      let missingArrow = false;
      if (memberArrow === undefined) {
        const separator = this.#current();
        if (separator.kind === "Colon") {
          this.#diagnostics.add({
            severity: "error",
            message: MEMBER_COLON_SEPARATOR,
            primary: separator.span,
            fixes: [{
              message: "write `->`",
              edits: [{ span: separator.span, replacement: "->" }],
            }],
          });
          this.#advance();
        } else if (separator.kind === "FatArrow") {
          // A fat arrow at a member header's **arrow seat** can have no other
          // reading — a member has no body to begin (Constraints §2) — so it
          // takes Effects §9's type-arrow redirect, and recovery resolves it to
          // the arrow it spells: one typo, one report *(#867, #410)*. Without
          // this the header lost its result type as well, and the placeholder
          // `Invalid` leaked out of the parser as three further diagnostics.
          const redirected = this.#redirectTypeArrow();
          memberArrowSpan = redirected.span;
          if (redirected.effect !== "pure") memberEffect = redirected.effect;
        } else {
          this.#errorAt(separator.span, "constraint members require a result type");
          missingArrow = true;
        }
      } else {
        memberArrowSpan = this.#current().span;
        if (memberArrow !== "pure") memberEffect = memberArrow;
        this.#advance();
      }
      // The placeholder never leaks *(#867)*. A header whose result type could
      // not be parsed has already been reported at the arrow seat; handing the
      // checker a named type spelled `Invalid` earns it a second, false report
      // — "unknown type `Invalid`" — against a name no writer wrote. Nor does a
      // header that ended at its parameter list ask for a type annotation it
      // has already been told it lacks: one typo, one report.
      const ended = missingArrow &&
        (this.#at("VSep") || this.#at("VClose") || this.#at("Eof"));
      const result: Parsed.TypeAnnotation =
        (ended ? undefined : this.#parseTypeAnnotation()) ??
        { kind: "NamedType", name: fallbackName, synthesized: true, span: fallbackName.span };
      let defaultValue: Parsed.LambdaExpr | undefined;
      if (this.#at("Equal")) {
        this.#advance();
        const body = this.#parseBodyExpression(new Set(["VSep", "VClose", "Eof"]));
        defaultValue = {
          kind: "Lambda",
          parameters,
          body,
          span: spanFrom(memberToken.span, body.span),
        };
      }
      const member = {
        name: parsedName(memberToken),
        parameters,
        returnAnnotation: result,
        ...(memberEffect === undefined ? {} : { effect: memberEffect }),
        ...(memberArrowSpan === undefined ? {} : { arrowSpan: memberArrowSpan }),
        ...(defaultValue === undefined ? {} : { defaultValue }),
        span: spanFrom(memberToken.span, result.span),
      };
      members.push(member);
      this.#docs.attach(memberStart, member.span, [member.name.span]);
      this.#skipSeparators();
    }
    const closing = this.#expect("VClose", "expected the constraint body to close");
    if (members.length === 0) this.#errorAt(start.span, "a constraint needs at least one required member");
    return {
      kind: "ConstraintDeclaration",
      exported,
      name: nameToken === undefined ? fallbackName : parsedName(nameToken),
      subject,
      baseConstraints,
      impliedTypes,
      members,
      span: spanFrom(
        itemStart ?? start.span,
        closing?.span ?? members.at(-1)?.span ?? start.span,
      ),
    };
  }

  /**
   * Whether the cursor is at an **honor group head** (Constraints §4.8,
   * #1227): `honor` with nothing after it on the logical item but, optionally,
   * a complete `<...>` binder list — which `#parseHonorGroup` refuses.
   */
  #atHonorGroupHead(): boolean {
    let index = this.#index;
    if (this.#tokens[index]?.kind !== "Honor") return false;
    index += 1;
    if (this.#tokens[index]?.kind === "Less") {
      let depth = 1;
      index += 1;
      while (depth > 0) {
        const kind = this.#tokens[index]?.kind;
        if (kind === undefined || kind === "Eof") return false;
        if (kind === "Less") depth += 1;
        else if (kind === "Greater") depth -= 1;
        index += 1;
      }
    }
    const next = this.#tokens[index]?.kind;
    return next === "VOpen" || next === "VSep" || next === "VClose" ||
      next === "Semicolon" || next === "Eof";
  }

  /**
   * One **honor group** (Constraints §4.8, #1227): the `honor` head, then its
   * items, each an honor written without the keyword. As a `fun` block's
   * members are, the items are returned as items of the enclosing block, each
   * carrying the group on its `group` field — which is what makes them one
   * knot, and all that survives of the head.
   */
  #parseHonorGroup(docStart: number): readonly Parsed.Item[] {
    const honorToken = this.#advance();
    const binders = this.#at("Less") ? this.#parseTypeParameters() : undefined;
    const headSpan = spanFrom(honorToken.span, this.#previous().span);
    this.#docs.refuse(docStart, HONOR_GROUP_HEAD_DOC);
    if (!this.#at("VOpen")) {
      this.#errorAt(headSpan, EMPTY_HONOR_GROUP);
      return [];
    }
    this.#advance();
    const items: Parsed.Item[] = [];
    const honors: Parsed.HonorItem[] = [];
    const enclosingItemStart = this.#itemStart;
    this.#skipSeparators();
    while (!this.#at("VClose") && !this.#at("Eof")) {
      const start = this.#current().span.start.offset;
      this.#itemStart = this.#index;
      if (this.#at("Catch")) {
        this.#reportUnattachedCatch();
        continue;
      }
      if (this.#at("Less") || this.#at("UpperName") || (this.#at("Honor") && !this.#atHonorGroupHead())) {
        // An item written with its keyword is still an honor: refused once,
        // and read as the item it would be without it.
        const keyword = this.#at("Honor");
        if (keyword) this.#errorAt(this.#current().span, HONOR_GROUP_ITEM_KEYWORD);
        const honor = this.#parseHonor(!keyword);
        this.#documentItem(start, honor);
        honors.push(honor);
        items.push(honor);
      } else {
        items.push(...this.#refuseHonorGroupItem());
      }
      this.#itemStart = enclosingItemStart;
      if (this.#at("Catch")) {
        this.#reportUnattachedCatch();
        continue;
      }
      if (this.#at("VSep") || this.#at("Semicolon")) {
        this.#skipSeparators();
      } else if (!this.#at("VClose") && !this.#at("Eof")) {
        this.#error("expected a newline or `;` between block items");
        this.#synchronize(itemEnds);
        this.#skipSeparators();
      }
    }
    this.#itemStart = enclosingItemStart;
    const closing = this.#expect("VClose", "expected the honor group to close");
    if (honors.length === 0 && items.length === 0) this.#errorAt(headSpan, EMPTY_HONOR_GROUP);
    const group: Parsed.HonorGroup = {
      id: (this.#honorGroupId += 1),
      span: spanFrom(honorToken.span, closing?.span ?? items.at(-1)?.span ?? headSpan),
    };
    if (binders !== undefined) this.#refuseHonorGroupBinders(binders, honors);
    // Recovery: the head's binders are refused, and an item that uses a
    // variable they declare and declares none of its own takes them, so the
    // one mistake is reported once rather than again at every body.
    const recovered = (honor: Parsed.HonorItem): Parsed.HonorItem => {
      if (binders === undefined || honor.typeParameters.length > 0) return honor;
      const taken = binders.filter(({ name }) => this.#headMentions(honor, name.text));
      return taken.length === 0 ? honor : { ...honor, typeParameters: taken };
    };
    return items.map((item) => item.kind === "Honor" ? { ...recovered(item), group } : item);
  }

  /**
   * §8's binder-list row: an honor group's head takes none, because each
   * instance quantifies its own (Constraints §4.8). The advice names the items
   * whose heads use each variable.
   */
  #refuseHonorGroupBinders(
    binders: readonly Parsed.TypeParameter[],
    honors: readonly Parsed.HonorItem[],
  ): void {
    const clauses = binders.map((binder) => {
      const written = binder.constraints.length === 0
        ? `<${binder.name.text}>`
        : binder.constraints.length === 1
        ? `<${binder.name.text}: ${binder.constraints[0]!.text}>`
        : `<${binder.name.text}: (${binder.constraints.map(({ text }) => text).join(", ")})>`;
      const users = honors
        .filter((honor) => this.#headMentions(honor, binder.name.text))
        .map((honor) => `\`${this.#sourceText(honor.constraint.span)}<${this.#sourceText(honor.subject.span)}>\``);
      return users.length === 0
        ? `write \`${written}\` on the item that uses it`
        : `write \`${written}\` on the item that uses it: ${
          users.length === 1 ? users[0] : `${users.slice(0, -1).join(", ")} and ${users.at(-1)}`
        }`;
    });
    this.#errorAt(
      spanFrom(binders[0]!.span, binders.at(-1)!.span),
      `an honor group's instances declare their own binders — ${clauses.join("; ")}`,
    );
  }

  #sourceText(span: Source.Span): string {
    return this.#text.slice(span.start.offset, span.end.offset);
  }

  /** Whether an honor's head subject mentions the type variable `name`. */
  #headMentions(honor: Parsed.HonorItem, name: string): boolean {
    return new RegExp(`(^|[^\\p{L}\\p{N}_])${name}($|[^\\p{L}\\p{N}_])`, "u")
      .test(this.#sourceText(honor.subject.span));
  }

  /**
   * §8's row for anything but an honor as an honor group's item: a parse
   * error, with the fundamental spelling named for a function and for a door.
   * A declaration the module grammar knows is still read as one, so its name
   * binds and the refusal is the only report; anything else is skipped.
   */
  #refuseHonorGroupItem(): readonly Parsed.Item[] {
    const at = this.#current().span;
    const functionLike = this.#at("Fun") ||
      (this.#at("NonUpperName") && this.#peek(1).kind === "LeftParen");
    const door = this.#atWidensHead();
    this.#errorAt(
      at,
      functionLike
        ? `${HONOR_GROUP_HOLDS_HONORS} — let the function recurse by itself, and call it from the honor`
        : door
        ? `${HONOR_GROUP_HOLDS_HONORS} — a \`widens\` door stands above the honor that accounts for it, outside the group`
        : HONOR_GROUP_HOLDS_HONORS,
    );
    if (door || this.#at("Fun") || this.#at("Let") || this.#at("Var")) {
      return [this.#parseItem(true)];
    }
    let depth = 0;
    while (!this.#at("Eof")) {
      const kind = this.#current().kind;
      if (depth === 0 && (kind === "VSep" || kind === "Semicolon" || kind === "VClose")) break;
      if (kind === "VOpen") depth += 1;
      else if (kind === "VClose") depth -= 1;
      this.#advance();
    }
    return [];
  }

  #parseHonor(grouped = false): Parsed.HonorItem {
    const start = grouped ? this.#current() : this.#advance();
    const typeParameters = this.#at("Less") ? this.#parseTypeParameters() : [];
    // Qualified by a module alias where the constraint was namespace-imported
    // (Modules §3.3): `honor Geo.Area<Tile>` is the only spelling available to a
    // module that reached the constraint that way, and its own type is a lawful
    // home for the instance (Constraints §5.3).
    const constraintName = this.#parseConstraintReference(
      "`honor` requires a constraint name",
    );
    const fallback: Parsed.Name = {
      text: "Invalid",
      startClass: "upper",
      span: constraintName?.span ?? start.span,
    };
    this.#expect("Less", "instance heads use `<Type>`");
    const subject = this.#parseTypeAnnotation() ?? {
      kind: "NamedType" as const,
      name: fallback,
      span: fallback.span,
    };
    // A list may end with a comma (Lexer & Layout §7).
    if (this.#at("Comma") && this.#peek(1).kind === "Greater") this.#advance();
    this.#expect("Greater", "expected `>` after instance head");
    const equal = this.#expect("Equal", "expected `=` after instance head");
    // A head whose `=` ends its line with no block below it: the block is
    // missing, and the next line is not the block's, so it is read as it
    // stands rather than as members. Layout reports the missing block (at the
    // token that ends the item, where it reads the blocks as the parser does,
    // which `readAsWritten` checks), and one cause makes one report.
    // (Layout closes every block before the end of the file, so `VClose`
    // stands for it too.)
    if (equal !== undefined && (this.#at("VSep") || this.#at("VClose"))) {
      this.#emptyBlocks.push({ offset: this.#current().span.start.offset, message: LaidOut.MISSING_BLOCK });
      return {
        kind: "Honor",
        constraint: constraintName ?? fallback,
        typeParameters,
        subject,
        derived: false,
        impliedTypes: [],
        members: [],
        span: spanFrom(start.span, equal.span),
      };
    }
    if (this.#at("Derive")) {
      this.#advance();
      return {
        kind: "Honor",
        constraint: constraintName ?? fallback,
        typeParameters,
        subject,
        derived: true,
        impliedTypes: [],
        members: [],
        span: spanFrom(start.span, this.#previous().span),
      };
    }
    this.#expect("VOpen", "expected an indented instance body");
    const impliedTypes: Parsed.HonorImpliedType[] = [];
    const members: Parsed.HonorMember[] = [];
    this.#skipSeparators();
    while (!this.#at("VClose") && !this.#at("Eof")) {
      if (this.#at("Catch")) {
        this.#reportUnattachedCatch();
        continue;
      }
      if (this.#at("Type")) {
        const memberStart = this.#current().span.start.offset;
        const type = this.#advance();
        const typeName = this.#takeName("UpperName", "implied type bindings require an uppercase-start name");
        this.#expect("Equal", "expected `=` in implied type binding");
        const annotation = this.#parseTypeAnnotation();
        if (typeName === undefined || annotation === undefined) {
          this.#docs.discard(memberStart);
          this.#skipSeparators();
          continue;
        }
        const binding = {
          name: parsedName(typeName),
          annotation,
          span: spanFrom(type.span, annotation.span),
        };
        impliedTypes.push(binding);
        // §7.1: like every other `honor` member, an implied-type binding has no
        // seat in either emitted artifact. The attachment is for tooling (§8),
        // and for the §5 error not to fire.
        this.#docs.attach(memberStart, binding.span, [binding.name.span]);
        this.#skipSeparators();
        continue;
      }
      const memberStart = this.#current().span.start.offset;
      const memberToken = this.#takeName("NonUpperName", "instance members are non-uppercase-start names");
      if (memberToken === undefined) {
        this.#synchronize(new Set(["VSep", "VClose", "Eof"]));
        this.#skipSeparators();
        continue;
      }
      // The accounting line (`pow = widened`, Constraints §4.7): the one member
      // RHS that is not a lambda. Recognition is total and needs no
      // disambiguation — a *bare name* was never a legal member body (§4.1's
      // lambda rule), so nothing else this could be was ever spellable, and
      // `widened` stays an ordinary name everywhere but here.
      if (
        this.#at("Equal") && this.#peekContextual(1, "widened") &&
        itemEnds.has(this.#peek(2).kind)
      ) {
        this.#advance();
        const keyword = this.#advance();
        const name = parsedName(memberToken);
        const member = {
          name,
          widened: keyword.span,
          span: spanFrom(name.span, keyword.span),
        };
        members.push(member);
        // §4.7's "one operation, one doc": the derived member carries none of
        // its own and this line takes none. Refused rather than attached — the
        // author wrote documentation that would never be shown anywhere.
        this.#docs.refuse(memberStart, widenedLineTakesNoDoc(name.text));
        this.#skipSeparators();
        continue;
      }
      const { parameters, destructurings } = this.#parseParameters();
      this.#expect("Equal", "expected `=` in instance member");
      const body = this.#parseBodyExpression(new Set(["VSep", "VClose", "Eof"]));
      const name = parsedName(memberToken);
      const member = {
        name,
        value: {
          kind: "Lambda" as const,
          parameters,
          ...this.#lambdaDestructurings(destructurings),
          body,
          span: spanFrom(name.span, body.span),
        },
        span: spanFrom(name.span, body.span),
      };
      members.push(member);
      // §7.1: an `honor` member has no seat in either emitted artifact. The
      // attachment is for tooling (§8), and for the §5 error not to fire.
      this.#docs.attach(memberStart, member.span, [name.span]);
      this.#skipSeparators();
    }
    const closing = this.#expect("VClose", "expected the instance body to close");
    return {
      kind: "Honor",
      constraint: constraintName ?? fallback,
      typeParameters,
      subject,
      derived: false,
      impliedTypes,
      members,
      span: spanFrom(start.span, closing?.span ?? members.at(-1)?.span ?? subject.span),
    };
  }

  #parseImportSpecifier(): { readonly value: string; readonly span: Source.Span } {
    const token = this.#current();
    if (token.kind !== "String") {
      this.#error("module paths are string literals");
      return { value: "", span: token.span };
    }
    this.#advance();
    if (token.parts.some((part) => part.kind !== "Text")) {
      this.#errorAt(token.span, "module paths cannot contain interpolation");
    }
    return {
      value: token.parts.flatMap((part) => part.kind === "Text" ? [part.value] : []).join(""),
      span: token.span,
    };
  }

  #atContextual(text: string): boolean {
    const token = this.#current();
    return token.kind === "NonUpperName" && token.text === text;
  }

  /** `#atContextual` a fixed number of tokens ahead. */
  #peekContextual(offset: number, text: string): boolean {
    const token = this.#peek(offset);
    return token.kind === "NonUpperName" && token.text === text;
  }

  /**
   * Whether a module **header** starts here — the contextual `module`
   * (Lexer §4.2, #829), recognized by `union`'s and `widens`' mechanism and
   * for their reason: Hexagon has no juxtaposition, so `module` followed by an
   * uppercase name is no term, and elsewhere `module` is an ordinary name
   * (`let module = 3` binds).
   */
  #atModuleHeader(): boolean {
    return this.#atContextual("module") && this.#peek(1).kind === "UpperName";
  }

  /**
   * The **refused** header seat — `module geometry` (Lexer §4.2's `module` row,
   * Modules §2.1). Recognition includes it for the `opaque` row's reason: no
   * expression could occupy the seat either, so claiming it costs nothing and
   * buys the casing refusal its rewrite.
   *
   * Read only at a file's top level. Below one no header was ever possible, so
   * there is nothing to redirect to and `module geometry` in a block stays the
   * ordinary parse error (§2.1, §10).
   */
  #atMiscasedModuleHeader(): boolean {
    return this.#atContextual("module") && this.#peek(1).kind === "NonUpperName";
  }

  /**
   * Whether a module **closer** starts here — `end module Name` (Lexer §4.2,
   * Modules §2.2, #829). The two words together are the mark; `end` alone
   * stays an ordinary name everywhere, which is what keeps
   * `SliceFault(start, end)` in `stdlib/Vector.hex` spellable.
   */
  #atModuleCloser(): boolean {
    return this.#atContextual("end") && this.#peekContextual(1, "module") &&
      this.#peekIsName(2);
  }

  /**
   * Consumes one header or closer, at whichever of the two stands here.
   *
   * A miscased **header** name is refused here and recovers as the rewrite
   * spells it (§2.1). A miscased **closing** name is not: the closer is never
   * a casing seat, and `end module geometry` under `module Geometry` is
   * §2.2's closer-naming error, whose own rewrite reaches legal code by
   * itself (Lexer §4.2's `end` row).
   */
  #parseModuleMarker(index: number): ModuleMarker {
    const start = this.#advance();
    const kind = this.#atContextual("module") ? "closer" as const : "header" as const;
    if (kind === "closer") this.#advance();
    const written = this.#parseModuleNameReference();
    const refusal = kind === "header" && !uppercaseStartName(written)
      ? this.#refuseHeaderNameCasing(start, written)
      : { name: written, rewritten: false };
    return {
      kind,
      name: refusal.name,
      span: spanFrom(start.span, written.span),
      index,
      rewritten: refusal.rewritten,
    };
  }

  /**
   * Whether a union **declaration** starts here — the `union` contextual
   * keyword (#373), recognized by Products §3.3's mechanism.
   *
   * `union` was a hard keyword until the Set step needed `Set.union` and could
   * not have it: Collections Part 4 §6.2 mandates that name, and a reserved word
   * is unspellable in every binder position. The `with` precedent settled the
   * shape — a contextual word costs one predicate and forecloses nothing — and
   * `when` and `opaque` are the same mechanism.
   *
   * **One token of lookahead is the whole test, and it is exact.** A declaration
   * head is always `union` followed by the type's *name*; nothing else in the
   * grammar puts a name immediately after a bare `union`, because Hexagon has no
   * juxtaposition — an application is `union(a, b)`, whose next token is
   * `LeftParen`, and a reference is `union` followed by an operator, a newline,
   * or nothing. So a name here means a declaration and anything else means a
   * term, at module level and inside a block alike.
   *
   * A *non-uppercase* name counts, and deliberately: `union foo = A | B` is a
   * declaration with the wrong name, and admitting it here is what keeps
   * `#parseUnion`'s "requires an uppercase type name" pointed at the real fault
   * instead of letting the line fall out of the item grammar entirely.
   */
  #atUnionHead(): boolean {
    if (!this.#atContextual("union")) return false;
    const next = this.#peek(1).kind;
    return next === "UpperName" || next === "NonUpperName";
  }

  /**
   * Whether a `fault` declaration starts here (Exceptions §2): the contextual
   * head word (Lexer §4.2), recognized by `union`'s mechanism and for its
   * reason. A term named `fault` is followed by `(`, an operator, a newline or
   * nothing, never by a name, so a following name means a declaration, and a
   * mis-cased one is still read as one so that `#parseException`'s
   * uppercase-name report points at the real fault.
   */
  #atFaultHead(): boolean {
    if (!this.#atContextual("fault")) return false;
    const next = this.#peek(1).kind;
    return next === "UpperName" || next === "NonUpperName";
  }

  /**
   * Whether `fault` stands before a constructor's pattern or a group here —
   * `fault MyFault(c)`, `fault (MyFault(c))`, `fault(MyFault(c))` — the slip
   * `#parseAtomicPattern` redirects. No pattern is a name before either, so
   * the group is read touching or apart; the pattern reader is reached only
   * once a seat has committed to a pattern (the lambda lookahead steps over
   * tokens without it), so a call `fault(x)` never meets this test.
   */
  #atFaultSlip(offset = 0): boolean {
    const head = this.#peek(offset);
    if (head.kind !== "NonUpperName" || head.text !== "fault") return false;
    const next = this.#peek(offset + 1);
    return next.kind === "UpperName" || next.kind === "LeftParen";
  }

  /** A constructor's spelling as written from here, its qualifiers included. */
  #dottedSpelling(): string {
    const parts = [(this.#current() as Lexed.NameToken).text];
    let offset = 1;
    while (this.#peek(offset).kind === "Dot" && this.#peek(offset + 1).kind === "UpperName") {
      parts.push((this.#peek(offset + 1) as Lexed.NameToken).text);
      offset += 2;
    }
    return parts.join(".");
  }

  /**
   * Whether Exceptions §5.2's kind pattern `fault x` / `fault _` starts here.
   *
   * `fault` is contextual at a catch arm's head as at a declaration's (§2): a
   * pattern has no juxtaposition, so `fault` followed by a binder or `_` can
   * only be the kind pattern. The two words a pattern *does* let follow a
   * binder are excluded, since `fault as e` binds a variable named `fault` and
   * `fault when ready` guards one.
   */
  #atFaultPattern(offset = 0): boolean {
    const head = this.#peek(offset);
    if (head.kind !== "NonUpperName" || head.text !== "fault") return false;
    const next = this.#peek(offset + 1);
    if (next.kind === "Wildcard") return true;
    return next.kind === "NonUpperName" && next.text !== "as" && next.text !== "when";
  }

  /**
   * Whether the **literal `extern enum`** head starts here (Foreign Enums §2.4)
   * — `extern` followed by the contextual `enum`.
   *
   * Two tokens are the whole test, and they settle it: `extern` is a hard
   * keyword only a declaration head may write, and nothing else in the grammar
   * can put `enum` after it outside a block. So this needs none of
   * `#atUnionHead`'s lookahead past the introducer, and deliberately reads none
   * — `export extern enum` with the name missing routes here and is answered by
   * "`extern enum` requires an uppercase type name", which is the fault, rather
   * than by `export`'s own "must be followed by a declaration", which is not.
   * That is also what makes this test and `#parseExtern`'s the same rule at the
   * two heads rather than two rules that nearly agree.
   */
  #atExternEnumHead(): boolean {
    return this.#at("Extern") && this.#peekContextual(1, "enum");
  }

  /**
   * Whether a `widens` **declaration** starts here — the contextual keyword
   * (Lexer §4.2, #546), recognized by `union`'s mechanism and for its reason.
   *
   * One token of lookahead is the whole test and it is exact: a `widens` head is
   * always followed by an *uppercase* module alias, and Hexagon has no
   * juxtaposition — a term `widens` is followed by `(`, an operator, a newline,
   * or nothing, never by a name. So `widens` before an `UpperName` is a
   * declaration and every other `widens` is an ordinary name, at module level
   * and inside a block alike.
   *
   * Only `UpperName` counts, unlike `#atUnionHead`'s wider net: the path's first
   * segment is a module alias, and a lowercase word there is far more likely to
   * be a term named `widens` applied to nothing than a mis-cased declaration.
   */
  #atWidensHead(): boolean {
    return this.#atContextual("widens") && this.#peek(1).kind === "UpperName";
  }

  /** `pattern` is contextual: only a following name makes a declaration head. */
  #atPatternHead(): boolean {
    return this.#atContextual("pattern") && this.#peekIsName(1);
  }

  /**
   * Whether an `opaque` **declaration head** starts here — the contextual
   * keyword (Lexer §4.2, #590), recognized by `union`'s mechanism.
   *
   * `opaque` used to be read in one seat only, immediately after `export`, where
   * nothing else could stand. #590 gave it the head's visibility slot on its own,
   * so it now needs a lookahead test, and it rests on `union`'s and `widens`'
   * argument: Hexagon has no juxtaposition, so a term named `opaque` is followed
   * by `(`, an operator, a newline, or nothing — never by a declaration keyword.
   * `let opaque = 3` binds, and `opaque` stays spellable everywhere a name may
   * stand.
   *
   * The **net is wider than either sibling's**, in two ways. It reaches a second
   * token where the follower is `union`, since that word is itself contextual and
   * carries its own head test. And it covers the *refused* subjects — `type`,
   * `let`, `fun`, `constraint`, `exception` — which are not lawful (§4.2) but
   * must still be recognized, because a head that stopped at `record`/`union`
   * could not redirect them: `opaque type Name = String` would fall out of the
   * item grammar and be answered by whatever the expression parser made of two
   * adjacent words. Admitting them here is what lets §10's redirect rows fire at
   * the word the author wrote.
   */
  #atOpaqueHead(): boolean {
    if (!this.#atContextual("opaque")) return false;
    if (this.#peekContextual(1, "union") || this.#peekContextual(1, "fault")) {
      const name = this.#peek(2).kind;
      return name === "UpperName" || name === "NonUpperName";
    }
    return opensVisibleDeclaration.has(this.#peek(1).kind);
  }

  /**
   * `widens Alias.member[, Alias.member…](params): Result = body` — the
   * declaration form of the generalisation law (Constraints §4.7, #546).
   *
   * The item it produces is a `Let`: a `widens` declaration *is* a module-level
   * term binding, read top-down at its own line like the member definitions it
   * stands among. Two things mark it out. Its name is **derived** from the
   * members it lists rather than written — which is what makes the law's "under
   * its own name" unviolable by construction — and `widens` carries the paths,
   * which the resolver and checker read for the head resolution, the signature
   * check, and the member derivation.
   */
  #parseWidens(): Parsed.Item {
    const start = this.#advance();
    const path = "a `widens` head names its members through their modules: " +
      "`widens Module.member(…)`";
    const targets: Parsed.WidensTarget[] = [];
    for (;;) {
      const moduleToken = this.#takeName("UpperName", path);
      if (moduleToken === undefined) break;
      if (this.#expect("Dot", path) === undefined) break;
      const memberToken = this.#takeName("NonUpperName", path);
      if (memberToken === undefined) break;
      targets.push({
        module: parsedName(moduleToken),
        member: parsedName(memberToken),
        span: spanFrom(moduleToken.span, memberToken.span),
      });
      if (!this.#at("Comma")) break;
      this.#advance();
    }
    const first = targets[0];
    if (first === undefined) {
      this.#synchronize(itemEnds);
      return { kind: "ErrorItem", span: spanFrom(start.span, this.#previous().span) };
    }
    // The listed spellings jointly derive the binding's name, so they have to
    // agree (§4.7's list form). Reported once, at the first disagreement, and
    // the head's own first spelling wins for everything downstream.
    for (const target of targets) {
      if (target.member.text === first.member.text) continue;
      this.#errorAt(
        target.member.span,
        `a \`widens\` declaration binds one name, derived from the members it ` +
          `lists; \`${first.member.text}\` and \`${target.member.text}\` disagree`,
      );
      break;
    }
    if (!this.#at("LeftParen")) {
      this.#error("a `widens` declaration writes the door's full signature");
      this.#synchronize(itemEnds);
      return { kind: "ErrorItem", span: spanFrom(start.span, this.#previous().span) };
    }
    const parameterStartSpan = this.#current().span;
    const { parameters, destructurings } = this.#parseParameters();
    let returnAnnotation: Parsed.TypeAnnotation | undefined;
    if (this.#at("Colon")) {
      this.#advance();
      returnAnnotation = this.#parseTypeAnnotation();
    }
    if (this.#expect("Equal", "expected `=` in `widens` declaration") === undefined) {
      this.#synchronize(itemEnds);
      return { kind: "ErrorItem", span: spanFrom(start.span, this.#previous().span) };
    }
    const body = this.#parseBodyExpression();
    const value: Parsed.Expr = {
      kind: "Lambda",
      parameters,
      ...(returnAnnotation === undefined ? {} : { returnAnnotation }),
      ...this.#lambdaDestructurings(destructurings),
      body,
      span: spanFrom(parameterStartSpan, body.span),
    };
    return {
      kind: "Let",
      // The binding crosses the module boundary — `Float.pow` has to resolve in
      // a consumer — while staying out of every bare scope: Constraints §4.6's
      // visibility rule, which the resolver's interface applies by the `widens`
      // field below rather than by this flag.
      exported: true,
      name: { ...first.member },
      widens: targets,
      value,
      span: spanFrom(start.span, value.span),
    };
  }

  #expectContextual(text: string, message: string): void {
    if (this.#atContextual(text)) this.#advance();
    else this.#error(message);
  }

  #parseVar(): Parsed.Item {
    const start = this.#advance();
    if (["LeftParen", "LeftBrace"].includes(this.#current().kind)) {
      this.#error("`var` binds a single name; destructure with `let` and copy");
      this.#synchronize(itemEnds);
      return { kind: "ErrorItem", span: spanFrom(start.span, this.#previous().span) };
    }
    const token = this.#takeName("NonUpperName", "`var` requires a non-uppercase-start name");
    if (token === undefined) {
      this.#synchronize(itemEnds);
      return { kind: "ErrorItem", span: spanFrom(start.span, this.#previous().span) };
    }
    let annotation: Parsed.TypeAnnotation | undefined;
    if (this.#at("Colon")) {
      this.#advance();
      annotation = this.#parseTypeAnnotation();
    }
    if (this.#expect("Equal", "expected `=` in `var` binding") === undefined) {
      this.#synchronize(itemEnds);
      return { kind: "ErrorItem", span: spanFrom(start.span, this.#previous().span) };
    }
    const value = this.#parseBodyExpression();
    return {
      kind: "Var",
      name: parsedName(token),
      ...(annotation === undefined ? {} : { annotation }),
      value,
      span: spanFrom(start.span, value.span),
    };
  }

  #parseBinding(
    bindingKind: "Let" | "Fun",
    exported: boolean,
    itemStart?: Source.Span,
  ): Parsed.Item {
    const start = this.#advance();
    const keyword = bindingKind === "Let" ? "let" : "fun";
    const nameToken = this.#takeName(
      "NonUpperName",
      `\`${keyword}\` requires a non-uppercase-start name`,
    );
    if (nameToken === undefined) {
      this.#synchronize(itemEnds);
      return { kind: "ErrorItem", span: spanFrom(start.span, this.#previous().span) };
    }

    // *(#700.)* A fused `fun f(…) = …` **is** the one-member block, binder list
    // and all (Functions §7.3), so one production serves it and a block's member
    // lines — and the header-only rule is that production's shape rather than a
    // test applied after the fact.
    if (bindingKind === "Fun") {
      return this.#parseFunDefinition(
        nameToken,
        exported,
        itemStart ?? start.span,
        undefined,
      );
    }

    let parameters: readonly Parsed.Parameter[] | undefined;
    let typeParameters: readonly Parsed.TypeParameter[] | undefined;
    let returnAnnotation: Parsed.TypeAnnotation | undefined;
    let bindingAnnotation: Parsed.TypeAnnotation | undefined;
    let parameterStartSpan: Source.Span | undefined;
    if (this.#at("Less")) {
      typeParameters = this.#parseTypeParameters();
    }
    let destructurings: readonly Destructuring[] = [];
    if (this.#at("LeftParen")) {
      parameterStartSpan = this.#current().span;
      ({ parameters, destructurings } = this.#parseParameters());
      if (this.#at("Colon")) {
        this.#advance();
        returnAnnotation = this.#parseTypeAnnotation();
      }
    } else if (this.#at("Colon")) {
      this.#advance();
      bindingAnnotation = this.#parseTypeAnnotation();
    }

    if (
      this.#expect("Equal", `expected \`=\` in \`${keyword}\` binding`) ===
      undefined
    ) {
      this.#synchronize(itemEnds);
      return { kind: "ErrorItem", span: spanFrom(start.span, this.#previous().span) };
    }

    const body: Parsed.Expr = this.#parseBodyExpression();
    // This is the one position Functions §4.2 permits `<...>` on a lambda, so a lambda
    // arriving here has its restriction satisfied. A header form (`parameters` present)
    // has its own binders already and never reaches the pending set.
    if (parameters === undefined) {
      this.#dischargeTypeParameterLambda(body);
      // *(#1047.)* A binding takes one binder list: on the name, or on the
      // lambda it binds — never both, since the two would be two spellings of
      // one declaration.
      const bound = Parsed.unwrapSyntacticValue(body);
      if (typeParameters !== undefined && bound.kind === "Lambda" && bound.typeParameters !== undefined) {
        const first = bound.typeParameters[0];
        const last = bound.typeParameters.at(-1);
        this.#errorAt(
          first === undefined || last === undefined ? bound.span : spanFrom(first.span, last.span),
          `\`${nameToken.text}\` already writes its binders on the name; a binding takes one binder list`,
        );
        // The lambda's list stands, so recovery reads the one spelling §4.2
        // always had and the name's list draws no second report.
        typeParameters = undefined;
      }
    }
    const value: Parsed.Expr = parameters === undefined
      ? body
      : {
          kind: "Lambda",
          parameters,
          ...(typeParameters === undefined ? {} : { typeParameters }),
          ...(returnAnnotation === undefined ? {} : { returnAnnotation }),
          ...this.#lambdaDestructurings(destructurings),
          body,
          span: spanFrom(parameterStartSpan ?? nameToken.span, body.span),
        };

    return {
      kind: "Let",
      exported,
      name: parsedName(nameToken),
      span: spanFrom(itemStart ?? start.span, value.span),
      ...(bindingAnnotation === undefined ? {} : { annotation: bindingAnnotation }),
      // *(#1047.)* Without a parameter list the binders are the binding's own,
      // scoped over its annotation and value (Functions §4.2).
      ...(parameters !== undefined || typeParameters === undefined ? {} : { typeParameters }),
      value,
    };
  }

  /**
   * A `fun` definition from its name on — the fused spelling and a block's
   * member lines alike (Functions §7.1, §7.3; #700).
   *
   * `block` is the head the member stands under, and `undefined` for the fused
   * spelling, whose own `<...>` list *is* its head's (§4.2's position
   * restriction). A member line's binder list is refused with the head advice
   * (§3.3) and then dropped, so recovery types the member as if it had been
   * written the legal way.
   */
  #parseFunDefinition(
    nameToken: Lexed.NameToken,
    exported: boolean,
    itemStart: Source.Span,
    block: Parsed.FunBlockHead | undefined,
  ): Parsed.Item {
    let typeParameters: readonly Parsed.TypeParameter[] | undefined;
    if (this.#at("Less")) {
      const binderStart = this.#current().span;
      const written = this.#parseTypeParameters();
      if (block === undefined) {
        typeParameters = written;
      } else {
        this.#errorAt(
          spanFrom(binderStart, this.#previous().span),
          "members take no binder lists; declare the variable on the block head: " +
            `\`fun<${written.map(writtenTypeParameter).join(", ")}>\``,
        );
      }
    }

    let parameters: readonly Parsed.Parameter[] | undefined;
    let returnAnnotation: Parsed.TypeAnnotation | undefined;
    let parameterStartSpan: Source.Span | undefined;
    let destructurings: readonly Destructuring[] = [];
    if (this.#at("LeftParen")) {
      parameterStartSpan = this.#current().span;
      ({ parameters, destructurings } = this.#parseParameters());
      if (this.#at("Colon")) {
        this.#advance();
        returnAnnotation = this.#parseTypeAnnotation();
      }
    }

    if (this.#expect("Equal", "expected `=` in `fun` binding") === undefined) {
      this.#synchronize(itemEnds);
      return { kind: "ErrorItem", span: spanFrom(itemStart, this.#previous().span) };
    }

    const body: Parsed.Expr = this.#parseBodyExpression();
    if (parameters === undefined) {
      // *(#700.)* There is no `fun name =` production. Each retired right-hand
      // side is a parse error carrying its own mechanical rewrite (§10's three
      // rows); the pending `<...>` lambda is discharged first so the refused
      // spelling draws one diagnostic rather than two.
      this.#dischargeTypeParameterLambda(body);
      this.#errorAt(
        spanFrom(itemStart, body.span),
        this.#retiredFunRightHandSide(nameToken.text, body),
      );
      return { kind: "ErrorItem", span: spanFrom(itemStart, body.span) };
    }

    const value: Parsed.LambdaExpr = {
      kind: "Lambda",
      parameters,
      ...(typeParameters === undefined ? {} : { typeParameters }),
      ...(returnAnnotation === undefined ? {} : { returnAnnotation }),
      ...this.#lambdaDestructurings(destructurings),
      body,
      span: spanFrom(parameterStartSpan ?? nameToken.span, body.span),
    };
    return {
      kind: "Fun",
      exported,
      name: parsedName(nameToken),
      value,
      ...(block === undefined ? {} : { block }),
      span: spanFrom(itemStart, value.span),
    };
  }

  /**
   * Functions §10's three retirement rows, chosen by what the refused
   * right-hand side actually is (#700).
   *
   * The rewrites are mechanical where the source supplies the material — the
   * lambda's own parameters — and name an invented binder where it does not: a
   * match function has no parameter to read, which is exactly the "naming
   * parameter and scrutinee" the row asks for.
   *
   * Read through the pure wrappers, because they change nothing about what the
   * right-hand side is: `fun f = ((x) => x)` and a right-hand side written on
   * the following line are the lambda spelling, and deserve its rewrite rather
   * than the catch-all.
   */
  #retiredFunRightHandSide(name: string, body: Parsed.Expr): string {
    const value = Parsed.unwrapSyntacticValue(body);
    if (this.#matchFunctions.has(value)) {
      return `${FUN_HEADER_ONLY}; write \`fun ${name}(x) = match x …\` — a match ` +
        "function stays legal on a `let` and at call sites";
    }
    if (value.kind === "Lambda") {
      const written = value.parameters
        .map((parameter) => displayParameterName(parameter.name.text))
        .join(", ");
      return `${FUN_HEADER_ONLY}; write \`fun ${name}(${written}) = …\``;
    }
    return `${FUN_HEADER_ONLY}; write \`fun ${name}(params) = …\`, or bind the ` +
      "value with `let`";
  }

  #parseTypeParameters(): readonly Parsed.TypeParameter[] {
    this.#advance();
    const parameters: Parsed.TypeParameter[] = [];
    const seen = new Set<string>();
    while (this.#skipItemlessCommas() && !this.#at("Greater") && !this.#at("Eof")) {
      const token = this.#takeName("NonUpperName", "type parameters must be non-uppercase-start names");
      if (token === undefined) break;
      const name = parsedName(token as Lexed.NameToken);
      if (seen.has(name.text)) this.#errorAt(name.span, `duplicate type parameter \`${name.text}\``);
      seen.add(name.text);
      if (!this.#at("Colon")) {
        parameters.push({ name, constraints: [], span: name.span });
        if (!this.#at("Comma")) break;
        this.#advance();
        continue;
      }
      this.#advance();
      const constraints = this.#parseConstraintList();
      parameters.push({
        name,
        constraints,
        span: spanFrom(name.span, constraints.at(-1)?.span ?? name.span),
      });
      if (!this.#at("Comma")) break;
      this.#advance();
    }
    this.#expect("Greater", "expected `>` after type parameters");
    return parameters;
  }

  #parseDerives(): readonly Parsed.Name[] {
    if (!this.#atContextual("derives")) return [];
    this.#advance();
    const derives: Parsed.Name[] = [];
    const parenthesized = this.#at("LeftParen");
    if (parenthesized) this.#advance();
    while (!this.#at("Eof")) {
      if (parenthesized) {
        this.#skipItemlessCommas();
        // A list may end with a comma after its last item (Lexer & Layout §7).
        if (derives.length > 0 && this.#at("RightParen")) break;
      }
      const token = this.#takeName("UpperName", "`derives` requires a constraint name");
      if (token === undefined) break;
      const name = parsedName(token);
      if (derives.some(({ text }) => text === name.text)) {
        this.#errorAt(name.span, `\`${name.text}\` appears more than once in \`derives\``);
      }
      derives.push(name);
      if (!parenthesized || !this.#at("Comma")) break;
      this.#advance();
    }
    if (parenthesized) this.#expect("RightParen", "expected `)` after `derives` constraints");
    return derives;
  }

  /**
   * An intrinsic `type` row's parameter list (`spec/intrinsics.md` §3.3, #927):
   * `type buffer as Buffer(a)`. Arity 0 is spelled with no list at all, which is
   * why the caller asks whether the paren is there rather than this method
   * answering an empty one.
   *
   * The head takes variance claims **by the opaque-declaration rule** (§3.3, the
   * generalization doc §6.2/§6.4): a bare parameter is the empty claim and means
   * invariant everywhere, the home module included, and a written `+`/`-` is a
   * claim the compiler holds the lowering to under §4.2's parametricity
   * obligation. There is no representation for §6.3 to verify it against, so it
   * is *trusted* exactly as the compiler-side claim table's trusted rows are —
   * no verification pass exists or should. `#takeVarianceSigil` is asked with
   * `opaque` true for that reason: the refusal it carries is for a *transparent*
   * declaration, whose variance is inferred, and a door row is neither.
   *
   * `Buffer(a)` writes no sigil, being genuinely invariant; `Node(+a)` writes one
   * at its scheduled migration (§9.2).
   */
  #parseIntrinsicTypeParameters(): readonly Parsed.DeclaredTypeParameter[] {
    this.#advance();
    const parameters: Parsed.DeclaredTypeParameter[] = [];
    const seen = new Set<string>();
    while (!this.#at("RightParen") && !this.#at("Eof")) {
      const sigil = this.#takeVarianceSigil(true);
      const parameter = this.#takeName(
        "NonUpperName",
        "intrinsic type parameters must be non-uppercase-start names",
      );
      if (parameter === undefined) break;
      const name = parsedName(parameter);
      if (seen.has(name.text)) {
        this.#errorAt(name.span, `duplicate type parameter \`${name.text}\``);
      }
      seen.add(name.text);
      parameters.push({
        name: name.text,
        ...(sigil === undefined ? {} : { claim: sigil.claim }),
        span: sigil === undefined ? name.span : spanFrom(sigil.span, name.span),
      });
      if (!this.#at("Comma")) break;
      this.#advance();
    }
    this.#expect("RightParen", "expected `)` after intrinsic type parameters");
    return parameters;
  }

  /**
   * A variance sigil at a type-parameter position (Declarations Preamble §2.1).
   * `+a` and `-a` are legal only on a parameterized `opaque` record or
   * union: what crosses an opaque boundary must be declared, and there is
   * nothing to declare where the definition is public (closure doc §6.1, §9.6).
   *
   * The sigil is consumed either way, so the parameter after it still parses and
   * the author gets one report rather than a cascade.
   *
   * That covers a sigil, and only a sigil. `Box(++a)` is not a doubled one —
   * `++` is the concatenation operator's own token (Lexer §3) — so it never
   * reaches here and recovers as any other token that cannot start a parameter
   * would, with the parameter list's ordinary messages. There is no doubled
   * sigil in the grammar to report better.
   *
   * The gate is `opaque`, and after #590 that is the whole of it: the word fills
   * the head's visibility slot by itself, so `opaque` *is* the crossing and there
   * is no second flag to consult. (Before #590 the gate read the same, because
   * the keyword only ever followed `export`; Preamble §2.1 now says plainly what
   * the code always tested — "only on an `opaque` declaration".)
   */
  #takeVarianceSigil(
    opaque: boolean,
  ): { readonly claim: "co" | "contra"; readonly span: Source.Span } | undefined {
    if (!this.#at("Plus") && !this.#at("Minus")) return undefined;
    const claim = this.#at("Plus") ? "co" : "contra";
    const token = this.#advance();
    if (opaque) return { claim, span: token.span };
    // Declarations Preamble §2.1's normative text, verbatim. A second exit —
    // "or declare this type `opaque`" — reads helpful and is not: it
    // invites an author to change what a type *is* to satisfy a sigil they had
    // no reason to write, and the Preamble already named the rewrite.
    this.#errorAt(
      token.span,
      `variance is inferred for transparent types; remove the \`${claim === "co" ? "+" : "-"}\``,
    );
    return undefined;
  }

  /**
   * A sigil written at a *use* site. Variance is a property of the constructor,
   * fixed once at its declaration; it is not part of any type expression, so
   * there is no "dropping" a sigil at an annotation — no annotation ever carries
   * one (closure doc §5.4).
   *
   * Called from one place: a constructor's argument list. That is the only
   * position where a sigil is close enough to legal to be worth a bespoke
   * message — elsewhere (`+` before a bare type name, say) `+` is an operator
   * token and the ordinary expected-a-type diagnostic already fires.
   *
   * The message names one rewrite and shows no corrected spelling. It used to
   * append ``write `Box(Int)` ``, built from the token after the sigil, which is
   * the whole argument list only at arity 1: `Pair(+Int, String)` was told to
   * write `Pair(Int)`, and three of the four shapes the 2026-08-01 cold review
   * tried produced a fresh error when applied. Declarations Preamble §2.1 struck
   * the clause (closure doc §13.5) rather than have the parser re-print an
   * argument list it holds only as kind-tagged tokens: with the caret on the
   * sigil, "remove the `+`" is already an exact single-token edit, correct at
   * every arity and nesting depth.
   */
  #rejectVarianceSigilAtUse(): void {
    if (!this.#at("Plus") && !this.#at("Minus")) return;
    const sigil = this.#at("Plus") ? "+" : "-";
    // Declarations Preamble §2.1's diagnostics row, verbatim.
    this.#errorAt(
      this.#advance().span,
      `remove the \`${sigil}\` — variance is declared on the type's declaration, ` +
        "never written at a use site",
    );
  }

  /**
   * The same, where no declaration form admits a sigil at all (`type`). One
   * message for all three forms, as Declarations Preamble §2.1 writes it: an
   * alias is transparent by definition, so the reason is the reason given.
   */
  #rejectVarianceSigil(): void {
    if (!this.#at("Plus") && !this.#at("Minus")) return;
    const sigil = this.#at("Plus") ? "+" : "-";
    this.#errorAt(
      this.#advance().span,
      `variance is inferred for transparent types; remove the \`${sigil}\``,
    );
  }

  #parseTypeAlias(exported: boolean, itemStart?: Source.Span): Parsed.Item {
    const start = this.#advance();
    const nameToken = this.#takeName("UpperName", "`type` requires an uppercase type name");
    if (nameToken === undefined) {
      this.#synchronize(itemEnds);
      return { kind: "ErrorItem", span: spanFrom(start.span, this.#previous().span) };
    }
    const parameters: Parsed.Name[] = [];
    if (this.#at("LeftParen")) {
      this.#advance();
      const seen = new Set<string>();
      while (this.#skipItemlessCommas() && !this.#at("RightParen") && !this.#at("Eof")) {
        this.#rejectVarianceSigil();
        const token = this.#takeName("NonUpperName", "alias parameters must be non-uppercase-start names");
        if (token === undefined) break;
        const parameter = parsedName(token);
        if (seen.has(parameter.text)) this.#errorAt(parameter.span, `duplicate type parameter \`${parameter.text}\``);
        seen.add(parameter.text);
        parameters.push(parameter);
        if (!this.#at("Comma")) break;
        this.#advance();
      }
      this.#expect("RightParen", "expected `)` after alias parameters");
      if (parameters.length === 0) this.#errorAt(nameToken.span, "generic alias parameter list cannot be empty");
    }
    this.#expect("Equal", "expected `=` after type alias name");
    const annotation = this.#parseTypeAnnotation(true);
    if (annotation === undefined) {
      this.#synchronize(itemEnds);
      return { kind: "ErrorItem", span: spanFrom(itemStart ?? start.span, this.#previous().span) };
    }
    return {
      kind: "TypeAlias",
      exported,
      name: parsedName(nameToken),
      parameters,
      annotation,
      span: spanFrom(itemStart ?? start.span, annotation.span),
    };
  }

  #parseUnion(exported: boolean, itemStart?: Source.Span, opaque = false): Parsed.Item {
    const start = this.#advance();
    const nameToken = this.#takeName(
      "UpperName",
      "`union` requires an uppercase type name",
    );
    if (nameToken === undefined) {
      this.#synchronize(itemEnds);
      return { kind: "ErrorItem", span: spanFrom(start.span, this.#previous().span) };
    }
    const parameters: Parsed.Name[] = [];
    const declaredParameters: Parsed.DeclaredTypeParameter[] = [];
    if (this.#at("LeftParen")) {
      this.#advance();
      const seen = new Set<string>();
      while (this.#skipItemlessCommas() && !this.#at("RightParen") && !this.#at("Eof")) {
        const sigil = this.#takeVarianceSigil(opaque);
        const parameter = this.#takeName(
          "NonUpperName",
          "union type parameters must be non-uppercase-start names",
        );
        if (parameter === undefined) break;
        const name = parsedName(parameter);
        if (seen.has(name.text)) {
          this.#errorAt(name.span, `duplicate type parameter \`${name.text}\``);
        }
        seen.add(name.text);
        parameters.push(name);
        declaredParameters.push({
          name: name.text,
          ...(sigil === undefined ? {} : { claim: sigil.claim }),
          span: sigil === undefined ? name.span : spanFrom(sigil.span, name.span),
        });
        if (!this.#at("Comma")) break;
        this.#advance();
      }
      this.#expect("RightParen", "expected `)` after union type parameters");
      if (parameters.length === 0) {
        this.#errorAt(nameToken.span, "generic union parameter list cannot be empty");
      }
    }
    const derives = this.#parseDerives();
    if (this.#expect("Equal", "expected `=` after union name") === undefined) {
      this.#synchronize(itemEnds);
      return { kind: "ErrorItem", span: spanFrom(start.span, this.#previous().span) };
    }
    // An alternative begins at its leading `|`, or at the constructor name
    // where no `|` precedes (§4.2) — so the offset a doc block would match is
    // captured before either is consumed.
    let alternative = this.#current().span.start.offset;
    if (this.#at("Bar")) this.#advance();

    const constructors: Parsed.Constructor[] = [];
    while (!itemEnds.has(this.#current().kind)) {
      const constructor = this.#takeName(
        "UpperName",
        "union constructors must be uppercase-start names",
      );
      if (constructor === undefined) {
        this.#synchronize(itemEnds);
        return { kind: "ErrorItem", span: spanFrom(start.span, this.#previous().span) };
      }
      const name = parsedName(constructor);
      const slots: Parsed.ConstructorSlot[] = [];
      let end = name.span;
      if (this.#at("LeftParen")) {
        const opening = this.#advance();
        while (!this.#at("RightParen") && !this.#at("Eof")) {
          const slotStart = this.#current();
          let slotName: Parsed.Name | undefined;
          if (slotStart.kind === "NonUpperName" && this.#peek(1).kind === "Colon") {
            this.#keywordLabels.add(this.#index);
            this.#advance();
            this.#advance();
            slotName = parsedName(slotStart);
          }
          const annotation = this.#parseTypeAnnotation(true);
          if (annotation === undefined) {
            this.#synchronize(new Set(["Comma", "RightParen", ...structuralEnds]));
            break;
          }
          slots.push({
            ...(slotName === undefined ? {} : { name: slotName }),
            annotation,
            span: spanFrom(slotStart.span, annotation.span),
          });
          if (!this.#at("Comma")) break;
          this.#advance();
        }
        const closing = this.#expect("RightParen", "expected `)` after constructor payload");
        end = closing?.span ?? slots.at(-1)?.span ?? opening.span;
        if (slots.length === 0) this.#errorAt(opening.span, "constructor payload cannot be empty");
        const named = slots.filter((slot) => slot.name !== undefined);
        if (named.length !== 0 && named.length !== slots.length) {
          this.#errorAt(opening.span, "constructor payload slots must be all named or all unnamed");
        }
        const names = new Set<string>();
        for (const slot of named) {
          const text = slot.name!.text;
          if (text === "tag") this.#errorAt(slot.name!.span, "`tag` is reserved for union discrimination");
          if (names.has(text)) this.#errorAt(slot.name!.span, `duplicate payload slot \`${text}\``);
          names.add(text);
        }
      }
      constructors.push({ name, slots, span: spanFrom(name.span, end) });
      // Constructor documentation rides the constructor, whose identity
      // downstream is its declared name (§7.1: it emits on the materialized
      // constructor, not on the union type's arm).
      this.#docs.attach(alternative, name.span, [name.span]);
      if (!this.#at("Bar")) break;
      alternative = this.#current().span.start.offset;
      this.#advance();
    }
    if (constructors.length === 0) {
      this.#errorAt(nameToken.span, "a union needs at least one constructor");
    }
    return {
      kind: "Union",
      exported,
      opaque,
      name: parsedName(nameToken),
      parameters,
      declaredParameters,
      derives,
      constructors,
      span: spanFrom(
        itemStart ?? start.span,
        constructors.at(-1)?.span ?? nameToken.span,
      ),
    };
  }

  /**
   * `[export] extern enum T = "up" as Up | "down" as Down` — the **literal
   * form** of a foreign enum (Foreign Enums §2.4), and the FFI's one module-free
   * `extern` head (Part 4 §2.2).
   *
   * The item produced is a `Union`: the form *is* a closed nominal union inside
   * Hexagon — its local type name, its constructor namespace, matching,
   * exhaustiveness, reachability and derivation are the ordinary union's, and
   * §2.4 says so in as many words. What marks it is `externEnum` on the item and
   * a `literal` on each constructor: the runtime values are the declaration's
   * own rather than Unions §6's tagged objects, which only emission and the
   * `.d.ts` face read.
   *
   * Type parameters are the one thing the ordinary union head has that is
   * refused here rather than parsed, because a foreign enum is monomorphic
   * (§2.1). The list is read and refused, so the members after it still parse
   * and the author gets one report.
   *
   * `opaque` never reaches this method. `#atOpaqueSubject` admits `record` and
   * `union` alone, so `export opaque extern enum` draws that method's own
   * refusal — "`opaque` applies to `record` and `union` declarations" — and the
   * declaration below it is still read here, one diagnostic and no cascade. A
   * bare `opaque extern enum` is not a head at all: `#atOpaqueHead` does not
   * admit `extern`, so the line falls out of the item grammar exactly as it did
   * before this form existed.
   *
   * `externSpan` is the `extern` token, already consumed by the caller; the
   * current token is the contextual `enum`.
   */
  #parseExternEnum(
    externSpan: Source.Span,
    exported: boolean,
    itemStart?: Source.Span,
  ): Parsed.Item {
    const start = itemStart ?? externSpan;
    this.#advance();
    const nameToken = this.#takeName(
      "UpperName",
      "`extern enum` requires an uppercase type name",
    );
    if (nameToken === undefined) {
      this.#synchronize(itemEnds);
      return { kind: "ErrorItem", span: spanFrom(start, this.#previous().span) };
    }
    if (this.#at("LeftParen")) {
      // §2.1's monomorphism, refused at the list rather than at the `(`: the
      // whole list is consumed so the `=` and the members below still parse.
      const opening = this.#advance();
      while (!this.#at("RightParen") && !this.#at("Eof") && !itemEnds.has(this.#current().kind)) {
        this.#advance();
      }
      const closing = this.#expect("RightParen", "expected `)` after type parameters");
      this.#errorAt(
        spanFrom(opening.span, closing?.span ?? opening.span),
        "a foreign enum is monomorphic; `extern enum` takes no type parameters",
      );
    }
    const derives = this.#parseDerives();
    if (this.#expect("Equal", "expected `=` after the enum name") === undefined) {
      this.#synchronize(itemEnds);
      return { kind: "ErrorItem", span: spanFrom(start, this.#previous().span) };
    }
    // A member begins at its leading `|`, or at the value where none precedes —
    // the union's own rule for where a doc block attaches (§4.2).
    let alternative = this.#current().span.start.offset;
    if (this.#at("Bar")) this.#advance();

    const constructors: Parsed.Constructor[] = [];
    let recoveredMember = false;
    /** The member that first named each value, keyed as `Object.is` sees it. */
    const values = new Map<string, Parsed.Name>();
    while (!itemEnds.has(this.#current().kind)) {
      const value = this.#parseForeignLiteral();
      if (value === undefined) {
        this.#synchronize(itemEnds);
        return { kind: "ErrorItem", span: spanFrom(start, this.#previous().span) };
      }
      if (!this.#atContextual("as")) {
        // Two faults meet here and are told apart by what follows the value.
        // A **name**, a `|`, or the item's end means the author wrote a value
        // and no `as`, which §2.4 refuses outright: "`as` is mandatory. Every
        // value is written", and no member is ever named by its constructor's
        // spelling, so there is no shorter form to recover into and the rewrite
        // shows the whole member. The name case is the commonest of the three —
        // `"up" Up`, where the author wrote both halves and dropped the word
        // between them — and it is the one that most needs the sentence about
        // `as` rather than one about literals, since the value they wrote *is* a
        // literal. Anything else means the value was the head of an
        // *expression*, which is the other thing §2.4 refuses, in the sentence
        // that names what may stand there.
        const bare = this.#at("UpperName") || this.#at("Bar") ||
          itemEnds.has(this.#current().kind);
        this.#errorAt(
          bare ? value.span : this.#current().span,
          bare ? "every literal enum member is named: `\"up\" as Up`" : LITERAL_ENUM_MEMBER,
        );
        this.#synchronize(itemEnds);
        return { kind: "ErrorItem", span: spanFrom(start, this.#previous().span) };
      }
      this.#advance();
      const constructor = this.#takeName(
        "UpperName",
        "union constructors must be uppercase-start names",
      );
      if (constructor === undefined) {
        this.#synchronize(itemEnds);
        return { kind: "ErrorItem", span: spanFrom(start, this.#previous().span) };
      }
      const name = parsedName(constructor);
      if (this.#at("LeftParen")) {
        // §2.1: "The body permits nullary members only." The list is consumed
        // so the members after it still parse, and the rewrite names the
        // declaration that *does* carry structure.
        const opening = this.#advance();
        let depth = 1;
        while (depth > 0 && !this.#at("Eof") && !itemEnds.has(this.#current().kind)) {
          if (this.#at("LeftParen")) depth += 1;
          else if (this.#at("RightParen")) depth -= 1;
          this.#advance();
        }
        this.#errorAt(
          spanFrom(opening.span, this.#previous().span),
          "foreign enums contain stable values only; use `extern type` plus " +
            "explicit operations for structured foreign values",
        );
      }
      if (value.recovered === true) recoveredMember = true;
      else {
        const key = foreignLiteralKey(value.literal);
        const first = values.get(key);
        if (first === undefined) values.set(key, name);
        else {
          // §2.4's duplicate-value refusal, naming both members. `-0` was folded
          // to `0` when the literal was read, so `0 as A | -0 as B` arrives here
          // as one key and is refused — which is what keeps a signed zero out of
          // §4's `switch`.
          this.#diagnostics.add({
            severity: "error",
            message:
              `\`${first.text}\` already names this value; a literal enum's ` +
              "members are distinct under `Object.is`",
            primary: value.span,
            labels: [{ span: first.span, message: "the member that names it" }],
          });
        }
        constructors.push({
          name,
          slots: [],
          literal: value.literal,
          span: spanFrom(value.span, name.span),
        });
      }
      this.#docs.attach(alternative, name.span, [name.span]);
      if (!this.#at("Bar")) break;
      alternative = this.#current().span.start.offset;
      this.#advance();
    }
    if (constructors.length === 0 && !recoveredMember) {
      this.#errorAt(nameToken.span, "a literal enum needs at least one member");
    }
    return {
      kind: "Union",
      exported,
      opaque: false,
      name: parsedName(nameToken),
      parameters: [],
      declaredParameters: [],
      derives,
      constructors,
      externEnum: true,
      span: spanFrom(start, constructors.at(-1)?.span ?? nameToken.span),
    };
  }

  /**
   * Foreign Enums §2.1's **object-reading** `extern enum`, one row of an
   * `extern from` block: `enum Key as Direction derives (Eq, Show) = ARROW_UP as
   * Up | ARROW_DOWN as Down`.
   *
   * The answer is a `UnionItem`, hoisted out of the block by the caller. Inside
   * Hexagon this *is* an ordinary nominal union — its type name, its constructor
   * namespace, matching, exhaustiveness, reachability and derivation are the
   * ordinary union's, and §1 says so in as many words — and what marks it is
   * `externEnum` on the item, `foreign` carrying the block's specifier and the
   * enum object's export name, and a `foreignName` on each constructor. Only
   * emission and the `.d.ts` face read them.
   *
   * Both halves of a member are foreign-first, as everywhere else in `extern`
   * (Part 4 §3.2): the foreign property is any ECMAScript identifier — an
   * `UpperName` or a `NonUpperName` token — and `as` gives it a local
   * constructor, which §2.2 requires to be uppercase-start. A lowercase property
   * with no `as` is therefore refused with the alias as its rewrite, exactly as
   * an ill-spelled foreign `fun` or `type` is.
   *
   * `start` is the row's first token, `enum` already consumed.
   */
  #parseForeignEnum(
    start: Source.Span,
    exported: boolean,
    specifier: string,
  ): Parsed.UnionItem | undefined {
    const abandon = (): undefined => {
      this.#synchronize(new Set(["VSep", "VClose", "Eof"]));
      return undefined;
    };
    const typeIndex = this.#index;
    const typeToken = this.#takeAnyName("`enum` requires a foreign type name");
    if (typeToken === undefined) return abandon();
    const foreignName = parsedName(typeToken);
    let localName = foreignName;
    let aliased = false;
    if (this.#atContextual("as")) {
      this.#advance();
      const alias = this.#takeName(
        "UpperName",
        "expected an uppercase-start local type name after `as`",
      );
      if (alias === undefined) return abandon();
      localName = parsedName(alias);
      aliased = true;
    }
    // Part 4 §3.2's reservation half, exactly as `#parseExternDeclaration`
    // spends it: the foreign side of an `as` is not a Hexagon name seat and is
    // exempted, while an unaliased seat is both sides at once and takes the
    // alias rewrite rather than a rename, which would read a different export.
    let reservedForeignSeat = false;
    if (foreignName.text.startsWith("__")) {
      this.#reservedNameExemptions.add(typeIndex);
      if (!aliased) {
        reservedForeignSeat = true;
        this.#errorAt(
          foreignName.span,
          `foreign type \`${foreignName.text}\` uses the reserved \`__\` prefix; bind it ` +
            `with an alias: \`enum ${foreignName.text} as ${upperInitial(foreignName.text.replace(/^_+/, ""))}\``,
        );
      }
    }
    // One rewrite per seat, as on the `type` row above: the reservation message
    // has already asked for the alias this would ask for a second time.
    if (localName.startClass !== "upper" && !reservedForeignSeat) {
      this.#errorAt(
        localName.span,
        `foreign type \`${foreignName.text}\` needs an uppercase-start local alias; write ` +
          `\`enum ${foreignName.text} as ${upperInitial(localName.text)}\``,
      );
    }
    if (this.#at("LeftParen") || this.#at("Less")) {
      // §2.1's monomorphism. The list is consumed so the `=` and the members
      // below still parse, and the author gets one report.
      const opening = this.#advance();
      const closing = opening.kind === "LeftParen" ? "RightParen" as const : "Greater" as const;
      while (!this.#at(closing) && !this.#at("Eof") && !itemEnds.has(this.#current().kind)) {
        this.#advance();
      }
      const end = this.#at(closing) ? this.#advance() : this.#previous();
      this.#errorAt(
        spanFrom(opening.span, end.span),
        "a foreign enum is monomorphic; `extern enum` takes no type parameters",
      );
    }
    const derives = this.#parseDerives();
    if (this.#expect("Equal", "expected `=` after the enum name") === undefined) {
      return abandon();
    }
    // A member begins at its leading `|`, or at the name where none precedes —
    // the union's own rule for where a doc block attaches (§4.2).
    let alternative = this.#current().span.start.offset;
    if (this.#at("Bar")) this.#advance();

    const constructors: Parsed.Constructor[] = [];
    /** The first member reading each foreign property (§2.2's duplicate rule). */
    const members = new Map<string, Parsed.Name>();
    while (!itemEnds.has(this.#current().kind)) {
      if (this.#atForeignLiteral()) {
        // §2.4, and §9 test 17: the two forms differ in *where the values come
        // from*, and a block reads them. A literal here is the module-scope
        // head written in the wrong place, so the rewrite is that head.
        this.#errorAt(this.#current().span, FOREIGN_ENUM_LITERAL_MEMBER);
        return abandon();
      }
      const memberIndex = this.#index;
      const memberToken = this.#takeAnyName(
        "a foreign enum member names a property of the enum object",
      );
      if (memberToken === undefined) return abandon();
      const member = parsedName(memberToken);
      let constructor = member;
      let memberAliased = false;
      if (this.#atContextual("as")) {
        this.#advance();
        const alias = this.#takeName(
          "UpperName",
          "union constructors must be uppercase-start names",
        );
        if (alias === undefined) return abandon();
        constructor = parsedName(alias);
        memberAliased = true;
      }
      let reservedMemberSeat = false;
      if (member.text.startsWith("__")) {
        this.#reservedNameExemptions.add(memberIndex);
        if (!memberAliased) {
          reservedMemberSeat = true;
          this.#errorAt(
            member.span,
            `foreign member \`${member.text}\` uses the reserved \`__\` prefix; bind it ` +
              `with an alias: \`${member.text} as ${upperInitial(member.text.replace(/^_+/, ""))}\``,
          );
          return abandon();
        }
      }
      if (constructor.startClass !== "upper" && !reservedMemberSeat) {
        // §2.2: local constructor names are uppercase-start, and the foreign
        // property is not renamed to make one — it is aliased, which is the
        // repair every other ill-spelled foreign name takes.
        this.#errorAt(
          member.span,
          `\`${member.text}\` names a foreign property; give it a constructor name: ` +
            `\`${member.text} as ${upperInitial(member.text)}\``,
        );
        return abandon();
      }
      if (this.#at("LeftParen")) {
        // §2.1: "The body permits nullary members only." The list is consumed so
        // the members after it still parse.
        const opening = this.#advance();
        let depth = 1;
        while (depth > 0 && !this.#at("Eof") && !itemEnds.has(this.#current().kind)) {
          if (this.#at("LeftParen")) depth += 1;
          else if (this.#at("RightParen")) depth -= 1;
          this.#advance();
        }
        this.#errorAt(
          spanFrom(opening.span, this.#previous().span),
          "foreign enums contain stable values only; use `extern type` plus " +
            "explicit operations for structured foreign values",
        );
      }
      const first = members.get(member.text);
      if (first === undefined) members.set(member.text, constructor);
      else {
        // §2.2's repeated-member refusal, naming both. The repeated *local*
        // constructor is the ordinary union's own duplicate-constructor error,
        // which this form inherits along with the rest of the namespace rules.
        this.#diagnostics.add({
          severity: "error",
          message: `\`${member.text}\` is read twice; a foreign enum reads each member once`,
          primary: member.span,
          labels: [{ span: first.span, message: `first read here, as \`${first.text}\`` }],
        });
      }
      constructors.push({
        name: constructor,
        slots: [],
        foreignName: member,
        span: spanFrom(member.span, constructor.span),
      });
      this.#docs.attach(alternative, constructor.span, [constructor.span]);
      if (!this.#at("Bar")) break;
      alternative = this.#current().span.start.offset;
      this.#advance();
    }
    if (constructors.length === 0) {
      this.#errorAt(localName.span, "a foreign enum needs at least one member");
    }
    return {
      kind: "Union",
      exported,
      opaque: false,
      name: localName,
      parameters: [],
      declaredParameters: [],
      derives,
      constructors,
      externEnum: true,
      foreign: { specifier, name: foreignName },
      span: spanFrom(start, constructors.at(-1)?.span ?? localName.span),
    };
  }

  /**
   * Whether a literal stands where an object-reading enum expects a member
   * name — every one of the six kinds §2.4 admits, plus the float it refuses, so
   * a value in this position draws the form's own message rather than a name
   * error.
   *
   * Two of the six are read by **text** rather than by token kind, exactly as
   * `#parseForeignLiteral` reads them: `null` and `undefined` are ordinary
   * `NonUpperName`s everywhere else in the grammar (FFI Part 2 §2.2 admits no
   * ambient nullish value), so a kind test alone would let them through as
   * foreign property names — and `enum Slot = null as Missing` would then read
   * `Slot.null`, binding JavaScript `undefined` and reaching §3 rule 4's
   * forbidden state with no diagnostic at all.
   *
   * The cost is that a foreign property genuinely named `null` has no spelling
   * here. That is the trade §2.4 already makes for `true` and `false`, which are
   * equally legal property names and are equally refused: in this one position
   * the six words name the literal form, and the rewrite says where to write it.
   */
  #atForeignLiteral(): boolean {
    const token = this.#current();
    if (token.kind === "NonUpperName") {
      return token.text === "null" || token.text === "undefined";
    }
    return token.kind === "String" || token.kind === "Integer" ||
      token.kind === "Float" || token.kind === "Minus" ||
      token.kind === "True" || token.kind === "False";
  }

  /**
   * One literal `extern enum` member value (Foreign Enums §2.4) — a string, an
   * integer with its sign folded in, `true`, `false`, `null`, or `undefined`.
   *
   * Four of those spellings are read here and nowhere else in the grammar.
   * `true`/`false` are hard keywords whose only other role is the #147 redirect
   * to `True`/`False`; §2.4 is the one position where they name JavaScript
   * booleans, and no redirect fires. `null` and `undefined` are ordinary
   * `NonUpperName`s everywhere else — Hexagon admits no ambient nullish value
   * (FFI Part 2 §2.2) — and name the JavaScript values only here.
   *
   * The sign is part of the integer as it is in a pattern (Pattern Matching
   * §2.5): a member list contains no operators, so there is no unary minus to
   * collide with.
   */
  #parseForeignLiteral():
    | { readonly literal: ForeignLiteral; readonly recovered?: never; readonly span: Source.Span }
    | { readonly recovered: true; readonly span: Source.Span }
    | undefined
  {
    const token = this.#current();
    if (token.kind === "String") {
      this.#advance();
      if (token.parts.some(({ kind }) => kind === "Interpolation")) {
        this.#errorAt(token.span, LITERAL_ENUM_MEMBER);
        return undefined;
      }
      const value = token.parts
        .map((part) => part.kind === "Text" ? part.value : "")
        .join("");
      return { literal: { kind: "String", value }, span: token.span };
    }
    if (token.kind === "Integer" || (token.kind === "Minus" && this.#peek(1).kind === "Integer")) {
      const negative = token.kind === "Minus";
      if (negative) this.#advance();
      const integer = this.#advance() as Lexed.IntegerToken;
      const span = spanFrom(token.span, integer.span);
      if (integer.recovered === true) {
        // The literal foreign-enum form excludes BigInt, so appending `n` is not
        // a repair here. Consume the recovery token, but offer no invalid edit.
        this.#errorAt(span, "integer literal exceeds Int range");
        return { recovered: true, span };
      }
      const magnitude = Number(integer.decimal.replaceAll("_", ""));
      // `-0` denotes `0` (§2.4): the value stored is the one `Object.is` sees,
      // so the two spellings of zero collide in the duplicate check above and
      // no signed zero ever reaches a `switch` case.
      const value = negative && magnitude !== 0 ? -magnitude : magnitude;
      // A non-decimal member keeps its spelling for emission. Zero drops the
      // sign, as the value does: JavaScript reads `-0x0` as `-0`.
      const written = integer.written === undefined
        ? undefined
        : negative && magnitude !== 0 ? `-${integer.written}` : integer.written;
      return {
        literal: { kind: "Integer", value, ...(written === undefined ? {} : { written }) },
        span,
      };
    }
    if (token.kind === "True" || token.kind === "False") {
      this.#advance();
      return {
        literal: { kind: "Bool", value: token.kind === "True" },
        span: token.span,
      };
    }
    if (token.kind === "NonUpperName" && (token.text === "null" || token.text === "undefined")) {
      this.#advance();
      return {
        literal: token.text === "null" ? { kind: "Null" } : { kind: "Undefined" },
        span: token.span,
      };
    }
    this.#errorAt(token.span, LITERAL_ENUM_MEMBER);
    return undefined;
  }

  #parseRecordDeclaration(exported: boolean, itemStart?: Source.Span, opaque = false): Parsed.Item {
    const start = this.#advance();
    const nameToken = this.#takeName("UpperName", "`record` requires an uppercase type name");
    if (nameToken === undefined) {
      this.#synchronize(itemEnds);
      return { kind: "ErrorItem", span: spanFrom(start.span, this.#previous().span) };
    }
    const parameters: Parsed.Name[] = [];
    const declaredParameters: Parsed.DeclaredTypeParameter[] = [];
    if (this.#at("LeftParen")) {
      this.#advance();
      const seen = new Set<string>();
      while (this.#skipItemlessCommas() && !this.#at("RightParen") && !this.#at("Eof")) {
        const sigil = this.#takeVarianceSigil(opaque);
        const parameter = this.#takeName("NonUpperName", "record type parameters must be non-uppercase-start names");
        if (parameter === undefined) break;
        const name = parsedName(parameter);
        if (seen.has(name.text)) this.#errorAt(name.span, `duplicate type parameter \`${name.text}\``);
        seen.add(name.text);
        parameters.push(name);
        declaredParameters.push({
          name: name.text,
          ...(sigil === undefined ? {} : { claim: sigil.claim }),
          span: sigil === undefined ? name.span : spanFrom(sigil.span, name.span),
        });
        if (!this.#at("Comma")) break;
        this.#advance();
      }
      this.#expect("RightParen", "expected `)` after record type parameters");
      if (parameters.length === 0) this.#errorAt(nameToken.span, "generic record parameter list cannot be empty");
    }
    const derives = this.#parseDerives();
    if (this.#expect("Equal", "expected `=` after record name") === undefined ||
        this.#expect("LeftBrace", "expected `{` after record `=`") === undefined) {
      this.#synchronize(itemEnds);
      return { kind: "ErrorItem", span: spanFrom(start.span, this.#previous().span) };
    }
    const fields: Parsed.RecordTypeField[] = [];
    const seen = new Set<string>();
    while (!this.#at("RightBrace") && !this.#at("Eof")) {
      const fieldStart = this.#current().span.start.offset;
      const fieldToken = this.#takeFieldLabel("record fields must be non-uppercase-start names", false);
      if (fieldToken === undefined) break;
      this.#expect("Colon", "expected `:` after record field name");
      const annotation = this.#parseTypeAnnotation(true);
      if (annotation === undefined) break;
      const name = parsedName(fieldToken);
      if (seen.has(name.text)) this.#errorAt(name.span, `duplicate record field \`${name.text}\``);
      seen.add(name.text);
      const field = { name, annotation, span: spanFrom(name.span, annotation.span) };
      fields.push(field);
      this.#docs.attach(fieldStart, field.span, [name.span]);
      if (!this.#at("Comma")) break;
      this.#advance();
    }
    const closing = this.#expect("RightBrace", "expected `}` after record fields");
    return {
      kind: "RecordDeclaration",
      exported,
      opaque,
      name: parsedName(nameToken),
      parameters,
      declaredParameters,
      derives,
      fields,
      span: spanFrom(
        itemStart ?? start.span,
        closing?.span ?? fields.at(-1)?.span ?? nameToken.span,
      ),
    };
  }

  /**
   * `exception Name(slots)` and `fault Name(slots)` (Exceptions §2): two head
   * words, one grammar. The caller has checked that one of the two is here.
   */
  #parseException(exported: boolean, itemStart?: Source.Span): Parsed.Item {
    const fault = !this.#at("Exception");
    const start = this.#advance();
    const nameToken = this.#takeName(
      "UpperName",
      `\`${fault ? "fault" : "exception"}\` requires an uppercase-start name`,
    );
    if (nameToken === undefined) {
      this.#synchronize(itemEnds);
      return { kind: "ErrorItem", span: spanFrom(start.span, this.#previous().span) };
    }
    this.#checkThrowableEnding(fault, start.span, parsedName(nameToken));
    const slots: Parsed.ConstructorSlot[] = [];
    let end = nameToken.span;
    if (this.#at("LeftParen")) {
      const opening = this.#advance();
      while (!this.#at("RightParen") && !this.#at("Eof")) {
        const slotStart = this.#current();
        let slotName: Parsed.Name | undefined;
        if (slotStart.kind === "NonUpperName" && this.#peek(1).kind === "Colon") {
          this.#keywordLabels.add(this.#index);
          this.#advance();
          this.#advance();
          slotName = parsedName(slotStart);
        }
        const annotation = this.#parseTypeAnnotation(true);
        if (annotation === undefined) break;
        slots.push({
          ...(slotName === undefined ? {} : { name: slotName }),
          annotation,
          span: spanFrom(slotStart.span, annotation.span),
        });
        if (!this.#at("Comma")) break;
        this.#advance();
      }
      const closing = this.#expect("RightParen", "expected `)` after exception payload");
      end = closing?.span ?? slots.at(-1)?.span ?? opening.span;
      if (slots.length === 0) this.#errorAt(opening.span, "a nullary exception is written without `()`");
      const named = slots.filter((slot) => slot.name !== undefined);
      if (named.length !== 0 && named.length !== slots.length) {
        this.#errorAt(opening.span, "exception payload slots must be all named or all unnamed");
      }
      const names = new Set<string>();
      for (const slot of named) {
        const name = slot.name!;
        if (name.text === "name") {
          this.#errorAt(
            name.span,
            "`name` is reserved as the exception's discriminant field; rename this field",
          );
        } else if (name.text === "stack") {
          this.#errorAt(
            name.span,
            "`stack` is reserved for the exception's stack trace; rename this field",
          );
        }
        if (names.has(name.text)) this.#errorAt(name.span, `duplicate payload slot \`${name.text}\``);
        names.add(name.text);
      }
    }
    return {
      kind: "Exception",
      exported,
      fault,
      name: parsedName(nameToken),
      slots,
      span: spanFrom(itemStart ?? start.span, end),
    };
  }

  /**
   * A fault's name ends in `Fault`, and only a fault's does (Exceptions §2):
   * enforced both ways, so the kind shows wherever the name does — in a catch
   * arm, in a stack trace, and at run time, where the ending *is* the kind
   * (§7.1).
   *
   * The rename is offered as a marker, not as edits: a rename that moved the
   * declaration alone would leave every use naming what no longer exists, and
   * the uses are the workspace's to find (`Diagnostic.renameRepair`). Where the
   * author meant the other head word, that repair is one edit, and it is this
   * tier's to write: an `exception` named `…Fault` may be a fault declared with
   * the wrong word. A `fault` without the ending is offered no such edit,
   * since the spec's row gives it the rename alone: "fault" is the word an
   * author reaches for deliberately.
   *
   * The declaration is kept either way, as the head word says it is, so one
   * misnamed throwable costs one report and its uses still resolve.
   */
  #checkThrowableEnding(fault: boolean, head: Source.Span, name: Parsed.Name): void {
    const ended = name.text.endsWith("Fault");
    if (fault === ended) return;
    if (fault) {
      // An `…Error` stem takes `Fault` in its place; a name that is only the
      // word keeps it, since an empty stem would offer `Fault` for `Error`.
      const newName = name.text.endsWith("Error") && name.text !== "Error"
        ? `${name.text.slice(0, -"Error".length)}Fault`
        : `${name.text}Fault`;
      this.#diagnostics.add({
        severity: "error",
        message: `a fault's name ends in \`Fault\` — rename it \`${newName}\``,
        primary: name.span,
        renameRepair: { newName },
      });
      return;
    }
    const newName = name.text === "Fault" ? "FaultError" : `${name.text.slice(0, -"Fault".length)}Error`;
    this.#diagnostics.add({
      severity: "error",
      message: "only a fault's name ends in `Fault`; this is an exception — " +
        "rename it, or declare it with `fault`",
      primary: name.span,
      fixes: [{ message: "declare it with `fault`", edits: [{ span: head, replacement: "fault" }] }],
      renameRepair: { newName },
    });
  }

  /** Parses #834's declaration, its member block, or its no-block alias form. */
  #parsePatternDeclaration(exported: boolean, itemStart?: Source.Span): Parsed.Item {
    const start = this.#advance();
    const nameToken = this.#takeName("NonUpperName", "`pattern` requires a non-uppercase-start name");
    if (nameToken === undefined) {
      this.#synchronize(itemEnds);
      return { kind: "ErrorItem", span: spanFrom(itemStart ?? start.span, this.#previous().span) };
    }
    const name = parsedName(nameToken);
    if (this.#at("Equal")) {
      this.#advance();
      const target = this.#parsePatternDelegate();
      if (target === undefined) {
        this.#synchronize(itemEnds);
        return { kind: "ErrorItem", span: spanFrom(itemStart ?? start.span, this.#previous().span) };
      }
      return {
        kind: "PatternAlias", exported, name, target,
        span: spanFrom(itemStart ?? start.span, target.span),
      };
    }

    let typeParameters: readonly Parsed.TypeParameter[] | undefined;
    if (this.#at("Less")) typeParameters = this.#parseTypeParameters();
    let head: Parsed.PatternDeclarationHead | undefined;
    if (this.#at("LeftParen") || this.#at("Colon")) {
      const headStart = this.#current().span;
      const components: Parsed.PatternComponent[] = [];
      if (this.#at("LeftParen")) {
        this.#advance();
        while (!this.#at("RightParen") && !this.#at("Eof")) {
          const componentToken = this.#takeName(
            "NonUpperName",
            "pattern components are non-uppercase-start names",
          );
          if (componentToken === undefined) break;
          const componentName = parsedName(componentToken);
          this.#expect("Colon", "expected `:` after pattern component name");
          const annotation = this.#parseTypeAnnotation() ?? invalidType(componentName);
          components.push({ name: componentName, annotation, span: spanFrom(componentName.span, annotation.span) });
          if (!this.#at("Comma")) break;
          this.#advance();
        }
        this.#expect("RightParen", "expected `)` after pattern components");
      }
      if (!this.#at("Colon")) {
        this.#errorAt(
          headStart,
          "a pattern head is whole or absent: write the result type, or drop the component list",
        );
      } else {
        this.#advance();
      }
      const result = this.#parseTypeAnnotation() ?? invalidType(name);
      head = {
        ...(typeParameters === undefined ? {} : { typeParameters }),
        components,
        result,
        span: spanFrom(headStart, result.span),
      };
    } else if (typeParameters !== undefined) {
      this.#errorAt(name.span, "a pattern head is whole or absent: write the result type, or drop the component list");
    }

    if (this.#expect("VOpen", "expected an indented pattern body") === undefined) {
      return { kind: "ErrorItem", span: spanFrom(itemStart ?? start.span, this.#previous().span) };
    }
    const members: Parsed.PatternDeclarationMember[] = [];
    this.#skipSeparators();
    while (!this.#at("VClose") && !this.#at("Eof")) {
      const memberStart = this.#current().span.start.offset;
      const member = this.#parsePatternMember();
      if (member !== undefined) {
        members.push(member);
        this.#docs.attach(memberStart, member.span, [member.name.span]);
      } else {
        this.#synchronize(new Set(["VSep", "VClose", "Eof"]));
      }
      this.#skipSeparators();
    }
    const closing = this.#expect("VClose", "expected the pattern body to close");
    return {
      kind: "PatternDeclaration", exported, name,
      ...(head === undefined ? {} : { head }), members,
      span: spanFrom(itemStart ?? start.span, closing?.span ?? members.at(-1)?.span ?? name.span),
    };
  }

  #parsePatternMember(): Parsed.PatternDeclarationMember | undefined {
    const start = this.#current().span;
    const token = this.#takeName("NonUpperName", "a pattern member is `view` or `build`");
    if (token === undefined) return undefined;
    const name = parsedName(token as Lexed.NameToken);
    if (name.text !== "view" && name.text !== "build") {
      this.#errorAt(name.span, "a pattern member is `view` or `build`");
      return undefined;
    }
    const memberKind = name.text === "view" ? "PatternView" as const : "PatternBuild" as const;
    if (this.#at("Equal")) {
      this.#advance();
      const delegate = this.#parsePatternDelegate();
      if (delegate === undefined) return undefined;
      if (!itemEnds.has(this.#current().kind)) {
        this.#errorAt(this.#current().span, "a pattern member is `build(a, b) = …` or `build = name`");
      }
      return { kind: memberKind, name, delegate, span: spanFrom(start, delegate.span) };
    }
    const parameterStart = this.#current().span;
    if (!this.#at("LeftParen")) {
      this.#errorAt(parameterStart, "a pattern member is `build(a, b) = …` or `build = name`");
      return undefined;
    }
    const { parameters, destructurings } = this.#parseParameters();
    this.#rejectDestructurings(destructurings, "pattern members");
    let returnAnnotation: Parsed.TypeAnnotation | undefined;
    if (this.#at("Colon")) {
      this.#advance();
      returnAnnotation = this.#parseTypeAnnotation();
    }
    if (this.#expect("Equal", "expected `=` after pattern member header") === undefined) return undefined;
    const body = this.#parseBodyExpression();
    const value: Parsed.LambdaExpr = {
      kind: "Lambda", parameters,
      ...(returnAnnotation === undefined ? {} : { returnAnnotation }),
      ...this.#lambdaDestructurings(destructurings), body,
      span: spanFrom(parameterStart, body.span),
    };
    return { kind: memberKind, name, value, span: spanFrom(start, body.span) };
  }

  #parsePatternDelegate(): Parsed.PatternDelegate | undefined {
    const first = this.#at("NonUpperName") || this.#at("UpperName")
      ? this.#advance() as Lexed.NameToken
      : undefined;
    if (first === undefined) {
      this.#error("a pattern member is `build(a, b) = …` or `build = name`");
      return undefined;
    }
    const firstName = parsedName(first);
    if (!this.#at("Dot")) return { name: firstName, span: firstName.span };
    this.#advance();
    const member = this.#takeName("NonUpperName", "expected a pattern name after `.`");
    if (member === undefined) return undefined;
    const name = parsedName(member);
    return { qualifier: firstName, name, span: spanFrom(firstName.span, name.span) };
  }

  #parsePatternBinding(): Parsed.Item {
    const start = this.#advance();
    const pattern = this.#parsePattern();
    if (pattern === undefined) {
      this.#synchronize(itemEnds);
      return { kind: "ErrorItem", span: spanFrom(start.span, this.#previous().span) };
    }
    const binders = this.#at("Less") ? this.#parseRefusedPatternBinders() : undefined;
    // Pattern Matching §6.3: a `let` pattern takes a binding annotation as a
    // name does. It is the binding's, whatever the left side is: the value's
    // expected type, its supplying seat and the home of its conversions.
    let annotation: Parsed.TypeAnnotation | undefined;
    if (this.#at("Colon")) {
      this.#advance();
      annotation = this.#parseTypeAnnotation();
      if (annotation === undefined) {
        this.#synchronize(itemEnds);
        return { kind: "ErrorItem", span: spanFrom(start.span, this.#previous().span) };
      }
    }
    if (binders !== undefined) {
      // The refusal names the annotation's rewrite; the item is checked as if
      // neither were written, so the refused list reports nothing further.
      this.#refusePatternBinders(pattern, binders, annotation);
      annotation = undefined;
    }
    if (this.#expect("Equal", "expected `=` after `let` pattern") === undefined) {
      this.#synchronize(itemEnds);
      return { kind: "ErrorItem", span: spanFrom(start.span, this.#previous().span) };
    }
    const value = this.#parseBodyExpression();
    return {
      kind: "LetPattern",
      exported: false,
      pattern,
      ...(annotation === undefined ? {} : { annotation }),
      value,
      span: spanFrom(start.span, value.span),
    };
  }

  /** A binder list written after a `let` pattern, read so the refusal can name it. */
  #parseRefusedPatternBinders(): { readonly parameters: readonly Parsed.TypeParameter[]; readonly span: Source.Span } {
    const opening = this.#current().span;
    const parameters = this.#parseTypeParameters();
    return { parameters, span: spanFrom(opening, this.#previous().span) };
  }

  /**
   * Pattern Matching §6.3: the binder list form `let p<a: C>: T = e` does not
   * exist. A pattern binds no single name for a list to follow, and a
   * destructuring `let` quantifies no constrained variable for a list to
   * declare, so the rewrite removes the list and writes the type meant in the
   * annotation, or removes the annotation. The concrete type is named only
   * where `Int` is one each binder's constraints admit, as for `<t: Num>`.
   */
  #refusePatternBinders(
    pattern: Parsed.Pattern,
    binders: { readonly parameters: readonly Parsed.TypeParameter[]; readonly span: Source.Span },
    annotation: Parsed.TypeAnnotation | undefined,
  ): void {
    const list = this.#sourceText(binders.span);
    const reason = "a `let` pattern takes no binder list: it binds no single name, and a " +
      `destructuring \`let\` quantifies no constrained variable; remove \`${list}\``;
    const removeList = { span: binders.span, replacement: "" };
    if (annotation === undefined) {
      this.#diagnostics.add({
        severity: "error",
        message: reason,
        primary: binders.span,
        fixes: [{ message: `remove \`${list}\``, edits: [removeList] }],
      });
      return;
    }
    const names = new Set(binders.parameters.map(({ name }) => name.text));
    const variables = typeVariableSpans(annotation, names);
    // `Int` is named only where every binder the annotation writes is a number
    // `Int` can be. Which number the value is — `<t: Num>` over `(1.5, 2.5)` —
    // only its type can say, and the parser cannot see it: the edit removing
    // the list and the annotation, which always compiles, comes first.
    const written = new Set(variables.map((span) => this.#sourceText(span)));
    const concrete = binders.parameters.every(({ name, constraints }) =>
      !written.has(name.text) ||
      constraints.some(({ text }) => numberConstraints.has(text)) &&
        constraints.every(({ text }) => intConstraints.has(text))
    );
    const annotationText = this.#sourceText(annotation.span);
    const removeAnnotation = {
      span: { fileId: annotation.span.fileId, start: binders.span.end, end: annotation.span.end },
      replacement: "",
    };
    if (!concrete || variables.length === 0) {
      this.#diagnostics.add({
        severity: "error",
        message: `${reason}, and write the concrete type you mean, or remove the annotation`,
        primary: binders.span,
        fixes: [{ message: `remove \`${list}\` and the annotation`, edits: [removeList, removeAnnotation] }],
      });
      return;
    }
    let concreteText = annotationText;
    for (const span of [...variables].sort((left, right) => right.start.offset - left.start.offset)) {
      const from = span.start.offset - annotation.span.start.offset;
      concreteText = concreteText.slice(0, from) + "Int" + concreteText.slice(from + span.end.offset - span.start.offset);
    }
    this.#diagnostics.add({
      severity: "error",
      message: `${reason}, and write the concrete type you mean — ` +
        `\`let ${this.#sourceText(pattern.span)}: ${concreteText} = …\` — or remove the annotation`,
      primary: binders.span,
      fixes: [
        { message: `remove \`${list}\` and the annotation`, edits: [removeList, removeAnnotation] },
        {
          message: `remove \`${list}\` and write \`${concreteText}\``,
          edits: [removeList, ...variables.map((span) => ({ span, replacement: "Int" }))],
        },
      ],
    });
  }

  #parsePattern(): Parsed.Pattern | undefined {
    const first = this.#parseFractionPattern();
    if (first === undefined) return undefined;
    const alternatives: Parsed.Pattern[] = [first];
    while (this.#at("Bar")) {
      this.#advance();
      const alternative = this.#parseFractionPattern();
      if (alternative === undefined) return undefined;
      alternatives.push(alternative);
    }
    const pattern: Parsed.Pattern = alternatives.length === 1
      ? first
      : {
          kind: "Or",
          alternatives,
          span: spanFrom(first.span, alternatives.at(-1)!.span),
        };
    const operator = this.#current();
    if (operator.kind !== "NonUpperName" || operator.text !== "as") return pattern;
    this.#advance();
    const binder = this.#takeName(
      "NonUpperName",
      "`as` in a pattern requires a non-uppercase-start binding name",
    );
    if (binder === undefined) return undefined;
    const name = parsedName(binder);
    return {
      kind: "As",
      pattern,
      name,
      span: spanFrom(pattern.span, name.span),
    };
  }

  /**
   * One element of a pattern's parentheses: `pattern (: Type)?` (Pattern
   * Matching §2.9), as an expression's parentheses take `expression (: Type)?`
   * (Ascription §2.1). The colon ends the element: `#parsePattern` has read
   * `|` and `as` to completion before it is reached, so `(A(x) | B(x) as v: T)`
   * types the whole.
   *
   * The node spans the element alone; a pattern's own parentheses re-span it
   * (`#declaredPattern`), which is what tells `(p: T)` from a tuple component
   * sharing the tuple's (`Parsed.isBareTypedPattern`).
   */
  #parsePatternElement(): Parsed.Pattern | undefined {
    const pattern = this.#parsePattern();
    if (pattern === undefined || !this.#at("Colon")) return pattern;
    this.#advance();
    if (!this.#startsType()) {
      this.#error("expected a type after `:`");
      return undefined;
    }
    const annotation = this.#parseTypeAnnotation(true);
    if (annotation === undefined) return undefined;
    if (this.#headedByRefusedFault(pattern)) return pattern;
    return { kind: "Typed", pattern, annotation, span: spanFrom(pattern.span, annotation.span) };
  }

  /**
   * Whether a pattern begins with a `fault` pattern refused where it was read
   * (`fault e`, `fault e as x`, `fault e | Oops(_)` outside a catch arm's
   * head). A type written over it is part of the same mistake (it says what
   * the `fault` pattern would bind), so the type is dropped with it and claims
   * nothing: the refusal is the one report, as without the type. Any other
   * pattern refused where it was read (an oversized literal) is a cause of its
   * own, and keeps its type.
   */
  #headedByRefusedFault(pattern: Parsed.Pattern): boolean {
    return this.#refusedFaults.has(pattern.span.start.offset);
  }

  /**
   * A pattern's own parentheses around one element, spanning them: a refused
   * `fault` pattern that heads the element heads the group too, so
   * `(fault e): Exn` drops its type as `fault e: Exn` does.
   */
  #grouped(element: Parsed.Pattern, opening: Source.Span, closing: Source.Span): Parsed.Pattern {
    if (this.#headedByRefusedFault(element)) this.#refusedFaults.add(opening.start.offset);
    return { ...element, span: spanFrom(opening, closing) };
  }

  /**
   * An element at a slot that is not a pattern's own parentheses — a
   * constructor's slot, a record field's sub-pattern, a vector element — read
   * with its type, so the pattern stands as written for everything after,
   * and kept for `#refuseBareTypes` once the enclosing form is whole.
   */
  #parseSlotPattern(bare: Parsed.TypedPattern[]): Parsed.Pattern | undefined {
    const pattern = this.#parsePatternElement();
    if (pattern?.kind === "Typed" && Parsed.isBareTypedPattern(pattern)) bare.push(pattern);
    return pattern;
  }

  /**
   * Pattern Matching §2.9's parentheses-only rule: a pattern mirrors the value
   * it takes apart, and an expression takes a type only inside parentheses, so
   * `Some(n: Int)`, `{x = n: Int}`, `[n: Int]` and a declared pattern's
   * `(n: BigInt, d)rat` are refused, the fixit giving the typed pattern
   * parentheses of its own. The message spells the enclosing form rewritten.
   * A type on a vector's rest is refused with them: a rest is a binder, not an
   * element, and its type is the vector's, so the rewrite types the whole
   * vector pattern instead.
   */
  #refuseBareTypes(bare: readonly Parsed.TypedPattern[], whole: Source.Span, rest?: Parsed.TypedPattern): void {
    if (bare.length === 0 && rest === undefined) return;
    // Each slot of the form is refused where it stands, and each report names
    // the form with every one of them written, and with every refusal already
    // made inside it (a slot's, or a sibling's), and its fix writes that form
    // whole, so the fix compiles alone (as Declarations Preamble §1.1's
    // reports of one declaration carry one edit). A vector whose rest takes a
    // type is typed after its brackets.
    const ordered = [...bare].sort((left, right) => left.span.start.offset - right.span.start.offset);
    const slots = ordered.map((typed) => ({ span: typed.span, replacement: `(${this.#textWithBareEdits(typed.span)})` }));
    const binder = rest === undefined ? [] : [{ span: rest.span, replacement: this.#sourceText(rest.pattern.span) }];
    const form = this.#textWithBareEdits(whole, [...slots, ...binder]);
    const rewritten = rest === undefined ? form : `(${form}: ${this.#sourceText(rest.annotation.span)})`;
    const edit = { span: whole, replacement: rewritten };
    // A fix's title is read on one line, so a form written over several is not quoted in it.
    const title = rewritten.includes("\n") ? "write the types in parentheses" : `write \`${rewritten}\``;
    const fix = { message: title, edits: [edit] };
    for (const typed of ordered) {
      this.#diagnostics.add({
        severity: "error",
        message: `a type in a pattern goes in parentheses: \`${rewritten}\``,
        primary: typed.span,
        fixes: [fix],
      });
    }
    if (rest !== undefined) {
      this.#diagnostics.add({
        severity: "error",
        message: `a rest takes the vector's type; type the whole: \`${rewritten}\``,
        primary: rest.span,
        fixes: [fix],
      });
    }
    this.#bareEdits.push(edit);
  }

  /**
   * The source between two offsets with `own` edits and every refusal's edit
   * already made inside it applied (`#refuseBareTypes`): an inner form is read
   * before the form around it, so the rewrite an outer refusal names carries
   * the inner one's. An edit inside another is the other's already, and of two
   * that begin together the wider is the outer (a bare type written around a
   * vector whose rest takes one).
   */
  #textWithBareEdits(within: Source.Span, own: readonly BareEdit[] = []): string {
    const start = within.start.offset;
    const end = within.end.offset;
    const edits = [
      ...this.#bareEdits.filter(({ span }) => span.start.offset >= start && span.end.offset <= end),
      ...own,
    ].sort((left, right) =>
      left.span.start.offset - right.span.start.offset || right.span.end.offset - left.span.end.offset
    );
    let text = "";
    let at = start;
    for (const { span, replacement } of edits) {
      if (span.start.offset < at) continue;
      text += this.#text.slice(at, span.start.offset) + replacement;
      at = span.end.offset;
    }
    return text + this.#text.slice(at, end);
  }

  /**
   * A whole pattern a seat reads unparenthesised — a `match` or `catch` arm's —
   * followed by `:`: the type is read and refused by the same rule, so the
   * arm's pattern stands as the typed pattern it was meant to be.
   */
  #parseSeatPattern(): Parsed.Pattern | undefined {
    const pattern = this.#parsePattern();
    if (pattern === undefined || !this.#at("Colon")) return pattern;
    const typed = this.#parseBareTypeAfter(pattern);
    if (typed === undefined) return typed;
    // A `fault` pattern in the arm: a type would put it inside another
    // pattern (Exceptions §5.2), and its binder is already an `Exn`.
    const fault = this.#armFault;
    if (fault !== undefined && fault.start.offset >= pattern.span.start.offset && fault.end.offset <= pattern.span.end.offset) {
      // Inside a wider pattern (`fault e as x: Exn`) it is refused where the
      // arm is read, and that is the arm's one report.
      if (fault.start.offset !== pattern.span.start.offset || fault.end.offset !== pattern.span.end.offset) return typed;
      // `fault e: Exn`: refused in §5.2's words with the type's removal, and
      // the arm read as the fault arm it then is, so nothing cascades.
      const written = this.#sourceText(pattern.span);
      this.#diagnostics.add({
        severity: "error",
        message: `${FAULT_PATTERN_SEAT}, and binds an \`Exn\`; remove the type: \`${written}\``,
        primary: typed.annotation.span,
        fixes: [{
          message: `remove the type: \`${written}\``,
          edits: [{ span: { fileId: typed.span.fileId, start: pattern.span.end, end: typed.span.end }, replacement: "" }],
        }],
      });
      return pattern;
    }
    if (this.#headedByRefusedFault(pattern)) return pattern;
    this.#refuseBareTypes([typed], typed.span);
    return typed;
  }

  /**
   * `: Type` after a pattern a seat did not parenthesise, read into a bare
   * typed pattern. The type stops before `=>`, which ends an arm's pattern
   * here, so the arrow redirect a parenthesised type takes is not read.
   */
  #parseBareTypeAfter(pattern: Parsed.Pattern): Parsed.TypedPattern | undefined {
    this.#advance();
    if (!this.#startsType()) {
      this.#error("expected a type after `:`");
      return undefined;
    }
    const annotation = this.#parseTypeAnnotation();
    if (annotation === undefined) return undefined;
    return { kind: "Typed", pattern, annotation, span: spanFrom(pattern.span, annotation.span) };
  }

  /**
   * Pattern Matching §2.5's term-spelling seat: `Upper.lower` in pattern
   * position, and `-Upper.lower` with it.
   *
   * Only `Upper.Upper` is a constructor's qualified spelling (Modules §3.3), so
   * a non-uppercase-start last segment is no constructor's — it names a term, or
   * a declared pattern, or nothing the module exports. Which of those it is needs
   * the name tables, so this seat refuses the *form* and the resolver selects the
   * sentence (§12's row). `-` before anything but a numeric token or such a
   * spelling stays the ordinary parse error.
   */
  #termSpellingPattern(token: LaidOut.Token): Parsed.Pattern | undefined {
    const negated = token.kind === "Minus";
    const offset = negated ? 1 : 0;
    const qualifier = this.#peek(offset);
    const name = this.#peek(offset + 2);
    if (
      qualifier.kind !== "UpperName" || this.#peek(offset + 1).kind !== "Dot" ||
      name.kind !== "NonUpperName"
    ) return undefined;
    for (let step = 0; step < offset + 3; step += 1) this.#advance();
    return {
      kind: "TermSpelling",
      qualifier: parsedName(qualifier),
      name: parsedName(name),
      negated,
      span: spanFrom(token.span, name.span),
    };
  }

  /**
   * Whether a lexical report already covers the source this seat would have read
   * — see `#lexicalSpans`.
   *
   * The gap runs from the last token that occupies source to the token standing
   * here; the layout pass's own tokens are zero-width and are stepped over,
   * because a dropped literal leaves the block opener sitting on the *next*
   * token (`9007199254740993 => "n"` opens its arm block at the `=>`). A report
   * inside that gap can only be about source no token survived, which is exactly
   * the construct this seat must not report a second time.
   *
   * No numeric overflow reaches it now: both oversized integers (#898) and
   * overflowing `Float`s have recovery tokens that their pattern readers consume.
   * It remains the positional stand-down for lexical failures that have no token.
   *
   * Zero-width reports are excluded, so a layout complaint carated at a line's
   * start never silences a real refusal. What keeps the gap from being over-broad
   * is that it is bounded by surviving tokens on both sides: a genuinely bad token
   * the lexer *does* return, standing after a dropped one, is outside every gap
   * and still takes this seat's refusal.
   */
  #lexicallyRefusedHere(): boolean {
    if (this.#lexicalSpans.length === 0) return false;
    let previous = this.#index - 1;
    while (
      previous >= 0 &&
      this.#tokens[previous]!.span.start.offset === this.#tokens[previous]!.span.end.offset
    ) previous -= 1;
    const after = this.#tokens[previous]?.span.end.offset ?? 0;
    const before = this.#current().span.start.offset;
    return this.#lexicalSpans.some(({ start, end }) =>
      end.offset > start.offset && start.offset >= after && end.offset <= before
    );
  }

  /**
   * `p1 // p2` (Pattern Matching §2.10): tighter than `|` and `as`, looser than
   * every other structural form, and non-chaining — `1 // 2 // 3` is refused as
   * the expression is (Operators §6.4).
   */
  #parseFractionPattern(): Parsed.Pattern | undefined {
    let pattern = this.#parseAtomicPattern();
    while (pattern !== undefined && this.#at("Fraction")) {
      const token = this.#advance();
      const chained = pattern.kind === "Declared" && pattern.fraction === true;
      if (chained) {
        this.#errorAt(token.span, FRACTION_CHAIN);
      } else {
        this.#fractionTokens.push(token.span);
      }
      const bottom = this.#parseAtomicPattern();
      if (bottom === undefined) return undefined;
      if (chained) {
        pattern = { kind: "Error", span: spanFrom(pattern.span, bottom.span) };
        continue;
      }
      pattern = {
        kind: "Declared",
        components: [pattern, bottom],
        name: { text: "//", startClass: "non-upper", span: token.span },
        fraction: true,
        span: spanFrom(pattern.span, bottom.span),
      };
    }
    return pattern;
  }

  #parseAtomicPattern(): Parsed.Pattern | undefined {
    const token = this.#current();
    if (this.#atFaultPattern()) {
      // Exceptions §5.2's kind pattern. Read wherever a pattern is, so that a
      // misplaced one is answered by its own sentence rather than by whatever
      // two adjacent words make of the grammar; kept only where it is a whole
      // catch arm's pattern, which `#parseCatchArms` decides once the pattern
      // is complete. There the binder stands in for it, spanning both words.
      // A refused one is kept as the error it is (Pattern Matching §7.3's
      // fourth tier): read as `_` by coverage and never a shadower, so a
      // misplaced `fault _` inside an or-pattern does not go on to shadow the
      // alternatives beside it.
      const head = this.#index;
      this.#advance();
      const binder = this.#advance();
      const span = spanFrom(token.span, binder.span);
      if (head !== this.#catchArmHead) {
        this.#errorAt(span, FAULT_PATTERN_SEAT);
        this.#refusedFaults.add(span.start.offset);
        return { kind: "Error", span };
      }
      this.#armFault = span;
      return binder.kind === "Wildcard"
        ? { kind: "Wildcard", span }
        : { kind: "Binding", name: parsedName(binder as Lexed.NameToken), span };
    }
    if (this.#atFaultSlip()) {
      // `fault MyFault(c)`, read as "the fault `MyFault`": no pattern has a
      // binder before a constructor or a group, so the word is the slip, and
      // the pattern after it is what was meant. Refused with the repair that
      // removes the word (§9), and read on from what follows, so the arm still
      // catches what it names and nothing below cascades. Spoken of as catching
      // only at a catch arm's head, the one seat a `fault` pattern has; any
      // other seat takes §5.2's own sentence.
      const head = this.#index;
      const word = this.#advance();
      const next = this.#current();
      const spelled = next.kind === "UpperName" ? this.#dottedSpelling() : undefined;
      this.#diagnostics.add({
        severity: "error",
        message: head !== this.#catchArmHead
          ? FAULT_PATTERN_SEAT
          : "a `fault` pattern is `fault` and a name or `_`, catching every fault; " +
            (spelled === undefined
              ? "to catch what this pattern names, write it without `fault`"
              : `to catch \`${spelled}\` alone, write its pattern without \`fault\``),
        primary: word.span,
        fixes: [{
          message: "remove `fault`",
          edits: [{
            span: { fileId: word.span.fileId, start: word.span.start, end: next.span.start },
            replacement: "",
          }],
        }],
      });
      return this.#parseAtomicPattern();
    }
    if (token.kind === "NonUpperName") {
      this.#advance();
      const name = parsedName(token);
      return { kind: "Binding", name, span: name.span };
    }
    if (token.kind === "Wildcard") {
      this.#advance();
      return { kind: "Wildcard", span: token.span };
    }
    if (token.kind === "True" || token.kind === "False") {
      // #147: the constructor patterns are `True`/`False`; these spellings are
      // reserved and carry the same one-token fixit they do in value position.
      this.#advance();
      this.#redirectBooleanWord(token, token.kind === "True" ? "true" : "false");
      return { kind: "Wildcard", span: token.span };
    }
    if (token.kind === "Integer") {
      this.#advance();
      if (token.recovered === true) {
        return {
          kind: "Error",
          oversizedInteger: token.spelling ?? token.decimal,
          span: token.span,
        };
      }
      return {
        kind: "Integer",
        decimal: token.decimal,
        ...(token.written === undefined ? {} : { written: token.written }),
        span: token.span,
      };
    }
    if (token.kind === "Minus" && this.#peek(1).kind === "Integer") {
      const minus = this.#advance();
      const integer = this.#advance() as Lexed.IntegerToken;
      if (integer.recovered === true) {
        return {
          kind: "Error",
          oversizedInteger: `-${integer.spelling ?? integer.decimal}`,
          span: spanFrom(minus.span, integer.span),
        };
      }
      return {
        kind: "Integer",
        decimal: `-${integer.decimal}`,
        ...(integer.written === undefined ? {} : { written: `-${integer.written}` }),
        span: spanFrom(minus.span, integer.span),
      };
    }
    if (token.kind === "BigInt") {
      this.#advance();
      return {
        kind: "Integer",
        decimal: token.decimal,
        ...(token.written === undefined ? {} : { written: token.written }),
        bigint: true,
        span: token.span,
      };
    }
    if (token.kind === "Minus" && this.#peek(1).kind === "BigInt") {
      const minus = this.#advance();
      const integer = this.#advance() as Lexed.BigIntToken;
      return {
        kind: "Integer",
        decimal: `-${integer.decimal}`,
        ...(integer.written === undefined ? {} : { written: `-${integer.written}` }),
        bigint: true,
        span: spanFrom(minus.span, integer.span),
      };
    }
    if (token.kind === "Dec") {
      this.#advance();
      return {
        kind: "Dec",
        coefficient: token.coefficient,
        decimalPlaces: token.decimalPlaces,
        span: token.span,
      };
    }
    if (token.kind === "Minus" && this.#peek(1).kind === "Dec") {
      const minus = this.#advance();
      const decimal = this.#advance() as Lexed.DecToken;
      return {
        kind: "Dec",
        coefficient: `-${decimal.coefficient}`,
        decimalPlaces: decimal.decimalPlaces,
        span: spanFrom(minus.span, decimal.span),
      };
    }
    // Pattern Matching §2.5, #894: the permanent ban is lifted. A `Float`
    // literal is a pattern wherever a literal pattern may stand, and the token
    // carries both halves Lexer §5 stores — the correctly rounded binary64,
    // which is the literal's identity for coverage, and the spelling, which is
    // what the arm test emits.
    if (token.kind === "Float") {
      this.#advance();
      // §2.5's overflow row: a construct the lexer has already diagnosed draws no
      // further report from this seat, and Lexer §9's recovery form is exactly
      // that construct — reported, and no literal. The arm is kept as the error it
      // is, so §7.3's fourth tier reads it as `_` and the arms below it still
      // parse and still report.
      if (token.recovered === true) return { kind: "Error", span: token.span };
      return {
        kind: "Float",
        spelling: token.spelling,
        value: token.value,
        span: token.span,
      };
    }
    // The signed literal, whose sign the token never carries (§2.5): `-` in
    // pattern position is followed by a numeric token, and patterns contain no
    // operators, so there is no unary-minus expression to collide with.
    if (token.kind === "Minus" && this.#peek(1).kind === "Float") {
      const minus = this.#advance();
      const float = this.#advance() as Lexed.FloatToken;
      const span = spanFrom(minus.span, float.span);
      if (float.recovered === true) return { kind: "Error", span };
      return {
        kind: "Float",
        spelling: `-${float.spelling}`,
        value: -float.value,
        span,
      };
    }
    if (token.kind === "String") {
      this.#advance();
      if (token.parts.some(({ kind }) => kind === "Interpolation")) {
        this.#errorAt(token.span, "string interpolation cannot appear in a pattern");
      }
      return {
        kind: "String",
        value: token.parts.map((part) => part.kind === "Text" ? part.value : "").join(""),
        span: token.span,
      };
    }
    // A **term's spelling** in pattern position (§2.5, §12): a qualified name is
    // a constructor's spelling, and one whose last segment is non-uppercase-start
    // is no constructor's. The form is refused here and the *message* is selected
    // once names resolve, so the node carries the two halves and the `-` a reader
    // wrote before it — which rides the value sentence and is dropped by the
    // other two, which name no value.
    const termSpelling = this.#termSpellingPattern(token);
    if (termSpelling !== undefined) return termSpelling;
    if (token.kind === "UpperName") {
      this.#advance();
      // Modules §3.3: "Constructors qualify the same way (`Geo.Circle(1.0)`),
      // including in patterns." The pattern grammar's uppercase-start rule
      // therefore extends one dot — a module alias, or a prelude module's own
      // name, then the constructor. Only `Upper.Upper` is taken: an uppercase
      // name followed by anything else is the bare constructor it always was,
      // so nothing that parsed before parses differently now.
      let qualifier: Parsed.Name | undefined;
      let head = token;
      if (this.#at("Dot") && this.#peek(1).kind === "UpperName") {
        this.#advance();
        qualifier = parsedName(token);
        head = this.#advance() as Lexed.NameToken;
      }
      const name = parsedName(head);
      const args: Parsed.Pattern[] = [];
      const bare: Parsed.TypedPattern[] = [];
      let end = head.span;
      if (this.#at("LeftParen")) {
        this.#advance();
        while (!this.#at("RightParen") && !this.#at("Eof")) {
          const argument = this.#parseSlotPattern(bare);
          if (argument === undefined) return undefined;
          args.push(argument);
          if (!this.#at("Comma")) break;
          this.#advance();
        }
        end = this.#expect(
          "RightParen",
          "expected `)` after constructor pattern",
        )?.span ?? end;
      }
      const span = spanFrom(token.span, end);
      this.#refuseBareTypes(bare, span);
      return {
        kind: "Constructor",
        ...(qualifier === undefined ? {} : { qualifier }),
        name,
        arguments: args,
        span,
      };
    }
    if (token.kind === "LeftBracket") {
      const opening = this.#advance();
      const elements: Parsed.Pattern[] = [];
      const bare: Parsed.TypedPattern[] = [];
      let rest: Parsed.VectorPattern["rest"];
      let restType: Parsed.TypedPattern | undefined;
      while (!this.#at("RightBracket") && !this.#at("Eof")) {
        if (this.#at("Spread")) {
          const spread = this.#advance();
          if (rest !== undefined) {
            this.#errorAt(spread.span, "a vector pattern may contain at most one `...`");
          }
          let pattern: Parsed.Pattern | undefined;
          if (!this.#at("Comma") && !this.#at("RightBracket")) {
            pattern = this.#parsePattern();
            // A rest is a binder, not an element, and its type is the
            // vector's (Pattern Matching §2.9): one written on it, bare or in
            // parentheses, is read and refused once the vector is whole.
            if (pattern !== undefined && this.#at("Colon")) {
              restType = this.#parseBareTypeAfter(pattern);
              if (restType === undefined) return undefined;
            } else if (pattern?.kind === "Typed") {
              restType = pattern;
              pattern = pattern.pattern;
            }
          }
          rest = {
            ...(pattern === undefined ? {} : { pattern }),
            index: elements.length,
            span: spanFrom(spread.span, restType?.span ?? pattern?.span ?? spread.span),
          };
        } else {
          elements.push(this.#parseSlotPattern(bare) ?? { kind: "Wildcard", span: this.#current().span });
        }
        if (!this.#at("Comma")) break;
        this.#advance();
      }
      const closing = this.#expect("RightBracket", "expected `]` after vector pattern");
      const span = spanFrom(opening.span, closing?.span ?? rest?.span ?? elements.at(-1)?.span ?? opening.span);
      this.#refuseBareTypes(bare, span, restType);
      return {
        kind: "Vector",
        elements,
        ...(rest === undefined ? {} : { rest }),
        span,
      };
    }
    if (token.kind === "LeftBrace") {
      const opening = this.#advance();
      const fields: Parsed.RecordPatternField[] = [];
      const bare: Parsed.TypedPattern[] = [];
      const seen = new Set<string>();
      while (!this.#at("RightBrace") && !this.#at("Eof")) {
        const field = this.#takeFieldLabel("record patterns contain non-uppercase-start field names");
        if (field === undefined) return undefined;
        const name = parsedName(field);
        if (seen.has(name.text)) this.#errorAt(name.span, `duplicate record pattern field \`${name.text}\``);
        seen.add(name.text);
        let pattern: Parsed.Pattern = this.#refusedPuns.has(name.span.start.offset)
          ? { kind: "Error", span: name.span }
          : { kind: "Binding", name, span: name.span };
        if (this.#recordFieldSeparator(name.text) !== undefined) {
          const nested = this.#parseSlotPattern(bare);
          if (nested === undefined) return undefined;
          pattern = nested;
        }
        fields.push({
          name,
          pattern,
          span: spanFrom(name.span, pattern.span),
        });
        if (!this.#at("Comma")) break;
        this.#advance();
      }
      const closing = this.#expect("RightBrace", "expected `}` after record pattern");
      const span = spanFrom(opening.span, closing?.span ?? fields.at(-1)?.span ?? opening.span);
      this.#refuseBareTypes(bare, span);
      return {
        kind: "Record",
        fields,
        span,
      };
    }
    if (token.kind !== "LeftParen") {
      // §2.5's overflow row: a construct the lexer has already diagnosed draws
      // no further report from this seat, and an overflowing `Float` literal is
      // exactly that — dropped from the stream, its one report already standing.
      if (token.kind === "Comma") {
        this.#error(itemlessComma);
      } else if (!this.#lexicallyRefusedHere()) {
        this.#error("expected a binding, `_`, constructor, tuple, or record pattern");
      }
      return undefined;
    }

    const opening = this.#advance();
    if (this.#at("RightParen")) {
      const closing = this.#advance();
      return { kind: "Unit", span: spanFrom(opening.span, closing.span) };
    }
    const first = this.#parsePatternElement();
    if (first === undefined) return undefined;
    if (!this.#at("Comma")) {
      const closing = this.#expect("RightParen", "expected `)` after pattern");
      const end = closing?.span ?? first.span;
      return this.#declaredPattern([first], opening.span, end);
    }
    const elements: Parsed.Pattern[] = [first];
    let trailing: Source.Span | undefined;
    while (this.#at("Comma")) {
      const comma = this.#advance();
      // A list may end with a comma (Lexer & Layout §7).
      if (this.#at("RightParen")) {
        trailing = comma.span;
        break;
      }
      const element = this.#parsePatternElement();
      if (element === undefined) return undefined;
      elements.push(element);
    }
    const closing = this.#expect("RightParen", "expected `)` after tuple pattern");
    const pattern = this.#declaredPattern(elements, opening.span, closing?.span ?? elements.at(-1)!.span);
    // One item and a comma make no tuple, but a suffix form's one component
    // may take it (§7).
    if (elements.length === 1 && pattern.kind !== "Declared") {
      this.#errorAt(trailing!, oneItemTuple);
      return undefined;
    }
    return pattern;
  }

  /** Turns a parenthesized pattern list into #834's suffix only at its glued name. */
  #declaredPattern(
    components: readonly Parsed.Pattern[],
    opening: Source.Span,
    closing: Source.Span,
  ): Parsed.Pattern {
    if (this.#at("NonUpperName")) {
      const next = this.#current() as Lexed.NameToken;
      // These contextual words resume the enclosing pattern grammar when they
      // are separated from the closing parenthesis.  Glued spellings remain a
      // suffix use so resolution can give §3.3's dedicated spacing/role hint.
      if (
        next.span.start.offset !== closing.end.offset &&
        (next.text === "as" || next.text === "when" || next.text === "derives")
      ) {
        return components.length === 1
          ? this.#grouped(components[0]!, opening, closing)
          : { kind: "Tuple", elements: components, span: spanFrom(opening, closing) };
      }
      const token = this.#advance();
      const glued = token.span.start.offset === closing.end.offset;
      if (!glued) {
        this.#errorAt(token.span, "a pattern's name is written against the parenthesis: `(n, d)rat`");
      }
      const name = parsedName(token as Lexed.NameToken);
      if (this.#markAt() !== undefined) {
        const mark = this.#advance();
        this.#errorAt(mark.span, `a pattern use has no effect mark; remove \`${markText(mark.kind)}\``);
      }
      // A declared pattern's component list mirrors its expression form's,
      // an argument list (Pattern Declarations §3.2), so a component takes a
      // type in its own parentheses, as a constructor's slot does.
      this.#refuseBareTypes(
        components.filter((component): component is Parsed.TypedPattern =>
          component.kind === "Typed" && Parsed.isBareTypedPattern(component)
        ),
        spanFrom(opening, name.span),
      );
      return { kind: "Declared", components, name, span: spanFrom(opening, this.#previous().span) };
    }
    return components.length === 1
      ? this.#grouped(components[0]!, opening, closing)
      : { kind: "Tuple", elements: components, span: spanFrom(opening, closing) };
  }

  #parseExpression(
    minimumBindingPower = 0,
    stops: ReadonlySet<TokenKind> = itemEnds,
    /**
     * Whether a mark may end this expression with no argument list of its own.
     * True for a `|>` stage and nowhere else (#355 ruling 1): the rewrite is
     * what supplies that call's arguments, so the stage is a call-in-waiting.
     */
    stageMarkAllowed = false,
  ): Parsed.Expr {
    const effectiveStops = withStops(stops, ...structuralEnds);
    let left = this.#parsePrefix(effectiveStops);

    while (!effectiveStops.has(this.#current().kind)) {
      const mark = this.#markAt();
      // A dot nothing followed (`#parseAccess`) is kept only where nothing
      // attaches after it: a call, index, mark or further dot meets the
      // recovery node it always met, so what it reports is unchanged.
      if (
        left.kind === "Access" && left.unfinished === true &&
        (mark !== undefined || this.#at("Question") || this.#at("LeftParen") ||
          this.#at("Dot") || this.#at("LeftBracket"))
      ) {
        left = { kind: "ErrorExpr", span: left.receiver.span };
      }
      // `^` and `~` standing where an operator would — before an operand, or
      // with space on both sides — take `bitwise.md` §9's redirect, not the
      // mark seat's (Lexer §8.3).
      if (mark === "caret" && this.#markStandsAsOperator(left)) {
        if (minimumBindingPower > 9) break;
        const caret = this.#advance();
        this.#errorAt(caret.span, "Hexagon spells bitwise exclusive or `bxor`; a power is `**`");
        const right = this.#parseExpression(10, effectiveStops);
        left = { kind: "Binary", operator: "BitXor", left, right, span: spanFrom(left.span, right.span) };
        continue;
      }
      if (mark === "tilde" && this.#markStandsAsOperator(left)) {
        const tilde = this.#advance();
        this.#errorAt(tilde.span, "Hexagon spells bitwise complement `bnot`");
        continue;
      }
      if (mark !== undefined || this.#at("Question")) {
        const taken = this.#takeMark();
        const token = { span: taken.span };
        // Lexer §8.1: a mark is written *glued* — to the callee it marks, and to
        // the `(` it governs. Whitespace on either side is the same defect the
        // seat rule reports, because a floating mark is exactly a mark with no
        // argument list it visibly belongs to.
        const gluedToCallee = token.span.start.offset === left.span.end.offset;
        if (this.#at("LeftParen")) {
          if (gluedToCallee && this.#current().span.start.offset === token.span.end.offset) {
            left = this.#parseCall(left, taken.mark, token.span, taken.reading, taken.markInError);
            continue;
          }
          this.#errorAt(token.span, markSeatError);
          // Parsed as the call it plainly is, so one spacing slip reports once.
          left = this.#parseCall(left, taken.mark, token.span, taken.reading, taken.markInError);
          continue;
        }
        if (stageMarkAllowed) {
          if (!gluedToCallee) this.#errorAt(token.span, markSeatError);
          this.#stageMark = {
            mark: taken.mark,
            span: token.span,
            ...(taken.reading === undefined ? {} : { reading: true as const }),
            ...(taken.markInError === undefined ? {} : { markInError: true as const }),
          };
          break;
        }
        this.#errorAt(token.span, markSeatError);
        continue;
      }
      if (minimumBindingPower <= POSTFIX_POWER) {
        if (this.#at("LeftParen")) {
          left = this.#parseCall(left);
          continue;
        }
        if (this.#at("Dot")) {
          left = this.#parseAccess(left);
          continue;
        }
        if (this.#at("LeftBracket")) {
          left = this.#parseIndex(left);
          continue;
        }
      }

      // `bitwise.md` §9: JavaScript's `|` and glued shift runs after a complete
      // operand. Nothing else puts them there — or-patterns and union bars are
      // parsed before this loop is ever reached — so each is reported with its
      // Hexagon spelling and the right operand is still parsed, so one slip
      // reports once.
      if (this.#at("Bar") && minimumBindingPower <= 8) {
        const bar = this.#advance();
        this.#errorAt(bar.span, "Hexagon spells bitwise or `bor`");
        const right = this.#parseExpression(9, effectiveStops);
        left = { kind: "Binary", operator: "BitOr", left, right, span: spanFrom(left.span, right.span) };
        continue;
      }
      const shift = this.#gluedShiftAt();
      if (shift !== undefined && minimumBindingPower <= 10) {
        let end = this.#current().span;
        for (let count = 0; count < shift.length; count += 1) end = this.#advance().span;
        this.#errorAt(
          spanFrom(shift.start, end),
          shift.length === 3
            ? "Hexagon has no shift operators; write `x.toUint32().shiftRight(n)`"
            : `Hexagon has no shift operators; write \`x.${shift.name}(n)\``,
        );
        const right = this.#parseExpression(11, effectiveStops);
        left = { kind: "ErrorExpr", span: spanFrom(left.span, right.span) };
        continue;
      }

      if (this.#at("Fraction") && FRACTION_LEFT_POWER >= minimumBindingPower) {
        const token = this.#advance();
        const chained = left.kind === "PatternConstruction" && left.fraction === true;
        if (chained) {
          this.#errorAt(token.span, FRACTION_CHAIN);
        } else {
          this.#fractionTokens.push(token.span);
        }
        const right = this.#parseExpression(FRACTION_RIGHT_POWER, effectiveStops);
        // A chain is reported once, and its sides draw nothing further.
        if (chained) {
          left = { kind: "ErrorExpr", span: spanFrom(left.span, right.span) };
          continue;
        }
        left = {
          kind: "PatternConstruction",
          components: [left, right],
          name: { text: "//", startClass: "non-upper", span: token.span },
          fraction: true,
          span: spanFrom(left.span, right.span),
        };
        continue;
      }

      const operation = this.#infixAt();
      if (operation === undefined || operation.leftBindingPower < minimumBindingPower) {
        break;
      }

      const token = this.#advance();
      const pipeStage = operation.operator === "Pipe";
      // A line ending in `:=` opens a block, as a binding's `=` does, and the
      // value assigned is that block (Lexer & Layout §2.1; Operators §12).
      let right: Parsed.Expr = (pipeStage ? this.#assertStage(left, token) : undefined) ??
        (operation.assignment === true && this.#at("VOpen")
        ? this.#parseBlock()
        : this.#parseExpression(
          operation.rightBindingPower,
          effectiveStops,
          pipeStage,
        ));
      // A stage is a call-in-waiting (the rewrite supplies its arguments), so
      // an unfinished dot there is one a call attaches to, as in the loop above.
      if (pipeStage && right.kind === "Access" && right.unfinished === true) {
        right = { kind: "ErrorExpr", span: right.receiver.span };
      }
      const stageMark = pipeStage ? this.#stageMark : undefined;
      if (pipeStage) this.#stageMark = undefined;
      if (operation.assignment === true) {
        if (left.kind === "Assignment") {
          this.#errorAt(token.span, "`:=` does not chain; assignment produces `Unit`");
        }
        left = {
          kind: "Assignment",
          target: left,
          value: right,
          span: spanFrom(left.span, right.span),
        };
      } else if (operation.comparison !== undefined) {
        left = left.kind === "Comparison"
          ? {
              kind: "Comparison",
              operands: [...left.operands, right],
              operators: [...left.operators, operation.comparison],
              span: spanFrom(left.span, right.span),
            }
          : {
              kind: "Comparison",
              operands: [left, right],
              operators: [operation.comparison],
              span: spanFrom(left.span, right.span),
            };
      } else {
        const operator = requiredOperator(operation, token);
        if (
          operator === "Range" &&
          left.kind === "Binary" &&
          left.operator === "Range"
        ) {
          this.#errorAt(token.span, "`..` does not chain; write separate ranges");
        }
        left = {
          kind: "Binary",
          operator,
          left,
          right,
          ...(stageMark === undefined
            ? {}
            : {
              mark: stageMark.mark,
              markSpan: stageMark.span,
              ...(stageMark.reading === undefined ? {} : { reading: true as const }),
              ...(stageMark.markInError === undefined ? {} : { markInError: true as const }),
            }),
          span: spanFrom(left.span, stageMark?.span ?? right.span),
        };
      }
    }

    return left;
  }

  /**
   * A run of two or three `<` or `>` tokens written with no space between them
   * — JavaScript's `<<`, `>>`, `>>>`, which Hexagon spells as named shifts.
   */
  #gluedShiftAt():
    | { readonly length: number; readonly name: string; readonly start: Source.Span }
    | undefined {
    const first = this.#current();
    if (first.kind !== "Less" && first.kind !== "Greater") return undefined;
    let length = 1;
    let previous = first;
    while (length < 3) {
      const next = this.#peek(length);
      if (next.kind !== first.kind || next.span.start.offset !== previous.span.end.offset) break;
      previous = next;
      length += 1;
    }
    if (length < 2 || (first.kind === "Less" && length > 2)) return undefined;
    return {
      length,
      name: first.kind === "Less" ? "shiftLeft" : "shiftRight",
      start: first.span,
    };
  }

  /** The infix operation the current token spells, contextual words included. */
  #infixAt(): Infix | undefined {
    const token = this.#current();
    return token.kind === "NonUpperName"
      ? bitwiseInfix.get((token as Lexed.NameToken).text)
      : infix.get(token.kind);
  }

  #parsePrefix(stops: ReadonlySet<TokenKind>): Parsed.Expr {
    // No lambda may start where the next `=>` is already spoken for (§6.5's guard pin,
    // `#arrowIsClaimed`) — it belongs to the arm, and eating it strands the arm.
    if (!this.#arrowIsClaimed(stops)) {
      if (this.#atPatternParameterLambda()) {
        return this.#parsePatternParameterLambda(stops);
      }
      if (this.#atTypeParameterLambda()) {
        const start = this.#current().span;
        const typeParameters = this.#parseTypeParameters();
        const lambda = this.#parseLambda(stops, typeParameters, start);
        this.#pendingTypeParameterLambdas.set(lambda, start);
        return lambda;
      }
      if (this.#isParenthesizedLambda()) {
        return this.#parseLambda(stops);
      }
    }
    if (this.#at("Fraction")) return this.#refuseLeadingFraction();
    if (this.#at("Minus")) {
      const start = this.#advance();
      const operand = this.#parseExpression(NEGATE_OPERAND_POWER, stops);
      return {
        kind: "Unary",
        operator: "Negate",
        operand,
        span: spanFrom(start.span, operand.span),
      };
    }
    if (this.#at("Bnot")) {
      const start = this.#advance();
      const operand = this.#parseExpression(BNOT_OPERAND_POWER, stops);
      return {
        kind: "Unary",
        operator: "BitNot",
        operand,
        span: spanFrom(start.span, operand.span),
      };
    }
    if (this.#at("Not")) {
      const start = this.#advance();
      const operand = this.#parseExpression(6, stops);
      return {
        kind: "Unary",
        operator: "Not",
        operand,
        span: spanFrom(start.span, operand.span),
      };
    }
    if (this.#at("Bang")) {
      // Effects §9's prefix row. A mark governs an argument list and an argument
      // list follows something, so a mark *here* has no call to speak for. A `!`
      // in this seat is the negation the scanner used to redirect before the
      // mark made it a token, and the redirect is the parser's now (Lexer §8.2).
      const token = this.#advance();
      this.#errorAt(token.span, "Hexagon spells logical negation `not`");
      // Recovery keeps the operand: the writer's expression is what follows, and
      // reporting it missing on top of the redirect would say the same mistake
      // twice.
      return this.#parseExpression(6, stops);
    }
    if (this.#at("Tilde")) {
      // `~` here is JavaScript's bitwise complement (`bitwise.md` §9), and reads
      // as `bnot` so the operand still parses.
      const start = this.#advance();
      this.#errorAt(start.span, "Hexagon spells bitwise complement `bnot`");
      const operand = this.#parseExpression(BNOT_OPERAND_POWER, stops);
      return { kind: "Unary", operator: "BitNot", operand, span: spanFrom(start.span, operand.span) };
    }
    if (this.#at("Caret")) {
      const token = this.#advance();
      this.#errorAt(token.span, "Hexagon spells bitwise exclusive or `bxor`; a power is `**`");
      return this.#parseExpression(10, stops);
    }
    if (this.#at("If")) {
      return this.#parseIf(stops);
    }
    if (this.#at("Do")) {
      return this.#parseStrayDo(stops);
    }
    if (this.#at("While")) {
      return this.#parseWhile(stops);
    }
    if (this.#at("For")) {
      return this.#parseFor(stops);
    }
    if (this.#at("Match")) {
      return this.#parseMatch(stops);
    }
    if (this.#at("Try")) {
      return this.#parseTry(stops);
    }
    if (this.#at("Attempt") || this.#at("Assume")) {
      return this.#parseBodyForm(stops);
    }
    if (this.#at("Assert")) {
      return this.#parseAssert(stops);
    }

    return this.#parsePrimary(stops);
  }

  #parsePrimary(stops: ReadonlySet<TokenKind>): Parsed.Expr {
    const token = this.#current();
    switch (token.kind) {
      case "NonUpperName":
      case "UpperName":
        this.#advance();
        return { kind: "Name", name: parsedName(token), span: token.span };
      case "True":
      case "False": {
        // #147: not a literal any more — a reserved spelling with a fixit.
        this.#advance();
        this.#redirectBooleanWord(token, token.kind === "True" ? "true" : "false");
        return { kind: "ErrorExpr", span: token.span };
      }
      case "Integer":
        this.#advance();
        if (token.recovered === true) {
          this.#reportOversizedInteger(token.span, token.spelling ?? token.decimal);
          return { kind: "ErrorExpr", span: token.span };
        }
        return {
          kind: "Integer",
          decimal: token.decimal,
          ...(token.written === undefined ? {} : { written: token.written }),
          span: token.span,
        };
      case "BigInt":
        this.#advance();
        return {
          kind: "BigInt",
          decimal: token.decimal,
          ...(token.written === undefined ? {} : { written: token.written }),
          span: token.span,
        };
      case "Dec":
        this.#advance();
        return {
          kind: "Dec",
          coefficient: token.coefficient,
          decimalPlaces: token.decimalPlaces,
          span: token.span,
        };
      case "Float":
        this.#advance();
        // Lexer §9's recovery form is "never part of the public successful token
        // inventory", and that binds this seat as it binds the pattern seat: the
        // spelling overflowed, the lexer has reported it, and admitting it as a
        // literal put the `Infinity` the conversion produced into the emitted
        // module (`let x: Float = 1.0e309` emitted `1.0e309`, and an overflow arm's
        // test emitted `true`). An error expression instead — the report already
        // stands, so nothing is added here.
        if (token.recovered === true) return { kind: "ErrorExpr", span: token.span };
        return {
          kind: "Float",
          spelling: token.spelling,
          value: token.value,
          span: token.span,
        };
      case "String":
        this.#advance();
        return this.#parseString(token);
      case "LeftBracket":
        return this.#parseVector(stops);
      case "LeftParen":
        return this.#parseParenthesized(stops);
      case "LeftBrace":
        return this.#parseRecord(stops);
      default:
        this.#error(token.kind === "Comma" ? itemlessComma : `expected an expression, found ${describe(token.kind)}`);
        if (!stops.has(token.kind)) {
          this.#advance();
        }
        return { kind: "ErrorExpr", span: token.span };
    }
  }

  /** Parses eager vector literals; spread is deliberately pattern-only in v1. */
  #parseVector(stops: ReadonlySet<TokenKind>): Parsed.VectorExpr {
    const opening = this.#advance();
    const elements: Parsed.Expr[] = [];
    while (!this.#at("RightBracket") && !this.#at("Eof")) {
      if (this.#at("Spread")) {
        const spread = this.#advance();
        this.#errorAt(
          spread.span,
          "spread is vector-pattern syntax; use a named Vector operation to combine values",
        );
      }
      elements.push(this.#parseExpression(0, insideBrackets(stops, "Comma", "RightBracket")));
      if (!this.#at("Comma")) break;
      this.#advance();
    }
    const closing = this.#expect("RightBracket", "expected `]` after vector elements");
    return {
      kind: "Vector",
      elements,
      span: spanFrom(opening.span, closing?.span ?? elements.at(-1)?.span ?? opening.span),
    };
  }

  /**
   * Term braces hold three forms (Products §3.3/§9): the literal `{x = e}`, the bare copy
   * `{...p}`, and the functional update `{p with x = e}`. Update and copy share one AST
   * node — the head becomes `spread`, which is exactly what both emit — so only the
   * surface grammar distinguishes them. The retired JS idioms (`{...p, x = e}` and
   * `{...a, ...b}`) parse on after their permanent §6 fixit, so one habit yields one error.
   */
  #parseRecord(stops: ReadonlySet<TokenKind>): Parsed.Expr {
    const opening = this.#advance();
    const innerStops = insideBrackets(stops, "Comma", "RightBrace");
    let spread: Parsed.Expr | undefined;
    let update = false;
    let retiredSpread = false;
    const fields: Parsed.RecordField[] = [];
    const names = new Set<string>();
    if (this.#atRecordUpdate()) {
      const head = this.#parseExpression(0, innerStops);
      if (!isDottedPath(head)) {
        this.#errorAt(
          head.span,
          "a record update head must be a name or a dotted path; bind the base first: `let base = f(x)`",
        );
      }
      // The head expression may have stopped short of the `with` the scan found; skipping
      // to it keeps the overrides parsing under the one error already reported.
      while (!this.#atContextual("with") && !this.#at("RightBrace") && !this.#at("Eof")) {
        this.#advance();
      }
      if (this.#atContextual("with")) this.#advance();
      spread = head;
      update = true;
    } else if (this.#at("Spread")) {
      this.#advance();
      spread = this.#parseExpression(0, innerStops);
      if (this.#at("Comma")) this.#advance();
      if (!this.#at("RightBrace") && !this.#at("Eof")) {
        this.#reportRetiredSpread(this.#at("Spread"));
        retiredSpread = true;
        update = true;
      }
    }
    while (!this.#at("RightBrace") && !this.#at("Eof")) {
      if (this.#at("Spread")) {
        // A spread reached from the field loop is the same retired habit; report it once
        // per brace, then consume it so the surrounding fields still parse.
        if (!retiredSpread) {
          this.#reportRetiredSpread(spread !== undefined);
          retiredSpread = true;
        }
        this.#advance();
        this.#parseExpression(0, innerStops);
        if (this.#at("Comma")) this.#advance();
        continue;
      }
      const token = this.#takeFieldLabel("record fields must be non-uppercase-start names");
      if (token === undefined) break;
      const name = parsedName(token);
      const separator = this.#recordFieldSeparator(name.text);
      let value: Parsed.Expr;
      if (separator === undefined) {
        value = this.#refusedPuns.has(name.span.start.offset)
          ? { kind: "ErrorExpr", span: name.span }
          : { kind: "Name", name, span: name.span };
      } else {
        value = this.#parseExpression(0, insideBrackets(stops, "Comma", "RightBrace"));
      }
      const punned = separator === undefined;
      if (names.has(name.text)) this.#errorAt(name.span, `duplicate record field \`${name.text}\``);
      names.add(name.text);
      fields.push({ name, punned, value, span: spanFrom(name.span, value.span) });
      if (!this.#at("Comma")) break;
      this.#advance();
    }
    const closing = this.#expect("RightBrace", "expected `}` after record fields");
    const span = spanFrom(opening.span, closing?.span ?? fields.at(-1)?.span ?? opening.span);
    if (update && fields.length === 0 && !retiredSpread) {
      this.#errorAt(span, "a record update needs at least one override; the no-override copy is `{ ...p }`");
    }
    return {
      kind: "Record",
      ...(spread === undefined ? {} : { spread }),
      fields,
      span,
    };
  }

  /**
   * The two retired spread idioms (Products §6). Two spreads in one brace is JS's merge;
   * anything else a spread carries is the spread-spelled update. Both are permanent
   * diagnostics — the habits outlive the syntax that once accepted them.
   */
  #reportRetiredSpread(merge: boolean): void {
    this.#error(
      merge
        ? "Hexagon has no record merge; `{ ...p }` copies, `{ p with f = e }` updates"
        : "records update with `with`: `{ p with x = 3.0 }`; `{ ...p }` alone is the copy/crossing",
    );
  }

  /**
   * Products §3.3: a term brace is an update when the contextual word `with` stands at the
   * brace's own nesting depth, after a head and before its overrides — the decision is one
   * token past the head path. `with` is contextual, never reserved: it is a *field* when
   * `=`, `,`, or `}` follows (`{with = 3}`, `{with}`), and a *value* when the token before
   * it cannot end an expression (`{x = with}`). A `with` inside a nested literal belongs to
   * that literal, and the scan stops at the first override separator, so a later field's
   * `with` is never mistaken for this brace's.
   */
  #atRecordUpdate(): boolean {
    let depth = 0;
    for (let distance = 0; ; distance += 1) {
      const token = this.#peek(distance);
      if (token.kind === "Eof") return false;
      if (opensNesting.has(token.kind)) depth += 1;
      else if (closesNesting.has(token.kind)) {
        if (depth === 0) return false; // this brace's own `}`
        depth -= 1;
      } else if (depth === 0) {
        if (token.kind === "Comma") return false;
        if (distance > 0 && token.kind === "NonUpperName" && token.text === "with") {
          const before = this.#peek(distance - 1).kind;
          const after = this.#peek(distance + 1).kind;
          // A keyword after `with` is a keyword-named field's pun, `{ev with type}`:
          // still an update, so the pun refusal names the field rather than the
          // brace misreading as a literal (Lexer §4.4).
          const keyword = isKeywordToken(this.#peek(distance + 1));
          if (endsExpression.has(before) && (after === "NonUpperName" || after === "RightBrace" || keyword)) {
            return true;
          }
        }
      }
    }
  }

  #parseString(token: Lexed.StringToken): Parsed.StringExpr {
    const parts: Parsed.StringPart[] = token.parts.map((part) => {
      if (part.kind === "Text") {
        return { kind: "Text", value: part.value, span: part.span };
      }
      const expression = new Parser(
        part.tokens,
        this.#diagnostics,
        DocBlocks.none(this.#diagnostics),
        this.#text,
      ).parseStandaloneExpression();
      return { kind: "Interpolation", expression, span: part.span };
    });
    return { kind: "String", parts, span: token.span };
  }

  /**
   * The parenthesized form: `()`, a group, an ascription, or a tuple
   * (Ascription §2.1, Products §2.1). Every element is `expression (: Type)?`;
   * one *ascribed* element is the ascription expression, and the rest is
   * unchanged — there are no 1-tuples, so `(e)` can only be grouping and
   * `(e: T)` can only be ascription (§2.1's conflict-free argument).
   */
  #parseParenthesized(stops: ReadonlySet<TokenKind>): Parsed.Expr {
    const opening = this.#advance();
    if (this.#at("RightParen")) {
      const closing = this.#advance();
      return { kind: "Unit", span: spanFrom(opening.span, closing.span) };
    }

    const expression = this.#parseElement(stops);
    if (this.#at("Comma")) {
      const elements: Parsed.Expr[] = [expression];
      let trailing: Source.Span | undefined;
      while (this.#at("Comma")) {
        const comma = this.#advance();
        // A list may end with a comma (Lexer & Layout §7).
        if (this.#at("RightParen")) {
          trailing = comma.span;
          break;
        }
        elements.push(this.#parseElement(stops));
      }
      const closing = this.#expect("RightParen", "expected `)` after tuple elements");
      const construction = this.#patternConstruction(elements, opening.span, closing?.span ?? elements.at(-1)!.span);
      // One item and a comma make no tuple; a suffix form's one component may
      // take it, since its parentheses are the component list's (§7).
      if (elements.length === 1 && construction.kind !== "PatternConstruction") {
        // `(,)` has had its one report, at the comma, as one with no item before it.
        if (expression.kind !== "ErrorExpr") this.#errorAt(trailing!, oneItemTuple);
        return { kind: "ErrorExpr", span: spanFrom(opening.span, closing?.span ?? expression.span) };
      }
      return construction;
    }
    const closing = this.#expect("RightParen", "expected `)` after expression");
    const construction = this.#patternConstruction([expression], opening.span, closing?.span ?? expression.span);
    // A suffix parsed at this parenthesis replaces the grouped form. An inner
    // construction merely passes through `#patternConstruction`; it still
    // needs this pair of parentheses in its span so an immediately following
    // call mark is glued to the grouped callee: `((x)p)!()`.
    if (construction.kind === "PatternConstruction" && construction !== expression) return construction;
    if (expression.kind === "Ascription") {
      // The group parentheses *are* the ascription's delimiters (§2.1): wrapping
      // it in a `Group` too would leave two nodes where the source wrote one
      // form, and every read-through would have to know about both.
      return { ...expression, span: spanFrom(opening.span, closing?.span ?? expression.span) };
    }
    return {
      kind: "Group",
      expression,
      span: spanFrom(opening.span, closing?.span ?? expression.span),
    };
  }

  /** #834's parenthesized component list followed by its glued pattern name. */
  #patternConstruction(
    components: readonly Parsed.Expr[],
    opening: Source.Span,
    closing: Source.Span,
  ): Parsed.Expr {
    // A bitwise word with a space before it is the operator, never a misspaced
    // suffix name (`bitwise.md` §3.1): `(a bor b) band mask`. Glued, the seat
    // keeps its priority and `(a bor b)band` is a construction.
    const next = this.#current();
    const spacedBitwise = next.kind === "NonUpperName" &&
      bitwiseInfix.has((next as Lexed.NameToken).text) &&
      next.span.start.offset !== closing.end.offset;
    // Glued and followed by an operand on its line, the word cannot be a suffix
    // that compiles — a construction then meets a juxtaposed operand — so the
    // slip is the missing space, reported once with that rewrite, and the word
    // is read as the operator it was meant to be.
    const gluedBitwise = next.kind === "NonUpperName" &&
      bitwiseInfix.has((next as Lexed.NameToken).text) && !spacedBitwise &&
      operandStarts.has(this.#peek(1).kind) &&
      this.#peek(1).span.start.line === next.span.end.line;
    if (gluedBitwise) {
      const word = (next as Lexed.NameToken).text;
      this.#diagnostics.add({
        severity: "error",
        message: `\`${word}\` written against \`)\` is a pattern's suffix seat; ` +
          `for the bitwise operator write a space: \`) ${word}\``,
        primary: next.span,
        fixes: [{ message: "write a space", edits: [{ span: next.span, replacement: ` ${word}` }] }],
      });
    }
    // A spaced `with` is a `match` head's closing word, or a record update's
    // (Lexer §4.2): only one written against the `)` is the suffix seat.
    const spacedWith = next.kind === "NonUpperName" && (next as Lexed.NameToken).text === "with" &&
      next.span.start.offset !== closing.end.offset;
    if (!this.#at("NonUpperName") || spacedBitwise || gluedBitwise || spacedWith) {
      return components.length === 1
        ? components[0]!
        : { kind: "Tuple", elements: components, span: spanFrom(opening, closing) };
    }
    const token = this.#advance();
    const glued = token.span.start.offset === closing.end.offset;
    if (!glued) {
      this.#errorAt(token.span, "a pattern's name is written against the parenthesis: `(n, d)rat`");
    }
    const name = parsedName(token as Lexed.NameToken);
    this.#refuseBareAscriptions(components, spanFrom(opening, name.span));
    let mark: Parsed.CallMark | undefined;
    let markSpan: Source.Span | undefined;
    let reading: true | undefined;
    let markInError: true | undefined;
    if (this.#markAt() !== undefined || this.#at("Question")) {
      const taken = this.#takeMark();
      markInError = taken.markInError;
      if (taken.span.start.offset !== name.span.end.offset) {
        this.#errorAt(taken.span, markSeatError);
      }
      mark = taken.mark;
      markSpan = taken.span;
      reading = taken.reading;
      if (this.#markAt() !== undefined || this.#at("Question")) {
        const duplicate = this.#advance();
        this.#errorAt(duplicate.span, markSeatError);
      }
    }
    return {
      kind: "PatternConstruction", components, name,
      ...(mark === undefined ? {} : {
        mark,
        markSpan: markSpan!,
        ...(reading === undefined ? {} : { reading }),
        ...(markInError === undefined ? {} : { markInError }),
      }),
      span: spanFrom(opening, markSpan ?? name.span),
    };
  }

  /**
   * Pattern Declarations §3.2: a construction's component list is an argument
   * list, and an argument is ascribed in its own parentheses as any argument is.
   * `(1n: BigInt, 2n)rat` and `(7: Int)id` are the element rule's ascriptions,
   * sharing the list's parentheses, and are refused with their own; the
   * pattern form's twin is `#refuseBareTypes`.
   */
  #refuseBareAscriptions(components: readonly Parsed.Expr[], whole: Source.Span): void {
    for (const component of components) {
      if (
        component.kind !== "Ascription" ||
        component.span.start.offset !== component.expression.span.start.offset
      ) continue;
      const text = this.#sourceText(component.span);
      const before = this.#text.slice(whole.start.offset, component.span.start.offset);
      const after = this.#text.slice(component.span.end.offset, whole.end.offset);
      this.#diagnostics.add({
        severity: "error",
        message: "the list is an argument list; ascribe an argument in its own parentheses: " +
          `\`${before}(${text})${after}\``,
        primary: component.span,
        fixes: [{
          message: `write \`(${text})\``,
          edits: [{ span: component.span, replacement: `(${text})` }],
        }],
      });
    }
  }

  /**
   * One parenthesized element: `expression (: Type)?` (Ascription §2.1).
   *
   * The colon binds loosest within the element (§2.2) — it ends whatever
   * expression form is open, the eats-right forms included — which falls out of
   * parsing the element expression to completion first: `Colon` already halts
   * the expression loop, so the whole element is in hand when the colon is
   * reached.
   */
  #parseElement(stops: ReadonlySet<TokenKind>): Parsed.Expr {
    const expression = this.#parseExpression(
      0,
      insideBrackets(stops, "Comma", "RightParen"),
    );
    if (!this.#at("Colon")) return expression;
    this.#advance();
    if (!this.#startsType()) {
      // Products §2.2: `(x: 1, y: 2)` is the C# named-tuple habit. The element
      // colon is grammar now, so the failure lands one token later — on the term
      // standing where a type must — and the hint is the one that spec has
      // always carried. Reserved for the shape that habit actually produces: a
      // bare lowercase name ascribed to something that cannot be a type.
      const message = expression.kind === "Name" && expression.name.startClass === "non-upper"
        ? "tuples are positional; for named fields use a record: `{ x = 1, y = 2 }`"
        : "expected a type annotation";
      this.#error(message);
      this.#synchronize(insideBrackets(stops, "Comma", "RightParen", "Eof"));
      return { kind: "ErrorExpr", span: expression.span };
    }
    const annotation = this.#parseTypeAnnotation();
    if (annotation === undefined) {
      this.#synchronize(insideBrackets(stops, "Comma", "RightParen", "Eof"));
      return { kind: "ErrorExpr", span: expression.span };
    }
    return {
      kind: "Ascription",
      expression,
      annotation,
      span: spanFrom(expression.span, annotation.span),
    };
  }

  /** Whether the current token can begin a type (Functions §5's operand set). */
  #startsType(): boolean {
    return typeOperandStarts.has(this.#current().kind);
  }

  #parseCall(
    callee: Parsed.Expr,
    mark?: Parsed.CallMark,
    markSpan: Source.Span = callee.span,
    reading?: true,
    markInError?: true,
  ): Parsed.Expr {
    const opening = this.#advance();
    const args: Parsed.Expr[] = [];
    const stops = new Set<TokenKind>(["Comma", "RightParen", "Eof"]);

    while (!this.#at("RightParen") && !this.#at("Eof")) {
      args.push(this.#parseExpression(0, stops));
      if (!this.#at("Comma")) {
        break;
      }
      this.#advance();
    }

    const closing = this.#expect("RightParen", "expected `)` after arguments");
    return {
      kind: "Call",
      callee,
      arguments: args,
      ...(mark === undefined ? {} : {
        mark,
        markSpan,
        ...(reading === undefined ? {} : { reading }),
        ...(markInError === undefined ? {} : { markInError }),
      }),
      span: spanFrom(callee.span, closing?.span ?? args.at(-1)?.span ?? callee.span),
    };
  }

  #parseAccess(receiver: Parsed.Expr): Parsed.Expr {
    const dot = this.#advance();
    // No `union` special case here any more (#373). While `union` was a hard
    // keyword this arm existed so `Vector.union` could at least *parse* as a
    // field — the one position a reserved word was let through. The word is
    // contextual now, so it arrives as an ordinary `NonUpperName` and the
    // general path below takes it, which is why `Set.union(a, b)` needs nothing
    // written for it.
    const field = this.#takeAnyName("expected a field name after `.`");
    if (field === undefined) {
      // Decision 2 of the language-server plan, ruled (a): the dot is kept
      // with no name yet, so the editor can ask what it would accept.
      const after = { ...dot.span, start: dot.span.end };
      return {
        kind: "Access",
        receiver,
        field: { text: "", startClass: "non-upper", span: after },
        span: spanFrom(receiver.span, dot.span),
        unfinished: true,
      };
    }
    return {
      kind: "Access",
      receiver,
      field: parsedName(field),
      span: spanFrom(receiver.span, field.span),
    };
  }

  #parseIndex(receiver: Parsed.Expr): Parsed.Expr {
    this.#advance();
    const index = this.#parseExpression(0, new Set(["RightBracket", "Eof"]));
    // An index holds one expression, not a list (Lexer & Layout §7): a comma
    // before its `]` is reported once, and the bracket still closes it.
    if (this.#at("Comma") && this.#peek(1).kind === "RightBracket") {
      this.#error("expected `]` after index");
      this.#advance();
    }
    const closing = this.#expect("RightBracket", "expected `]` after index");
    return {
      kind: "Index",
      receiver,
      index,
      span: spanFrom(receiver.span, closing?.span ?? index.span),
    };
  }

  #parseIf(outerStops: ReadonlySet<TokenKind>): Parsed.Expr {
    const start = this.#advance();
    const mark = this.#diagnostics.count;
    const condition = this.#parseExpression(
      0,
      withStops(outerStops, "Then", "VOpen"),
    );

    let consequence: Parsed.Expr;
    let alternative: Parsed.Expr;
    // Set when `else` is omitted: the alternative is a synthesized `Unit`
    // (`else ()` sugar, Operators §11.2). The checker forces the `then`
    // branch to `Unit`; the AST always carries both branches.
    let elseless = false;
    if (this.#at("Then")) {
      this.#advance();
      consequence = this.#parseBodyExpression(withStops(outerStops, "Else"));
    } else {
      // Lexer & Layout §2.4: the head is the `if`'s, and so is the one report.
      this.#reportMissingCloser(start, condition, mark, "then",
        "`if` requires `then`; write `if condition then` before the indented true branch");
      if (this.#at("VOpen")) {
        consequence = this.#parseBlock();
      } else {
        // The branch stands, as an error, over the first token the head met.
        const met = this.#current().span;
        this.#skipUnfinishedHead(withStops(outerStops, "Else"), start);
        consequence = { kind: "ErrorExpr", span: met };
      }
    }
    if (this.#at("Else")) {
      this.#advance();
      alternative = this.#at("If")
        ? this.#parseIf(outerStops)
        : this.#parseBodyExpression(outerStops);
    } else {
      alternative = { kind: "Unit", span: this.#current().span };
      elseless = true;
    }

    return {
      kind: "If",
      condition,
      consequence,
      alternative,
      elseless,
      span: spanFrom(start.span, alternative.span),
    };
  }

  /**
   * A `do` that closes no `for` or `while` head: the `do … while` habit (Loops
   * §10.2). One report, at the `do`; its body is read for recovery, and a
   * `while` that follows it at its column draws no report of its own.
   */
  #parseStrayDo(stops: ReadonlySet<TokenKind>): Parsed.Expr {
    const word = this.#advance();
    this.#errorAt(word.span, "Hexagon has no `do … while` loop; a loop's condition comes first — " +
      "write `while condition do` with the body beneath it");
    if (this.#at("VOpen")) this.#parseBlock();
    else this.#skipUnfinishedHead(stops);
    if (this.#at("VSep") && this.#peek(1).kind === "While") {
      this.#advance();
      this.#skipUnfinishedHead(stops);
    }
    return { kind: "ErrorExpr", span: word.span };
  }

  #parseWhile(outerStops: ReadonlySet<TokenKind>): Parsed.Expr {
    const start = this.#advance();
    const mark = this.#diagnostics.count;
    const condition = this.#parseExpression(0, withStops(outerStops, "Do", "VOpen"));
    const body = this.#parseLoopBody(start, condition, mark, outerStops,
      "`while` requires `do`; write `while condition do` before the indented body");
    return {
      kind: "While",
      condition,
      body,
      span: spanFrom(start.span, body.span),
    };
  }

  #parseFor(outerStops: ReadonlySet<TokenKind>): Parsed.Expr {
    const start = this.#advance();
    let pattern: Parsed.Pattern = this.#parsePattern() ?? {
      kind: "Wildcard" as const,
      span: this.#current().span,
    };
    // Pattern Matching §6.4: the head takes no binding annotation, since its
    // elements already exist when it binds them. The element's type is a typed
    // pattern, so `for x: T in xs` is read as one and refused with its spelling.
    let unparenthesised: Parsed.TypedPattern | undefined;
    if (this.#at("Colon")) {
      const typed = this.#parseBareTypeAfter(pattern);
      if (typed !== undefined && !this.#headedByRefusedFault(pattern)) pattern = unparenthesised = typed;
    }
    this.#expect("In", "expected `in` after `for` pattern");
    const mark = this.#diagnostics.count;
    const iterable = this.#parseExpression(0, withStops(outerStops, "Do", "VOpen"));
    if (unparenthesised !== undefined) {
      // The pattern's text carries the refusals already made inside it.
      const typed = this.#textWithBareEdits(unparenthesised.span);
      // The iterable is quoted where it is short enough to read on one line.
      const iterableText = this.#sourceText(iterable.span);
      const shown = iterableText.includes("\n") || iterableText.length > 40 ? "…" : iterableText;
      this.#diagnostics.add({
        severity: "error",
        message: "write the element's type in the pattern: " +
          `\`for (${typed}) in ${shown} do\``,
        primary: unparenthesised.annotation.span,
        fixes: [{
          message: `write \`(${typed})\``,
          edits: [{ span: unparenthesised.span, replacement: `(${typed})` }],
        }],
      });
    }
    const body = this.#parseLoopBody(start, iterable, mark, outerStops,
      "`for` requires `do`; write `for pattern in source do` before the indented body");
    return {
      kind: "For",
      pattern,
      iterable,
      body,
      span: spanFrom(start.span, body.span),
    };
  }

  /**
   * A loop's closing `do` and its body (Lexer & Layout §2.4): an indented block,
   * or one expression on the head's line (`while n > 0 do n := n - 1`), which is
   * the body's only item. A head that meets anything but `do` draws one report,
   * at its keyword, and the lines it took in draw none.
   */
  #parseLoopBody(
    keyword: LaidOut.Token,
    head: Parsed.Expr,
    mark: number,
    outerStops: ReadonlySet<TokenKind>,
    message: string,
  ): Parsed.BlockExpr {
    const empty = (span: Source.Span): Parsed.BlockExpr => ({ kind: "Block", items: [], span });
    if (!this.#at("Do")) {
      if (this.#at("VSep") && this.#peek(1).kind === "Do") {
        // A `do` at the head's own column began a new item; the head's report
        // names the move, and the `do` draws none of its own.
        this.#advance();
        const word = this.#advance();
        this.#reportMisplacedCloser(keyword, head, word,
          `a \`do\` at the \`${keyword.kind === "For" ? "for" : "while"}\`'s column begins a new line of the block; end the head's last line with \`do\``);
        return this.#loopBodyAfter(word, outerStops);
      }
      this.#reportMissingCloser(keyword, head, mark, "do", message);
      if (this.#at("VOpen")) return this.#parseBlock();
      this.#skipUnfinishedHead(outerStops, keyword);
      return empty(head.span);
    }
    return this.#loopBodyAfter(this.#advance(), outerStops);
  }

  #loopBodyAfter(word: LaidOut.Token, outerStops: ReadonlySet<TokenKind>): Parsed.BlockExpr {
    if (this.#at("VOpen")) return this.#parseBlock();
    if (withStops(outerStops, ...structuralEnds).has(this.#current().kind)) {
      this.#reportEmptyBlock("expected the loop's body after `do`", word.span);
      return { kind: "Block", items: [], span: word.span };
    }
    const expression = this.#parseExpression(0, outerStops);
    return {
      kind: "Block",
      items: [{ kind: "ExprItem", expression, span: expression.span }],
      span: expression.span,
    };
  }

  /**
   * The report for a head whose expression met anything but its closing word
   * (Lexer & Layout §2.4), at the head's keyword, with a fixit ending the
   * head's last line with the word.
   *
   * The head's expression may have read on into the lines meant as the body,
   * where they begin with something that continues it (`match pair` over
   * `(a, b) => a + b` reads `pair(a, b)`): then the token it met stands on its
   * own last line, or is the item's end. The body's first line is then taken to
   * be the shallowest of the lines the head took in, and the head's last line
   * the one before it. What the head took in draws no report of its own, so
   * reports made while reading those lines are withdrawn (`mark` is the count
   * before the head).
   */
  #reportMissingCloser(keyword: LaidOut.Token, head: Parsed.Expr, mark: number, word: string, message: string): void {
    const met = this.#current();
    let end = head.span.end;
    const tookIn = head.span.end.line > keyword.span.start.line;
    const swallowed = isVirtual(met) || met.kind === "Eof" || met.span.start.line === head.span.end.line;
    if (tookIn && swallowed) {
      // The first token of each line the head took in, after the keyword's.
      let from = this.#index - 1;
      while (from > 0 && this.#tokens[from] !== keyword) from -= 1;
      let body: LaidOut.Token | undefined;
      let previous: LaidOut.Token = keyword;
      let lastBefore: LaidOut.Token = keyword;
      for (let index = from + 1; index < this.#index; index += 1) {
        const token = this.#tokens[index]!;
        if (isVirtual(token)) continue;
        if (token.span.start.line > previous.span.end.line &&
          (body === undefined || token.span.start.column < body.span.start.column)) {
          body = token;
          lastBefore = previous;
        }
        previous = token;
      }
      if (body !== undefined) end = lastBefore.span.end;
    }
    if (tookIn) this.#diagnostics.discardSince(mark);
    const at: Source.Span = { ...head.span, start: end, end };
    this.#diagnostics.add({
      severity: "error",
      message,
      primary: keyword.span,
      fixes: [{ message: `add \`${word}\``, edits: [{ span: at, replacement: ` ${word}` }] }],
    });
  }

  /**
   * The report for a closing word written at the head's own column, where it
   * began a new item (Lexer & Layout §2.4): at the head's keyword, with a fixit
   * moving the word to the end of the head's last line.
   */
  #reportMisplacedCloser(keyword: LaidOut.Token, head: Parsed.Expr, word: LaidOut.Token, message: string): void {
    const gap = this.#text.slice(head.span.end.offset, word.span.start.offset);
    const text = this.#text.slice(word.span.start.offset, word.span.end.offset);
    const edits = /^\s*$/.test(gap)
      ? [{ span: spanFrom({ ...head.span, start: head.span.end }, word.span), replacement: ` ${text}` }]
      : [
          { span: { ...head.span, start: head.span.end }, replacement: ` ${text}` },
          { span: word.span, replacement: "" },
        ];
    this.#diagnostics.add({
      severity: "error",
      message,
      primary: keyword.span,
      fixes: [{ message: `move \`${text}\` to the end of the head`, edits }],
    });
  }

  /**
   * Passes over what an unfinished head took in, to the end of its item: the
   * deeper lines after it, which draw no report of their own (Lexer & Layout
   * §2.4). A bracket pair, or a block opened inside one, is passed whole.
   */
  #skipUnfinishedHead(stops: ReadonlySet<TokenKind>, keyword?: LaidOut.Token): void {
    const ends = withStops(stops, ...structuralEnds);
    // Brackets the head opened and its expression left open are the head's
    // too: their closers are passed over, not taken for an enclosing pair's.
    let depth = 0;
    if (keyword !== undefined) {
      let from = this.#index - 1;
      while (from > 0 && this.#tokens[from] !== keyword) from -= 1;
      for (let index = from + 1; index < this.#index; index += 1) {
        const kind = this.#tokens[index]!.kind;
        if (kind === "LeftParen" || kind === "LeftBracket" || kind === "LeftBrace" || kind === "VOpen") depth += 1;
        else if (kind === "RightParen" || kind === "RightBracket" || kind === "RightBrace" || kind === "VClose") {
          depth = Math.max(0, depth - 1);
        }
      }
    }
    while (!this.#at("Eof")) {
      const kind = this.#current().kind;
      if (depth === 0 && ends.has(kind)) return;
      if (kind === "LeftParen" || kind === "LeftBracket" || kind === "LeftBrace" || kind === "VOpen") {
        depth += 1;
      } else if (
        kind === "RightParen" || kind === "RightBracket" || kind === "RightBrace" || kind === "VClose"
      ) {
        if (depth === 0) return;
        depth -= 1;
      }
      this.#advance();
    }
  }

  #parseMatch(outerStops: ReadonlySet<TokenKind>): Parsed.Expr {
    // Exceptions §5.4: only a `match` head that begins its logical item may take
    // a catch clause. Read before the head is consumed, because that is what the
    // index compares against.
    const headsItem = this.#index === this.#itemStart;
    const start = this.#advance();
    // Pattern Matching §6.7's disambiguation, and it is exactly one token of
    // lookahead: anything after `match` on the same line is the scrutinee form,
    // unchanged; a head that ends its line is the match function. `Eof` counts
    // as nothing following, so a file ending on a bare `match` takes §6.7's
    // ordinary missing-arms error rather than a missing-scrutinee one.
    const next = this.#current();
    if (next.kind === "Eof" || next.span.start.line > start.span.end.line) {
      return this.#parseMatchFunction(start, headsItem);
    }
    const mark = this.#diagnostics.count;
    const scrutinee = this.#parseExpression(
      0,
      withStops(outerStops, "VOpen", "Catch"),
    );
    // The closing `with` (Lexer & Layout §2.4). The scrutinee's parse stops at
    // it on its own: no juxtaposition exists, so a name there continues nothing.
    let headEnd = scrutinee.span;
    if (this.#atContextual("with")) {
      const word = this.#advance();
      headEnd = word.span;
      // Pattern Matching §6.1: a `match`'s arms are always a block.
      if (!this.#at("VOpen") && this.#current().span.start.line === word.span.end.line &&
        !withStops(outerStops, ...structuralEnds).has(this.#current().kind)) {
        this.#error("a `match`'s arms go on the lines below its head: write `match value with`, " +
          "then each `pattern => body` on a line of its own");
        this.#skipUnfinishedHead(outerStops, start);
        return { kind: "Match", scrutinee, arms: [], span: spanFrom(start.span, this.#previous().span) };
      }
      // Inside an unfinished head no block opens (Lexer & Layout §2.4), so
      // the arms below run on as the head's own lines: one report, here, and
      // the head reads on to its closing word.
      if (!this.#at("VOpen") && !this.#at("Catch") &&
        !withStops(outerStops, ...structuralEnds).has(this.#current().kind)) {
        this.#errorAt(spanFrom(start.span, word.span),
          "a `match` and its arms inside another construct's head are written in parentheses: " +
            "`(match value with` … `)`");
        this.#skipUnfinishedHead(outerStops, start);
        return { kind: "Match", scrutinee, arms: [], span: spanFrom(start.span, word.span) };
      }
    } else if (this.#at("VSep") && isContextualWord(this.#peek(1), "with")) {
      // A `with` at the `match`'s own column began a new item; the head's report
      // names the move, and the line draws none of its own.
      this.#advance();
      const word = this.#advance();
      headEnd = word.span;
      this.#reportMisplacedCloser(start, scrutinee, word,
        "a `with` at the `match`'s column begins a new line of the block; end the head's last line with `with`");
    } else if (scrutinee.kind === "Name" && scrutinee.name.text === "with" && !this.#at("Catch")) {
      // §6.7: the match function written with a closing word.
      const withSpan = { ...scrutinee.span, start: start.span.end };
      this.#diagnostics.add({
        severity: "error",
        message: "the match function is a bare `match`, with no `with`; to match a value, write `match value with`",
        primary: start.span,
        fixes: [{ message: "remove `with`", edits: [{ span: withSpan, replacement: "" }] }],
      });
      this.#skipUnfinishedHead(outerStops, start);
      return { kind: "Match", scrutinee, arms: [], span: spanFrom(start.span, this.#previous().span) };
    } else if (!this.#at("Catch")) {
      this.#reportMissingCloser(start, scrutinee, mark, "with",
        "`match` requires `with`; write `match value with` before the indented arms");
      if (!this.#at("VOpen")) {
        this.#skipUnfinishedHead(outerStops, start);
        return { kind: "Match", scrutinee, arms: [], span: spanFrom(start.span, this.#previous().span) };
      }
    }
    // `match e` with the `catch` on the next line at the head's column: layout
    // continued the clause rather than opening an arm block, so there are no
    // arms at all. Exceptions §9's own message, ahead of the generic one.
    if (this.#at("Catch") && headsItem) {
      this.#errorAt(
        start.span,
        "`match` requires at least one arm; to handle only exceptions, use `try`/`catch`",
      );
      this.#advance();
      const only = this.#parseCatchArms();
      return {
        kind: "Match",
        scrutinee,
        arms: [],
        catchArms: only,
        span: spanFrom(start.span, this.#previous().span),
      };
    }
    const block = this.#parseArmBlock(false, spanFrom(start.span, headEnd), headsItem);
    let end = block.closing?.span ?? block.arms.at(-1)?.span ?? headEnd;

    // The match catch clause (Exceptions §5.4, #500). Layout has already
    // continued the `catch` after this item; it is this match's only if this
    // match's own head opened the item. `try match e … catch` therefore keeps
    // its clause — `try` is the item head — and `let x = match e … catch` keeps
    // none, which is the alignment error `#parseItems` reports.
    // `opened` guards the recovery case: with no arm block to close, the loop
    // above swallowed the *enclosing* block's VCLOSE, so a `catch` standing here
    // is at some enclosing column and is not this match's to claim.
    let catchArms = block.indentedCatch;
    if (this.#at("Catch") && headsItem && block.opened) {
      this.#advance();
      catchArms = this.#parseCatchArms();
      end = this.#previous().span;
    }

    return {
      kind: "Match",
      scrutinee,
      arms: block.arms,
      ...(catchArms === undefined ? {} : { catchArms }),
      span: spanFrom(start.span, end),
    };
  }

  /**
   * The match function (Pattern Matching §6.7): a `match` that ends its logical
   * item is the unary function literal matching its argument against the arms.
   *
   * **Desugared here, by construction.** §6.7 defines the form *as*
   * `$x => match $x …`, so the parser builds that node and every consequence
   * follows without a second code path to keep in step: the typing and the
   * expected-type flow are a lambda's, the colour joins from the arm bodies as
   * any lambda body's do, Functions §7.1's written-form check sees a lambda
   * literal, and §8.2's value restriction sees a syntactic value. Header sugar
   * (`let f(x) = …`) is desugared in the same seat for the same reason.
   *
   * The binder is `#freshParameterName`'s — the spelling a pattern parameter's
   * binder already takes. Lexer §3.2 reserves its prefix, so no source can name
   * it (and the reserved-name sweep reads *tokens*, which this name is not), and
   * `displayParameterName` renders it `_` wherever a reader would meet one. Its
   * span is the empty point just past the `match` keyword: the binder and its
   * one reference occupy no source, so no position query can land on either.
   */
  #parseMatchFunction(start: LaidOut.Token, headsItem: boolean): Parsed.Expr {
    const point: Source.Span = {
      fileId: start.span.fileId,
      start: start.span.end,
      end: start.span.end,
    };
    const name = this.#freshParameterName(point, 0);
    const block = this.#parseArmBlock(true, start.span, headsItem);
    const end = block.closing?.span ?? block.arms.at(-1)?.span ?? start.span;

    // §6.7 grants no clause, ever. A `catch` at the head's own column reaches
    // here (the arm-column one was answered inside the block); both take the
    // same message, and the clause is consumed for recovery without attaching.
    if (this.#at("Catch") && headsItem && block.opened) {
      const clause = this.#advance();
      this.#errorAt(clause.span, matchFunctionCatchError);
      this.#parseCatchArms();
    }
    // Where the desugar's parse ended, for `#reportUnattachedCatch`: a `catch`
    // standing at exactly this token continues an item whose trailing construct
    // is this match function, and Exceptions §9 sends that seat here rather than
    // to the alignment message.
    this.#matchFunctionEnd = this.#index;

    const span = spanFrom(start.span, end);
    const lambda: Parsed.Expr = {
      kind: "Lambda",
      parameters: [{ name, span: point }],
      body: {
        kind: "Match",
        scrutinee: { kind: "Name", name, span: point },
        arms: block.arms,
        span,
      },
      span,
    };
    this.#matchFunctions.add(lambda);
    return lambda;
  }

  /**
   * A block whose line ends with none below it, at the token that ends the
   * line: read as missing, so the next line is read as it stands rather than
   * as the block's, with one report in the block's own words at `head`, what
   * the block belongs to (#1311). Layout has reported it already, at that
   * token, where a line at the item's column or the end of the file ends it
   * ("expected an indented block"), and a dedent's is the parser's: so the one
   * report is layout's, reworded and moved to `head`, or this.
   */
  #reportEmptyBlock(message: string, head: Source.Span): void {
    const at = this.#current().span.start.offset;
    this.#emptyBlocks.push({ offset: head.start.offset, message });
    for (let index = 0; index < this.#diagnostics.count; index += 1) {
      const reported = this.#diagnostics.at(index)!;
      if (reported.message === LaidOut.MISSING_BLOCK && reported.primary.start.offset === at) {
        this.#diagnostics.replace(index, { ...reported, message, primary: head });
        return;
      }
    }
    this.#errorAt(head, message);
  }

  /**
   * Whether the line after the separator at hand reads as a `match` arm: a
   * `=>` stands in it outside brackets before any `=` does, as in `Circle(_)
   * => 1.0` and not in `let h = x => x`. (A bracket it closes that opened
   * before the line closes a block first, which ends the line here.)
   */
  #nextLineReadsAsArm(): boolean {
    let depth = 0;
    for (let index = this.#index + 1; index < this.#tokens.length; index += 1) {
      const { kind } = this.#tokens[index]!;
      if (kind === "LeftParen" || kind === "LeftBracket" || kind === "LeftBrace") depth += 1;
      else if (kind === "RightParen" || kind === "RightBracket" || kind === "RightBrace") depth -= 1;
      else if (depth > 0) continue;
      else if (kind === "FatArrow") return true;
      else if (kind === "Equal" || kind === "VSep" || kind === "VOpen" || kind === "VClose" || kind === "Eof") {
        return false;
      }
    }
    return false;
  }

  /**
   * A `match`'s block of arms, shared by both of the head's forms (Pattern
   * Matching §6.1 and §6.7).
   *
   * `matchFunction` decides only what a `catch` indented among the arms is told:
   * a scrutinee form can be given the alignment fixit, because there is a clause
   * for it to be aligned *to*; a match function has none to offer, so it gets
   * §6.7's own message. Either way the clause is read and dropped, so one
   * misplaced keyword does not cascade through its arms. `headsItem` says the
   * `match` begins its logical item, where arms at its own column are its own.
   */
  #parseArmBlock(matchFunction: boolean, head: Source.Span, headsItem: boolean): {
    readonly arms: readonly Parsed.MatchArm[];
    readonly indentedCatch: readonly Parsed.MatchArm[] | undefined;
    readonly opened: boolean;
    readonly closing: LaidOut.Token | undefined;
  } {
    // Below a `match` that begins its item, a line at its own column that reads
    // as an arm is one written a step short, not a line of its own: it is read
    // as the block's, under the block's report there, rather than as a
    // statement drawing reports of its own. Below one that doesn't, such a line
    // is the enclosing construct's: the next arm of an enclosing `match`, or a
    // lambda the block ends with.
    if (this.#at("VClose") || (this.#at("VSep") && !(headsItem && this.#nextLineReadsAsArm()))) {
      this.#reportEmptyBlock(EMPTY_ARM_BLOCK, head);
      return { arms: [], indentedCatch: undefined, opened: false, closing: undefined };
    }
    const opened = this.#expect("VOpen", EMPTY_ARM_BLOCK);
    const arms: Parsed.MatchArm[] = [];
    let indentedCatch: readonly Parsed.MatchArm[] | undefined;
    this.#skipSeparators();
    while (!this.#at("VClose") && !this.#at("Eof")) {
      // A `catch` at the arm block's own column: layout continued it as a clause
      // (Lexer & Layout §2), so it arrives here where an arm's pattern is due.
      if (this.#at("Catch")) {
        const clause = this.#advance();
        this.#errorAt(
          clause.span,
          matchFunction
            ? matchFunctionCatchError
            : "align `catch` with `match` to attach a catch clause",
        );
        const recovered = this.#parseCatchArms();
        if (!matchFunction) indentedCatch = recovered;
        this.#skipSeparators();
        continue;
      }
      const refused = this.#current().span;
      const pattern = this.#parseSeatPattern();
      if (pattern === undefined) {
        // §7.3's fourth tier: the arm is **kept**, its pattern standing as the
        // error it is. Coverage reads it as `_` and it shadows nothing below it,
        // so the one report the seat already made stands alone — dropping the arm
        // made the `match` non-exhaustive and drew a second report about the hole
        // the drop had left.
        this.#synchronize(new Set(["VSep", "VClose", "Eof"]));
        arms.push({
          pattern: { kind: "Error", span: refused },
          body: { kind: "ErrorExpr", span: refused },
          span: refused,
        });
        this.#skipSeparators();
        continue;
      }
      let guard: Parsed.Expr | undefined;
      const guardStart = this.#current();
      if (
        guardStart.kind === "NonUpperName" &&
        guardStart.text === "when"
      ) {
        this.#advance();
        guard = this.#parseExpression(0, new Set(["FatArrow", "Eof"]));
      }
      this.#expect("FatArrow", "expected `=>` after match pattern or guard");
      const body = this.#parseBodyExpression(
        new Set(["VSep", "VClose", "Eof"]),
      );
      arms.push({
        pattern,
        ...(guard === undefined ? {} : { guard }),
        body,
        span: spanFrom(pattern.span, body.span),
      });
      this.#commaEndingBlock();
      this.#skipSeparators();
    }
    const closing = this.#expect("VClose", "expected the match arms to close");
    return { arms, indentedCatch, opened: opened !== undefined, closing };
  }

  /**
   * The arm block of a `catch`, in either of its two seats (Exceptions §5.1 and
   * §5.4): one grammar, one arm form, one parser. The `catch` token itself is
   * the caller's — `try` requires it, a `match` clause claims it — and this
   * begins at the block it opens.
   */
  #parseCatchArms(): readonly Parsed.MatchArm[] {
    this.#expect("VOpen", "expected an indented block of catch arms");
    const arms: Parsed.MatchArm[] = [];
    this.#skipSeparators();
    while (!this.#at("VClose") && !this.#at("Eof")) {
      const refused = this.#current().span;
      const outerHead = this.#catchArmHead;
      const outerFault = this.#armFault;
      this.#catchArmHead = this.#index;
      this.#armFault = undefined;
      const pattern = this.#parseSeatPattern();
      // Read back through a widening: the field was written during the parse
      // above, which narrowing cannot see.
      const faultSpan = this.#armFault as Source.Span | undefined;
      this.#catchArmHead = outerHead;
      this.#armFault = outerFault;
      // A `fault` pattern read at the arm's head is the arm's whole pattern only
      // where nothing was built around it: an `|` or an `as` makes the arm's
      // pattern a wider span than the two words (§5.2's or-pattern and `as`
      // seats).
      const fault = faultSpan !== undefined && pattern !== undefined &&
        faultSpan.start.offset === pattern.span.start.offset &&
        faultSpan.end.offset === pattern.span.end.offset;
      if (faultSpan !== undefined && !fault) this.#errorAt(faultSpan, FAULT_PATTERN_SEAT);
      if (pattern === undefined) {
        // The arm is kept for §7.3's fourth tier, as at the `match` seat above.
        this.#synchronize(new Set(["VSep", "VClose", "Eof"]));
        arms.push({
          pattern: { kind: "Error", span: refused },
          body: { kind: "ErrorExpr", span: refused },
          span: refused,
        });
        this.#skipSeparators();
        continue;
      }
      let guard: Parsed.Expr | undefined;
      const guardStart = this.#current();
      if (
        guardStart.kind === "NonUpperName" &&
        guardStart.text === "when"
      ) {
        this.#advance();
        guard = this.#parseExpression(0, new Set(["FatArrow", "Eof"]));
      }
      this.#expect("FatArrow", "expected `=>` after catch pattern or guard");
      const armBody = this.#parseBodyExpression(new Set(["VSep", "VClose", "Eof"]));
      arms.push({
        pattern: faultSpan !== undefined && !fault ? unclaimedFault(pattern, faultSpan) : pattern,
        ...(fault ? { fault: true } : {}),
        ...(guard === undefined ? {} : { guard }),
        body: armBody,
        span: spanFrom(pattern.span, armBody.span),
      });
      this.#commaEndingBlock();
      this.#skipSeparators();
    }
    this.#expect("VClose", "expected the catch arms to close");
    return arms;
  }

  #parseTry(outerStops: ReadonlySet<TokenKind>): Parsed.TryExpr {
    const start = this.#advance();
    const body = this.#parseBodyExpression(withStops(outerStops, "Catch"));
    this.#expect("Catch", "`try` requires a `catch`");
    const arms = this.#parseCatchArms();
    let end = this.#previous().span;
    if (this.#at("Finally")) {
      const finallyToken = this.#advance();
      this.#errorAt(finallyToken.span, "Hexagon has no `finally`; resources are scoped with `use`");
      const rejectedBody = this.#parseBodyExpression(outerStops);
      end = rejectedBody.span;
    }
    return {
      kind: "Try",
      body,
      arms,
      span: spanFrom(start.span, end),
    };
  }

  #parseBodyExpression(stops: ReadonlySet<TokenKind> = itemEnds): Parsed.Expr {
    return this.#at("VOpen") ? this.#parseBlock() : this.#parseExpression(0, stops);
  }

  #parseBlock(): Parsed.BlockExpr {
    const opening = this.#advance();
    const items = this.#parseItems();
    const closing = this.#expect("VClose", "expected the indented block to close");
    // Virtual delimiters are anchored to nearby physical tokens. A closing
    // delimiter may therefore sit on the following item; the block's source
    // extent ends at its own final item instead.
    const last = items.at(-1) ?? closing ?? opening;
    return { kind: "Block", items, span: spanFrom(opening.span, last.span) };
  }

  /**
   * A parameter list. Each parameter is a full irrefutable pattern (Functions
   * §3.1, Pattern Matching §6.5): the outer parentheses are the list and
   * top-level commas separate parameters, so anything nested is pattern syntax.
   *
   * A parameter that is a plain name is a parameter directly. Any other pattern
   * binds a fresh parameter and yields a *destructuring* the caller hangs on the
   * lambda head, which the resolver opens the body with — so a pattern parameter
   * inherits the `let` position's checking verbatim, including its
   * irrefutability gate, without inheriting its binder class (Statements §5).
   */
  #parseParameters(): ParsedParameters {
    this.#expect("LeftParen", "expected `(` before parameters");
    const parameters: Parsed.Parameter[] = [];
    const destructurings: Destructuring[] = [];

    while (!this.#at("RightParen") && !this.#at("Eof")) {
      const pattern = this.#parsePattern();
      if (pattern !== undefined) {
        let annotation: Parsed.TypeAnnotation | undefined;
        if (this.#at("Colon")) {
          this.#advance();
          annotation = this.#parseTypeAnnotation(true);
        }
        const { parameter, destructuring } = this.#parameterFromPattern(
          pattern,
          parameters.length,
          annotation,
        );
        parameters.push(parameter);
        if (destructuring !== undefined) destructurings.push(destructuring);
      }
      if (!this.#at("Comma")) {
        break;
      }
      this.#advance();
    }

    this.#expect("RightParen", "expected `)` after parameters");
    return { parameters, destructurings };
  }

  /** The binder a pattern parameter destructures from; not writable in source. */
  #freshParameterName(span: Source.Span, index: number): Parsed.Name {
    return { text: syntheticParameterName(index), startClass: "non-upper", span };
  }

  /**
   * The destructurings a lambda carries, as a field to spread into it. They stay
   * on the head rather than being prepended to the body here: their binders are
   * head binders (Statements §5), and a body-level `let` is the one shape that
   * cannot say so — the resolver opens the body with the equivalent `let` once
   * it has the lambda's own scope to bind them in.
   */
  #lambdaDestructurings(
    destructurings: readonly Destructuring[],
  ): { readonly destructurings?: readonly Destructuring[] } {
    return destructurings.length === 0 ? {} : { destructurings };
  }

  /** Rejects pattern parameters where no body exists to destructure into. */
  #rejectDestructurings(
    destructurings: readonly Destructuring[],
    what: string,
  ): void {
    for (const { span } of destructurings) {
      this.#errorAt(span, `${what} take plain parameter names, not patterns`);
    }
  }

  /**
   * Pattern Matching §6.5's guard pin: a top-level `=>` after `when` always belongs to the
   * arm, never to a lambda. A `match` or `catch` arm parses its guard with `FatArrow`
   * stopping the expression, and that stop is the claim — where it holds, no lambda may
   * start and swallow the arrow the arm is waiting for. The claim does not cross a bracket
   * (`#insideBrackets`), because a `=>` in there is closed off from the arm by a bracket
   * that must shut first, so guards may still contain lambdas.
   */
  #arrowIsClaimed(stops: ReadonlySet<TokenKind>): boolean {
    return stops.has("FatArrow");
  }

  /**
   * A sole parameter written without the parameter-list parens (Pattern Matching §6.5):
   * a paren-free pattern, then `=>`. The arrow is the entire signal — `=>` never continues
   * an expression, so an arrow standing immediately after a pattern-shaped run of tokens
   * cannot belong to whatever those tokens would otherwise have been. That is what tells a
   * record *pattern* from a record *literal* without inspecting anything between the braces.
   *
   * The lookahead walks the pattern grammar rather than hunting for an arrow, which keeps it
   * both tight and cheap. Tight, because it commits only when the tokens genuinely form a
   * paren-free pattern that the arrow immediately follows. Cheap, because it steps *over*
   * bracket pairs and stops at the pattern's own end: a leading name is settled in one token,
   * so an ordinary expression pays nothing for the possibility of a lambda. Scanning ahead
   * for the arrow instead costs the length of the enclosing expression at every prefix
   * position, which is quadratic on long ones (measured: 60× on a 2000-term sum).
   */
  #atPatternParameterLambda(): boolean {
    let index = this.#skipFractionHead(this.#index);
    // Or-patterns are paren-free too; refutability, not the grammar, is what rejects them.
    while (index >= 0 && this.#tokens[index]?.kind === "Bar") {
      index = this.#skipFractionHead(index + 1);
    }
    if (index < 0) return false;
    if (this.#isAsKeyword(index)) {
      index += 1;
      if (this.#tokens[index]?.kind !== "NonUpperName") return false;
      index += 1;
    }
    return this.#tokens[index]?.kind === "FatArrow";
  }

  /**
   * Steps over one paren-free pattern, a fraction `p1 // p2` included, or
   * returns -1. A fraction head is recognised whatever its sides are (Pattern
   * Matching §6.5): a literal or a signed literal side heads one too, so
   * `1 // d => e` is one parameter, refused at the irrefutability gate as any
   * refutable head is, and never the fraction `1 // (d => e)`.
   */
  #skipFractionHead(index: number): number {
    const side = (at: number): number => {
      const pattern = parenFreePatternStarts.has(this.#tokens[at]?.kind ?? "Eof")
        ? this.#skipPattern(at)
        : -1;
      return pattern >= 0 ? pattern : this.#skipLiteralPattern(at);
    };
    const first = side(index);
    if (first < 0) return -1;
    if (this.#tokens[first]?.kind !== "Fraction") {
      // A literal alone heads no lambda.
      return parenFreePatternStarts.has(this.#tokens[index]?.kind ?? "Eof") ? first : -1;
    }
    let next = first;
    while (this.#tokens[next]?.kind === "Fraction") {
      next = side(next + 1);
      if (next < 0) return -1;
    }
    return next;
  }

  /** Whether a fraction pattern `p1 // p2` begins at `index`. */
  #fractionHeadAt(index: number): boolean {
    const top = this.#tokens[index]?.kind === "NonUpperName"
      ? (this.#isAsKeyword(index) ? -1 : index + 1)
      : this.#skipLiteralPattern(index);
    return top >= 0 && this.#tokens[top]?.kind === "Fraction";
  }

  /** Steps over a literal, signed or not, or returns -1. */
  #skipLiteralPattern(index: number): number {
    const at = this.#tokens[index]?.kind === "Minus" ? index + 1 : index;
    const kind = this.#tokens[at]?.kind;
    return kind === "Integer" || kind === "BigInt" || kind === "Dec" || kind === "Float" ? at + 1 : -1;
  }

  /** Steps over one paren-free pattern, or returns -1 if these tokens are not one. */
  #skipPattern(index: number): number {
    const kind = this.#tokens[index]?.kind;
    if (kind === "NonUpperName") {
      // A lowercase name binds; it never heads an argument list, and a leading `as` is
      // the operator rather than a pattern of its own.
      return this.#isAsKeyword(index) ? -1 : index + 1;
    }
    if (kind === "Wildcard") return index + 1;
    if (kind === "UpperName") {
      const next = index + 1;
      return this.#tokens[next]?.kind === "LeftParen" ? this.#skipBracketed(next) : next;
    }
    if (kind === "LeftBrace" || kind === "LeftBracket") return this.#skipBracketed(index);
    return -1;
  }

  /** Steps over a balanced bracket pair, or returns -1 if it never closes. */
  #skipBracketed(index: number): number {
    let depth = 0;
    for (let scan = index; scan < this.#tokens.length; scan += 1) {
      const kind = this.#tokens[scan]!.kind;
      if (kind === "Eof") return -1;
      if (opensNesting.has(kind)) depth += 1;
      else if (closesNesting.has(kind)) {
        depth -= 1;
        if (depth === 0) return scan + 1;
        if (depth < 0) return -1;
      }
    }
    return -1;
  }

  #isAsKeyword(index: number): boolean {
    const token = this.#tokens[index];
    return token?.kind === "NonUpperName" && token.text === "as";
  }

  /**
   * The §6.5 paren-free form. One pattern, one parameter — the same parameter the
   * parenthesized spelling would have produced, through the same `#parameterFromPattern`,
   * so `{x} => x` and `({x}) => x` bind identically and the irrefutability gate sees one
   * shape rather than two.
   */
  #parsePatternParameterLambda(stops: ReadonlySet<TokenKind>): Parsed.Expr {
    const start = this.#current().span;
    const pattern = this.#parsePattern();
    if (pattern === undefined) {
      this.#synchronize(withStops(stops, "FatArrow"));
      if (this.#at("FatArrow")) this.#advance();
      const body = this.#parseBodyExpression(stops);
      return { kind: "ErrorExpr", span: spanFrom(start, body.span) };
    }
    const { parameter, destructuring } = this.#parameterFromPattern(pattern, 0);
    this.#expect("FatArrow", "expected `=>` after the lambda parameter");
    const body = this.#parseBodyExpression(stops);
    return {
      kind: "Lambda",
      parameters: [parameter],
      ...this.#lambdaDestructurings(destructuring === undefined ? [] : [destructuring]),
      body,
      span: spanFrom(start, body.span),
    };
  }

  /**
   * One parameter from one pattern. A plain name *is* the parameter; every other pattern
   * becomes a fresh binder plus a destructuring hung on the lambda head, so a pattern
   * parameter binds the same whichever spelling introduced it.
   */
  #parameterFromPattern(
    pattern: Parsed.Pattern,
    index: number,
    annotation?: Parsed.TypeAnnotation,
  ): { parameter: Parsed.Parameter; destructuring?: Destructuring } {
    const span = spanFrom(pattern.span, annotation?.span ?? pattern.span);
    if (pattern.kind === "Binding") {
      return {
        parameter: {
          name: pattern.name,
          ...(annotation === undefined ? {} : { annotation }),
          span,
        },
      };
    }
    const name = this.#freshParameterName(pattern.span, index);
    const parameter: Parsed.Parameter = {
      name,
      ...(annotation === undefined ? {} : { annotation }),
      span,
    };
    // A wildcard binds nothing, so it needs no destructuring at all —
    // the fresh parameter simply goes unused.
    if (pattern.kind === "Wildcard") return { parameter };
    return { parameter, destructuring: { pattern, name, span: pattern.span } };
  }

  /**
   * A parenthesized lambda, optionally carrying the `<...>` binders its caller has already
   * consumed. Functions §4.2 makes the header form `let f<a: Num>(x: a): a = …` and the
   * lambda form `let f = <a: Num>(x: a): a => …` "equivalent, same AST node", so both build
   * their `Lambda` here and the only difference is where the span starts.
   */
  #parseLambda(
    stops: ReadonlySet<TokenKind>,
    typeParameters?: readonly Parsed.TypeParameter[],
    start?: Source.Span,
  ): Parsed.Expr {
    const from = start ?? this.#current().span;
    const { parameters, destructurings } = this.#parseParameters();
    let returnAnnotation: Parsed.TypeAnnotation | undefined;
    if (this.#at("Colon")) {
      this.#advance();
      // No restriction rides this slot since #405: the type arrows are `->`,
      // `>->`, `->!` and the lambda's own arrow is `=>`, so a greedy annotation
      // parse cannot reach the body. `(x): A ->! B => body` and the curried
      // `(x): a => y => x` both parse as written (Effects §2.6).
      returnAnnotation = this.#parseTypeAnnotation();
    }
    this.#expect("FatArrow", "expected `=>` after lambda parameters");
    const body = this.#parseBodyExpression(stops);
    const lambda: Parsed.Expr = {
      kind: "Lambda",
      parameters,
      ...(typeParameters === undefined ? {} : { typeParameters }),
      ...(returnAnnotation === undefined ? {} : { returnAnnotation }),
      ...this.#lambdaDestructurings(destructurings),
      body,
      span: spanFrom(from, body.span),
    };
    return lambda;
  }

  /**
   * `<` opens a type-parameter lambda when a binder list closes on a parameter list.
   * At the start of an expression `<` has no other reading — it is otherwise only an infix
   * comparison — so the scan need not be conservative, but keeping it tight means a
   * malformed binder list still reports as itself rather than as a missing expression.
   */
  #atTypeParameterLambda(): boolean {
    if (!this.#at("Less")) return false;
    for (let distance = 1; ; distance += 1) {
      const kind = this.#peek(distance).kind;
      if (kind === "Greater") return this.#peek(distance + 1).kind === "LeftParen";
      if (!typeParameterListKinds.has(kind)) return false;
    }
  }

  /**
   * Functions §4.2: `<...>` binders are permitted only on a lambda in `let`/`fun` RHS
   * position. The binding discharges its own value — directly, or through the wrappers that
   * are the same right-hand side written differently: parentheses, and the indented block of
   * a right-hand side spread across lines. A block with more than one item is deliberately
   * *not* discharged: there the lambda is the block's result rather than the binding's
   * right-hand side, and what `<a>` would scope over is a question this form should not
   * answer by accident. Functions §8.2 has since ruled the parallel value-restriction
   * question the same way, which is why the walk is now one shared helper.
   */
  #dischargeTypeParameterLambda(value: Parsed.Expr): void {
    // Through the ascription wrapper too: an ascription of a syntactic value is
    // a syntactic value (Ascription §3), so `let f = (<a>(x: a) => x : a -> a)`
    // is the same right-hand side written with its type claimed.
    this.#pendingTypeParameterLambdas.delete(Parsed.unwrapSyntacticValue(value));
  }

  #reportMisplacedTypeParameterLambdas(): void {
    for (const span of this.#pendingTypeParameterLambdas.values()) {
      this.#errorAt(
        span,
        "`<...>` type parameters are permitted only on a lambda bound by `let` or `fun`; " +
          "bind this lambda to a name first",
      );
    }
    this.#pendingTypeParameterLambdas.clear();
  }

  /**
   * A parenthesized lambda head: the arrow after the matching `)`, optionally
   * across a return annotation (Functions §4.1). The doctrine is that the parser
   * decides on what follows the matching `)` and never on a `name :` inside it
   * (Ascription §2.3).
   *
   * The return-annotation arm has to step over *one well-formed type* and then
   * find the arrow immediately. It formerly scanned from the colon to any `=>`
   * before the layout boundary, which was answer-preserving only while every
   * legal inner `(...):` was itself a lambda head's return annotation. Ascription
   * makes non-lambda ones legal, and the loose scan then reads
   * `((a, b): (Int, String)) |> map(x => x)` as a lambda head off an unrelated
   * arrow later in the line (§2.3).
   */
  #isParenthesizedLambda(): boolean {
    if (!this.#at("LeftParen")) {
      return false;
    }

    let index = this.#index;
    let depth = 0;
    do {
      const kind = this.#tokens[index]?.kind;
      if (kind === "LeftParen") depth += 1;
      if (kind === "RightParen") depth -= 1;
      if (kind === "Eof" || kind === "VSep" || kind === undefined) return false;
      index += 1;
    } while (depth > 0);
    // `index` points one token beyond the matching parameter `)`.
    if (this.#tokens[index]?.kind === "Colon") {
      index = this.#skipType(index + 1);
      if (index < 0) return false;
    }
    return this.#tokens[index]?.kind === "FatArrow";
  }

  /**
   * Steps over one well-formed type, or returns -1 if these tokens are not one.
   *
   * A token-level walk of the type grammar, in the shape `#skipPattern` already
   * established: tight, because it commits only on a type the type parser would
   * accept, and cheap, because it steps *over* bracket pairs rather than into
   * them.
   */
  #skipType(index: number): number {
    let scan = this.#skipTypeOperand(index);
    // All three type arrows are walked (#405). None of them can begin a lambda
    // body, so there is no arrow this scan must decline in order to leave the
    // body reachable — the exception the predecessor carried for a bare `=>`
    // went with `=>` leaving the type grammar.
    while (
      scan >= 0 &&
      (this.#tokens[scan]?.kind === "Arrow" ||
        this.#tokens[scan]?.kind === "ArrowFollows" ||
        this.#tokens[scan]?.kind === "ArrowFollowsTilde" ||
        this.#tokens[scan]?.kind === "ArrowFollowsTildeCaret" ||
        this.#tokens[scan]?.kind === "ArrowFollowsCaret" ||
        this.#tokens[scan]?.kind === "ArrowFollowsCaretTilde" ||
        this.#tokens[scan]?.kind === "ArrowBang" ||
        this.#tokens[scan]?.kind === "ArrowCaret" ||
        this.#tokens[scan]?.kind === "ArrowTilde")
    ) {
      scan = this.#skipTypeOperand(scan + 1);
    }
    return scan;
  }

  /** One type operand, constrained-hole suffix included (closure doc §4.4). */
  #skipTypeOperand(index: number): number {
    const kind = this.#tokens[index]?.kind;
    if (kind === "LeftBrace" || kind === "LeftParen") return this.#skipBracketed(index);
    if (kind === "Wildcard") {
      const next = index + 1;
      // The suffix is bounded — one reference, or one balanced list — so
      // consuming it here ends the operand, exactly as the parser does.
      return this.#tokens[next]?.kind === "Colon"
        ? this.#skipConstraintList(next + 1)
        : next;
    }
    if (kind === "NonUpperName") return index + 1;
    if (kind !== "UpperName") return -1;
    let scan = this.#skipQualifiedTypeName(index);
    if (this.#tokens[scan]?.kind === "LeftParen") return this.#skipBracketed(scan);
    return scan;
  }

  #skipConstraintList(index: number): number {
    if (this.#tokens[index]?.kind === "LeftParen") return this.#skipBracketed(index);
    if (this.#tokens[index]?.kind !== "UpperName") return -1;
    return this.#skipQualifiedTypeName(index);
  }

  /** `Box`, or the module-qualified `M.Box` (Modules §3.3). */
  #skipQualifiedTypeName(index: number): number {
    const scan = index + 1;
    return this.#tokens[scan]?.kind === "Dot" && this.#tokens[scan + 1]?.kind === "UpperName"
      ? scan + 2
      : scan;
  }

  /**
   * The arrow kinds that may form a function type here (Effects §2).
   *
   * All three always can, in every type position — there is no slot that
   * withholds one. That is the point of #405's respelling: the type arrows are
   * `->`, `>->`, `->!` and the lambda's arrow is `=>`, so no type arrow can be
   * mistaken for the start of a body and the return-annotation restriction this
   * method used to carry is gone.
   */
  #arrowAt(): Parsed.ArrowEffect | "pure" | undefined {
    if (this.#at("Arrow")) return "pure";
    if (this.#at("ArrowBang")) return "bang";
    if (this.#at("ArrowCaret")) return "caret";
    if (this.#at("ArrowTilde")) return "tilde";
    if (this.#at("ArrowFollows")) return "linked";
    if (this.#at("ArrowFollowsTilde")) return "linkedTilde";
    if (this.#at("ArrowFollowsTildeCaret")) return "linkedTildeCaret";
    if (this.#at("ArrowFollowsCaret")) return "linkedCaret";
    if (this.#at("ArrowFollowsCaretTilde")) return "linkedCaretTilde";
    return undefined;
  }

  /** The call mark the current token is, if it is one (Effects §3.1). */
  #markAt(): Parsed.CallMark | undefined {
    if (this.#at("Bang")) return "bang";
    if (this.#at("Caret")) return "caret";
    if (this.#at("Tilde")) return "tilde";
    return undefined;
  }

  /**
   * Takes the mark at the current token, with a reading glued after it
   * (Effects §3.1): `?` reads a call that would wear `^`, and `~?` one that
   * would wear `!`. A reading takes the mark's fail part, so `!?` and `^?` are
   * no readings (Lexer §8.3): each is reported and read as the reading meant.
   */
  #takeMark(): {
    readonly mark: Parsed.CallMark;
    readonly reading?: true;
    readonly markInError?: true;
    readonly span: Source.Span;
  } {
    const first = this.#advance();
    if (first.kind === "Question") return { mark: "caret", reading: true, span: first.span };
    const mark: Parsed.CallMark = first.kind === "Bang" ? "bang" : first.kind === "Caret" ? "caret" : "tilde";
    if (this.#at("Question") && this.#current().span.start.offset === first.span.end.offset) {
      const question = this.#advance();
      const span = spanFrom(first.span, question.span);
      if (mark !== "tilde") {
        this.#errorAt(
          span,
          "a reading takes the mark's fail part: write `f~?(x)` for a call that is impure, `f?(x)` for one that is pure",
        );
        return { mark: mark === "caret" ? "caret" : "bang", reading: true, markInError: true, span };
      }
      return { mark: "bang", reading: true, span };
    }
    return { mark, span: first.span };
  }

  /**
   * Exceptions §8.2, §8.3: `attempt` or `assume` and the body it guards, on
   * its line or in an indented block, eating to the right (Operators §3.2).
   * With no body — the word at an item's end, or named as a value — it is the
   * one parse error, and recovers as an error node.
   */
  #parseBodyForm(stops: ReadonlySet<TokenKind>): Parsed.Expr {
    const keyword = this.#advance();
    const word = keyword.kind === "Attempt" ? "attempt" : "assume";
    // No body: nothing that begins an expression follows the word — an item's
    // end, a delimiter, an operator, a dot or a mark.
    if (!this.#at("VOpen") && !bodyStarts.has(this.#current().kind)) {
      this.#errorAt(keyword.span, `\`${word}\` is followed by the code it guards, on the same line or in an indented block`);
      return { kind: "ErrorExpr", span: keyword.span };
    }
    const body = this.#parseBodyExpression(stops);
    return {
      kind: keyword.kind === "Attempt" ? "Attempt" : "Assume",
      body,
      keyword: keyword.span,
      span: spanFrom(keyword.span, body.span),
    };
  }

  /**
   * Exceptions §8.7: `assert` and the condition it checks, on its line or in
   * an indented block, eating to the right (Operators §3.2). The condition's
   * text is read here, where the tokens are, for the report the form writes.
   * With no condition it is the one parse error, and recovers as an error node.
   */
  #parseAssert(stops: ReadonlySet<TokenKind>): Parsed.Expr {
    const keyword = this.#advance();
    if (!this.#at("VOpen") && !bodyStarts.has(this.#current().kind)) {
      this.#errorAt(keyword.span, ASSERT_WITHOUT_CONDITION);
      return { kind: "ErrorExpr", span: keyword.span };
    }
    const first = this.#index;
    const condition = this.#parseBodyExpression(stops);
    return {
      kind: "Assert",
      condition,
      text: conditionText(this.#text, this.#tokens.slice(first, this.#index)),
      keyword: keyword.span,
      span: spanFrom(keyword.span, condition.span),
    };
  }

  /**
   * `… |> assert`, a pipe stage that is the form (Exceptions §9's row): the
   * no-condition error, with the fixit that writes the word before the pipe it
   * ends, `xs |> isSorted |> assert` becoming `assert xs |> isSorted`. Answers
   * the stage, an error node, where the stage is that word alone.
   */
  #assertStage(left: Parsed.Expr, pipe: LaidOut.Token): Parsed.Expr | undefined {
    if (!this.#at("Assert")) return undefined;
    const after = this.#tokens[this.#index + 1];
    if (after === undefined || after.kind === "VOpen" || bodyStarts.has(after.kind)) return undefined;
    const keyword = this.#advance();
    const written = this.#text.slice(left.span.start.offset, pipe.span.start.offset).trimEnd();
    const shown = written.replace(/\s+/gu, " ");
    this.#diagnostics.add({
      severity: "error",
      message: ASSERT_WITHOUT_CONDITION,
      primary: keyword.span,
      fixes: [{
        message: `write \`assert\` before the pipe: \`assert ${shown}\``,
        edits: [{ span: spanFrom(left.span, keyword.span), replacement: `assert ${written}` }],
      }],
    });
    return { kind: "ErrorExpr", span: keyword.span };
  }

  /**
   * Whether the current token, `^` or `~`, stands where an operator would
   * (Lexer §8.3): before an operand (`x^2`, `a ^ b`), or with space on both
   * sides. A mark glued to its callee before an argument list or at a `|>`
   * stage's end is a mark, and so is one before a `(` it touches on either
   * side, misplaced or not, as `!` is.
   */
  #markStandsAsOperator(callee: Parsed.Expr): boolean {
    const token = this.#current();
    const next = this.#tokens[this.#index + 1];
    const gluedLeft = token.span.start.offset === callee.span.end.offset;
    if (next?.kind === "LeftParen") return !gluedLeft && next.span.start.offset !== token.span.end.offset;
    if (next !== undefined && operandStarts.has(next.kind)) return true;
    return !gluedLeft;
  }

  /**
   * The type-position `=>` redirect (#410; Effects §9's row).
   *
   * `=>` is a term arrow only (Effects §2), so a fat arrow standing where a
   * type arrow belongs is a spelling error — TypeScript's only function arrow,
   * and Hexagon's own pre-#405 one, which post-#405 arrives as `=>` plus the
   * mark it used to glue on. Recovery is the family's: resolve the arrow to
   * the one that was meant and retain it, so the annotation finishes parsing
   * and one typo yields one diagnostic instead of a cascade.
   *
   * Selection is the caller's, by position — `#parseTypeAnnotation`'s
   * `typeArrowRedirect`. It is set where a fat arrow can have no other reading:
   * inside type-syntax brackets (grouping, tuple, type argument, record type
   * field), in a parameter annotation, in a data declaration's field or payload
   * slot, on a type alias's right-hand side, and on an extern row. It is left
   * clear where a fat arrow competes — a lambda's return annotation, where the
   * `=>` is the body's (Effects §2.6's `(x): a => y => x`), and a `let`/`var`
   * annotation, where it may be a mis-typed `=`.
   */
  #redirectTypeArrow(): { readonly effect: Parsed.ArrowEffect | "pure"; readonly span: Source.Span } {
    const arrow = this.#advance();
    // `=>!` is two tokens now (Lexer §8.1: a mark never begins a token, and
    // `->!` is scanned from its `-`), so the retired impure spelling is
    // recognised by the bang glued to the fat arrow's end — the same adjacency
    // a call mark is held to (Effects §3.2).
    const glued = this.#at("Bang") && this.#current().span.start.offset === arrow.span.end.offset;
    const span = glued ? spanFrom(arrow.span, this.#advance().span) : arrow.span;
    const replacement = glued ? "->!" : "->";
    this.#diagnostics.add({
      severity: "error",
      message:
        "Hexagon's type arrows are `->`, `->^`, `->~`, `->!` and the following arrows such as `>->`; `=>` is the lambda arrow — " +
        "for a function type write `Int -> Int` (or a marked arrow for what it may do)",
      primary: span,
      fixes: [{ message: `write \`${replacement}\``, edits: [{ span, replacement }] }],
    });
    return { effect: glued ? "bang" : "pure", span };
  }

  /**
   * `typeArrowRedirect` opts this position into `#redirectTypeArrow`. It
   * propagates down the arrow chain, because a chain's tail stands in the same
   * slot as its head: in a lambda's return annotation, the fat arrow after
   * `(x): A -> B` is the body's exactly as one after `(x): A` would be. It does
   * *not* propagate into a bracketed sub-type, which sets it on its own
   * account — a `=>` inside `(...)` or `{...}` cannot begin a body, whatever
   * the enclosing slot is.
   */
  #parseTypeAnnotation(typeArrowRedirect = false): Parsed.TypeAnnotation | undefined {
    // A `?` where a type stands (`->?`, `Int?`) is reported once and passed
    // over, so the type around it still parses.
    if (this.#at("Question")) this.#errorAt(this.#advance().span, questionInType);
    const left = this.#parseTypeOperand();
    if (left === undefined) return undefined;
    if (this.#at("Question")) this.#errorAt(this.#advance().span, questionInType);
    if (typeArrowRedirect && this.#at("FatArrow")) {
      const { effect, span: arrowSpan } = this.#redirectTypeArrow();
      const result = this.#parseTypeAnnotation(typeArrowRedirect);
      if (result === undefined) return undefined;
      return {
        kind: "Function",
        parameters: left.parameters ?? [left.annotation],
        result,
        arrowSpan,
        ...(effect === "pure" ? {} : { effect }),
        span: spanFrom(left.annotation.span, result.span),
      };
    }
    const arrow = this.#arrowAt();
    if (arrow !== undefined && arrow !== "pure") {
      const arrowSpan = this.#advance().span;
      const result = this.#parseTypeAnnotation(typeArrowRedirect);
      if (result === undefined) return undefined;
      return {
        kind: "Function",
        parameters: left.parameters ?? [left.annotation],
        result,
        effect: arrow,
        arrowSpan,
        span: spanFrom(left.annotation.span, result.span),
      };
    }
    if (!this.#at("Arrow")) {
      if (left.parameters?.length === 0) {
        // The Products §6 redirect (#159): `()` is not a type expression, so a
        // bare `()` in type position names the one legal role it has and the
        // spelling the writer wanted.
        this.#errorAt(
          left.annotation.span,
          "the empty tuple's type is written `Unit`; `()` in type syntax is only " +
            "the zero-parameter domain `() -> T`",
        );
        return undefined;
      }
      return left.annotation;
    }
    // **The pure arrow's own token, kept like every other's** *(#867)*. A
    // constraint seat makes "the contract's failing arrow" a related location on
    // every row (Effects §9), and a `->` fails as readily as a `->!` does — at
    // an invoked arrow it is the arrow that fails, and at an invariant one it is
    // the whole of the clause. Recorded only where the arrow is written: an
    // absent arrow is `->` too, and has no token to stand on.
    const arrowSpan = this.#advance().span;
    const result = this.#parseTypeAnnotation(typeArrowRedirect);
    if (result === undefined) return undefined;
    return {
      kind: "Function",
      parameters: left.parameters ?? [left.annotation],
      result,
      arrowSpan,
      span: spanFrom(left.annotation.span, result.span),
    };
  }

  /** Retains a direct parenthesized list so `(A, B) -> C` stays n-ary. */
  #parseTypeOperand(): {
    readonly annotation: Parsed.TypeAnnotation;
    readonly parameters?: readonly Parsed.TypeAnnotation[];
  } | undefined {
    const token = this.#current();
    if (token.kind === "LeftBrace") {
      const opening = this.#advance();
      const fields: Parsed.RecordTypeField[] = [];
      const names = new Set<string>();
      let open = false;
      let tail: Parsed.Name | undefined;
      while (this.#skipItemlessCommas() && !this.#at("RightBrace") && !this.#at("Eof")) {
        if (this.#at("Spread")) {
          this.#advance();
          open = true;
          if (this.#at("NonUpperName")) {
            tail = parsedName(this.#advance() as Lexed.NameToken);
          }
          // `...` is the last entry; a list may end with a comma (Lexer & Layout §7).
          if (this.#at("Comma") && this.#peek(1).kind === "RightBrace") this.#advance();
          if (this.#at("Comma")) this.#error("`...` must be the final entry in a record type");
          break;
        }
        const fieldToken = this.#takeFieldLabel("record type fields must be non-uppercase-start names", false);
        if (fieldToken === undefined) return undefined;
        this.#expect("Colon", "expected `:` after record type field name");
        const annotation = this.#parseTypeAnnotation(true);
        if (annotation === undefined) return undefined;
        const name = parsedName(fieldToken);
        if (names.has(name.text)) this.#errorAt(name.span, `duplicate record type field \`${name.text}\``);
        names.add(name.text);
        fields.push({ name, annotation, span: spanFrom(name.span, annotation.span) });
        if (!this.#at("Comma")) break;
        this.#advance();
      }
      const closing = this.#expect("RightBrace", "expected `}` after record type");
      return {
        annotation: {
          kind: "Record",
          fields,
          open,
          ...(tail === undefined ? {} : { tail }),
          span: spanFrom(opening.span, closing?.span ?? fields.at(-1)?.span ?? opening.span),
        },
      };
    }
    if (token.kind === "LeftParen") {
      const opening = this.#advance();
      if (this.#at("RightParen")) {
        const closing = this.#advance();
        return {
          annotation: {
            kind: "Tuple",
            elements: [],
            span: spanFrom(opening.span, closing.span),
          },
          parameters: [],
        };
      }
      const first = this.#parseTypeAnnotation(true);
      if (first === undefined) return undefined;
      if (!this.#at("Comma") || this.#peek(1).kind === "RightParen") {
        // A comma after the one item of grouping parentheses (Lexer & Layout
        // §7): there is no one-item tuple, and no one-item parameter list.
        const comma = this.#at("Comma") ? this.#advance() : undefined;
        const closing = this.#expect("RightParen", "expected `)` after type");
        if (comma !== undefined) {
          const domain = this.#arrowAt() !== undefined || this.#at("FatArrow");
          this.#errorAt(
            comma.span,
            domain
              ? "a function of one parameter is written `Int -> Int`; remove this comma"
              : oneItemTuple,
          );
        }
        return {
          annotation: {
            ...first,
            span: spanFrom(opening.span, closing?.span ?? first.span),
          },
        };
      }
      const elements: Parsed.TypeAnnotation[] = [first];
      while (this.#at("Comma")) {
        this.#advance();
        if (this.#at("RightParen")) break;
        const element = this.#parseTypeAnnotation(true);
        if (element === undefined) return undefined;
        elements.push(element);
      }
      const closing = this.#expect("RightParen", "expected `)` after tuple type");
      const annotation: Parsed.TupleType = {
        kind: "Tuple",
        elements,
        span: spanFrom(opening.span, closing?.span ?? elements.at(-1)!.span),
      };
      return { annotation, parameters: elements };
    }
    if (token.kind === "Wildcard") {
      this.#advance();
      // A hole is the only operand that admits a constraint suffix (closure doc
      // §4.4). The suffix is bounded — one reference or one balanced
      // parenthesized list — so consuming it here ends the operand: `_ : Num ->
      // a` is `(_ : Num) -> a`, and a tuple's `,` still belongs to the tuple.
      // The span stays the `_`'s: it is what hover points at, and what the
      // fence carets (§7, §5.4).
      if (!this.#at("Colon")) {
        return { annotation: { kind: "Hole", constraints: [], span: token.span } };
      }
      this.#advance();
      return {
        annotation: {
          kind: "Hole",
          constraints: this.#parseConstraintList(),
          span: token.span,
        },
      };
    }
    if (token.kind === "NonUpperName") {
      this.#advance();
      const name = parsedName(token);
      return { annotation: { kind: "TypeVariable", name, span: name.span } };
    }
    if (token.kind === "Comma") {
      // A comma with no type before it (Lexer & Layout §7): reported once, and
      // passed over, so the list around it still parses.
      this.#error(itemlessComma);
      this.#advance();
      if (!listClosers.has(this.#current().kind)) return this.#parseTypeOperand();
      const fallback: Parsed.Name = { text: "Invalid", startClass: "upper", span: token.span };
      return { annotation: { kind: "NamedType", name: fallback, span: token.span } };
    }
    if (token.kind !== "UpperName") {
      this.#error("expected a type annotation");
      return undefined;
    }
    this.#advance();
    let qualifier: Parsed.Name | undefined;
    let name = parsedName(token);
    if (this.#at("Dot")) {
      this.#advance();
      const member = this.#takeName("UpperName", "qualified types require an uppercase type name after `.`");
      if (member === undefined) return undefined;
      qualifier = name;
      name = parsedName(member);
    }
    if (this.#at("LeftParen")) {
      this.#advance();
      const arguments_: Parsed.TypeAnnotation[] = [];
      while (!this.#at("RightParen") && !this.#at("Eof")) {
        this.#rejectVarianceSigilAtUse();
        const argument = this.#parseTypeAnnotation(true);
        if (argument === undefined) return undefined;
        arguments_.push(argument);
        if (!this.#at("Comma")) break;
        this.#advance();
      }
      const closing = this.#expect("RightParen", "expected `)` after type arguments");
      if (arguments_.length === 0) {
        this.#errorAt(name.span, "a type application needs at least one argument");
      }
      return {
        annotation: {
          kind: "AppliedType",
          ...(qualifier === undefined ? {} : { qualifier }),
          constructor: name,
          arguments: arguments_,
          span: spanFrom(qualifier?.span ?? name.span, closing?.span ?? arguments_.at(-1)?.span ?? name.span),
        },
      };
    }
    return {
      annotation: {
        kind: "NamedType",
        ...(qualifier === undefined ? {} : { qualifier }),
        name,
        span: qualifier === undefined ? name.span : spanFrom(qualifier.span, name.span),
      },
    };
  }

  #takeName(
    kind: "NonUpperName" | "UpperName",
    message: string,
  ): Lexed.NameToken | undefined {
    const token = this.#current();
    if (token.kind !== kind) {
      const reserved = this.#reservedBooleanWord(token);
      this.#error(
        reserved === undefined
          ? message
          : `\`${reserved}\` is reserved and cannot be used as a name`,
      );
      return undefined;
    }
    this.#advance();
    return token;
  }

  /**
   * A constraint name in a binder, plain or qualified by a module alias:
   * `Ord`, `Geo.Ord` (Modules §3.3).
   *
   * The qualified form carries its dot in the name's `text`, which is what the
   * resolver keys the module-alias lookup on. §5.1 is untouched — the alias is
   * what stands *left* of the dot, and constraints still never take one.
   */
  /**
   * The obligation side of a binder, after its `:`: one constraint reference,
   * or a parenthesized conjunction — `Ord`, `(Num, Ord)` (Functions §4.2).
   *
   * Shared with the constrained hole `_ : C` (closure doc §4.4), which reuses
   * the form wholesale rather than growing a second spelling of it.
   */
  #parseConstraintList(): readonly Parsed.ConstraintReference[] {
    const constraints: Parsed.ConstraintReference[] = [];
    if (this.#at("LeftParen")) {
      this.#advance();
      while (!this.#at("RightParen") && !this.#at("Eof")) {
        const constraint = this.#parseConstraintReference("constraint names are uppercase");
        if (constraint !== undefined) constraints.push(constraint);
        if (!this.#at("Comma")) break;
        this.#advance();
      }
      this.#expect("RightParen", "expected `)` after constraints");
      return constraints;
    }
    const constraint = this.#parseConstraintReference("expected a constraint name");
    if (constraint !== undefined) constraints.push(constraint);
    return constraints;
  }

  #parseConstraintReference(message: string): Parsed.ConstraintReference | undefined {
    const token = this.#takeName("UpperName", message);
    if (token === undefined) return undefined;
    if (!this.#at("Dot") || this.#peek(1).kind !== "UpperName") {
      return parsedName(token);
    }
    this.#advance();
    const qualified = this.#advance();
    return {
      text: `${token.text}.${(qualified as Lexed.NameToken).text}`,
      startClass: "upper",
      // The two ranges Modules §5.1 rule 1 reports and repairs with, recorded
      // here because this is the only place both tokens are in hand: the
      // reference's own `text` has already normalized whatever stood between
      // them (`Source.Qualification`).
      qualification: {
        qualifier: token.span,
        range: {
          fileId: token.span.fileId,
          start: token.span.start,
          end: qualified.span.start,
        },
      },
      span: spanFrom(token.span, qualified.span),
    };
  }

  /**
   * A field label — a record type's, literal's, update's, or pattern's (Lexer
   * §4.4's label seat, where a keyword is a name). A keyword that reached here
   * still a keyword is a **pun**, `{type}` or `{ev with type}`: its binding would
   * be the keyword, so the field is written out. The refused pun still returns
   * its field, recorded in `#refusedPuns`, so the caller keeps the brace — an
   * update keeps its override — and the one report is the only one. A type's
   * braces have no puns (`puns` off): a keyword there is a missing annotation.
   */
  #takeFieldLabel(message: string, puns = true): Lexed.NameToken | undefined {
    const token = this.#current();
    if (isKeywordToken(token) && ["Comma", "RightBrace"].includes(this.#peek(1).kind)) {
      const spelling = this.#text.slice(token.span.start.offset, token.span.end.offset);
      if (!puns) {
        // A type's `{type}` is `{x}`'s missing annotation: the caller says so.
        this.#advance();
        return { kind: "NonUpperName", text: spelling, span: token.span };
      }
      this.#error(`\`${spelling}\` is reserved; write the field out: \`{ ${spelling} = … }\``);
      this.#advance();
      this.#refusedPuns.add(token.span.start.offset);
      return { kind: "NonUpperName", text: spelling, span: token.span };
    }
    if (token.kind === "Comma") {
      // A comma with no field before it (Lexer & Layout §7): reported once, and
      // the field after it, if any, read as it stands.
      this.#error(itemlessComma);
      this.#advance();
      if (this.#at("RightBrace")) return undefined;
      return this.#takeFieldLabel(message, puns);
    }
    const index = this.#index;
    const name = this.#takeName("NonUpperName", message);
    if (name !== undefined) this.#keywordLabels.add(index);
    return name;
  }

  #takeAnyName(message: string): Lexed.NameToken | undefined {
    const token = this.#current();
    if (token.kind !== "NonUpperName" && token.kind !== "UpperName") {
      const reserved = this.#reservedBooleanWord(token);
      this.#error(
        reserved === undefined
          ? message
          : `\`${reserved}\` is reserved and cannot be used as a name`,
      );
      return undefined;
    }
    this.#advance();
    return token;
  }

  /**
   * Lexer §3.2's reserved prefix, reported once the positions are known.
   *
   * Every name token in the module is a Hexagon name seat unless something
   * parsed it as one of §3.2's exceptions and said so — the sweep is the default
   * and the exemptions are the recorded cases, rather than the other way round,
   * so a seat added later is covered without being remembered. The fix-it is a
   * rename, per the §10 table: the double leading underscore means the compiler
   * wrote the name, so a user's `__foo` becomes `_foo`.
   */
  #reportReservedNames(): void {
    this.#tokens.forEach((token, index) => {
      if (token.kind !== "NonUpperName" && token.kind !== "UpperName") return;
      if (!token.text.startsWith("__")) return;
      if (this.#reservedNameExemptions.has(index)) return;
      this.#diagnostics.add({
        severity: "error",
        message: "names beginning `__` are reserved for compiler-generated code",
        primary: token.span,
        fixes: [{
          message: "rename this identifier",
          edits: [{ span: token.span, replacement: token.text.replace(/^__/, "_") }],
        }],
      });
    });
  }

  /**
   * Lexer §4.4's refusals, reported once the positions are known.
   *
   * The lexer turned every keyword standing in a name seat into a name token, so
   * a name spelled like a keyword is exactly one of those, and the sweep refuses
   * each unless its seat may hold one: straight after a `.`; a field or slot
   * label; or a module-level declaration's name, which must be exported, since
   * its bare spelling is the keyword and only a dot reaches it. The default is
   * the refusal, as `#reportReservedNames`'s is, so a seat added later is
   * refused until it is shown to be one of these rather than admitted by
   * omission. A parameter, a local binding, a type-variable binder — label- or
   * declaration-shaped, but written bare — takes the local message; a name at
   * the head of a line is a member-block item's, which is not a name seat.
   */
  #reportKeywordNames(items: readonly Parsed.Item[]): void {
    const declared = new Map<number, "exported" | "unexported" | "unexported class">();
    const declaredWords = new Set<string>();
    for (const item of items) {
      if ((item.kind === "Let" || item.kind === "Fun") && !(item.kind === "Fun" && item.block !== undefined)) {
        declared.set(item.name.span.start.offset, item.exported ? "exported" : "unexported");
        if (hardKeywordSpellings.has(item.name.text)) declaredWords.add(item.name.text);
      } else if (item.kind === "ExternBlock") {
        for (const declaration of item.declarations) {
          if (declaration.foreignName !== undefined) {
            declared.set(declaration.foreignName.span.start.offset, "exported");
          }
          const owner = declaration.kind === "ExternFun" ? declaration.owner : undefined;
          const exported = owner?.exported ?? declaration.exported;
          declared.set(
            declaration.localName.span.start.offset,
            exported ? "exported" : owner === undefined ? "unexported" : "unexported class",
          );
          if (hardKeywordSpellings.has(declaration.localName.text)) {
            declaredWords.add(declaration.localName.text);
          }
        }
      }
    }
    this.#tokens.forEach((token, index) => {
      if (token.kind !== "NonUpperName" || !hardKeywordSpellings.has(token.text)) return;
      const previous = this.#tokens[index - 1];
      if (previous?.kind === "Dot" || this.#keywordLabels.has(index)) return;
      const seat = declared.get(token.span.start.offset);
      if (seat === "exported") return;
      const word = token.text;
      const message = seat === "unexported" || seat === "unexported class"
        ? `\`${word}\` is reserved; a declaration named \`${word}\` is reached only through a dot, ` +
          `from an importer or on its home type — ` +
          (seat === "unexported" ? "export it, or choose another name" : "export the class, or choose another name")
        : previous === undefined || ["VOpen", "VSep", "Semicolon"].includes(previous.kind)
        ? `\`${word}\` is reserved and cannot be used as a name`
        : `\`${word}\` is reserved; a local or parameter name is only ever written bare — choose another name`;
      this.#diagnostics.add({ severity: "error", message, primary: token.span });
    });
    // A keyword the module declares as a term, written bare, is the keyword —
    // and its parse error reads as nonsense unless it says where the name went.
    if (declaredWords.size === 0) return;
    for (const token of this.#tokens) {
      if (!isKeywordToken(token)) continue;
      const word = this.#text.slice(token.span.start.offset, token.span.end.offset);
      if (!declaredWords.has(word)) continue;
      this.#diagnostics.noteErrors(
        ({ primary }) =>
          primary.start.line === token.span.start.line && primary.start.offset >= token.span.start.offset,
        `this module's \`${word}\` is reached only through a dot, from an importer or on its home type`,
      );
    }
  }

  /**
   * Comments §3.1's second refusal: a syntax error reported on a `//`'s line
   * after it adds "for a comment, write `--`" to the parser's own report, since
   * the rest of the line is what a comment would have been. The note is added,
   * never put in the report's place: the `//` may be a fraction and the error
   * another mistake.
   */
  #noteFractionComments(): void {
    for (const token of this.#fractionTokens) {
      this.#diagnostics.noteErrors(
        ({ primary, message }) =>
          message !== FRACTION_CHAIN && message !== FRACTION_NEEDS_TOP &&
          primary.start.line === token.start.line && primary.start.offset >= token.end.offset,
        FRACTION_COMMENT_NOTE,
      );
    }
  }

  /**
   * Comments §3.1's first refusal: a `//` where an operand must begin has no
   * top, so it is never a fraction. A run of slashes lexes as `//` tokens and
   * an odd last `/`; the fix turns each slash into a dash, so `/// note`
   * becomes `--- note`. The rest of the line is taken as the comment it was
   * meant to be, so one pasted comment costs one report.
   */
  #refuseLeadingFraction(): Parsed.Expr {
    const first = this.#advance();
    let end = first.span;
    while (
      (this.#at("Fraction") || this.#at("Slash")) &&
      this.#current().span.start.offset === end.end.offset
    ) {
      end = this.#advance().span;
    }
    const run = spanFrom(first.span, end);
    this.#diagnostics.add({
      severity: "error",
      message: FRACTION_NEEDS_TOP,
      primary: run,
      fixes: [{
        message: "use the Hexagon line comment spelling",
        edits: [{ span: run, replacement: "-".repeat(run.end.offset - run.start.offset) }],
      }],
    });
    let last = run;
    while (!itemEnds.has(this.#current().kind) && this.#current().span.start.line === first.span.start.line) {
      last = this.#advance().span;
    }
    return { kind: "ErrorExpr", span: spanFrom(first.span, last) };
  }

  /**
   * Lexer & Layout §7's "a comma ends no block": a comma ending the last line
   * of a block that a list's closing bracket then ends, as after a lambda's
   * body beneath its `=>`, is read inside the block, where no comma stands.
   * Reports it once, naming the head that opened the innermost block (§5), and
   * steps past it, so the block and the list close as written.
   */
  #commaEndingBlock(): boolean {
    if (!this.#at("Comma")) return false;
    let index = this.#index + 1;
    if (this.#tokens[index]?.kind !== "VClose") return false;
    while (this.#tokens[index]?.kind === "VClose") index += 1;
    const closing = this.#tokens[index]?.kind;
    if (closing !== "RightParen" && closing !== "RightBracket" && closing !== "RightBrace") return false;
    let depth = 0;
    let opening = this.#index - 1;
    for (; opening >= 0; opening -= 1) {
      const kind = this.#tokens[opening]!.kind;
      if (kind === "VClose") depth += 1;
      else if (kind === "VOpen" && depth-- === 0) break;
    }
    const head = this.#tokens[opening - 1];
    if (head === undefined) return false;
    const word = this.#text.slice(head.span.start.offset, head.span.end.offset);
    this.#errorAt(
      this.#advance().span,
      `this comma would be inside the block that \`${word}\` opened, where no comma can stand; ` +
        "remove it, since the closing bracket ends the block and the list together",
    );
    return true;
  }

  /**
   * Lexer & Layout §5's "a comma follows an item": each comma where an item of
   * a list is due is reported once and passed over, so the list goes on.
   * Always true, so that it can lead a loop's condition.
   */
  #skipItemlessCommas(): true {
    while (this.#at("Comma")) {
      this.#error(itemlessComma);
      this.#advance();
    }
    return true;
  }

  #skipSeparators(): void {
    while (this.#at("VSep") || this.#at("Semicolon")) {
      this.#advance();
    }
  }

  #synchronize(stops: ReadonlySet<TokenKind>): void {
    while (!stops.has(this.#current().kind)) {
      this.#advance();
    }
  }

  #expect(kind: TokenKind, message: string): LaidOut.Token | undefined {
    if (!this.#at(kind)) {
      this.#error(message);
      return undefined;
    }
    return this.#advance();
  }

  // Term-position record fields bind with `=`; `:` is the type-position separator
  // (Products §3.1/§8, Pattern Matching §2.4/§16). Consumes the separator token and
  // returns it, or `undefined` when the field is punned. The three near-miss tokens are
  // diagnosed with their permanent fixits (Products §6) and then consumed anyway, so the
  // field's value or sub-pattern still parses and one typo yields one error.
  #recordFieldSeparator(field: string): LaidOut.Token | undefined {
    if (this.#at("Equal")) return this.#advance();
    if (this.#at("Colon")) {
      this.#error(
        `record fields bind with \`=\`: \`{ ${field} = … }\`; \`:\` gives a field its type in record types`,
      );
      return this.#advance();
    }
    if (this.#at("Assign")) {
      this.#error(`did you mean \`=\`? \`:=\` assigns to a \`var\``);
      return this.#advance();
    }
    if (this.#at("FatArrow")) {
      this.#error(
        `did you mean \`=\`? \`=>\` is the lambda arrow — a lambda-valued field is \`{ ${field} = arg => … }\``,
      );
      return this.#advance();
    }
    return undefined;
  }

  /**
   * The `true`/`false` redirect (Lexer §4.1, #147). Both spellings stay hard
   * keywords so `let true = ...` is foreclosed forever, but they no longer
   * denote values — `Bool` is the prelude union `False | True`. The lexer emits
   * the token and the reserved-word fact; **selecting the message by position is
   * the parser's job**, which is why this lives here and not there.
   *
   * In value position the Rewrite Rule requires a one-token fixit, because
   * `true` is the JS-trained user's most probable spelling error. In name or
   * binder position there is no fixit to give: "write `True`" would be wrong,
   * since `let True = ...` is a refutable constructor pattern and errors again.
   */
  #reservedBooleanWord(token: LaidOut.Token): "true" | "false" | undefined {
    if (token.kind === "True") return "true";
    if (token.kind === "False") return "false";
    return undefined;
  }

  /** The value-position redirect, with its mandatory fixit. */
  #redirectBooleanWord(token: LaidOut.Token, word: "true" | "false"): void {
    const constructor = word === "true" ? "True" : "False";
    this.#errorAt(
      token.span,
      `\`${word}\` is reserved; Bool's constructors are \`True\` and \`False\` — write \`${constructor}\``,
    );
  }

  #error(message: string): void {
    this.#errorAt(this.#current().span, message);
  }

  #errorAt(span: Source.Span, message: string): void {
    this.#diagnostics.add({ severity: "error", message, primary: span });
  }

  /** The expression-side safe-integer refusal and its context-valid BigInt repair. */
  #reportOversizedInteger(span: Source.Span, spelling: string): void {
    this.#diagnostics.add({
      severity: "error",
      message: "integer literal exceeds Int range; add `n` for a BigInt, or use an explicit conversion",
      primary: span,
      fixes: [{
        message: "make this a BigInt literal",
        edits: [{ span, replacement: `${spelling}n` }],
      }],
    });
  }

  #at(kind: TokenKind): boolean {
    return this.#current().kind === kind;
  }

  /** Either name kind — the seats that read a spelling before judging its case. */
  #atName(): boolean {
    return this.#at("UpperName") || this.#at("NonUpperName");
  }

  /** `#atName` at a lookahead, for the dotted spellings read one segment ahead. */
  #peekIsName(distance: number): boolean {
    const { kind } = this.#peek(distance);
    return kind === "UpperName" || kind === "NonUpperName";
  }

  #current(): LaidOut.Token {
    return this.#tokens[this.#index] ?? this.#tokens.at(-1) ?? missingEof();
  }

  #peek(distance: number): LaidOut.Token {
    return this.#tokens[this.#index + distance] ?? this.#current();
  }

  #previous(): LaidOut.Token {
    return this.#tokens[Math.max(0, this.#index - 1)] ?? this.#current();
  }

  #advance(): LaidOut.Token {
    const token = this.#current();
    if (token.kind !== "Eof") {
      this.#index += 1;
    }
    return token;
  }
}

/**
 * A catch arm's pattern with the `fault` pattern read at its head, and refused
 * there, made the error it is (Exceptions §5.2; Pattern Matching §7.3's fourth
 * tier). The head is the leftmost atom, so only an `|` or an `as` can have
 * been built around it, and only their left sides are walked.
 */
function unclaimedFault(pattern: Parsed.Pattern, span: Source.Span): Parsed.Pattern {
  if (pattern.span.start.offset === span.start.offset && pattern.span.end.offset === span.end.offset) {
    return { kind: "Error", span };
  }
  if (pattern.kind === "As" || pattern.kind === "Typed") return { ...pattern, pattern: unclaimedFault(pattern.pattern, span) };
  if (pattern.kind === "Or") {
    const [first, ...rest] = pattern.alternatives;
    return first === undefined
      ? pattern
      : { ...pattern, alternatives: [unclaimedFault(first, span), ...rest] };
  }
  return pattern;
}

function parsedName(token: Lexed.NameToken): Parsed.Name {
  return {
    text: token.text,
    startClass: token.kind === "NonUpperName" ? "non-upper" : "upper",
    span: token.span,
  };
}

/** Products §3.3's v1 update head: a bare name, or a dot-separated path from one. */
function isDottedPath(expression: Parsed.Expr): boolean {
  if (expression.kind === "Name") return true;
  return expression.kind === "Access" && isDottedPath(expression.receiver);
}

function invalidType(name: Parsed.Name): Parsed.NamedType {
  return {
    kind: "NamedType",
    name: { ...name, text: "Invalid", startClass: "upper" },
    synthesized: true,
    span: name.span,
  };
}

/**
 * The spelling to blame in an inadmissible intrinsic declaration (§3.3). A
 * keyword token reports as itself; anything else reports as its text so the
 * message names what the author actually wrote.
 */
function externDeclarationKeyword(token: LaidOut.Token): string {
  if (token.kind === "NonUpperName" || token.kind === "UpperName") return token.text;
  return token.kind.toLocaleLowerCase();
}

/**
 * §11's inadmissible-form diagnostic. The intrinsic boundary provides operations
 * and — since #927 — compiler-implemented types, and nothing else; the rewrite
 * points at an ordinary declaration in the same module rather than at a
 * different extern spelling.
 *
 * *(#927.)* `type` left the refused list when §3.3 admitted it, and the
 * parenthetical now names the ordinary form a type *programs must be able to
 * address* should take — one outside §3.3's confinement bar (#930). The `type`
 * row is for a type no program can address; `opaque record` is for every other.
 *
 * The row's sentence carries the head exemplar at its **tail** since #590's
 * respell rider: `export opaque` had reduced to the one word `opaque`, and a
 * one-word parenthetical mid-sentence read as a gloss on "ordinary" rather than
 * as the spelling to write. The clause naming the offending form — which the row
 * itself does not carry — trails the whole sentence as an aside, so the two do
 * not become adjacent parentheses.
 */
function intrinsicFormError(form: string): string {
  return `the intrinsic boundary provides operations and compiler-implemented ` +
    `types only; declare \`fun\` or \`type\` here, and declare everything else ` +
    `as an ordinary declaration in this module (typically \`opaque record\`) — ` +
    `\`${form}\` is not admitted`;
}

/** Whether a token is one of Lexer §4.1's hard keywords. */
function isKeywordToken(token: LaidOut.Token): boolean {
  return (keywordKinds as readonly string[]).includes(token.kind);
}

function lowerInitial(name: string): string {
  const [first = "value", ...rest] = [...name];
  return `${first.toLocaleLowerCase()}${rest.join("")}`;
}

function upperInitial(name: string): string {
  const [first = "T", ...rest] = [...name];
  return `${first.toLocaleUpperCase()}${rest.join("")}`;
}

function requiredOperator(operation: Infix, token: LaidOut.Token): Parsed.BinaryOperator {
  if (operation.operator === undefined) {
    throw new Error(`internal error: ${token.kind} has no binary operator`);
  }
  return operation.operator;
}

function withStops(
  stops: ReadonlySet<TokenKind>,
  ...additional: readonly TokenKind[]
): ReadonlySet<TokenKind> {
  return new Set([...stops, ...additional]);
}

/**
 * Stops for a bracketed sub-expression. Everything the surrounding expression stops at
 * still applies, except a claimed `=>` (§6.5's guard pin, `#arrowIsClaimed`): the bracket
 * must close before the arm's arrow can arrive, so an arrow written in here is a lambda's
 * and the claim would only stop a lambda that is entirely legal.
 */
function insideBrackets(
  stops: ReadonlySet<TokenKind>,
  ...additional: readonly TokenKind[]
): ReadonlySet<TokenKind> {
  const inner = new Set([...stops, ...additional]);
  inner.delete("FatArrow");
  return inner;
}

function spanFrom(first: Source.Span, last: Source.Span): Source.Span {
  return { fileId: first.fileId, start: first.start, end: last.end };
}

function describe(kind: TokenKind): string {
  const punctuation: Partial<Record<TokenKind, string>> = {
    LeftParen: "(",
    RightParen: ")",
    LeftBracket: "[",
    RightBracket: "]",
    LeftBrace: "{",
    RightBrace: "}",
    Comma: ",",
    Colon: ":",
    Semicolon: ";",
    Dot: ".",
    Spread: "...",
    Equal: "=",
    FatArrow: "=>",
    Arrow: "->",
    ArrowFollows: ">->",
    ArrowFollowsTilde: ">~>",
    ArrowFollowsTildeCaret: ">~>^",
    ArrowFollowsCaret: ">^>",
    ArrowFollowsCaretTilde: ">^>~",
    ArrowBang: "->!",
    ArrowCaret: "->^",
    ArrowTilde: "->~",
    Bang: "!",
    Caret: "^",
    Tilde: "~",
    Plus: "+",
    Minus: "-",
    Star: "*",
    Slash: "/",
    Power: "**",
    Concat: "++",
    EqualEqual: "==",
    NotEqual: "!=",
    Less: "<",
    Greater: ">",
    LessEqual: "<=",
    GreaterEqual: ">=",
    Range: "..",
    Pipe: "|>",
    Assign: ":=",
    Bar: "|",
    Wildcard: "_",
  };
  const spelling = punctuation[kind];
  if (spelling !== undefined) {
    return `\`${spelling}\``;
  }
  if (isKeyword(kind)) {
    return `\`${kind.toLowerCase()}\``;
  }
  switch (kind) {
    case "NonUpperName": return "a non-uppercase-start name";
    case "UpperName": return "an uppercase-start name";
    case "Integer": return "an integer literal";
    case "BigInt": return "a BigInt literal";
    case "Float": return "a Float literal";
    case "String": return "a string literal";
    case "VOpen": return "an indented block";
    case "VSep": return "a newline";
    case "VClose": return "the end of a block";
    case "Eof": return "end of file";
    default: return "that token";
  }
}

function isVirtual(token: LaidOut.Token): boolean {
  return token.kind === "VOpen" || token.kind === "VSep" || token.kind === "VClose";
}

function isContextualWord(token: LaidOut.Token, word: string): boolean {
  return token.kind === "NonUpperName" && token.text === word;
}

function isKeyword(kind: TokenKind): kind is Lexed.KeywordKind {
  return [
    "And", "Catch", "Constraint", "Derive", "Do", "Else", "Exception", "Export",
    "Extern", "False", "Finally", "For", "Fun", "Honor", "Iff", "If",
    "Implies", "Import", "In", "Let", "Match", "Not", "Or", "Record",
    "Then", "True", "Try", "Type", "Var", "While", "Attempt", "Assume", "Assert",
  ].includes(kind);
}

function missingEof(): LaidOut.Token {
  throw new Error("internal error: parser requires a non-empty token stream ending in Eof");
}
