# Hexagon Spec: Pattern Matching

**Status:** Decided (July 2026); amended 2026-11-09 (#1496): §7.3's count takes in the cases beneath a named constructor, and reads "at least" where the search stops at its limit; amended 2026-11-11 (#1509): a pattern may say the type of what it takes apart, `(p: T)` (§2.9), and a `let` pattern takes a binding annotation as a name does (§6.3); amended 2026-11-11 (#1510): a function the text decides fits a written arrow in a pattern's type at every position, a type in the pattern of an arm, a `for` head or a lambda's parameter spells data, and a following arrow is written only in a `let` pattern's type (§2.9); a claim's colour rewrite changes exactly the colours its report names, which are those that cannot hold, and an arrow in a parameter of a head binder's type that accepts a colour the part refuses has its own report (§2.9, §12); amended 2026-11-12 (#1518): a type written over a part that the declarations of the constructors the pattern names write meets it as a use does, whatever the value it is taken from (§2.9; Method Syntax §3.1). Amended 2026-11-14 (#1542): `p1 // p2` takes a fraction apart (§2.10; §2.8 and §6.5 place it), and a `//` pattern its literals show can never match is a dead case (§7.2). Amended 2026-11-16 (#1573): a `match` head ends with `with`, may be carried across lines up to it, and keeps its arms in a block below; the match function takes no `with` (§6.1, §6.7, §12, §13; Lexer & Layout §2.4).
**Scope:** The full pattern grammar — nested constructor patterns, tuple and record patterns, record punning, literal patterns, or-patterns, as-patterns, typed patterns `(p: T)`, fraction patterns `p1//p2`, and (by reference) vector patterns; guards as arm syntax; the irrefutability judgment; the five pattern positions (`match` arms, `catch` arms, `let`, `for..in`, lambda parameters) and the generalized `match` scrutinee; exhaustiveness and reachability over the full grammar; emission. Rider decision: record **construction** punning (`{ x }` ≡ `{ x = x }` in value position) ships in v1 (§9). Term-position field separator is `=` corpus-wide (Products §8; §16 here).
**Not in scope:** the vector pattern's forms, typing, length-based exhaustiveness, irrefutability, rest spelling, and emission (Collections Part 3 §3 — the form joins this grammar, §2/§11.1; that spec owns its algorithm), range patterns (deferred, §11.2), declared (view) patterns — the `pattern` declaration, its suffix form, resolution, coverage, and emission are Pattern Declarations', the form joining this grammar in §2 — the `match` keyword's precedence slot (Operators §3.2 already seats it among the eats-right forms), `Exn` matching (permanently excluded; Exceptions §3 is authoritative), string representation details behind `Eq<String>` (Primitive Types §5).
**Companions:** Unions (flat constructor patterns as this grammar's degenerate case; exhaustiveness doctrine; `match` emission baseline), Products (flat `let`-destructuring as degenerate case; record openness vocabulary; tuple emission), Exceptions (catch arms; open-sum reachability model), Statements/Blocks/Mutability §5/§5.4 (binder class is positional; `let`-pattern binders sequential), Collections Part 3 §3 (vector patterns), Collections Part 4 §7.2 (`for (k, v) in map do` iteration), Operators (Eq/Ord elaboration for literals; chained comparisons in guards; `match` eats right), Decisions Batch 2026-07 (`Eq<Float>` SameValueZero — the equality a `Float` literal pattern tests through), Numeric Literals (the literal's typing: bare integer literals `Num`-polymorphic, `n`-suffixed literals `BigInt`, unsuffixed decimal literals `Float`, `d`-suffixed literals canonical prelude `Dec`), Lexer §5 (a `Float` token's binary64 value; overflow refused), Declarations Preamble §1.1 (the Rewrite Rule, which this doc's diagnostics obey).

---

## 1. Doctrine

- **One grammar, five positions, one gate.** There is a single pattern grammar. It is legal in full at the two refutable positions (`match` arms, `catch` arms) and gated by **irrefutability** (§5) at the three binding positions (`let`, `for..in`, lambda parameters). There are no per-position dialects and no per-position form exclusions. The uniform-rule decision (reversing an earlier "transparency rule" proposal — §10) is deliberate and closed.
- **The flat forms already shipped are this grammar's degenerate case** — exactly as Unions §4.2 and Products §2.4 contracted. Nothing about them changes; they simply stop being the ceiling.
- **Guards are arm syntax, not pattern syntax** (§3). A pattern is a static shape; a guard is a runtime test. (A declared pattern is a shape whose reading is a pure function — Pattern Declarations; the stratum is untouched.) Keeping them in separate grammatical strata is what keeps or-patterns, the same-bindings rule, and exhaustiveness simple.
- **A pattern may say what it takes apart.** `(p: T)` claims that the value at its position has type `T` (§2.9). The claim is checked as every written type is, and it is static: it tests nothing at run time, so it changes no verdict of refutability or coverage, and it does no conversion that does work, because a pattern takes apart a value that already exists (Functions §4.3: no channel reaches into an existing value); a function's colour fits it as at any use, an instantiation (§2.9). A type that faces a value, and so may convert it, is written on the binding, `let p: T = e` (§6.3), or as an ascription on the value (Ascription spec).
- **Exhaustiveness and reachability remain hard errors and remain exact** over the decidable fragment (§7). Guarded arms contribute nothing to coverage. Infinite domains require a catch-all. This is the Unions §4.3 doctrine, generalized, not renegotiated.
- **Binder class is positional, never determined by pattern syntax** (Statements §5, the proper-subterm criterion): `match`-arm, `catch`-arm, lambda-parameter, and loop-pattern binders are **head binders** and shadow freely; every name a **`let` pattern** binds is a **sequential binder** (Statements §5.4) and may not reuse a name in scope, nor one whose definition is in progress (Statements §5.1). The same record pattern `{ name }` is a head binder in an arm and a sequential binder on a `let` LHS. No pattern form creates a third class. **Duplicates within one simultaneous pattern are errors regardless of class.**
- **Emission stays readable**: cascades of `if`/`else if` on tags and fields, `switch` where a single tag discriminates, `const` binders from named fields, guards appended with `&&`. No decision-tree compilation whose output couldn't have been written by hand. *(Standing post-#147: this bullet constrains the emitter, not the language — emission shape is exactly the territory where readable JS remains a governing goal; the pivot demoted the TS-author test as a language-design adjudicator, not as an emission commitment. `decisions-ml-dialect-bool-2026-07.md` §1.)*

---

## 2. The pattern grammar

The complete v1 inventory:

```
_ -- wildcard: matches anything, binds nothing
x -- variable: matches anything, binds x
C(p1, ..., pn) -- constructor pattern, sub-patterns nest freely
C -- nullary constructor
(p1, ..., pn) -- tuple pattern, arity 0 or ≥ 2; (p) is grouping
{ f1 = p1, f2, ... } -- record pattern: open; { f } puns as { f = f }
-- literal patterns: bare integer, BigInt, Float, Dec, String (Bool's are constructors, #147)
0   1n   1.5   1.50d   "yes"
p1 | p2 -- or-pattern
p as x -- as-pattern: match p, additionally bind the whole to x
-- typed pattern: p, at the written type T (§2.9); a tuple pattern's components may each take one:
-- (p1: T1, p2)
(p: T)
() -- the empty-tuple (`Unit`) pattern: the arity-0 tuple form (#159)
-- vector patterns (Collections Part 3 §3 owns forms, typing, exhaustiveness, irrefutability,
-- emission)
[p1, ..., pn]  [ps, ...rest]
-- declared pattern: a component list, then the pattern's name as a suffix, bare always (Pattern
-- Declarations owns declaration, typing, resolution, coverage, emission; registered here by
-- reference)
(p1, ..., pn)name
p1//p2 -- fraction pattern: a Rat's top and bottom, each at BigInt (§2.10)
```

Grammar, loosest to tightest: `as` binds looser than `|`; both bind looser than `//`, and `//` looser than the other structural forms. So `Circle(r) | Square(r) as s` is `(Circle(r) | Square(r)) as s`, and `0//_ | _//1 as r` is `((0//_) | (_//1)) as r`. Parenthesize to override. A typed pattern's `:` ends its element (§2.9), so it is looser than both: `(Circle(r) | Square(r) as s: Shape)` types the whole.

### 2.1 Wildcard and variable

Unchanged from Unions §4.2 / Products §2.4: `_` binds nothing and may repeat; a non-uppercase-start name binds the matched value. **Duplicate binders anywhere within one whole pattern are a hard error** — `Rect(w, w)`, `{ x = a, y = a }`, `(p, q) as p` — same message family as before ("`w` is bound twice in this pattern"). The check is over the entire pattern including `as` binders and through nesting; or-pattern alternatives are checked per-alternative (each alternative is a separate binding universe, then reconciled by §2.6's same-bindings rule).

An uppercase-start name in any pattern position is a constructor reference, never a binder (the case rule). The v1 "nested patterns arrive with pattern matching" parse error is hereby retired: they have arrived.

### 2.2 Constructor patterns — now nested

```
Node(Leaf, x, Node(l, y, r)) -- nesting to any depth
Some(Some(n))
Envelope(Header(id) as h, body)
```

- **Positional, always** (Unions §4.2 stands). Slot names never appear in constructor patterns in v1; the record pattern is where names live. Arity must equal constructor arity — same errors and hints as before (`Circle =>` gets the "`Circle` carries 1 field; write `Circle(_)`" hint; `Point()` gets the nullary-parens hint).
- Sub-patterns are full patterns: literals, or-patterns, further constructors, records, tuples, `as` — anything.
- Constructor patterns apply to `union` constructors, prelude exceptions in catch arms (`JsError(e)` — Exceptions §5.2), and **nominal `record` constructors**: `Point(pat)` is legal and destructures through the nominal wall, where `pat` matches the underlying record value — the pattern-side dual of the constructor term. In practice `Point({ x, y })` is the useful spelling. (This is the explicit-crossing doctrine of Products §5.3, mirrored: the constructor is the way in; the constructor *pattern* is the way out. `{ ...p }` remains the expression-side exit; nothing implicit is added.)
- **Resolution of the constructor name** *(#763)*. A constructor pattern's head resolves **in scope first** — the module's own constructors, the prelude's bare set (Modules §5.5), a qualified spelling `Alias.Name` through a module alias (Modules §3.1), and the term-position companion fallback (Modules §5.1 rule 3), each exactly as in an expression and in rule 3's order (#1075) — **and then in the expected type**: where scope has nothing for a bare uppercase-start head, and the pattern's expected type is a union or nominal record whose constructor set holds the spelling, the head resolves to that constructor. The door reads a constructor set **as the reporting module may write it**: outside an `opaque` type's home module its constructors are private (Modules §4.2), so the door does not open on them, and a bare head over an opaque record or union abroad draws the opaque family's own refusal at the type's noun — "cannot destructure opaque record `Point`; use an operation exported by its home module", "cannot destructure opaque union `Handle`; use an operation exported by its home module", or, where the home exports declared patterns over the type, the sentence that names them (§2.4; Pattern Declarations §3.3) — never a constructor no spelling in this module can write. The expected type is the scrutinee's at the top of a pattern and the slot type at the pattern's position inside one — the declaration's, as instantiated when the pattern is checked (see *Beneath* below; §4's checking mode: `Pair(North, South)` looks `North` up in the declared component type, `Some(North)` under `Option(Direction)` in the instantiated payload), so nothing is inferred and nothing is searched — the door reads a type the pattern's position had already fixed. "In scope" reads **module-wide**: a spelling this module declares in the term namespace is in scope everywhere in it, so the door never answers for that spelling, and a use above the declaration is Functions §7.2's declared-later error under Modules §5.4's reservation — never the door's meaning. The door answers only where scope has nothing, never ranking above it — so every program that resolved without it resolves identically under it; a same-spelled constructor in scope wins outright, and where that constructor belongs to another type — another union's constructor, or another nominal record's — the arm is the ordinary type error, whose message names the qualified spelling of the constructor the expected type does hold (§12) — unless that type is `opaque` abroad, where no such spelling exists and the opaque refusal leads instead (§2.4), the deeper fault reported alone. The same-name-both-sides tell (`expected Box, found Box` — Modules §5.1 rule 2's term) is exactly the report this sentence exists to replace. The qualified pattern is unchanged and still **fixes** the scrutinee type where it was undetermined: `Direction.North` resolves in the module and unifies as §4 says. **Where the expected type is not determined when the pattern is checked, the door is closed**, and a bare head scope does not bind is refused naming the qualified spelling and the seat that would open the door (an annotated `let` around the function; an ascription on the scrutinee) — the closed-door refusal: one meaning fewer, never a different one. The seats decide when that can happen. At the **top** of a `match`, `let`, or `for..in` pattern the subject is typed before its pattern, and at `match` §6.1's abstract-type refusal already guarantees the scrutinee's head is known when its arms are checked — or the match is refused first: §6.1 leads, and the door's refusal is not additionally reported — so the door at a pattern's top is never order-dependent there. **Beneath** the top, the door reads the instantiated slot type as it stands when the pattern is checked, and a payload variable that a sibling arm's qualified pattern is what fixes (`match None with` followed by the arms `Some(Direction.North)` and `Some(East)`) is undetermined until that arm has been checked: the refusal there can depend on arm order — the licence Functions §4.3 already grants the abstract-scrutinee refusal — with the same repairs, the qualified spelling or an ascription on the scrutinee, and never a different meaning. At a lambda parameter the type is known only where a supplying seat handed it in (Functions §4.3) or a type written on the parameter or inside its pattern decides it (§2.9, §6.5), and a parameter pattern under neither takes the refusal. A `catch` arm is no seat of the door's: it matches the open `Exn`, which has no constructor set, and exception constructors are bare or qualified there as everywhere (Exceptions §5.2). The door reaches every union whose constructors this module may write — the module's own (where scope answers first anyway), an imported one, and the prelude's qualified-only constructors (Modules §5.5): `match a.compare(b) with` writes its arms `Less`, `Equal`, `Greater` bare, the lookup binding nothing in scope, which is exactly the pollution §5.5's qualified-only rule exists to prevent. In expression position there is no such door (Modules §9.13): `Direction.North`.

### 2.3 Tuple patterns

```
(Some(x), None) -- nested
(a, _, (b, c)) -- nesting includes tuples in tuples
```

Arity must equal the tuple's arity (Products §2.1 report shape). `(p)` is **grouping**, exactly as in expressions — there are no 1-tuples, so no ambiguity. `()` is the arity-0 case of this form: the empty-tuple pattern, `Unit`'s sole pattern, irrefutable because all zero of its components are *(reclassified 2026-07-30, #159 — formerly a dedicated "Unit pattern"; Products §2.7)*. With no components it has nothing to test, and its emission tests nothing wherever it stands — a `match` arm, inside a tuple, record or constructor pattern, an or-pattern's alternative, `let ()`, a parameter, a `for` head — so no `Unit` value is ever inspected (FFI Part 6 §3.2) *(#988)*.

### 2.4 Record patterns — open, with punning

```
{ name, age } -- pun: { name = name, age = age }
{ name = n } -- rename: field name, binder n
{ port = 0 } -- literal sub-pattern
{ mode = Verbose, port = p } -- constructor sub-pattern + rename
{ customer = { name }, total } -- nested, punned at two depths
```

- **`{ f = p }` — the field slot holds a full sub-pattern.** When the sub-pattern is a bare non-uppercase-start name equal to the field name, the `= name` may be dropped: **`{ f }` ≡ `{ f = f }`.** That's the entire punning rule. A keyword-named field (Lexer §4.4) has no pun — the binder would be the keyword — so it is written out, `{ type = t }`.
- **Open by default, always, with no opt-out syntax.** A record pattern mentions any subset of the scrutinee's fields; unmentioned fields are neither bound nor constrained. There is no `...` in patterns and no closed-record pattern form in v1. This deliberately points the opposite way from *type annotations* (closed by default, Products §4): a pattern destructures a known-typed value; an annotation constrains an unknown one. The asymmetry is principled and must be documented, not smoothed over.
- Duplicate field names in one record pattern: error. A field the scrutinee's type lacks: the standard missing-field error naming the known fields (Products §3.2 family).
- Record patterns work on structural records and — through row polymorphism — on unannotated parameters, constraining them exactly as field access does (`let getX({ x }) = x` infers the row-polymorphic type; see §6.5).
- Nominal records: a bare record pattern does **not** match a nominal-record-typed scrutinee (the unifier never unfolds nominal names — Products §5.1). Go through the constructor pattern: `Point({ x, y })`. Diagnostic: "`Point` is a nominal record; destructure it with `Point({x, y})`." The suggestion is the user's own pattern wrapped in the missing constructor: it names the fields the pattern itself wrote, punned — never the declaration's list — so it teaches exactly the missing move and can enumerate nothing the author has not already spelled. **Opacity intercepts the redirect** (Modules §4.2): outside an opaque record's home module the suggested spelling is a locked door — the constructor is private there — so the seat draws the opaque family's refusal instead, "cannot destructure opaque record `Point`; use an operation exported by its home module", the sibling of the field-access and update sentences. An opaque **union** takes the same sentence at its own noun — "cannot destructure opaque union `Handle`; use an operation exported by its home module" — at the door's seat (§2.2), the redirect above being a nominal record's alone. **Where the home module exports a declared pattern over the type, the sentence names it instead** — "cannot destructure opaque record `Time`; match it with `(hours, minutes)clock`", every exported pattern over the type in its own spelling, components as declared, up to a small cap (Pattern Declarations §3.3): the door the reader was meant to take is named, not merely the one that is locked. A diagnostic never signposts a spelling the reader cannot write. Inside the home module `opaque` changes nothing, here as everywhere.
- Separator near-miss: `:` inside a term-position record — pattern or literal — is a parse error with the Products §6/§8 fixit ("record fields bind with `=`; `:` gives a field its type in record *types*"). This retires the old type-position confusion guard: under `:`-in-terms, `{ x: Float }` in a pattern parsed as a constructor sub-pattern and needed a bespoke "`Float` is a type, not a constructor" diagnostic; under `=` the misreading is caught at the token (§16). One refinement, because the old guard's actual customer *meant an annotation*: when the text after the `:` names a type (`{ x: Float }`), the separator repair alone would be a wrong turn — `{ x = Float }` just errors again below — so in a pattern the fixit appends the typed pattern that gives the field's binder that type: "or, to give `x` the type `Float`, write `{x = (x: Float)}`" (§2.9). A keyword-named field has no pun (above), so its binder is written out: `{type = (t: String)}`. Text that names a constructor and no type (`{ mode: Verbose }`, `{ x: Some(n) }`) takes the separator repair alone, which is what it meant. The bespoke message survives only for the genuinely written `{ x = Float }` — `Float` there *is* a constructor-position name, and the error names the typed pattern it may have meant: "`Float` is a type, not a constructor; to give `x` the type `Float`, write `{x = (x: Float)}`" (§2.9), a keyword-named field's binder written out as above (`{type = (t: Float)}`).

### 2.5 Literal patterns — bare integer, `BigInt`, `Float`, `Dec`, and `String` forms

```
match n with
    0 => "zero"
    1 => "one"
    _ => "many"

match reading with
    0.0 => "zero" -- and -0.0: Eq<Float> is SameValueZero
    -2.5 => "minus two and a half"
    _ => "something else"

match answer with
    True => proceed()
    False => abort() -- NOT literal patterns: constructor patterns (§2.2)
```

- **Bool left this section (corrected 2026-07-29, #147).** `Bool` is now the prelude union `False | True` (Unions §8), so `True`/`False` in patterns are nullary **constructor patterns** (§2.2), and the exhaustiveness of the second example above is ordinary closed-constructor union checking (§7.1) — no literal machinery involved. The example is retained here as the contrast case, because it is the respelling of what was previously this section's Bool-literal example.
- **Once typed, a literal arm tests through `Eq` at the type of its position** — the scrutinee's at the top of an arm, the slot's beneath. The arm test is the position's value against the literal, through that type's `equals` — exactly the runtime comparison `scrutinee == lit` makes once both stand at one type — and it emits what that comparison emits (Operators §5.1): `===` at `Int`, `Nat`, `BigInt`, and `String`; at `Float` the SameValueZero shape, the inline test or the on-demand `__floatEquals` helper (Decisions Batch §1.5; the choice between the two texts is the emitter's, as at every `Float` comparison, Constraints §6.1) — at canonical prelude Dec the explicit numerical `Eq<Dec>` test (`dec.md` §8), and at canonical prelude `Rat`, where a bare integer literal is the fraction `k//1`, the fraction pattern's test of the canonical top and bottom, the two `Eq<Rat>` compares (`rat.md` §5; §2.10). Each case stands at a permitted literal type (the typing bullet below). The analogy to `==` is the runtime comparison's and reaches no further: typing a literal pattern is the checking rule below, under which the scrutinee is never widened, where an operand of `==` may be (Numeric Literals §5.1). Typed, the arm differs from a guard `when scrutinee == lit` only in that it is a pattern — it counts for reachability (§7.2), and a guard establishes no coverage (§3, §7.1).
- **A literal pattern is checked at the type of its position, and never widens it.** That type is the scrutinee's at the top of an arm and the slot's beneath (§4) — a constructor's payload, a tuple's component, a declared pattern's component (Pattern Declarations §3.1) — and the literal is checked against it in §4's checking mode: the literal adapts, the type it meets never widens. A **bare integer literal** contributes its numeric and equality constraints — `Num` and `Eq`, and `Signed` besides for a negative one (below) — and unifies with the type at its position. A nested position may still have an undetermined type when the literal is checked; ordinary inference and defaulting resolve it — a sibling arm, under the order licence §2.2 already grants beneath the top, or Numeric Literals §4's default, which no order changes: `Some(0)` under `match None with` is a match at `Option(Int)`. That holds where the position lies in the enclosing function's own parameter type: such a position is never quantified, but takes §4's default where the function generalizes, so its caller meets an `Int` (the next bullet). None of this alters §6.1's requirement at the top: a scrutinee still a variable at dispatch is refused there, before its arms are checked. **The permitted-literal-type restriction is checked on the resolved type.** An integer literal's resolved type must be `Int`, `Nat`, `BigInt`, `Float`, canonical prelude `Dec`, or canonical prelude `Rat` — the literal is `fromNat` of its payload there, its value the one `x == 0` compares against, at `Rat` the fraction `k//1` (below) — and a resolution to a type honoring `Num` and `Eq` outside them (a user's `Tally` honoring both; a declared variable under `<a: (Num, Eq)>`, reachable beneath the top — `Some(0)` at `Option(a)` — where the guard the refusal names works), the constraints satisfied and the check after them, is refused at the literal with the guard named as the spelling: "`0` is not a pattern at `Tally`; bind a name and test it in a guard: `x when x == 0`" — beneath the top the rewrite replaces the literal with a fresh binder the arm does not already bind, the test going in the arm's guard (§3): `Some(y) when y == 0` — a failure to type, so §7.3's fourth tier reads the arm as `_`. At a type that does not honor what the literal demands the constraint fails first, and **the diagnostic is delegated**: the arm draws the report a failed constraint of `x == 0` draws at that type, one report per unmet constraint, with Method Syntax §9 row 15's written-face rider omitted in pattern position, and no replacement offered. The delegation is of the diagnostic alone — a pattern's typing is this bullet's, not `==`'s. Nothing widens: an `Int` scrutinee is matched at `Int`, a `Nat` at `Nat`, and no seat of the numeric lift (Numeric Literals §5.1) exists in a pattern — the lift is an operation's, and a pattern is not one. An **unsuffixed decimal literal** requires `Float`: it is `Float`, monomorphic, in a pattern (Numeric Literals §1), and at a position of any other type — `Int`, `Rat` — it is the ordinary mismatch, `expected Int, found Float`. The promotion an expression receives at a known exact target (Numeric Literals §5.1) does not reach patterns (below). A **String literal** requires `String`. A decimal literal's value is the lexer's (Lexer §5): the correctly rounded binary64 — `1.0e308` is a legal pattern, `1.0e-400` underflows to the pattern `0.0`, and `1.0e309` is the lexer's own overflow error (Lexer §10) and the one report: a construct the lexer has already diagnosed draws no further report from the pattern seat. At its resolved primitive the literal's value is one the compiler computes (§7.2), and the emitted arm carries it in that type's spelling (Numeric Literals §5.2: `0.0` at `Float`, `0n` at `BigInt`).
- **A position only a literal pattern touches is an `Int`, never the caller's** *(#1637)*. A number type at a bare integer literal's position that no line of the enclosing function settles, whether it is part of a parameter's type or the whole of it, takes Numeric Literals §4's default where the function generalizes, and is never quantified:

  ```
  let f(o) =
      match o with
          Some(1) => "one"
          _ => "other"
  ```

  Nothing in `f` settles the type of the number in `o`, so `f` is `(Option(Int)) -> String`, and `f(Some(1d))` is a type mismatch at the call, `expected Int, found Dec`, labelled at the parameter: "a number in `o` became an `Int` here: a pattern tests it with a number nothing had decided — write `o: Option(Dec)`". Where the parameter is itself the number, `let f(x) =` with `match Some(x) with`, the label reads "`x` became an `Int` here: … — write `x: Dec`", and a part of the parameter's type the function leaves undecided is written as a hole, and a record as the fields its patterns and its body name, with an open row for any others: "write `p: (Dec, _)`", "write `r: {n: Dec, ...}`". An exported function writes its whole signature, where a hole is refused (Modules §4.1.1), so there such a label ends "write its type here" (Numeric Literals §4's report). Where the caller's type is not one a literal pattern may stand at, writing it would be refused in turn, so the label advises the guard instead: "… — a pattern cannot test a `Tally` with a number; bind a name and test it in a guard". A line that settles the position decides it, in any order of the lines: with `let d: Dec = x` in its body, `match Some(x) with` is a match at `Option(Dec)`. The reason is this section's and §7.2's: a literal pattern stands only at a permitted type, and the matrix judges a literal by an `Eq` the compiler computes, so a position left to the caller would carry a test nobody can state. The generic spelling is the guard, an ordinary expression whose `==` runs through the caller's `Eq`: with `Some(y) when y == 1 =>` for its first arm, `f` is `<a: (Eq, Num)> (Option(a)) -> String`, as `x == 1` keeps a function generic over `Num` and `Eq`. A position that cannot be an `Int`, because it also carries a demand `Int` does not meet — divided with `/`, it demands `Frac` — stays the caller's, and its literal is refused: "`1` is not a pattern at a type left to the caller; write the parameter's type, or bind a name and test it in a guard: `Some(y) when y == 1`", the guard clause dropped where no guard can be offered — inside an or-pattern, at an arm that already has a guard, and outside an arm. A declared variable is the author's: `Some(1)` at `Option(a)` under `<a: (Num, Eq)>` draws the refusal above, "`1` is not a pattern at `a`; …"; a parameter a `match` tests as its bare scrutinee is §6.1's, an `Int` where it is made.
- **An unsuffixed decimal-point literal pattern is a `Float` pattern**, even at a
  `Dec` scrutinee: the promotion expressions receive (Numeric Literals §5.1, #525)
  does not reach patterns. At a `Dec` scrutinee the mismatch names the `d`
  spelling of the same value: "…; a `Dec` pattern is written with the `d` suffix:
  `0.5d`". Extending promotion to patterns is #1054.
- **A `d`-suffixed literal requires canonical prelude `Dec`**, with no widening
  of the scrutinee or lookup through a shadowing type/module name. Its exact
  coefficient and decimal places follow `dec.md` §3 and Lexer §5. This is a
  specific additional permitted nominal type, not permission for arbitrary
  `Num`/`Eq` types to supply literal patterns. Bare integer patterns at Dec use
  zero-place integer construction, then the same numerical equality. Tests and
  coverage ignore retained-place differences: `5d`, `5.00d`, and bare `5` at a
  Dec position are one case. Negative zero is the same case as zero. A finite
  list of Dec literals cannot exhaust Dec; its numerical domain is unbounded.
- **A bare integer literal at canonical prelude `Rat` is the fraction over one** *(#1638)*. `Rat` is a second specific permitted nominal type, for the bare integer form alone, and likewise not permission for arbitrary `Num`/`Eq` types to supply literal patterns. It is the prelude's `Rat`, named by identity as the fraction pattern names it (§2.10), so a user type named `Rat` keeps the typing bullet's refusal. At a `Rat` position `k` is the case `k//1`, and `-k` the case `-k//1` (`Rat` honors `Signed`, below):

  ```
  let f(r: Rat): String =
      match r with
          1 => "one"
          _ => "other"
  ```

  `f(1//1) ++ f(2//2) ++ f(1//2)` is `"oneoneother"`. The literal tests what that fraction pattern tests, the canonical top against `kn` and the bottom against `1n`, so no dictionary and no user code runs, and `1` emits as the written `1//1` does (§8). Reachability and coverage read it as that fraction too (§7.1, §7.2): `1` and `1//1` are one case, and a match of literal arms alone is missing `_//_`. A position settled as `Rat` after the literal is read, by a later arm's `Some(1//2)` or by a later line, is read the same way. A bare literal beyond the safe-integer range takes the range bullet's repair, the fraction with an `n` top (below). Only the bare integer form stands at `Rat`: a decimal-point literal is a `Float` pattern and a `d` literal a `Dec` one, each the ordinary mismatch there, `expected Rat, found Float` and `expected Rat, found Dec`, and an `n` literal is a `BigInt` pattern, refused there as well (Exact Integer Widening §5).
- **An `n`-suffixed literal requires `BigInt`, in a pattern as in an expression** (Numeric Literals §1, #898). `0n`, `9007199254740993n`, and `-9007199254740993n` are literal patterns. The payload retains arbitrary precision; it never passes through a binary64 number. This form introduces no polymorphic `Num` variable: it unifies its monomorphic `BigInt` with the type at its position, resolving an undetermined nested position to `BigInt`, and at another concrete type draws the ordinary mismatch (`expected Int, found BigInt`, for example). Nothing widens. A negative suffixed literal is the exact negation of its BigInt payload; `-0n` is `0n`. Matching uses `Eq<BigInt>` and emits `===` against the corresponding JavaScript bigint literal. These are full literal patterns wherever the grammar admits a pattern, including nested, or-, and as-patterns and exception payloads; ordinary refutability and coverage rules apply. A finite set of BigInt literals still needs a catch-all. Bare integer patterns retain their existing typing and safe-integer payload limit; the suffix is required to write an integer pattern outside that range.
- **An oversized bare integer in a pattern remains a range error, with a context-valid repair** (#898). The lexer detects the out-of-range payload and preserves an invalid recovery form so the enclosing pattern and following arms still parse. At a position resolved to `BigInt`, the diagnostic suggests appending `n`, preserving the sign and all digits. At a position resolved to canonical prelude `Rat`, where the literal is the fraction over one, it suggests that fraction with an `n` top, sign and digits preserved: "integer literal exceeds Int range; write `9007199254740993n//1` for a Rat", and `-9007199254740993n//1` for the negative. At any other position, or one whose type is unresolved, it reports the range error without either repair or an explicit-conversion suggestion: expressions are not patterns, and a BigInt literal cannot repair a different position type. The invalid literal supplies no numeric inference or literal coverage key. Recovery follows §7.3: read it as `_` for exhaustiveness and irrefutability, never as a shadower for reachability. It draws no additional pattern or layout error merely because its token was invalid.
- **A `Float` literal matches through `Eq<Float>`, which is SameValueZero** (Decisions Batch §1) — the language's one `Float` equality, and the one `==` uses. So the arm `0.0` matches `-0.0`, exactly as `x == 0.0` is true of it: a literal pattern reads as exactly as `==` reads, no more and no less, and a program that must tell the zeros apart does so in a guard, by an operation that can — `Float`'s division follows IEEE 754, so of the two values `x == 0.0` admits, `1.0 / x` sends negative zero alone to `-Float.infinity`, and `x when x == 0.0 and 1.0 / x == -Float.infinity` picks it out, both conjuncts load-bearing (a reciprocal overflows to `-Float.infinity` for every negative value below about `5.6e-309` too) — since neither `==` nor a pattern will. No tolerance is implied and none exists — a computed value matches `0.1` only where `==` says so — and the pattern adds no coercion and no rounding of its own beyond the lexer's. `Float.nan`, `Float.infinity`, and `-Float.infinity` are **terms, not literals** — a pattern names nothing but binders, constructors, and declared patterns (§2.8), and a negated name or a division is an expression — so the named special values are tested in **guards**, which the same equality makes work, `NaN` included:

  ```
  match value with
      x when x == Float.nan => "not a number"
      x when x == Float.infinity => "positive infinity"
      x when x == -Float.infinity => "negative infinity"
      _ => "finite"
  ```

  Three guards and a catch-all: the guards contribute nothing to coverage (§3, §7.1), the `_` supplies it by the ordinary rule, and nothing is special-cased for the special values. There is no constant pattern and no expression pattern; the guard is the spelling, and a spelling that reads like a pattern — `Float.nan` or `-Float.infinity` in pattern position — is refused at the name with the guard as its rewrite: "`Float.nan` is a value, not a pattern; bind a name and test it in a guard: `x when x == Float.nan`" — the Rewrite Rule's obligation (Declarations Preamble §1.1), and the former ban's own fixit, kept at the one seat where a reader still reaches for it. **The guard is offered only where it is valid at that position**: the term's type unifying with the position's, and the `Eq` the comparison needs — and, for a negated spelling, the `Signed` — in scope there; where it is not, the report stops at "`Float.nan` is a value, not a pattern" and offers nothing, a fixit that would not compile being worse than none. The same holds of every guard this section names as a rewrite. The refusal is the parser's, and it is general — the message carries the spelling written, `Float.nan` being its instance: a qualified name in pattern position is a constructor's spelling (`Direction.North`, §2.2), and one whose last segment is non-uppercase-start is no constructor's: the parser refuses the form, and the message is selected once names resolve — the sentence above where the segment names a term (`Helper.zero`); Pattern Declarations §7's own where the module exports a pattern of the spelling (`Time.clock`: "there is no qualified suffix — `clock` is a pattern, written `(a, b)clock`"); and, where the module exports nothing of the spelling (`Time.zilch`), the report the spelling draws in expression position, "module `Time` does not export `zilch`" (Modules §3.1, §10), a rewrite never being offered for a value that does not exist. A qualifier that binds no module alias never reaches the selection: it is Modules §5.1 rule 1's report at this seat as at every other — "no module alias `Regex`; `import Regex`" (Modules §10's row names the pattern position). `-` in pattern position is followed by a numeric token, forming the negative literal, or by such a spelling, whose sign rides the value sentence — "`-Float.infinity` is a value, not a pattern; bind a name and test it in a guard: `x when x == -Float.infinity`" — and is dropped by the other two, which name no value. One report, at the name: a pattern that failed to parse is read as `_` by coverage and is never a shadower (§7.3's fourth tier), so no reachability report rides beside it.
- There is no `Char` type in Hexagon; single-character strings are `String` literals like any other.
- Negative literals: `-3`, `-3n`, `-2.5`, and `-2.5d` are legal as literal patterns — the parser forms the signed literal pattern from the `-` and the token, which itself carries no sign (Lexer §5); a pattern's only infix forms are `|`, `as`, and `//` (§2.10), and none is a unary minus, so there is no unary-minus expression to collide with: `-1//3` is the fraction pattern whose top is the literal `-1`. `-0.0` is a literal pattern, and it is the pattern `0.0` for every judgment (§7.2). A negative bare integer literal is `negate` over its payload at the type of its position (Numeric Literals §3) and requires `Signed` of it: a pattern at `Int`, `BigInt`, `Float`, canonical prelude `Dec`, and canonical prelude `Rat` (the permitted literal types that honor `Signed`; a `Signed` type outside them is the typing bullet's refusal), and at a type honoring no `Signed` the demand is unmet and the diagnostic is delegated as above — at `Nat`, Modules §7.6's closed-pair sentence, Method Syntax §9 row 15's rider omitted, as in every pattern position: "type `Nat` has no `Signed` instance; its only legal homes are the module declaring `Signed` and `Nat`'s prelude companion module, both outside project source, so this pair's honored set is closed — change the type, or go through the operations those homes export" — at an arm, changing the type is an ascription on the scrutinee, `match (size: Int) with`. The demand is judged whatever the payload, `-0` included; only where the sign is admitted is `-0` the literal `0` (§7.2).

### 2.6 Or-patterns `p | q`

```
Circle(_) | Rect(_, _) => "has area"
0 | 1 => "small"
{ status = Pending } | { status = Queued } => wait()
```

- Alternatives are tried left to right; first match wins (observable only through binding, since patterns are pure — guards live outside, §3).
- **Same-bindings rule (F#):** every alternative must bind exactly the same set of names, each at unifiable types. Violation is a hard error naming the offender: "`x` is bound on the left of `|` but not the right." The common case binds nothing.
- `|` in pattern position is unambiguous: arms are layout-separated, union declarations are a different context, and there is no expression-position `|` in the language at all.
- Or-patterns nest: `Some(0 | 1)` is legal.
- **Spelling is `|`, not `or`** — decided (see §10). The pattern bar deliberately echoes the union-declaration bar: `match`'s "either of these alternatives" mirrors `union`'s "any of these alternatives," one symbol for one concept. The words-only rule (Operators §1.2) does not apply: it bans duplicate spellings of *Boolean value operators*; pattern `|` evaluates nothing and combines shapes, a role `|` already owns at declaration sites.

### 2.7 As-patterns `p as x`

```
Node(Leaf, x, Leaf) as leaf => promote(leaf)
Envelope(Header(id) as h, body) => log(id, h); deliver(body)
Circle(r) as s when r > 0.0 => draw(s)
```

- Matches `p`; on success additionally binds `x` to the *whole* value matched at this position. Zero-cost: the value is already in hand; emission is one `const`.
- `as` is the **loosest** pattern operator — looser than `|` — so `A(x) | B(x) as v` binds `v` to the whole in both alternatives, automatically satisfying the same-bindings rule. Parenthesizing the other way (`A(x) | (B(x) as v)`) then *fails* same-bindings, correctly.
- **Refutability-transparent** (§5): `p as x` is irrefutable iff `p` is.
- The `as` binder participates in the whole-pattern duplicate check (§2.1).
- Keyword choice: `as`, not `@` — words-only aesthetic (Operators §1.2), F# precedent. `@` in a pattern is a lex/parse error with the fixit "Hexagon spells as-patterns with `as`".

### 2.8 What a pattern is not

Patterns contain **no operators, no calls, no expressions**. `C(...)` in pattern position is constructor syntax resolved by the case rule, never a call, and `p1//p2` is the fraction pattern (§2.10), never the operator: it reads the two fields every `Rat` holds, in lowest terms already, so it is no exception to what follows. There is no evaluation inside a pattern; the only runtime work a pattern performs is tag tests, field/slot reads, and `Eq` tests for literals. Anything computational belongs in a guard. **One exception, and only one:** a declared pattern `(…)name` applies its `view` — a function the declaration requires to be pure, applied at most once per pattern per position (Pattern Declarations §2.1, §5) — which is why it is the exception this sentence can afford.

### 2.9 Typed patterns `(p: T)`

```
let (a: Int, b) = parse(line) -- a tuple pattern's component
for (k: String, v) in counts do -- a loop's pattern
pairs.map(((k: String, v)) => k) -- one parameter, destructured, a component typed
let UserId((n: Int)) = id -- a constructor's slot, in its own parentheses
let { total = (t: Dec) } = order -- a record field's sub-pattern, likewise
[(first: Int), ...rest] => first -- a vector element, in an arm
(Circle(r) | Square(r) as s: Shape) => area(s) -- an arm; the colon ends the element
```

- **The element rule.** Inside a pattern's parentheses every element is `pattern (: Type)?`, as inside an expression's parentheses every element is `expression (: Type)?` (Ascription §2.1) and inside a parameter list every element already is (Ascription §2.3). One unannotated element is grouping (§6.5); one annotated element is the **typed pattern** `(p: T)`; with a top-level comma the parentheses are a tuple pattern whose components may each carry a type, `(p1: T1, p2)` being `((p1: T1), p2)` with the inner parentheses dropped. There are no 1-tuples (Products §2.1), so the readings never meet. The type grammar is the annotation grammar (Functions §4.1).
- **Parentheses only.** A pattern mirrors the value it takes apart (§2.8), and an expression takes a type only inside parentheses (Ascription §2.4): `Some(1: Int)`, `{ x = 1: Int }` and `[1: Int, 2]` are not ascriptions. So a constructor's slot, a record field's sub-pattern and a vector element take a type inside their own parentheses: `Some((n: Int))`, `{ x = (n: Int) }`, `[(n: Int), ...rest]`. `Some(n: Int)`, `{ x = n: Int }` and `[n: Int]` are parse errors whose fixit is that spelling. A vector pattern's rest is a binder, not an element, and takes no type (Collections Part 3 §3.1): its type is the vector's. A declared pattern's component list mirrors its expression form's, which is an argument list (Pattern Declarations §3.2), so a component takes a type in its own parentheses, as a constructor's slot does: `((h: Int), m)clock`.
- **The colon ends the element** (Ascription §2.2). It is looser than `as` and `|`: `(A(x) | B(x) as v: T)` types the whole or-pattern, and `v` binds at `T`. To type a part, parenthesise the part: `(A((x: Int)) | B(x))`.
- **Typing.** In checking mode (§4), at type τ, `(p: T)` elaborates `T` in the enclosing declaration's annotation scope, unifies τ with it, and checks `p` against it. A failed unification is the ordinary type mismatch, reported at the written type. Nothing else: no constraint form and no second pass, as for ascription (Ascription §9 item 3).
- **It decides what it writes.** The written type is unified before `p` is checked, so wherever `p` reads its position's type it reads the written one. The constructor door opens on it (§2.2: "the slot type at the pattern's position"), as it already does on a parameter's written type. A number type nothing decided takes it before a binder would make it an `Int` (Numeric Literals §4): `for (x: Nat) in [1, 2, 3] do` binds `x : Nat`, and `let (x: Float, s) = (1, "x")` binds `x : Float`, the literal typed, not converted, as at `let x: Float = 1`. At a `match`, a typed pattern names the head its type writes (§6.1 rule 2), so `match 3 with` followed by `(n: Nat) =>` binds `n : Nat`. At a lambda's pattern parameter it decides the parameter's type, and so the function's inferred type; a box's parameter reads it as a written parameter type (Numeric Literals §4's box rule). And a name a typed pattern binds has a written type, as a parameter's annotation gives one, wherever the text-decides test asks (Method Syntax §3.1).
- **A claim, never a test.** The type is static. `(p: T)` performs exactly `p`'s run-time work (§2.8), is irrefutable exactly when `p` is (§5.1), contributes to coverage exactly what `p` does (§7), and emits as `p`. A type the value does not have is a compile error, never a failed match: type-test patterns stay rejected (§10).
- **Never a conversion.** A pattern takes apart a value that already exists, and no conversion that does work, Functions §4.3's widenings and adaptations, reaches into an existing value (Functions §4.3's final-check paragraph). A type the part does not have is the ordinary mismatch at the written type, and its first rewrite writes the type the part has, as this module spells it, with a hole for each part inference has not settled — `(x: Int)`, `(o: Option(_))` — or removes the type where this module cannot spell it. Where a specified conversion from the part's type into the written one exists, the report says why none happens and names where it would. With `n` written `n: Int`, `let (x: Float, s) = (n, "x")` is refused with "`x` is an `Int` here: a type in a pattern says what the part is and converts nothing; write `(x: Int)`, or to convert, write the type on the binding: `let (x, s): (Float, String) = …`", since the binding's annotation faces the value and converts a part its right-hand side builds (§6.3; Functions §4.3) whose type the text decides (Numeric Literals §5.1). Everywhere else — a value that already exists (`let (x: Float, s) = pair`), a part whose type only inference gave, a lambda's pattern parameter, a `for` head, an arm — the conversion is named written out: "`x` is an `Int` here: a type in a pattern says what the part is and converts nothing; remove the type and convert `x` where it is used: `Float.fromInt(x)`".
- **Type variables are the declaration's.** A type variable written in a pattern is one of the enclosing declaration's rigid variables (Functions §4.1), shared with its parameter annotations, return annotation, ascriptions and the types its other patterns write; a name not written elsewhere in the declaration introduces a rigid variable scoped to it. Its scope is exactly an ascription's (Ascription §3.1), that section's destructuring sentence included: a destructuring `let` at top level is a declaration of its own, and a nested one scopes the variables its pattern writes as an ascription in its right-hand side would. A pattern's type variable never binds to the type it meets. A declared variable's reports are Functions §10's declared-type-variable rows, worded for this spelling as Ascription §5 words them for its own; at `let (n: a, s) = (42, "x")`, "`a` is a declared type variable, but `42` can be only a `Num` type; write the concrete type you mean in the pattern — `(n: Int)` — or remove the type". Holes and constrained holes are legal (`decisions-ml-dialect-annotations-2026-08.md` §5.1): `(xs: Vector(_))`. The whole-type hole `(p: _)` is inert, as `x: _` is (§5.2 there), and canonical formatting drops it, with its parentheses where they group nothing else.
- **A function fits the claim.** A typed pattern is a use of the part it stands on, and reads it as a written type reads a value at a use (Effects §2.6), elaborating no conversion that does work: the claim meets the part as a use meets a value (Effects §3.4, its limits included), each arrow it receives that the text decides read as its colour or more, by variance, and the written type decides each slack. So a function the text decides pure fits a `->!` claim at a `match` arm and a `for` head as at a `let`, over a name as over a literal: with `x: (() -> Unit, Int)`, `match x with` followed by `((f: () ->! Unit), n) => f!()` is accepted, as `let ((f: () ->! Unit), n) = x` is. What the declarations of the constructors the pattern names write of a part is the text's, whatever the value it is taken from, the whole part where they write all of it and the arrows they spell where they write it in part (Method Syntax §3.1, Effects §3.4): with `A(f: () -> Unit)`, `A((f: () ->! Unit)) => f!()` is accepted over a `u` no type is written for and at a `catch` arm, as over `u: U`, while a slot written as a type parameter is the value's (`Some((f: () ->! Unit))` over an `o` a `let` fixed, below). The binder takes the written type, so its calls wear the marks it writes. Fitting, which the annotation doctrine §2.4 counts among the specified conversions, does no work at run time: it is an instantiation, not a subsumption (Effects §2.6). So the reason no conversion reaches a value that already exists does not reach it, and with the claim deleted, the same type written on a binding at a use (`let g: () ->! Unit = f`) types the program. The reverse stays refused: a function that is impure, or may fail, under a claim silent on that colour is the mismatch above, at the written arrow. So is an arrow the claim writes in a parameter of its type that marks a colour the part's parameter is silent on: that arrow is handed functions, so it says the part accepts a function it refuses. So too, where the part's arrow was fixed before it arrived (Effects §4.3), is an arrow that marks a colour that arrow does not do, or, in a parameter of the claim's type, is silent on a colour the part's parameter marks: an arrow the text does not decide is met as it was fixed, not as its colour or more, and fits only a claim that says what it does. Each such report names the colours that cannot hold, and its first rewrite changes exactly those on the written arrow, and nothing else (Hexagon Way 7): `let (f: () -> Unit) = save0` names `(f: () ->! Unit)`; `(f: () ->^ Unit)` over a function that is impure but cannot fail names `(f: () ->! Unit)`, keeping the `^`, which holds; `((m: (() ->! Unit) -> Unit), n)` over `x: ((() -> Unit) -> Unit, Int)` names `(m: (() -> Unit) -> Unit)`; and `Some((f: () ->! Unit))` over an `o` whose type a `let` fixed as `Option(() -> Unit)` names `(f: () -> Unit)`, where a `_` the claim wrote would stay a hole; `Some((f: (() -> Unit) -> Unit))` over `o: Option((() ->! Unit) -> Unit)` names `(f: (() ->! Unit) -> Unit)`. A following arrow is written as its constant where the claim stands at a head binder (below). Where the arrow is an alias's, which the claim does not write, the first rewrite is the type the part has, whole, as for any type the part does not have, or removes the type where this module cannot spell the part.
- **A claim, not a face.** A type written inside a parameter's pattern says what a part of the argument is; the parameter's face is what is written on the parameter. So an exported function whose name does not carry its whole type writes each parameter's type on the parameter (Modules §4.1.1), `((a, b): (Int, String))`, and a hole inside the pattern is a claim like an ascription's in the body, outside the total-contract fence (annotation doctrine §5.4). A function type there is data: a parameter whose own type is not written is no callback (Effects §2.2.1), so the claim's arrows are constants, as a function's in a tuple parameter are. `((f: () ->! Unit)) => f!()` is impure whatever it is handed; `(f: () ->! Unit) => f!()` writes the parameter's type, whose `->!` is the callback's colour (Effects §2.4), and follows what it is handed.
- **It reads through where a rule asks what a pattern is.** A typed pattern takes nothing apart, so a rule that reads a pattern through grouping reads it through a type too: `let (g: (a) -> String) = describe` is a bare binder over a function and keeps the evidence seat (Functions §8.2), as `let g: (a) -> String = describe` does, and `let (_: T) = e` binds nothing, the bare-`_` error of §6.3 with the fixit `ignore((e: T))`.
- **A following arrow follows the binders' class** (§4: binder class is positional). In a `let` pattern, the function types in a pattern's type are elaborated as a binding annotation's are (Effects §2.2's list): a function type is a signature of its own, a function in the data it describes a signature nested in it, and Effects §2.2.1's inlet rule reads them as it reads that annotation, refusals and their wording included; the type still does no conversion that does work (§6.3). So `let ((m: (() ->! Unit) >-> Unit), n) = (run, 1)` binds `m` as `let (m, n): ((() ->! Unit) >-> Unit, Int) = (run, 1)` does, and both `m(noop)` and `m!(save0)` stand. Over a right-hand side that does not generalize (Functions §8 item 7: `let ((r: (() ->! Unit) >-> Unit), n) = make()`), the binder is one value too, and its type reads as the binding annotation on the same name reads there; #1512 settles that for both. At a `match` or `catch` arm, a `for` head and a lambda's parameter, whose binders are head binders and never generalize (§4), a following arrow in a pattern's type is refused (Effects §2.2.1, §4.4): each such binder holds one value whose calls share one colour, so no call of it follows only what that call hands it. The fixit is the arrow's constant, and the refusal reads as it (Effects §4.4). For the same reason a head binder's type is no signature and writes no callback: a callback's colour is instantiated fresh at every call (Effects §2.4), which one value's calls cannot have. Its function types are data, as inside a parameter's pattern (above), each arrow the constant it spells, and it hands nothing.
- **Every position.** The form is legal in all five positions (§1, no per-position dialects). At a `match` or `catch` arm the claim is checked as anywhere. A constructor's name written as a pattern's type is a constructor, not a type, and the report says so and names what compiles where it stands. Where the position can test and the constructor is one of its type's — an exception's at a `catch` arm, a union's at a `match` arm where the type at its position, the arm's top or a slot beneath it, is that union (`Some((s: Circle))` under `Option(Shape)` names `Some(Circle(_) as s)`) — it names the pattern that matches the constructor: "`ParseError` is an exception's constructor, not a type; a type in a pattern says what the value is, it does not test it — match the exception with `ParseError(_) as e`", "`Circle` is a constructor, not a type; … — match the constructor with `Circle(_) as s`" (one `_` per slot, none for a nullary constructor). Anywhere else — a `let`, a `for` head and a lambda's parameter, gated by irrefutability (§5), or a constructor of another type — it names the type the position has, spelled as the mismatch's first rewrite spells it: "…; write the type: `(s: Shape)`", `(o: Option(_))`, `(e: Exn)` beneath a `match` arm's top where the slot is an `Exn`. At a `match` arm's top over an `Exn` scrutinee, §6.1's refusal of the scrutinee leads and this report is not made. A nominal record's constructor is named as its type is, so `(p: Point)` is the type.


### 2.10 Fraction patterns `p1//p2`

```
match r with
    0//_ => "zero"
    n//1 => "the whole number ${n}"
    n//d => "${n} over ${d}"

let n//d = 4//-5 -- irrefutable; n = -4n, d = 5n
```

`p1//p2` matches every `Rat` and takes it apart into its top and its bottom, in lowest
terms with a positive bottom, as `Rat.top` and `Rat.bottom` read them (`rat.md` §3); `p1`
and `p2` match those two `BigInt`s. It is the value form `//` (Operators §6.4) in pattern
position: a language form, like `..`, not a declared pattern, so nothing is imported to
write it, and it names the prelude's `Rat` by identity (Intrinsics §7). Its sides are
patterns of the forms above, and it does not chain: `1//2//3` is refused as the
expression is (Operators §6.4).

- **A view of the canonical pair.** The value `2//6` is the fraction `1//3`, and no
  fraction comes apart as `2` and `6`. A `//` pattern whose literals show it can never
  match — both sides literal and not in lowest terms, or a literal bottom of zero or
  less — is a dead case, refused with the spelling that matches where one exists (§7.2).
- **Sides are checked at `BigInt`, and do not widen** (§2.5). A bare integer literal side
  is a `BigInt` literal there; a `1.50d` or `0.5` side is the ordinary mismatch, and so is
  a `d` literal pattern at a `Rat` subject (Exact Integer Widening §9).
- **A bare integer literal at a `Rat` is the fraction `k//1`** (§2.5), and `-k` is
  `-k//1`: for every judgment, the test, coverage, reachability and emission, the
  literal is that pattern, so `1` and `1//1` are one case (§7.2).
- **Coverage** reads `p1//p2` as a declared pattern's one-constructor shape (Pattern
  Declarations §4): one complete signature over `Rat`, with two components at `BigInt`. Its
  witness prints with `//` between its sides: `_//_`.
- **The opaque refusal** (§2.4) at a `Rat` abroad names it: "cannot destructure opaque
  record `Rat`; match it with `top//bottom`".
- **Emission.** The top and bottom are read once per position, as a declared pattern's
  view is applied once (Pattern Declarations §5), and the sides are tested as a tuple's
  components are.

---

## 3. Guards — `pattern when expr => body`

```
match shape with
    Circle(r) when 0.0 <= r < 100.0 => draw(r)
    Circle(_) => tooBig()
    _ => skip()
```

- **`when` is arm syntax, not pattern syntax.** The grammar of a match/catch arm is `pattern [when expr] => body`. A guard therefore always covers the *entire* arm pattern — `A(x) | B(x) when g` guards both alternatives — and can never appear inside a nested pattern. This placement is decided; guards-in-patterns would wreck or-pattern factoring, the same-bindings check, and exhaustiveness locality, for no expressive gain.
- The guard is an ordinary `Bool` expression with the pattern's binders in scope. Chained comparisons (`0 <= x < 100`) work exactly per Operators §5.3–5.4 and are the idiomatic guard spelling for ranges — this is the interaction that makes range *patterns* unnecessary in v1 (§11.2).
- **Guard termination (grammar pin):** the guard expression is terminated by the arm's `=>` — a top-level `=>` after `when` always belongs to the arm, never to a lambda. Without this pin, `p when f => x` would maximal-munch `f => x` as an eats-right lambda (Operators §3.2) and never find the arm's arrow. Same resolution as F#'s. **The arm's claim on the arrow is dropped inside any bracket** — `(`, `[`, `{` — because a bracket must close before the arm's `=>` can arrive: `p when apply(f, x => x > 0) => body` is legal, and the parenthesized `(x => x > 0)` is a style choice, not a requirement (this sentence formerly read "must be parenthesized"; softened July 2026). Only a lambda written *bare at the guard's top level* is unavailable, and it is unavailable at no cost: a guard must be `Bool` and a lambda never is, so the claim can never suppress a well-typed program.
- **The diagnostic "`=>` ends the guard; parenthesize the lambda" is retired** (July 2026), superseded by the pin it was written to repair. The parse it caught now succeeds — `p when f => x` reads as guard `f`, body `x`, which is exactly what the pin asks for — so the fixit has no trigger, and firing it would mean guessing that a user who wrote a valid guard meant a lambda. A bare lambda genuinely intended at guard top level surfaces as an honest type mismatch (`Bool` expected, function found), which names the real problem.
- **Evaluation order is normative** (guards may be effectful): arms top to bottom; a guard is evaluated only after its arm's pattern has matched, at most once per `match` evaluation; if the guard is `False`, matching falls through to the next arm as if the pattern had failed.
- **A guarded arm contributes nothing to exhaustiveness** (§7.1). The checker does not attempt to prove guards total — not even `when True`. A match whose domain is only covered by guarded arms is non-exhaustive: hard error. This bites harder than F#'s warning; that is the point and the house rule (no warning tier).
- Guards appear only where arms appear: `match` and `catch`. There are no guards on `let`, `for..in`, or lambda parameters — those positions demand irrefutability, and a guard is the maximally refutable construct.

---

## 4. Typing patterns

Pattern typing is checking-mode against the scrutinee type, structurally:

- `_`, `x`: any type; `x` binds at the scrutinee type, monomorphic while the pattern is checked. Its binder class comes from that position, not from this pattern form (§1), and so does generalization: a head binder never generalizes; a `let` pattern's names take Functions §8's rules (§6.3).
- `C(p...)`: `C` resolves per §2.2 — in scope, else in the expected type, which a door-resolved head reads before anything unifies — then the scrutinee unifies with `C`'s union (or nominal record) type at a fresh instantiation, and sub-patterns check against the instantiated slot types. (A scope-resolved head may thereby *determine* an undetermined scrutinee; a door-resolved head was determined by it.)
- Tuples: arity check, then componentwise.
- Records: each mentioned field's sub-pattern checks against that field's type; on an unknown scrutinee type, each mentioned field *constrains* the row exactly as dot-access does (fresh hidden tail — Products §3.2). Row vocabulary stays banned from diagnostics.
- Literals: a bare integer literal contributes `Num` and `Eq` (a negative one `Signed` besides) and unifies with the type at its position, ordinary inference and defaulting resolving an undetermined nested one; the permitted-literal-type restriction is checked on the resolved type, and at canonical prelude `Rat` the literal is the fraction pattern `k//1` (§2.10); an `n`-suffixed literal requires `BigInt`, an unsuffixed decimal literal `Float`, a `d`-suffixed literal canonical prelude `Dec`, a String literal `String`; nothing widens, and the arm's test is `Eq` at that type (§2.5).
- `p | q`: both check against the scrutinee type; binder types unify pairwise per the same-bindings rule.
- `p as x`: `p` checks against the scrutinee type; `x` binds at it.
- `(p: T)` (typed pattern): `T` elaborates in the enclosing declaration's annotation scope and unifies with the scrutinee type; `p` then checks against `T` (§2.9).

- Vector patterns: typing per Collections Part 3 §3.2 (checked against `Vector(t)`; rest binders at `Vector(t)`).
- `p1//p2` (fraction pattern): the scrutinee unifies with the prelude's `Rat`, named by identity; `p1` and `p2` check against `BigInt` (§2.10).
- `(p1, ..., pn)name` (declared pattern): `name` resolves per Pattern Declarations §3.3 — in the pattern namespace, else in the expected type's home module's exported patterns; the scrutinee unifies with the pattern's subject at a fresh instantiation; sub-patterns check against the instantiated component types (Pattern Declarations §3.1).

Binder class is positional (Statements §5): arm, lambda-parameter, and loop-pattern binders are head binders and shadow freely; `let`-pattern binders are sequential and may not reuse in-scope names or names whose definition is in progress (Statements §5.4, §5.1). All binders within one pattern are simultaneous (whence the duplicate rule) and monomorphic while it is checked. Arm, lambda-parameter and loop binders never generalize; the names a `let` pattern binds generalize by Functions §8's rules, at the binding's one evaluated value (`decisions-ml-dialect-generalization-2026-08.md` §13.6), so a destructuring `let` never quantifies a constrained variable.

---

## 5. Irrefutability — the gate on binding positions

This section is the spec's center of gravity; implementers and doc-writers should get it exactly right.

### 5.1 The judgment

> A pattern `p` is **irrefutable at type `T`** iff `p` matches *every* value of `T`.

Operationally: run the exhaustiveness algorithm (§7) on the single-row matrix `[p]` against `T`. Irrefutable ⇔ exhaustive. **One algorithm serves both judgments** — implement it once; do not write a second syntactic approximation that will drift.

Consequences, spelled out:

| Pattern | At type | Verdict | Why |
|---|---|---|---|
| `_`, `x` | any | irrefutable | match everything by definition |
| `(p, q)` | tuple | irrefutable iff `p`, `q` are | tuples have one shape |
| `{ f = p, g }` | record | irrefutable iff sub-patterns are | records have one shape; openness only widens |
| `()` | `Unit` | irrefutable | the tuple row at arity 0 — vacuously, all zero components are irrefutable (#159; no longer a separate case) |
| `p as x` | `T` | iff `p` is | `as` adds a binding, not a test |
| `(p: T)` | `T` | iff `p` is | a written type is a claim, not a test (§2.9) |
| `Some(x)` | `Option(a)` | **refutable** | `Option` has another constructor, `None` |
| `UserId(n)` | `UserId` (union `UserId = UserId(Int)`) | **irrefutable** | sole constructor: every `UserId` value has this shape |
| `Point({ x, y })` | nominal `record Point` | irrefutable | a record constructor is always "sole constructor" |
| `0` | `Int` | refutable | infinite domain |
| `True` | `Bool` | refutable | `False` exists — an ordinary two-constructor union since #147 |
| `True \| False` | `Bool` | **irrefutable** | jointly cover the domain — the coverage definition, not a syntactic one, decides |
| `Some(_) \| None` | `Option(a)` | irrefutable | ditto (binds nothing, so same-bindings is satisfied) |
| vector patterns | `Vector(a)` | per Collections Part 3 §3 | length-based; that spec's verdicts are authoritative |
| `p//q` (fraction pattern) | `Rat` | irrefutable iff `p` and `q` are | every `Rat` has one top and one bottom: a one-constructor shape (§2.10) |
| `(q1, …, qn)name` (declared pattern) | the pattern's subject | irrefutable iff every `qi` is | the view is total — the author's law, unchecked (Pattern Declarations §5) — so the outer form is always "sole constructor" (Pattern Declarations §3.1) |

### 5.2 `Some(n)` vs `UserId(n)` — the story, in full

These two patterns are **syntactically identical** — a constructor applied to a binder — and their different verdicts confuse people until they see that irrefutability is not a property of the pattern's *shape* but of the pattern *against its type*:

- `Option(a)` declares **two** constructors. A value of type `Option(Int)` might be `None`. The pattern `Some(n)` therefore *can fail*, and `let Some(n) = opt` would have to do... something... on `None`. Languages answer that with a warning plus a runtime crash (F#, Haskell). Hexagon has no warning tier and no appetite for a compiler-inserted crash: **hard error** — "this pattern can fail: a value of type `Option(Int)` may be `None`; use `match`."
- `union UserId = UserId(Int)` declares **one** constructor. Every value of type `UserId` — all of them, forever, because unions are closed and nominal with no subtyping — has the shape `UserId(n)`. The pattern cannot fail. `let UserId(n) = id` is therefore a total destructure, exactly as safe as `let (x, y) = t`, and it is the idiomatic zero-cost unwrap of a newtype:

```
union UserId = UserId(Int)

let format(id: UserId): String =
    let UserId(n) = id
    "user-${n}"

userIds |> Seq.map(UserId(n) => "user-${n}") -- same thing, lambda-parameter position
```

The closedness of `union` is what makes this sound: adding a second constructor to `UserId` later flips every `UserId(n)` binding-position pattern from irrefutable to refutable, and **they all become compile errors at once**, pointing at exactly the code the change broke. That is the system working, and the docs should present it as such. The message at each flipped site is §5.3's uniform gate line, and it needs no flip-specific variant: the witness — rendered by §7.3, tiers and route clause included — *is* the constructor that arrived, so the report names `Anonymous` in the spelling the flipped module can lawfully write, and where it has none (a common flip situation: the constructor did not exist when the imports were written, and no alias reaches it), the route clause names the import that spells it. No bespoke "no longer covers" message exists, on principle rather than by economy *(#639)*: that sentence states the union's *history*, and the compiler has none — a flipped `let UserId(n)` and a freshly written `let Some(n)` present identically, a union with two constructors and a pattern covering one of them, so any temporal message would fire falsely on fresh code.

Nominal `record` newtypes get the same ergonomics through the constructor pattern (`Point({ x, y })`, or `Wrapped(v)`-style if the record has one field accessed positionally — no: record constructor patterns take a *record* sub-pattern, so it's `Money({ amount })`). Both newtype encodings — single-constructor union and nominal record — destructure uniformly in every binding position. Neither is privileged; pick by whether you want positional (`union`) or named (`record`) payload. (An earlier proposal to ban constructor patterns from lambda heads, which would have pushed people toward record newtypes for callback ergonomics, is rejected — §10.)

### 5.3 Where the gate applies

The gate is checked at `let` (§6.3), `for..in` (§6.4), and lambda parameters (§6.5). It is **not** checked at `match`/`catch` arms — refutability is those positions' entire job. The error message is uniform across the three gated positions: "this pattern can fail: ⟨counterexample⟩; use `match`" — with the counterexample rendered by §7.3's printer, reusing the exhaustiveness machinery's witness.

---

## 6. Pattern positions

### 6.1 `match` arms — and the generalized scrutinee

**The head.** A `match` is written `match e with`, with its arms in an indented block below, one to a line. The head runs from `match` to `with`, its closing word, and may be carried across lines up to it: a line deeper than the `match`'s item continues it, and brackets hold it open (Lexer & Layout §2.4). The scrutinee begins on the `match`'s own line, since a `match` that ends its line is the match function (§6.7). The arms are always a block, so `with` ends its line, and an arm takes no leading `|`: in a pattern `|` means "or" (§2.6), as it does between a union's constructors (Unions §2). A head whose scrutinee meets anything but `with` is refused at the `match` (§12).

```
match prefix ++ separator
        ++ suffix with
    "" => "empty"
    text => text
```

The v1 restriction "`match` scrutinees must be union-typed" is **retired**. A `match` scrutinee may now be any type; the arms' patterns must type against it. In particular:

```
match point with
    (0, 0) => "origin"
    (x, 0) => "on x-axis: ${x}"
    (0, y) => "on y-axis: ${y}"
    _ => "elsewhere"

match user with
    { role = Admin } => allowAll()
    { role = _, verified = True } => allowSome()
    _ => deny()

match flag with
    True => on()
    False => off()
```

Two **permanent** exclusions:

- **`Exn`.** An open sum can never satisfy exhaustiveness; `catch` is the only eliminator (Exceptions §3, unchanged). Diagnostic: "match requires a closed type; exceptions are inspected with `try`/`catch`." Nor does a `match` take an `Exn` apart inside data: an exception's or a fault's constructor, `JsError`'s included, written as a pattern in a `match` arm at any depth (`Some(ParseError(_, _))`), is refused at the constructor — "`ParseError` is an exception's constructor, and a `match` never takes `Exn`; exceptions are inspected with `try`/`catch`" ("a fault's constructor" for a fault) — and so is one in a `let`, a `for` loop variable or a lambda parameter's pattern. A `catch` arm is the one seat where these constructors are patterns.
- **Constraint-bounded abstract types.** A scrutinee whose type is a declared variable — even one carrying constraints (`c: Iterable`, some future `Item(c)` projection) — has no visible constructors, and no pattern that tests can be checked against it. Matching is structural on *known representation*; it never dispatches through a constraint, and it never scrutinizes a `Seq` or any other abstraction by its internals. Diagnostic: "cannot match on a value of abstract type `c`; use the operations its constraints provide." This is the implied-types interaction, stated so nobody expects `match` to grow constraint dispatch. Patterns that test nothing read no representation (below), so a `match` of only such arms matches a value of any type, a declared variable's included: `match value with` followed by `v when show(v) == "" =>` and `v =>` arms compiles at `<a: Show>`.

**The scrutinee the text decides** *(#1200)*. A `match` needs only the **head** of its scrutinee's type — the outermost constructor its patterns are checked against — and it reads that head as a dot call reads its subject's (Method Syntax §3.1), never from where inference stands when the `match` is checked, so no order of the lines around a `match` decides what it tests. The head comes from:

1. **The text.** The scrutinee is decided as Method Syntax §3.1 decides a dot call's subject: a written type, a literal, a name the text decides, a lambda's parameter where §3.1 decides it — under a written type, in a named function's call, or applied where it is written, a pipe's right included, as a `let` of its argument — and a parameter a `match` tests with a number (below). A number type the text decides and no name holds — a literal's, say — whose head no pattern names takes its default at the `match`, as a dot call's literal subject does (Method Syntax §3.3): `match 3 with` followed by `0 =>` and `_ =>` arms is an `Int` match, and `match 3 with` followed by a `1.5 =>` arm a `Float` one.
2. **A pattern that names the head**: a union's or a record's constructor scope resolves (`True`, `Some(_)`, `Direction.North`), a tuple, vector, record or unit pattern, a `String`, `Float`, `BigInt` or `Dec` literal, a declared pattern whose view's subject has a head (one candidate in the pattern namespace), or a typed pattern whose type writes a head (`(n: Nat)`, `(o: Option(_))`; §2.9) — through `as` and `|`, and through a typed pattern whose type writes none (`(Some(x): _)`), which names the head its pattern names. A bare integer literal names none, since it could be any number type; nor do `_`, a binder, a constructor the head's door would resolve (§2.2), a declared pattern whose subject is generic (`pattern ident` with `view(x) = x`), or an exception's constructor, a `match` never taking `Exn`. Where a pattern is what names the head, its arms are read first, and within an or-pattern the alternative that names it, so a constructor an earlier arm or alternative leaves to the door meets the head the patterns name: `match k with` followed by `Less =>` and `Ordering.Greater =>` arms reads `Less` as `Ordering.Less`, whichever line types `k` and wherever it stands.

**A parameter a `match` tests with a number is an `Int` where it is made.** An unannotated parameter of a function bound by name — a `let`'s, a match function a `let` binds, or a `fun` member alone in its knot (Functions §7.4) — which the text does not otherwise decide, and which a `match` in its body tests, as its bare scrutinee, with a bare integer pattern while no arm's pattern names another head, is a new name made from a number nothing decided (Numeric Literals §4): an `Int` where the parameter is made, before any line of its body is read. The text then decides it, for the `match` and for a dot call alike: in `let f(k) =` with `let w: BigInt = k` and `match k with` followed by `0 =>` and `_ =>` arms, `f : (Int) -> …` in either order of the two lines, `w` widening; `let w: Nat = k` is refused in either order, and `let f(k: Nat)` is the spelling. A parameter whose type comes from where its lambda stands is not its own to make an `Int`: a lambda an argument, a pipe or an application hands a value to takes that value's type, as a `let` does, and a member of a knot of several meets its siblings' calls before its own body is read.

**A number a binding arm names** *(#1192)*. Where an arm's pattern binds a name, a number type in the part of the scrutinee it binds — a tuple pattern's components read against the scrutinee's, any other binding pattern the whole — that nothing has decided and no name holds becomes `Int` before any arm is read (Numeric Literals §4): `match 3 with` followed by `n => …` binds `n : Int`, and `match (1, 2) with` followed by `(a, b) => …` binds two, while `match (1, "s") with` followed by `(1.5, s)` and `(_, s)` arms leaves the number to its patterns, and `match 3 with` followed by `(n: Nat) =>` binds `n : Nat`, the typed pattern naming the head (rule 2).

**Patterns that test nothing need no head.** `_`, a binder, a binder with a guard — a guard is an ordinary expression — and those under `as` and `|` read no representation, so a `match` of only such arms is checked whatever its scrutinee: `let classify(k) = match k with` followed by `n when n < 0 =>` and `_ =>` arms is `<a: (Num, Ord)> (a) -> String`. Its arms are judged as every `match`'s are (§7), at any type: with no unguarded `_` or binder it is missing `_`.

**Otherwise the `match` is refused**, in every order of the lines, at its scrutinee: "the program's text does not decide `a`'s type here, and no pattern names it, so the `match` cannot tell what its patterns test — write `a`'s type". For a lambda's parameter, the match function's own included, the report says "the parameter's type" and the repair "write the parameter's type where the function is bound, or hand the function a value whose type is written" — one report for both of §6.7's spellings, naming no edit only one of them has — and it stands at a match function's `match`, whose parameter occupies no source. For any other expression it says "the matched value's type", and the repair is an ascription: "write `(g(1): …)`". The arms of a refused `match` are read against nothing, so what they report cannot follow what another line made of the scrutinee; and where the scrutinee's own elaboration, or the source its names take their types from, already reported, the refusal adds nothing (Method Syntax §3.5). The same guarantee is what makes §2.2's constructor door order-independent at the top of this seat's patterns: by the time an arm is checked, the scrutinee's head is known or the match has been refused — the refusal leading, the door's own refusal never reported beside it. (Beneath the top, where an arm can be what determines a payload variable, §2.2 states the order-sensitive case and its repairs.)

Everything else from Unions §4 stands: layout arms, `pattern [when g] => body`, expression semantics, single evaluation of the scrutinee, no braced form.

**A `match` whose head begins its logical item may take a `catch` clause** — the match catch expression, owned by Exceptions §5.4: a `catch` block at the match head's column whose arms handle exceptions thrown by the *scrutinee's evaluation only* (a mid-line head takes no clause). The clause changes nothing in this section — the scrutinee types against the data arms as above, the data arms alone satisfy exhaustiveness (§7.1), and both permanent exclusions stand; in particular, a catch clause does not make `match` an eliminator for `Exn`.

### 6.2 `catch` arms

Inherit the full grammar — nesting, literals, or-patterns, `as`, guards — as Exceptions §5.2 promised, plus the kind pattern `fault x`, which matches every fault and is only ever a whole catch arm's pattern, refused anywhere else, a `match` data arm, a `let` or a lambda parameter included (Exceptions §5.2). The open-`Exn` model is unchanged: no exhaustiveness demand, implicit rethrow, reachability still checked (§7.2), by kind (Exceptions §5.3), and still a hard error. A `_` or bare-variable arm catches every exception and every foreign throw, and lets faults through. Or-patterns mixing domestic and foreign arms are legal: `ParseError(_) | JsError(_) => fallback`.

Catch arms occupy two seats — `try`'s clause (Exceptions §5.1) and the match catch clause (Exceptions §5.4) — with one grammar and one semantics in both; everything in this section reads on the arms, not the construct holding them.

### 6.3 `let` patterns

```
let (x, y) = t
let { name, age } = user
let UserId(n) = id
let (Point({ x, y }) as p) = origin
let (a, b): (Float, String) = (n, "x") -- the binding's annotation
let (a: Int, b) = parse(line) -- a typed component (§2.9)
let Some(v) = opt -- HARD ERROR: refutable
```

The LHS of `let` is now a full pattern, gated by irrefutability (§5).

**A `let` pattern takes a binding annotation as a name does:** `let p: T = e`. `T` is the binding's annotation, whatever the left side: the value's expected type, a supplying seat (Functions §4.3) and the home of the conversions that seat specifies (Functions §4), so `let (a, b): (Float, String) = (n, "x")` widens `n : Int` as `let t: (Float, String) = (n, "x")` does. The pattern is then checked against `T`. A type written inside the pattern is a claim about a part and does no conversion that does work, though a function's colour fits it as at any use (§2.9): the binding faces the value, the pattern faces its parts. The names the pattern binds generalize by Functions §8's rules, read at the binding's one evaluated value (`decisions-ml-dialect-generalization-2026-08.md` §13.6): a destructuring `let` never quantifies a constrained variable, and a declared variable that rule declines is the declaration's hard error, the annotated arm of that section. The binder list form `let p<a: C>: T = e` does not exist: a pattern binds no single name for a list to follow, and a destructuring `let` quantifies no constrained variable for a list to declare; `T`'s variables are introduced by writing them (Functions §4.1). Products §2.4's flat-tuple form is the degenerate case; its "nested patterns arrive with pattern matching" error is retired. `let _ = e` remains a non-idiom — `_` alone binds nothing, and the discard spelling is `ignore` (Statements §3.3); a bare-`_` `let` is an error with the `ignore` fixit, read through a type (§2.9): `let (_: T) = e` is one, and its fixit is `ignore((e: T))`.

**Every name a `let` pattern binds is a sequential binder** (Statements §5/§5.4): it may not reuse any name in scope — nor one whose definition is in progress (Statements §5.1), the pattern's own names included while its RHS is resolved — punned fields too — `let { name, total } = order` errors if `name` is bound, with the pattern-aware fixits Statements §9.3 owns (discard with `_`, or rename the field: `{name = orderName}`). The arm/lambda/loop positions bind head binders as before; same grammar, different class, decided by position.

### 6.4 `for..in` loop variable

```
for (k, v) in pairs do process(k, v)

for { id, name } in users do register(id, name)
```

The loop variable is a single binder position with no arity question — full patterns, irrefutability-gated, binders are **head binders** (Statements §5). `for (k, v) in map do` is live idiom: `Map` iteration yields `(k, v)` tuples (Collections Part 4 §7.2), and the tuple pattern destructures them exactly as above. The head takes no binding annotation, since its elements already exist when it binds them and a type there has nothing to convert: the element's type is written as a typed pattern, `for (x: Nat) in [1, 2, 3] do` (§2.9). `for x: Nat in xs do` is a parse error whose fixit is that spelling.

### 6.5 Lambda parameters — the depth rule

The collision: `(x, y) => e` must remain a **two-parameter lambda**, permanently (Functions/Products doctrine: no currying, no tuple↔args conversion). The resolution is by nesting depth, with **no new brackets and no grammar fork**:

> In a lambda head, the outer parentheses are the parameter list; **top-level commas separate parameters**. Each parameter is a full (irrefutable) pattern. Anything nested inside the parameter list is pattern syntax.

One group is not the parameter list: a parenthesised group with a declared pattern's name **against** its closing parenthesis is a suffixed pattern, and one parameter — `(h, m)clock => e` takes one `Time`, where `(h, m) => e` takes two (Pattern Declarations §3.1). The name closes the group before the head's own parentheses are read; whitespace before the name is what makes a parameter list.

```
(x, y) => e -- 2 parameters
((x, y)) => e -- 1 parameter, tuple-destructured
{ a, b } => e -- 1 parameter, record-destructured (no collision: braces)
UserId(n) => e -- 1 parameter, newtype-unwrapped (irrefutable: sole constructor)
x as v => e -- legal, if pointless alone; useful as (({ x } as r)) forms grow
n//d => e -- 1 parameter, a fraction pattern (§2.10)
(x, { a, b }, _) => e -- 3 parameters, second record-destructured
((k: String, v)) => e -- 1 parameter, tuple-destructured, a component typed (§2.9)
Some(x) => e -- HARD ERROR: refutable pattern in a binding position
```

Pins that make this airtight:

- **No grouping parens around a parameter list.** `((x, y)) => e` is unambiguously one tuple-destructured parameter, never "two params with stylistic parens." The diagnostic for the person who meant two parameters: "this is one parameter destructuring a tuple; for two parameters remove the outer parentheses."
- *Inside* a pattern, parens behave as in expressions: `(p)` groups, `(p, q)` is a tuple pattern. So `(((x, y)))` is one tuple-destructured parameter with a redundant grouping paren — legal, same meaning; the formatter normalizes.
- The zero-param (`() =>`) and single-bare-param (`x =>`) forms are unchanged. A single parameter without parens may be any paren-free pattern (`{ a, b } =>`, `UserId(n) =>`, `x as v =>`, `n//d =>`); the arrow after the pattern is what makes it a head, so `n//d => e` takes one `Rat` and is never the fraction `n//(d => e)`, whose bottom could not be an integer. A fraction head is recognised whatever its sides are, a literal or a signed literal included: `1//d => e` and `n//-3 => e` are one parameter each, refused at the irrefutability gate as any refutable head is. A guard keeps its arm's arrow, so in `x when x > 1//2 => a` the `//` is a fraction in the guard; tuple-destructuring a sole parameter requires the parens by construction (`((x, y)) =>`).
- **Uniform rule:** constructor patterns are legal here exactly as everywhere else, gated only by irrefutability. `UserId(n) => n` is the F# `fun (UserId n) -> n`, adopted as-is. (The rejected carve-out: §10.)
- Header sugar (`let f(pat) = ...`, `fun f(pat) = ...`) desugars to lambdas and inherits everything above verbatim — parameters are the same head binders whichever spelling introduces them.
- Row interaction: `{ x } => e` on an unannotated parameter constrains it row-polymorphically, exactly like `p => p.x`. `let getX({ x }) = x` infers the same type as `let getX(p) = p.x`.
- **The constructor door at a parameter** (§2.2, #763): a bare constructor head that scope does not bind resolves in the parameter's type only where that type is known before the pattern is checked: handed in by a supplying seat (Functions §4.3) — under `import Pair as Pairs`, `pairs.map(Pair({ first, second }) => first)` with `pairs` known, or a function bound with its own annotated `let` — or written on the parameter or inside its pattern, a claim unified before the pattern within it is checked (§2.9): `(Pair({ first, second }): Pairs.Pair(Int, Int)) => first`. Under no seat — `let f = Pair({ first, second }) => first` — the head is refused naming the qualified spelling and the annotated-`let` seat that would open the door (§12); a type written on the parameter opens it too — loud, and never silently different by seat. `UserId(n) => n` on the module's own type is untouched: scope answers first. (A match function's parameter is the scrutinee, so the undetermined case there is §6.1's refusal, not this one.)

### 6.6 Position summary

| Position | Grammar | Gate | Guards |
|---|---|---|---|
| `match` arm | full | none (refutable is the job) | yes |
| `catch` arm | full | none; open model | yes |
| `let` | full | irrefutable | no |
| `for..in` | full | irrefutable | no |
| lambda param | full, depth rule for tuples | irrefutable | no |

(The match function, §6.7, adds no row: its arms are ordinary `match` arms, and its parameter is a compiler-fresh binder no pattern ever names.)

### 6.7 The match function — `match` without a scrutinee *(#505)*

A `match` that **ends its logical item** — no scrutinee expression, nothing after the keyword — is a **function literal**: the unary function that matches its argument against the arm block. Its head holds nothing, so it takes no `with` (Lexer & Layout §2.4).

```
let labels = Vector.map(options, match
    Some(value) => value
    None => "missing"
)
```

- **Semantics by desugar, normatively.** `match` + arms is `$x => match $x with` + arms, for a fresh, unnameable binder. Everything follows from the desugar: the type is `p -> r` (the patterns' type to the type the arm bodies meet at — Numeric Literals §5.1's expression home for numeric bodies — with the expected type flowing in from context as for any lambda — Functions §4.3's channel *(#513)*, whose supplying seats hand the parameter its type before the arms are checked; whether arms that test can read its head is §6.1's question, which reads the text, not the channel); the full arm grammar with guards; colour — the arrow's colour joins from the arm bodies exactly as any lambda body's (Effects §3.1); single evaluation, trivially.
- **Exhaustiveness is demanded** (§7.1), as for every match: the function must be total over its parameter type. Reachability likewise (§7.2). This is the form's whole point — the disciplined door to refutable matching in callback position, which §6.5's irrefutability gate refuses to lambda heads. The gate itself is untouched; its `Some(x) => e` hard error now carries the fixit "for a match function, write `match` with arms."
- **Unary, permanently.** OCaml's `function` is currying's child; the match function is the n-ary language's counterpart, and there is no n-ary reading (no currying, no tuple↔args conversion — Functions/Products doctrine). Application and arity are the ordinary rules on `p -> r`.
- **Disambiguation is one token of lookahead**: any token after `match` on the same line means the scrutinee form, unchanged, whose head ends with `with` (§6.1). A `match` followed by `with` alone is the scrutinee form too, `with` there being the name it is (Lexer §4.2), so its report points to the match function (§12); `match with with` matches a value named `with` (Lexer & Layout §2.4). The arm block is required, as for every match; a scrutinee-less head with nothing following is the ordinary missing-arms parse error. A bare `match` at line end had no parse before this form existed, so the grant is purely additive.
- **A match function is a lambda literal** and a syntactic value (Functions §8.2). *(#700.)* Its one former written-form seat is retired: `fun` is header-only (Functions §7.1), so `fun size = match …` is a parse error whose rewrite names the parameter and the scrutinee — `fun size(shape) = match shape with …`. Every *expression* seat is untouched: a `let` RHS, a call argument, a pipe stage, an ascription — Functions §4.3's supplying seats hand the parameter its type there as ever.
- **No `catch` clause, on principle.** The clause observes the scrutinee's evaluation (Exceptions §5.4), and a match function's scrutinee is its parameter — a value already produced, under other handlers, before the function was entered; there is nothing left to observe. The desugar makes this the §7.2 cannot-throw class by construction (a bare variable read). A `catch` at the seat gets the dedicated diagnostic with the honest rewrite: "a match function's parameter is already a value; there is nothing here for `catch` to observe — to guard the arm bodies, write a lambda whose body is `try match x with …` with `catch` aligned to the `try`" — the `try` heading its own line inside the lambda body, which is the one legal layout of that composition under §5.4's attachment rules. Body-wrapping sugar, should callback evidence ever demand it, would be a different construct and starts from field evidence.

Emission is the desugar's: an arrow function over the ordinary match lowering, its binder named under the emitter's hygiene rules — the readable-JS commitments are unchanged.

---

## 7. Exhaustiveness and reachability

Both generalize from Unions §4.3. Both remain **hard errors**. Both remain **exact** over the decidable fragment. The algorithm is Maranget-style usefulness checking (the standard matrix construction); implement it once and derive all three judgments from it: exhaustiveness (is `_` useful after all arms?), reachability (is arm *k* useful after arms 1..k−1?), irrefutability (is the single-row matrix exhaustive? — §5.1).

### 7.1 Exhaustiveness

- Domains with finitely many shapes — unions (closed, nominal — which since #147 includes the prelude `Bool`), and tuples/records thereof — are checked exactly. `Unit`'s former standalone listing is **deleted** *(2026-07-30, #159)*: since it is the arity-0 tuple (Products §2.7), a `match` on `Unit` with a `()` arm is exhaustive with no `_` through the ordinary tuple clause, vacuously at zero components. **A `match` on `Bool` with `True` and `False` arms is exhaustive with no `_`** — this survives verbatim in force, respelled in form: it is now the ordinary closed-constructor union path, and the former "`Bool` via literals" carve-out (the first non-union exhaustive domain) is **deleted** *(corrected 2026-07-29, #147; the acceptance test is retained, respelled, now exercising the union path)*.
- Infinite domains (`Int`, `Nat`, `BigInt`, `Float`, `Dec`, `String`) are never covered by literals; exactness there means: **a catch-all (`_` or bare variable, possibly under `as`/or-composition per §5.1's coverage semantics) is required.** At `Rat` a bare integer literal is the fraction `k//1` (§2.10), so literals never cover it either, and a match of literals alone is missing `_//_`.
- **Guarded arms contribute nothing** — including `when True`. Coverage is computed as if guarded arms were absent.
- **Or-pattern rows expand first**: a row whose pattern is an or-pattern, at the top or in any column, stands in the matrix as one row per alternative before any specialisation — which is how `True | False` covers `Bool` (§5.1) and how one arm `(True)flag | (False)flag` is the same matrix as two.
- **Declared patterns** (Pattern Declarations §4, which owns the clauses): each declared pattern present in a column is a complete **signature** of its own — its view's totality the author's unchecked law (Pattern Declarations §5) — a one-constructor shape — beside the type's constructor signature. Specialising on a pattern `p` of arity *n* yields *n* component columns; rows headed by `p` contribute their components, wildcard rows *n* wildcards, and rows headed by any other signature's head are **dropped** (sound, since the checker cannot relate two views; conservative, so a match mixing views needs a catch-all) — save a row irrefutable at the column's type (§5.1's judgment, whatever its form), which is a wildcard row at that column. A wildcard is useful in the column iff useful under every complete signature present — and in the default matrix where the constructor signature is incomplete or absent — so the match is exhaustive iff some complete signature's every specialisation is; the witness is built from the constructor signature where present, else the first pattern the arms write. A pattern the arms do not write enters no column.
- Record patterns: coverage is computed over the **mentioned fields only**. Sound because unmentioned fields are unconstrained in every arm — openness means they cannot distinguish arms. (If two arms mention different field sets, the matrix is built over the union of mentioned fields, absent mentions widening to `_`.)
- Missing-case reporting must produce a **witness pattern**, rendered by §7.3: "match is missing cases: `(None, _)`", "match is missing cases: `{status = Queued}`". The Unions constructor-name listing is the degenerate rendering of this.

### 7.2 Reachability

- An arm is unreachable if its pattern is useless relative to the *unguarded* arms above it (guarded arms above cannot subsume — their guards may fail). Hard error, naming the shadowing arm, as before. When no single arm subsumes — the arm is dead only against several arms jointly, as in `W(True)` / `W(False)` / `_` — the report names none of them, because naming one would be false: "this case is unreachable; the patterns above already cover it".
- **A literal's identity, for both judgments, is its value at the type of its position under that type's `Eq` — never its spelling** — at a type whose `Eq` the compiler computes, the permitted types: `Int`, `Nat` (whose negative literals are refused before any key is read, §2.5), `BigInt`, `Float`, `String`, canonical prelude `Dec`, and canonical prelude `Rat`; at a type outside those permitted types no literal pattern stands (§2.5: the permitted-literal-type restriction, `BigInt` for an `n`-suffixed literal, `Float` for an unsuffixed decimal, canonical Dec for a `d` literal, `String` for a string), so the matrix never equates what it cannot evaluate — it never leans on an unchecked law. At `Int` this makes `7` and `007` one literal (Lexer §5 legalises the leading zeroes) and `-0` the literal `0`. At `BigInt`, bare `7`, `7n`, and `007n` are one literal, as are `0`, `0n`, and `-0n`; two distinct arbitrary-precision integers remain distinct even beyond the safe-integer range. At `Float` the value is the lexer's binary64 and the equality is SameValueZero (§2.5): `1.0`, `1.00`, `1.0e0`, and `10e-1` are one literal; `0.0` and `-0.0` are one; two spellings the lexer rounds to one double — underflow to zero included — are one. So an unguarded `0.0` arm makes a later `-0.0` arm unreachable, and in `1.0 | 1.00` the second alternative is dead, exactly as `0 | 0` is at `Int` — the same hard errors in the same words: "this literal case is unreachable; it is already handled above" at the top of an arm, once per dead alternative, and the general unreachable-arm report where the duplicate sits in a nested column, the matrix judging both. At Dec, the compiler uses the canonical numerical key from `dec.md` §8: trailing-zero variants and all representations of zero coincide, without discarding stored places from values. The canonical stdlib Eq contract governs this key; it is not inferred from arbitrary user code. At `Rat` a bare integer literal's identity is that of the fraction it is, `k//1` (§2.5, §2.10): its canonical top and bottom, the two `Eq<Rat>` compares (`rat.md` §5), so `1` and `1//1` are one case, as `7` and `007` are. A dead literal there takes the literal report above, and a dead fraction the general one naming the arm, "this case is unreachable; the arm `1` above already covers it", for `1//1` below `1` and for the alternative `1//1` in `1 | 1//1`; a literal below `n//d` is unreachable as anything after a catch-all is; and `2//2` stays the dead case of the next bullet, since no fraction comes apart as `2` and `2`. At the permitted types the coverage key and the runtime test cannot disagree, because they are one function: what the type's `Eq` equates, the matrix equates.
- **A fraction pattern its literals show can never match is a dead case** (§2.10). A fraction comes apart in lowest terms with a positive bottom, so `p//q` matches nothing where `q` is a literal zero or negative, or where `p` and `q` are both literals whose greatest common divisor is not one; a side counts as a literal where its test is one — a literal pattern, alone or under `as` or a written type (§2.7, §2.9). These two rules are the whole judgment: nothing else about a side is read. The case is refused wherever reachability is judged, one alternative at a time once or-patterns expand (§7.1), in this section's words, the report giving the spelling that matches where one exists: "this case is unreachable; a fraction comes apart in lowest terms with a positive bottom, so `2//6` never matches — write `1//3`"; "… so `1//-3` never matches — write `-1//3`"; for a binder or wildcard top, "… so `n//-3` never matches — write `n//3`, which binds the negated top"; and at a zero bottom, which no spelling repairs, "this case is unreachable; a fraction's bottom is never zero — remove the case". At a binding position the irrefutability gate (§5.3) refuses a literal side first.
- Two arms with the same pattern and different guards are both reachable (the checker cannot prove a guard total): legal.
- A guarded arm whose pattern is already fully covered by an earlier **unguarded** arm is unreachable — `when True` does not launder it.
- Anything after a catch-all arm is unreachable — a declared pattern whose components are all irrefutable included, being irrefutable at the column's type (Pattern Declarations §4). An arm, whatever its head, is dead beneath a complete signature present in the column — the type's constructors, or another view's — and is otherwise never reported dead on another view's account, the checker being unable to relate two views of a value, as it cannot prove a guard total (Pattern Declarations §4); the exactness claim ranges over what it can decide. In `catch`, the Exceptions §5.3 logic transfers with or-patterns folded in: a second `JsError(_)` arm, or anything after `_`, is unreachable; domestic arms after a `JsError` arm are fine.
- The match catch clause (Exceptions §5.4) adds one judgment of its own, run where these judgments already run — after elaboration: a scrutinee whose elaborated form is a bare variable read (a plain reference, never an evidence application) or a literal whose elaboration erases to a primitive construction (Numeric Literals §5; hole-free String literals and the Unit literal `()` qualify; non-empty tuple, vector, and record literals never) cannot throw, so the entire clause is unreachable — hard error, same doctrine as every dead arm. Exact and deliberately minimal: the fail colour proves only that no exception arrives, and a fault or a foreign throw still may, so this judgment reads no colour; the arm-level refusal of an exception's arm or a catch-all over a part that cannot fail is Exceptions §5.3's. The judgment never leans on an unchecked law — where user `Num` elaboration is in play, it declines. Inside the clause, the catch logic above applies unchanged; across the section boundary there is nothing to check (the two arm-sets never compete for one evaluation).

### 7.3 Counterexample rendering (normative for diagnostics)

Witnesses print as patterns: constructor names applied to `_` for unconstrained slots (`Node(_, _, _)`) and bare for nullary (`False`), tuples with `_` holes (`(None, _)`), records with only the discriminating fields (`{ status = Queued }` — never invent mentions), and `_` where any value works *(the former "literals for finite literal domains" clause is deleted — corrected 2026-07-29, #147: Bool was its only customer, and `False` now renders as an ordinary constructor witness)*. Prefer the shallowest witness that is genuinely missing. Multiple missing cases: list up to a small cap (say 3) then "…and N more", counting every missing case, including those beneath a constructor some arm names (`Some(A)` alone misses `Some(B)` as well as `None`); where the search stops at an implementation limit with cases still unfound, "…and at least N more".

**Constructor spelling** *(#607)*. A witness is a pattern, and diagnostics must print what the user can paste back in — so each constructor name in a witness prints in the spelling the reporting module can lawfully write, preferring the barest one:

1. **Bare**, where the bare spelling pastes back as that constructor: in scope and denoting it — declared here, or the prelude's unshadowed and unoccluded name (Modules §5.1 rule 3) — or, scope having nothing for the spelling, reachable through §2.2's door, which is every constructor of the scrutinee's own type and of the declared slot types beneath it *(#763)*. The ordinary case, and since the door nearly the whole of it; witnesses under it are unchanged by this rule, byte for byte.
2. **Qualified**, where bare would be wrong or absent but a pastable qualification is in scope: an occluded prelude constructor prints through its declaring prelude module's ambient name (`Bool.True` — Modules §5.4's qualified reach, which occlusion never removes), and a constructor reached through an in-scope module alias prints through the alias (`A.Off` — Modules §3.1 admits the form in patterns). Both spellings paste into an arm as printed. The occlusion case is the sharp one: under `union Flag = True | Maybe`, a `Bool` witness printed bare as `True` names the occluder — a spelling that means the wrong constructor and cannot repair the match.
3. **Qualified, with the route stated**, where the module has no pastable spelling at all — the bare spelling is taken by a binding of this module's own (so §2.2's door, which reads scope first, does not open), and no in-scope alias reaches the constructor. The message says where it lives and names the one repair, the module import (Modules §3 — no per-name import exists, #762), the witness pasting qualified through the alias the edit binds — a spelling that pastes back once the named import is made, the clause's own precondition: ``match is missing cases: `Flags.Off` — `Off` is declared in module `Flags`, and this module binds another `Off`; `import Flags` and spell it `Flags.Off` ``. A repair to name always exists for a declared type that crossed a module boundary: visibility is never the obstacle — Modules §4.3 bars a private union, and its #629 extern arm a private foreign enum, from crossing an exported face — and the alias is the importer's to choose. The clause names the module **by its name** (Modules §2.3; a module import carries no path, #829): this is the one place the section promises an import line the reader pastes rather than looks up. One route clause per declaring module, covering the listed names that lack a pastable spelling — never the names a shallower tier already spelled; the "…and N more" tail names no constructors and so routes none. One corner routes through the prelude's full name: a prelude constructor bare-occluded while a same-spelled module alias shadows the prelude module's own ambient name — the clause states the shadowing and names the qualified import of the prelude module, `import Hex.Bool as HexBool` and spell it `HexBool.True` (Modules §3.1; Packages §2.4), the alias's rename being the other repair. The clause rides with the witness, not with one message: every diagnostic that renders a counterexample through this section — the §5.3 gate included — carries it under the same conditions; where a seat's message already carries its own trailing fixit (the lambda-parameter gate's §6.7 line), the route clause stands before that fixit.
4. **No hidden-name tier exists, on purpose.** An opaque union's constructors are unnameable abroad — and no witness may print them. In a well-typed match the tier is empty by construction: a witness that names a constructor can be demanded only by arms that name constructors of the same union (literal and vector-length refutations demand no constructor name), and an opaque union's are unnameable outside its home, so a match over one abroad can only ever be missing `_` itself — or a declared pattern's witness, `(_, _, _)rgb`, whose name is an *exported* one the arms themselves wrote (Pattern Declarations §3.3, §4). On an error program the emptiness is an obligation instead: **a pattern that failed to lex, to parse, or to type must not widen the witness's vocabulary** — at the `match` and `catch` seats and the three §5.3 gates alike, coverage reads the broken pattern as `_` while its row's remaining columns stand as written. The broken pattern is granted maximal cover because the deeper fault leads: a report fires only for cases that stay missing under every repair of the broken pattern, and its witness is built from unbroken patterns alone, so no unnameable constructor can enter it — a match whose one arm is broken reports that arm's own error and nothing else. The grant reaches exhaustiveness and irrefutability only; §7.2 takes the dual reading — an arm is dead only if it stays dead under every repair, so a broken pattern is never a shadower, while a genuine catch-all above still shadows a broken arm below it. No diagnostic under this section ever demands a name the reader cannot obtain — §3's opaque-destructure interception is the same law at the redirect seat: a diagnostic never signposts a spelling the reader cannot write.

The tiers are judged per constructor occurrence — a nested witness may print an in-scope outer constructor bare while an inner one takes the qualified spelling or the route clause. A declared pattern's name in a witness (`(_, 30)clock`) prints as the arms wrote it — always bare, tier 1 and no other (Pattern Declarations §4).

---

## 8. Semantics

- Scrutinee evaluated exactly once; sub-values are read, never copied or reconstructed.
- Arms top to bottom; within an arm, or-pattern alternatives left to right; guard after pattern success, at most once (§3).
- Binding is left to right, all binders simultaneous (no pattern binder is in scope inside its own pattern).
- Patterns never invoke user code — a literal's `Eq` test is the compiler's, at the permitted type the literal stands at (`===` at `Int`, `Nat`, `BigInt`, and `String`, the SameValueZero shape at `Float`, canonical stdlib numerical equality at `Dec`, and at `Rat` the fraction `k//1`'s test of the canonical top and bottom, against `kn` and `1n`, which runs no dictionary; §2.5, §2.10) — except a declared pattern's pure `view`, applied at most once per pattern per position before the arms are tested (Pattern Declarations §5).

---

## 9. Rider decision: construction punning ships in v1

`{ x, y }` in **value** position is `{ x = x, y = y }`; composes with functional update: `{ p with x }` is `{ p with x = x }` (update re-spelled `with`, Products §9 — patterns themselves have no update form, so that change touches nothing else in this spec). Products §3.1's deferral is dissolved.

- No ambiguity: braces are always records, never blocks; pattern vs value position is always syntactically determined; there is no competing single-field grouping form.
- **The two positions read the same sugar with opposite openness** — a pattern `{ x, y }` mentions a subset; a literal `{ x, y }` is the complete record. Same asymmetry the explicit forms already have; inherited, documented, not smoothed.
- Term-level only: `{ x }` in **type** position remains an error ("record types need field types: `{x: SomeType}`").
- Emission: the pun emits JS shorthand `{ x, y }` — which is precisely what a JS author would write; a small readable-JS win for free.

**Edit note to Products §3.1** below (§14).

---

## 10. Rejected alternatives (do not re-litigate without new information)

| Rejection | Reasoning |
|---|---|
| **The "transparency rule"** — banning top-level constructor patterns in lambda heads only | Proposed and reversed within this design session; recorded in full so it stays dead. The "reads as a call" objection proves too much (`let UserId(n) = id` and match arms look like calls too; one learned rule covers all positions). The suggested workaround (model newtypes as records to regain head-destructuring) let a grammar carve-out reach backwards into data modeling — disqualifying. And a per-position form exclusion is exactly the "third class" disease Statements §5 warned against. Uniform grammar + irrefutability gate is strictly simpler and F#-faithful. |
| **`or` as the or-pattern combinator** (C# precedent) | Four independent strikes. (1) Symbol coherence: pattern `\|` echoes the union-declaration `\|` — "match either" mirrors "the type is any of"; `or`-patterns beside `\|`-declarations breaks the rhyme. (2) Disanalogy: C#'s `and`/`or`/`not` patterns compose *predicates* (relational, type, property patterns); Hexagon patterns are purely structural, and predicate composition already lives in guards, where the real `or` works (`when x == 0 or y == 0`). (3) Symmetry pressure: C# ships the trio; adopting `or` invites demands for `and`-patterns (Hexagon's answer is `as`) and `not`-patterns (which wreck exhaustiveness reasoning). (4) A genuine parse ambiguity in paren-free lambda heads: `x or y => e` is both the expression `x or (y => e)` (eats-right lambda as `or`'s right operand — a valid parse) and a lambda with parameter pattern `x or y`; `\|` cannot collide because it is not an expression operator at all. |
| Guards inside patterns (`Some(x when x > 0)`) | Wrecks or-pattern factoring, same-bindings, and exhaustiveness locality. Guards are arm syntax, permanently (§3). |
| **Refusing `Float` literal patterns** on the ground that `Eq<Float>` is SameValueZero | This spec once did, permanently, reasoning that `NaN` would never match its own literal and that `0.0`/`-0.0` would collapse. The first is false under SameValueZero — `NaN` equals `NaN` — and the second is what `==` does, which a literal pattern follows by §2.5's `Eq` bullet; a pattern is not more exact than the equality it elaborates through, and refusing it taught the wrong lesson about that equality. Lifted (§2.5); the named special values stay guard terms, and no tolerance or constant pattern rides in with the literal. Do not reinstate on the old ground. |
| `@` for as-patterns | Words-only aesthetic; F# precedent for `as`; `@` is a new sigil buying nothing (§2.7). |
| Type-test patterns (F# `:? T`) | No subtyping, no downcasting, nominal opacity. There is nothing to test. Permanent. A typed pattern `(p: T)` (§2.9) is a static claim and tests nothing. |
| A pattern's type at every slot (`Some(n: Int)`, `{ x = n: Int }`, `[n: Int]`), or on a name only | Ruled 2026-11-11 for parentheses only (§2.9). Every-slot types give patterns forms the values they take apart lack, so a pattern stops mirroring construction; `C(name: …)` reads as a named slot, the look Unions §2.1 refused at calls; and the expression side would be pulled after it, reopening Ascription §7 item 2. A name-only rule is a second, narrower rule beside the parameter element, which already types a whole pattern. Revisited only with ascription beyond parentheses, in one ruling for both sides. |
| A following arrow in the pattern of an arm, a `for` head or a lambda's parameter, read as the one colour the binder's calls share | Ruled 2026-11-11 (#1510; §2.9): the arrow says each call follows what it is handed, and a head binder's calls share one colour, so the same spelling would have a second meaning there (Effects §2.2.1, "one spelling, one meaning"). Refusing a following arrow in every pattern's type is rejected too: a `let` pattern's part would refuse what its binding annotation accepts. |
| A type written over a declared payload accepted where a use of the same part stays refused (#1518 as filed) | (#1518; §2.9): a typed pattern is a use of the part it stands on, so a claim that fits where the same use does not would give one part two readings. The claim follows the rule a use and a dot call follow (Method Syntax §3.1, Effects §3.4), and is read as they are. |
| A part decided only where the whole value it is taken from is | (#1518; §2.9): the declaration's text gives a payload its type at every position, so an arm meant one thing over `u: U` and another over a `u` no type was written for, and a `catch` arm decided a payload's type but not its colour, a per-position dialect (§1). |
| A written arrow in a pattern read as the part's own, with no fitting | Ruled 2026-11-11 (#1510; §2.9): a `let` fits through its right-hand side's use while a `match` or a `for` reads its value in place, so the same claim over the same value would compile at one and be refused at the other, a per-position dialect (§1). Fitting does no work at run time, so the reason no conversion reaches an existing value does not reach it. Refusing at a `let` too would read back what the right-hand side's use already re-opened, a second interpretation of that use, and would refuse `let ((f: () ->! Unit), n) = x` while `let (f, n): (() ->! Unit, Int) = x` compiles. |
| No binding annotation on a `let` pattern (only `let ((a, b): T) = e`, or an ascribed right-hand side) | Ruled 2026-11-11 for `let p: T = e` (§6.3): the binding's annotation does not care whether the left side is a name or a pattern. Refusing it keeps names and patterns different at a binding, with no seat to gain. |
| Closed record patterns / `...` in patterns | Openness has no opt-out in v1; a "match exactly these fields" pattern has no use case that isn't better served by the type. Revisit only with evidence. |
| Guards counting toward exhaustiveness (even `when True`) | Requires totality checking of arbitrary expressions or ad-hoc special cases; the hard-error stance demands exactness, and exactness demands exclusion. |
| A second syntactic irrefutability judgment | One algorithm (§5.1); a syntactic approximation would drift from the exhaustiveness checker and mis-verdict `True \| False`. |
| New brackets to split tuples from parameter lists | Both parens uses are identity commitments (JS-style calls; ML-style tuples). The depth rule resolves the single-site collision without spending either (§6.5). |
| `let _ = e` as discard | Already rejected (Statements §3.3); reaffirmed now that `let` takes patterns. `ignore` is the one idiom. |

---

## 11. Deferred items and resolved anchor

1. **Resolved anchor (not a deferral).** The old "list/array patterns" gap is **discharged: vector patterns shipped** in Collections Part 3 §3, which owns their forms, typing, length-based exhaustiveness, irrefutability, rest spelling (`...`), and emission — the form is registered in §2 here by reference. **`Vector` owns `[...]` patterns in v1**: `List` is a reserved name with no representation (Collections Part 1 §1) and gets nothing; the captured FFI `Array(a)` (#876) has **no v1 pattern surface** — convert with `Array.toVector` and match the `Vector`. This is not an active design debt; a future proposal needs field evidence that the explicit conversion is inadequate; `Vector` patterns already cover the shape. Number kept for existing §11.1 cross-references.
2. **Range patterns** (`1..10 =>`) — guards with chained comparisons (`when 1 <= x <= 10`) cover the need with visible semantics; interval exhaustiveness reasoning is not worth v1 complexity. Reserve nothing.
3. **Named-slot constructor patterns** (`Circle(radius = r)`, `=` binding in terms as everywhere: Products §1) — plausible future ergonomics for wide constructors; positional-only stands for v1 (Unions §4.2 doctrine).
4. **String prefix/interpolation patterns** — not planned; noted only because JS developers may ask.
5. **Closed-record patterns** — see §10; would return only with evidence.

---

## 12. Diagnostics checklist

| Situation | Error / hint |
|---|---|
| Refutable pattern at `let`/`for..in`/lambda param | "this pattern can fail: ⟨witness⟩; use `match`" (§5.3); at a lambda param the fixit adds "for a match function, write `match` with arms" (§6.7) |
| `catch` clause on a match function | "a match function's parameter is already a value; there is nothing here for `catch` to observe — to guard the arm bodies, write a lambda whose body is `try match x with …` with `catch` aligned to the `try`" (§6.7; Exceptions §9) |
| Sole-constructor pattern flips refutable after a union gains a constructor | §5.3's uniform gate line, no flip-specific message — the witnesses are the arriving constructors, spelled per §7.3's tiers with the route clause where the flipped module cannot spell them (§5.2, #639) |
| Non-exhaustive `match` | "match is missing cases: ⟨witnesses⟩" via §7.3 renderer — add the missing arm(s) or a `_` catch-all; constructor spellings per §7.3's tiers, with a route clause naming the declaring module and the working import where no pastable spelling is in scope |
| Unreachable arm (incl. guarded-arm subtleties) | hard error naming the shadowing arm (§7.2); remove the arm or reorder it above its shadower; when several arms jointly cover it, no arm is named: "this case is unreachable; the patterns above already cover it" |
| Or-pattern binding mismatch | "`x` is bound on the left of `\|` but not the right — bind it in both alternatives; if unused, remove the binding from both" (§2.6) |
| Duplicate binder in one pattern (incl. `as`, nested) | "`w` is bound twice in this pattern; rename one occurrence"; for an unused subpattern binder suggest `_`, and for an unused `as` binder suggest removing the `as` clause (§2.1); the suggestion is made on the later occurrence, only where nothing reads the name, and never on an occurrence inside an or-pattern, whose alternatives must keep the same names (§2.6) |
| `let`-pattern name already in scope | Statements §5.1/§9.3's "already bound" error with the pattern-aware fixits (§6.3 here) |
| `BigInt` literal at a position whose type is not `BigInt` (`0n =>` at `Int`; `Some(0n)` at `Option(Float)`) | the ordinary type mismatch — `expected Int, found BigInt`, `expected Float, found BigInt` (§2.5, §4); no widening, no replacement that changes the value |
| `Float` literal at a position whose type is not `Float` (`0.0 =>` at `Int`; `Some(0.0)` at `Option(Rat)`) | the ordinary type mismatch — `expected Int, found Float`, `expected Rat, found Float` (§2.5, §4); no widening, no fixit of the pattern's own |
| A literal's contributed constraint unmet at its position's type | the report a failed constraint of `x == lit` draws at that type, one per unmet constraint, Method Syntax §9 row 15's rider omitted in pattern position and nothing offered in its place — a delegation of the diagnostic alone; the constraint fails before the restriction is reached (§2.5) |
| Bare integer literal, its constraints all honored, resolved at a type outside the permitted literal types (`0 =>` at a user's type honoring `Num` and `Eq`, `Tally` or one the user names `Rat`; `Some(0)` at `Option(a)` under `<a: (Num, Eq)>`) | "`0` is not a pattern at `Tally`; bind a name and test it in a guard: `x when x == 0`" — beneath the top a fresh binder at the literal's position and the test in the arm's guard, `Some(y) when y == 0` — judged on the resolved type, after inference and defaulting (§2.5) |
| A caller's number at a position only a literal pattern touches, made an `Int` where its function generalizes (`f(Some(1d))` at `let f(o) =` with `match o with` and `Some(1) =>`) | the ordinary mismatch at the call, `expected Int, found Dec`, labelled at the parameter: "a number in `o` became an `Int` here: a pattern tests it with a number nothing had decided — write `o: Option(Dec)`"; "`x` became an `Int` here: … — write `x: Dec`" where the parameter is the number; "… — write `p: (Dec, _)`", a hole for each part the function leaves undecided, and "… — write `r: {n: Dec, ...}`" at a record, its open row; "… — write its type here" at an exported function, whose signature takes no hole; "… — a pattern cannot test a `Tally` with a number; bind a name and test it in a guard" where the caller's type is not one a literal pattern may stand at (§2.5; Numeric Literals §4's report) |
| Bare integer literal at a position its function leaves to the caller: no line settles it, and it carries a demand `Int` does not meet (`match Some(x) with` and `Some(1) =>`, where `x / x` demands `Frac`) | "`1` is not a pattern at a type left to the caller; write the parameter's type, or bind a name and test it in a guard: `Some(y) when y == 1`" — the guard clause dropped where no guard can be offered: inside an or-pattern, at an arm that already has a guard, outside an arm (§2.5) |
| Negative bare integer literal at `Nat` (`-1 =>`, `-0 =>`) — the constraint-unmet row's `Signed` instance, quoted | Modules §7.6's closed-pair report for `Signed` at `Nat`, Method Syntax §9 row 15's rider omitted: "type `Nat` has no `Signed` instance; its only legal homes are the module declaring `Signed` and `Nat`'s prelude companion module, both outside project source, so this pair's honored set is closed — change the type, or go through the operations those homes export" — at an arm, "change the type" is an ascription on the scrutinee, `match (size: Int) with` (§2.5) |
| A term's spelling in pattern position — a qualified non-uppercase-start name (`Float.nan`, `Helper.zero`), or `-` before such a name (`-Float.infinity`) — `-` before anything but a numeric token or such a name is the ordinary parse error | "`Float.nan` is a value, not a pattern; bind a name and test it in a guard: `x when x == Float.nan`" — the written spelling, sign included, where the segment names a term; the guard offered only where it is valid at the position — the term's type unifying with the position's, its `Eq` (and, negated, `Signed`) evidence in scope — the sentence otherwise stopping at "is a value, not a pattern"; at the name, one report, no cascade (§2.5, §7.3); a declared pattern's qualified spelling takes Pattern Declarations §7's sentence, and a spelling the module exports nothing for takes "module `Time` does not export `zilch`" (Modules §3.1, §10), selected once names resolve; a qualifier bound to no module alias is Modules §5.1 rule 1's "no module alias `Regex`; `import Regex`" (Modules §10's row) before any of these (§2.5) |
| Bare integer outside the safe-integer range in a pattern | range error; append-`n` repair only at a position resolved to `BigInt`; at canonical prelude `Rat` "integer literal exceeds Int range; write `9007199254740993n//1` for a Rat", the fraction over one with an `n` top as its repair; no repair at other or unresolved positions; preserve the enclosing pattern and subsequent arms during recovery (§2.5) |
| `Float` literal that overflows binary64 (`1.0e309`) | the lexer's error, "Float literal is too large; use `Float.infinity`" (Lexer §5, §10), the one report — a construct the lexer has already diagnosed draws no further report from the pattern seat — and the named value it points to is a guard's term, not a pattern's (§2.5) |
| Guard on `let`/`for..in`/lambda param | "guards are only legal on `match` and `catch` arms; use a `match`" (§3) |
| `when` inside a nested pattern | parse error, same message (§3) |
| A `match` head whose scrutinee meets anything but `with`: the end of its item, or a token that cannot continue it, such as a deeper line meant as the first arm (§6.1; Lexer & Layout §2.4) | parse error at the `match`: "`match` requires `with`; write `match value with` before the indented arms", with a fixit ending the head's last line with `with`; the lines the head took in draw no report of their own — the twin of Operators §15's `then` row. Where the scrutinee is the name `with` alone, the match function written with a closing word (§6.7), the report reads instead "the match function is a bare `match`, with no `with`; to match a value, write `match value with`", with a fixit removing the `with`. Where the line after the head, at the `match`'s column, begins with `with`, the report reads instead "a `with` at the `match`'s column begins a new line of the block; end the head's last line with `with`", with a fixit moving it there, and that line draws no report of its own |
| Arms on the head's line (`match x with Some(v) => v`, or with a leading `\|`) | parse error at the first arm: "a `match`'s arms go on the lines below its head: write `match value with`, then each `pattern => body` on a line of its own" (§6.1) |
| `match` on `Exn` | "match requires a closed type; exceptions are inspected with `try`/`catch`" (§6.1) |
| An exception's or a fault's constructor as a pattern outside a `catch` arm, at any depth | "`ParseError` is an exception's constructor, and a `match` never takes `Exn`; exceptions are inspected with `try`/`catch`" ("a fault's constructor" for a fault; "a pattern never takes `Exn` apart" at a `let`, `for` or lambda-parameter seat), at the constructor (§6.1; Exceptions §3) |
| `catch` clause on a cannot-throw scrutinee | "this `catch` can never run: evaluating ⟨scrutinee⟩ cannot throw" (§7.2; Exceptions §5.4) |
| `match` on constraint-bounded abstract type | "cannot match on a value of abstract type `c`; use the operations its constraints provide" (§6.1); when the scrutinee is a lambda parameter whose type is an undetermined inference variable, the rider instead: "the parameter's type is not determined here; give the parameter a type — bind the function with its own annotated `let`, or use it where its parameter type is known" (§6.1, #513); for any other scrutinee whose type is an undetermined inference variable, the rider instead: "the value's type is not determined here; give the matched expression a concrete type with an ascription"; all three forms name the type under Constraints §8 (§6.1, #901) |
| Constructor pattern over an opaque type abroad — the door's refusal (§2.2), and the spelling §2.4's redirect would otherwise have suggested | the opaque family's sentence at the type's noun: "cannot destructure opaque record `Point`; use an operation exported by its home module", "cannot destructure opaque union `Handle`; use an operation exported by its home module"; where the home exports declared patterns over the type, "…; match it with `(hours, minutes)clock`" naming them (§2.4; Modules §4.2; Pattern Declarations §3.3) |
| Bare record pattern on nominal-record scrutinee | "destructure it with `Point({x, y})`" — the user's own pattern wrapped; outside an opaque record's home module, opacity intercepts: "cannot destructure opaque record `Point`; use an operation exported by its home module", or the sentence naming the home's exported patterns where it has any (§2.4; Modules §4.2) |
| `:` in a term-position record (pattern or literal), e.g. `{ x: p }` | Products §6/§8 fixit: "record fields bind with `=`; `:` gives a field its type in record *types*"; where the RHS names a type (`{ x: Float }`), a pattern's fixit appends "or, to give `x` the type `Float`, write `{x = (x: Float)}`", a keyword-named field's binder written out (`{type = (t: String)}`); an RHS that names a constructor and no type takes the separator repair alone (§2.4, §2.9, §16) |
| A typed pattern's type the position's type does not unify with (`let (x: Float, s) = (n, "x")` with `n : Int`) | the ordinary mismatch at the written type, first rewrite the type the part has, `(x: Int)` (or removing the type where it cannot be spelled); where a specified conversion from the part's type into the written one exists, "`x` is an `Int` here: a type in a pattern says what the part is and converts nothing; write `(x: Int)`, or to convert, write the type on the binding: `let (x, s): (Float, String) = …`" where the binding's right-hand side builds the part and the text decides its type (Numeric Literals §5.1), and "`x` is an `Int` here: a type in a pattern says what the part is and converts nothing; remove the type and convert `x` where it is used: `Float.fromInt(x)`" everywhere else (an existing value, a part whose type only inference gave, a lambda's pattern parameter, a `for` head, an arm) (§2.9) |
| A type written at an unparenthesised slot (`Some(n: Int)`, `{ x = n: Int }`, `[n: Int]`, `(h: Int, m)clock`, `(n: Int)id`) | parse error, fixit: "a type in a pattern goes in parentheses: `Some((n: Int))`", `((h: Int), m)clock`, `((n: Int))id` (§2.9; Pattern Declarations §3.2) |
| A constructor's name written as a pattern's type (`(e: ParseError) =>`, `(s: Circle) =>`) | "`ParseError` is an exception's constructor, not a type; a type in a pattern says what the value is, it does not test it — match the exception with `ParseError(_) as e`" at a `catch` arm, and "`Circle` is a constructor, not a type; … — match the constructor with `Circle(_) as s`" at a `match` arm where the type at its position is that union, top or slot; at a `let`, a `for` head or a lambda's parameter, or for a constructor of another type, the type the position has, "…; write the type: `(s: Shape)`", `(o: Option(_))`, `(e: Exn)`; at a `match` arm's top over an `Exn` scrutinee, §6.1's refusal instead (§2.9) |
| A declared type variable written in a pattern that a declared-variable row refuses (Functions §10) | that row, worded for this spelling: "`a` is a declared type variable, but `42` can be only a `Num` type; write the concrete type you mean in the pattern — `(n: Int)` — or remove the type" (§2.9) |
| A binder list on a `let` pattern (`let (a, b)<t: Num>: (t, t) = …`) | parse error: "a `let` pattern takes no binder list: it binds no single name, and a destructuring `let` quantifies no constrained variable; remove `<t: Num>`, and write the concrete type you mean — `let (a, b): (Int, Int) = …` — or remove the annotation" (§6.3) |
| A type on a vector pattern's rest (`[a, ...rest: Vector(Int)]`) | parse error, fixit: "a rest takes the vector's type; type the whole: `([a, ...rest]: Vector(Int))`" (§2.9) |
| A term where a pattern's type stands (`(x: 0, y: 0) => …` at an arm) | Products §2.2's named-tuple hint, worded for a pattern by the scrutinee: at an arm, the bare components where it is a tuple (`(0, 0)`), a record pattern where it is a structural record (`{ x = 0, y = 0 }`), wrapped in its constructor where it is a nominal record (`Point({ x = 0, y = 0 })`, §2.4); at a `let`, a `for` head or a lambda's parameter, where those patterns would be refutable (§5), `match` instead of a pattern; and where the written types are type variables named nowhere else over a record with those fields (Swift's labelled destructuring, `let (x: px, y: py) = point`), the record pattern that binds them, `{ x = px, y = py }` or `Point({ x = px, y = py })` alike. Outside an opaque record's home module no record pattern is named, and §2.4's opaque refusal leads (Ascription §5) |
| A following arrow in the pattern's type of an arm, a `for` head or a lambda's parameter (`((m: (() ->! Unit) >-> Unit), n) =>`) | "`>->` means only as effectful as what it is handed, and what an arm binds is one value, whose calls share one colour; write `->!` for a function that is impure and may fail, or `->` for one that is pure and cannot fail" ("what a `for` head binds", "what a lambda's parameter binds") + fixit: the arrow's constant, which the claim reads as. This row leads every other following-arrow row of Effects §9 (the no-callback, passes-through and type-argument rows among them) but the parameter-type frames, which an arrow inside a parameter type of the written type takes instead; each fixit is a constant. In a `let` pattern, the binding annotation's rows (Effects §9) (§2.9) |
| A function under a written arrow silent on a colour it does (`let (f: () -> Unit) = save0`; `((f: () -> Unit), n) =>` over `x: (() ->! Unit, Int)`) | the report the same arrow draws on a binding annotation (`let f: () -> Unit = save0`: "a `->` arrow promises purity and that the function cannot fail, and this function is impure and may fail — the demand is written `->`"), at the written arrow, with its first rewrite changing exactly the colours the report names on that arrow (§2.9), here marking each colour the part does that it is silent on: `(f: () ->! Unit)`, a following one written as its constant at a head binder, and where the arrow is an alias's, the mismatch row's first rewrite, the type the part has; where this module cannot spell the part, the report closes with "; remove the type" and the fixit removes it: `let (f: Sink) = take`, with `type Sink = ({ a: Int }) -> Unit` and `take` impure, draws "a `->` arrow promises purity and that the function cannot fail, and this function is impure and may fail — the demand is written `->`; remove the type". In a `let` pattern, where the binding annotation draws another row's report instead (a callback the type writes `->!` over one that is pure, the lie of generality, Effects §9), that row's report and fixit; a head binder's type writes no callback, so it draws none of them (§2.9) |
| An arrow in a parameter of a typed pattern's type, at an arm, a `for` head or a lambda's parameter, that marks a colour the part's parameter is silent on (`((m: (() ->! Unit) -> Unit), n) =>` over `x: ((() -> Unit) -> Unit, Int)`) | the lie of generality's words without the callback, since the type writes none (§2.9): "this `->!` accepts any function, and `m` accepts only one that is pure and cannot fail — write its arrow `->`", at the written arrow, its fixit that arrow with each such colour unmarked; "the part" for a pattern that is no binder. Where an alias spells the arrow, at the type: "the `->!` this type spells in a parameter accepts any function, and `m` accepts only one that is pure and cannot fail — write the type `m` has", its fixit the type the part has, whole; where this module cannot spell it, "the `->!` this type spells in a parameter accepts any function, and `m` accepts only one that is pure and cannot fail — remove the type", its fixit removing the type. In a `let` pattern, the lie of generality's own report (row above) |
| A typed pattern's arrow that says other than the part's arrow on a colour, where the part's arrow was fixed before it arrived: one that marks a colour that arrow does not do (`Some((f: () ->! Unit)) =>` over an `o` whose type a `let` fixed as `Option(() -> Unit)`), or, in a parameter of the claim's type, is silent on one the part's parameter marks (`Some((f: (() -> Unit) -> Unit)) =>` over `o: Option((() ->! Unit) -> Unit)`) | the report the same arrow draws at a use (Effects §4.3), at the written arrow: "this position's arrow says the function is impure and may fail, and the pure arrow meeting it, which cannot fail, was fixed before it arrived — by another use, by a type written where it was made, inside an argument read invariantly, or in a parameter's type — so it cannot fit as a function used here does; write the arrow where it was fixed", its first rewrite that arrow with exactly the colours the report names changed (§2.9): `(f: () -> Unit)`, `(f: (() ->! Unit) -> Unit)`. Where the arrow is an alias's, the type the part has, whole, or "; remove the type" closing the message where this module cannot spell the part, the fixit removing it (§2.9) |
| `for x: T in xs do` | parse error, fixit: "write the element's type in the pattern: `for (x: T) in xs do`" (§6.4) |
| Type name in constructor-pattern position (`{ x = Float }`) | "`Float` is a type, not a constructor; to give `x` the type `Float`, write `{x = (x: Float)}`", a keyword-named field's binder written out (`{type = (t: Float)}`) (§2.4, §2.9) |
| Bare constructor head scope does not bind; expected type known and lacking the spelling | "`Direction` has no constructor `Nort`" + near-miss (§2.2) |
| Bare constructor head scope binds to another type's constructor — a union's or a nominal record's; expected type holds the spelling | the arm's ordinary type error, carrying the qualified spelling the expected type does hold: "`North` here is `Compass.North`; this arm matches a `Direction` — write `Direction.North`"; for a record rival the module declares, "`Box` here is this module's `Box`; this pattern matches a `Lib.Box` — write `Lib.Box({…})`", the sub-pattern the reader's own, and for one reached through Modules §5.1 rule 3 (an alias spelled `Box` over a module exporting a constructor `Box`) "`Box` here is `Box.Box`; …" — never the bare same-name tell; where the expected type is opaque abroad the opaque refusal leads instead, there being no qualified spelling to name (§2.2) |
| Bare constructor head scope does not bind; expected type undetermined when the pattern is checked (a lambda parameter under no supplying seat and no written type; a nested slot a later arm is what fixes) | "no bare `Pair` here: its type is not determined at this pattern — write `Pairs.Pair({first, second})`, or bind the function with its own annotated `let`" — the second rewrite being the written-face lift (Functions §4.3), and reading "or ascribe the scrutinee" at a nested slot; where the pattern is a match scrutinee's own binder, §6.1's refusal leads and this row is not reported (§2.2, §6.5) |
| `((x, y)) => e` written meaning two params | "one parameter destructuring a tuple; remove the outer parentheses for two parameters" (§6.5) |
| `@` in a pattern | fixit: "Hexagon spells as-patterns with `as`" (§2.7) |
| `let _ = e` | error + `ignore` fixit (§6.3) |
| Pun in type position (`{ x }` as a type) | "record types need field types" (§9) |
| Field pattern for a field the type lacks | missing-field family, naming known fields (§2.4) |
| Constructor/pattern arity mismatches, nullary parens, bare payload constructor | unchanged Unions §4.2 family; the "nested patterns arrive later" error is **retired** |
| A declared pattern's own seats — arity, match-only expression use, a contested suffix, the suffix under an undetermined type, the opaque refusal naming the exported patterns | Pattern Declarations §7 |
| A `//` pattern whose literals show it never matches (`2//6`, `1//-3`, `n//-3`, `n//0`) | "this case is unreachable; a fraction comes apart in lowest terms with a positive bottom, so `2//6` never matches — write `1//3`", the matching spelling named where one exists; at a zero bottom "this case is unreachable; a fraction's bottom is never zero — remove the case" (§7.2) |
| `1//2//3` in a pattern; a `//` pattern's side of a type other than `BigInt` | Operators §6.4's chain refusal; the ordinary mismatch at `BigInt` (§2.10) |
| Constructor or record pattern over `Rat` abroad | "cannot destructure opaque record `Rat`; match it with `top//bottom`" (§2.10) |

---

## 13. Decisions log

| Decision | Where |
|---|---|
| One grammar, five positions; refutable positions ungated; binding positions gated by irrefutability | §1, §6 |
| Uniform constructor patterns in lambda heads; "transparency rule" carve-out rejected and recorded | §6.5, §10 |
| Irrefutability = single-row exhaustiveness; one algorithm for both; `True \| False` irrefutable | §5.1 |
| `Some(n)` refutable / `UserId(n)` irrefutable — closed-union constructor count decides; flip-on-extension is a feature | §5.2 |
| Nested patterns everywhere; positional constructor patterns stand; nominal records destructure via constructor pattern `Point({x, y})` | §2.2 |
| **Constructor patterns resolve in scope first, then in the expected type** (#763): "in scope" reads module-wide (a later-declared constructor draws the declared-later error above it, never the door); the scrutinee's type at the top, the instantiated slot type beneath as it stands when the pattern is checked (so a refusal there may depend on arm order — Functions §4.3's licence); nothing inferred; `match`, `let`, and `for..in` subjects typed before the pattern, a lambda parameter only under a supplying seat (or, since #1509, a type written on it or in its pattern), `catch` no seat; at a `match` scrutinee's own binder §6.1's refusal leads and the door's is not reported; the qualified pattern unchanged and still fixing the type; reaches the prelude's qualified-only constructors; no expression-side door (Modules §9.13) | §2.2, §4, §6.1, §6.5 |
| Witness tiers re-cut for the door (#763, #762): tier 1 is every constructor the door reaches; tier 3 is the taken-spelling case, repaired by the module import alone | §7.3 |
| Record patterns open by default, no `...`, punning `{f}` ≡ `{f = f}`; sub-pattern in field slot | §2.4 |
| Pattern field separator is `=`, matching literals (Products §8); the `{x: Float}` type-confusion guard is retired in favour of the token-level `:`-in-terms fixit | §2.4, §16 |
| Literal forms: bare integer / `BigInt` / `Float` / `Dec` / `String`, at the permitted primitive types plus canonical prelude Dec, and the bare integer form at canonical prelude Rat. Literal patterns never widen the scrutinee; suffixed forms have exact types. Runtime tests use Eq; coverage uses the same numerical/text identity, never spelling. Dec trailing-zero variants and bare integers at Dec share keys; all zero representations coincide. Arbitrary user Num/Eq instances do not enable literal patterns; at Rat a bare integer is the fraction over one (#1638). Negative bare patterns require Signed; Bool uses constructors; no Char | §2.5, §7.2; `dec.md` §3/§8 |
| Or-patterns with F# same-bindings rule; spelling `\|` (C#'s `or` rejected: declaration/pattern coherence, predicate disanalogy, `and`/`not` pressure, lambda-head ambiguity) | §2.6, §10 |
| Guard termination: top-level `=>` after `when` belongs to the arm; the claim is dropped inside any bracket, so a lambda in a guard needs no extra parens; the parenthesize fixit is retired | §3 |
| `as` keyword; loosest pattern operator, looser than `\|`; refutability-transparent; zero-cost | §2.7 |
| Guards: `when`, arm syntax only, whole-arm coverage, evaluated after pattern at most once, contribute nothing to exhaustiveness (incl. `when True`) | §3 |
| `match` scrutinee generalized; `Exn` and constraint-bounded abstract types permanently excluded; an exception's or a fault's constructor is a pattern only in a `catch` arm | §6.1 |
| Lambda heads: top-level commas = parameters; `((x, y))` = one tuple param; no grouping parens around param lists; single paren-free-pattern params | §6.5 |
| Exhaustiveness/reachability: Maranget matrix, hard errors, exact; `Bool` exhaustive via closed constructors (#147); record coverage over mentioned fields; witness-pattern rendering in pastable spellings, the route stated where none is in scope (#607) | §7 |
| Construction punning ships in v1; emits JS shorthand; term-level only | §9 |
| Binder class is positional (Statements §5): arm/lambda/loop binders head, `let`-pattern binders sequential; no third class; duplicate-in-whole-pattern error incl. `as`, class-independent | §1, §2.1, §4, §6.3 |
| Vector patterns shipped, owned by Collections Part 3 §3; `Vector` owns `[...]` in v1 (no `List`, no `Array` pattern surface); range patterns → guards; type-test patterns → never | §2, §10, §11.1 |
| Match catch clause (#500, owned by Exceptions §5.4): catch arms' second seat, one grammar and one semantics in both; window = scrutinee evaluation only; exhaustiveness and reachability per-section, plus the cannot-throw judgment (post-elaboration, erasure-gated); §14.3's edit note discharged on the same touch | §6.1, §6.2, §7.2, §14 |
| The match function (#505): scrutinee-less `match` = unary function literal, semantics by fresh-binder desugar; exhaustiveness demanded (totality); unary permanently (no n-ary reading); a lambda literal for written-form checks *(amended under #700: the `fun`-RHS seat is retired — `fun` is header-only, Functions §7.1; every expression seat stands)* and a syntactic value; no `catch` clause on principle (the parameter is already a value — nothing to observe; body-wrapping sugar would be a different construct, field-evidence-first); §6.5's gate untouched, its lambda fixit added | §6.7 |
| §1's emission bullet restated post-#147 (2026-07-29): readable emission is an emitter commitment, standing because it constrains no language semantics; TS-author phrasing retired | §1, §15(n) |
| `()` reclassified (2026-07-30, #159): the dedicated `Unit` pattern dissolves into the arity-0 tuple pattern; `Unit` exhaustiveness via the tuple clause; the standalone finite-domain listing deleted; no diagnostic or verdict changes | §2, §2.3, §5.1, §7.1; Products §2.7 |
| Expected-type propagation (#513, owned by Functions §4.3): supplying seats hand a lambda parameter its type before arm checking, so the match function works at every seat that writes its type *(the refusal's reading of the scrutinee at dispatch, and its rider, are replaced by #1200's row)* | §6.1, §6.7, §12 |
| The scrutinee the text decides (#1200): a `match` reads its scrutinee's head as a dot call reads its subject's (Method Syntax §3.1) or from a pattern that names it, head-naming arms read first; a literal scrutinee takes `Int` where no pattern names its head; a parameter a `match` tests with a bare integer pattern is an `Int` where it is made (Numeric Literals §4); patterns that test nothing need no head, a declared variable's included; anything else is refused in every order of the lines, naming the type to write | §6.1, §6.7 |
| Declared patterns (#834): `(p1, …, pn)name` joins the grammar by reference; the one exception to the no-user-code rule is the pure `view`; irrefutable iff the components are; a one-constructor shape to the matrix, other forms in the column dropped; witnesses under the same spelling tiers | §2, §2.8, §4, §5.1, §7.1, §7.3, §8; Pattern Declarations |
| The constructor flip has no bespoke diagnostic (#639): §5.3's gate line serves it, the witness being the arriving constructor, §7.3-rendered; the formerly prescribed "no longer covers" sentence is retired — it states history the compiler does not have, and would fire falsely on fresh code | §5.2, §12 |
| Typed patterns (#1509, ruled 2026-11-11): `(p: T)` inside a pattern's parentheses, as ascription inside an expression's; a static claim, unified before `p` is checked, never a test and never a conversion; legal in all five positions; type variables the declaration's; `let p: T = e` is the binding's annotation, the value's seat, whatever the left side; a `for` head takes the typed pattern, not a binding annotation; a typed pattern names its head at a `match`, reads through where a rule asks what a pattern is, and gives the names it binds a written type; its refusals name what compiles where it stands; arrows' colours ruled with the implementation | §1, §2, §2.2, §2.4, §2.9, §4, §5.1, §6.1, §6.3, §6.4, §6.5, §10, §12 |
| A constructor's declaration decides the parts it writes (#1518): a type written over a part the declarations of the constructors the pattern names write meets it as a use does, whatever the value it is taken from, at a `catch` arm as at a `match` arm; a slot written as a type parameter is the value's | §2.9; Method Syntax §3.1 |
| Colours in a pattern's type (#1510, ruled 2026-11-11): the claim is a use of its part, so a function the text decides fits a written arrow at every position; a function type in the pattern of an arm, a `for` head or a lambda's parameter is data; a following arrow is written only in a `let` pattern's type, read as the binding annotation, and refused at head binders with its constant | §2.9, §10, §12 |
| A claim's colour rewrite (#1510, confirmed 2026-11-11): a refused claim's report names the colours that cannot hold, and its rewrite changes exactly those on the written arrow (Hexagon Way 7), whether the claim is silent on a colour the part does, marks one in a parameter that the part's parameter refuses, or, over an arrow fixed before it arrived, says other than that arrow on a colour; an alias's arrow, which the claim does not write, takes the type the part has. An arrow in a parameter of a head binder's type that accepts a colour the part refuses is reported in the lie of generality's words without the callback | §2.9, §12 |
| Fraction patterns (#1542, ruled 2026-11-14): `p1 // p2` takes a `Rat` apart into its canonical top and bottom, at `BigInt`; a language form tied to the prelude's `Rat`, not a declared pattern; binds tighter than `|` and `as`, does not chain; irrefutable iff its sides are; a dead case where a literal bottom is zero or negative or two literal sides are not in lowest terms, refused with the matching spelling | §2.10, §7.2 |
| *(#1573)* A `match` head ends with its closing word: `match e with`; it may be carried across lines up to `with` (Lexer & Layout §2.4), and its scrutinee begins on the `match`'s line; the arms stay an indented block, one to a line, with no leading `\|`; the match function holds nothing and takes no `with`; a head without its `with` is refused at the `match`, and a match function written `match with` is told it is a bare `match` | §6.1, §6.7, §12 |
| A position only a literal pattern touches (#1637, ruled 2026-11-24): a number type a bare integer literal pattern tests and no line of the function settles, a parameter's whole type or part of it, is an `Int` where the function generalizes, never quantified; a caller's other number is the mismatch at the call, labelled at the parameter with the type to write; a position that cannot be an `Int` refuses the literal, naming the parameter's type and, where it can be offered, the guard; the guard and `x == 1` stay generic | §2.5, §12; Numeric Literals §4 |
| A bare integer literal at `Rat` (#1638, ruled 2026-11-24): a bare integer literal is a pattern at canonical prelude `Rat`, named by identity, as at `Dec`; `k` is the fraction `k//1` and `-k` is `-k//1`, tested, covered and emitted as that fraction, so `1` and `1//1` are one case and no dictionary runs; sound because the compiler computes `Eq<Rat>` on the canonical top and bottom; a literal beyond the safe-integer range is refused naming `kn//1`; decimal-point and `d` literals stay the ordinary mismatch; a user's `Num`/`Eq` type, one named `Rat` included, keeps the guard | §2.5, §2.10, §4, §7.1, §7.2, §8, §12; `rat.md` §3 |
| `()` tests nothing (#988): irrefutable at zero components, it emits no test in any position — a `match` arm, inside a tuple, record or constructor pattern, an or-pattern, `let`, a parameter, a `for` head — so no `Unit` value is inspected | §2.3; FFI Part 6 §3.2 |

---

## 14. Edit notes to existing specs

Apply on next touch; until then this doc governs.

1. **Unions §4.2** → the flat-pattern restrictions (no nesting, no literals, no guards, no or/as, union-only scrutinees) are superseded; replace with a pointer here. The "nested patterns arrive with pattern matching" diagnostic is retired. §4.3's exhaustiveness text gains a pointer to §7 here. The decisions-log row "v1 patterns: flat + `_`" gains "superseded by Pattern Matching spec".
2. **Products §2.4** → flat-`let`-destructuring restrictions superseded (nesting now legal); lambda-parameter-patterns sentence superseded by §6.5 here. **§3.1** → "No shorthand `{x, y}`" is dissolved: construction punning ships (§9 here); strike the fast-follow note.
3. **Exceptions §5.2** → **Discharged** (on the #500 touch): §5.2 repoints here as grammar owner — catch arms take the full grammar; §5.3 carries the or-pattern note (§7.2 here) and the guard-semantics note; the deferred-to-pattern-spec diagnostics row is retired.
4. **Operators §2/§3.2** → `match` "joins from the pattern-matching spec": joined. `when` joins the keyword inventory (arm syntax; not an operator, no table row).
5. **Lexer** → `when` and pattern-position `as` need keyword-table entries — **discharged**: Lexer §4.2 carries both rows; no new layout rules (arms unchanged).
6. **hexagon-for-typescript-coders** → new chapter material: destructuring in lambda heads (`{a, b} =>` as the JS-muscle-memory hook), newtype unwrapping via `let UserId(n) =`, construction punning; `let`-pattern rebinding errors vs TS shadowing muscle memory (Statements §9.2 owns the same note).

---

## 15. Acceptance tests (golden: parse tree, inferred type, verdicts, emitted JS)

```
-- (a) Nesting + as + guard + chained comparison
match tree with
    Node(Leaf, x, Leaf) as leaf when 0 <= x < 100 => promote(leaf)
    Node(l, _, r) => merge(l, r)
    Leaf => Leaf
-- guard emits: 0 <= x && x < 100 appended with && to the arm test

-- (b) Bool exhaustive via closed constructors (#147); no wildcard
match flag with
    True => 1
    False => 0
-- exhaustive; adding `_ => 2` afterwards is an unreachable-arm error

-- (c) Or-pattern same-bindings
Circle(r) | Square(r) => r -- OK: r bound both sides
Circle(r) | Point => r -- ERROR: r bound on the left of | but not the right

-- (d) as looser than |
A(x) | B(x) as v => (x, v) -- v = whole value in both alternatives

-- (e) Irrefutability: the Some/UserId pair
union UserId = UserId(Int)
let UserId(n) = id -- OK: sole constructor
let Some(v) = opt -- ERROR: this pattern can fail: None; use match

-- (f) True|False is irrefutable (coverage definition, not syntax)
let (True | False) = b -- legal (binds nothing; pointless but principled)

-- (g) Lambda depth rule
(x, y) => x + y -- 2 params
((x, y)) => x + y -- 1 param, tuple; emits t => { const [x, y] = t; ... } or param-destructure
{ a, b } => a ++ b -- 1 param, record; row-constrains if unannotated
UserId(n) => n -- 1 param, newtype unwrap
Some(x) => x -- ERROR: refutable pattern in a binding position

-- (h) Record openness + punning + literal sub-pattern
match user with
    { role = Admin } => allowAll()
    { verified = True, name } => greet(name)
    _ => deny()
-- coverage computed over { role, verified, name }; witness rendering on removal of `_`:
--   match is missing cases: {role = Member, verified = False}   (or shallowest equivalent)

-- (i) Guards never count
match n with
    x when x >= 0 => "nonneg"
    x when x < 0 => "neg"
-- ERROR: non-exhaustive — guarded arms contribute nothing; requires a catch-all

-- (i2) Guard termination: => after when belongs to the arm
match n with
    x when isPositive => "pos" -- guard is the expression `isPositive`; => is the arm's
    -- lambda in a guard: the call's bracket drops the arm's claim; parens optional
    x when exists(preds, p => p(x)) => "any"
    _ => "other"
-- `x when f => x` parses as guard `f`, body `x` — the pin, not an error (§3)

-- (j) Construction punning round trip
let name = "Ada"
let user = { name, verified = True } -- { name = name, ... }; emits {name, verified: true}
let { name = n } = user -- n = "Ada"

-- (k) Float literals, through Eq<Float>
match temp with
    -- matches -0.0 too: SameValueZero; emits the SameValueZero test, __floatEquals(temp, 0.0) or
    -- the inline shape (Decisions Batch §1.5)
    0.0 => "zero"
    -40.0 => "the same on both scales"
    t when t == Float.nan => "not a number" -- a named special value is a term: a guard
    t when t == Float.infinity => "too hot"
    t when t <= 0.0 => "freezing"
    _ => "ok" -- required: Float is an infinite domain
match temp with
    0.0 => "zero"
    -0.0 => "never" -- ERROR: this literal case is unreachable; it is already handled above
    -- ERROR: the same — an integer literal at Float is checked at Float through Num (§2.5): Float's
    -- zero
    0 => "still never"
    -- ERROR ×2: this literal case is unreachable; it is already handled above
    1.0 | 1.00 | 1.0e0 => "one"
    _ => "ok"
match count with -- count: Int
    0.0 => "zero" -- ERROR: type mismatch: expected Int, found Float
    _ => "ok"
match count with -- count: Int — the identity law at Int (§7.2)
    7 => "seven"
    007 => "never" -- ERROR: this literal case is unreachable; it is already handled above
    0 => "zero"
    -- ERROR: this literal case is unreachable; it is already handled above (`-0` is the
    -- literal `0`)
    -0 => "never"
    _ => "ok"
match ratio with -- ratio: Rat — a bare integer is the fraction over one (§2.5, §2.10)
    0 => "zero" -- OK: the case 0//1, tested and emitted as 0//1 is
    0//1 => "never" -- ERROR: this case is unreachable; the arm 0 above already covers it
    1.5 => "never" -- ERROR: type mismatch: expected Rat, found Float — a decimal is Float
    -- ERROR: integer literal exceeds Int range; write 9007199254740993n//1 for a Rat
    9007199254740993 => "big"
    _ => "ok"
match tally with -- a user's Tally, honoring Num and Eq — checked on the resolved type
    -- ERROR: 0 is not a pattern at Tally; bind a name and test it in a guard: x when x == 0
    0 => "zero"
    _ => "ok"
match None with -- a nested position, undetermined when the literal is checked
    Some(0) => "zero" -- OK: inference and defaulting resolve it — a match at Option(Int)
    _ => "other"
match name with -- name: String — the literal's Num is unmet: what name == 0 draws
    0 => "zero" -- ERROR: integer literal cannot have type String
    _ => "ok"
let g<a: (Num, Eq)>(o: Option(a)): String =
    match o with -- constraints met; the restriction on the resolved type
        -- ERROR: 0 is not a pattern at a; bind a name and test it in a guard: Some(y) when y == 0
        Some(0) => "zero"
        _ => "other"
let f(o) =
    match o with -- no line settles the number in o: f : (Option(Int)) -> String
        Some(1) => "one"
        _ => "other"
-- ERROR: type mismatch: expected Int, found Dec — labelled at o: a number in o became an Int
-- here: a pattern tests it with a number nothing had decided — write o: Option(Dec)
let one = f(Some(1d))
let h(x) =
    match Some(x) with -- x / x demands Frac, which Int does not meet
        -- ERROR: 1 is not a pattern at a type left to the caller; write the parameter's type, or
        -- bind a name and test it in a guard: Some(y) when y == 1
        Some(1) => x / x
        _ => x
match big with -- big: BigInt (a match at BigInt: #519 lifts today's gate; §2.5 settles the literal)
    0 => "zero" -- OK: the literal's Num variable resolves to BigInt; emits === 0n
    _ => "big"
match big with -- big: BigInt — explicit literal spellings (#898)
    9007199254740993n => "large" -- exact, beyond the bare-literal payload range
    -9007199254740993n => "negative"
    0 => "zero"
    0n => "never" -- ERROR: this literal case is unreachable; it is already handled above
    _ => "other"
match count with -- count: Int
    0n => "never" -- ERROR: expected Int, found BigInt — no widening
    _ => "other"
match None with
    Some(0n) => "zero" -- nested inference resolves this to Option(BigInt)
    _ => "other"
match size with -- size: Nat (a match at Nat: #519 lifts today's gate)
    -- ERROR: type Nat has no Signed instance; its only legal homes are the module declaring Signed
    -- and Nat's prelude companion module, both outside project source, so this pair's honored set
    -- is closed — change the type, or go through the operations those homes export [Modules §7.6's
    -- report; Method Syntax §9 row 15's rider omitted]
    -1 => "never"
    _ => "ok"
match temp with
    1.0e309 => "hot" -- ERROR (lexer): Float literal is too large; use `Float.infinity`
    -- ERROR: Float.nan is a value, not a pattern; bind a name and test it in a guard:
    -- x when x == Float.nan
    Float.nan => "not a number"
    -- ERROR: -Float.infinity is a value, not a pattern; … x when x == -Float.infinity
    -Float.infinity => "cold"
    _ => "ok"

-- (l) Nominal record destructure
record Point = { x: Float, y: Float }
let Point({ x, y }) = origin -- OK; bare { x, y } against Point is the nominal-wall error

-- (m) for..in patterns
for (k, v) in pairs do
    print("${k}: ${v}")

-- (n) Emission shape (readable-JS pin)
match shape with
    Circle(r) when r > 0.0 => area(r)
    Circle(_) => 0.0
    Rect(w, h) => w * h
    Point => 0.0
-- emits an if/else-if cascade on shape.tag (guards preclude plain switch fall-through),
-- OR switch with guard-carrying cases restructured; either accepted if it reads as hand-written JS

-- (o) The constructor door (§2.2, #763): imported constructors bare in arms
-- direction.hex: export union Direction = North | East | South | West
import Direction
let turn(d: Direction): Direction = -- type: Modules §5.1 rule 2
    match d with
        -- pattern: the door (scrutinee's type); expression: no door — ERROR: no bare East; write
        -- Direction.East
        North => East
        East => South
        South => West
        West => North
-- with the arm bodies written Direction.East etc., the function compiles;
-- match is exhaustive, and a missing arm's witness prints bare (§7.3 tier 1)
let f = match -- the match function: parameter undetermined
    -- ERROR: §6.1's refusal — no pattern names the head, so no door report
    North => 1
    _ => 0
let g = match
    Direction.North => 1 -- OK: the qualified pattern fixes the type
    _ => 0
-- prelude reach: Ordering's constructors are qualified-only (Modules §5.5), bare here
let sign(a: Int, b: Int): Int =
    match a.compare(b) with
        Less => -1
        Equal => 0
        Greater => 1

-- (o2) A module of its own that takes the spelling (a separate file: compass.hex)
import Direction
union Compass = North | South -- in scope module-wide (§2.2), above and below
let h(d: Direction): Int =
    match d with
        -- ERROR: North here is Compass.North; this arm matches a Direction — write Direction.North
        North => 1
        _ => 0

-- (p) Nested, from declarations; and the record fallback (Modules §5.1 rule 3)
-- pair.hex: export record Pair = { first: Direction, second: Direction }
import Pair
let same(p: Pair): Bool =
    match p with
        -- Pair: rule 3; North: the door, from the declared field type
        Pair({ first = North, second = North }) => True
        _ => False
-- (p2) A separate file (firsts.hex) whose alias is not spelled like the constructor
import Direction
import Pair as Pairs
-- ERROR: no bare Pair here: its type is not determined at this pattern — write
-- Pairs.Pair({ first, second }), or bind the function with its own annotated let
let first = Pair({ first, second }) => first
let firstOf(p: Pairs.Pair): Direction =
    match p with
        Pair({ first, second }) => first -- OK: the door, the scrutinee's type known

-- (q) Beneath the top, the slot type as it stands (§2.2): arm order can matter
let a = match None with
    Some(Direction.North) => 1 -- fixes the payload: Option(Direction)
    Some(East) => 2 -- OK: the door reads Direction
    _ => 0
let b = match None with
    -- ERROR: the payload is undetermined here — write Direction.East, or ascribe the scrutinee
    Some(East) => 2
    Some(Direction.North) => 1
    _ => 0

-- (r) Fraction patterns (§2.10, §7.2)
let describe(r: Rat): String =
    match r with
        0//_ => "zero"
        n//1 => "the whole number ${n}"
        n//d => "${n} over ${d}"
describe(6//4) -- "3 over 2"
describe(-8//4) -- "the whole number -2"
let n//d = 4//-5 -- irrefutable; n = -4n, d = 5n
let tops = rats.map(n//_ => n) -- one parameter, a fraction pattern; tops of each
let f = 1//d => d -- ERROR: this pattern can fail: `_//_`; use match
match r with
    x when x > 1//2 => a -- the guard compares with a fraction; the arrow is the arm's
    _ => b
let 1//d = r -- ERROR: this pattern can fail: `_//_`; use match
match r with
    -- ERROR: this case is unreachable; a fraction comes apart in lowest terms with a positive
    -- bottom, so `2//6` never matches — write `1//3`
    2//6 => a
    _ => b
match r with
    -- ERROR: … so `n//-3` never matches — write `n//3`, which binds the negated top
    n//-3 => a
    _ => b
match r with
    -- ERROR: this case is unreachable; a fraction's bottom is never zero — remove the case
    n//0 => a
    _ => b
match r with
    1//3 | 2//6 => a -- ERROR at `2//6` alone: the alternatives are judged one at a time
    _ => b
match r with
    0//_ => a -- ERROR: match is missing cases: `_//_`
match r with
    1.50d => a -- ERROR: the ordinary mismatch; a `Dec` literal pattern does not widen
    _ => b
-- emits, in describe: the top and bottom read once, then if (n === 0n) … else if (d === 1n) …

-- (s) The head and its closing word (§6.1, §6.7; Lexer & Layout §2.4)
match prefix ++ separator
        ++ suffix with -- the deeper line carries the scrutinee on to `with`
    "" => "empty"
    text => text
match reading
    Some(n) => n -- ERROR at the `match`: `match` requires `with`
    None => 0
match reading with Some(n) => n -- ERROR: a `match`'s arms go on the lines below its head: …
let f = match with -- ERROR: the match function is a bare `match`, with no `with`
    Some(n) => n
    None => 0
```

---

## 16. Correction record: pattern fields bind with `=` (July 2026)

Record patterns originally used `:` as the field separator (`{name: n}`), matching the then-current literal syntax. Superseded by **Products §8**, which is the governing record for the change and its rationale: term-position records — literals *and* patterns — use `=` (`{name = n}`); `:` is reserved for record types. The sections above are edited in place.

Pattern-specific consequences, decided here:

- **Patterns follow literals, necessarily.** Construction/destructuring symmetry is a design pillar of this spec (§9: "the two positions read the same sugar"); punning must expand identically in both positions (`{f}` ≡ `{f = f}`). A literal/pattern separator split was considered and rejected — Products §8.3.
- **The §2.4 type-confusion guard is retired, upgraded.** The old diagnostic existed because `{x: Float}` in a pattern *parsed* (as a constructor sub-pattern) and had to be caught semantically. Under `=`, a `:` in any term-position record is caught at the token with the Products §6 fixit — earlier, and with the true cause named for the separator-habit case. The annotation-intent case — the old guard's actual customer — is served by the uppercase-start refinement in §2.4 (the fixit names where the type goes: "annotate outside the pattern" when written; `{x = (x: Float)}` since typed patterns, §2.9), not by the separator repair alone. The "type, not a constructor" message survives only for an explicit `{x = Float}`.
- **Witness rendering (§7.3) and the missing-case reporter (§7.1) print `=`** — witnesses are patterns, and diagnostics must print what the user can paste back in.
- **Precedent for `=` in patterns**: OCaml and Haskell destructure with `{field = pattern}`; the same-token symmetry with construction is theirs too.
- **Honest cost, pattern-specific — and larger than the literal's.** In pattern position the old `:` was a *true* friend to JS: Hexagon's `{name: n}` and JS destructuring's `{name: n}` both meant "field `name`, binder `n`" — an exact correspondence (the retired §2.4 line glossed it "rename," which is JS's word too). `=` is the diverging token here: a JS reader first parses `{name = n}` as a default value. Accepted with eyes open: construction/destructuring symmetry (§9; Products §8.3 rejects the split) outranks a position-local correspondence with JS, and the §2.4 fixit catches the habit at the token. Products §8.2 records the literal-position cost, where JS offers no true-friend option at all.
- **No emission change**: patterns never emitted their surface syntax anyway (they compile to tag tests and `const` binders).
