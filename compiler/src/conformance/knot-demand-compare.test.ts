/**
 * Conformance for Effects §3.4's recorded demand (#1342): a colour constant
 * that meets a knot's colour while the knot is open is recorded, and compared
 * at the close **after the defaulting**, so the demand checks the colour the
 * bodies decided and never chooses it.
 *
 * What the close leaves open at the compare is a colour a later close decides
 * (an enclosing body's untyped callback, a value's shared colour, a member's
 * own callback, an enclosing open knot's), and the meeting reaches it as it
 * would outside the knot. A colour no later close decides would be a stray:
 * `#compareKnotDemands` defaults it first, as the close's defaulting would
 * have. **No program is known to reach that branch**, and the checker is not
 * bent to reach it. So these tests read the checker's own record of it,
 * `knotInvariantBreaches`, which also counts the edge #1659 lost (a frame's
 * own colour held apart for a knot that does not hold the frame), over a
 * corpus of knots of every kind, each program's verdict pinned; and they check
 * that a demand written inside a knot and the same demand written after it
 * agree.
 */

import { describe, expect, it } from "vitest";

import { knotInvariantBreaches } from "../passes/checker/checker.js";
import { compileFiles } from "../support/test-project.js";

/** The foreign functions and helpers the corpus calls, one of each colour. */
const world =
  "module Main\n\n" +
  'extern from "./world.js"\n' +
  "    export fun log(s: String) ->~ Unit\n" +
  "    export fun parse(s: String) ->^ Int\n" +
  "    export fun save(s: String) ->! Unit\n" +
  "let noop(): Unit = ()\n" +
  'let log0() = log~("x")\n' +
  'let save0() = save!("x")\n' +
  'let oops0() =\n    let n = parse^("1")\n    ()\n' +
  "let need(g: () ->! Unit): Unit = ()\n" +
  "let needF(g: () ->^ Unit): Unit = ()\n" +
  "let needP(g: () -> Unit): Unit = ()\n";

/** Where each report stands, by the text at its primary span, and the breaches the check met. */
function verdict(text: string): { readonly reports: readonly string[]; readonly breaches: readonly unknown[] } {
  const project = compileFiles([["/world.js", ""], ["/main.hex", text]]);
  return {
    reports: project.diagnostics.map(({ primary }) => text.slice(primary.start.offset, primary.end.offset)),
    breaches: project.typedModules.flatMap((module) => knotInvariantBreaches(module)),
  };
}

const indent = (text: string, by: string): string =>
  text.split("\n").map((line) => line === "" ? line : by + line).join("\n");

/** One colour's spelling: the mark its calls take, the effect `outer` is handed, and its demands. */
interface Colour {
  readonly mark: string;
  readonly effects: readonly string[];
  readonly demands: readonly string[];
}

const COLOURS: readonly Colour[] = [
  {
    mark: "!",
    effects: ["save0", "noop"],
    demands: ["need(f)", "let k: () ->! Unit = f", "needP(f)", "let k: () -> Unit = f"],
  },
  { mark: "^", effects: ["oops0"], demands: ["needF(f)", "let k: () ->^ Unit = f"] },
  { mark: "~", effects: ["log0"], demands: ["let k: () ->~ Unit = f"] },
];

/**
 * The plan's late demand (#1342 §1.3): `r`, held by `ping`'s knot, runs the
 * enclosing `f`, so `f`'s colour is one the knot counts, and a demand on `f`
 * inside `ping` is recorded and compared at the close, where `outer`'s close
 * still owns `f`. Written after the knot, the same demand meets `f` directly.
 */
const late = (demand: string, mark: string, effect: string, place: "in" | "after"): string =>
  world +
  "let outer(f): Int =\n    fun\n        ping(n: Int): Int =\n" +
  "            let r = () =>\n" +
  `                let _ = if n > 0 then ping${mark}(n - 1) else 0\n` +
  `                f${mark}()\n                ()\n` +
  (place === "in" ? `            ${demand}\n` : "") +
  `            r${mark}()\n            0\n` +
  (place === "after" ? `    ${demand}\n` : "") +
  `    ping${mark}(2)\nexport let probe(): Int = outer${mark}(${effect})\n`;

const LATE = COLOURS.flatMap(({ mark, effects, demands }) =>
  demands.flatMap((demand) =>
    effects.flatMap((effect) =>
      ["", mark].map((spelt) => ({
        name: `late ${demand} ${spelt === "" ? "bare" : "marked"} ${effect}`,
        knot: late(demand, spelt, effect, "in"),
        after: late(demand, spelt, effect, "after"),
      }))
    )
  )
);

/**
 * A member's own untyped callback run by a held lambda, then demanded (the
 * plan's OWNCB): the colour is the member's callback's, compared where the
 * member's own close decides it. Its twin is the same member with no
 * recursion, so no knot.
 */
const ownCallback = (demand: string, mark: string, recursive: boolean): string =>
  world +
  "fun\n    a(cb, n: Int): Int =\n        let r = () =>\n" +
  `            let _ = if n > 0 then ${recursive ? `a${mark}(cb, n - 1)` : "0"} else 0\n` +
  `            cb${mark}()\n            ()\n        ${demand}\n        r${mark}()\n        0\n` +
  `export let probe(): Int = a${mark}(save0, 2)\n`;

const OWN_CALLBACK = ["let k: () ->! Unit = cb", "let k: () -> Unit = cb", "need(cb)", "needP(cb)"].flatMap((demand) =>
  ["", "!"].map((mark) => ({
    name: `own callback ${demand} ${mark === "" ? "bare" : "marked"}`,
    knot: ownCallback(demand, mark, true),
    twin: ownCallback(demand, mark, false),
  }))
);

/**
 * A value's shared colour (`let (run, _) = make1()`), run inside the knot by
 * a held lambda and by the member: the value's colour is its binding's to
 * decide, at module level or in an enclosing body.
 */
const valueColour = (where: "module" | "body", place: "before" | "after", mark: string): string => {
  const member = "ping(n: Int): Int =\n" +
    (place === "before" ? "    run!(save0)\n" : "") +
    `    let r = () =>\n        let _ = if n > 0 then ping!(n - 1) else 0\n        run!(noop)\n        ()\n` +
    (place === "after" ? "    run!(save0)\n" : "") +
    `    r${mark}()\n    0\n`;
  const make = "let ident(x: a): a = x\nlet make1() =\n    let run = ident((f) => f!())\n    (run, 1)\n";
  return where === "module"
    ? world + make + "let (run, _) = make1()\nfun\n" + indent(member, "    ") + `export let probe(): Int = ping${mark}(2)\n`
    : world + make + "let outer(x: Int): Int =\n    let (run, _) = make1()\n    fun\n" + indent(member, "        ") +
      `    ping${mark}(2)\nexport let probe(): Int = outer${mark}(1)\n`;
};

/** The nested-knot prelude of #1659's shapes, one effect of each colour. */
const nestedWorld = "module Main\n" +
  'extern from "./world.js"\n' +
  "    fun save(x: String) ->! Unit\n    fun tick() ->~ Unit\n    fun check(x: Int) ->^ Int\n" +
  'let save0() = save!("x")\n';

/** #1659's base shape and its relatives, `§` standing for every call mark the spelling decides. */
const NESTED: readonly (readonly [string, string])[] = [
  ["the lambda calls both knots", `fun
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
`],
  ["no lambda: the inner member calls both", `fun
    export ping(n: Int): Int =
        fun
            pong(k: Int): Int =
                let _ = if k > 0 then pong§(k - 1) else ping§(n - 1)
                save0!()
                0
        if n > 0 then pong§(n) else 0
export let probe(): Int = ping§(2)
`],
  ["the lambda calls the inner knot only", `fun
    export ping(n: Int): Int =
        fun
            pong(k: Int): Int =
                let r = () =>
                    let _ = if k > 0 then pong§(k - 1) else 0
                    save0!()
                    ()
                r!()
                0
        if n > 0 then pong§(n) else ping§(n - 1)
export let probe(): Int = ping§(2)
`],
  ["the effect is an enclosing function's captured callback", `let outer(f): Int =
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
`],
  ["three levels, the lambda calls the innermost and the outermost", `fun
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
                if k > 0 then pung§(k) else 0
        if n > 0 then pong§(n) else 0
export let probe(): Int = ping§(2)
`],
  ["the fail colour", `fun
    export ping(n: Int): Int =
        fun
            pong(k: Int): Int =
                let r = () =>
                    let _ = if k > 0 then pong§(k - 1) else ping§(n - 1)
                    let _ = check^(k)
                    ()
                r^()
                0
        if n > 0 then pong§(n) else 0
export let probe(): Int = ping§(2)
`],
  ["the world colour", `fun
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
`],
  ["an honor knot outside, a fun knot inside a member", `constraint Size<a> =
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
`],
];

/** The marks a nested shape's spelling writes, by the colour of its effect. */
const nestedMark = (body: string): string => body.includes("check^") ? "^" : body.includes("tick~") ? "~" : "!";

/** The Verdict Table's recorded-late rows (#1218), all WRONG and refused. */
const TABLE: readonly (readonly [string, string])[] = [
  ["row 89", `fun
    a(cb: () ->! Unit, n: Int): Unit =
        if n == 0 then cb!() else a(() => b(n), n - 1)
    b(n: Int): Unit = if n > 0 then a(save0, n - 1) else ()
export let user(): Unit = b(1)
`],
  ["row 90", `fun b(cb: () ->! Unit, n: Int): Unit =
    let h = () =>
        cb!()
        if n <= 0 then () else b(cb, n - 1)
    h()
    if n <= 0 then () else b(() => cb!(), n - 1)
    if n <= 0 then () else b(save0, n - 1)
export let user(): Unit = b(() => (), 2)
`],
  ["row 93", `fun
    a(n: Int): (() ->! Unit) -> Unit = (cb) => if n == 0 then cb!() else a(n - 1)(() => b(n))
    b(n: Int): Unit = if n > 0 then a(n - 1)(save0) else ()
export let user(): Unit = b(1)
`],
  ["row 93b", `fun
    a(n: Int): (() ->! Unit) -> Unit = (cb) =>
        let r = a(n - 1)
        if n == 0 then cb!() else r(() => b(n))
    b(n: Int): Unit = if n > 0 then a(n - 1)(save0) else ()
export let user(): Unit = b(1)
`],
];

/** Knots of other kinds: plain, written faces, ties, merges, a member handed before it lands. */
const OTHERS: readonly (readonly [string, string])[] = [
  ["two pure members", "fun\n    even(n: Int): Bool = if n == 0 then True else odd(n - 1)\n" +
    "    odd(n: Int): Bool = if n == 0 then False else even(n - 1)\nexport let probe(): Bool = even(4)\n"],
  ["two members, one impure, marked", "fun\n    ping(n: Int): Int =\n        save0!()\n        if n > 0 then pong!(n - 1) else 0\n" +
    "    pong(n: Int): Int = if n > 0 then ping!(n - 1) else 0\nexport let probe(): Int = ping!(2)\n"],
  ["two members, one impure, bare", "fun\n    ping(n: Int): Int =\n        save0!()\n        if n > 0 then pong(n - 1) else 0\n" +
    "    pong(n: Int): Int = if n > 0 then ping(n - 1) else 0\nexport let probe(): Int = ping(2)\n"],
  ["a member's written callback, handed on", "fun\n    each(n: Int, f: () ->! Unit): Unit =\n" +
    "        f!()\n        if n > 0 then each!(n - 1, f) else ()\nexport let probe(): Unit = each!(2, save0)\n"],
  ["a member's written `>->` result, its knot refused", "fun\n    ping(n: Int): (() ->! Unit) >-> Unit = (x) =>\n" +
    "        x!()\n        if n > 0 then pong!(n - 1) else ()\n    pong(n: Int): Unit =\n        let _ = ping(n - 1)\n" +
    '        save!("z")\nexport let probe(): Unit = ping(2)!(noop)\n'],
  ["a member's written `>->` result, applied in full", "fun\n    ping(n: Int): (() ->! Unit) >-> Unit = (x) =>\n" +
    "        x!()\n        if n > 0 then ping(n - 1)!(x) else ()\n" +
    "export let quiet(): Unit = ping(2)(noop)\nexport let loud(): Unit = ping(2)!(save0)\n"],
  ["a held lambda's written `->` face, demand after", "let outer(f): Int =\n    fun\n        ping(n: Int): Int =\n" +
    "            let r: () -> Unit = () =>\n                let _ = if n > 0 then ping!(n - 1) else 0\n" +
    "                f!()\n                ()\n            let k: () ->! Unit = f\n            0\n    ping!(2)\n" +
    "export let probe(): Int = outer!(save0)\n"],
  ["a held lambda's written `->!` face, demand after", "let outer(f): Int =\n    fun\n        ping(n: Int): Int =\n" +
    "            let r: () ->! Unit = () =>\n                let _ = if n > 0 then ping!(n - 1) else 0\n" +
    "                f!()\n                ()\n            let k: () ->! Unit = f\n            0\n    ping!(2)\n" +
    "export let probe(): Int = outer!(save0)\n"],
  ...["!", ""].flatMap((mark) => ["let k: () ->! Unit = f", "let k: () -> Unit = f"].map((demand) =>
    [
      `a tie of \`cb\` and \`f\` beside ${demand}, ${mark === "" ? "bare" : "marked"}`,
      "let outer(f): Int =\n    fun\n        ping(n: Int): Int =\n            let r = () =>\n" +
      `                let _ = if n > 0 then ping${mark}(n - 1) else 0\n                f${mark}()\n                ()\n` +
      `            ${demand}\n            let q = (cb, c: Bool) =>\n                let h = if c then cb else f\n` +
      `                h${mark}()\n                r${mark}()\n                ()\n            q${mark}(noop, True)\n            0\n` +
      `    ping${mark}(2)\nexport let probe(): Int = outer${mark}(save0)\n`,
    ] as const
  )),
  ...["!", ""].map((mark) =>
    [
      `a merge of \`cb\`, \`r\` and \`f\`, the demand first, ${mark === "" ? "bare" : "marked"}`,
      "let outer(f): Int =\n    fun\n        ping(n: Int): Int =\n            let k: () ->! Unit = f\n" +
      `            let r = () =>\n                let _ = if n > 0 then ping${mark}(n - 1) else 0\n                ()\n` +
      "            let q = (cb, c: Bool) =>\n                let h = if c then cb else (if c then r else f)\n" +
      `                h${mark}()\n                ()\n            q${mark}(noop, True)\n            0\n` +
      `    ping${mark}(2)\nexport let probe(): Int = outer${mark}(save0)\n`,
    ] as const
  ),
  ...[["need2", "pure"], ["need2", "impure"], ["need2P", "pure"], ["need2P", "impure"]].flatMap(([need, b]) =>
    ["a", "b"].map((first) => {
      const a = `    a(n: Int): Int =\n        ${need}(b)\n        0\n`;
      const bBody = `    b(n) =\n        let _ = if n > 100 then a(n) else 0\n${b === "impure" ? '        save!("x")\n' : ""}        n\n`;
      return [
        `an unlanded sibling handed to ${need}, ${b}, ${first} first`,
        "let need2(g: (Int) ->! Int): Unit = ()\nlet need2P(g: (Int) -> Int): Unit = ()\nfun\n" +
        (first === "a" ? a + bBody : bBody + a) + "export let probe(): Int = a(1)\n",
      ] as const;
    })
  ),
];

/**
 * Honor knots whose held bodies record a demand (Constraints §4.8, Effects
 * §13.3): the meeting is compared after the honor knot's close settles every
 * wait, and where a `fun` knot sits inside a member, after that knot's.
 */
const HONOR: readonly (readonly [string, string])[] = [
  ["honor: a held lambda runs the wait, a pure demand on it", `constraint Size<a> =
    size(x: a) ->! Int
export union T = Leaf | Node(T)
honor Size<T> =
    size(t) = match t with
        Leaf => 0
        Node(u) =>
            let r = () => u.size()
            let k: () -> Int = r
            r()
export let probe(): Int = size(Node(Leaf))
`],
  ["honor: a held lambda runs the wait and `save`, a pure demand on it", `constraint Size<a> =
    size(x: a) ->! Int
export union T = Leaf | Node(T)
honor Size<T> =
    size(t) = match t with
        Leaf => 0
        Node(u) =>
            let r = () =>
                save0!()
                u.size!()
            let k: () -> Int = r
            r!()
export let probe(): Int = size!(Node(Leaf))
`],
  ["honor: a contract callback and the wait run by a held lambda, a pure demand on it", `constraint Each<a> =
    each(x: a, f: () ->! Unit) ->! Unit
export union T = Leaf | Node(T)
honor Each<T> =
    each(t, f) = match t with
        Leaf => f!()
        Node(u) =>
            let r = () =>
                u.each!(f)
                f!()
            let k: () -> Unit = r
            r!()
export let probe(): Unit = each!(Node(Leaf), noop)
`],
  ["honor: an untyped lambda parameter beside the wait, a pure demand on it", `constraint Size<a> =
    size(x: a) ->! Int
export union T = Leaf | Node(T)
honor Size<T> =
    size(t) = match t with
        Leaf => 0
        Node(u) =>
            let q = (cb) =>
                let _ = u.size!()
                cb!()
            let k: (() -> Int) -> Int = q
            q!(() => 1)
export let probe(): Int = size!(Node(Leaf))
`],
  ["honor: a `fun` knot inside a member, a pure demand on its lambda", `constraint Size<a> =
    size(x: a) ->! Int
export union T = Leaf | Node(T)
honor Size<T> =
    size(t) = match t with
        Leaf => 0
        Node(u) =>
            fun
                pong(k: Int): Int =
                    let r = () =>
                        let _ = if k > 0 then pong(k - 1) else u.size()
                        ()
                    let d: () -> Unit = r
                    r()
                    0
            pong(1)
export let probe(): Int = size(Node(Leaf))
`],
  ["honor: a `fun` knot inside a member, an impure lambda under a pure demand", `constraint Size<a> =
    size(x: a) ->! Int
export union T = Leaf | Node(T)
honor Size<T> =
    size(t) = match t with
        Leaf => 0
        Node(u) =>
            fun
                pong(k: Int): Int =
                    let r = () =>
                        let _ = if k > 0 then pong!(k - 1) else u.size!()
                        save0!()
                    let d: () -> Unit = r
                    r!()
                    0
            pong!(1)
export let probe(): Int = size!(Node(Leaf))
`],
];

/** Every program of the corpus, by name. */
const CORPUS: readonly (readonly [string, string])[] = [
  ...LATE.flatMap(({ name, knot, after }) => [[name, knot], [`${name}, after the knot`, after]] as const),
  ...OWN_CALLBACK.flatMap(({ name, knot, twin }) => [[name, knot], [`${name}, no recursion`, twin]] as const),
  ...(["module", "body"] as const).flatMap((where) =>
    (["before", "after"] as const).flatMap((place) =>
      ["", "!"].map((mark) =>
        [`a value's colour, ${where}, ${place}, ${mark === "" ? "bare" : "marked"}`, valueColour(where, place, mark)] as const
      )
    )
  ),
  ...NESTED.flatMap(([name, body]) =>
    ["", nestedMark(body)].map((mark) =>
      [`nested: ${name}, ${mark === "" ? "bare" : "marked"}`, nestedWorld + body.replaceAll("§", mark)] as const
    )
  ),
  ...TABLE.map(([name, body]) => [name, world + body] as const),
  ...OTHERS.map(([name, body]) => [name, world + body] as const),
  ...HONOR.map(([name, body]) => [name, world + body] as const),
];

/** Each program's reports today, by the text at their primary spans: none where it compiles. */
const PINS: Readonly<Record<string, readonly string[]>> = {
  "late need(f) bare save0": ["save0"],
  "late need(f) bare save0, after the knot": ["save0"],
  "late need(f) marked save0": [],
  "late need(f) marked save0, after the knot": [],
  "late need(f) bare noop": [],
  "late need(f) bare noop, after the knot": [],
  "late need(f) marked noop": ["!"],
  "late need(f) marked noop, after the knot": ["!"],
  "late let k: () ->! Unit = f bare save0": ["ping(n - 1)", "f()", "r()", "ping(2)", "outer(save0)"],
  "late let k: () ->! Unit = f bare save0, after the knot": ["ping(n - 1)", "f()", "r()", "ping(2)", "outer(save0)"],
  "late let k: () ->! Unit = f marked save0": [],
  "late let k: () ->! Unit = f marked save0, after the knot": [],
  "late let k: () ->! Unit = f bare noop": ["ping(n - 1)", "f()", "r()", "ping(2)", "outer(noop)"],
  "late let k: () ->! Unit = f bare noop, after the knot": ["ping(n - 1)", "f()", "r()", "ping(2)", "outer(noop)"],
  "late let k: () ->! Unit = f marked noop": [],
  "late let k: () ->! Unit = f marked noop, after the knot": [],
  "late needP(f) bare save0": ["save0"],
  "late needP(f) bare save0, after the knot": ["save0"],
  "late needP(f) marked save0": ["!", "!"],
  "late needP(f) marked save0, after the knot": ["!", "!"],
  "late needP(f) bare noop": [],
  "late needP(f) bare noop, after the knot": [],
  "late needP(f) marked noop": ["!", "!"],
  "late needP(f) marked noop, after the knot": ["!", "!"],
  "late let k: () -> Unit = f bare save0": ["save0"],
  "late let k: () -> Unit = f bare save0, after the knot": ["save0"],
  "late let k: () -> Unit = f marked save0": ["!", "!"],
  "late let k: () -> Unit = f marked save0, after the knot": ["!", "!"],
  "late let k: () -> Unit = f bare noop": [],
  "late let k: () -> Unit = f bare noop, after the knot": [],
  "late let k: () -> Unit = f marked noop": ["!", "!"],
  "late let k: () -> Unit = f marked noop, after the knot": ["!", "!"],
  "late needF(f) bare oops0": ["oops0"],
  "late needF(f) bare oops0, after the knot": ["oops0"],
  "late needF(f) marked oops0": [],
  "late needF(f) marked oops0, after the knot": [],
  "late let k: () ->^ Unit = f bare oops0": ["ping(n - 1)", "f()", "r()", "ping(2)", "outer(oops0)"],
  "late let k: () ->^ Unit = f bare oops0, after the knot": ["ping(n - 1)", "f()", "r()", "ping(2)", "outer(oops0)"],
  "late let k: () ->^ Unit = f marked oops0": [],
  "late let k: () ->^ Unit = f marked oops0, after the knot": [],
  "late let k: () ->~ Unit = f bare log0": ["ping(n - 1)", "f()", "r()", "ping(2)", "outer(log0)"],
  "late let k: () ->~ Unit = f bare log0, after the knot": ["ping(n - 1)", "f()", "r()", "ping(2)", "outer(log0)"],
  "late let k: () ->~ Unit = f marked log0": [],
  "late let k: () ->~ Unit = f marked log0, after the knot": [],
  "own callback let k: () ->! Unit = cb bare": ["() ->! Unit", "save0"],
  "own callback let k: () ->! Unit = cb bare, no recursion": ["cb()", "r()", "a(save0, 2)"],
  "own callback let k: () ->! Unit = cb marked": [],
  "own callback let k: () ->! Unit = cb marked, no recursion": [],
  "own callback let k: () -> Unit = cb bare": ["save0"],
  "own callback let k: () -> Unit = cb bare, no recursion": ["save0"],
  "own callback let k: () -> Unit = cb marked": ["!", "save0"],
  "own callback let k: () -> Unit = cb marked, no recursion": ["!", "!"],
  "own callback need(cb) bare": ["save0"],
  "own callback need(cb) bare, no recursion": ["save0"],
  "own callback need(cb) marked": [],
  "own callback need(cb) marked, no recursion": [],
  "own callback needP(cb) bare": ["save0"],
  "own callback needP(cb) bare, no recursion": ["save0"],
  "own callback needP(cb) marked": ["!", "save0"],
  "own callback needP(cb) marked, no recursion": ["!", "!"],
  "a value's colour, module, before, bare": ["r()", "ping(2)"],
  "a value's colour, module, before, marked": [],
  "a value's colour, module, after, bare": ["r()", "ping(2)"],
  "a value's colour, module, after, marked": [],
  "a value's colour, body, before, bare": ["r()", "ping(2)", "outer(1)"],
  "a value's colour, body, before, marked": [],
  "a value's colour, body, after, bare": ["r()", "ping(2)", "outer(1)"],
  "a value's colour, body, after, marked": [],
  "nested: the lambda calls both knots, bare": ["pong(k - 1)", "ping(n - 1)", "pong(n)", "ping(2)"],
  "nested: the lambda calls both knots, marked": [],
  "nested: no lambda: the inner member calls both, bare": ["pong(k - 1)", "ping(n - 1)", "pong(n)", "ping(2)"],
  "nested: no lambda: the inner member calls both, marked": [],
  "nested: the lambda calls the inner knot only, bare": ["pong(k - 1)", "pong(n)", "ping(n - 1)", "ping(2)"],
  "nested: the lambda calls the inner knot only, marked": [],
  "nested: the effect is an enclosing function's captured callback, bare": ["!"],
  "nested: the effect is an enclosing function's captured callback, marked": [],
  "nested: three levels, the lambda calls the innermost and the outermost, bare":
    ["pung(j - 1)", "ping(n - 1)", "pung(k)", "pong(n)", "ping(2)"],
  "nested: three levels, the lambda calls the innermost and the outermost, marked": [],
  "nested: the fail colour, bare": ["pong(k - 1)", "ping(n - 1)", "pong(n)", "ping(2)"],
  "nested: the fail colour, marked": [],
  "nested: the world colour, bare": ["pong(k - 1)", "ping(n - 1)", "pong(n)", "ping(2)"],
  "nested: the world colour, marked": [],
  "nested: an honor knot outside, a fun knot inside a member, bare":
    ["pong(k - 1)", "u.size()", "pong(1)", "size(Node(Leaf))"],
  "nested: an honor knot outside, a fun knot inside a member, marked": [],
  "row 89": ["() => b(n)", "save0"],
  "row 90": ["() => cb!()", "save0"],
  "row 93": ["() => b(n)", "save0"],
  "row 93b": ["a(n - 1)", "save0"],
  "two pure members": [],
  "two members, one impure, marked": [],
  "two members, one impure, bare": ["pong(n - 1)", "ping(n - 1)", "ping(2)"],
  "a member's written callback, handed on": [],
  "a member's written `>->` result, its knot refused": ["ping(n - 1)"],
  "a member's written `>->` result, applied in full": [],
  "a held lambda's written `->` face, demand after": ["!", "!", "() ->! Unit"],
  "a held lambda's written `->!` face, demand after": ["!"],
  "a tie of `cb` and `f` beside let k: () ->! Unit = f, marked": [],
  "a tie of `cb` and `f` beside let k: () -> Unit = f, marked": ["!", "!"],
  "a tie of `cb` and `f` beside let k: () ->! Unit = f, bare":
    ["ping(n - 1)", "f()", "h()", "r()", "q(noop, True)", "ping(2)", "outer(save0)"],
  "a tie of `cb` and `f` beside let k: () -> Unit = f, bare": ["save0"],
  "a merge of `cb`, `r` and `f`, the demand first, marked": [],
  "a merge of `cb`, `r` and `f`, the demand first, bare":
    ["ping(n - 1)", "h()", "q(noop, True)", "ping(2)", "outer(save0)"],
  "an unlanded sibling handed to need2, pure, a first": [],
  "an unlanded sibling handed to need2, pure, b first": [],
  "an unlanded sibling handed to need2, impure, a first": [],
  "an unlanded sibling handed to need2, impure, b first": [],
  "an unlanded sibling handed to need2P, pure, a first": [],
  "an unlanded sibling handed to need2P, pure, b first": [],
  "an unlanded sibling handed to need2P, impure, a first": ["b"],
  "an unlanded sibling handed to need2P, impure, b first": ["b"],
  "honor: a held lambda runs the wait, a pure demand on it": [],
  "honor: a held lambda runs the wait and `save`, a pure demand on it": ["() -> Int"],
  "honor: a contract callback and the wait run by a held lambda, a pure demand on it": ["!", "() -> Unit"],
  "honor: an untyped lambda parameter beside the wait, a pure demand on it": ["!"],
  "honor: a `fun` knot inside a member, a pure demand on its lambda": [],
  "honor: a `fun` knot inside a member, an impure lambda under a pure demand": ["() -> Unit"],
};

describe("Effects §3.4: a knot's recorded demand is compared after the defaulting (#1342)", () => {
  it("leaves the knot invariants unbroken over the whole corpus, every verdict as pinned", () => {
    expect(CORPUS.length).toBeGreaterThanOrEqual(60);
    expect(new Set(CORPUS.map(([name]) => name)).size).toBe(CORPUS.length);
    for (const [name, text] of CORPUS) {
      const { reports, breaches } = verdict(text);
      expect([name, breaches]).toEqual([name, []]);
      expect([name, reports]).toEqual([name, PINS[name]]);
    }
  });

  it("accepts a demand written inside the knot exactly where it accepts the same demand written after the knot", () => {
    for (const { name, knot, after } of LATE) {
      expect([name, verdict(knot).reports.length === 0]).toEqual([name, verdict(after).reports.length === 0]);
    }
  });

  it("accepts a member's own callback's demand exactly where its twin with no recursion accepts it", () => {
    for (const { name, knot, twin } of OWN_CALLBACK) {
      expect([name, verdict(knot).reports.length === 0]).toEqual([name, verdict(twin).reports.length === 0]);
    }
  });
});
