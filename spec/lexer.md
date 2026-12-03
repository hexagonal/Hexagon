# Hexagon Spec: Physical Lexer

**Status:** Decided (July 2026)
**Revised 2026-11-04 (#844):** §2.1 says the permitted byte-order mark occupies no column.
**Revised 2026-11-13 (#1538):** §7, §8.2, §8.3, §10 and §11: comments are `--`, `{- -}` and `{-- -}`; `--` is no longer two minus tokens; `//`, `(*` and a stray `*)` or `-}` join the refused spellings.
**Revised 2026-11-14 (#1542):** §7, §8.1, §8.2, §10 and §11: `//` is a token, the fraction operator (Operators §6.4); its comment refusals are the parser's (Comments §3.1).
**Revised 2026-11-16 (#1573):** §4.1, §4.2, §11 and §12: `do` is a hard keyword, the closing word of a `for` or `while` head, and `with` closes a `match` head (Lexer & Layout §2.4).
**Revised 2026-12-03 (#1666):** §4.1 and §12: `assert` is a hard keyword, the body form that checks a condition (Exceptions §8.7).
**Scope:** Source text, line endings and horizontal whitespace; identifiers and
start-class classification; the complete hard and contextual keyword inventory; numeric
and string literal lexing; the complete punctuation and operator inventory;
comments as trivia; physical token shapes; maximal munch; lexical diagnostics.
**Not in scope:** Indentation-stack behaviour and virtual tokens (Lexer & Layout);
operator precedence (Operators, Logic & Precedence); parsing; doc-comment
attachment (`doc-comments.md` since #191); source-file discovery and filesystem I/O.
**Companions:** Lexer & Layout, Comments, Primitive Types, Numeric Literals,
Operators/Logic/Precedence, Pattern Matching, Modules, and Foreign Enums.

A later language feature may add a token only by updating this inventory.

---

## 1. Doctrine

- **The lexer recognizes a closed language.** Hexagon has no user-defined
  operators. Punctuation not listed here is an error, not an operator waiting for
  the parser to interpret it.
- **Text stays text.** Every physical token has an exact half-open source span in
  UTF-16 code units. Literal payloads are decoded alongside, never instead of,
  their original spelling.
- **Start class is syntax.** A name's literal first codepoint classifies it as
  uppercase-start or non-uppercase-start before parsing or resolution. This
  preserves the binder-versus-constructor distinction without consulting a symbol
  table while admitting JavaScript-compatible caseless, `$`, and `_` starts.
- **Keywords are split deliberately.** A small hard set is always reserved.
  Position-specific vocabulary remains an identifier token and becomes meaningful
  only in its grammatical context.
- **Malformed constructs consume and diagnose.** The lexer always advances to a
  recovery boundary. It never emits a plausible valid token for a malformed literal
  and leaves the misleading remainder to the parser.

## 2. Source characters, positions, and whitespace

### 2.1 Source character repertoire

Hexagon source is Unicode. A host reading `.hex` bytes decodes UTF-8 strictly; an
ill-formed byte sequence is a source-loading error. A programmatic host that already
supplies a JavaScript string must reject unpaired UTF-16 surrogates as invalid source
characters. Unicode scalar values are therefore the common model at every host.

One U+FEFF byte-order mark is permitted and ignored only at offset zero. U+FEFF
anywhere else is an invalid source character. Hexagon has no shebang form.

Offsets and columns are zero-based UTF-16 code-unit counts. Lines are zero-based.
This is the coordinate system already required by layout and by the language-server
boundary; an astral codepoint advances the column by two. The permitted byte-order
mark has an offset and no column: the first character after it is at column zero, so
a file's column-zero items are at column zero with or without the mark, and an edit
that puts a line at the top of a file puts it after the mark.

The lexer accepts LF, CRLF, and lone CR as physical line endings. Each is one line
boundary; CRLF is one boundary with a two-code-unit span. Outside a string, all three
produce the same physical-newline fact. Inside a multiline string, each produces one
semantic `\n`, making a checkout's line-ending convention unable to change a value.

### 2.2 Horizontal whitespace and tabs

U+0020 SPACE and U+0009 TAB are the only horizontal whitespace characters.

- A tab anywhere from the start of a line through its first non-whitespace
  character is a hard error. Indentation is spaces only, as fixed by Decisions
  Batch 2026-07 §4.
- A tab after a non-whitespace source token is legal horizontal whitespace. The
  formatter should replace it with spaces. A tab inside a string or comment is
  content, not horizontal whitespace.
- Form feed, vertical tab, non-breaking space, Unicode pattern whitespace, and
  every other spacing character outside a string or comment are invalid. There is
  no invisible second spelling of an ordinary space.

Blank lines and comment-only lines produce no code token. Their physical line
boundaries remain visible through token positions and newline facts so the layout
pass can ignore them deliberately rather than losing their existence.

## 3. Identifiers

### 3.1 Character grammar

Identifiers use the [ECMAScript 2024 `IdentifierName` character repertoire](https://262.ecma-international.org/15.0/#sec-names-and-keywords), interpreted
with [Unicode 17.0.0](https://www.unicode.org/versions/Unicode17.0.0/) tables. This is
ECMAScript's `ID_Start`/`ID_Continue` grammar plus `$`, `_`, and the continuation-only
U+200C ZERO WIDTH NON-JOINER and U+200D ZERO WIDTH JOINER. The compiler ships these
tables; it must not inherit a host's Unicode version.

```text
Identifier       = IdentifierStart IdentifierContinue*
IdentifierStart  = ID_Start | "$" | "_"
IdentifierContinue = ID_Continue | "$" | "_" | U+200C | U+200D

UpperName    = Identifier whose first codepoint has Unicode Uppercase = Yes
               or General_Category = Lt
NonUpperName = every other Identifier
```

Identifier equality is exact codepoint-for-codepoint spelling equality. Hexagon neither
normalizes nor case-folds names; canonically equivalent NFC and decomposed spellings are
distinct identifiers. Tooling may offer normalization or confusable warnings, but such
warnings never alter name identity and are not compiler diagnostics in v1.

Uppercase-start names serve the type, union-case, constraint, implied-type, exception,
module-name, and module-alias roles; non-uppercase-start names, term and binder roles.
Caseless scripts therefore work naturally as terms (`用户`). Where an uppercase role
is wanted, one distinct mnemonic prefix per role is the cultural convention:

| Prefix | Role | Representative spelling |
| :--- | :--- | :--- |
| `T` | type | `T人`, `T花色` |
| `U` | union case | `U梅花`, `U黑桃` |
| `C` | constraint | `C显示` |
| `I` | implied type | `I元素` |
| `E` | exception | `E无效年龄` |
| `M` | module name and alias | `M数据库` |

These are ordinary Latin prefixes, not reserved syntax. Record constructors retain
their type's `T` name because the type and constructor deliberately share one
identifier. Values, functions, parameters, fields, constraint function members,
type variables, and other term/binder roles need no prefix.

ASCII examples remain the ordinary forms:

```text
name       item2      parse_json     -- NonUpperName
$name      _name      用户             -- NonUpperName
Point      HTTP2      Résultat       -- UpperName
δelta      Δelta                     -- lower and upper Unicode initials
T用户      U梅花      C显示             -- UpperName by literal first codepoint
I元素      E无效年龄  M数据库           -- cultural role prefixes, ordinary names
```

### 3.2 Deliberate exclusions

- Bare `_` is its own wildcard token. `_name` and other longer valid
  underscore-start spellings outside the next bullet's reserved `__` prefix
  are ordinary non-uppercase-start names.
- Names beginning `__` (two underscores) are reserved for compiler-generated
  JavaScript and declaration-file identifiers *(widened from the exact prefix
  `__hex_`; #425)*. The width is what buys the convention its one-sentence
  reading — a double leading underscore means the compiler wrote the name — so
  generated names use descriptive names, with a short category where it identifies
  a meaningful family: `__<category>_<name>`. The category vocabulary is `patt`
  for patterns, `dict` for dictionaries, `global` for captured JavaScript
  globals, and `class` for a binding module's re-export of a foreign class
  (FFI Part 5 §7). It need not name a source-language namespace. There is no generic
  `helper` category: a direct name such as `__matchFail` or `__value` suffices.
  Pattern Declarations §6 applies `__patt_<name>` now, FFI Part 5 §7
  applies `__class_<Type>`, likewise fixed, and FFI Part 7 §1.2 captures a
  runtime global as `__global_<Name>` (`__global_Error`, `__global_Map`).
  Existing families retain their individually specified spellings until
  separately revised; this convention alone does not rename dictionaries. Thus the
  existing examples remain `__Eq_Rat` (a dictionary, Dictionary Sharing §5), `__Show_a` (an
  evidence parameter), `__value` (a helper binder). Public-surface spellings a
  generator also chooses — a `.d.ts` brand identifier (FFI Part 7 §5), FFI
  Part 9's public dictionary handles (`numInt`) and its documentation
  parameter names — are faces, not hygiene names, and stay outside the prefix
  (Part 7 §2.1 states the class, and §5's collision clause keeps the brands
  there). The reservation
  governs Hexagon's own name seats; the foreign side of an FFI `as` alias
  (FFI Part 4 §3.2) is outside them, so a `__`-named foreign export stays
  bindable under an ordinary local alias — the lexer emits the token and the
  parser selects the reservation error, §4.1/§4.2's division. When a reserved
  or already-allocated name occupies a generated name's preferred spelling, the
  name probes numeric suffixes deterministically, starting at 1: `__Eq_Rat_1`,
  then `__Eq_Rat_2`. Within the dictionary family the resolver-assigned ranks
  are stricter — a contest among them suffixes *every* such contestant, none
  keeps the unqualified name — while the emitter's hoisted rank takes this probe as
  written, the newcomer numbering and the occupant keeping its spelling
  (Dictionary Sharing §5's two phases) — the numbering the same either way,
  from 1.
- `$` and dollar-start names are ordinary non-uppercase-start identifiers.
- Identifier escapes do not exist. `\u{...}` is a string escape only; a backslash
  in a name is an error.
- Apostrophes are not identifier characters. ML-style `a'` names do not exist.
- Literal Unicode bidirectional controls are prohibited throughout source, including
  comments and strings. Write a Unicode escape inside a string when the value itself
  requires one. Confusables are not rejected or folded.
- No case folding occurs. `point`, `Point`, and `POINT` are three spellings; only the
  latter two are uppercase-start.

**Source bindings unsafe in JavaScript.** A lawful Hexagon value-binding name
that JavaScript refuses as a local in the emitted strict-mode module uses the
preferred compiler spelling `__<sourceName>`: `null` becomes `__null`, `eval`
becomes `__eval`, and `arguments` becomes `__arguments`. The ordinary allocation
rule below applies: use the bare preferred spelling unless an occupied or
reserved complete identifier requires `_1`, `_2`, … . Symbol IDs and counters
unrelated to a collision must not enter the spelling; adding an unrelated
prelude binding or module must not rename it. Allocate once for each binding
and use its chosen spelling consistently at every reference. Where that local
is represented in both JavaScript and `.d.ts`, both use the same spelling.
The source export name remains unchanged (`export { __null as null }`);
FFI Part 7 §1.2 defines the affected emission seats and the separate treatment
of compiler-minted imports and captured globals.

These aliases need no category prefix: they remain ordinary value bindings,
with the source name providing their descriptive stem. Unlike `__patt_<name>`,
they do not define a separate category of foreign exports. This rule does not
rename existing generated families or make additional source names legal.

**Generated-name allocation.** Categories improve readability, not uniqueness.
Compare complete emitted identifiers in the scope where they bind; distinct
source namespaces do not establish distinct JavaScript bindings. Reserve fixed
interface spellings before allocating internal names. In particular, each
pattern declaration reserves `__patt_<sourceName>` in its home module; its
exported spelling is the same in JavaScript and `.d.ts`, and never gains a
collision suffix. Distinct lawful pattern names map to distinct spellings.
Neither an imported pattern alias nor a use creates another pattern object.
Other generated locals must yield to these reserved spellings.

For the ordinary probe, try the preferred spelling, then append `_1`, `_2`, …
and take the first unoccupied complete identifier. A spelling ending in digits
is still a complete base: a collision on `__value_1` tries `__value_1_1`.
Reserve all fixed names before probing, including ones declared later, and
include names already allocated in the same scope. Ordinary local allocation
is sequential: it need not reserve a later local's preferred spelling. Thus,
with `__patt_map` fixed, requests for `patt_map` and then `patt_map_1` may take
`__patt_map_1` and `__patt_map_1_1`; both are internal aliases, and the pattern
keeps `__patt_map`. A family's explicitly specified grouped allocation or
preferred-name reservation still applies within that family.
Process ordinary generated
locals in source order of their originating declaration or expression, then
left-to-right order within it; a family with an explicit canonical order uses
that order. Dictionary Sharing §5 retains its jointly-assigned first pass and
later hoisted pass; both respect the fixed reservations and skip occupied
suffix candidates. Allocation order must not depend on hash-table iteration,
parallel execution, or unrelated modules. Separate lexical scopes may reuse
names where doing so cannot capture a reference. The emitter takes that
licence per function, as a person writing the output would: a generated local
is allocated against the module's names and those of every function enclosing
it, never a sibling's, so two functions that each need a loop's end both bind
`__end`, while two such loops in one function bind `__end` and `__end_1`
(#1129). Every function in the emitted JavaScript counts, whoever wrote it — a
source `fun` or lambda, and any function the compiler writes: an
immediately-invoked arrow, an eta-expansion wrapper, a derived walk, an
instance factory. A module-level binding the compiler mints — a helper, an
import's local, a hoisted dictionary — is allocated against the whole module
wherever emission reaches it, and past every local live at that point.

An imported export's spelling and its local alias are different seats: read the
exported spelling from the resolved interface, and alias only the local on a
collision. A pattern stays reachable through its module namespace import;
renaming that import locally does not rename the pattern export. Dictionary
Sharing §8 continues to govern dictionary interface contests and transit
re-exports. The generated-category convention does not replace those rules.

### 3.3 Unicode evolution

Unicode 17.0.0 fixes the repository-wide Unicode data version, including this
lexer's identifier tables and String Text Processing's whitespace, casing, and
folding tables. A future Hexagon release may adopt a later version only through a
recorded compatibility update that regenerates every affected table together. The
compiler release—not the runtime host—selects the version, so unchanged compiler
bits remain deterministic.

## 4. Keyword inventory

### 4.1 Hard keywords

Hard keywords receive dedicated token kinds. A hard keyword is syntax in a **bare seat** —
anywhere a construct can begin — and an ordinary name in §4.4's three name seats:

```text
and         assert      assume      attempt     bnot        catch
constraint  derive      do          else        exception   export
extern      false       finally     for         fun         honor
iff         if          implies     import      in          let
match       not         or          record      then        true
try         type        var         while
```

The groups are:

- declarations and modules: `constraint`, `exception`, `export`, `extern`, `fun`,
  `honor`, `import`, `let`, `record`, `type`, `var` — and `union`, formerly of
  this group, is contextual since the Set milestone (#373; §4.2);
- expression and control forms: `assert`, `assume`, `attempt`, `catch`, `do`,
  `else`, `for`, `if`, `in`, `match`, `then`, `try`, `while` — `attempt` and
  `assume` are the body forms that handle a failure (Exceptions §8.2, §8.3),
  `assert` the body form that checks a condition (Exceptions §8.7), and `then`
  and `do` are closing words, `then` ending a conditional's head and `do` a
  `for` or `while` head (Lexer & Layout §2.4);
- word operators: `and`, `bnot`, `iff`, `implies`, `not`, `or` — `bnot` the bitwise complement (`bitwise.md` §3.1), whose binary siblings `band`, `bor`, and `bxor` are contextual (§4.2);
- reserved redirect words: `false`, `true` — formerly Bool literals, now reserved
  spellings whose only role is a diagnostic (see below) *(corrected 2026-07-29,
  #147: Bool is the prelude union `False | True`; its values are ordinary
  uppercase constructor names, which the lexer treats like any `UpperName`)*;
- derivation: `derive`, legal only as the complete body of an `honor` declaration;
- reserved control word: `finally`. It is tokenized but has no grammar and never
  will (Exceptions §10.1 — Hexagon has no `finally`); it stays reserved
  permanently, purely to power the targeted diagnostic.

`honor` is the current instance-declaration keyword. The superseded `implement` is
not reserved; in a declaration-shaped position it should receive a migration hint to
write `honor`.

**The `true`/`false` redirect (2026-07-29, #147).** Both spellings remain hard
keywords — never a declared name, which forecloses `let true = ...`
permanently, even where §4.4 admits the other keywords — but they no longer produce values, with one exception. As the member value of a
literal `extern enum` (Foreign Enums §2.4), `true as Yes`, the parser reads the
keyword as the JavaScript boolean the member names, and no redirect fires. (Other
seats read a hard-keyword token for what it spells: §4.4's dotted and label seats,
where `ev.true` and `{true: Int}` name a JavaScript property, and the foreign side of
an FFI row, before `as` — FFI Part 4 §3.2, Part 5 §2.4.) The diagnostic is
**position-aware, and position is the parser's to know** — the same division §4.2
already fixes for contextual keywords: the lexer emits the hard-keyword token and
the reserved-word fact; **the parser selects the message by position** (the §10
rows record the required messages; their selection is parser work). In value
position, the Rewrite-Rule redirect —
"`true` is reserved; Bool's constructors are `True` and `False` — write `True`" —
a one-token fixit for the JS-trained user's most probable spelling. In name/binder
position, the ordinary hard-keyword message applies with **no** constructor fixit:
"write `True`" would be wrong there, since `let True = ...` is a refutable
constructor pattern that errors again. Full ruling:
`decisions-ml-dialect-bool-2026-07.md` §2.2.

### 4.2 Contextual keywords

The following spellings lex as `NonUpperName`. The parser recognizes them only in the
listed positions:

| Spelling | Context |
|---|---|
| `as` | the import alias `import Geometry as Geo` (Modules §3.1), foreign aliases, and the pattern `p as name` |
| `derives` | a `record`, `union`, or foreign-enum header before `=` |
| `from` | an `extern from` declaration (the Hexagon `import` carries no `from` since #829 — Modules §3; the path form is refused with its rewrite there) |
| `opaque` | the visibility head on a `record` or `union` declaration at module top level, in `export`'s own slot (Modules §4, #590) — the `union` precedent: head-position-only, never reserved, elsewhere an ordinary name (`let opaque = 3` binds). Recognition includes the refused seats: immediately after `export` (Modules §4.2's required rewrite), and a declaration head whose follower is `type`, `let`, `fun`, `constraint`, or `exception` (the Modules §10 redirects — no term can juxtapose the two spellings, so the seat is no expression) |
| `when` | between an arm pattern and `=>` |
| `with` | between a record-update head and its overrides (Products §3.3); and directly after a `match` head's complete scrutinee, the closing word of that head (Lexer & Layout §2.4; Pattern Matching §6.1). No juxtaposition exists, so a name there is otherwise an error — the `when`/`as` infix seat — except a name written against a parenthesised primary's `)`, which is the `pattern` row's suffix seat and keeps it: `match (a, b) with` closes the head, and `(a, b)with` is a suffix construction. A `match` that ends its line has no scrutinee, so a `with` beginning the next line is no closing word |
| `enum` | a foreign enum declaration inside `extern from`, or the module-scope head `extern enum` of the literal form (Foreign Enums §2.4) |
| `null` | the member value of a literal `extern enum` (Foreign Enums §2.4); an ordinary name everywhere else — Hexagon admits no ambient nullish value (FFI Part 2 §2.2) |
| `undefined` | the member value of a literal `extern enum` (Foreign Enums §2.4); an ordinary name everywhere else, as `null` is |
| `class` | foreign class description; syntax completed by the FFI spec |
| `method` | foreign member description; syntax completed by the FFI spec |
| `get` | foreign getter description; syntax completed by the FFI spec |
| `set` | foreign setter description; syntax completed by the FFI spec |
| `new` | foreign class constructor description; syntax completed by the FFI spec |
| `static` | foreign static-member modifier; syntax completed by the FFI spec |
| `default` | foreign default-import position; syntax completed by the FFI spec |
| `union` | the union-declaration introducer at declaration head — module top level, optionally after `export` or `opaque` (one visibility head, Modules §4, #590), always followed by the declared type's name (#373: Collections Part 4 §6.2 mandates `Set.union`, and a reserved word is unspellable in every binder position; the `with`/`when` precedent) |
| `widens` | the widens-declaration introducer at declaration head — module top level, never after `export`, always followed by a qualified member path (Constraints §4.7; #546). Same disambiguation as `union`: no juxtaposition exists, so `widens` followed by a name is no term |
| `module` | the module header at the head of a top-level item, always followed by the module's uppercase-start name, dotted or not (`module Geometry`, `module Render.Geometry` — Modules §2.1, #829); the `union`/`widens` disambiguation: no juxtaposition exists, so `module` followed by a name is no term, and elsewhere `module` is an ordinary name (`let module = 3` binds). Recognition includes the refused seats: the same head followed by a name with a segment that is not uppercase-start (`module geometry`), Modules §2.1's casing refusal, and the header inside a block, Modules §2.2's redirect — the `opaque` row's pattern, seats no expression could occupy |
| `end` | the module closer `end module Name` at the head of a top-level item — the two words together, the second the contextual header word above (Modules §2.2, #829); recognition includes a closing name with a segment that is not uppercase-start (`end module geometry`), whose report is Modules §2.2's closer-naming rule, never Modules §2.1's casing refusal, and the closer inside a block, Modules §2.2's redirect; `end` alone is an ordinary name everywhere, and stays one: `SliceFault(start: Int, end: Int)` in `stdlib/Vector.hex` is live use |
| `pattern` | the pattern-declaration introducer at declaration head — module top level, optionally after `export`, always followed by the pattern's non-uppercase-start name and then `(`, `<`, `:`, `=`, or the end of the item (Pattern Declarations §2.1, §3.4; #834). The `union`/`widens`/`module` disambiguation: no juxtaposition exists, so `pattern` followed by a name is no term; elsewhere `pattern` is an ordinary name (`let pattern = 3` binds). `view` and `build` are the block's member names, not keywords. The use form is the parser's, not the lexer's: a non-uppercase-start name written **against** the closing parenthesis of a parenthesised primary — no whitespace — is the suffix seat (Pattern Declarations §3.1); with whitespace the name is whatever it is elsewhere (`(0, 0) when g` is a guard, `(r) as s` an as-pattern), and a call's argument list is no seat |
| `band`, `bor`, `bxor` | the binary operator seat directly after a complete operand (`bitwise.md` §3.1). No juxtaposition exists, so a name there is otherwise an error — the `when`/`with`/`as` infix seat — except a name written against a parenthesised primary's `)`, which is the `pattern` row's suffix seat and keeps it: `(a bor b)band` is a suffix construction, `(a bor b) band m` the operator. Everywhere else each is an ordinary name (`let band = 3` binds, `band(x)` calls, `x.band` reads a field), and a line that begins with one at the item's column begins a new item: none joins Lexer & Layout §2.3's continuation set |
| `fault` | the fault-declaration introducer at declaration head — module top level, optionally after `export`, always followed by the declared fault's uppercase-start name (Exceptions §2) — and the kind pattern `fault x` or `fault _` as a whole catch arm's pattern (Exceptions §5.2). The `union` disambiguation: no juxtaposition exists, so `fault` followed by a name or `_` is no term; elsewhere `fault` is an ordinary name (`let fault = 3` binds) |
| `widened` | the complete RHS of a member line in an `honor` block — `pow = widened` (Constraints §4.7; #546). The position is otherwise always an error (member RHSs must be lambdas), so recognition is total; elsewhere `widened` is an ordinary name |

Contextual status is observable: `let when = True` is legal, while the same spelling
after an arm pattern introduces its guard. Likewise `{ with = 3 }` is a field and `{ with }`
a pun, while `{ p with x = 3 }` is an update and `match p with` closes a `match` head. And `let union = 3` binds, `Set.union(a, b)`
and the bare `union(a, b)` are ordinary calls, while `union Suit = Hearts | Spades` at
declaration head declares the type — the follower disambiguates, since Hexagon has no
juxtaposition: a declaration head puts a name there, and a term puts `(`, an operator,
or nothing (#373). A parser must test both spelling and
position; the lexer does not emit contextual-keyword token kinds. And `null` is an ordinary name — `let null = 0` binds — while `null as Unknown` as a literal `extern enum` member names the JavaScript value (Foreign Enums §2.4).

### 4.3 Words that are not keywords

`throw`, `ignore`, `show`, `main`, `async`, `await`,
`break`, `continue`, `yield`, `pure`, and `conduit` are ordinary non-uppercase-start names. Some are prelude
functions, some name rejected or deferred forms, and some have no meaning at all.
Library membership never turns a name into a keyword.

`export default` outside `extern`, `break`, and similar near misses
may receive targeted parser diagnostics without acquiring lexical privilege. (`module` held a §4.2 context as the `import module` head from #565 to #762, and since #829 holds one as the module header — Modules §2.1 — with `end module` as the closer; outside those head positions both words remain ordinary names, and `module Geometry` is no longer a near miss but the header itself.)

### 4.4 Keywords reserve bare seats only

A hard keyword is reserved where it could be syntax: the **bare seat**, any term,
pattern, type, or statement position where a construct can begin. Elsewhere a name
must stand however it is spelled, and the neighbouring tokens already say so. In
those **name seats** a hard keyword is an ordinary name — JavaScript's own rule for
property names, and the reason `ev.type`, `task.then(f)`, and `{ type = "click" }`
need no workaround spelling:

| Name seat | Recognized by | Examples |
|---|---|---|
| **Dotted** | the token straight after a `.`: field access, a dot call, a module- or type-qualified name (Method Syntax §1) | `ev.type`, `task.then(f)`, `Regex.match(re, text)`, `Symbol.for("app")` |
| **Label** | a name straight before `:` or `=` inside a bracket pair — at the top level of a block, `let = 1` is a half-typed declaration, not a label: record types and literals, the `with` update's overrides, record patterns, a union constructor's or exception's named slots (Products §3.1, Pattern Matching §2.4, Unions §2.1) | `{ type: String }`, `{ type = "click" }`, `{ ev with type = t }`, `{ type = t } =>`, `Click(type: String)` |
| **Declaration name** | straight after `let`, `var`, or `fun` on the same line — a bare `fun` ending its line heads a member block instead, whose items are not name seats — and on an extern row — a line indented under an `extern from` head, `method`, `get`, or `set` opening it past only its modifiers — straight after that member keyword, a `type`, `fun`, or `let` row's foreign name straight before `as` (`type match as Match`), and the local name straight after it; elsewhere `get`, `set`, `method`, and `as` are ordinary names, and `if r.get then 1 else 2` keeps its `then` (FFI Part 4 §3.2, Part 5 §2.4) | `export fun match(pattern: String) -> Matcher`, `export let or(a: Flag, b: Flag): Flag = …`, `method then(…)` |

The table is exhaustive. In particular a member-block item's head is not a name seat:
a line beginning `or(a, b) = …` in a `constraint`, `honor`, or `fun` block would read,
under Lexer & Layout §2.3's operator continuation, as `… or (a, b)` on the previous
item, and only the block's kind could tell the two apart. Constraint members, `honor`
members, and `fun`-block members therefore keep non-keyword names, and the rule stays
decidable from neighbouring tokens alone.

- **A keyword-named declaration is exported, and reached through a dot.** Its bare
  spelling is the keyword, so an importer reaches it as `Module.name` (Modules §3)
  and the declaring module reaches it only by a dot call on its home type (Method
  Syntax §4.2 — which admits exported functions only), never qualified through
  itself (Modules §3.1). A module-level keyword-named declaration without `export`
  could never be reached, and is refused: "`match` is reserved; a declaration named
  `match` is reached only through a dot, from an importer or on its home type —
  export it, or choose another name" (for a member of an unexported `extern class`,
  "export the class", FFI Part 5 §7). For the same reason such a function cannot
  call itself by name; recursion takes another name.
- **A parameter-like or local name refuses a keyword.** Parameters — a body's or
  a bodiless row's — pattern-head components (Pattern Declarations §2.1), type
  variable binders (`<type: Eq>`), and local `let`, `var`, and `fun` bindings are
  names written bare, or published as parameter names, so a keyword there is
  refused. Where the token stands in a name seat by its neighbours — `f(type:
  String)`, `let type = …` inside a body — the report is "`type` is reserved; a
  local or parameter name is only ever written bare — choose another name", never a
  parse error. A lambda, tuple, constructor, `for`, or `catch` binder is not in a
  name seat and takes the ordinary hard-keyword report (§10).
- **A pun is a bare name.** `{ type }` in a literal, an update (`{ ev with type }`), or
  a pattern reads or binds `type` bare, so a keyword field is written out: "`type`
  is reserved; write the field out: `{type = …}`".
- **A pattern declaration's name stays bare.** It is written against its
  parenthesis (Pattern Declarations §3.1), where `(c)then` is a conditional's
  head, so a keyword there takes the ordinary hard-keyword refusal.
- **`true` and `false` never name a declaration** (§4.1's redirect); they are names
  in the dotted and label seats and on an FFI row's foreign side.
- **The seat is decided by neighbouring tokens alone, before layout** — an extern row's seats reading also the row's line, indented under its `extern from` head — `true` and
  `false` excepted where the seat is a declaration's, or a literal `extern enum`
  member's value before `as` (§4.1). A keyword in
  a name seat is a name to the layout pass and the parser alike, and never a block
  head or a continuation operator (Lexer & Layout §2.1, §2.3): `let kind = ev.match`
  ending its line opens nothing.
- **Emission.** A name JavaScript reserves — a keyword such as `catch`, `in`, or
  `for`, or an ordinary Hexagon name such as `delete` — is written verbatim as a property (`task.catch(h)`,
  `{in: 1}`) and takes FFI Part 7 §1.2 rule 4's `__<name>` spelling wherever it
  would otherwise be a JavaScript binding or a `.d.ts` parameter name — a union
  constructor's slot parameter included (`Click(in: Int)` emits `(__in) => ({ tag:
  "Click", in: __in })`). A module-level term named `then` is withheld from its
  module's JavaScript exports (FFI Part 7 §7).

## 5. Numeric literals

Let `Digits` mean an ASCII decimal digit followed by zero or more groups consisting
of an optional underscore and another ASCII decimal digit:

```text
Digits   = [0-9] ("_"? [0-9])*
Exponent = ("e" | "E") ("+" | "-")? Digits

HexInteger = "0x" HexDigit ("_"? HexDigit)*      HexDigit = [0-9a-fA-F]
OctInteger = "0o" [0-7] ("_"? [0-7])*
BinInteger = "0b" [01] ("_"? [01])*

Integer  = Digits | HexInteger | OctInteger | BinInteger
BigInt   = (Digits | HexInteger | OctInteger | BinInteger) "n"
Dec      = Digits ("." Digits)? "d"
Float    = Digits "." Digits Exponent?
         | Digits Exponent
```

Consequences:

- Integers and BigInts may be written in hexadecimal, octal, or binary (`bitwise.md` §8). The prefix is lowercase only — `0X`, `0O`, and `0B` are diagnosed with a lowercase fix-it — and hex digits take either case. Dec and Float are decimal only: `d` and `e` are hex digits, so `0xFFd` is 4093 and `0x1e5` is 485. A fractional or exponent form (`0x1.5`, `0b1e3`), a digit outside the base (`0b102`, `0o8`), and a prefix with no digits (`0x`) are each one malformed numeric literal. `0x1.show()` is a literal followed by a dot call.
- A decimal point belongs to a Float or Dec literal only when a digit follows it, and then requires
  digits on both sides. Write `1.0`, not a standalone `1.`, and `0.5`, not `.5`.
  The postfix form `1.show()` remains an Integer followed by `.` and a name.
- `_` must have an ASCII digit on both sides. It cannot touch `.`, `e`/`E`, a sign,
  or the `n` or `d` suffix. Group size is not regulated.
- `n` is lowercase and belongs only to `BigInt`. `1N` is invalid.
- `d` is lowercase and belongs only to Dec. `5D`, `.5d`, and `5.d` are not Dec
  literals; write `5d`, `0.5d`, and `5.0d` respectively. Exponents are forbidden
  on Dec literals: diagnose `5e2d` or `5.00e2d` as a malformed numeric literal,
  not an accepted Float followed by a separate identifier.
- A leading sign is never part of the physical token. `-3` is `-` followed by an
  integer token; the parser forms a negative literal pattern in pattern position.
- Leading zeroes are legal and decimal: `00`, `01`, `007`, and `00.5` have no octal meaning. Only a `0` followed by `x`, `o`, or `b` is a base prefix.
- `1..2` is an integer, `..`, and an integer. It is never a malformed float.

An integer token stores its separator-free decimal value, and a non-decimal token also stores its source base and digits, which emission writes back (`bitwise.md` §8). A bare integer must be
at most `2^53 - 1`, as fixed by Numeric Literals; a larger token is diagnosed with an
`n`-suffix fix-it in expression position. In pattern position, retain an invalid
recovery form and select the repair after the position's type is known: `n` only
at `BigInt`, no repair otherwise (Pattern Matching §2.5, #898). Literal `extern enum`
members also receive the range error without a repair: their grammar admits neither
BigInt nor conversions (Foreign Enums §2.4). Recovery never turns an invalid integer
into a rounded valid value. A BigInt payload is arbitrary precision and remains a decimal
string until a later phase deliberately chooses another representation.

A Dec token retains its separator-free digits and fractional-digit count exactly.
It has an arbitrary-precision coefficient, never a parsed Float or a safe-Int
payload. Removing the point gives the coefficient and counting digits after the
point gives decimal places; underscores do not count. `5d.show()` retains the
ordinary literal-then-postfix token boundary. Canonical type identity, lowering,
and retained display are specified in `dec.md`.

A Float token stores both its source spelling and the correctly-rounded IEEE-754
binary64 value. Conversion overflow is a lexical error directing the user to
`Float.infinity`; underflow and ordinary rounding are the defined binary64 result.

When digits are immediately followed by identifier characters in a form that cannot
be a literal (`12cats`, `1nmore`, `1efoo`), the lexer diagnoses one malformed numeric
literal and consumes through that identifier run. It does not manufacture two valid
tokens that suggest whitespace would make the original meaningful.

## 6. String literals and interpolation

### 6.1 One composite token

A string begins and ends with `"`. It may contain physical newlines and interpolation.
The physical lexer exposes one composite `String` token whose payload alternates:

```text
Text(decodedText, sourceSpan)
Interpolation(tokens, sourceSpan)
```

`${` opens an interpolation. The matching `}` closes it, with ordinary delimiter
nesting inside. The interpolation body is lexed recursively using the normal token
inventory and may contain nested strings and comments. Its newlines are ordinary
expression whitespace but are marked layout-suppressed: to the layout pass, the
whole composite string is one physical token. This preserves Primitive Types §5.2's
rule that interpolation holes do not participate in indentation layout.

An empty interpolation is retained for the parser to diagnose as a missing
expression. EOF before the closing `}` reports the interpolation opener; EOF before
the string's closing quote reports the string opener. Recovery never searches past
the containing string for a quote or brace.

### 6.2 Text and escapes

Raw text contributes its Unicode scalar values. Physical LF, CRLF, and CR each
contribute `\n` as specified in §2.1. The complete escape inventory is:

| Escape | Value |
|---|---|
| `\n` | line feed |
| `\t` | tab |
| `\r` | carriage return |
| `\\` | backslash |
| `\"` | double quote |
| `\$` | dollar sign; in particular, `\${` suppresses interpolation |
| `\#` | hash sign; in particular, `\#{` writes the reserved sequence literally |
| `\u{H...}` | one Unicode scalar value, one to six hexadecimal digits |

No legacy JavaScript escapes (`\xNN`, fixed-width `\uNNNN`, octal, `\b`, `\f`,
`\v`, `\0`) exist. An unknown escape is an error at the backslash. A Unicode escape
must be at most U+10FFFF and must not name a surrogate.

A bare `$` is text unless immediately followed by `{`. A bare `#{` is a hard error
reserved for future `Debug` interpolation, with the required `\#{` fix-it. A `#` not
followed by `{` is ordinary string text.

## 7. Comments and trivia

The Comments spec is authoritative; this section fixes token interaction.

- `--` begins a line comment wherever a token may begin, whatever stands beside it;
  it is never two minus tokens.
- `{-` begins a nesting block comment, ahead of the `{` token; `-}` at depth zero is
  one unmatched-comment error, not `-` followed by `}`. Inside a block comment only
  `{-` and `-}` are read.
- The spellings of other languages — `/*`, `*/`, `(*`, `*)` — are detected hard
  errors with Comments §3.1's redirects; they are never lexed as the tokens their
  characters would otherwise make. `//` is a token, the fraction operator (§8.1); a
  `//` meant as a comment is refused by the parser, which knows where an operand
  stands (Comments §3.1).
- Comments and horizontal whitespace are trivia, not parser tokens. An implementation
  may retain their spans and text for formatting or readable emission, but doing so
  cannot affect the token sequence.
- Doc comments (`{--` followed by a character that is neither `-` nor `}` — the
  predicate owned by Doc Comments §2) are **distinguished trivia**: still trivia
  to the token sequence and to layout, but their classification, content, and position
  are retained and delivered to the parser for attachment. A line comment is never
  documentation (Doc Comments §2.3). No other doc spelling exists or is reserved
  (Doc Comments §9.1).
- Newlines encountered inside comments still update physical positions. Code before
  and after a multiline block comment therefore retains its real line relationship.
- Strings are not recognized inside comments and comments are not recognized in
  string text. Normal comment lexing resumes inside `${...}`.

## 8. Punctuation and operator tokens

### 8.1 Complete source-spellable inventory

| Category | Tokens |
|---|---|
| Delimiters | `(` `)` `[` `]` `{` `}` |
| Separators and labels | `,` `:` `;` |
| Access and spread | `.` `...` |
| Declaration/arm punctuation | `=` `=>` *(the term-level arrow: a lambda's and a `match`/`catch` arm's. It is not a type token — Effects §2)* |
| Type arrows | `->` `->^` `->~` `->!` `>->` `>~>` `>~>^` `>^>` `>^>~` *(roles: Effects §2 — `->` pure and cannot fail, `->^` may fail, `->~` impure and cannot fail, `->!` impure and may fail; the five following arrows name between their `>`s the colours that are only as effectful as what the signature is handed, `-` both, `~` the world colour, `^` the fail colour, and after them a colour the function does on its own account)* |
| Call marks and the reading | `!` `^` `~` `?` *(Effects §3.1: `^` may fail, `~` impure and cannot fail, `!` both; `?` reads a call's failure as `Option`, after `~` for a world call, `~?`; grammar — glued on both sides, against the callee and against the argument list's `(`, or glued at a `\|>` stage's end — is the parser's, Effects §3.2)* |
| Arithmetic and concatenation | `+` `-` `*` `/` `**` `++` |
| Fraction | `//` *(Operators §6.4; a structural form, not division)* |
| Comparison | `==` `!=` `<` `>` `<=` `>=` |
| Range | `..` |
| Pipe | `\|>` |
| Assignment | `:=` |
| Union/or-pattern bar | `\|` |
| Wildcard | `_` |

`<` and `>` are the same physical tokens in comparisons and angle-bracket type
binders; the parser owns the contextual distinction. Braces always delimit records,
never blocks. Semicolon is a real separator token, never a terminator.

### 8.2 Maximal munch

At a position where several listed tokens share a prefix, the lexer chooses the
longest valid token. Important cases:

```text
...  before  ..  before  .
**   before  *
//   before  /
+++  means ++ then +
|>   before  |
>~>^ >^>~  before  >~> >^>  before  >
>->  before  >
->!  ->^  ->~  before  ->  before  -
!=   before  !
<= >= == != := =>  before their one-character prefixes
--     is handled before every token that begins with -
{-     is handled before {
-}     is detected (Comments §3) before -
/*  */  (*  *)  are detected (Comments §3.1) before //, /, *, and (
```

Maximal munch does not combine adjacent valid tokens into an unlisted one. `--` is
not two minus tokens: it begins a comment (Comments §2), so `x --1` is `x` followed
by a comment, and a subtraction of a negative is written with a space, `x - -1`.
*(Corrected for #355 — this paragraph previously said `->` is `-` then `>` and
that source type arrows do not exist; the token had in fact shipped with explicit
function-type annotations, and Effects §2 now gives it its role.)* `->` in
expression position receives the parser's targeted diagnostic; it is one token
everywhere. `!->` is not a token and cannot become one: the mark trails the
arrow it colours, on arrows exactly as at calls (Effects §2.3). The munch that
matters for the coloured arrows is `->!`, `->^` and `->~` before `->`, the following
arrows before `>`, and `>~>^` and `>^>~` before `>~>` and `>^>`. Each following arrow
begins with a token, the comparison `>`, and needs all of its characters, so `x >-1` is
still `>`, `-`, `1`, and `x >~y` is `>`, `~`, `y`. A following arrow names each colour
once, so `>->~`, `>->^`, `>~>~` and `>^>^` are no tokens: `>->~` is `>->` followed by
`~`, which begins no type, so the parser reports the type it expected there.

The lexer special-cases well-known forbidden symbolic logic runs so the user gets one
useful error: `&&` and `||` point to `and` and `or`; a `!` in prefix-expression
position points to `not` *(position-selected by the parser since #355 made `!` a
call-mark token — the same lexer/parser division as §4.1's reserved words; a mark
anywhere other than its grammatical seats gets Effects §9's mark-position
error)*. `||` must not be accepted as two pattern bars. The comment spellings of
other languages — `/*`, `*/`, `(*` and `*)` — join this family with Comments
§3.1's redirects. A `//` meant as a comment is the parser's to refuse, as a prefix `!`
is: with nothing to its left, or with a syntax error after it on its line (Comments
§3.1); a run of slashes lexes as `//` tokens, an odd last slash a `/`.

### 8.3 Not tokens

The following are deliberately absent: `%`, `&`, `@`, `#`, backtick, backslash
outside a string, `&&`, `||`, `::`, `??`, `?.`, `..<`, compound assignments,
increment/decrement, and every user-invented punctuation run. `&` stays absent
with the bitwise operations in the language: those operations are the words
`band`, `bxor`, and `bnot` (`bitwise.md`). `^` and `~` are tokens only as marks
(§8.1), never operators, so each takes §10's bitwise redirect where an operator
would stand, and `^` between a callee that is not a function and a parenthesized
expression, `x^(y + 1)`, takes it too.
*(`->` and the marks `!`, `^`, `~` and `?` are §8.1 tokens: `->` the type arrow,
the marks the call marks and the reading. `?` is a token only for the reading:
`??` and `?.` are no tokens, and are not optional chaining or coalescing. A
reading takes the mark's fail part, so `!?` and `^?` are no readings: `f~?(x)`
reads a `!` call, and `f?(x)` a `^` call (Effects §3.1). Maximal munch does not
combine a mark and a dot into an unlisted token: `(x)name!.field` is a marked
construction followed by field access, while `(x)name?.field` meets `?.`, which
is no token, and two adjacent marks form no valid suffix construction, `~?`
excepted. The coloured type arrows `->^`, `->~`,
`->!` and the five following arrows are §8.1 tokens and `=>!` is not; the mark following `->` in
`->!` is part of that one token and never a mark token in its own right, so
`->!` is not an arrow beside a stray bang.)*

Where every character of a run is independently valid (`+=`, `->`), the lexer
may emit those valid component tokens and let the parser issue the form-specific
diagnostic. A character with no token begins one invalid-character diagnostic and is
then consumed. Repeated characters belonging to one familiar forbidden spelling
should be consumed together when that produces the targeted diagnostic above.

## 9. Physical token stream

The physical lexer returns a `Lexed.File` containing:

- the source file identity;
- code tokens with exact half-open spans;
- physical newline facts outside composite strings, including the actual line-ending
  span and the next code token's real column;
- an explicit EOF token at the source length; and
- diagnostics accumulated without throwing away later tokens.

The code-token kinds are exactly:

1. `NonUpperName`, `UpperName`, and the hard-keyword kinds from §4.1;
2. `Integer`, `BigInt`, `Float`, `Dec`, and composite `String`;
3. every punctuation/operator/wildcard kind from §8.1; and
4. `Eof`.

Whitespace and comments are trivia, not code-token kinds. Contextual words are
`NonUpperName`. `VOPEN`, `VSEP`, and `VCLOSE` do not occur in `Lexed.File`; the layout
pass alone creates them in `LaidOut.File`. The parser must never consume this physical
stream directly.

Every successful token has a non-empty span except EOF. Every lexer loop either
advances its UTF-16 offset or finishes. A malformed token may be represented in an
implementation-private recovery form, but it is never part of the public successful
token inventory and the lexer must not report the same source code unit twice.

## 10. Required lexical diagnostics

| Situation | Message shape / recovery |
|---|---|
| Tab in leading whitespace | "indentation uses spaces; tabs are not allowed here"; replace with spaces |
| Unsupported whitespace | name the codepoint; replace with U+0020 when appropriate |
| Unpaired surrogate / invalid UTF-8 | "Hexagon source must be valid Unicode" |
| BOM away from offset zero | "a byte-order mark is only allowed at the start of a file" |
| Continuation-only or otherwise invalid name initial | state that the character cannot begin an identifier |
| Reserved `__` prefix | "names beginning `__` are reserved for compiler-generated code" + rename fix-it *(position-dependent: the foreign side of an FFI `as` alias is exempt, and an extern declaration's unaliased name seat takes FFI Part 4 §3.2's alias rewrite instead of the rename — the lexer emits the token, the parser selects the message, §4.1/§4.2's division)* |
| Literal bidirectional control | reject it; in a string suggest an explicit Unicode escape |
| Hard keyword in a bare name position — a lambda, tuple, constructor, `for`, or `catch` binder, a pattern declaration's name, a member-block item's name, a declared `true`/`false` (§4.4) | "`WORD` is reserved and cannot be used as a name" — including `true`/`false`; **no constructor fixit in this position** (`let True = ...` would be a refutable pattern, a second error) *(#147; position-dependent rows: the lexer emits the token, the **parser** selects the message — §4.1/§4.2's division)* |
| Hard keyword naming a local or parameter-like name in a name seat (§4.4) | "`type` is reserved; a local or parameter name is only ever written bare — choose another name" |
| Unexported module-level declaration named with a hard keyword (§4.4) | "`match` is reserved; a declaration named `match` is reached only through a dot, from an importer or on its home type — export it, or choose another name" |
| Hard keyword as a pun (§4.4) | "`type` is reserved; write the field out: `{type = …}`" |
| Bare keyword whose spelling the module declares as a term (§4.4) | the seat's parse error adds a note: "this module's `match` is reached only through a dot, from an importer or on its home type" |
| `true`/`false` in value position | "`true` is reserved; Bool's constructors are `True` and `False` — write `True`" (resp. `False`); one-token fixit *(#147, §4.1; selection is parser work, same note as above)* |
| Malformed `_` in a number | "`_` in a number must have a digit on both sides" |
| `.5` / `1.` | suggest `0.5` / `1.0` |
| `.5d` / `5.d` intended as a Dec literal | one diagnostic for the malformed joined form; suggest `0.5d` / `5.0d`, preserving the suffix |
| Exponent notation with `d` (`5e2d`, `5.00e2d`) | one diagnostic: Dec literals do not allow exponent notation; do not accept a Float plus identifier |
| Uppercase base prefix (`0X`, `0O`, `0B`) | name the prefix; lowercase fix-it (`bitwise.md` §8) |
| Malformed non-decimal literal (`0x`, `0b102`, `0o8`, `0x1.5`, `0x_FF`, `0xFF_n`) | one malformed-numeric-literal diagnostic; consume the joined run |
| Bare integer over safe range | Numeric Literals message + `n` fix-it in expressions; in patterns retain recovery syntax and select the repair by the position's type (Pattern Matching §2.5); literal extern enum members get the range error without a repair (Foreign Enums §2.4) |
| Float overflow | "Float literal is too large; use `Float.infinity`" |
| Invalid literal suffix | consume the joined run and name the invalid suffix |
| Unknown string escape | list or point to the supported escapes |
| Invalid `\u{...}` | require 1–6 hex digits naming a Unicode scalar value |
| Bare `#{` in a string | required future-reservation message + `\#{` fix-it |
| Unterminated string/interpolation | point at the opener; recover at EOF |
| Unterminated/unmatched block comment | Comments §5 messages verbatim |
| Comment spellings of other languages: `/*`, `*/`, `(*`, `*)` | Comments §5 redirect messages verbatim |
| `//` with nothing to its left, or with a syntax error after it on its line | Comments §5's messages: "a fraction needs a top; for a comment, write `--`", and the note "for a comment, write `--`" on the syntax error — the parser selects both, since `//` is a token *(#1542)* |
| `&&`, `||` | suggest `and`, `or` respectively |
| `&` | invalid character, with a redirect: `band` (`bitwise.md` §9) |
| `^`, `~` where an operator would stand, and `x^(y)` on a callee that is not a function | the redirect: `bxor` (and `**` for a power), `bnot` respectively (`bitwise.md` §9) — the parser selects it, since each is a mark token (§8.3) |
| `!?` or `^?` after a callee | "a reading takes the mark's fail part: write `f~?(x)` for a call that is impure, `f?(x)` for one that is pure" (Effects §3.1) |
| `??`, `?.` | "Hexagon has no optional chaining or coalescing: `Option.defaultValue`, `Option.map`, or a `match`" |
| `!` in prefix-expression position | suggest `not` — the parser selects the message now that `!` is a token *(#355; §8.2)*; a mark outside its grammatical seats gets Effects §9's mark-position error instead |
| Any other invalid character | name the character and codepoint; consume it once |

There is no warning tier. Every row is either accepted source or a hard error.

## 11. Acceptance inventory

```hexagon
let café2 = 1_000 -- Unicode NonUpperName + Integer
let 用户 = "小明" -- caseless-script NonUpperName
let $税率 = 0.10 -- JavaScript-compatible `$` start
let _折扣 = 5 -- `_name` is a name; bare `_` remains wildcard
record Résultat(a) = { value: a } -- Unicode UpperName
record T用户 = { 名字: String } -- uppercase role by ordinary Latin prefix
let greeting = "Hello ${name}." -- one composite String token
let lines = "first\r\nsecond" -- escapes retain explicit CRLF
let multi = "first
second" -- physical newline contributes one \n
let n = 1..10 -- Integer, Range, Integer
let mask = 0xFF_FF band 0b1010 -- Integer, NonUpperName, Integer
let big = 0x1F_FFFF_FFFF_FFFFn -- a BigInt in hexadecimal
let subtract = x - -1 -- x - (-1); the space keeps the second minus out of a comment
let kept = x --1 -- kept is x: the comment begins at the dashes
let quiet = {- inline -} 2 -- a block comment is trivia
let third = 1//3 -- Integer, Fraction, Integer
for x in xs do visit(x) -- `do` is a hard keyword (§4.1)
match value with -- `with` is a NonUpperName, closing the head (§4.2)
    Some(x) | None as whole when ready => whole
```

Rejected lexically:

```text
let __temp = 1      -- compiler prefix is reserved (parser-selected, §10)
let 😀 = 1           -- emoji is not an ECMAScript identifier start
let x = .5          -- write 0.5
let x = 1.          -- write 1.0
let x = 0XFF        -- the base prefix is lowercase: 0xFF
let x = 0b102       -- 2 is not a binary digit
let x = 1__0        -- digit required on both sides of `_`
let x = "\q"        -- unknown escape
let x = "#{value}"  -- reserved; write "\#{value}" for text
a && b              -- write `a and b`
(* note *)          -- OCaml block comment syntax: write `{- note -}`
-}                  -- unmatched `-}`: no block comment is open
```

Rejected by the parser, `//` being a token:

```text
// note             -- a fraction needs a top; for a comment, write `--`
let y = 2 // a note -- the syntax error at `note`, with "for a comment, write `--`"
```

## 12. Decisions log

| Decision | Where |
|---|---|
| Strict Unicode source; optional initial BOM; LF/CRLF/CR; UTF-16 positions | §2.1 |
| Only space/tab horizontal whitespace; leading tabs error, interior tabs legal | §2.2 |
| ECMAScript 2024 identifier repertoire with pinned Unicode 17 tables | §3 |
| Uppercase-start/non-uppercase-start classification; exact spelling equality | §3.1 |
| Bare `_` wildcard; leading `__` reserved *(widened from `__hex_`, #425)*; escapes/apostrophes excluded; bidi controls rejected | §3.2 |
| Complete hard/contextual/not-keyword tables; `finally` reserved | §4 |
| *(#1014)* Keywords reserve bare seats only: a hard keyword is an ordinary name in the dotted, label, and declaration-name seats (an exhaustive table, decided by neighbouring tokens before layout); a keyword-named module-level declaration must be exported; parameter-like and local names, puns, member-block items, and pattern-declaration names refuse it; `true`/`false` never name a declaration | §4.4 |
| `true`/`false`: hard keywords, redirect-only (no values); position-aware diagnostic — constructor fixit in value position, none in name position; `True`/`False` are ordinary `UpperName`s | §4.1, §10 (#147) |
| Decimal numeric grammar, required digits around `.`, exact suffix rules | §5 |
| Composite string token; interpolation recursively lexed but layout-suppressed | §6.1 |
| Complete escape set; source newlines normalize to semantic LF | §6.2 |
| Comments are trivia; nested forms and diagnostics inherited unchanged | §7 |
| *(#1538)* `--` begins a comment and is never two minus tokens; `{-` begins a block comment ahead of `{`; a stray `-}` is an error; `//`, `/*`, `*/`, `(*` and `*)` are detected redirects | §7, §8.2, §10 |
| *(#1542)* `//` is a token, the fraction operator, munched before `/`; its comment refusals move to the parser — with nothing to its left, and as a note on a syntax error after it on its line | §7, §8.1, §8.2, §10, §11 |
| Closed punctuation/operator inventory and maximal-munch rules | §8 |
| `->` corrected into the inventory (shipped with function-type annotations; Effects §2 names its role); the call mark `!` added for #355 (`?` is no token, #1144); the marked type arrows `->?`/`->!` replace `=>`/`=>!` for #405, leaving `=>` a term-level token only; a mark never begins a token, so `!->` is impossible by munch; prefix-`!` keeps the `not` redirect, parser-selected | §8.1–§8.3, §10 (#355, #405) |
| The follows arrow is `>->` (#1151, #1145): `?` leaves the arrows and is no token at all, and `>->` stands ahead of `>` by munch | §8.1–§8.3 |
| Nine type arrows (Effects §2): the following arrows `>~>`, `>~>^`, `>^>` and `>^>~` join `>->`, each colour named once, the longest first by munch | §8.1–§8.3 |
| Two colours (Effects §1): the type arrows `->^` and `->~` join §8.1; `^`, `~` and `?` are tokens, `^` and `~` the fail and never-fails marks and `?` the reading, never operators, so `^` and `~` keep their bitwise redirects where an operator would stand; `!?` and `^?` are no readings; `attempt` and `assume` are hard keywords (the body forms, Exceptions §8.2–§8.3); `fault` is contextual, at a declaration head and as a whole catch arm's kind pattern | §4.1, §4.2, §8.1–§8.3, §10 |
| Exact physical token families; virtual layout tokens excluded | §9 |
| No warning tier; malformed tokens advance and recover | §10 |
| `pure` and `conduit` leave the contextual table — ordinary names again; the arrow a callable extern row writes says what they claimed (FFI Part 4 §4.5, #869) | §4.2 |
| `pure` and `conduit` take no report of their own before an extern row's keyword (#1185); FFI Part 4 §4.5 | §4.3 |
| `bnot` hard; `band`/`bor`/`bxor` contextual in the operator seat after a complete operand; `0x`/`0o`/`0b` integer literals, lowercase prefix, `n` suffix only; `&`/`^`/`~` redirect to the words (`bitwise.md`) | §4.1, §4.2, §5, §8.3, §10 |
| *(#1573)* `do` is a hard keyword, the closing word of a `for` or `while` head; `with` stays contextual and gains a second seat, directly after a `match` head's complete scrutinee, where it closes the head (Lexer & Layout §2.4); `let with = 3` and `.with(…)` keep their meaning | §4.1, §4.2, §11 |
| *(#1666)* `assert` is a hard keyword, the body form that checks a condition (Exceptions §8.7); a program's own `assert` stands only in §4.4's name seats, where each refusal names its rewrite | §4.1 |
