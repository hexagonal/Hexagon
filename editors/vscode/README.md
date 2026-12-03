# Hexagon for VS Code

Language support for `.hex` files: a TextMate grammar for colour, and a language
client for everything the compiler knows.

Those two halves answer different questions and never consult each other. The
grammar in [`syntaxes/hexagon.tmLanguage.json`](syntaxes/hexagon.tmLanguage.json)
paints tokens from `spec/lexer.md` alone, with no idea what any name means; it is
why an unsaved, unparseable file still has colour. The language client starts
`hexagon-language-server` (`language-server/`) and shows what the compiler
resolved, typed, and rejected. Most of this README is about the grammar, because
the grammar is where the decisions are; the client is thin on purpose.

**Playground reads this same file** (`playground/src/monaco-textmate.ts`), so it is
not the extension's private grammar: it is the one Hexagon grammar, and a rule
changed here changes both editors. Playground used to carry a second, hand-written
Monarch tokenizer, which drifted (#145) until it was deleted for #161, and a TextMate
injection for its own `module` / `end module` notation, which #829 made `.hex` syntax
(`spec/modules.md` §2.1) and which is therefore painted here now. Playground loads no
grammar of its own.

## The language client

`src/extension.ts` holds no knowledge of Hexagon. It starts the language server
as a child process over stdio, hands it the workspace, and lets
`vscode-languageclient` route requests — so diagnostics, hover,
go-to-definition and find-references all come from the compiler, and a feature
added to the server appears here with no change to the extension.

One request needs the extension's help, because the protocol has no place for
what it carries: a hover whose pointer is inside a selection. There the
extension sends the selection where the request has a position
(`src/hover-selection.ts`), as rust-analyzer's does, once the server announces
`experimental.hoverRange`, and the hover answers with the type of the
expression the selection names. The selection is the active editor's, because
a hover names a document and a position, never a pane: a selection left in
another pane is not sent, but with one file open in two panes, a pointer in the
other pane inside the range the active one has selected sends that selection.

`npm run build` produces three bundles in `dist/`: `extension.cjs`;
`server.cjs`, which is the language server and the compiler it embeds; and
`builder.cjs`, the CLI's build, for debugging. The
extension ships its own copy of the server rather than resolving one from the
machine, so the version that answers is always the version that was tested with
this grammar.

A project describes itself in `hexagon.json` at the workspace root — its package
identity, dependencies, and which files are not part of the project. That is
editor-agnostic and lives with the code; see `language-server/README.md`. The
settings below are about *this editor* rather than the language, which is why
none of them describes the project:

| Setting | Purpose |
| :--- | :--- |
| `hexagon.languageServer.enabled` | Turn the server off to keep highlighting alone. |
| `hexagon.languageServer.path` | Run a different server build — for developing the server itself, where reinstalling the extension each iteration is the whole cost. |
| `hexagon.languageServer.trustedStandardLibraryProjects` | Explicitly allow listed absolute project roots to develop the standard library. Defaults to an empty list; only the user setting is read. |
| `hexagon.inlayHints.types` | Show the types inference gave the places a type could be written. Off until turned on. |
| `hexagon.inlayHints.colours` | Show a function's colour in words at the end of its header's line. Off until turned on. |
| `hexagon.inlayHints.regexGroups` | Show each capturing group's number at its `(` in a pattern handed to `Regex.compile` as a literal. Off until turned on. |
| `hexagon.format.maximumLineLength` | The longest a line of code may be before Format Document and Format Selection break it, in code points. Empty (`null` in `settings.json`) for Unlimited, the default. |
| `hexagon.format.collapseExtraSpaces` | Make every gap where the layout calls for one space exactly one space. Off until turned on. |
| `hexagon.format.leaveTrailingCommasAsWritten` | Add no trailing commas. Off, formatting adds one after the last item of every list whose closing bracket begins its line; either way, a written comma is kept. |
| `hexagon.format.applyWidthLimits` | Also spread a construct on one line that is wider than its width limit, or never stands on one line, though its line fits. Off until turned on. |
| `hexagon.debug.stepIntoLibraryCode` | Step into the standard library's code when debugging. Off until turned on. |
| `hexagon.trace.server` | Log the traffic between extension and server. |

Format Document and Format Selection are VS Code's own commands, served by the
language server (`spec/canonical-layout.md`). The editor's tab size plays no
part: Hexagon indents with four spaces to a level. Nothing formats unasked, so
the extension sets no format on save, paste or type; a dev who wants one sets
VS Code's own setting.

VS Code's own `editor.inlayHints.enabled` stands above all three, as for any
language. The extension sets two editor defaults for Hexagon files:

- `editor.inlayHints.maximumLength` is `0`, so a line's hints are never cut.
  VS Code cuts them at 43 characters a line otherwise, and a cut type, such as
  `Vector(a…`, is not a type a dev could write.
- `editor.insertSpaces` is `true`. Hexagon refuses a tab in indentation, and VS
  Code writes the lines a repair adds, such as missing arms, in the editor's
  own indentation: in tabs, where the editor is set to tabs.

Changing a `languageServer` setting restarts the server immediately; there
is also **Hexagon: Restart Language Server** for when it has wedged. A server
that fails to start says so in a notification rather than falling back quietly to
highlighting, because a silent fallback looks exactly like a feature that was
never implemented.

When working on Hexagon's standard library itself, add the checkout's absolute
project root to `hexagon.languageServer.trustedStandardLibraryProjects` in
**User** settings. This machine-scoped list is an explicit development grant,
not a project convention: workspace and folder settings cannot enable it.
Only an exact canonical project-root match receives the grant; opening a symlink
to that same root works, but neighbouring or nested projects do not inherit it.
Ordinary Hexagon projects should leave the list empty. Remove a root when it no
longer needs to supply trusted standard-library source.

For a listed project, the language server asks the compiler to adopt the supplied
sources for its registered standard-library members. The compiler still checks
that each replacement is present and unambiguous, and assigns its registered
prelude, library, or runtime role. Neither a module name nor `hexagon.json`
establishes that authority.

## Debugging

Breakpoints can be set in `.hex` files. **Debug Hexagon Program**, in the
Command Palette and on the editor's run menu, builds the program whose root is
the open file, as `hexc build` does, into the project's `dist`, then runs the
module it emitted under VS Code's own JavaScript debugger with Node. The
debugger reads the source maps the build writes beside each module
(`spec/source-maps.md`), so it stops at your `.hex` lines and steps through
them. If the build fails, its report is in the **Hexagon Build** output and
nothing runs. There is no debugger of Hexagon's own: this is VS Code's, with
the map telling it where each statement came from.

Stepping into a call passes over the standard library's code and stops in your
own code again, unless `hexagon.debug.stepIntoLibraryCode` is on. It always
passes over the runtime's helpers, which have no Hexagon source. The launch
does this with the debugger's `skipFiles` list (`src/debug.ts`), matched
against the library's emitted modules under `dist/Hex/`, because VS Code's
debugger does not read a map's `ignoreList`. The build itself is the CLI's,
bundled as `dist/builder.cjs` and loaded only when a program is debugged.

Values show as the JavaScript objects that represent them.

## Installing it locally

VS Code loads any extension folder it finds in `~/.vscode/extensions`, so a
symlink is enough:

```sh
npm install && npm run build
ln -s "$PWD" ~/.vscode/extensions/hexagon-vscode
```

The build is not optional: without `dist/` there is nothing for `main` to load,
and the extension fails to activate. Then reload the window
(**Developer: Reload Window**) and open any `.hex` file.
The repository's `.vscode/settings.json` already maps `*.hex` to the `hexagon`
language id this extension contributes.

To see which scope a token actually gets, run **Developer: Inspect Editor Tokens
and Scopes** with the cursor on it.

## What it colors, and why

The grammar follows `spec/lexer.md`, which fixes a **closed** token language: a
later feature may add a token only by updating that inventory. So the rules here
mirror the spec's sections rather than pattern-matching on what code tends to
look like.

| Construct | Scope | Source |
| :--- | :--- | :--- |
| Uppercase-start name | `entity.name.type` | §3.1 |
| Uppercase-start name before `.` | `entity.name.namespace` | Modules §3.3, §5.3 |
| Uppercase-start name in a constraint position | `entity.name.type.constraint` | Constraints §3, §4.1, §4.3; Declarations Preamble §2.3 |
| Non-uppercase-start name in type position | `entity.name.type.parameter` | Functions §4.2.1 |
| Non-uppercase-start term name | `variable.other` | §3.1 |
| Name being declared | `entity.name.function` / `variable.other.definition` | — |
| Name before `:` | `variable.parameter` | — |
| Bare `_` | `variable.language.wildcard` | §3.2 |
| Hard keywords | `keyword.control` / `storage.type` / `keyword.operator.word` | §4.1 |
| Contextual keywords, in position only | `keyword.other.*` | §4.2 |
| Integer / Float / BigInt | `constant.numeric.*` | §5 |
| String, escapes, interpolation hole | `string.quoted.double`, `constant.character.escape`, `meta.embedded` | §6 |
| Line (`--`), block (`{- -}`), and doc (`{-- -}`) comments | `comment.*` | Comments §1; doc-comments §2 |
| Operators and punctuation | `keyword.operator.*` / `punctuation.*` | §8.1 |
| Everything §10 requires a diagnostic for | `invalid.illegal.*` | §10 |

Four decisions worth stating, because each one is a place where an obvious
alternative would be wrong:

**One scope for every uppercase-start name, by default.** Type, union case,
implied type, exception, and module alias all share the uppercase start class,
and §3.1 makes that classification happen *before* parsing or resolution — the
distinction between them is not available to a lexer, so this grammar does not
invent one. Two positions are exceptions, and both earn it the same way: by being
syntactically closed rather than by guessing at a name's meaning. A term is never
uppercase-start, so an uppercase name immediately before `.` can only be a module
alias or a companion (`entity.name.namespace`); and a constraint can only appear
in the four positions below (`entity.name.type.constraint`).

**Constraints are distinguished, because their positions are closed.** A constraint
name can appear only as a `constraint` or `honor` head (Constraints §4.1), in a
parameterized instance head's prefix form (§4.3), inside a binder's bound (§3), or
in a `derives` list (Declarations Preamble §2.3). That list is exhaustive, which is
what makes the distinction safe: `Show` takes `entity.name.type.constraint` in every
position it can legally occupy, so a name never changes scope depending on where it
is written. The instance *subject* is not a constraint — `honor Show<Rat>` scopes
`Show` as a constraint and `Rat` as an ordinary type, which is exactly the
declaration/use duality §4.1 describes. The `derives` rules accept the clause at the
start of a continuation line as well as after a header name, because Declarations
Preamble §2.4 spells that shape out.

**Type variables are recognized by type position plus casing.** A lowercase name
is not intrinsically a type variable — `a` remains an ordinary term in `let x = a`.
But inside a declaration parameter list, a disambiguated `<...>` list, a type
alias, or an annotation after `:`, the language says a non-uppercase-start name
can only be a type variable. Those names get `entity.name.type.parameter`, including
nested uses such as `Map(a, Vector(b))`.

**Contextual keywords are matched by position, not spelling.** §4.2's whole point
is that `let when = True` is legal and `{with = 3}` is a field. Each contextual
rule pins the position the spec lists for it — `from` only before a specifier
string, `when` only before an arm's `=>`, `opaque` only before `record`/`union`,
`union` only at a declaration head (where a type name follows it, optionally
after `export`), and the FFI vocabulary (`get`, `set`, `new`, `method`,
`static`, `default`, `class`, `enum`) only inside an `extern from` block, where
the block is delimited by the next line that starts in column zero.

`union` joined that list at the Set step (#373): Collections Part 4 §6.2 mandates
`Set.union`, and a reserved word cannot be a member name. So `Set.union(a, b)`,
`s.union(t)`, a bare `union(a, b)`, `let union = 1` and `{union = 1}` are all
ordinary term roles here, and only `union Shape = …` is `storage.type`. The
bail-out guard's declaration-start marker admits the word on the same terms —
with a type name after it — because an indented continuation line may now
legitimately begin `union(`.

**Lexical errors are painted.** §10 has no warning tier: every row is either
accepted source or a hard error. `__hex_` names, `0xFF`, `.5`, `1.`, `1__0`,
`12cats`, unknown string escapes, a bare `#{`, an unmatched `-}`, the JavaScript
comment spellings `/*` and `*/`, the OCaml ones `(*` and `*)`, and `&&`/`||`/`!`
all get `invalid.illegal.*`, so the editor shows them before the compiler does. A
pasted `/* … */` or `(* … *)` comment is painted as one region, as the compiler skips
it as one, and `x --1` is painted as `x` and a comment, because that is what it is
(spec/comments.md §2). `//` is the fraction operator (#1542) and is painted as
one; a `//` meant as a comment is the compiler's parser to refuse, since only
the parser knows where an operand stands.

`true` and `false` in **value position** are on that list (#147). `Bool` is the
prelude union `False | True`, so the two words are reserved spellings with no value
meaning, and the compiler answers them with a one-token redirect. In name position —
`let true = 1` — the binding rule claims the name first and paints it as a binder;
that is a general shadowing hole in `#declarations`, which sits ahead of `#keywords`
and swallows every hard keyword there, and it is filed on its own. Their
replacements need no rule:
`True` and `False` are ordinary uppercase-start names and take `entity.name.type`
along with every other constructor, `None` included.

## Tests

```sh
npm install && npm test
```

`src/grammar.test.ts` runs the checked-in grammar through the same engine VS Code
uses — `vscode-textmate` over the Oniguruma WASM build — so the assertions cover
what the editor would really paint. The cases come from `spec/lexer.md` §11's
acceptance and rejection inventories, plus two invariants over every `.hex` file
in the repository: no token may be painted `invalid.*`, and no token may come out
unscoped. Two more invariants read the grammar itself rather than any source: the
bail-out guard of #162 is spelled out at thirteen sites, so one test pins every copy
byte-identical and another pins its keyword list against `#keywords`' own §4.1
inventories.

`src/language-configuration.test.ts` covers `language-configuration.json`, which
never goes through the grammar and so is invisible to every test above. It exists
because a `wordPattern` can be silently wrong in a way the editor never reports:
VS Code compiles a bare-string `wordPattern` with no flags, and without `u` each
`\p{...}` quietly degrades into an identity escape — double-clicking `map` would
select `ap`, and `xs` would select nothing at all. The pattern is therefore written
in the object form that carries `"flags": "u"`, and the test asserts both the form
and the selections.

## Known limits

Each of these is a place where TextMate cannot express something the real lexer
knows. They are listed rather than hidden, because the grammar is otherwise meant
to be exact.

- **`extern from` blocks end at column zero.** TextMate has no indentation stack,
  so the block's extent is approximated by "until the next line starting in column
  one." That is exact for every `extern from` in the corpus, which is always
  top-level. One legal shape does defeat it: `spec/comments.md` §4 permits a
  comment-only line at *any* column, "including column 0 inside a deeply indented
  block", and such a comment ends the block early, after which `get`/`set`/`method`
  revert to ordinary names.
- **`when` is recognized by neighbours, not by bracket depth.** A guard is matched
  when a complete pattern precedes it — a name, `)`, `]`, or `}` — and an `=>`
  follows later on the line. That is what keeps `Event(when, what) => …`,
  `(when) => …`, `f(when, g)`, and `fun schedule(when: Instant)` reading as the
  binders they are, since `when` is a plausible field name. TextMate cannot see
  bracket depth, so a guard is deliberately under-claimed rather than over-claimed.
- **A record update wrapped after `with` is not recognized.** In
  `{settings with\n    port = 8080}` the lookahead cannot cross the newline, so
  `with` reads as an ordinary name. Keeping it on one line highlights correctly.
- **A type alias is coloured only on its own line.** The header must reach `=` on
  the same physical line, which keeps a foreign declaration such as
  `extern type SearchParams` from opening a type-alias context, and the right-hand
  side ends at end of line. Running the context further would be worse than useless:
  Collections Part 2 §5.1 puts an implied `type Item = a` inside a `constraint` body
  or `honor` block, so a context that reached the next top-level declaration would
  swallow the rest of the block and paint its member names as type variables. A
  wrapped alias right-hand side loses colour past the break.
- **A bracket group in a type position may span lines only when its opening bracket
  hangs.** `record P(`, `derives (`, `let p: {` and `fun map<a, b>(` all end their line
  on the bracket, and those keep their colour across the break. A group with content
  after its bracket is bounded to that line, which is the deliberate side of #162: a
  half-typed `derives (Eq` cannot reach the next line, where it used to run to end of
  file and paint everything after it as type parameters. The cost is the wrapped-with-
  content shape — in `record P derives (Eq,` / `    Show)`, `Show` is painted in the
  nominal family rather than as a constraint. Rewriting it with the bracket hanging
  restores the finer colour; a trailing comment counts as content, so
  `record Pair( -- note` is bounded too. A hanging group that is never closed bails out at the next
  line that starts a declaration, starts a union alternative, or begins in column one;
  until such a line, an indented body under a half-typed signature is still painted as
  type context, because no lexical rule can tell it from a legitimate multi-line type.
  `syntaxes/hexagon.tmLanguage.json` carries the whole design in its
  `//line-bail-guard` note.
- **`<` and `>` are comparison tokens.** §8.1 makes them the same physical token
  in a comparison and in an angle-bracket binder, and the grammar keeps them that
  way. A generic call like `isEmpty<a>(v)` is still recognized as a call, because
  a following `(` disambiguates it; a bare `Ord<Rat>` head shows `<`/`>` as
  operators.
- **A binder list is told from a comparison heuristically, and the heuristic is not
  complete.** Entering the binder context needs `<` followed immediately by an
  identifier character, and a closing `>` that is not `>=` and is followed by `(`,
  `=`, or an uppercase name. That admits `<a>`, `honor<a: Show>`, and `isEmpty<a>(v)`
  while rejecting the spaced `count < limit and total > (x + y)` and the `>=` of
  `a<b and c >= d`. It does **not** reject every comparison: `let z = a<b and c > (d)`
  and `size(a)<size(b) and count(c) > (d)` still read as binder lists, painting the
  span between the operators as types and costing `and` its keyword scope. §8.1 makes
  `<` and `>` the same physical token in both roles, so no regex distinguishes them in
  general; spacing the left operand is the fix. This is the same class of exposure the
  generic-call rule has always had.
