/**
 * Conformance for Effects §3.4's held lambda where knots nest (#1659): a
 * lambda, or a `let`-named local function, written inside a nested knot whose
 * calls reach a colour of the inner knot and one of an enclosing knot is held
 * by the **innermost** knot it reaches. To that knot the enclosing knot's
 * colour is one more colour decided later, which its members conduct, as they
 * do when they call the enclosing member themselves (`#holdingKnot`).
 *
 * Main held such a lambda with the outermost knot. The inner member that ran
 * it became a colour of the outer knot while its frame stayed the inner
 * knot's, so the inner close skipped the edge and no close read it again: the
 * member was defaulted pure under an effect. Every bare spelling below was
 * accepted, published pure and ran its effect; every marked one was refused.
 *
 * The verdicts follow from the text, not from this change: a function's
 * colour is what its body does, a lambda's exactly as a named function's
 * (§2.6), and a body that calls a held body is held with it (§3.4). So each
 * shape is also checked against its `fun r()` twin, which was right on main.
 *
 * Runs count the effect through a foreign counter, one module per program:
 * emitted modules mount as `data:` URLs, which the registry caches by text,
 * so each program's counter module carries its own label.
 */

import { describe, expect, it } from "vitest";

import { compileFiles, runProject } from "../support/test-project.js";

/** The module head every program shares: a counted `save`, `tick` and `check`. */
const prelude = (label: string): string =>
  "module Main\n" +
  `extern from "data:text/javascript,/*${label}*/let n = 0; export const save = (x) => { n = n + 1; }; ` +
  "export const tick = () => { n = n + 1; }; export const check = (x) => { n = n + 1; return x; }; " +
  'export const count = () => n;"\n' +
  "    fun save(x: String) ->! Unit\n    fun tick() ->~ Unit\n    fun check(x: Int) ->^ Int\n    fun count() ->! Int\n" +
  'let save0() = save!("x")\n';

/** What the program's effects counted, read after `probe` ran once. */
const tail = (mark: string): string => `export let ran: Int =\n    let _ = probe${mark}()\n    count!()\n`;

/** A lambda's `fun` twin: the same body as a local function of its own. */
const twin = (text: string): string => text.replace(/let (r\d?) = \(([^)]*)\) =>/gu, "fun $1($2) =");

/** Each report, by the text at its primary span and its message. */
function reports(text: string): readonly (readonly [string, string])[] {
  return compileFiles([["/main.hex", text]]).diagnostics.map((diagnostic) =>
    [text.slice(diagnostic.primary.start.offset, diagnostic.primary.end.offset), diagnostic.message] as const
  );
}

/** The `.d.ts` Hexagon line above an exported name, its displayed face. */
function face(text: string, name: string): string | undefined {
  const compiled = compileFiles([["/main.hex", text]]);
  const lines = compiled.modules.find(({ source }) => source.path === "/main.hex")!.declarations.text.split("\n");
  const at = lines.findIndex((line) => new RegExp(`^export declare (?:const|function) ${name}\\b`, "u").test(line));
  return at > 0 ? /^\/\*\* Hexagon: `(.*)` \*\/$/u.exec(lines[at - 1]!)?.[1] : undefined;
}

/** What `ran` counted when the program ran. */
async function ran(text: string): Promise<unknown> {
  return (await runProject([["/main.hex", text]])).ran;
}

const wants = (callee: string) => `this call is impure and may fail, so \`${callee}\` wants \`!\`, not no mark`;

interface Shape {
  readonly code: string;
  readonly what: string;
  /** Whether main gave this shape's two spellings their right verdicts. */
  readonly main: "wrong" | "right";
  /** The call mark of the effect's colour; `!` unless written. */
  readonly mark?: string;
  /** Where each report of the bare spelling stands, by its text. */
  readonly bare: readonly string[];
  /** The same for the marked spelling; none when it compiles. */
  readonly marked: readonly string[];
  /** The effects a run of the marked spelling counts. */
  readonly ran?: number;
  /** Whether a `fun` twin is written by `twin` (not where `r` writes a face or is not a lambda). */
  readonly twin?: false;
  /** The program, `§` standing for every call mark the spelling decides. */
  readonly body: string;
}

const SHAPES: readonly Shape[] = [
  {
    code: "V01",
    what: "the issue: the lambda calls both knots",
    main: "wrong",
    bare: ["pong(k - 1)", "ping(n - 1)", "pong(n)", "ping(2)", "probe()"],
    marked: [],
    ran: 5,
    body: `fun
    export ping(n: Int): Int =
        fun
            pong(k: Int): Int =
                let r = () =>
                    let _ = if k > 0 then pong§(k - 1) else ping§(n - 1)
                    save0!()
                    ()
                r!()
                0
        if n > 0 then pong§(n) else 0
export let probe(): Int = ping§(2)
`,
  },
  {
    code: "V05",
    what: "a `let`-named local function calls both",
    main: "wrong",
    bare: ["pong(k - 1)", "ping(n - 1)", "pong(n)", "ping(2)", "probe()"],
    marked: [],
    ran: 5,
    twin: false,
    body: `fun
    export ping(n: Int): Int =
        fun
            pong(k: Int): Int =
                let r(): Unit =
                    let _ = if k > 0 then pong§(k - 1) else ping§(n - 1)
                    save0!()
                    ()
                r!()
                0
        if n > 0 then pong§(n) else 0
export let probe(): Int = ping§(2)
`,
  },
  {
    code: "V07",
    what: "no written types on the members",
    main: "wrong",
    bare: ["pong(k - 1)", "ping(n - 1)", "pong(n)", "ping(2)", "probe()"],
    marked: [],
    ran: 5,
    body: `fun
    ping(n) =
        fun
            pong(k) =
                let r = () =>
                    let _ = if k > 0 then pong§(k - 1) else ping§(n - 1)
                    save0!()
                    ()
                r!()
                0
        if n > 0 then pong§(n) else 0
export let probe(): Int = ping§(2)
`,
  },
  {
    code: "V08",
    what: "the effect is a captured callback of an enclosing function",
    main: "wrong",
    bare: ["!"],
    marked: [],
    ran: 5,
    body: `let outer(f): Int =
    fun
        ping(n: Int): Int =
            fun
                pong(k: Int): Int =
                    let r = () =>
                        let _ = if k > 0 then pong§(k - 1) else ping§(n - 1)
                        f!()
                        ()
                    r!()
                    0
            if n > 0 then pong§(n) else 0
    ping§(2)
export let probe(): Int = outer§(save0)
`,
  },
  {
    code: "V09",
    what: "the effect is the outer member's written callback, handed on",
    main: "wrong",
    bare: ["pong(k - 1)", "ping(n - 1, f)", "pong(n)", "ping(2, save0)", "probe()"],
    marked: [],
    ran: 5,
    body: `fun
    export ping(n: Int, f: () ->! Unit): Int =
        fun
            pong(k: Int): Int =
                let r = () =>
                    let _ = if k > 0 then pong§(k - 1) else ping§(n - 1, f)
                    f!()
                    ()
                r!()
                0
        if n > 0 then pong§(n) else 0
export let probe(): Int = ping§(2, save0)
`,
  },
  {
    code: "V12",
    what: "an inner knot of two members",
    main: "wrong",
    bare: ["pang(k)", "pong(k - 1)", "ping(n - 1)", "pong(n)", "ping(2)", "probe()"],
    marked: [],
    ran: 5,
    body: `fun
    export ping(n: Int): Int =
        fun
            pong(k: Int): Int = pang§(k)
            pang(k: Int): Int =
                let r = () =>
                    let _ = if k > 0 then pong§(k - 1) else ping§(n - 1)
                    save0!()
                    ()
                r!()
                0
        if n > 0 then pong§(n) else 0
export let probe(): Int = ping§(2)
`,
  },
  {
    code: "X8",
    what: "the inner members in the other order",
    main: "wrong",
    bare: ["pong(k - 1)", "ping(n - 1)", "pang(k)", "pong(n)", "ping(2)", "probe()"],
    marked: [],
    ran: 5,
    body: `fun
    export ping(n: Int): Int =
        fun
            pang(k: Int): Int =
                let r = () =>
                    let _ = if k > 0 then pong§(k - 1) else ping§(n - 1)
                    save0!()
                    ()
                r!()
                0
            pong(k: Int): Int = pang§(k)
        if n > 0 then pong§(n) else 0
export let probe(): Int = ping§(2)
`,
  },
  {
    code: "V13",
    what: "three levels: the lambda calls the innermost and the outermost",
    main: "wrong",
    bare: ["pung(j - 1)", "ping(n - 1)", "pong(k - 1)", "pung(k)", "pong(n)", "ping(2)", "probe()"],
    marked: [],
    ran: 5,
    body: `fun
    export ping(n: Int): Int =
        fun
            pong(k: Int): Int =
                fun
                    pung(j: Int): Int =
                        let r = () =>
                            let _ = if j > 0 then pung§(j - 1) else ping§(n - 1)
                            save0!()
                            ()
                        r!()
                        0
                if k > 5 then pong§(k - 1) else pung§(k)
        if n > 0 then pong§(n) else 0
export let probe(): Int = ping§(2)
`,
  },
  {
    code: "V14",
    what: "three levels: the lambda calls the innermost and the middle",
    main: "wrong",
    bare: ["pung(j - 1)", "pong(k - 1)", "pung(k)", "pong(n)", "ping(n - 1)", "ping(2)", "probe()"],
    marked: [],
    ran: 7,
    body: `fun
    export ping(n: Int): Int =
        fun
            pong(k: Int): Int =
                fun
                    pung(j: Int): Int =
                        let r = () =>
                            let _ = if j > 0 then pung§(j - 1) else pong§(k - 1)
                            save0!()
                            ()
                        r!()
                        0
                if k > 0 then pung§(k) else 0
        if n > 0 then pong§(n) + ping§(n - 1) else 0
export let probe(): Int = ping§(2)
`,
  },
  {
    code: "V18",
    what: "two lambdas: one calls the inner knot, the other it and the outer knot",
    main: "wrong",
    bare: ["pong(k - 1)", "r1()", "ping(n - 1)", "pong(n)", "ping(2)", "probe()"],
    marked: [],
    ran: 9,
    body: `fun
    export ping(n: Int): Int =
        fun
            pong(k: Int): Int =
                let r1 = () =>
                    let _ = if k > 0 then pong§(k - 1) else 0
                    ()
                let r2 = () =>
                    r1§()
                    let _ = ping§(n - 1)
                    save0!()
                    ()
                r2!()
                0
        if n > 0 then pong§(n) else 0
export let probe(): Int = ping§(2)
`,
  },
  {
    code: "V24",
    what: "the effect in the outer member's own body",
    main: "wrong",
    bare: ["pong(k - 1)", "ping(n - 1)", "r()", "pong(n)", "ping(2)", "probe()"],
    marked: [],
    ran: 3,
    body: `fun
    export ping(n: Int): Int =
        fun
            pong(k: Int): Int =
                let r = () => if k > 0 then pong§(k - 1) else ping§(n - 1)
                let _ = r§()
                0
        save0!()
        if n > 0 then pong§(n) else 0
export let probe(): Int = ping§(2)
`,
  },
  {
    code: "X6",
    what: "an outer knot of two; the effect in the other outer member",
    main: "wrong",
    bare: ["pong(k - 1)", "pang(n - 1)", "r()", "pong(n)", "ping(n - 1)", "ping(2)", "probe()"],
    marked: [],
    ran: 1,
    body: `fun
    export ping(n: Int): Int =
        fun
            pong(k: Int): Int =
                let r = () => if k > 0 then pong§(k - 1) else pang§(n - 1)
                r§()
        if n > 0 then pong§(n) else 0
    pang(n: Int): Int =
        save0!()
        if n > 0 then ping§(n - 1) else 0
export let probe(): Int = ping§(2)
`,
  },
  {
    code: "V17",
    what: "`r()` bare, every other call marked",
    main: "wrong",
    bare: ["pong(k - 1)", "ping(n - 1)", "r()", "pong(n)", "ping(2)", "probe()"],
    marked: ["r()"],
    body: `fun
    export ping(n: Int): Int =
        fun
            pong(k: Int): Int =
                let r = () =>
                    let _ = if k > 0 then pong§(k - 1) else ping§(n - 1)
                    save0!()
                    ()
                r()
                0
        if n > 0 then pong§(n) else 0
export let probe(): Int = ping§(2)
`,
  },
  {
    code: "V21",
    what: "the inner knot inside a lambda of the outer member",
    main: "wrong",
    bare: ["pong(k - 1)", "ping(n - 1)", "pong(n)", "h()", "ping(2)", "probe()"],
    marked: [],
    ran: 5,
    body: `fun
    export ping(n: Int): Int =
        let h = () =>
            fun
                pong(k: Int): Int =
                    let r = () =>
                        let _ = if k > 0 then pong§(k - 1) else ping§(n - 1)
                        save0!()
                        ()
                    r!()
                    0
            pong§(n)
        if n > 0 then h§() else 0
export let probe(): Int = ping§(2)
`,
  },
  {
    code: "X7",
    what: "the lambda inside another lambda",
    main: "wrong",
    bare: ["pong(k - 1)", "ping(n - 1)", "q()", "pong(n)", "ping(2)", "probe()"],
    marked: [],
    ran: 5,
    body: `fun
    export ping(n: Int): Int =
        fun
            pong(k: Int): Int =
                let q = () =>
                    let r = () =>
                        let _ = if k > 0 then pong§(k - 1) else ping§(n - 1)
                        save0!()
                        ()
                    r!()
                q§()
                0
        if n > 0 then pong§(n) else 0
export let probe(): Int = ping§(2)
`,
  },
  {
    code: "V25",
    what: "the outer member's untyped callback, handed on",
    main: "wrong",
    bare: ["!"],
    marked: [],
    ran: 5,
    body: `fun
    ping(n: Int, f): Int =
        fun
            pong(k: Int): Int =
                let r = () =>
                    let _ = if k > 0 then pong§(k - 1) else ping§(n - 1, f)
                    f!()
                    ()
                r!()
                0
        if n > 0 then pong§(n) else 0
export let probe(): Int = ping§(2, save0)
`,
  },
  {
    code: "V31",
    what: "the lambda handed to a helper that runs it",
    main: "wrong",
    bare: ["pong(k - 1)", "ping(n - 1)", "pong(n)", "ping(2)", "probe()"],
    marked: [],
    ran: 5,
    body: `let apply(g) = g!()
fun
    export ping(n: Int): Int =
        fun
            pong(k: Int): Int =
                let r = () =>
                    let _ = if k > 0 then pong§(k - 1) else ping§(n - 1)
                    save0!()
                    ()
                apply!(r)
                0
        if n > 0 then pong§(n) else 0
export let probe(): Int = ping§(2)
`,
  },
  {
    code: "V20",
    what: "an honor knot outside, a `fun` knot inside its member",
    main: "wrong",
    bare: ["pong(k - 1)", "u.size()", "pong(1)", "size(Node(Leaf))", "probe()"],
    marked: [],
    ran: 2,
    body: `constraint Size<a> =
    size(x: a) ->! Int
export union T = Leaf | Node(T)
honor Size<T> =
    size(t) = match t with
        Leaf => 0
        Node(u) =>
            fun
                pong(k: Int): Int =
                    let r = () =>
                        let _ = if k > 0 then pong§(k - 1) else u.size§()
                        save0!()
                        ()
                    r!()
                    0
            pong§(1)
export let probe(): Int = size§(Node(Leaf))
`,
  },
  {
    code: "X1a",
    what: "a pure demand on the lambda while both knots are open",
    main: "wrong",
    bare: ["pong(k - 1)", "ping(n - 1)", "() -> Unit", "pong(n)", "ping(2)", "probe()"],
    marked: ["() -> Unit"],
    body: `fun
    export ping(n: Int): Int =
        fun
            pong(k: Int): Int =
                let r = () =>
                    let _ = if k > 0 then pong§(k - 1) else ping§(n - 1)
                    save0!()
                    ()
                let d: () -> Unit = r
                r!()
                0
        if n > 0 then pong§(n) else 0
export let probe(): Int = ping§(2)
`,
  },
  {
    code: "X5",
    what: "the inner member takes a callback, handed on",
    main: "wrong",
    bare: ["pong(k - 1, cb)", "ping(n - 1)", "pong(n, save0)", "ping(2)", "probe()"],
    marked: [],
    ran: 5,
    body: `fun
    export ping(n: Int): Int =
        fun
            pong(k: Int, cb: () ->! Unit): Int =
                let r = () =>
                    let _ = if k > 0 then pong§(k - 1, cb) else ping§(n - 1)
                    cb!()
                    ()
                r!()
                0
        if n > 0 then pong§(n, save0) else 0
export let probe(): Int = ping§(2)
`,
  },
  {
    code: "V26",
    what: "the fail colour `^`",
    main: "wrong",
    mark: "^",
    bare: ["pong(k - 1)", "ping(n - 1)", "pong(n)", "ping(2)", "probe()"],
    marked: [],
    ran: 5,
    body: `fun
    export ping(n: Int): Int =
        fun
            pong(k: Int): Int =
                let r = () =>
                    let _ = if k > 0 then pong§(k - 1) else ping§(n - 1)
                    let _ = check^(1)
                    ()
                r^()
                0
        if n > 0 then pong§(n) else 0
export let probe(): Int = ping§(2)
`,
  },
  {
    code: "V27",
    what: "the world colour `~`",
    main: "wrong",
    mark: "~",
    bare: ["pong(k - 1)", "ping(n - 1)", "pong(n)", "ping(2)", "probe()"],
    marked: [],
    ran: 5,
    body: `fun
    export ping(n: Int): Int =
        fun
            pong(k: Int): Int =
                let r = () =>
                    let _ = if k > 0 then pong§(k - 1) else ping§(n - 1)
                    tick~()
                    ()
                r~()
                0
        if n > 0 then pong§(n) else 0
export let probe(): Int = ping§(2)
`,
  },
  {
    code: "V02",
    what: "the lambda calls the inner knot only",
    main: "right",
    bare: ["pong(k - 1)", "pong(n)", "ping(n - 1)", "ping(2)", "probe()"],
    marked: [],
    ran: 5,
    body: `fun
    export ping(n: Int): Int =
        fun
            pong(k: Int): Int =
                let r = () =>
                    let _ = if k > 0 then pong§(k - 1) else 0
                    save0!()
                    ()
                r!()
                0
        if n > 0 then pong§(n) + ping§(n - 1) else 0
export let probe(): Int = ping§(2)
`,
  },
  {
    code: "V03",
    what: "the lambda calls the outer knot only",
    main: "right",
    bare: ["ping(n - 1)", "pong(k - 1)", "pong(n)", "ping(2)", "probe()"],
    marked: [],
    ran: 2,
    body: `fun
    export ping(n: Int): Int =
        fun
            pong(k: Int): Int =
                let r = () =>
                    let _ = if k > 0 then ping§(n - 1) else 0
                    save0!()
                    ()
                r!()
                if k > 5 then pong§(k - 1) else 0
        if n > 0 then pong§(n) else 0
export let probe(): Int = ping§(2)
`,
  },
  {
    code: "V04",
    what: "no lambda: the inner member calls both itself",
    main: "right",
    bare: ["pong(k - 1)", "ping(n - 1)", "pong(n)", "ping(2)", "probe()"],
    marked: [],
    ran: 5,
    twin: false,
    body: `fun
    export ping(n: Int): Int =
        fun
            pong(k: Int): Int =
                let _ = if k > 0 then pong§(k - 1) else ping§(n - 1)
                save0!()
                0
        if n > 0 then pong§(n) else 0
export let probe(): Int = ping§(2)
`,
  },
  {
    code: "V06",
    what: "a `fun r()`: a knot of its own",
    main: "right",
    bare: ["pong(k - 1)", "ping(n - 1)", "pong(n)", "ping(2)", "probe()"],
    marked: [],
    ran: 5,
    twin: false,
    body: `fun
    export ping(n: Int): Int =
        fun
            pong(k: Int): Int =
                fun r(): Unit =
                    let _ = if k > 0 then pong§(k - 1) else ping§(n - 1)
                    save0!()
                    ()
                r!()
                0
        if n > 0 then pong§(n) else 0
export let probe(): Int = ping§(2)
`,
  },
  {
    code: "V10",
    what: "the lambda returned by the inner member, run by the outer",
    main: "right",
    bare: ["ping(n - 1)", "ping(2)", "probe()"],
    marked: [],
    ran: 2,
    body: `fun
    export ping(n: Int): Int =
        fun
            pong(k: Int) =
                let r = () =>
                    let _ = pong(k - 1)
                    let _ = ping§(n - 1)
                    save0!()
                    ()
                r
        if n > 0 then
            let g = pong(n)
            g!()
            0
        else 0
export let probe(): Int = ping§(2)
`,
  },
  {
    code: "X13",
    what: "the lambda returned through the inner member",
    main: "right",
    bare: ["ping(n - 1)", "ping(2)", "probe()"],
    marked: [],
    ran: 2,
    body: `fun
    export ping(n: Int): Int =
        fun
            pong(k: Int) =
                let r = () =>
                    let _ = if k > 0 then pong(k - 1) else pong(0)
                    let _ = ping§(n - 1)
                    save0!()
                    ()
                r
        if n > 0 then
            let g = pong(n)
            g!()
            0
        else 0
export let probe(): Int = ping§(2)
`,
  },
  {
    code: "V11",
    what: "the lambda never run: the program is pure",
    main: "right",
    bare: [],
    marked: ["!"],
    body: `fun
    export ping(n: Int): Int =
        fun
            pong(k: Int): Int =
                let r = () =>
                    let _ = if k > 0 then pong§(k - 1) else ping§(n - 1)
                    save0!()
                    ()
                0
        if n > 0 then pong§(n) else 0
export let probe(): Int = ping§(2)
`,
  },
  {
    code: "V19",
    what: "the lambda in the outer member, after the inner block",
    main: "right",
    bare: ["pong(k - 1)", "ping(n - 1)", "pong(n)", "ping(n - 1)", "ping(2)", "probe()"],
    marked: [],
    ran: 2,
    body: `fun
    export ping(n: Int): Int =
        fun
            pong(k: Int): Int = if k > 0 then pong§(k - 1) else ping§(n - 1)
        let r = () =>
            let _ = if n > 0 then pong§(n) else ping§(n - 1)
            save0!()
            ()
        if n > 0 then r!() else ()
        0
export let probe(): Int = ping§(2)
`,
  },
  {
    code: "V23",
    what: "the effect in the inner member's own body",
    main: "right",
    bare: ["pong(k - 1)", "ping(n - 1)", "r()", "pong(n)", "ping(2)", "probe()"],
    marked: [],
    ran: 5,
    body: `fun
    export ping(n: Int): Int =
        fun
            pong(k: Int): Int =
                let r = () => if k > 0 then pong§(k - 1) else ping§(n - 1)
                let _ = r§()
                save0!()
                0
        if n > 0 then pong§(n) else 0
export let probe(): Int = ping§(2)
`,
  },
  {
    code: "V28",
    what: "the inner member hoisted into the outer block",
    main: "right",
    bare: ["pong(n, n)", "pong(k - 1, n)", "ping(n - 1)", "ping(2)", "probe()"],
    marked: [],
    ran: 5,
    body: `fun
    export ping(n: Int): Int = if n > 0 then pong§(n, n) else 0
    pong(k: Int, n: Int): Int =
        let r = () =>
            let _ = if k > 0 then pong§(k - 1, n) else ping§(n - 1)
            save0!()
            ()
        r!()
        0
export let probe(): Int = ping§(2)
`,
  },
  {
    code: "V30",
    what: "a written `->!` face on the lambda",
    main: "right",
    bare: ["pong(k - 1)", "ping(n - 1)", "pong(n)", "ping(2)", "probe()"],
    marked: [],
    ran: 5,
    twin: false,
    body: `fun
    export ping(n: Int): Int =
        fun
            pong(k: Int): Int =
                let r: () ->! Unit = () =>
                    let _ = if k > 0 then pong§(k - 1) else ping§(n - 1)
                    save0!()
                    ()
                r!()
                0
        if n > 0 then pong§(n) else 0
export let probe(): Int = ping§(2)
`,
  },
  {
    code: "X1b",
    what: "an impure demand on the lambda while both knots are open",
    main: "right",
    bare: ["pong(k - 1)", "ping(n - 1)", "pong(n)", "ping(2)", "probe()"],
    marked: [],
    ran: 5,
    body: `fun
    export ping(n: Int): Int =
        fun
            pong(k: Int): Int =
                let r = () =>
                    let _ = if k > 0 then pong§(k - 1) else ping§(n - 1)
                    save0!()
                    ()
                let d: () ->! Unit = r
                d!()
                0
        if n > 0 then pong§(n) else 0
export let probe(): Int = ping§(2)
`,
  },
  {
    code: "X2",
    what: "nothing impure anywhere",
    main: "right",
    bare: [],
    marked: ["!"],
    body: `fun
    export ping(n: Int): Int =
        fun
            pong(k: Int): Int =
                let r = () => if k > 0 then pong§(k - 1) else ping§(n - 1)
                r§()
        if n > 0 then pong§(n) else 0
export let probe(): Int = ping§(2)
`,
  },
  {
    code: "X4",
    what: "the lambda takes its own callback",
    main: "right",
    bare: ["pong(k - 1)", "ping(n - 1)", "pong(n)", "ping(2)", "probe()"],
    marked: [],
    ran: 5,
    body: `fun
    export ping(n: Int): Int =
        fun
            pong(k: Int): Int =
                let r = (g) =>
                    let _ = if k > 0 then pong§(k - 1) else ping§(n - 1)
                    g!()
                    ()
                r!(save0)
                0
        if n > 0 then pong§(n) else 0
export let probe(): Int = ping§(2)
`,
  },
  {
    code: "X12",
    what: "a lying pure face on the lambda",
    main: "right",
    bare: ["save0!()"],
    marked: ["!", "save0!()"],
    twin: false,
    body: `fun
    export ping(n: Int): Int =
        fun
            pong(k: Int): Int =
                let r: () -> Unit = () =>
                    let _ = if k > 0 then pong§(k - 1) else ping§(n - 1)
                    save0!()
                    ()
                r()
                0
        if n > 0 then pong§(n) else 0
export let probe(): Int = ping§(2)
`,
  },
  {
    code: "S1",
    what: "a single knot: the lambda calls its member",
    main: "right",
    bare: ["ping(n - 1)", "r()", "ping(2)", "probe()"],
    marked: [],
    ran: 3,
    body: `fun
    export ping(n: Int): Int =
        let r = () =>
            let _ = if n > 0 then ping§(n - 1) else 0
            save0!()
            ()
        r§()
        0
export let probe(): Int = ping§(2)
`,
  },
];

const text = (shape: Shape, spelling: "bare" | "marked", label = ""): string => {
  const mark = spelling === "bare" ? "" : shape.mark ?? "!";
  return prelude(`${shape.code}-${spelling}${label}`) + shape.body.replaceAll("§", mark) + tail(mark);
};

/** The colour the marked spelling's faces carry. */
const colour = (shape: Shape): string => ({ "!": "->!", "^": "->^", "~": "->~" })[shape.mark ?? "!"]!;

const ISSUE = `module Main
extern from "./world.js"
    fun save(x: String) ->! Unit
let save0() = save!("x")
fun
    export ping(n: Int): Int =
        fun
            pong(k: Int): Int =
                let r = () =>
                    let _ = if k > 0 then pong§(k - 1) else ping§(n - 1)
                    save0!()
                    ()
                r!()
                0
        if n > 0 then pong§(n) else 0
export let probe(): Int = ping§(2)
`;

describe("the issue's program (#1659)", () => {
  it("refuses the bare spelling with one report per bare call, the set its `fun r()` twin gets", () => {
    const bare = ISSUE.replaceAll("§", "");
    const expected = [
      ["pong(k - 1)", wants("pong")],
      ["ping(n - 1)", wants("ping")],
      ["pong(n)", wants("pong")],
      ["ping(2)", wants("ping")],
    ];
    expect(reports(bare)).toEqual(expected);
    expect(twin(bare)).toContain("fun r() =");
    expect(reports(twin(bare))).toEqual(expected);
  });

  it("compiles the marked spelling, publishes impure faces and runs the effect", async () => {
    const marked = ISSUE.replaceAll("§", "!");
    expect(reports(marked)).toEqual([]);
    expect(face(marked, "ping")).toBe("Int ->! Int");
    expect(face(marked, "probe")).toBe("() ->! Int");
    const counted = prelude("issue") + ISSUE.split('let save0() = save!("x")\n')[1]!.replaceAll("§", "!") + tail("!");
    // `pong(2)`, `pong(1)`, `pong(0)`, then `ping(1)`'s `pong(1)` and `pong(0)`.
    expect(await ran(counted)).toBe(5);
  });
});

describe("every shape of the family gets its right verdict", () => {
  const cases = (main: Shape["main"]) => SHAPES.filter((shape) => shape.main === main).map((shape) => [shape.code, shape.what, shape] as const);

  // Wrong on main: the bare spelling accepted (or refused short of its bare
  // calls), the marked one refused.
  it.each(cases("wrong"))("%s, %s", async (_code, _what, shape) => {
    expect(reports(text(shape, "bare")).map(([at]) => at)).toEqual(shape.bare);
    expect(reports(text(shape, "marked")).map(([at]) => at)).toEqual(shape.marked);
    if (shape.marked.length === 0) {
      expect(face(text(shape, "marked"), "probe")).toBe(`() ${colour(shape)} Int`);
      expect(await ran(text(shape, "marked", "-run"))).toBe(shape.ran);
    }
  });

  // Right on main, and unchanged.
  it.each(cases("right"))("%s, %s (unchanged)", async (_code, _what, shape) => {
    expect(reports(text(shape, "bare")).map(([at]) => at)).toEqual(shape.bare);
    expect(reports(text(shape, "marked")).map(([at]) => at)).toEqual(shape.marked);
    if (shape.marked.length === 0) {
      expect(face(text(shape, "marked"), "probe")).toBe(`() ${colour(shape)} Int`);
      expect(await ran(text(shape, "marked", "-run"))).toBe(shape.ran);
    }
  });
});

describe("a lambda and its `fun` twin agree (§2.6: a lambda's colour exactly as a named function's)", () => {
  const twins = SHAPES.filter((shape) => shape.twin !== false).map((shape) => [shape.code, shape.what, shape] as const);

  it.each(twins)("%s, %s", (_code, _what, shape) => {
    for (const spelling of ["bare", "marked"] as const) {
      const lambda = text(shape, spelling);
      const named = twin(lambda);
      expect(named).not.toBe(lambda);
      // A set: the twin prints one pure-demand refusal twice where knots nest
      // (a defect of its own, not this one's).
      const set = (program: string) => [...new Set(reports(program).map((report) => JSON.stringify(report)))].sort();
      expect([spelling, set(named)]).toEqual([spelling, set(lambda)]);
      expect([spelling, face(named, "probe")]).toEqual([spelling, face(lambda, "probe")]);
    }
  });
});

describe("what the shapes say in words", () => {
  it("reports a captured callback's effect once, at the call that runs it (V08)", () => {
    const shape = SHAPES.find(({ code }) => code === "V08")!;
    const program = text(shape, "bare");
    const compiled = compileFiles([["/main.hex", program]]).diagnostics;
    expect(compiled.map(({ message }) => message)).toEqual([
      "this call is pure and cannot fail, so `f` wants no mark, not `!` — `pong` is called bare, " +
      "which makes `f` pure and unable to fail",
    ]);
    expect(program.slice(compiled[0]!.primary.start.offset)).toMatch(/^!\(\)\n {24}\(\)/u);
    expect(compiled[0]!.labels!.map(({ span, message }) => [program.slice(span.start.offset, span.end.offset), message]))
      .toEqual([
        ["pong(k - 1)", "called bare here"],
        ["ping(n - 1)", "called bare here"],
        ["pong(n)", "called bare here"],
        ["ping(2)", "called bare here"],
        ["!", "`r` wants no mark, not `!`"],
        ["save0", "a function that is impure and may fail is handed here"],
      ]);
  });

  it("refuses only the one bare call where the rest are marked (V17)", () => {
    const shape = SHAPES.find(({ code }) => code === "V17")!;
    expect(reports(text(shape, "marked"))).toEqual([["r()", wants("r")]]);
  });

  it("refuses a pure demand on the lambda once, at the demand (X1a)", () => {
    const shape = SHAPES.find(({ code }) => code === "X1a")!;
    expect(reports(text(shape, "marked"))).toEqual([[
      "() -> Unit",
      "a `->` arrow promises purity and that the function cannot fail, and this function is impure and may fail — " +
      "the demand is written `->`",
    ]]);
  });
});

describe("a colour only the enclosing knot's close decides waits for it", () => {
  // Main held the lambda with the outermost knot so that its colour was
  // decided where every colour it reaches is (#947). Held by the inner knot,
  // its calls of the outer member are conducted there, as the outer member's
  // colour is a colour decided later, and decided where the outer knot closes.
  const outer = (mark: string, first: boolean): string => {
    const pang = `    pang(n: Int): Int =\n        save0!()\n        if n > 0 then ping${mark}(n - 1) else 0\n`;
    const ping = "    export ping(n: Int): Int =\n        fun\n            pong(k: Int): Int =\n" +
      `                let r = () => if k > 0 then pong${mark}(k - 1) else pang${mark}(n - 1)\n` +
      `                r${mark}()\n        if n > 0 then pong${mark}(n) else 0\n`;
    return `fun\n${first ? pang + ping : ping + pang}export let probe(): Int = ping${mark}(2)\n`;
  };

  it("makes the lambda impure through an outer member whose own body is the source, in either order", async () => {
    for (const first of [true, false]) {
      const label = first ? "pang-first" : "ping-first";
      const marked = prelude(label) + outer("!", first) + tail("!");
      expect([label, reports(marked)]).toEqual([label, []]);
      expect(face(marked, "ping")).toBe("Int ->! Int");
      expect(await ran(marked)).toBe(1);
      expect(reports(prelude(label) + outer("", first) + tail("")).map(([at]) => at).sort()).toEqual(
        ["pang(n - 1)", "ping(2)", "ping(n - 1)", "pong(k - 1)", "pong(n)", "probe()", "r()"],
      );
    }
  });

  it("leaves every colour pure where nothing is impure, and the calls bare", () => {
    const quiet = SHAPES.find(({ code }) => code === "X2")!;
    expect(reports(text(quiet, "bare"))).toEqual([]);
    expect(face(text(quiet, "bare"), "ping")).toBeUndefined();
  });

  it("follows the outer member's callback through the lambda, and calls it bare with a pure one (V09)", () => {
    const shape = SHAPES.find(({ code }) => code === "V09")!;
    const marked = text(shape, "marked");
    expect(face(marked, "ping")).toBe("(Int, () ->! Unit) >-> Int");
    const quiet = marked.replace("export let ran", "let noop(): Unit = ()\nexport let quiet(): Int = ping(2, noop)\nexport let ran");
    expect(reports(quiet)).toEqual([]);
  });
});

describe("hard cases on a held lambda's colour settle where the inner knot closes (#1334)", () => {
  // `q` merges its callback with `r`, which reaches both knots, and with
  // `outer`'s `f`, the room of that merge the knots'. Held by the inner knot,
  // the cases on `r`'s colour meet their deadline at the inner close, as an
  // inner member's do, and the lambda agrees with its `fun r()` twin.
  const knot = (mark: string, uses: readonly string[], probe = "noop"): string =>
    "let noop(): Unit = ()\nlet outer(f): Int =\n    fun\n        top(j: Int): Int =\n            fun\n" +
    "                ping(n: Int): Int =\n                    let r = () =>\n" +
    `                        let _ = if n > 0 then ping${mark}(n - 1) else top${mark}(j - 1)\n` +
    "                        ()\n                    let q = (cb, c: Bool) =>\n" +
    "                        let h = if c then cb else (if c then r else f)\n                        h!()\n" +
    "                        ()\n" +
    uses.map((use) => `                    ${use.replaceAll("§", mark)}\n`).join("") +
    `                    0\n            if j > 0 then ping${mark}(2) else 0\n    top${mark}(2)\n` +
    `export let probe(): Int = outer${mark}(${probe})\n`;
  const sites = (program: string) => reports(program).map(([at]) => at);

  it("carries what a nested use hands the held lambda into both knots' colours", () => {
    const cases: readonly (readonly [readonly string[], readonly string[]])[] = [
      [["q§(() => q§(save0, True), True)"], ["q(() => q(save0, True), True)", "q(save0, True)"]],
      [
        ["q§(() => q§(noop, True), True)", "q§(save0, True)"],
        ["q(() => q(noop, True), True)", "q(noop, True)", "q(save0, True)"],
      ],
    ];
    for (const [uses, calls] of cases) {
      const bare = prelude("hard") + knot("", uses);
      const marked = prelude("hard") + knot("!", uses);
      expect(sites(bare)).toEqual(["ping(n - 1)", "top(j - 1)", ...calls, "ping(2)", "top(2)", "outer(noop)"]);
      expect(reports(marked)).toEqual([]);
      expect(face(marked, "probe")).toBe("() ->! Int");
      expect(twin(bare)).toContain("fun r() =");
      expect(reports(twin(bare))).toEqual(reports(bare));
      expect(reports(twin(marked))).toEqual([]);
    }
  });

  it("settles the `fun r()` twin's ties in finite time where the lambda that reaches both knots merges them", () => {
    // Main never finished this program: the held `q` reaches both knots
    // through `r`'s colour, and the closes did not settle (heap exhausted).
    const uses = ["q§(() => q§(noop, False), False)", "q§(() => q§(noop, False), False)"];
    const named = twin(prelude("tie") + knot("", uses, "save0"));
    expect(named).toContain("fun r() =");
    const found = reports(named);
    expect(found[0]![1]).toBe(
      "`f`'s colour is tied to a join of colours here, and inference cannot keep them apart — write `f`'s type, or wrap `f` where they meet",
    );
    expect(found.slice(1)).toEqual(reports(prelude("tie") + knot("", uses, "save0")).slice(1));
    expect(face(twin(prelude("tie") + knot("!", uses, "save0")), "probe")).toBe("() ->! Int");
  });
});
