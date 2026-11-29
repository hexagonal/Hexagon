# Hexagon Spec: Products

**Status:** Decided (July 2026). Amended 2026-11-16 (#1594): a tuple or record literal ends with a comma as every list in brackets may, and Lexer & Layout §7 owns the rule (§3.1).
**Scope:** Tuples, structural records, row polymorphism (as far as the user can see it), the nominal `record` declaration, field access, the `with` update and the bare copy `{ ...p }`, construction punning, destructuring (as the pattern grammar's degenerate case), JS emission and `.d.ts` shapes.
**Not in scope:** `union` (own spec), the full pattern grammar and binder rules (Pattern Matching; Statements §5 for binder class), the constraint mechanism and derivation invocation (Constraints §4.5; this doc fixes structural-instance *semantics*), `type` aliases and the shared declaration-header grammar (Declarations Preamble §§2–3), row-unification internals (this doc fixes observable behaviour), block/layout/`;` rules (Lexer & Layout spec).
**Companions:** Functions spec (arity, `()`, no tuple↔args conversion), Primitive Types spec (§7 Show, §9 Unit), Pattern Matching (§6.3/§6.5/§9 — destructuring, lambda-head patterns, punning), Method Syntax (§3.4–§3.5 — `itemN` and fused dot calls in the resolution table), Collections Part 2 (`Hash`), Lexer & Layout §7 (the trailing comma), FFI Part 7 (export faces).

---

## 1. Doctrine

- **Positions → tuple. Names → record.** Exactly one anonymous positional product and one anonymous named product. No named tuple elements (§2.2); no positional record syntax.
- **Structural records are row-polymorphic; the row machinery is hidden.** Rows are an inference phenomenon. Users never need the word "row"; annotators see only `...` (§4).
- **`record` is an erased nominal wrapper over a closed row.** Nominal at typecheck; the same POJO at runtime; structural at the `.d.ts` boundary (§5).
- **The unifier never unfolds a nominal record name.** Nominal↔structural crossings are explicit terms: `{ ...p }` out, the constructor in (§5.3). This preserves principal types and keeps `honor` coherence anchored to names.
- **Braces mean records, always** — type and term position, never blocks. Blocks are pure layout (Lexer & Layout spec).
- **`:` types; `=` binds** (§8 correction record). A record *type* gives each field a type: `{ x: Float }`. A record *term* — literal or pattern — binds each field: `{ x = 1.0 }`, `{ x = p }`. This makes `:` *classify* everywhere in the language — "is of type" in annotations and record types, "with these obligations" in constraint binders (`<a: Ord>`, Constraints §1) — and `=` mean "binds" everywhere it appears (`let`, `fun`, `honor`, record fields); the token, not the position, tells the reader which kind of braces they are looking at.
- **`with` updates; `...` only where it tells the truth** (§9 correction record). Functional update is `{ p with x = 3.0 }` — OCaml's and F#'s spelling exactly. The bare copy and nominal→structural crossing keep `{ ...p }`, because JS's `{...p}` *is* a shallow copy: that borrow is honest. The governing doctrine, stated once and reused for future cases: **borrow JS spelling only where JS semantics hold exactly.**

---

## 2. Tuples

### 2.1 Syntax and typing

```
(1, "a") -- term: 2-tuple
(Int, String) -- type
(1, "a", true) -- arity 3; no upper cap
```

- **Arity 0, or 2 and above — every arity except one.** `()` is the empty tuple, whose type is named `Unit` (§2.7; formerly a primitive — Primitive Types §9 is now the pointer); `(e)` is grouping — there are no 1-tuples (Functions spec §3.1). No maximum arity. *(corrected 2026-07-30, #159 — record §10)* The parenthesized form's element grammar — every element is `expression (: Type)?`, including the ascription reading of the one-element case `(e: T)` — is the Ascription spec's.
- Structural: no declaration; two tuple types unify iff same arity and componentwise unification succeeds. Arity mismatch is reported as such, not as a component error.
- **A tuple literal takes its components' types from the type it meets** (Functions §4.3's literal forms, #1066): where the expected type is a tuple of the literal's arity, each component is checked against its part, so `let p: (Dec, Dec) = (n, 0.5)` widens `n : Int` and promotes `0.5` (Numeric Literals §5.1). As a call's argument, a tuple literal is read into the call's argument list, its components at the callee's type variables joining the call's sibling groups (Functions §4.3's argument spine, #1096).
- Immutable, like everything else.
- **No tuple↔argument-list conversion in either direction** (Functions spec §5 is authoritative). `plus(t)` where `t = (3, 7)` is an arity error with a destructuring hint.
- This distinction remains visible in displayed types: `((A, B)) -> C` takes one
  tuple, while `(A, B) -> C` takes two arguments (Functions §5.1).

### 2.2 No named elements (decided)

C#-style `(x: 1, y: 2)` is a **parse error** with the hint: "tuples are positional; for named fields use a record: `{x = 1, y = 2}`." Rationale: records already are the anonymous named product; a second one with subtly different semantics is pure confusion surface. The mechanism moved with the Ascription spec — the element colon is now grammar, so the failure is the type parse (`1` is a term where a type must stand) — while this error and its hint stand; `(x: Int, y: String)` is that spec's tuple of ascribed components, not named elements.

### 2.3 Positional access: `itemN`

```
t.item1 -- first component (1-based)
t.item2
```

- `itemN` for N ≥ 1, resolved **type-directed**: dot-access on a tuple-typed receiver interprets `itemN` positionally. `itemN` is **not a reserved word** — a record may have a field literally named `item1`, and on a record-typed receiver `r.item1` is ordinary field access. No overlap: no type is both tuple and record.
- `itemN` participates in Method Syntax's dot-call resolution table (§3.4 there): `t.itemN(args…)` is the positional access followed by an ordinary call, and the component must be callable; all positional-access rules below apply unchanged.
- Errors: `item0` → "tuple components are numbered from 1"; N > arity → "this tuple has K components; there is no itemN".
- **Emission: `t.itemN` → `t[N-1]`.** Accessor names are 1-based (language-facing); array indices are 0-based (emission-facing). The off-by-one lives in the emitter and nowhere else — same shape as the LSP column conversion.
- `itemN` does **not** participate in row polymorphism. It is positional sugar, not a field; you cannot abstract over "anything with an `item1`". Tuples are not rows.

### 2.4 Destructuring (the pattern grammar's degenerate case)

```
let (x, y) = t
let (a, _, c) = triple
let ((a, b), c) = nested -- nested irrefutable patterns: legal (Pattern Matching)
```

- The pattern's arity must equal the tuple's arity (compile error otherwise, same report as §2.1).
- `_` discards a component; it binds nothing and may repeat.
- **Tuple destructuring is the degenerate case of the full pattern grammar** (Pattern Matching §2/§6.3): nested irrefutable patterns ship. Refutable patterns at `let` receive the Pattern Matching §5 irrefutability error.
- **Lambda parameters accept irrefutable patterns** under Pattern Matching §6.5's depth rule: `(x, y) => e` remains a two-parameter lambda, permanently; `((x, y)) => e` is one tuple-destructured parameter. That spec owns the rule and its diagnostics.
- **Every name a `let` pattern binds is a sequential binder** (Statements §5/§5.4): it may not reuse a name in scope, nor one whose definition is in progress (Statements §5.1). Arm and lambda-head positions bind head binders; class is positional, never pattern-determined.
- Value-restriction interaction: a tuple of syntactic values is a syntactic value (Functions spec §8.2); destructuring a `let`-bound tuple generalises each binding normally under the same rules.

### 2.5 Constraints

Componentwise, at every arity, via **automatic compiler-derived structural instances — and user-closed**: users cannot write instances for tuples (Constraints §4.5/§9.3; structural types have no constructor to key on and no home module). This doc fixes the semantics:

- `Eq`: component-wise conjunction; defined iff every component type has `Eq`.
- `Ord`: lexicographic, left to right; defined iff every component has `Ord`.
- `Show`: `show (1, "a")` is `"(1, a)"` — parenthesised, comma-separated, components via their own `show` (display semantics per Primitive Types §7; note `String` shows bare).
- `Hash`: structural, automatic, registered to **Collections Part 2** (its algorithm and its consistency-with-derived-`Eq` rule live there, not here).
- Derivation is structural at any arity — generated by the compiler, not a family of per-arity instances.
- **Arity 0 (`Unit`, §2.7) is the vacuous case of each rule** *(added 2026-07-30, #159)*: `Eq` is constantly `true`, `Ord` constantly `Equal`, `show ()` is `"()"`, `Hash` a constant (`0`). These are the same answers the primitive-era fiat rows decreed — verified per operation at ruling time (`decisions-ml-dialect-unit-2026-07.md` §5) — so the reclassification changed no observable output. "Defined iff every component has the constraint" is vacuously satisfied, so `Unit` carries all four unconditionally; neither `Num` nor `Signed`, as for every tuple.

**Implementer note (a component means its instance):** "every component has `C`" is discharged by the component type's **own instance** — for a nominal component, the unique coherent `C` instance, whether hand-written, derived, or compiler/runtime-provided (Collections Part 2 §4.4); for a structural component, the automatic structural instance of this section, recursively. This holds wherever the componentwise rules apply: a `derives` body (records via §3.4/§5.2, unions via Unions §7's mirroring of these rules) or a structural use site (`(m1, n) == (m2, n)`). A structural *re-derivation* that reaches into a nominal component's representation is not an implementation of these rules — it silently ignores the component's own instance and pierces `opaque` (#278). The checker selects the component instances when it discharges the demands; emission must render that same selection. Shortcuts are licensed by Operators §5.1's fast-path criterion — only where the emitted operation provably preserves the selected instance's semantics. That covers: primitives (no user instance is writable, Constraints §5.3); `Bool` (likewise unwritable, and the #147 pin makes the native answers the derived instances' answers); and inlining a component instance that is itself *derived* (the expansion is that instance's own body). `Hash` is no exemption: component hashes come from component instances too — a `Set(a)` or `Map(k, v)` component hashes by its provided permutation-invariant instance (Part 4 §8.4), never by a representation walk. What Part 2 §3.2 separately licenses is the *unspecified combine*, which is what permits flattening across components whose `Hash` is itself derived.

### 2.6 Emission

| Hexagon | JS | `.d.ts` |
|---|---|---|
| `(1, "a")` | `[1, "a"]` | `[number, string]` (TS tuple type) |
| `t.item2` | `t[1]` | — |
| `let (x, y) = t` | `const [x, y] = t;` | — |
| `()` | `undefined` | `void` (return position), `undefined` elsewhere (§2.7, #159) |

Plain arrays, no wrapper, no tag — the natural unboxed representation of a positional product, zero-cost at the JS boundary; that the `.d.ts` face is exactly the TS tuple type a hand-written declaration would use is a valued outcome, not the ground *(re-grounded 2026-07-29, #147; `decisions-ml-dialect-bool-2026-07.md` §1.1)*. Wildcard destructuring emits JS array-destructuring holes (`const [a, , c] = t;`) or positioned indexing, emitter's choice — prefer whichever reads better case-by-case.

**The representation rule is arity-indexed** *(added 2026-07-30, #159)*: at arity ≥ 2, the array above; at arity 0, `undefined` — a positional product with no positions has nothing to box, and `undefined` is JavaScript's spelling of nothing, so a `Unit`-returning function is a JS function that returns nothing. This is a clause of the structural representation rule, not a #147-style pin: there is no declaration to privilege and no exception being carved (`decisions-ml-dialect-unit-2026-07.md` §4). Its safety condition — nothing consumes a tuple arity-generically at runtime — was audited at ruling time; parameter-list polymorphism (Functions §5.2, post-v1) is the pre-registered reopener.

### 2.7 The empty tuple is `Unit` (#159)

*(Added 2026-07-30; ruling `decisions-ml-dialect-unit-2026-07.md`, which governs until consolidated.)* `Unit` — formerly a primitive (Primitive Types §9, now the pointer) — is the **arity-0 tuple**: an ordinary member of this section's family in every semantic respect. `()` is its literal and its (irrefutable, arity-0) tuple pattern; its four constraints are §2.5's automatic structural instances at the vacuous arity; `.itemN` on it reports §2.3's arity error with K = 0; a `match` on it is exhausted by the `()` arm through the ordinary tuple clause (Pattern Matching §7.1); its representation is §2.6's arity-0 clause.

Two rules about the *name*:

- **`Unit` is the type's only spelling, and `()` is not a type expression.** In type syntax, parens remain exactly what they are today: grouping `(T)`, tuple types at arity ≥ 2, and function-type parameter lists — where `() -> T` is the zero-parameter domain, *not* a function taking `Unit` (Functions §5.3, whose thunk/`Unit`-taking distinction this rule is load-bearing for; SML-style single-parameter functions were re-rejected 2026-07-30). A bare `()` in type position gets the §6 redirect. The value-spelled-`()`/type-spelled-`Unit` asymmetry is SML's and OCaml's exactly.
- **`Unit` is a compiler-known name, not a prelude declaration.** Structural types have no declarations and no home module (Modules §2), so nothing here uses or needs the `Bool.hex` machinery of #147 §3.5. Diagnostics and the pretty-printer say `Unit`, never "0-tuple" or "empty tuple" — the classification is spec vocabulary, like "row" (§4).

---

## 3. Structural records

### 3.1 Syntax

```
{ x: Float, y: Float } -- type: closed row (exactly these fields)
{ x = 1.0, y = 2.0 } -- literal
{} -- the empty record (type and value); never a block
r.x -- field access
{ r with x = 3.0 } -- functional update (§3.3)
{ ...r } -- bare shallow copy; the §5.3 crossing
```

- `name: Type` in type position / `name = expr` in term position, comma-separated, braces (§1 doctrine; §8 correction record). Field names are non-uppercase-start identifiers (term-level names, Functions spec §2 case rule), and a hard keyword is one: a field name is a label seat, and its access a dotted seat (Lexer §4.4), so `{ type: String }`, `{ type = "click" }`, and `ev.type` describe the JavaScript objects that carry such keys *(#1014)*.
- **Construction punning ships** (Pattern Matching §9): `{ x, y }` in value position is `{ x = x, y = y }`, and it composes with update — `{ p with x }` is `{ p with x = x }` (legal OCaml, same expansion). A pun names a binding bare, so a keyword field is written out — `{ type }` is refused naming `{ type = … }` (Lexer §4.4). Term-level only; `{ x }` in *type* position remains an error ("record types need field types"). The emitter uses JS shorthand whenever a field key and its emitted value are the same identifier, whether the Hexagon source used `{ x }` or the equivalent `{ x = x }`. **No** computed keys, methods, getters, or spread forms in term braces beyond the bare copy `{ ...p }` (§3.3/§5.3).
- **A tuple or record literal may end with a comma** after its last element or field, as every list in brackets may (Lexer & Layout §7): `{ x = 1, y = 2, }`, `(1, "a",)`. Tuple and record types and patterns take it too. The tuple arity and empty-record rules are unchanged: a comma makes no one-item tuple, so `(1,)` is refused (§2.1), and so is `{,}`.
- **A record literal takes its fields' types from the structural record type it meets** — an annotation's, a parameter's, one handed on, or a nominal record's definition row at its constructor (Functions §4.3's literal forms, #1066): `Point({ x = n, y = price })` at `record Point = { x: Dec, y: Dec }` widens `n : Int` into the `Dec` field. As a call's argument, a record literal is read into the call's argument list likewise (Functions §4.3's argument spine, #1096).
- Duplicate field names in one literal or type: compile error.
- Field order is **not significant** to the type: `{ x: Float, y: Float }` and `{ y: Float, x: Float }` are the same type. (Emission order: as written in the constructing literal; see §3.5.)
- Braces never mean blocks — see the Lexer & Layout spec for the `x => { ... }` diagnostic this requires.

### 3.2 Field access

`r.x` requires the checker to know `r`'s type has field `x`:

- Concrete (closed row, or nominal per §5): checked against the known fields; missing field is a compile error naming the record's known fields. For a nominal record the fields are known wherever the type reaches — visibility is the home declaration's alone (transparent everywhere, or `opaque` there; Modules §4.2) — and the accessing module's imports never enter the judgment.
- Unknown (`r` is a fresh tyvar, e.g. an unannotated parameter): access **constrains** `r`'s type to a record containing `x`, with a fresh hidden tail — this is where row polymorphism does its silent work. `let getX(r) = r.x` infers the row-polymorphic type with no annotation (§4).
- The **fused dot-call form** `r.name(args…)` resolves from what the program's text decides about `r`'s type (Method Syntax §3): on a subject the text decides is a structural record it is a field call; on one the text does not decide it is refused, and the **record spelling** `(r.name)(args…)` — field access, then a call — carries Tier-0 row inference (Method Syntax §3.6). Bare `r.name` is field access always, by grammar.

### 3.3 Functional update `with` — and the crossing

`{ p with overrides }` — `{ p with x = 3.0 }`, `{ settings with port = 8080, host = "::1" }` (§9 correction record; formerly spelled `{ ...p, x = 3.0 }`):

- **Update semantics (unchanged by the re-spelling):** every overridden field must already exist in the head's type, and its override meets the field's type there: the head's field type is the override's expected type (Functions §4.3, #1066), so a value enters it as at any seat — `{ p with x = n }` widens `n : Int` into a `Dec` field. Field *addition* is a compile error: "record update cannot add fields; `p` has no field `z`". Result type = the head's type — structural in, same structural type out; nominal in, nominal out (§5.3). Duplicate override fields: the §3.1 duplicate-field error.
- **Head, v1: a dotted path** — a bare name or a dot-separated path through modules or fields (`p`, `Config.default`, `p.position`). Any other head expression is a parse error with the fixit "bind the base first: `let base = f(x)`"; may be relaxed later. At least one override is required — `{ p with }` is a parse error whose hint names the bare copy (`{ ...p }`) as the no-override spelling. A dotted head updates the record *it names*: `{ p.position with x = 3.0 }` builds a new *position* record — the head's type, never `p`'s — there is no nested-update form.
- **`with` is a contextual keyword** (lexer spec §4.2, precedent `when`): it lexes as an ordinary `NonUpperName` and is recognized only between an update head and its overrides. Fields and bindings named `with` stay legal — `{ with = 3 }` is a field, `{ with }` a pun, `{ with with x = 3 }` an update whose head is named `with`; all resolve at the same decision point — and, decisively, JS's real `with` members stay spellable at the FFI boundary (ES2023 `Array.prototype.with`, the same operation on arrays — a `method with(...)` in an extern class must remain writable).
- **Parse: one token past the head path**, the same decision shape punning already needs. After `{`, a name (or dotted path) followed by `with` opens an update; a name followed by `=`, `,`, or `}` is a field or pun. Punning composes: `{ p with x }` is `{ p with x = x }` (§3.1).
- **The bare copy `{ ...p }` keeps its spelling** — no longer update's degenerate case but its own form: the shallow copy and the nominal→structural eliminator (§5.3). Kept deliberately, not residually: JS's `{...p}` means exactly a shallow copy, so the borrow is honest — §9's doctrine. On an already-structural `p` it is a plain shallow copy of the same type (legal, occasionally useful, harmless).
- **What no longer exists: spread-spelled update.** `{ ...p, x = 3.0 }` is a parse error with a permanent fixit (§6). The former v1 shape restriction — "exactly one spread, and it comes first" — retires as legislation because the grammar can no longer express the violations: the restriction became the shape of the syntax. The *diagnostics* do not all retire with it: `{ ...a, ...b }` — JS's merge idiom, the spread habit most likely to be typed — keeps a targeted §6 row of its own rather than falling to a generic parse error.
- **Emission: the idiom translates.** `{ p with x = 3.0 }` emits `{...p, x: 3.0}` — the JS spelling of exactly this operation, shallow copy with field replacement. Head → spread, overrides → fields, override order preserved; the structure is preserved even though the spelling is not (§3.5, §9.2).

### 3.4 Constraints

Same structural derivation story as tuples (§2.5), fieldwise — automatic, compiler-derived, user-closed; `Hash` registered to Collections Part 2: `Eq`/`Ord`/`Show` defined iff every field's type has them. `Ord` over structural records is field-name-lexicographic then value-lexicographic; nominal records receive it only by explicit opt-in (Constraints §4.5). `show {x = 1, y = 2}` is `"{x = 1, y = 2}"`, fields in name order (deterministic regardless of construction order) — `show` prints the literal a Hexagon author would write, so it follows the term separator (§8). This is the "derived structural show for records" that Primitive Types §7 promises.

### 3.5 Emission

Records are **POJOs**: `{ x = 1.0, y = 2.0 }` emits `{x: 1.0, y: 2.0}` — same fields, same order, JS's `:` separator. The governing rule is §9.2's: **the emitter translates idioms, never structure** — the `=`→`:` separator swap (§8) and the `with`→spread update idiom (§3.3, §9) are the complete list. Field order in the emitted literal follows the source literal. `.d.ts`: an inline object type or a named `type`, structurally — `{ x: number; y: number }`.

---

## 4. Row polymorphism (the visible surface)

Three tiers; the word "row" appears in none of them.

**Tier 0 — invisible (the default).** Unannotated code gets row polymorphism from inference alone:

```
let getX(r) = r.x -- inferred: works on any record with field x
getX({ x = 1.0, y = 2.0 }) -- fine
getX({ x = 1.0 }) -- fine
getX({ y = 2.0 }) -- compile error: no field x
```

**Tier 1 — `...` in annotations: "and possibly more fields."**

```
let getX(r: { x: Float, ... }): Float = r.x
```

- An annotation **without** `...` is a **closed** row: exactly these fields. `let f(r: { x: Float }) = ...` rejects `{ x = 1.0, y = 2.0 }` — error message must say the record has *extra* fields and suggest `...` if acceptance was intended.
- Each bare `...` denotes its own fresh, anonymous tail.
- **Where `...` may be written.** In the annotations of a definition Hexagon compiles — a function's parameters and result, a `let`, an ascription, a lambda — where the face a consumer sees is the solved row after the body is checked; in a `type` alias (Declarations Preamble §5), which is a type fragment read wherever it is expanded; and, named, in a constraint member's header, which has no body beneath it to solve a bare `...` (Constraints §2 refuses one there, at any depth and through any alias; a named one is declared, below). Two declarations name every field of their values instead, and `...` — bare or named — **anywhere in their field or slot types, at any depth, and through any alias** (applied or not, and however many aliases deep) is refused at the declaration: a nominal `record`'s field types (§5.1; the definition row itself is closed by its grammar) and a union constructor's payload types (Unions §2.1) — an `exception`'s payload with them, being a freestanding constructor (Exceptions §2). `type Row = { n: Int, ... }` is legal, and `let f(r: Row)` uses it as written; `record H = { r: Row }` is refused at `r`. A declaration's row is **one row for every value of the type**, so a construction that widened it would widen every value of the type at once — including a foreign value of the type arriving at a boundary, where the fields the tail was widened to would cross unseen (FFI Part 1 §5.4 item 7, which refuses `...` at every position of an *extern* declaration and in an exported constraint member's signature on the same ground: a face not derived from a body). A record parameterised by a remainder is a feature this section does not have; today the rewrite is to name the fields, or to give the field the type `JsValue`. Diagnostic, in this section's vocabulary: "a `record` names every field of its values; `r`'s type says the record may have more fields — name them, or give the field the type `JsValue`" (for a payload: "a constructor's payload names every field of its values; this slot's type says the record may have more fields — name them, or give the slot the type `JsValue`"), reported at the field or slot, naming the alias whose own body wrote the tail ("…; `r`'s type — `Row` — says the record may have more fields — …"); an alias that only carries a record written in its argument is not named, so at `type Pair(t) = { first: t, second: t }`, `record H = { r: Pair({ n: Int, ... }) }` draws the plain form, "`r`'s type says …".

**Tier 2 — named tails `...r`: relating two rows.** Needed only to assert two record types share the same unknown remainder:

```
let touch(p: { x: Float, ...r }): { x: Float, ...r } = { p with x = p.x + 1.0 }
```

Non-uppercase-start per the type-variable start-class rule; lowercase `a` remains the display convention. It is scoped like other type variables in the same signature, so it is written only where a signature is: a `type` alias, whose tail is fresh at each use (bare `...` above), may not name one *(#1406)*. Named there, the tail would be no parameter of the alias (Declarations Preamble §3) and, inlined, would join whatever tail of that name the using signature has. The refusal stands at the name, under the Rewrite Rule: "a `type` alias's row tail is fresh at each use, so it cannot be named; write `...` for `...r`", whose applied edit deletes the name, and the alias reads as its rewrite. A name the head also lists as a parameter, and the body uses nowhere else, is used, not unused, and the report adds "and remove the parameter `r`", with no edit, the repair being two. A tail a signature shares between an alias's two uses is written by that signature itself (`{ x: Float, ...r }`). Rarely written; it exists because inferred types must be *displayable* — LSP hover on Tier-0 `getX` shows `{x: Float, ...} -> Float`, or `...a` when a tail is shared across positions. The pretty-printer's output is the ceiling of what a user ever sees.

**A named tail is declared**, as a written type variable is (Functions §4.1). It stands for whatever fields a caller's record has beyond the written ones, so the body may not decide them: inference may not close the tail, grow it with a field the annotation does not write, or join it with another written tail. The face keeps it open, and an exported function's `.d.ts` takes it as a type parameter: exported, `keeps` below faces as `<a>(r: ({ x: number } & a)) => ({ x: number } & a)`. One name is one tail across the whole declaration, as a type variable is (Ascription §3.1): `...a` written in an ascription, a pattern's type, or a local binding's or lambda's annotation in the body names the signature's `...a`. Two declarations' tails are two even when spelled alike, as their type variables are. A constraint member's header and a declared pattern's head each declare one tail per name across the whole header, fresh at every use of the member or the pattern (Constraints §2, Pattern Declarations §2.2). A tail and a type variable are two variables even when spelled alike: `let f(x: a, r: { n: a, ...a }): { n: a, ...a } = { r with n = x }` is generic in a field's type and in the additional fields, separately. A bare `...` is not declared: inference solves it, closing it or adding the fields the body reads, as at Tier 1 — which is why a constraint member's header, with no body to solve it, may not write one (Constraints §2). A record whose tail inference is still solving takes a declared tail where the two meet, so a lambda in a call's argument, which no written face reaches (Functions §4.3), keeps `...a`: `let m(): ({ x: Int, ...a }) -> { x: Int, ...a } = keep((r) => { r with x = 1 })` compiles at `keep : ((b) -> b) -> (b) -> b`, and `m()({ x = 5, y = 2 }).y` is `2`.

```
let keeps(r: { x: Int, ...a }): { x: Int, ...a } = { r with x = 1 } -- fine
let closes(r: { x: Int, ...a }): { x: Int, ...a } = { x = r.x } -- ERROR: closes `...a`

let grows(r: { n: Int, ...a }): { n: Int, ...a } =
    let k = r.xs -- ERROR: `...a` holds no `xs`
    r

let joins(r: { x: Int, ...a }): { x: Int, ...b } = r -- ERROR: two tails made one
let loose(r: { x: Int, ... }): { x: Int, ... } = { x = r.x } -- fine: a bare tail is inferred
```

Each different mistake on a tail is reported once: each field the body grows it by, each different record it is closed at, and its meeting another tail. A mistake already reported is not reported again, so `r.xs + r.ys` at `r: { n: Int, ...a }` is two reports and `r.xs + r.xs` is one. A field's number literal that nothing has typed is shown as the `Int` it defaults to.

- **Closed by the body** — the body, a callee, or a sibling in its recursive knot needs a record of exactly the written fields (`closes`, or `r` passed where `{ x: Int }` is wanted): "`...a` says this record may have more fields, but the body requires exactly `{x: Int}`; write `{x: Int}`, or remove the annotation".
- **Closed at a wider record** — the record the tail meets is closed and has fields the annotation does not write (`let v: { n: Int, ...a } = { n = 1, y = 2 }`, a callee taking `{ n: Int, m: Int }`, or a knot sibling passing `{ x = n - 1, y = 2 }`): "`...a` says this record may have more fields, but here it is exactly `{n: Int, y: Int}`; write `{n: Int, y: Int}`, or remove the annotation".
- **Closed, with a field's type unknown** — where a field's type in the record the tail meets is still unknown, either closed report names the fields alone: "`...a` says this record may have more fields, but the body requires a record of exactly the fields `x`, `y`; name each of them in the annotation, or remove the annotation", or "…but here it is a record of exactly the fields `x`, `y`; …".
- **Grown** — the body needs a field the annotation does not write, as `grows` reads `xs`; a field read is reported where it stands, with a placeholder for each missing field's type (`T`, then `U`, …): "`{n: Int, ...a}` does not name `xs`; write `{n: Int, xs: T, ...a}`".
- **Joined** — two written tails of different spellings must be one (`joins`, or `if c then r else s` at `r: { x: Int, ...a }` and `s: { x: Int, ...b }`): "`...a` and `...b` are written separately, but these records must have the same additional fields; use one name".
- **Two tails of one spelling** — two annotations each declare a `...a` of their own, as two lambdas' annotations do in a declaration whose signature writes no `...a`, and their records must meet. One name would not repair it, so the report does not ask for one: "two written tails, both spelled `...a`, meet here; each annotation's tail is its own, but these records must have the same additional fields; write both as `...`, or remove both annotations".
- **Two members of a recursive knot** — each writes a named tail of its own, under one name or two, and the knot makes them meet. A `fun` block's head declares type variables, never tails, so the two are separate (Functions §7.4): "`...a` written on `f` and `...b` written on `g` are separate, but members of a recursive knot are checked together at not-yet-general types; write `g`'s tail as `...`, or drop `g`'s annotations and let inference link the knot", the earlier member named first. Either repair compiles, and the tail stays open.
- **A computation** — a right-hand side that is not a syntactic value and cannot be generalized in the tail takes Functions §10's declared-variable report, worded for a tail: "`...a` is a declared record tail, but this right-hand side is a computation that cannot be generalized in `...a` (`...a` occurs in an invariant position); bind where the type is known, or remove the annotation".

**Observable unification behaviour** (internals in the type-system spec): field-order-insensitive; open rows unify by matching common fields and constraining tails; **no field addition/deletion/concatenation operations exist** — rows appear in record types only, Elm-0.16-level power, deliberately (Elm's retreat from full extension is the calibration point). No width subtyping; unification only.

**Diagnostics vocabulary (binding):** never "row", "row variable", "lacks constraint". Say "this record may have more fields", "this function requires a record with at least `x`", "these records must have the same additional fields".

---

## 5. Nominal `record`

### 5.1 Declaration

```
record Point = { x: Float, y: Float }
```

(The header grammar — parameters, `derives` position, layout continuation — is Declarations Preamble §§2–3. This doc fixes the semantics for the monomorphic case; the parameterised case behaves identically with the row instantiated.)

The declaration expands to, precisely:

1. **A fresh nominal type constant `Point`** (compile-time only). Not an alias: `Point` and `{ x: Float, y: Float }` do **not** unify; the unifier treats `Point` as opaque and never unfolds it. The row is retained as `Point`'s *definition*, consulted by elaboration (§5.3), invisible to unification. (Why: unfolding destroys principal types — resolution order would decide whether a tyvar ends up nominal or structural — and collapses `honor Show<Point>` vs `honor Show<Vec>` coherence. Decided; do not re-litigate.)
2. **A constructor function `Point : { x: Float, y: Float } -> Point`** in the term namespace (uppercase-start, per the Functions spec's reservation for constructors). Argument is the exact closed row — a definition row is always closed (§4) — and ordinary record-literal checking applies (all fields, no extras). At a parameterised record the application's expected type fixes the row's parameters before the argument is checked (Functions §4.3, #1066): `let w: Wrapper(Dec) = Wrapper({ value = n })` at `record Wrapper(a) = { value: a }` widens `n : Int` into the field.
3. **Elaboration rules keyed to the name** (§5.3).
4. **Nothing at runtime** (§5.4).

### 5.2 What `record` does *not* generate

No per-field accessor functions (dot access is the accessor). **No automatic instances**: a nominal record derives only by explicit opt-in — `honor C<Point> = derive` or the header `derives` clause (Constraints §4.5; Declarations Preamble §2.3) — with the structural semantics of §2.5/§3.4 applied to the definition row. An operation requiring an underived constraint produces the ordinary unsatisfied-constraint error with the corresponding fixit, such as "add `derives Eq`" for `==` or "add `derives Show`" for `show`.

### 5.3 Transparent operations and the explicit crossing

For `p : Point` (all pure elaboration against the definition row — no row unification involved):

| Operation | Behaviour |
|---|---|
| `p.x` | checked against `Point`'s row; transparent |
| `{ p with x = 3.0 }` | overrides checked against the row; **result type `Point`** — nominal in, nominal out |
| `Point({ x = 1.0, y = 2.0 })` | construction; ordinary call, closed-row literal check |
| `{ ...p }` (no overrides) | **the nominal→structural crossing**: type is the closed row `{ x: Float, y: Float }`, which then row-unifies normally (e.g. with `{ x: Float, ... }` parameters) |

What does **not** work, by design: passing `p` directly where `{ x: Float, ... }` is expected (type error; diagnostic must suggest `{ ...p }`), and unifying `Point` with any structural record type or other nominal name. The crossings are terms, not coercions.

**Recorded v2 option (considered, not adopted):** implicit nominal→structural coercion inserted in *checking* mode only (where the expected type is annotation-known — decidable, no inference pollution; Functions §4.3's expected-type propagation is the machinery that would host it, #513 — note that §4.3 itself inserts nothing: it orders unifications and performs no coercion of its own. The one conversion machinery expectations feed is Numeric Literals §5.1's pre-existing widening, whose targets an expectation may establish (the expected-type lift); a nominal→structural coercion has no such pre-existing judgment to feed, so adopting this option would be a genuine extension of §4.3's contract, not a consequence of it). Declined for v1 because "compiles with an annotation, fails without" is a confusing failure mode for exactly our audience. Revisit only with field evidence that `{ ...p }` ceremony is a real pain point.

### 5.4 Emission

- A `Point` **is** the POJO. No wrapper, no brand, no tag.
- `Point({ x = 1.0, y = 2.0 })` **applied directly erases**: emits `{x: 1.0, y: 2.0}`.
- The constructor is first-class (`map(rows, Point)` is legal); when *referenced* rather than applied, the emitter materialises an identity function — `const Point = r => r;` — emitted only where the module references the constructor as a value or exports it (the same demand rule as a union's constructor, Unions §6.4). **Export is a mandatory demand site**: `export record Point` emits one stable named ESM constructor for JavaScript consumers (FFI Part 7 §3). Direct applications still erase, including internal applications of an exported constructor.
- `{ ...p }` emits `{...p}` (a real shallow copy — honest).
- `.d.ts`: for an **ordinary exported record**, `type Point = { x: number; y: number };` — structural, because the TS boundary is structural regardless; nominality is a Hexagon-side compile-time discipline only, and the spec says so out loud rather than pretending otherwise. An **`opaque record`** instead uses FFI Part 7 §5's brand-only face (one non-exported `unique symbol`; no fields exposed) — opacity, unlike ordinary nominality, *does* cross the boundary.

---

## 6. Diagnostics checklist

| Situation | Error / hint |
|---|---|
| Named tuple elements `(x: 1, y: 2)` | parse error; hint: use a record `{x = 1, y = 2}` (§2.2) |
| `:` in a term-position record — `{ x: 1 }` as a literal | parse error; fixit: "record fields bind with `=`: `{x = 1}`; `:` gives a field its type in record *types*" (§8; the JS-muscle-memory near-miss, permanent diagnostic) |
| `{ x := 1 }` in a literal | parse error; fixit: "did you mean `=`? `:=` assigns to a `var` (Statements §6)" (§8) |
| `{ x => e }` in a term brace | parse error; fixit: "did you mean `=`? `=>` is the lambda/arm arrow — a lambda-valued field is `{x = y => e}`" (§8; the hash-rocket habit, one character from `=`; distinct from Lexer & Layout §5's `x => { ... }` braces-as-block case) |
| Tuple passed to n-ary function | arity error + destructuring hint (Functions spec §5; §2.1) |
| `t.item0` / `t.itemN` beyond arity | targeted messages (§2.3) |
| Destructuring arity mismatch | tuple-arity error (§2.4) |
| Refutable pattern at `let`/lambda param; `let`-pattern rebinding | Pattern Matching §5.3 and Statements §9.3 own the respective errors and fixits (§2.4 routes) |
| Record update adds a field | "record update cannot add fields; `p` has no field `z`" (§3.3) |
| Spread-spelled update — `{ ...p, x = 3.0 }`, any spread with overrides in any order or count | parse error; fixit: "records update with `with`: `{p with x = 3.0}`; `{...p}` alone is the copy/crossing" (§3.3, §9; the JS-idiom near-miss, permanent diagnostic) |
| Update head not a dotted path — `{ f(x) with y = 3 }` | parse error; fixit: "bind the base first: `let base = f(x)`" (§3.3) |
| `{ p with }` — no overrides | parse error; hint: "the no-override copy is `{...p}`" (§3.3) |
| Named tail in a `type` alias (`type Row = { n: Int, ...r }`) | at the name: "a `type` alias's row tail is fresh at each use, so it cannot be named; write `...` for `...r`" + applied edit deleting the name (§4) |
| Spread merge — `{ ...a, ...b }` | parse error; fixit: "Hexagon has no record merge; `{...p}` copies, `{p with f = e}` updates" (§3.3, §9; the JS merge habit — the most common spread idiom after copy — permanent diagnostic) |
| Closed-row annotation rejects wider record | mention *extra* fields; suggest `...` (§4) |
| A named tail closed at a record of exactly the written fields — by the body (`{ x = r.x }` at `{ x: Int, ...a }`), by a callee taking `{ x: Int }`, or by a sibling in its recursive knot | "`...a` says this record may have more fields, but the body requires exactly `{x: Int}`; write `{x: Int}`, or remove the annotation"; where a field's type is still unknown, "…but the body requires a record of exactly the fields `x`, `y`; name each of them in the annotation, or remove the annotation" (§4) |
| A named tail closed at a record with fields the annotation does not write — `let v: { n: Int, ...a } = { n = 1, y = 2 }`, a callee taking `{ n: Int, m: Int }`, a knot sibling passing a wider literal | "`...a` says this record may have more fields, but here it is exactly `{n: Int, y: Int}`; write `{n: Int, y: Int}`, or remove the annotation"; where a field's type is still unknown, "…but here it is a record of exactly the fields `n`, `y`; name each of them in the annotation, or remove the annotation" (§4) |
| A named tail grown — a read of a field the annotation does not write (`r.xs` at `r: { n: Int, ...a }`) | at the field read: "`{n: Int, ...a}` does not name `xs`; write `{n: Int, xs: T, ...a}`", once per field (§4) |
| Two named tails of different spellings joined — `if c then r else s` at `...a` and `...b`, or a parameter's `...a` returned at `...b` | "`...a` and `...b` are written separately, but these records must have the same additional fields; use one name" (§4) |
| Two named tails of one spelling, each its annotation's own, meeting | "two written tails, both spelled `...a`, meet here; each annotation's tail is its own, but these records must have the same additional fields; write both as `...`, or remove both annotations" — never "use one name" (§4) |
| Two members of one recursive knot whose own named tails meet, the same name on each included | "`...a` written on `f` and `...b` written on `g` are separate, but members of a recursive knot are checked together at not-yet-general types; write `g`'s tail as `...`, or drop `g`'s annotations and let inference link the knot", the earlier member first (§4; Functions §7.4) |
| A named tail at a right-hand side that is a computation and cannot be generalized in it | Functions §10's declared-variable row, worded for a tail: "`...a` is a declared record tail, but this right-hand side is a computation that cannot be generalized in `...a` (`...a` occurs in an invariant position); bind where the type is known, or remove the annotation" (§4; Functions §8 item 7) |
| `...` (bare or named, at any depth, through any alias) in a nominal `record`'s field types, a union payload type, or an `exception`'s payload type | hard error at the field or slot: "a `record` names every field of its values; `r`'s type says the record may have more fields — name them, or give the field the type `JsValue`" (§4; Unions §2.1; FFI Part 1 §5.4 item 7 for the extern-declaration and constraint-member twins) |
| Missing field on access | name the known fields (§3.2; never an empty enumeration — Modules §4.2, #587) |
| Nominal `Point` where `{ x: Float, ... }` expected | type error; suggest `{ ...p }` (§5.3) |
| Bare `()` in type position | redirect, per the Rewrite Rule: "the empty tuple's type is written `Unit`; `()` in type syntax is only the zero-parameter domain `() -> T`" (§2.7, #159; the `() -> T` form itself stays legal — Functions §5.3) |
| `x => { print(x) }` | record-literal/block confusion — owned by Lexer & Layout spec; cross-referenced here because records cause it |
| Any diagnostic tempted to say "row" | rewrite per §4 vocabulary rules |

---

## 7. Decisions log

| Decision | Where |
|---|---|
| Positions→tuple, names→record; no named tuple elements | §1, §2.2 |
| Tuples: arity 0 or ≥ 2 *(corrected 2026-07-30, #159 — formerly "arity ≥ 2")*, no cap, structural, immutable | §2.1 |
| `t.itemN`, 1-based, type-directed, emits `t[N-1]`; not a row; unchanged in the dot-call resolution table | §2.3 |
| Destructuring = the pattern grammar's degenerate case: nesting ships; lambda-head irrefutable patterns per the depth rule; `let`-pattern binders sequential | §2.4 |
| Tuples = JS arrays, TS tuple types | §2.6 |
| Record syntax `{name: Type}` in types / `{name = expr}` in terms; construction punning ships (`{x, y}`, `{p with x}`); trailing comma (Lexer & Layout §7); `{}` = empty record | §3.1, §8 |
| Functional update `{p with x = e}` (OCaml/F# spelling); no field addition; head = dotted path in v1, ≥1 override; `with` contextual (lexer §4.2 — `Array.prototype.with` stays spellable); bare copy `{...p}` unchanged; emits the JS spread idiom | §3.3, §9 |
| Update re-spelled `with` (July 2026): borrow JS spelling only where JS semantics hold exactly — `{...p}` is an honest copy and stays; spread-spelled update retired with a permanent fixit | §9 |
| Term-position field separator is `=`, type-position is `:` — `:` classifies language-wide, `=` means "binds"; patterns follow terms (Pattern Matching §16); `show` follows the literal; JS emission translates `=`→`:` | §8 |
| Rows hidden: Tier 0 invisible / Tier 1 `...` / Tier 2 `...r`; closed-by-default annotations | §4 |
| A named tail is declared: inference never closes, grows, or joins it; one per name across the declaration — a constraint member's header and a pattern head each one declaration, fresh at every use — apart from a type variable of its spelling; a `fun` head declares none; a bare `...` is inferred, so a constraint member's header, with no body, writes none (Constraints §2); each different mistake reported once | §4 |
| Row power = access + update only; no extension/deletion/concat; records only; no subtyping | §4 |
| "Row" banned from diagnostics | §4 |
| `record` = opaque nominal + constructor fn + elaboration rules + nothing at runtime | §5.1, §5.4 |
| Unifier never unfolds nominal names; crossings are explicit terms (`{...p}` / constructor) | §5.1, §5.3 |
| Implicit checking-mode coercion: considered, deferred to v2-with-evidence | §5.3 |
| `.d.ts` structural for ordinary exports; `opaque record` = FFI Part 7 §5 brand-only face | §5.4 |
| Structural Eq/Ord/Show/Hash: automatic, compiler-derived, **user-closed** (semantics §2.5/§3.4; `Hash` → Collections Part 2); nominal records derive only by explicit `derive`/`derives` (Constraints §4.5) | §2.5, §3.4, §5.2 |
| Tier-0 row inference unchanged by dot calls; fused `r.name(args…)` = field access unless head-known nominal | §3.2 |
| §2.6's rationale re-grounded post-#147 (2026-07-29): tuples-as-arrays carried by natural-unboxed-product merit, zero-cost at the boundary; TS-author phrasing demoted to outcome; decision unchanged | §2.6 |
| `Unit` reclassified as the arity-0 tuple (2026-07-30, #159): tuple family = every arity except one; representation arity-indexed (`undefined` at 0); constraints = §2.5's vacuous case, no observable change; `()` never a type — `Unit` is the sole type spelling; `() -> T` untouched | §2.1, §2.5–§2.7, §10; `decisions-ml-dialect-unit-2026-07.md` |

---

## 8. Correction record: term-position record fields bind with `=` (July 2026)

This spec originally used `:` as the field separator in **both** positions: `{x: Float}` (type) and `{x: 1.0}` (literal), with record patterns following (`{x: p}`). Superseded, corpus-wide: **record types keep `:`; record terms — literals and patterns — use `=`.** The sections above are edited in place; this record preserves the decision trail.

### 8.1 Rationale

- **`:` classifies everywhere else in Hexagon** — "is of type" in `let x: Int`, parameter and return annotations, `record Point = {x: Float, y: Float}`; "with these obligations" in constraint binders `<a: Ord>` (Constraints §1). Term-position record literals were the sole place `:` sat between a name and a *value*, and because §1 commits to "braces mean records, always, in both positions," the classifying and binding readings occurred in visually identical contexts, distinguishable only by position. The token now disambiguates: `:` classifies, `=` binds.
- **The operator family becomes uniform**: `=` binds (`let`, `fun`, `honor`, record fields), `:=` mutates, `:` types, `=>` maps (lambdas, arms). A field initializer *is* a binding; `=` is the semantically honest token.
- **The confusion was observed, not hypothesized**: Pattern Matching had to legislate a dedicated diagnostic for `{x: Float}` in pattern position being misread as an annotation (its former §2.4 guard). Under `=` that misreading class is structurally impossible, and the guard becomes a crisper fixit (Pattern Matching §16).
- **Precedent**: the ML family — Standard ML, OCaml, Haskell, F#, and **Elm**, whose record-type/record-value split (`{ x : Float }` / `{ x = 1 }`) is exactly this rule and whose row-polymorphism power level §4 already cites as the calibration point.
- **No grammar cost.** `=` is not an expression operator (assignment is `:=`; equality is `==`), braces are never blocks, and bindings cannot appear inside braces — `{x = e}` has exactly one parse. The former `{x:= 1}` maximal-munch trap (`:` + `=` lexing as `:=`) disappears along with the `:` itself; a written `{x := 1}` now gets its own fixit (§6).

### 8.2 Honest cost, recorded

For JS-trained readers (the target audience), `{x: 1}` is muscle memory, and `{x = 1}` is a *false friend*: in JS destructuring it means a default value, and in JS literals it is a syntax error. Answered rather than dismissed: Hexagon already asks this audience to relearn `fun`, `:=`, `match`, and no-`return`; the permanent §6 fixit catches the literal habit on first contact; and the alternative was a permanent ambiguity inside the language's own annotation convention. Emission is unaffected — records are still POJOs, and the emitter's JS-shorthand rule keys on field name = emitted identifier, not on surface syntax.

Pattern position carries its own, *larger* cost, recorded in Pattern Matching §16: there the old `:` matched JS destructuring's rename semantics exactly, so `=` gives up a true correspondence, not just a habit.

### 8.3 Rejected alternative (do not re-litigate without new information)

| Rejection | Reasoning |
|---|---|
| Keep `:` in term position (JS/TS/Rust style) | Overloads "is of type" in visually identical brace contexts; demonstrably confusing in pattern position (§8.1); breaks the `=`-binds family rule. JS familiarity genuinely argues for it — in pattern position the old `:` even matched JS destructuring's rename exactly (Pattern Matching §16) — but that cost is one-time, per-reader, and fixit-caught, while the annotation-convention overload is permanent and internal to the language. |
| `=` in literals but `:` in patterns | Reintroduces the overload in the position where it was observed; breaks construction/destructuring symmetry (punning must read identically both ways); no precedent anywhere. |

### 8.4 Scope of the token, precisely

- **Unchanged, `:`** — record *types* (`{x: Float, ...}`), all annotations, the `record`/`type` declaration RHS (type position), everything in emitted JS and `.d.ts` (that's JavaScript's separator; the emitter translates), and JS/`.d.ts` example blocks throughout the corpus.
- **Changed, `=`** — record literals, update overrides (spelled `{...p, x = 3.0}` at the time of this record; the update form itself was later re-spelled `{p with x = 3.0}` — §9), record patterns (`{f = p}`, Pattern Matching §16), the derived `show` rendering (`"{x = 1, y = 2}"`), witness-pattern rendering in diagnostics (Pattern Matching §7.3).
- **Punning is untouched** in both worlds: `{x, y}`, `{...p, x}` (the update spelling at the time of this record; now `{p with x}` — §9), pattern `{f}`.

### 8.5 Edit notes to other specs — **all discharged** (implementation PR, July 2026)

Every edit below was applied in the implementation PR that landed this syntax in the parser, the stdlib, the playground, and the book; the list is kept as the decision trail, not as outstanding work. The only `:` occurrences remaining anywhere in the corpus for these examples are record *types*, annotations, and emitted JavaScript — which is where `:` belongs.

1. **Statements/Blocks/Mutability §5.1, §6.3, §9.1–§9.3 (acceptance-test comment, book edit note, diagnostics checklist)** → the rename fixit `{name: orderName}` becomes `{name = orderName}` (four occurrences), and the record-immutability fixit's suggested copy `{...p, x: e}` becomes `{...p, x = e}` (two occurrences: §6.3 prose and the §9.3 checklist row).
2. **Modules** (the `Point` examples: `make`, import examples) → `Point({x = x, y = y})`, `Point({x = 1.0, y = 2.0})`.
3. **Method Syntax** (§3.4 examples) → `f({callback = n => n + 1})`, `Box({size = 3})`.
4. **Collections Part 2** (the `hash(Point {x: 1.0, y: 2.0})` example) → `hash(Point({x = 1.0, y = 2.0}))` (also repairing the missing constructor-call parens in that line).
5. **Collections Part 4** (the `Weird` example) → `Map.set(Map.empty, Weird({s = "K"}), 1)` (same paren repair).
6. **Decisions Batch 2026-07** (nominal-Eq examples) → `Point({x = 1.0, y = 2.0})`, `Blob({x = 1.0})`.
7. **Lexer & Layout** (the `x => { print(x) }` diagnostic) → "entries aren't `field = value`"; no new layout rules — the change is purely a parser-level token choice inside braces.
8. **hexagon-for-typescript-coders** → the records chapter teaches the `:`/`=` split up front, names both JS false friends (`{x: 1}` literal habit → fixit; `{x = 1}` destructuring-default misreading), and shows the emitted JS is still `{x: 1}`. Its update section's "the spread syntax emits *itself* — no lies in the output" is now **false as stated** and takes §3.3's honest form instead: same shape, JS separator, the structure never lies.
9. **The book (`book/`) and the working notes (`spec/notes/`)** — the records chapter now teaches the `:`/`=` split and both JS false friends where it previously stated the old rule outright ("a record literal uses `name: expression`"); its punning expansions, the continuity notes, the chapter plan, and the `Seq({ pull = ... })` family in the working notes all moved with it.
10. **Implementation, same PR** — parser (`=` accepted in literals, update overrides, and patterns; `:` in a term brace is a parse error), the three permanent §6 fixits, the derived `show` rendering, `stdlib/` (`Runtime/VectorTrie.hex` included), and the playground examples. Nothing in the emitted JavaScript or `.d.ts` changed: the emitter translates `=`→`:` and the output bytes are identical, which the emission tests pin.

---

## 9. Correction record: functional update is `{p with x = e}`; spread-spelled update retired (July 2026)

§3.3 originally spelled functional update with JavaScript's spread — `{...p, x: 3.0}`, which §8 re-separated to `{...p, x = 3.0}` — governed by a v1 shape restriction ("exactly one spread, and it comes first") and a field-addition ban. Superseded: **functional update is `{p with x = 3.0}`** — OCaml's and F#'s spelling exactly — and no spread may carry overrides. **The bare copy `{...p}` is unchanged.** The sections above are edited in place; this record preserves the decision trail.

Process note: James proposed and argued this change; Fable ruled on it and authored this spec edit; Opus reviews and implements. Unlike §8 (see #93's disclosure), proposer, author, and reviewer are three parties here.

### 9.1 Rationale

- **The re-litigation bar is met by new information §8 itself created.** Before §8, `{...p, x: 3.0}` was a JS-spelled construct in a JS-spelled family — internally consistent. After §8, `{...p, x = 3.0}` was the *only* term-brace construct still borrowing a JS token, sitting directly beside an ML one: JS's `...` and ML's `=` sharing one pair of braces, a spelling belonging to neither family. That hybrid did not predate the `=` decision; it was manufactured by it. §8.3's "do not re-litigate without new information" is satisfied on its own terms.
- **The spread spelling was a false friend independent of the hybrid** — the same critique that carried §8. JS spread means *merge*: later wins, fields may be added. Hexagon's update refuses addition and pins the result type to the head's. The old §3.3 needed two rules and their diagnostics ("exactly one spread, and it comes first"; "update cannot add fields" against the expectation spread invites) to legislate away what the spelling promised. When a spec must repeatedly say "despite how this looks, it does not do what it looks like," the spelling is wrong, not the reader.
- **Precedent is exact, not analogical**: OCaml `{ p with x = 3 }`, F# `{ p with X = 3 }` — the same calibration family §8.1 cited for `=`, letter for letter, punning composition included (`{p with x}` is legal OCaml).
- **No grammar cost**: the update is recognized one token past the head path, the same decision shape punning already required — and `with` is a *contextual* keyword (lexer spec §4.2, precedent `when`), not a hard reservation. Nothing becomes unnameable: fields and bindings named `with` stay legal, and ES2023's `Array.prototype.with` — a real JS member naming the same operation on arrays — remains spellable as an extern-class `method with(...)` (FFI Part 5). `with` was verified unused as an identifier in every `.hex` source in the repo regardless.
- **The shape restriction retires as legislation; the addition ban does not.** "Exactly one spread, and it comes first" stops existing as a rule to enforce — `{head with fields}` cannot express a late spread or a spread-with-overrides at all, so the restriction became the grammar's shape. The **field-addition ban stays** (§3.3 semantics, unchanged); what changes is that it stops being *surprising*: spread promised merge and the ban fought the spelling, while `with` promises update and the ban merely confirms it. And one diagnostic is deliberately reborn rather than retired: `{...a, ...b}` keeps a targeted merge fixit (§6) instead of degrading to a generic parse error.

### 9.2 The governing doctrine — stated for reuse

**Borrow JS spelling only where JS semantics hold exactly.**

- `{...p}` (bare) stays: in JS it means precisely a shallow copy, which is precisely what Hexagon's copy/crossing does. An honest borrow, kept on merit — not residue.
- `{...p, x = 3.0}` retired: in JS the shape means unrestricted merge, which Hexagon's update is not.
- Every borrowed token in term braces is now individually honest. This rule — not "prefer ML" and not "prefer JS" — is what future syntax questions in this family should be tested against.

Emission under this doctrine: `{p with x = 3.0}` emits `{...p, x: 3.0}`, the JS idiom for exactly this operation. §3.3's former sentence "the `=`→`:` swap is the only distance between source and output" is dead after one week, and this record owns that plainly: the honest successor is **the emitter translates idioms, never structure** — head → spread, overrides → fields, order preserved. The corpus already tolerates a larger such translation (`Point({x = 1.0})` erasing its constructor entirely, §5.4).

### 9.3 Honest costs, recorded

- **`with` becomes a *contextual* keyword** (review finding F1 — this record's first draft reserved it hard, which would have made ES2023's `Array.prototype.with` unspellable as an extern-class member; contextual costs nothing and forecloses nothing). It lexes as `NonUpperName` and is recognized only between an update head and its overrides — lexer spec §4.2's `when` row, structurally identical. Fields and bindings named `with` stay legal. What remains of the cost: one more row in the contextual table, and readers of `{p with x}` must know one more word. Edit note to the lexer spec below.
- **Third relearn in this corner for the JS-trained audience** (after `fun`-family keywords and `=` fields). Answered the same way §8.2 answered: the foreign spelling *reduces* silent error — a JS reader seeing `{...p, x = 3}` may assume field addition works and learn otherwise at a distance; `{p with x = 3}` looks foreign enough to be checked on first contact. Foreign-and-checked beats familiar-and-wrong.
- **Syntax churn twice in one month.** Accepted deliberately: pre-1.0 is exactly when a language should pay churn to make each token mean one thing. The test applied both times is that the change strengthens a single story — `:` classifies, `=` binds, `:=` mutates, `=>` maps, `with` updates, `...` appears only where it tells the truth — and no shipped user code exists to bear migration cost. Neither justification will survive 1.0; this door closes.

### 9.4 Rejected alternatives (do not re-litigate without new information)

| Rejection | Reasoning |
|---|---|
| Keep `{...p, x = e}` | The JS/ML hybrid (§9.1); merge-promising false friend needing two rules of legislation; the only term-brace construct in neither family. |
| Elm's `{ p \| x = e }` | `\|` is or-patterns and union declarations; spends a sigil against Operators §1.2's words-only aesthetic; `with` has the larger precedent family anyway. |
| Exterior `p with { x = e }` | No precedent in the cited family (OCaml/F# put `with` inside the braces); creates a new non-brace expression form; braces-mean-records (§1) argues the operation belong inside them. |
| Migrating the bare copy `{...p}` to a `with`-family or other spelling | The one borrow where JS semantics hold exactly (§9.2); replacing it trades a true friend for ceremony and would reopen §5.3's crossing syntax for no gain. |
| General expression heads in v1 (`{f(x) with …}`) | Parse cost and precedence questions for a rare shape with a one-line rewrite (`let base = f(x)`); same bounded-restriction philosophy as the rule this change retires; relaxable later without breakage. |

### 9.5 Scope, precisely

- **Changed** — the update form only: `{p with x = e}`, its punning composition `{p with x}`, its §6 diagnostics (spread-spelled update fixit and the `{...a, ...b}` merge fixit, both permanent; head restriction; empty override list), and one row in the lexer spec's contextual-keyword table.
- **Unchanged** — record types and annotations (`:`, `...` tails), literals and their punning, the bare copy/crossing `{...p}` and all of §5.3, record patterns entirely (**patterns have no update form** — Pattern Matching's only touch is its §9 punning-composition line, edited in place with this change), `show`, `Eq`/`Ord`/`Hash`, emission of every non-update form, and the entire `.d.ts` story.
- **Emitted JavaScript is byte-identical** for all existing constructs; the update form emits the same spread it always did.

### 9.6 Edit notes to other specs — **all discharged** (implementation PR, July 2026)

Every edit below was applied in the implementation PR that landed `with` in the parser, the book, and the playground; the list is kept as the decision trail, not as outstanding work. The only spread forms remaining anywhere in the corpus are the bare copy `{...p}`, vector rest patterns, and emitted JavaScript — which is where `...` belongs.

1. **Statements/Blocks/Mutability §6.3, §9.3** → the record-immutability fixit's suggested copy `{...p, x = e}` becomes `{p with x = e}` (two occurrences: §6.3 prose, §9.3 checklist row).
2. **Modules** (opaque-record field privacy, §on-opacity) → "no `{...p, x = e}` update outside the home module" becomes "no `{p with x = e}` update outside the home module".
3. **Lexer spec §4.2** → `with` joins the *contextual* keyword table (not §4.1's hard inventory), row: "| `with` | between a record-update head and its overrides (Products §3.3) |". It lexes as `NonUpperName` everywhere; no layout consequences — the position is always inside braces.
4. **hexagon-for-typescript-coders** → update example, prose, and the emission table re-spell the source side as `{p with x = 3.0}` (the emitted-JS side stays `{...p, x: 3.0}`); the guide should teach the §9.2 doctrine sentence — borrow JS only where exact — since it names the reader's actual situation.
5. **The book** (records/modules/mutable-variables/JS-output chapters, continuity notes, records plan) and the **playground** records example → update sites re-spelled; construction and the bare copy untouched.
6. **Implementation (Opus's PR, before Phase 5)** — `with` as a parser-recognized contextual word (no lexer token change), the head restriction with recognition one token past the head path, the four new §6 diagnostics (spread-update and merge fixits permanent), migration of the update sites above; stdlib and runtime carry **zero** update forms (verified at ruling time), so no `.hex` migration exists. Landed: the update and the bare copy share one AST node — the head *is* the emitted spread — so the change is confined to the surface grammar, and the emission tests pinning exact JavaScript output passed unedited, which is §9.5's byte-identity claim discharged rather than asserted.

---

## 10. Correction record: `Unit` is the arity-0 tuple (2026-07-30, #159)

> **Correction (2026-07-30, #159).** Under the ML-dialect doctrine (`decisions-ml-dialect-bool-2026-07.md` §1), `Unit` was reclassified from Primitive Types' primitive set to this document's tuple family: the empty tuple, with `()` its literal and pattern, the automatic structural instances its constraints (vacuous at arity 0 — same outputs as the former fiat rows, verified), and an arity-indexed representation rule whose arity-0 clause is `undefined`. The full ruling is `decisions-ml-dialect-unit-2026-07.md`, authoritative until consolidated. Edits applied in place here: §2.1's arity sentence, §2.5's vacuous-case bullet, §2.6's emission row and arity-indexed clause, new §2.7 (the normative home), the §6 type-position redirect row, and the §7 log row.

Two standing rules accompany the reclassification, mirroring Primitive Types §12's:

1. **Section numbers did not move.** §2's subsections were appended (§2.7), never renumbered; "Products §2.1" citations resolve unchanged.
2. **Ownership transferred.** `Unit`'s normative home is this document (§2.7) and the decisions doc; Primitive Types retains only the pointer (§9 there) and its §1 representation-fact row. Where older text says "Primitive Types owns `Unit`," the decisions doc's ledger (§8 there) governs the fix-on-next-touch.
