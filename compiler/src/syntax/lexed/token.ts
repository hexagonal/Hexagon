/**
 * Lexed syntax is the physical token stream produced directly from source.
 * It preserves exact source spans and literal payloads but contains no virtual
 * layout delimiters; only the layout pass may create those later-phase tokens.
 *
 * See spec/lexer.md §9.
 */

import type * as Diagnostics from "../../support/diagnostics.js";
import type * as Source from "../../support/source.js";

export const keywordKinds = [
  "And",
  "Assert",
  "Assume",
  "Attempt",
  "Bnot",
  "Catch",
  "Constraint",
  "Derive",
  "Do",
  "Else",
  "Exception",
  "Export",
  "Extern",
  "False",
  "Finally",
  "For",
  "Fun",
  "Honor",
  "Iff",
  "If",
  "Implies",
  "Import",
  "In",
  "Let",
  "Match",
  "Not",
  "Or",
  "Record",
  "Then",
  "True",
  "Try",
  "Type",
  "Var",
  "While",
] as const;

export type KeywordKind = (typeof keywordKinds)[number];

/**
 * The source spellings of Lexer §4.1's hard keywords (each kind's lowercase).
 *
 * A name token carries one of these only where Lexer §4.4 read a keyword in a
 * name seat as a name — the lexer re-reads it there, so everything downstream
 * sees an ordinary `NonUpperName` and asks this set only to decide whether the
 * seat was one that may hold it.
 */
export const hardKeywordSpellings: ReadonlySet<string> = new Set(
  keywordKinds.map((kind) => kind.toLowerCase()),
);

export const punctuationKinds = [
  "LeftParen",
  "RightParen",
  "LeftBracket",
  "RightBracket",
  "LeftBrace",
  "RightBrace",
  "Comma",
  "Colon",
  "Semicolon",
  "Dot",
  "Spread",
  "Equal",
  "FatArrow",
  "Arrow",
  "Plus",
  "Minus",
  "Star",
  "Slash",
  // `//` writes a fraction (Operators §6.4); a structural form, not division.
  "Fraction",
  "Power",
  "Concat",
  "EqualEqual",
  "NotEqual",
  "Less",
  "Greater",
  "LessEqual",
  "GreaterEqual",
  "Range",
  "Pipe",
  "Assign",
  "Bar",
  "Wildcard",
  // The effects discipline's tokens (Lexer §8.1; Effects §2.3), lexed
  // unconditionally since #364 removed the flag they shipped behind. A lone `!`
  // is the impure call mark, and the `not` redirect it displaced is the
  // parser's now, position-selected.
  //
  // The coloured type arrows are single tokens. `->!`, `->^` and `->~` are
  // glued rather than `->` followed by a mark, because the mark trails the
  // arrow it colours exactly as it trails the callee it marks (#405), and
  // `!->` is not admitted at all: a mark never begins a token. The following
  // arrows name between their `>`s the colours that pass through (`-` both,
  // `~` the world, `^` failure) and after them a colour done on its own
  // account (Effects §2.2). `Arrow` above is the silent member of the family.
  // The three marks are tokens of their own (Effects §3.1).
  "ArrowFollows",
  "ArrowFollowsTilde",
  "ArrowFollowsTildeCaret",
  "ArrowFollowsCaret",
  "ArrowFollowsCaretTilde",
  "ArrowBang",
  "ArrowCaret",
  "ArrowTilde",
  "Bang",
  "Caret",
  "Tilde",
  "Question",
] as const;

export type PunctuationKind = (typeof punctuationKinds)[number];

export interface SimpleToken {
  readonly kind: KeywordKind | PunctuationKind;
  readonly span: Source.Span;
}

export interface NameToken {
  readonly kind: "NonUpperName" | "UpperName";
  readonly text: string;
  readonly span: Source.Span;
}

export interface IntegerToken {
  readonly kind: "Integer";
  readonly decimal: string;
  /** An out-of-Int-range bare spelling retained so its reader can select a valid repair. */
  readonly recovered?: true;
  /** The written form, retained only when recovery may offer a source edit. */
  readonly spelling?: string;
  /**
   * A non-decimal literal's separator-free source form (`0xFF`), which emission
   * writes back (`bitwise.md` §8); absent for a decimal literal.
   */
  readonly written?: string;
  readonly span: Source.Span;
}

export interface BigIntToken {
  readonly kind: "BigInt";
  readonly decimal: string;
  /** A non-decimal literal's separator-free source form, without its `n` (`0xFF`). */
  readonly written?: string;
  readonly span: Source.Span;
}

export interface DecToken {
  readonly kind: "Dec";
  /** Separator-free unscaled non-negative coefficient. */
  readonly coefficient: string;
  readonly decimalPlaces: number;
  readonly span: Source.Span;
}

export interface FloatToken {
  readonly kind: "Float";
  readonly spelling: string;
  readonly value: number;
  /**
   * Set on the **recovery form** §9 licenses: a spelling whose value overflows
   * binary64, already reported by the lexer and handed on so the parse continues
   * (`value` is the infinity `Number` computed, the spelling as written).
   *
   * "Never part of the public successful token inventory" is what this field says
   * out loud, and it is an obligation on *readers*: both seats that read a `Float`
   * token stand down on one rather than admitting a value the program cannot have
   * meant — the pattern seat reads it as the error it is (Pattern Matching §2.5,
   * §12's overflow row) and the expression seat as an error expression, which is
   * what keeps the `Infinity` the conversion produced out of the emitted module.
   * Dropping the token instead collapsed the enclosing block: §15 (k)'s overflow
   * arm swallowed the three arms below it, two of which owe reports of their own.
   */
  readonly recovered?: true;
  readonly span: Source.Span;
}

export interface StringText {
  readonly kind: "Text";
  readonly value: string;
  readonly span: Source.Span;
}

export interface StringInterpolation {
  readonly kind: "Interpolation";
  readonly tokens: readonly Token[];
  readonly span: Source.Span;
}

export type StringPart = StringText | StringInterpolation;

export interface StringToken {
  readonly kind: "String";
  readonly parts: readonly StringPart[];
  readonly span: Source.Span;
}

export interface EofToken {
  readonly kind: "Eof";
  readonly span: Source.Span;
}

export type Token =
  | SimpleToken
  | NameToken
  | IntegerToken
  | BigIntToken
  | DecToken
  | FloatToken
  | StringToken
  | EofToken;

export interface Newline {
  readonly span: Source.Span;
}

export interface File {
  readonly fileId: Source.FileId;
  /**
   * The source this file was scanned from, carried so a later pass can quote or
   * *rearrange* the program's own text.
   *
   * One thing reads it above the lexer: Modules §2.2's fixit for an item
   * standing above the first header, which moves the header line — an edit that
   * has to reproduce the run of whitespace it lifts, and cannot invent it from
   * tokens and spans. The parser is otherwise text-free and stays so; this is
   * the same narrow door `ResolveOptions.text` opens one pass later, and for
   * the same reason (Modules §7.6: a fixit the reader cannot paste is worse
   * than none).
   */
  readonly text: string;
  readonly tokens: readonly Token[];
  readonly newlines: readonly Newline[];
  readonly comments: readonly Source.Comment[];
  readonly diagnostics: readonly Diagnostics.Diagnostic[];
}
