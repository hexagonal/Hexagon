# Hexagon Spec: Source Maps

**Status:** Decided 2026-12-03 by the repository owner, in the plan for breakpoints. Breakpoints are set and stepped by the debuggers that already exist, VS Code's, Node's and a browser's developer tools, which read a source map the compiler writes. Every build writes one, there is one stop for each item a block runs (§2), stepping passes over the standard library's code unless asked to enter it (§6), and no breakpoint is written in source. Implementation: #1671 (SPEC-ONLY).
**Scope:** What a source map written by the compiler promises: when it is written, in what form, and how it names its sources (§1); which places in the source are stops (§2); what it changes in the emitted JavaScript (§3); how it maps a function emitted in several editions (§4); and how stepping treats the standard library's code (§6). What a debugger makes of a map (§5) is informative. §7 holds the rejected alternatives.
**Not in scope:** Any language rule: a map adds nothing to Hexagon and changes nothing a program means. How the compiler finds the places it maps, which is the implementation's (#1671). How a value looks when a debugger pauses (§6).
**Companions:** Modules §1 and §11 (where a source file's name appears in the output), Exceptions §8.7 (how a source is named), FFI Part 8 §8.1 (what identifies a specialization), Node Compiler Alpha §4 (what a build writes).

---

## 1. The map

- **Every build writes a map for each module it emits from Hexagon source.** `hexc build` writes it beside the module's file and names it after that file: `Render/Geometry.js.map` beside `Render/Geometry.js`. A host that runs the modules it compiles without writing files, as the playground does, attaches each module's map to the module instead (§3). A module the compiler writes with no Hexagon source behind it, such as the program's runtime module `hex.js` (FFI Part 1 §8.3), has no map. There is one build, and it always writes the maps (§7).
- **The standard format.** A map is a source map as ECMA-426 defines it, and it uses nothing outside that format, so a debugger that reads source maps reads Hexagon's without knowing Hexagon.
- **How it names its sources.** A source file of the project is named by its path from the map's own directory, so a debugger opens the file itself. Any other source is named by a URL that no debugger reads as a file, `hex:///` followed by the name Exceptions §8.7 gives it, and the map carries its text: a file of another package, the standard library's included, under its package's name (`hex:///Hex/Vector.hex`, `hex:///Acme/src/Geometry.hex`), so it reads the same wherever the package is installed, and a source a host compiles with no file, as the playground does, under the name the host gives it (`hex:///main.hex`). A map never holds an absolute path.

## 2. Stops

A **stop** is a place in the source where a debugger may pause, before what is written there runs. For each stop, the map maps the place where its code begins in the JavaScript to the place where its text begins in the source: the first character of the item, or of the body.

**The rule.** A stop stands at each item a block runs, and at each body the program enters apart from the item it stands in: a body that runs later than that item, more than once, or only on a condition. A **body** is what a head opens: a block, or the one expression written in its place on the head's line (Lexer & Layout §1, §2.1).

- **Items.** A block's items are its bindings and its expressions (Statements §2, §3), whatever their form: a `let` or a `var`, an assignment, a loop, a conditional, a `match`, a `try`, a call made for its effect, the block's final expression. The module's own block runs its `let` items and its `Unit` items (Modules §8.2), and they are stops too.
- **Bodies entered apart from their item.** A function's body, whether a lambda's, a `let`'s or `fun`'s with parameters, or a member's of a `constraint`, an `honor` or a `pattern`; the body of each arm of a `match` or a `catch`; each branch of a conditional; and a loop's body. A body written as one expression is one stop. A body that is a block is entered at its first item's stop.
- **A body that runs as part of the item it stands in has no stop of its own.** A binding's or an assignment's value, and the body of `try`, `attempt`, `assume` or `assert`, run when the item they stand in runs, and that item's stop is theirs. Where such a body is a block of one item, that item is the body (Lexer & Layout §2.1), not a second stop; where it is a block of several, each of its items is a stop, as every item a block runs is.
- **What is not a body has no stop of its own**: a loop's condition, an arm's guard, an operand of `and` or `or`, a call's arguments. Each runs as part of the item or the arm that holds it.
- **An item that runs nothing is not a stop.** A binding that defines a function, a `fun` or a `let` whose value is a lambda however it is written, a match function included, evaluates nothing (Functions §3.1, §3.2, §7.1): the stops that run are its body's, each time the function is called. The declarations in a module's block, of types, constraints, instances, patterns, exceptions, foreign bindings and imports, run nothing either.

The map maps these stops and nothing finer: no call inside an item, and no step of a pipe, has a stop of its own (§6), though a lambda written inside an item has its body's. In these examples, the comments say where the stops stand:

```hexagon
let total(orders: Vector(Order)): Int = -- no stop: it defines a function
    var sum = 0 -- a stop
    for order in orders do -- a stop
        sum := sum + order.amount -- a stop, at each turn of the loop
    sum -- a stop

let describe(shape: Shape): String =
    match shape with -- a stop
        Circle(radius) => "a circle of radius ${radius}" -- a stop, at the arm's body
        Square(side) => "a square of side ${side}" -- a stop, at the arm's body
```

## 3. The JavaScript

**A map changes one line of a module's JavaScript, its last.** Each module with a map ends with the format's link to it, `//# sourceMappingURL=Geometry.js.map`, naming the map beside it. Every other character is what the emission rules write, unchanged by the map, so the JavaScript reads as it would with no map at all. A host that runs modules without files, as the playground does, writes the map itself into that last line, as a `data:` URL, the format's other form of the link. The examples of emitted JavaScript elsewhere in this corpus show the code a module holds and leave this line out.

## 4. A function in several editions

**Every edition of a declaration maps to the declaration.** Where the compiler writes one declaration's code more than once, as its generic edition, its specializations and its copies (FFI Part 8 §3, §4, §8.3), each edition's stops are the declaration's stops, mapped to the same places in the one source. The map lets a debugger find every place in the JavaScript that maps to a line, so a breakpoint there can stop in whichever edition runs. Code the compiler writes in place of a call, such as an operation it writes inline, carries out that call, and belongs to the stop of the item the call stands in.

FFI Part 8 §8.1 item 7 divides what identifies a specialization: its source map maps its code to the declaration it comes from, by the rule above, and its generated documentation names that declaration and its fundamental type tuple. A type is no place in the source, and a map carries none.

## 5. What a debugger makes of the map (informative)

- **A debugger pauses only where its engine can.** V8, the engine of Node and Chrome, pauses at the start of a JavaScript statement, at a call and at a return, an arrow function's body being its return, and nowhere else inside an expression. Nearly every stop's code begins at one of those, so the debugger pauses there. The exception is a conditional with a value whose branches are single expressions, which is emitted as JavaScript's `c ? a : b` (Operators §11.4): a branch there that makes no call has nowhere to pause, so `let size = if large then 10 else 1` pauses at the `let` and runs either branch without pausing. A branch that makes a call pauses at that call.
- **A loop's stop comes round at each turn.** The engine pauses at a loop's test before each turn, and the test's code follows the loop's stop on the same JavaScript line, so it falls under that stop's mapping and stepping returns to the loop's line at each turn.
- **Code that no item wrote has no place in the map**: the runtime's helpers, the names a pattern binds as an arm begins, and a module's imports and exports. §6 says how stepping treats the helpers.

## 6. The standard library, and what is left open

- **The standard library.** In the editor, stepping into a call passes over the standard library's code and lands in the program's own, unless the editor's setting Step into library code is on; it starts off. Stepping always passes over the runtime's helpers, which have no Hexagon source. The library's modules have maps as every module does (§1). Whether the maps mark the library's sources as ones to pass over, with the format's `ignoreList`, or the editor's launch lists them, is chosen with the editor's work (#1671), and with it how a browser's developer tools treat the library in a Playground program.
- **Running a program** stays `node` on the emitted root (Node Compiler Alpha §4). A `hexc` command that runs a program is a plan of its own.
- **Not settled here:**
  - **A dependency's code:** whether stepping passes over another package's code as it does the standard library's.
  - **How a value looks** when a debugger pauses: `Some(3)` shows as the JavaScript object that represents it.
  - **Stops inside an item**, at each call and at each step of a pipe (#1670). A debugger reaches a pipe's steps last step first, since JavaScript pauses at the last step's call before it evaluates the steps before it, so these wait until that order is understood.
  - **Places in a printed report:** Node started with `--enable-source-maps` prints a stack trace's places as `.hex` places, and whether a fault's report does is a question for reports.

## 7. Rejected alternatives (do not re-litigate)

- **A separate debug build that writes the maps**, beside a release build that writes none, as Rust's build profiles divide debugging information. Every build writes the maps, as Go's toolchain writes debugging information into every program it builds, so a program can always be debugged as it was built.
- **Maps only when asked**, as TypeScript writes them only under `sourceMap` or `inlineSourceMap`, and OCaml writes its debugging information only under `-g`. What writing them always costs is a side file and one line for each module (§3).
- **A map by lines**, a place for each line rather than for each stop. A line of JavaScript or of Hexagon can hold several stops, and the stops inside a function's body or a `match`'s arms need places of their own, so a map by lines loses stops §2 requires.
- **Stepping inside the Playground page**, a debugger of the page's own. The browser's developer tools debug a Playground program from its maps (§1, §3), and a debugger of the page's own would be one more for Hexagon to build and keep.
- **A breakpoint written in source**, as JavaScript's `debugger` statement. A breakpoint belongs to the editor and the session that sets it, and a program's text says what the program does. OCaml, Haskell and Elm have none in the language.
