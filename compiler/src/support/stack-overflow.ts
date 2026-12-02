/**
 * The compiler's walks recurse on the program's nesting, so a program nested
 * deeply enough runs a walk out of the JavaScript engine's stack, wherever the
 * host's stack ends (#1318). The public entries catch that one error and
 * answer with an ordinary report, so the compiler never throws on a program.
 * Every other error propagates as it would.
 *
 * Each compile builds its passes afresh, and what outlives a compile is
 * written only once its part is finished (the standard library's seats at the
 * end of a compile, a module's interface once it is computed), so whatever the
 * failed compile had half built is dropped with it.
 */

/**
 * Whether an error is the engine's stack overflow, or a `ChainTooLong`: V8 (Chrome, Node) and
 * JavaScriptCore (Safari) throw a `RangeError` whose message begins "Maximum
 * call stack size exceeded" (JavaScriptCore adds a full stop); SpiderMonkey
 * (Firefox) throws an `InternalError` saying "too much recursion".
 */
export function isStackOverflow(error: unknown): boolean {
  if (error instanceof ChainTooLong) return true;
  if (error instanceof RangeError) return error.message.startsWith("Maximum call stack size exceeded");
  return error instanceof Error && error.name === "InternalError" && error.message.startsWith("too much recursion");
}

/**
 * What a loop that follows a chain throws where the chain is longer than any
 * the program could have built, which only a cycle can be: answered as a stack
 * overflow is, where the recursion the loop replaced would have overflowed.
 */
export class ChainTooLong extends Error {
  constructor(what: string) {
    super(`compiler defect: ${what} is longer than any chain a program can build`);
    this.name = "ChainTooLong";
  }
}

/** The report a compile that ran out of stack answers with, in place of every other. */
export const NESTED_TOO_DEEPLY =
  "the compiler ran out of stack reading this module: something in it is nested, or chained " +
  "through names, too deeply for it to follow; where an expression, pattern or type is nested " +
  "deeply, move an inner part of it into a `let` or a function of its own";
