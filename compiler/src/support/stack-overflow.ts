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
 * Whether an error is the engine's stack overflow: V8 (Chrome, Node) and
 * JavaScriptCore (Safari) throw a `RangeError` whose message begins "Maximum
 * call stack size exceeded" (JavaScriptCore adds a full stop); SpiderMonkey
 * (Firefox) throws an `InternalError` saying "too much recursion".
 */
export function isStackOverflow(error: unknown): boolean {
  if (error instanceof RangeError) return error.message.startsWith("Maximum call stack size exceeded");
  return error instanceof Error && error.name === "InternalError" && error.message.startsWith("too much recursion");
}

/** The report a compile that ran out of stack answers with, in place of every other. */
export const NESTED_TOO_DEEPLY =
  "this module nests too deeply for the compiler to read; move an inner part of its deepest " +
  "expression, pattern or type into a `let`, or into a function of its own";
