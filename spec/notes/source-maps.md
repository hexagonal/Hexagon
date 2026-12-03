# Source maps

**Status:** Decided 2026-12-03 by the repository owner, in the plan for breakpoints. Breakpoints are set and stepped by the debuggers that already exist, VS Code's, Node's and a browser's developer tools, which read a source map the compiler writes. Every build writes one, there is one stop for each statement (§2), and no breakpoint is written in source. Implementation: #1671 (SPEC-ONLY).
**Scope:** What a source map written by the compiler promises: when it is written and in what form (§1), which places in the source are stops (§2), what it changes in the emitted JavaScript (§3), and how it maps a function emitted in several editions (§4). What a debugger makes of it (§5) is informative. §6 says what this note leaves open, §7 holds its rejected alternatives, and §8 its edit notes.
**Not in scope:** Any language rule: a map adds nothing to Hexagon and changes nothing a program means. How the compiler finds the places it maps is the implementation's (#1671).

---

## 1. The map

- **Every build writes a map for each module it emits.** `hexc build` writes `Name.js.map` beside each `Name.js`. A host that runs the modules it compiles without writing files, as the playground does, attaches each module's map to the module instead (§3). There is one build, and it always writes the maps (§7).
- **The standard format.** A map is a source map as ECMA-426 defines it, and it uses nothing outside that format, so a debugger that reads source maps reads Hexagon's without knowing Hexagon.
- **The same wherever it is built.** A map names each Hexagon file it maps by its path from the map's own directory, never from the machine's own directories, so two builds of one program write the same maps wherever they run, as a failed `assert` reports the same place wherever its program was built (Exceptions §8.7). A source a host compiles with no file, as the playground does, is named as the host names it (Exceptions §8.7), and the map carries its text.

## 2. Stops

A **stop** is a place in the source where a debugger may pause, before what is written there runs. For each stop, the map maps the place where its code begins in the JavaScript to the place where its text begins in the source: the first character of the item, or of the body.

**The rule.** A stop stands at each item a block runs, and at each body the program enters apart from the item that holds it: a body that runs later than its item, more than once, or only on a condition.

- **Items.** A block's items are its bindings and its expressions (Statements §2, §3): each `let` and `var`, each assignment, each loop, each `match`, each call made for its effect, and the block's final expression. The module's own block runs its `let` items and its `Unit` items (Modules §8.2), and they are stops too.
- **Bodies entered apart from their item.** A function's body, whether a lambda's, a `let`'s or `fun`'s with parameters, or a member's of a `constraint`, an `honor` or a `pattern`; the body of each arm of a `match` or a `catch`; each branch of a conditional; and a loop's body. A body written as one expression is one stop. A body that is a block is entered at its first item's stop.
- **A body that runs as part of its item has no stop of its own.** A binding's or an assignment's value, and the body of `try`, `attempt`, `assume` or `assert`, run when their item does, and the item's stop is theirs. Where such a body is a block of one item, that item is the body (Lexer & Layout §2.1), not a second stop; where it is a block of several, each of its items is a stop, as every item a block runs is.
- **An item that runs nothing is not a stop.** A binding that defines a function, a `fun` or a `let` whose value is a lambda in either spelling, evaluates nothing (Functions §3.1, §3.2, §7.1): the stops that run are its body's, each time the function is called. The declarations in a module's block, of types, constraints, instances, patterns, exceptions, foreign bindings and imports, run nothing either.

The map maps the stops and nothing finer: no call inside an item, and no step of a pipe, has a stop of its own (§6), though a lambda written inside an item has its body's. In these examples, the comments say where the stops stand:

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

**A map changes one line of a module's JavaScript, its last.** Each emitted module ends with the format's link to its map, `//# sourceMappingURL=Name.js.map`. Every other character is what the emission rules write (Functions §9): the map is written beside the module and changes nothing else in it, so the JavaScript reads as it would with no map at all. A host that runs modules without files, as the playground does, writes the map itself into that last line, as a `data:` URL, the format's other form of the link. The examples of emitted JavaScript elsewhere in this corpus show the code a module holds and leave this line out.

## 4. A function in several editions

**Every edition of a declaration maps to the declaration.** Where the compiler writes one declaration's code more than once, as its generic edition, its specializations and its copies (FFI Part 8 §3, §4, §8.3), each edition's stops are the declaration's stops, mapped to the same places in the one source. The map lets a debugger find every place in the JavaScript that maps to a line, so a breakpoint there can stop in whichever edition runs. Code the compiler writes in place of a call, such as an operation it writes inline, carries out that call, and belongs to the stop of the item the call stands in.

FFI Part 8 §8.1 item 7 asks source maps and generated documentation to identify each specialization's originating declaration and its fundamental type tuple. The map identifies the declaration, by the rule above. A type is no place in the source, and a map carries none; a specialization's emitted name is its FFI Part 8 §6 name, which spells its type tuple.

## 5. What a debugger makes of the map (informative)

- **A debugger pauses only where its engine can.** V8, the engine of Node and Chrome, pauses at the start of a JavaScript statement, at a call and at a return, an arrow function's body being its return, and nowhere else inside an expression. Nearly every stop's code begins at one of those, so the debugger pauses there. The exception is a conditional with a value whose branches are single expressions, which is emitted as JavaScript's `c ? a : b` (Operators §11.4): a branch there that makes no call has nowhere to pause, so `let size = if large then 10 else 1` pauses at the `let` and runs either branch without pausing. A branch that makes a call pauses at that call.
- **Code that no item wrote has no stop**: the runtime's helpers, the names a pattern binds as an arm begins, and a module's imports and exports. A debugger that steps by the map passes over it.

## 6. Not settled here

- **Running a program:** whether `hexc` gains a command that runs one, or running stays `node` on the emitted root (Node Compiler Alpha §4).
- **The standard library and the runtime:** whether stepping enters the standard library's `.hex` files or passes over them, and whether the runtime's helpers are hidden from stepping.
- **How a value looks** when a debugger pauses: `Some(3)` shows as the JavaScript object that represents it.
- **Stops inside an item**, at each call and at each step of a pipe (#1670). A debugger reaches a pipe's steps last step first, since JavaScript pauses at the last step's call before it evaluates the steps before it, so these wait until that order is understood.
- **Places in a printed report:** Node started with `--enable-source-maps` prints a stack trace's places as `.hex` places, and whether a fault's report does is a question for reports.

## 7. Rejected alternatives (do not re-litigate)

- **A separate debug build**, beside a release build, that writes the maps or emits for debugging, as Rust's and Swift's build profiles and OCaml's `-g` divide the two. Hexagon has one emission and nothing a release build would switch off: it has no optimization levels, and `assert` runs in every build (Exceptions §8.7). One build that always carries its debugging information is Go's way, and Hexagon's.
- **Maps only when asked**, as TypeScript writes them only under `sourceMap`. A program built without them cannot be debugged as it was built, and what writing them always costs is a side file and one line for each module (§3).
- **A map built from the emitter's lines**, one place for each line the emitter returns. The emitter joins a body's lines into one before it returns them, so the stops inside a function's body and a `match`'s arms are lost, 586 of 991 in a measured program of 26 modules, and keeping them would mean carrying places through every join. A stop's place is recorded where its code is written.
- **Stepping inside the Playground page**, a debugger of the page's own. The browser's developer tools debug a Playground program from its maps (§1, §3), and a debugger of the page's own would be one more for Hexagon to build and keep.
- **A breakpoint written in source**, as JavaScript's `debugger` statement. A breakpoint belongs to the editor and the session that sets it, and a program's text says what the program does. No ML colleague has one in its language.

## 8. Edit notes (applied with the implementation, #1671)

- **Node Compiler Alpha §4:** source maps leave the deferred list, and the build's output is the JavaScript graph, its maps and the applicable `.d.ts` files. Until it is applied, this note governs the point (the corpus index, `README.md`, authority rule 4).
