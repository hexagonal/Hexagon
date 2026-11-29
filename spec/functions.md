# Hexagon Spec: Functions

**Status:** Decided (July 2026); amended 2026-11-14 (#1542): a written type admits the four widenings, `Dec` among the sources; amended 2026-11-30 (#1648): a reference to a constraint member is a syntactic value (§8.2).
**Scope:** Function definition, lambdas, `let`/`fun` binding of functions, application, arity, generalization, naming, and JS emission.
**Not in scope:** modules (Modules), operators including `|>` (Operators §8), constraint semantics (Constraints — this doc fixes only the `<a: C>` syntax, §4.2), tuples and records (Products), the pattern grammar and irrefutability (Pattern Matching — §3.1 here takes the lambda-parameter rule by reference), blocks and `var` (Statements, Blocks & Mutability), FFI (ffi.md).
**Companions:** Statements spec (blocks as lambda bodies; `var` in full, §8.4 here; joint diagnostics §10), Pattern Matching §6.5 (lambda parameters as patterns; the depth rule), Operators §8 (pipe; subject-first convention made normative), Method Syntax §4.2 (subject-first determines dot-callability) and §4.4 (dot calls obey §7.2's declaration order), Primitive Types §9 (`Unit`), Declarations Preamble §1.1 (the Rewrite Rule, which §10's diagnostics obey).

---

## 1. Design stance

Hexagon is an ML dialect that targets JavaScript (`decisions-ml-dialect-bool-2026-07.md` §1; #147). It serves JS developers with moderate FP capability, and its emitter pursues idiomatic, readable JavaScript as a valued outcome — no longer the design adjudicator it was once framed as. The function design below predates the pivot and stands unchanged in substance: its JS-facing choices rest on the JavaScript-specific fact of n-ary parameter passing, exactly the kind of ground the ruling's §1.1 still honors. *(Restated 2026-07-29.)* It follows from decisions fixed elsewhere:

- **No currying.** All arguments are supplied at once.
- **Functions are genuinely n-ary.** Internally `TFun([A, B], C)`; emitted as n-ary JS functions; arity is a property of the function, checked at every call site.
- **Types are optional.** Untyped definitions are the primary form; inference (HM, Algorithm J) supplies types. Annotations exist for comprehension and for constraining, not because the compiler needs them.
- **SML as flavor, not semantics.** Surface conventions are borrowed from Standard ML's uncurried style — `()` for the nullary case, no 1-tuples, tuple-shaped parameter lists — but the parameter list is *not* a tuple value. See §5.

---

## 2. Naming

Function names (like all term-level bindings) are **non-uppercase-start** identifiers.
An uppercase-start name in term-binding position is a hard compile error, not a
warning. Uppercase-start identifiers are reserved for types and constructors. This
gives the resolver a syntactic binder/constructor distinction while allowing names
such as `用户`, `$parse`, and `_cached` (Lexer §3).

Initialisms are treated as ordinary words regardless of length: `JsMap`,
`IoStream`, `HtmlParser`, and `containsCi`. At the beginning of a camelCase name
the word is lowercase: `jsValue`, `ioStream`, and `ciMatch`. A run of capitals
does not receive a special naming rule.

---

## 3. The primary (type-free) forms

These are the forms users should reach for first. Everything in this section typechecks by inference alone.

### 3.1 Lambdas

```
x => body -- one parameter, no parens needed
(x) => body -- identical; parens are grouping, not a 1-tuple
(x, y) => body -- two parameters
() => body -- zero parameters
```

- Parameters are comma-separated inside parens; a **single parameter may omit the parens**. `(x) => e` and `x => e` are the same term — `(x)` is redundant grouping, consistent with "there is no 1-tuple."
- **Each parameter is a full irrefutable pattern** (Pattern Matching §6.5, the owner of the grammar and the depth rule). In a lambda head the outer parentheses are the parameter list and **top-level commas separate parameters**: `(x, y) => e` is two parameters, permanently; `((x, y)) => e` is one tuple-destructured parameter; `{ a, b } => e` is one record-destructured parameter. The zero/one/many arity doctrine here is untouched by pattern syntax. Refutable patterns are rejected by Pattern Matching's irrefutability gate; that spec owns the algorithm and diagnostics.
- Body is an expression. Block bodies use the language's ordinary block form (Statements spec); the block's final expression is the lambda's value.
- An unannotated parameter's type is inferred — and where the surrounding seat writes one, it arrives before the body is checked (§4.3).
- A lambda is a *syntactic value*: constructing it evaluates nothing. This property is load-bearing for §7 (`fun` blocks) and §8 (value restriction).
- **The match function** (Pattern Matching §6.7): `match` ending its logical item, followed by an arm block, is a unary lambda — `$x => match $x with …` by definition, with exhaustiveness demanded over the parameter type. It is a lambda literal and a syntactic value like any other lambda (§8.2). *(#700.)* It has no `fun` seat: `fun` is header-only (§7.1), and the recursive matcher names its parameter and scrutinee — `fun size(shape) = match shape with …`.

### 3.2 `let`-bound functions

**Prefer `let` over `fun` whenever there is a choice.** `fun` exists for recursion (self- or mutual); everything else is a `let`.

```
let double = x => x * 2
let plus = (x, y) => x + y
let plus(x, y) = x + y -- header sugar: same AST node as the line above
```

Header syntax (`let f(params) = body`) is pure sugar for `let f = (params) => body`. The parser produces the **identical AST node** for both — equivalence is by construction, not by two code paths agreeing. Header parameters are the same patterns as lambda parameters (§3.1).

### 3.3 `fun`-bound functions (recursion)

```
fun fact(n) = if n <= 1 then 1 else n * fact(n - 1)
```

*(#700.)* `fun` is **header-only**: unlike `let`, it has no `name = lambda` spelling — a `fun` always shows its parameters on its own line (§7.1 owns the rule and the retired forms' rewrites). The differences from `let` are scoping and recursion, specified in §7 — including the `fun` **block**, mutual recursion's one spelling (§7.3).

---

## 4. Typed forms

Annotations serve comprehension and constraint-attachment. They never change what inference *could* derive except by restricting it — or by being a seat. A written type is a seat's expected type, and a value meets it exactly as it would meet that type at any other seat: where the language specifies a conversion into that type at that seat — Numeric Literals §5.1's four widenings, an iterable's adaptation to `Seq` (Collections Part 5 §3.4) — the written type elaborates that **specified conversion** into the value it faces, and no other conversion ever happens. The specified conversions are a closed list, the language's own; an annotation never licenses conversion in general. Where a written type elaborates a specified conversion, the program stays typable with the type deleted and the conversion written out; and no annotation ever supplies a scheme.

"At that seat" is load-bearing: the specified conversions are not uniform across seats. `var s: Seq(String) = words` does not adapt (Collections Part 5 §3.4), though numeric widening reaches the assignment boundary. An annotated binding is one supplying seat among several (§4.3), and each specified conversion is the same at every seat that specifies it: `let view: Seq(String) = words` converts `words` as `String.fromSeq(words)` does, and `let x: Float = n` as `useFloat(n)` does (`useFloat : (Float) -> Float`), where `let view = words` and `let x = n` bind the unconverted value (`decisions-ml-dialect-annotations-2026-08.md` §2.4).

### 4.1 Parameter and return annotations

```
let plus(x: Int, y: Int): Int = x + y
let log(msg: String): Unit = print(msg)
let plus = (x: Int, y: Int): Int => x + y
```

- Parameter annotations: `name: Type` inside the parameter list.
- Return annotation: **colon after the parameter list** — TypeScript/C#/Scala/Kotlin style. There is no `->` in definition headers; arrow notation is the canonical displayed type form (§5.1). *(#867, #869.)* The headers that write an outer arrow are not definitions': a **constraint member header** (Constraints §2; Effects §13.1) and a **callable extern row** (FFI Part 4 §4.5) are contracts with no body to infer from, and they write `-> R`, `->! R`, or `>-> R` where a definition writes `: R`. An `honor` member and a `widens` door are definitions in this bullet's sense — `:` and inference — and the contract they are compared against is the member header's (Effects §13.2).
- *(#355.)* **A definition's own effect colour is inferred from its body**, never written in the header — the header has no outer-arrow seat, which is the previous bullet working as designed. Function-typed *parameter* annotations carry their own arrows (`transform: a ->! b`), and those are part of this signature: a callback parameter's `->!` is that callback's own colour, one per callback (Effects §2.4), and a callback is what makes a `>->` in the return annotation legal (Effects §2.2.1 — a return annotation's application spine can carry a callback too, and so can a function in the data it returns, which is a signature of its own: Effects §2.2). A written arrow that claims less than the body's solved colour is the face error; one that claims more is the face it writes (Effects §4.2, #1119).
- *(#405.)* **A return annotation needs no parentheses around a function type.** The type arrows are `->`, `->^`, `->~`, `->!` and the five following arrows, and the lambda's own arrow is `=>` — different tokens, so the annotation grammar may be right-associative and greedy without ever swallowing the body: in `(x): A ->! B => body` the annotation is `A ->! B` and the body is `body`, and the legal curried lambda `(x): a => y => x` still annotates `a` and takes `y => x` as its body. Parentheses remain available for grouping and mean what they always meant. *(This replaces #355's rule, which gave an unparenthesized `=>` in this slot to the body and required `(x): (A => B) => body`; both of that rule's causes were the type and term levels sharing the `=>` token, and Effects §2 no longer lets them.)*
- Any subset of annotations may be given on private functions; inference fills
  the rest. An exported function is the module-boundary exception: Modules
  §4.1.1 requires every parameter and the result to be annotated, on the
  lambda or by the whole type written on the binding's name.
- **No standalone signature lines.** Types are written only on definitions.
- **A type variable written in an annotation is rigid while that definition is
  checked.** Repeated `a` occurrences name the same type, but `a` cannot quietly
  become `Int` or another concrete type to satisfy the body. The annotation is
  a contract, not a hint. An unannotated parameter still receives an ordinary
  inference variable and may resolve to a concrete type.

The distinction is observable only when an annotation overpromises:

```
let takesInt(value: Int) = value
let inferred(value) = takesInt(value) -- legal; value is inferred as Int
let rejected(value: a) = takesInt(value) -- ERROR: declared a, body requires Int
let numeric(value: a) = value + 1 -- legal; Num is inferred for a
```

Rigid annotation variables still accumulate inferred constraints. Rigidity
pins type structure; it does not suppress demands discovered in the body.
The literature term *skolem* may be used once to anchor the implementation
technique, but Hexagon diagnostics say **declared type variable**.

Ascription — `(e: Type)`, the Ascription spec — is a fourth annotation
position under this same contract, and a type written in a pattern —
`(p: Type)`, Pattern Matching §2.9 — a fifth: type variables written anywhere
in one declaration (parameter annotations, the return annotation, and the
ascriptions and pattern types it contains) are the same variables, and a name
not written elsewhere introduces rigid, scoped to that declaration, as
Ascription §3.1 scopes it. A pattern's type claims what the part it stands on is, and
does no conversion that does work (Pattern Matching §2.9; §4.3's "none reaches
into an existing value"); a function's colour fits it as at any use, an
instantiation.

A named record tail, `...a`, is declared by this same contract and scoped by
the same rule, a variable apart from any type variable `a` (Products §4): the
body may not close it, add a field to it, or make it one with another written
tail. A bare `...` is inference's, as a type hole is.

A type position inside an annotation may instead be left unwritten with a
**type hole**, spelled `_`: `xs: Vector(_)` claims the constructor and infers
the element. A hole elaborates to an ordinary inference variable — never
rigid, filled with a monotype, never a scheme. The bare whole-type hole
(`x: _`) is legal and inert — it means exactly what omitting the annotation
means, and canonical Hexagon omits it, writing the bare binder `x`.
A hole — and only a hole — may carry a written constraint list, the §4.2
form: `x: _: Show`, or `xs: Vector(_: Num)` for an element. The list is a
requirement the fill must satisfy — a floor, never a cap; a named variable
instead constrains at its binder (§4.2), the one home a name affords. Where
a named variable fills a hole, the hole's list is a demand on that variable
like any demand of the body, so the variable's written list, where it has
one, must entail it (§4.2).
Semantics, legal positions, constrained holes, and the
total-contract fence (no holes in exported signatures or declaration
surfaces) are owned by `decisions-ml-dialect-annotations-2026-08.md`.

### 4.2 Explicit type parameters

Angle-bracket syntax, settled form:

```
let plus<a: Num>(x: a, y: a): a = x + y
let plus = <a: Num>(x: a, y: a): a => x + y -- equivalent, same AST node
```

- Form: `<typevar: constraintList>` where `constraintList` is a single constraint or a parenthesized list `(C1, C2, ...)` meaning *all* listed constraints hold. The tuple notation is suggestive (conjunction is a product); it is not a real tuple. Example: `<a: (Eq, Show)>`.
- Multiple type variables: `<a: Num, b: Show>` etc.
- An unconstrained variable may be written bare: `<a>` (legal; never canonical on functions — §4.2.1).
- Type variables are non-uppercase-start; lowercase `a`, `b`, `k`, and `v` remain the ML-family cultural convention.
- **Explicit type parameters do not create polymorphism** — inference generalizes anyway (§8). Their one added power over the bare lowercase spelling is to attach constraints; they do not name the variables into existence, since the lowercase case already classifies them as variables (§4.2.1). If the declared type is *less* general than the body supports, the declaration wins (the function is deliberately restricted). If it is *more* general than the body supports, that is a type error.
- A written binder's constraint list is also checked as a contract. Every constraint
  demanded by the body must be entailed by a declared constraint; the checker
  must not silently strengthen the list. Thus a body that uses `hash(value)`
  is rejected under `<a: Eq>` and accepted under `<a: Hash>`. Because `Hash`
  extends `Eq`, the latter also covers equality uses without restating `Eq`.
  A refusal advises the **whole** list: every constraint the body demands of
  the variable, merged with the declared ones, so that applying it leaves none
  of these refusals behind (§10's row). Another row may still refuse the
  program. The refusal is therefore decided once the body is checked, and not
  as each demand arrives. A projection-bearing constraint never joins the
  advised list: a demand of one on a declared variable is refused by
  Collections Part 2 §7.2.1 instead, since a list naming it would be refused by
  the binder ban.
- Exported functions must write their constraint binders. Their lists contain
  every independent public constraint and omit constraints entailed as bases
  of another listed constraint; Modules §4.1.1 owns the export rule, and
  §4.2.1 below gives the complete decision procedure for when a binder is
  written at all. Private module-level functions retain the boundary-first
  style convention: annotate parameters, but infer constraints and results.
- **Position restriction:** `<...>` type parameters are syntactically permitted only on lambdas in `let` RHS position (equivalently, in `let` or `fun` header sugar), on the name of a `let` binding with no parameter list *(#1047)*, and — *(#700)* — on a `fun` block head (`fun<a: Eq>`, §7.3), where the list binds block-wide and a *block's* member lines take none — the fused spelling's binder is the head's (§7.3). A `<...>`-annotated lambda anywhere else is a parse error. This prevents rank-2 types from being *expressed* here; there is no other pathway — rank-2 is rejected, not deferred (`decisions-ml-dialect-annotations-2026-08.md` §2.4 and §9.12).
- **A binder list on a binding's name** *(#1047)*. A `let` with no parameter list may write its list on its name:

  ```
  let describe<a: Show>(x: a): String = show(x)
  export let alias<a: Show>: (a) -> String = describe
  ```

  The list is declared over the binding's annotation and right-hand side, and it is the same contract a header's list is. The body's demands must be entailed by it, so `let alias<a: Eq>: (a) -> String = describe` is refused under the entailment bullet above. A constrained variable it declares must occur in the binding's type, under §10's unmentioned-variable row. This is the one spelling of a constraint on a binding whose value is not a lambda literal. It is the counterpart of a Haskell signature's context on a pattern binding (`alias :: Show a => a -> String`), and it is also where a displayed binder list pastes (§5.1): the display `<a: Show> a -> String` gives the bracket to the name and the type to the annotation after `:`. The binder sits on the binding, outermost, so it is rank-1 like every other list, and the rank-2 fence is untouched. The evidence-seat rule still governs what such a binding can carry: a constrained variable in the type of a value that is not a function is refused (§8.2). §8.2's two refusals then name the list's own exit, since a concrete annotation, or none, would leave the listed variable unmentioned (§10). A binding takes **one** list: `let f<a: Eq> = <b: Show>(x: b) => …` writes two spellings of one declaration and is a parse error at the lambda's list.

#### 4.2.1 When to write constraint binders

The binder exists to attach constraints, not to introduce names. What a
bare `<a>` would announce — that `a` is a type variable and not a concrete
type — is already carried by the identifier's *case*. Lexer §3 assigns
uppercase-start names the type, union-case, constraint, implied-type,
exception, and module-alias roles and non-uppercase-start names the term
and binder roles; in type position, then, a non-uppercase-start name can
only be a type variable. So `x: a` already says everything `<a>` would,
unambiguously and at the use site; the binder repeats information the
reader already has.
It earns its place only when it carries a constraint — `<a: Ord>` — which
the lexical form cannot express. A type variable is therefore introduced by
its first appearance in an annotation (§4.1's positions) and
generalized by inference (§8); a bare `<a>` header adds nothing. Bare `<a>`
remains grammatically legal on functions (Constraints §1) but is never
canonical there — its one load-bearing position is a `constraint` head
(Constraints §2), where no annotation precedes the binder to introduce the
subject. An `honor` header is the function case, not the `constraint` case:
a parameterized head's variables are binders in themselves, and the prefix
earns its place only to constrain one (Constraints §5.4).

The decision procedure, in full:

- **Exported function, constrained variable:** write the binder. Its
  content is fixed by Modules §4.1.1 — every independent public constraint,
  maximal under base-constraint entailment, no restated bases.
- **Exported function, unconstrained variable:** write no binder. "Every
  independent constraint" quantifies over *constraints*, not type
  variables; a variable with nothing to publish publishes nothing.
- **Private module-level function:** write no binders at all; the body
  infers the minimal principal constraint set (style, not enforced —
  boundary-first convention, §4.1).

The worked contrast:

```
export let id(x: a): a = x -- complete; no binder to write
export let max<a: Ord>(x: a, y: a): a =
    if x >= y then x else y -- binder, because Ord is published
```

`id` is a complete exported signature as written: `a` is introduced by
`x: a`, rigid while the definition is checked (§4.1), and generalized at
the binding (§8). Adding `<a>` would be legal and inert. `max` writes
`<a: Ord>` because there is a constraint to publish — and writes only
`Ord`, since any base constraints ride along by entailment.

Rigidity is independent of the binder: an annotation variable is rigid
whether or not a `<...>` binder names it (§4.1). The binder changes what
is *published*, never how the body is *checked* — with the one §4.2
exception that a written constraint list is itself a contract the body
must not exceed.

Constraint semantics (what `Num` means, base constraints, `honor`) are the Constraints spec's business. This spec fixes only the syntax above.

### 4.3 Expected types reach inward *(#513)*

> An **expected type** flows in from the seats that write one, through the forms that return a subexpression's value and into the components of the forms that build one, and lands at lambdas — and, as a widening home, at tower member calls, the arithmetic operators included (Numeric Literals §5.1's expected-type lift; #808).

Inference is Hindley–Milner, Algorithm J (§8) — a lambda's unannotated parameters begin as inference variables, and a type written *around* the lambda reaches them by unification. This section fixes **when**: the unification a seat would perform anyway is performed **before the lambda's body is inferred**, so every judgment that reads a type during body inference — the match dispatch above all (Pattern Matching §6.1) — reads the resolved one. The everyday beneficiary is the match function (Pattern Matching §6.7), whose parameter type is often fixed by nothing *inside* it: guard-only arms over a numeric type constrain without resolving, and before this rule the §6.1 refusal fired on a type that was written one token away. Half of this channel predates the rule — a body has always been checked knowing its enclosing signature's written face (the face check reads both sides, Effects §4.2) — and the doctrine sentence is now whole: **the annotation's face flows inward entire**, types and colours alike, colours riding as ordinary components of the type (Effects §3.4). One seat propagates types without their colours *(#867)*: at a constraint member's honor seat the contract's arrows reach the body with every effect slot replaced by a fresh variable of the body's own, because Effects §13.2 compares the colours after inference instead of unifying them before it.

**The supplying seats.** A seat supplies an expected type when it independently determines one:

- **An annotated `let`/`fun` right-hand side** (§4.1): the annotation is the expectation. A partially annotated face supplies what it writes; holes ride along as the ordinary inference variables they elaborate to.
- **An ascription's expression** (Ascription spec §3): `(match …: (Int) -> String)` supplies the written face.
- **Each argument of a call whose callee's function type is known** when the call is checked: the callee's parameter types, pointwise — constructor applications included, a constructor being a function with a known type; **dot calls included**: a dot call whose receiver is head-known at the dot resolves its member before elaborating its arguments precisely so the member's signature can supply here (Method Syntax §2.2) — every non-subject seat of a constraint member, and every seat of a companion operation; a member's subject seats are established together after their operands are in (#808, Method Syntax §2.2). Arguments are elaborated in **two passes — non-lambda arguments in source order first, then lambda literals in source order** (F#'s known-type order, rustc's closures-last; the deferred class is exactly the landing class below — the arrow form and the scrutinee-less `match`, Pattern Matching §6.7, annotated parameters or not, **read through grouping parentheses** (§3.1): `(x => e)` defers as `x => e` does — and so does a lambda literal anywhere on the argument's **spine**: a literal's component, a constructor's argument, a branch or arm body, a block's final expression (the argument's spine, below; #1096). Nothing else defers: a name bound to a lambda, a call producing one, an **ascribed** lambda — whose face the ascription itself supplies, so deferral would buy it nothing — and every other expression elaborate in the first pass). Each expectation is read as resolved at the argument's turn, so the schedule pays twice over: the subject-first convention (§5.4) resolves the instantiation at the first argument, and a callback *anywhere* in the list — ahead of its subject included, the callback-first signature `f : ((a) -> b, Vector(a)) -> …` — reads its expectation off an instantiation the first pass has already resolved. The schedule is an **elaboration order only**: evaluation order remains the rewritten form's source order (§5.4, Method Syntax §2.2) — which for a bare pipe stage differs from the pipe's written order, Operators §8's recorded footnote — and the schedule reorders no runtime effect. A callee whose type is still an undetermined variable supplies nothing, and a dot call refused at the dot elaborates its arguments synthesizing (Method Syntax §3.5).
- **A constructor application's own expected type** *(#1066)*. At a constructor a `union` or `record` declaration makes — the callee resolving to it by name, bare or qualified; which calls qualify is decided by resolution, never by inference, so a name bound to a constructor (`let mk = Some`) is called as any function is — the instantiated result type is unified with the application's expected type before the first argument elaborates, where both are headed by the constructor's type, so the parameter types the bullet above supplies are the expectation's parts: `let a: Option(Dec) = Some(n)` checks `n` against `Dec`, as `let a: (Dec, Dec) = (n, 0.5)` checks each component (the literal forms, below). This is the unification the seat's final check performs anyway, since a value headed as its expectation is never converted — Numeric Literals §5.1 converts numeric values only, and an iterable's adaptation only a value whose head is not `Seq` (Collections Part 5 §3.4). Its colours are the exception (Effects §3.4): the result meets the expectation with the expectation's colours replaced by fresh variables, so they are compared where the application meets its seat, while each argument is handed its part as the expectation writes it, colours included — so `let h: Option((() ->! Unit) ->! Unit) = Some((f) => f!())` lands `f` at `() ->! Unit`. And the instantiation it fixes chooses nothing else: a data declaration's parameters carry no constraint (Declarations Preamble §2.2) and a constructor has no body, so no evidence is selected at it and no code runs at it. Where the expectation is a variable, or is headed by another type, nothing is unified early, and the seat's ordinary diagnostic stands. **No other call unifies its result with its expected type ahead of its arguments.** A function's type parameters choose the instance its body runs at, and its type may itself be inferred, so a face reaching an argument through a function's result would choose what the body runs through a type the reader may not see — a home travelling through a function's type, which Numeric Literals §5.1 keeps out and its §7 rejects. (A tower member call takes its expectation as its tree's home, by Numeric Literals §5.1's lift, never by unifying its result.) `let a: Option(Dec) = wrap(n)` at `wrap<a>(x: a): Option(a)` is refused with Numeric Literals §6's function-result report, which names the repair, `wrap((n: Dec))`.
- **The application whose callee is a lambda literal — the pipe seat** *(Operators §8)*. `value |> match …` rewrites to `(match …)(value)` before inference (Operators §8; the checker never knows pipes exist), so the pipe's seat is the application whose callee is a lambda literal. That application elaborates **arguments first, callee last** — the lambda-literal callee is the two-pass schedule's deferred class in callee position; one schedule serves both positions — and the callee lambda lands the function type built from the elaborated argument types, pointwise, with a fresh undetermined variable as its result component — landed as what it is, the body's expected type forwarding nothing (the landing rules below govern, arity gate included: a mismatch declines silently and the seat's ordinary diagnostics stand). Both spellings of Pattern Matching §6.7 are served alike: `total |> match` with guard-only arms reads its parameter type off `total`, and the bare-lambda stage `value |> (x => …)` likewise; and where the text decides `total`, it decides the parameter too (Method Syntax §3.1). An application whose callee is any other expression — a name, a call, a dot chain — elaborates its callee first, as ever.
- **A constraint member's body** — its type is fully determined by the constraint declaration with the subject substituted, and Constraints §4.1 already states member typing as checking, not inference. One mechanism now serves both sentences.

*(#700.)* An annotated `var` and the `:=` right-hand side left this list when the `var` function-type ban landed (Statements §6.1): a `var` cannot hold a function, so no lambda can land at that seat. The assignment boundary's **numeric** channel is unaffected — the `:=` right-hand side is a seat whose expected type, the `var`'s, is its expression tree's home (Numeric Literals §5.1, #1062), which is about data. It is not a sequence seat: an iterable's adaptation (Collections Part 5 §3.4) reaches neither an annotated `var` nor a `:=` right-hand side.

**The seat's final check elaborates the specified conversions** (§4). Wherever this section brings a value to a seat — a supplying seat, a part a literal form or a constructor application hands on, a reading's call result (a reading is `Some` of its call, Effects §3.1), a forwarding form's value path, a value on an argument's spine — the value meets the seat's expected type at the seat's final check, and a specified conversion into that type is elaborated there: Numeric Literals §5.1's widening into a numeric type, and an iterable's adaptation through its `Iterable` instance into a type headed by `Seq` (Collections Part 5 §3.4). The channels carry the expectation; they convert nothing of their own, and none reaches into an existing value (Collections Part 5 §3.6).

**Sibling arguments** *(#1062)*. The first pass's arguments at the seats a callee's
signature writes as one bare type variable — alone or with others, and with the values
on the arguments' spines read against such seats (below) — are the parts of one
expression tree (Numeric Literals §5.1's expression home): none settles the shared variable before the others
are in, and their home is chosen after the pass's last argument, before the second
pass begins, so a lambda literal reads it settled. A lambda literal is a black box
whose interface is visible (ruling A2): its **written** parameter and result types are
part of the first pass, landing on the callee's parameters before the groups close, and
its body is not — what a callback's body does never chooses the home of the values
beside it, wherever on an argument's spine the callback stands. So `apply2(m, (v: Int) =>
v + n)` (`m : Nat`) meets at `Int`, while `apply2(m, (v) => v + n)` is refused, the body
finding `a` settled at `Nat` (Numeric Literals §6 names both repairs), and so is
`apply2(m, if c then (v) => v + n else ident)`. A body still unifies where no conversion is chosen:
`let outer(p) = apply2(p, (v) => v + n)` types `p` at `Int`. Fixed `Nat`, `Int`, and `BigInt`
sources are the everyday case — BigInt through independent `FromBigInt` evidence, the
fresh callee parameter's own bound establishing nothing (Exact Integer Widening §4).
The rule changes neither the expression elaboration schedule nor runtime evaluation
order.

**An argument's own turn.** An argument in no sibling group meets its parameter at its turn in its pass — the unification the seat's final check performs anyway, performed early — so a later argument reads the instantiation it solved. One whose type is still an undetermined variable at its turn waits: it meets its parameter when the first pass ends, if its type is determined by then — by a later argument, or a sibling group's close — and otherwise at the call's end, after the second pass, where a callback may have decided it — at `g : (Float, (Int) -> String) -> …`, `g(p, x => useInt(p))` types `p` at `Int` through the callback, and `p` then meets `Float` exactly, an `Int` only inference gave converting nothing (Numeric Literals §5.1, #1195): the call is refused, and with `p` written an `Int` it widens into `Float`. At a parameter headed by `Seq` such an argument meets its parameter at its own turn instead: it makes its `Iterable` demand there, its element linked to the parameter's, so a callback beside it reads the element — after `sumInts(v)` (`sumInts : (Seq(Int)) -> Int`), `Seq.map(v, match …)` hands the arms `Int` — and only its head waits, until it is known — by its owner region's close at the latest — where the adaptation is decided (Collections Part 5 §3.5). Neither wait changes the elaboration schedule or runtime evaluation order.

**A box's turn** *(#1192)*. A lambda literal the second pass checks — a lambda-literal callee, the pipe seat's, included — is a box (ruling A2). Before its body is checked, its unannotated parameters take Numeric Literals §4's box rule: a number type that reaches only its input — which its own landed result and the results of the lambdas still to be checked in the call do not hold, and which no written parameter type decided, a type written inside a parameter's pattern included (Pattern Matching §2.9) — becomes `Int`, so `Some(1).map((x) => x.show())` reads `x : Int` while `xs.fold(0, (acc, x) => acc + x)` leaves the seed to the box that outputs it. And right after a direct lambda argument's body is checked, its result joins the callee's result component for it, where that component is still an undetermined variable, as a lambda on an argument's spine joins its stand-in — so a later lambda lands what an earlier one produced: `using(() => [1, 2], (h) => h.length())` at `using<a, b>(f: () -> a, g: (a) -> b)` lands `h : Vector(Int)`, and `usingN(() => 2.5, (h) => h.show())` at `usingN<a: Num>` lands `h : Float`.

**The forwarding forms.** A form that returns a subexpression's value hands its expected type to that subexpression: grouping parentheses (§3.1), a block's final expression (Statements §3; a right-hand side's layout block is the one-item case, read through as ever — §8.2), **both** branches of `if` (Operators §11), a `try`'s body block (Exceptions §5.1 — the construct's value path), and every arm body of `match` and `try` — catch arms included (Pattern Matching §6.2). **No other form forwards**; the literal forms below hand their components parts of an expectation, never the whole. A call's own result — a constructor application excepted (above) — and every other position synthesize exactly as before — an operator's operands included, with one channel that is not forwarding: at a tower member call — an operator, or the same member spelled bare, qualified, piped, or by the dot (#808) — the expected-type lift governs, the operands take the operation's home type as their expected type — a dot call's receiver among them, under Method Syntax §2.2's receiver rule, which hands the receiver the call's expectation before it elaborates when the spelling's rung is honored at the face — a widening channel Numeric Literals §5.1 owns entire. Numerically, the forms listed here and the tower member calls are the interior of one expression tree, whose home Numeric Literals §5.1 chooses once for the whole tree (#1062): the expectation a form forwards is that home where it is concrete, and each form's own type is the home — a `match` or `try` arm widens into it exactly as an `if` branch does. Outside the tower the same holds of types *(#1107)*: where the expectation a form forwards leaves its paths nothing to fill in — every part written, a declared variable counting as written, since no path can solve it — each value path meets it **at its own turn** — its types, with the expectation's colours replaced by fresh variables (Effects §3.4) — so no path is measured against another, whichever is written first, and each that cannot meet it is refused where it stands — several in one report, at the first checked, the others labels on it (Numeric Literals §6); the paths then join, merging their colours at the form (Effects §3.4), and the form meets its seat. So `let r: Option(Dec) = if c then o1 else od` (`o1 : Option(Int)`, `od : Option(Dec)`) is refused once, at `o1`, in either branch order, and a branch that is a function's call draws Numeric Literals §6's function-result report wherever it stands. Where the expectation leaves a part open — a hole, `Option(_)`, or a variable the schedule has not solved, `takeA<a>(x: Option(a))` — no written type says which path is wrong: the paths join with one another first, in source order, as ever, and a disagreement is reported where the join always reported it — at an `if`, the `if`; at a `match` or `try`, each later arm that disagrees. A part the form's own paths fill as they elaborate — a constructor application on a path, unifying its result first (above) — is still open: `let r: Option(_) = if c then Some(price) else o1` joins, as its mirror does. And a form that joins takes every form on its paths with it, their paths being its own: `let r: Option(_) = if c then Some(price) else (if c then o1 else od)` joins at both `if`s. One open part is read differently: where the expectation is headed by `Seq` and leaves its element, or a part of it, open — a generic `Seq(a)` parameter, `Seq(_)`, `Seq(Option(_))` — the paths, and a vector literal's elements read against `Vector(Seq(_))`, join their **element types** — each path's own, its `Iterable` instance's `Item`, or, for a path whose head is not yet known, its pending `Item` — reported where the join reports, and each then meets the `Seq` head on its own, adapting as it must (Collections Part 5 §3.4): `Seq.length(if c then names else moreNames)` (`Vector(String)`, `Set(String)`) meets at `String`, each branch converted through its own instance. Forwarding through more forms is adopted only on field evidence, and is not a pure liberalization: a form that forwards is on an argument's spine (below), so a callback on its value path would then wait for its call's second pass, and a program whose callback's body had chosen its call's home would be refused.

**The literal forms** *(#1066)* hand each component the matching part of their expected type: a tuple literal, where the expectation is a tuple of its arity, component by component; a record literal, where it is a structural record type, each field the expectation names — a nominal record's definition row among them, at the record's constructor (Products §5.1) — and a `with` update's overrides the head's type at each field (Products §3.3); and a vector literal, where it is `Vector(t)`, `t` to every element. A part that is still an inference variable is handed on as what it is. A part reaches a lambda literal whole, its colours included; every other component meets its part with the part's colours replaced by fresh variables (Effects §3.4) — the types at the component's turn (the component schedule, below), the colours where the literal meets its seat. A literal form is not a node of an expression tree, as the forwarding forms are: each tuple component and record field is the root of a tree of its own, whose seat's expected type is the part handed on, and a vector literal's elements are one tree of siblings (Numeric Literals §5.1), each meeting a part outside the tower at its own turn, as a form's value paths do (#1107) — a part left open filled by the first element to meet it on the schedule, as a tuple's components fill one (the component schedule, below): a constructor application as it elaborates, the other values at the literal's close in source order, lambda literals last; the elements being a literal's components rather than a form's alternatives — except on an argument's spine, where a component read against a bare type variable of the callee's parameters is a sibling in that variable's group, and a vector literal's elements read against one join it (the argument's spine and the component schedule, below).

**An argument's spine** *(#1096)*. A call sees through exactly the forms its expected types reach inward through. An argument's **spine** is the argument and every expression it reaches through grouping, the other forwarding forms' value paths — both branches of `if`, every arm body of `match` and `try`, a block's final expression, a `try`'s body block — the components of the literal forms, a `with` update's overrides included, and the arguments of a constructor application the constructor-application bullet above qualifies; a constructor application on a spine whose shape the reading that reaches it matches — its call's, or a shapes-part constructor's own (below) — has no spines of its own, its arguments standing on the enclosing argument's. Anything else ends it: an ascription, a lambda's body, a `with` update's head, the parts of a form that are not its value — a condition, a scrutinee, a pattern, a guard, a block's earlier items — and every other call, whose arguments it reads on its own schedule (a tower member call's operands remaining, as ever, parts of the tree the call sits in, Numeric Literals §5.1). A call reads each argument's spine as part of its argument list:

- **Its lambda literals are the deferred class, at any depth.** Each waits for the call's second pass, in source order across the whole list — at a call whose callee's type supplies nothing too, the two passes running there as ever. In the first pass — its call's, or, within a constructor application whose shape the spine does not read, that constructor's own (below) — its written parameter and result types land (ruling A2), and it stands in the form around it as a function type of its own arity, built from what it writes and fresh variables, its annotations read once, its parameters taking the parameter types the form hands it, colours included (Effects §3.4); the second pass checks its body against that type. The stand-in's colour is not the lambda's: a demand, argument, or branch it meets in the first pass is held until the body closes, and checked against the colour the body gives it (Effects §2.6), so `optBang(Some(() => ()))` at `optBang(o: Option(() ->! Unit))` is refused as `runBang(() => ())` is. Where the stand-in's arity differs from the function type it meets, the mismatch is §5's arity error, reported where the form holding it meets its seat, as for a direct argument — at the lambda itself where it is a forwarding form's value path meeting a concrete expectation (the forwarding forms, below; #1107). So `g6(m, Some((v) => v + n))` at `g6<t>(x: t, p: Option((t) -> t))` is refused as `apply2(m, (v) => v + n)` is, and so is the callback as a tuple component, a vector element, a record field, or an `if` branch beside `ident`; while `apply2(m, if c then (v) => v + n else incInt)` (`incInt : (Int) -> Int`) meets at `Int`, as `apply2(m, incInt)` does, the named function being a value of the first pass.
- **Its values join the call's sibling groups.** Before any argument is checked, each argument's spine is read against the callee's parameter type as the call finds it — the type the sibling groups are keyed on — through the written shapes of its literals and constructor applications: a tuple literal against a tuple type of its arity, component by component; a record literal against a structural record type, each field the type names (a field it does not name is read against nothing); a vector literal against `Vector(t)`, every element against `t`; a constructor application of its constructor's arity against a type headed by the constructor's own, its instantiated result unified with that type there and its arguments read against its parameter types — the unification the constructor-application bullet performs, performed at the call's start, where it cannot fail and binds none of the callee's variables, the constructor's side being distinct fresh variables; and each value path of a forwarding form against the type the form was read against. A `with` update's overrides are not read against the callee's types: each is checked at the update's turn against its head's field type (Products §3.3), so its values join no group, while a lambda literal among them waits like any other. A non-lambda expression read against a bare type variable of the callee's parameters is a **sibling** in that variable's group, exactly as a whole argument there is, and the literal or constructor application holding it has the variable itself as that part's type. Any other value the reading reaches closes at its turn at the type it was read against, as an argument's tree does — the elements of one vector literal, and the value paths of one forwarding form, remaining the parts of one tree. At a parameter whose type only inference gave (Numeric Literals §5.1), the reading follows only the positions that type writes — a tuple's components, a record's fields, a constructor's arguments, a forwarding form's value paths — and a vector literal there is one value, its elements keeping the home they share; the values it reads convert nothing and choose no home, so each meets its position by unification and is refused where it stands, as a whole argument at such a parameter is: `pk((n, price))` at `pk = (y) => if c then y else (p, p)` is refused at `n`, as `pk(n, price)` at its two-parameter twin is. So at `both<a>(x: a, y: Vector(a))`, `both(price, [n])` and `both(price, if c then [n] else prices)` meet at `Dec`; at `both3<a>(y: Vector(a), z: Vector(a))` (`prices : Vector(Dec)`), `both3([n], prices)` compiles as `both3(prices, [n])` does; and at `pairUp<t>(p: (t, t))`, `pairUp((n, price))` meets at `Dec` in either component order. The groups are read once, from the callee's parameter types and the written shapes, and never revisited as the schedule solves variables: at `k<a, b>(f: (a) -> b, p: (a, b))`, `k(ident, (n, price))` keeps `n` and `price` in the groups of `a` and `b`, and is refused, as `k2(ident, n, price)` at `k2<a, b>(f: (a) -> b, x: a, y: b)` is — `ident` makes the two variables one only at its turn.
- **At a bare type variable, a literal writes its own shape** *(#1298)*. A vector literal with elements, a tuple literal, a structural record literal without a spread, or a data constructor's application, read against a bare type variable of the callee's parameters, at the argument's top or deeper on its spine, makes the variable the shape its own form writes — `Vector(β)`, `(β₁, β₂)`, `{ x: β }`, `Option(β)`, each part fresh — and the reading then continues through it as through any written shape, so its parts join the call's groups. Only a parameter whose type the text decides writes its variables (Method Syntax §3.1): a variable a local function's parameter takes from the enclosing scope (a captured untyped parameter's), and an open knot member's parameter, are inference's, and a literal there is one value; a local function generalized over its parameter's variable writes it as any declaration does. The form is text, so nothing inferred is read: `pick([n], [price])` at `pick<a>(x: a, y: a)` meets at `Dec` in either order, as `pick(n, price)` does, and so do `pickF(vecDecToInt, [n])` and `pickF2([n], vecDecToInt)` at `pickF<a>(f: (a) -> Int, y: a)` and `pickF2<a>(y: a, f: (a) -> Int)` (`vecDecToInt : (Vector(Dec)) -> Int`), the named function's written type giving the variable's element. A callback's written face lands through that shape as it lands on a bare variable (ruling A2): on the shape's open parts of the same head, so `pickF2([n], (v: Vector(Dec)) => 1)` meets at `Dec` as the named spelling does; where the heads differ it waits for the lambda's own check (#1358).
- **Where the shapes part, the literal is a value.** A literal or constructor application on a spine whose shape the reading does not match — read against another head, as a constructor of the wrong arity, as a `with` update's override (checked against its head's field type), or against nothing, the call supplying no parameter type (a callee whose type is still undetermined, a refused dot call, a lambda-literal callee's application) — is one value at its seat, a sibling where the seat is a bare type variable of the callee's parameters (an empty vector, a record with a spread, a `with` update). It is elaborated at its turn, its non-lambda parts closing within it — a literal's components as the component schedule below closes them; a constructor application as its own call, reading its own arguments' spines into its own sibling groups, the written types of the lambda literals on those spines landing in its own first pass before its groups close, so `useV([Point2({ x = n, y = price })])` at `useV<b>(v: Vector(b))` meets at `Dec` as `let p = Point2({ x = n, y = price })` does (`record Point2(a) = { x: a, y: a }`) — while every lambda literal on the spine within it, at any depth, still waits for the enclosing call's second pass.

Nothing on a spine is elaborated twice: each part is checked once, at its turn in the first pass or in the second; each group's home is chosen once, from its parts' types as a set (Numeric Literals §5.1); and nothing is tried and undone. A dot call's receiver ends its tree before the dot resolves (Method Syntax §2.2) and is on no spine, so `[m].append(n)` is refused while `Vector.append([m], n)` meets at `Int`.

**The component schedule** *(#1066)*. A tuple, record, or vector literal on no call argument's spine — at a binding's right-hand side, an ascription, a lambda's body, an assignment's right-hand side, a dot call's receiver — elaborates its components — a `with` update its overrides — as a call elaborates its arguments: non-lambda components in source order, then its lambda-literal components, read through grouping (§3.1), in source order. A tuple component or record field at a seat its expectation writes as a bare type variable closes after the first pass, alone and in source order, as a sibling group of one does, and a vector literal's non-lambda elements close there as one sibling group; a lambda literal's written parameter and result types land in the first pass, and its body is checked in the second. So a callback's body chooses no home for the components beside it (ruling A2); and, the expectation's variables reaching a literal here through a landing or a forwarding form, as the schedule has solved them, never from a signature it is read against, its components never share a home as sibling arguments do: at `f<a>(g: (Int) -> (a, a))`, `f((x) => (price, n))` is `Dec`, `price` settling `a` first, while `f((x) => (n, price))` is refused; and at `f2<t>(g: (Int) -> ((t) -> t, t))`, `f2((x) => ((v) => v * price, n))` is refused, `n` having settled `t` at `Int` before the callback's body is checked (Numeric Literals §6), while `f2((x) => ((v: Dec) => v * price, n))` compiles. A literal, constructor application, or forwarding form nested in such a literal is one non-lambda component of it, elaborated at its turn — its components join none of the enclosing groups, and a callback within it is checked within that turn — so there a callback one level down is checked before the components beside it close: `f4((x) => (Some((v) => v * price), n))` at `f4<t>(g: (Int) -> (Option((t) -> t), t))` compiles at `Dec`, where `f2`'s program is refused (the ordering pin's residue across trees). The same closing of non-lambda components serves a literal on a spine whose shape the spine does not read (above), its lambda literals, at any depth, waiting for the call instead; a literal whose shape the spine reads is never elaborated so, the spine reading it into its call's argument list.

**Landing at a lambda.** Besides the operation home above (Numeric Literals §5.1's business) and a constructor application's early unification (above), the expectation does nothing until it reaches a lambda literal — a match function included, being a lambda by desugar (Pattern Matching §6.7). There:

- If the expectation is a function type of the lambda's arity, each **unannotated** parameter takes the corresponding parameter component — and propagation adds no rigidity and removes none: a component that is an ordinary inferred type lands as one, and a component that is itself a declared variable (the seat's own rigid `a`; a constraint member's substituted subject) arrives as the rigid variable it already is. Rigidity remains the written contract's business (§4.1); propagation only carries it. The expectation's result component becomes the body's expected type, forwarded per the rules above. Components that are still undetermined variables land as what they are; landing is unification, not resolution.
- An **annotated** parameter keeps its annotation as the contract (§4.1, unchanged) and unifies with the expected component. A failure here is the seat's ordinary mismatch — the same unification the seat's final check would have failed — reported in the seat's own diagnostic family.
- If the expectation is **not** a function type of the lambda's arity — wrong arity, a non-function type, a type still undetermined at the seat — propagation **declines silently**: the lambda synthesizes as before, and whatever is wrong surfaces as the seat's existing diagnostic (the §5 arity error, the ordinary mismatch). Silent means silent: no diagnostic names propagation, in either outcome.

**The ordering pin — the schedule is the semantics.** Propagation performs early exactly the unifications the seat's final check performs anyway; that final check remains the typing authority, and propagation never invents types and never reports errors of its own. What it rides is a **normative elaboration schedule**: term bindings top-down (§7.2 — in blocks as at module level), an application's callee first *unless the callee is a lambda literal*, a constructor application's result unified with its expectation, then non-lambda arguments in source order, then lambda-literal arguments in source order — each argument's spine read into the list, its lambda literals among the second pass and its values read against the callee's bare type variables among the groups (#1096) — then a lambda-literal callee; a literal on no spine, its components as arguments, non-lambda components first — a literal or constructor application on a spine whose shape the spine does not read, its non-lambda components so (a constructor's as its own call's), and its lambda literals in its call's second pass; operands left to right. The schedule is a checking order, not an evaluation order — runtime evaluation is the rewritten form's source order (for a bare pipe stage that differs from the pipe's written order, Operators §8's recorded footnote), and the schedule reorders no effect. Elaboration order is observable through the judgments that read the substitution mid-schedule: **contextual widening** (Numeric Literals §5.1), whose homes read the substitution as the schedule built it — once per expression tree, when its last part is in — and an iterable's **adaptation** (Collections Part 5 §3.4), which reads only a seat whose own type is headed by `Seq`, never a callee's type variable another argument solved. Widening reads only types the text decides, the value's and the seat's: a type only inference gave converts nothing and chooses no home (Numeric Literals §5.1, #1195). So two programs differing only in the order of sibling expressions that share an undetermined variable differ, through a number, only in which of them types the variable first — `useInt(p)` then `useBig(p)` is refused in either order, at whichever line meets `p` second. An adaptation reads only a seat whose own type is headed by `Seq` (Collections Part 5 §3.4), so no order decides one either. Within one expression tree the order of the parts never decides the home: it is chosen from their types as a set, whatever their written order (#1033, #1062). What a part received at its own turn — a sibling argument's parameter the schedule had solved, the expectation a dot call's receiver was handed (Method Syntax §2.2) — is this pin's residue within the tree; trees closing at one moment close in source order, and across trees the residue stands. That trade is F#'s — type-directed conversions defined against a fixed known-type checking order — made smaller: no type only inference gave converts, and a lambda literal's position **relative to its non-lambda siblings** is never observable (the deferred class elaborates after the first pass from any position, at any depth of its argument's spine), which no source-order schedule can say; among lambda literals, pass-2 source order is semantics, the same residue as the first pass's. Three consequences are normative:

- **Propagation is an ordering device, not a judgment.** A program's types are those its seats' unifications impose; the schedule fixes only when they are imposed. No diagnostic names propagation, in any outcome.
- **The written face wins.** A written contract is never silently narrowed. A row tail written open stays open (`export let m(): { ...a } -> { ...a } = (r) => { ...r }` faces the annotation it writes — §4.1's rigidity contract, kept); arithmetic under a written concrete numeric type runs *at* that type (Numeric Literals §5.1's expected-type lift — the same principle at the operation level). Where the schedule does not reach, a named tail stays open all the same, because it is declared (§4.1, Products §4): a lambda in a call's argument, its parameter inferred, takes the written tail where its record meets it, and a body that would close the tail is refused.
- **One boundary at a tree's seat, none elsewhere.** A propagated expectation that is concrete when an expression tree closes — at the tree's seat, where the text decides the seat's type (Numeric Literals §5.1, #1195), and handed through its forwarding forms — is the tree's home, every value the text decides widening in (Numeric Literals §5.1's expression home, #1062; the lift is its written-face case, at every spelling of a tower member call, #808). Everywhere else an expectation is not an annotation: it establishes no value-widening target of its own and neither adds nor removes a defaulting decision — a variable propagation resolves is resolved to exactly what the seat's final unification would have imposed, so Numeric Literals §4 sees the same residue either way. The landing pair, deliberate: `let g: (Int) -> Float = x => x + x` compiles — the body's addition runs at `Float`, the written return type being the arithmetic's home — and `let g = (x: Int): Float => x + x` compiles identically, both emitting the JavaScript the `Int` addition would emit (`Float` erases to the same representation; Numeric Literals §5.2).

Pattern Matching §6.1 reads a `match`'s scrutinee from the program's text, not from the schedule *(#1200)*: propagation hands a match function's parameter its type wherever a seat supplies one, and arms that test can read that parameter's head where Method Syntax §3.1 decides it — under a written type, in a named function's call, applied where it is written (the pipe seat) — or where a pattern names it. Arms that test nothing need no head. A seat that supplies a type the text does not decide — a call through a function's result, below — types the parameter and leaves arms that test refused, in every order of the lines.

**Conformance obligations** (the pins the suite owes; Pattern Matching §6.7's desugar-equality pins continue to hold, both spellings now succeeding together where a seat supplies):

- Each supplying seat accepts the guard-only numeric match function: the annotated `let` (`let sign: (Int) -> String = match …`), the argument seat subject-first (`Seq.map(xs, match …)`), the argument seat **callback-first** (`f(match …, xs)` at `f : ((a) -> b, Vector(a)) -> …` — the first pass resolves the instantiation from `xs`, the second hands the arms `Int`), the **dot call at a head-known receiver** (`xs.map(match …)` — Method Syntax §2.2's resolve-before-arguments order), the **pipe** (`total |> match …` at a determined `total` — in **both** §6.7 spellings), the ascription, the constraint member body.
- Each forwarding form conducts: `if` branches, the `try` body block, `match`/`try` arm bodies, block-final, grouping — and joins as one: `let a: Int = match c with` followed by arms `n` and `m` (`n : Int`, `m : Nat`) accepts exactly as `if c then n else m` does, in either arm order (#824, #1062).
- An expectation outside the tower that leaves nothing to fill in meets each value path at its own turn (#1107; `o1, o2 : Option(Int)`, `od : Option(Dec)`, `f : Float`): `let r: Option(Dec) = if c then o1 else od` and its branch-swapped mirror are each refused once, at `o1`, "type mismatch: expected Dec, found Int" — and so are the pair as `match` arms, as a `try` body and its catch arm, nested one `if` inside another, and as a block's final expression — while `if c then o1 else o2` is refused once, at `o1`, labelled at `o2`, and a `match` with several refused arms likewise; `if c then Some(price) else wrap(n)` and its mirror draw Numeric Literals §6's function-result report at `wrap(n)`, as does each of a `match`'s arms `wrap(n)` and `wrap(m)`; `let r: String = if c then n + 1 else "x"` and its mirror are refused at `n + 1`, the gated operation a value of its path; a vector literal's elements alike, lambda literals among them — `[o1, od]` and `[od, o1]` at `Vector(Option(Dec))` each refused once, at `o1`, as are `[(x) => o1, (x) => od]` and its mirror at `Vector((Int) -> Option(Dec))`, at `(x) => o1`, `[o1, od, o2]` once, at `o1`, labelled at `o2`, `[if c then o1 else od]` at `o1`, and `[wrap(n), od]` with the function-result report; and the colours meet where they met: `let p: Option(() -> Unit) = if c then Some(impure) else None` is refused at the annotation, as `Some(impure)` alone is, a path refused for its type says nothing more of its colour (`if c then impureI else pureD` at `(Int) -> Option(Dec)`, `impureI` performing an effect and returning `Option(Int)`, refused once, at `impureI`, in either order); a declared variable counts as written — `let gk<a>(o: Option(a)): Option(a) = if c then o1 else o` and its mirror are refused at `o1` — while a part left open keeps the join: `let r: Option(_) = if c then o1 else od`, `takeA(if c then o1 else od)` at `takeA<a>(x: Option(a))`, and each mirror are refused once, at the `if`, and the same as `match` arms at the later arm, as is `let r: Option(_) = if c then Some(price) else o1`, the constructor having filled the hole; a vector literal's elements fill it in turn — `[o1, od]` at `Vector(Option(_))` refused once, at `od`, and `[o1, od, od2]` once, at `od`, labelled at `od2`.
- Each literal form conducts (#1066; `n : Int`, `price : Dec`), each at `Dec`: `let a: (Dec, Dec) = (n, 0.5)`, `let a: { x: Dec } = { x = n }`, `Point({ x = n, y = price })` and `{ p with x = n }` at `record Point = { x: Dec, y: Dec }`, `let a: Vector(Dec) = [n, 0.5]` and `[n]`, and nested, `let a: Vector((Dec, Dec)) = [(n, 1), (2, price)]`; and a match function as a **tuple component** of an annotated binding lands — `let p: ((Int) -> String, Int) = (match …, 1)` compiles.
- A constructor application's own expected type reaches its arguments (#1066): `let a: Option(Dec) = Some(n)`, `let a: Result(Dec) = Ok(n)`, `let a: Option(Dec) = Some(n * 1.5)` with its multiplication at `Dec`, `let a: Option(Dec) = if c then Some(n) else None`, and `let w: Wrapper(Dec) = Wrapper({ value = n })` at `record Wrapper(a) = { value: a }` compile; `let a: Option(Dec) = wrap(n)` at `wrap<a>(x: a): Option(a)` is refused with Numeric Literals §6's function-result report, and `wrap((n: Dec))` compiles; `let a: Result(Dec) = Some(n)` draws the ordinary mismatch, with no propagation artifact. Its colours (Effects §3.4): `let h: Option((() ->! Unit) ->! Unit) = Some((f) => f!())` compiles, the callback landing `f` at the written `() ->! Unit`, as do the same callback held in a record constructor's field and in a tuple or vector a constructor holds; while `let p: Option(() -> Unit) = Some(impure)` (`impure` performing an effect) is refused at the annotation, as `let o = Some(impure)` then `let p: Option(() -> Unit) = o` is, and a type refused where the colours are held back is reported with the colours written (`optBang(Some(Some(() => ())))` names `() ->! Unit`).
- The argument's spine (#1096; `prices : Vector(Dec)`, `ints : Vector(Int)`, `incInt : (Int) -> Int`): each nested callback refused once with Numeric Literals §6's settled-callback report, as `apply2(m, (v) => v + n)` is — `g5(m, ((v) => v + n, 1))` at `g5<t>(x: t, p: ((t) -> t, Int))` and its argument-swapped mirror, `g6(m, Some((v) => v + n))`, `g7(m, [(v) => v + n])` at `Vector((t) -> t)`, `g9(m, { f = (v) => v + n })` at `{ f: (t) -> t }`, `g10(m, [(1, (v) => v + n)])` at `Vector((Int, (t) -> t))`, `apply2(m, if c then (v) => v + n else ident)`, and the callback as a `match` arm body and as a block's final expression — while each spelled `(v: Int) =>` is accepted at `Int`, as are `apply2(m, if c then (v) => v + n else incInt)` and `apply2(m, ((v: Int) => v + n))`; `g(((v) => v * price, n))` at `g<t>(p: ((t) -> t, t))` refused with the report naming the call and `n`, and `g(((v: Dec) => v * price, n))` accepted; a match function as a tuple component at a callback-first signature, `cbFirst((match …, 1), ints)` at `cbFirst<a>(p: ((a) -> String, Int), xs: Vector(a))`, accepted, its arms reading `Int`; the siblings on a spine, each at `Dec` — `both(price, [n])`, `bothR([0.5], price)` at `bothR<a>(y: Vector(a), x: a)`, its literal promoted, `both3(prices, [n])` and `both3([n], prices)`, `pairUp((n, price))` and `pairUp((price, n))`, `bothO(price, Some(n))` at `bothO<a>(x: a, o: Option(a))`, `bothW(price, Wrapper({ value = n }))` at `bothW<a>(x: a, w: Wrapper(a))`, and `both(price, if c then [n] else prices)`; the groups read before the first argument, `k(ident, (n, price))` refused as `k2(ident, n, price)` is; the shapes parting, `pick([n], [price])` refused; a `with` update's override joining no group; and the receiver on no spine, `[m].append(n)` refused while `Vector.append([m], n)` is accepted at `Int`; a `with` update's lambda override waiting — `gw(m, { rf with f = (v) => v + n })` at `gw<t>(x: t, r: { f: (t) -> t })` (`rf = { f = (q) => q }`) refused; the shapes-part residue pair, `pickF(vecDecToInt, [n])` accepted and `pickF2([n], vecDecToInt)` refused; a callback whose call a value checked at its turn had settled, `apply2(m, if c then (v) => v + n else natF)` (`natF : (Nat) -> Nat`), drawing the ordinary mismatch, not the settled-callback report; the stand-in's colour, `optBang(Some(() => ()))` refused as `runBang(() => ())` is; a nested stand-in of the wrong arity, `g6(m, Some((v, w) => v + w))`, reported as §5's arity error, as the direct argument is; and a constructor whose shape the spine does not read grouping its own literal's fields — `useV([Point2({ x = n, y = price })])`, `pickP(Point2({ x = n, y = price }), p0)` at `pickP<a>(x: a, y: a)` (`p0 : Point2(Dec)`), and `let outer(h) = h(Point2({ x = n, y = price }))` each at `Dec`, as `let p = Point2({ x = n, y = price })` is; and a waiting lambda's written face landing in such a constructor's own first pass — `pickP2(Holder2((v: Int) => v + n, m), h0)` at `pickP2<a>(x: a, y: a)` (`union Holder2(a) = Holder2((a) -> a, a)`, `h0 : Holder2(Int)`) accepted at `Int`, as `let h = Holder2((v: Int) => v + n, m)` is.
- The component schedule, on no spine: `f2((x) => ((v) => v * price, n))` refused once with Numeric Literals §6's settled-callback report naming the tuple, and `f2((x) => ((v: Dec) => v * price, n))` accepted, at `f2<t>(g: (Int) -> ((t) -> t, t))`; `f((x) => (price, n))` at `Dec` and `f((x) => (n, price))` refused, at `f<a>(g: (Int) -> (a, a))`; the residue one level down, `f4((x) => (Some((v) => v * price), n))` accepted at `Dec`; and a tuple literal of the wrong arity at a tuple expectation reported as the arity mismatch it is (Products §2.1).
- Decline paths: arity mismatch at a supplied seat yields §5's ordinary arity error with no propagation artifact; a dot call whose subject's type the program's text does not decide (a bare parameter: `(v) => v.map(match …)`) declines — the dot is refused (Method Syntax §3.5), no callee supplies anything, the arguments synthesize, and the match function's own refusal would be the dot's echo, so it is not reported; a pipe whose piped value's type is itself still undetermined (`(v) => v |> match …`) decides nothing, so arms that test something are refused by Pattern Matching §6.1 and arms that test nothing compile.
- Schedule pins, both directions each, all at **generic** callees so no expectation lands and the schedule alone decides. Fixtures throughout: `one : Int`, `half : Float`, `useFloat : (Float) -> Float`, `useNat : (Nat) -> Nat`. The schedule decides which part types an untyped `p` first, so the observable is the **scheme**; it decides no verdict through a number, a type only inference gave converting nothing and choosing no home (Numeric Literals §5.1, #1195), so each pair's two orders draw the **same verdict**, and each refusal names `p`'s written type, with which both orders compile. The **deferred-lambda pair** — `let outer(p) = f(x => useFloat(p), p + one)` at `f : ((a) -> b, c) -> …` and its argument-swapped mirror behave **identically**, whichever argument is written first: the first pass types `p + one` at `Int`, both spell `outer : (Int) -> …`, both are refused at `useFloat(p)`, and both compile as `outer(p: Int)`; the `useNat` variant rejects at the lambda in both orders alike — a lambda's position relative to non-lambda siblings is unobservable; so do the same callbacks as tuple components, `let outer(p) = f5((x => useFloat(p), 1), p + one)` at `f5 : (((a) -> b, Int), c) -> …` and its mirror, at any depth of the spine. The **callee-position flavours** agree the same way: `(p + one) |> (x => useFloat(p))` and `(show(p + one)) |> match` with an arm body reading `useFloat(p)` type `p` at `Int` and are refused there (their `useNat` variants reject) — arguments elaborate first. The **non-lambda sibling pair**: at `g : (a, b) -> …`, `g(useNat(p), p + half)` and the swapped `g(p + half, useNat(p))` are both refused with `p : Nat` — `p + half` is a tree at its variable's seat (`b`'s, or `a`'s once swapped) that closes after the pass's last argument, when `useNat(p)` has typed `p`, and the addition meets that `Nat` exactly (#1062, #1195) — and both compile as `outer(p: Nat)`; the `useFloat`-only spelling `g(p + half, p + one)` / swapped is refused in **both** orders, with `p : Float` and `p : Int` schemes respectively: its two trees close at one moment, in source order, the first to close types `p`, and the second meets that type exactly. The **lambda sibling pair** pins pass 2 the same way: at `f : ((a) -> b, (c) -> d) -> …`, `f(x => useNat(p), y => p + one)` is refused at `p + one` with `p : Nat`, and its lambda-swapped mirror at `useNat(p)` with `p : Int` — source order within each pass types `p`, and decides nothing more. A bare unannotated binding — `let f = match` with its arms on the following lines — has no seat: guard-only arms test nothing and compile, generic; a bare integer arm makes its parameter an `Int` where it is made; and arms that test without naming the head (a constructor only the door resolves) are refused (Pattern Matching §6.1).
- The written-face lift's landing pair: `let g: (Int) -> Float = x => x + x` compiles, its body's addition running at `Float` and emitting what the `Int` addition would; `let g = (x: Int): Float => x + x` compiles identically (Numeric Literals §5.1's lift, both faces written; §5.1's own conformance pins cover the lift's observable cases).
- Sequence seats (Collections Part 5 §3.4–§3.5; `words : Vector(String)`, `moreWords : Set(String)`): each channel adapts — `let o: Option(Seq(String)) = Some(words)`, `let p: (Seq(String), Int) = (words, 1)`, `usePair((words, 1))`, a record field, a vector literal's elements, a `with` override, a late-resolved dot call's argument, a constraint member's body — while an existing `Option(Vector(String))` at `Option(Seq(String))` and `var s: Seq(String) = words` are refused; `Seq.length(if c then words else moreWords)` adapts in either branch order, and `Vector(Int)` against `Set(String)` is refused at the `if`; an argument's own turn at a `Seq` parameter — after `sumInts(v)`, `Seq.map(v, match …)` and `Seq.fold(v, 0.5, …)` type as they would with `v : Seq(Int)` — and the numeric wait kept, `g(p, x => useInt(p))` widening `p` into `Float`.
- Pipe stability: a literal-heavy pipe match (`someNat |> match` with constructor or literal patterns) keeps compiling argument-first, at the same types — the patterns fixed the type before and fix it still.
- Schedule-stability spot-checks: representative programs outside the schedule pins' race class keep their inferred schemes verbatim across the order migration.

---

## 5. Application and arity

```
f() -- call with zero arguments
f(x) -- one argument
f(x, y) -- two arguments
```

- Parentheses at the call site are **required**. There is no juxtaposition application.
- **Arity mismatch is a compile-time error**, reported directly: "`f` expects 2 arguments, got 1." Unification of function types checks arity first, then unifies parameters pointwise.
- **No partial application.** Wrap in a lambda: `y => f(1, y)`.
- **No placeholder shorthand** (`f(_, 2)` etc.). None; the completed FFI did not reopen this, and no other pressure has.
- **No splatting / no tuple application.** Given `let t = (3, 7)`, the call `plus(t)` is an arity error (one argument supplied, two expected). Parameter lists *resemble* tuples but are not tuple values; there is no implicit conversion in either direction. Someone holding a tuple destructures it: `let (x, y) = t` then `plus(x, y)` (Pattern Matching §6.3).
- **No optional, default, or named parameters** in pure Hexagon functions. The extern boundary's handling of optional slots and `Nullable(a)` is FFI-owned (ffi.md; `Nullable` is FFI Part 2); optional/default parameters, rest/variadics, and overloads at the boundary are recorded post-v1 FFI deferrals (ffi.md §9.2 — FFI Part 4 §11, Part 6 §8). Nothing there leaks into pure Hexagon function semantics.

### 5.1 Displayed function types

Compiler-facing type displays — hovers, diagnostics, inferred-type views, and documentation signatures — use right-associative arrow notation with a zero/one/many parameter distinction:

```text
read    : () -> String
greet   : String -> String
combine : (String, String) -> String
apply   : (String -> String) -> String
```

- A zero-parameter function uses `()` as its domain.
- A one-parameter function uses the parameter type directly: `A -> B`, never `(A) -> B`. There is no one-item tuple or one-item parameter-list type. A parameter shown under its name is parenthesized, as below.
- When that one parameter is itself a tuple, its tuple parentheses are grouped once
  more so arity remains visible: `((A, B)) -> C`. Without the outer grouping,
  `(A, B) -> C` is the distinct type of a two-parameter function.
- A function with two or more parameters uses a parenthesized, comma-separated parameter list: `(A, B) -> C`.
- `->` associates to the right. Parentheses around a function type are therefore grouping, as in `(A -> B) -> C`; they are not retained merely because a function has one parameter.
- *(#355; respelled #405; #1144.)* **Every arrow carries its two colours**, and the display renders the nine arrows: `->` pure and cannot fail, `->^` may fail, `->~` impure and cannot fail, `->!` impure and may fail (on a callback's own arrow, what the parameter accepts; elsewhere the constants), and the five following arrows, which name the colours only as effectful as what the signature is handed (`>->` both) and then a colour the function does on its own account (Effects §2, the owner of the readings). The nine are one arrow under the same zero/one/many grammar, differing only in the colours they spell:

  ```text
  fold            : (Seq(a), b, (b, a) ->! b) >-> b
  withTransaction : (String ->! String) ->! String
  Stream.next     : Stream(a) ->! Option(a)
  decodeUser      : JsValue ->^ User
  ```

  All nine arrows associate and group identically; a display never omits a colour, since silence is the strong claim (Effects §1). The same arrows are legal in source annotation positions under the same grammar, subject to Effects §2.2.1 — a following arrow needs, on each colour it passes through, a callback of its own signature with that colour, handed by the time the arrow runs, and a local position never borrows one. A display writes only what the grammar writes: a finished face depends on all of its callbacks or none, on each colour, so a displayed following arrow is exact, and a colour captured from an enclosing function passes through in the display with its owner named beside it — Effects §10 owns the rule.
- *(#410.)* **A constrained scheme displays its constraints source-shaped**: §4.2's binder bracket, prefixing the type, set off by one space.

  ```text
  parse   : <a: Show> Int -> a
  bump    : <a: (Num, Show)> a -> a
  both    : <a: Show, b: Show> (a, b) -> String
  ```

  Grouping uses §4.2's conjunction form, so one variable's several constraints share one entry. Entries follow the display's variable-letter order — the order the variables occur in the type, which is where the letters come from — and conjuncts within an entry order **alphabetically by constraint name**, matching the evidence suffix's second key (FFI Part 9 §6.2). The order constraints happened to be accumulated in is visible in neither face, and the written conjunction order is invisible here too; the suffix reads it in exactly one case — a same-named pair of distinct declarations (Constraints §5.1.1), whose alphabetical tie resolves positionally (FFI Part 9 §6.2) — and the display loses nothing by not tracking it, two same-spelled conjuncts rendering alike.

  **A binder list the compiler generates for a function or a `fun` block head (§7.3) renders its conjuncts the same way** — a fixit's `write <a: (…)>` (§10's row; Modules §10's), Modules §4.1.1's advised list; a rewritten head keeps the reader's entry order, the declared type-parameter list being the suffix's ordinal (FFI Part 9 §6.2) — with one step before the ordering: redundant bases are removed first (a generated list never names a constraint beside one that already provides it — `Signed` provides `Num`), the elimination-then-ordering FFI Part 9 §7.2 already performs for the evidence suffix. The key is the constraint's declared name, a qualified spelling sorting among its name's letter (`Lib.Heft` among the `H`s). A same-named pair of distinct declarations (Constraints §5.1.1) compares equal under that key, and the tie is settled by where the pair's order is written: at a fixit rewriting a binder the reader wrote, the written entries hold their relative order and the new demands follow them — FFI Part 9 §6.2's positional tie, by the written order of the declared conjunction, since reordering a written same-named conjunction is an ABI event (FFI Part 9 §11) — and where the pair's order is not written — the list first written by the fixit — the pair takes Modules §4.1.1's order, the implementation's own and stable. All of this is independent of the order the constraints were accumulated in and of the order their own failure reports stand in: a literal pattern's demand and `x == 0`'s both suggest `<a: (Eq, Num)>`, and `<a: (Eq, Signed)>` where `Signed` is required, and the failure reports themselves, with their positions, are untouched by the rendering. The other constraint-bearing heads are not reached — a `derives` clause (the derivation fixit is base-complete by its own rule, Constraints §8), a constraint's base list, an `honor` header (Constraints §8's subject and header rows; the other block heads of Lexer & Layout §2.1's inventory): there a written list's order is the reader's, and a base list's is ABI-relevant (Constraints §6.2). A refusal that adds constraints to either list keeps the written entries where they are, dropping one that another entry entails, and appends the new ones alphabetically (Constraints §8).

  The display is a **canonical** face, so it shows the head's binder order no more than it shows the accumulation order: `<b: Show, a: Show>(x: a, y: b)` and `<a: Show, b: Show>(x: b, y: a)` both display `<a: Show, b: Show> (a, b) -> String`, as does the binder-less spelling (§4.2.1). Across variables it therefore does not track the suffix, whose ordinal is a **declared** position (Part 9 §6.2, §6.2.1) — the two faces answer different questions, and coincide exactly when a head is spelled in the order its variables occur in the type. Nothing depends on the coincidence: the ABI is read off the declaration, never off a display.

  Unconstrained variables are unmentioned (bare `<a>` is never canonical, §4.2), and a constraint-free scheme shows no bracket. In source the bracket glues to what follows, because what follows is the parameter list it binds into; a display has no parameter list — the bracket is a quantifier prefix on a complete type — and the space is what marks the difference. The honor head exhibits both spellings in one line: `honor<a: Show> Show<Vector(a)>`. The bracketed face *as a whole* is machine-written notation, since an annotation cannot carry a binder list (§4.2's position restriction), under a display-only licence (Effects §10): a display marks what the grammar cannot express. Every *piece* of it is nonetheless a verbatim source spelling, and the bracket pastes onto a declaration head unchanged.
- **Hover and signature help name the parameters a declaration writes.** Those two displays describe one declaration, beside its documentation, so they show its face with each parameter under the name the declaration's text gives it:

  ```text
  map     : (values: Vector(a), transform: a ->! b) >-> Vector(b)
  twice   : (n: Int) -> Int
  Rect    : (w: Int, h: Int) -> Shape
  pair    : ((Int, Int), c: Int) -> Int
  ```

  A named parameter list is always parenthesized, a sole parameter's included, because `n: Int -> Int` would read as a name for the whole arrow. The names come from a `let` or `fun` header, a `let` or `var` bound to a lambda literal, an `extern fun`, a constraint member, and a named constructor or exception slot. A parameter written as a pattern has no name, and shows its type alone beside its named siblings. Anything else shows its type alone, because a function type carries no names and nothing in its text writes one: a name bound to another function (`let g = f`), a parameter or field that holds a function, a value a call returned, the type of a selected expression.

  The names are the declaration's, not the type's. The type grammar writes none, so the named line is not a type an annotation can carry; without its names it is the face. Every other display shows the face alone: diagnostics, inlay hints, completion detail, inferred-type views, and every machine-written annotation and rewrite. *Rejected:* admitting parameter names in function types so that the named line stays writable, a language change bought for a display; and the face bare with its names on a line of their own, which leaves the reader matching names to parameters by position.
- This notation describes Hexagon types. TypeScript declaration output separately follows TypeScript grammar and therefore retains `(name: A) => B`; the colour crosses as a generated documentation line carrying the Hexagon face (Effects §10).

The internal representation remains genuinely n-ary: `TFun([], R)`, `TFun([A], R)`, and `TFun([A, B], R)`. This display rule does not encode unary functions as a special semantic form.

### 5.2 The SML reading (rejected — do not re-litigate)

The natural wrong answer, reached independently by readers who know ML: *"a
function is a machine from input to output, so it cannot take nothing; a
nullary function must take `unit`."* F# and OCaml do spell nullary as
`unit -> T`, because ML has no true zero-ary functions. **Hexagon departed
deliberately, and the departure is load-bearing** — it is what buys n-ary
JS-native emission.

The two are distinct types with distinct calling conventions, visible in the
emitted JavaScript:

```
let thunk: () -> Int = () => 5 -- emits `() => 5`; called `thunk()`
-- emits `value => 5`; called `taking(())`, i.e. `taking(undefined)`
let taking: Unit -> Int = value => 5
```

So the model is a legitimate way to *teach* the surface syntax — `()` for the
nullary case, no 1-tuples, tuple-shaped parameter lists (§1) — and Primitive
Types §9's remarks about `()` are consistent with it. It must not be encoded:
function types are n-ary, calls are checked by arity, and no unit value is
passed to `f()`. §5.3 states the law and the diagnostics that enforce it.

Blessing an equivalence between the two is **rejected**: it would require
hidden adapters wherever one flows into the other, breaching §5's
arity-checked-first rule, the readable-JS goal, and FFI Part 6's identity
calling convention — and it would be an implicit conversion between distinct
types outside the language's closed list of specified conversions (§4).

Making the empty domain a type of its own was considered and **deferred
post-v1**. The unary reading is not a bolt-on: it is the keystone of a
different design, in which every function takes exactly one thing and `unit`
is the type invented so that "nothing" can be one. Buying its abstraction —
`a -> b` ranging over thunks too — means buying its calling convention, which
§1 declines. The form worth exploring instead is **polymorphism over parameter
lists**, one feature serving both arity abstraction and the FFI variadics
recorded as a post-v1 deferral (ffi.md §9.2); a pseudo-type for the zero case
alone would be all of that machinery for the least valuable point on the curve.
Revisit bar: demonstrated demand for generic thunk-accepting combinators, or
FFI variadics landing — whichever comes first. Until then the seam is crossed
by the eta-wrap (§5.3).

### 5.3 Nullary functions and `Unit`

- `() => body` is a **zero-parameter function**. No argument (unit or otherwise) is passed; emitted JS takes no parameters.
- **A thunk's type is written `() -> T`, never `Unit -> T`.** The two are
  different types: `() -> T` takes no argument, `Unit -> T` takes one argument
  whose type happens to be `Unit`. Writing `Unit` in parameter position is legal
  but never canonical (`canonical-formatting-and-naming.md` S10).
- `Unit` appears in this spec only as a **return type** for effect-only functions: `let log(msg: String): Unit = ...`. Its literal `()`, JS representation (`undefined`), and constraint memberships are fixed in Primitive Types §9. A `Unit`-typed *parameter* is not written by hand; it arises from instantiating a generic at `Unit`.
- **Generics cannot abstract over arity.** A type variable ranges over types, and
  a zero-ary domain is not a type, so `a -> b` never unifies with `() -> b`. A
  thunk therefore cannot be passed where `a -> b` is expected; the bridge is an
  eta-wrap that gives the callee its one argument:

  ```
  let apply(transform: a -> b, value: a): b = transform(value)
  let five(): Int = 5
  let result = apply(_ => five(), ()) -- not `apply(five, ())`
  ```

  This seam is narrow — it appears only where a thunk meets a fully generic
  function slot — but it is a real cost of n-ary functions and is stated rather
  than left to be discovered.
- The parser must keep `()` (unit literal / nullary call syntax) unambiguous against grouping parens; coordinate with the Products spec rather than special-casing.

### 5.4 Parameter order convention

Because the pipe operator inserts its left operand as the **first argument** of the call on its right (Operators §8), the standard library and idiomatic user code put the "subject" — the value being operated on — **first**: `map(xs, f)`, not `map(f, xs)`. This spec records the convention; Operators §8 makes it normative for the prelude and stdlib, and Method Syntax §4.2 additionally makes subject-first determine dot-callability.

---

## 6. `let` is non-recursive

Inside the RHS of `let x = ...`, any reference to `x` — at any nesting depth, **including inside lambdas** — is a compile error:

> `x` is not in scope in its own `let` definition; `let` is non-recursive — use `fun`

**One right-hand side takes other advice.** Where the RHS is a call that resolves to `Function.memoize` or `Function.memoizeRecursive` (a pipe stage included), "use `fun`" would lead to a memo table rebuilt on every call, so the advice is the open-recursion rewrite instead (`memoization.md` §6). At `memoize`, it repeats the lambda's own parameters, as written, after a new first parameter:

> `fib` is not in scope in its own `let` definition; to memoise a function that calls itself, take it as a parameter: `let fib = Function.memoizeRecursive((self, n: Int) => …)`, calling `self` where the lambda calls `fib`.

At `memoizeRecursive`, the advice names the lambda's own first parameter, or, where that parameter is `_` or a pattern, says to name it. The choice reads the RHS's text and the name resolution of its head, never a type.

Implementation: a **pending-binder stack** in the name resolver. The binder name is pushed while its RHS is resolved and added to the environment only afterward; a lookup that hits the pending stack produces the targeted diagnostic above rather than a generic "unbound name." (`var` reuses the same mechanism and diagnostic family — Statements §6.1.)

Consequences:

- `let` permits no shadowing games via self-reference; the name simply does not exist yet — for *reference*. Against *rebinding* it is reserved: a sequential binder in the RHS may not claim the pending name (`let y = ...` whose block opens `let y = 5` is an error — Statements §5.1), while head binders may as ever (Statements §5.1 rule 2).
- Recursion, including through a lambda (`let f = n => ... f(n-1) ...`), is impossible with `let` by design. This is what `fun` is for.

---

## 7. `fun`: recursive, blocked, header-only

### 7.1 `fun` is header-only *(#700)*

A `fun` defines its members in **header syntax only**: `name(params)` with optional annotations, `=`, body — fused (`fun f(n) = body`) or as a member of a block (§7.3). There is no `fun name =` production; every former RHS spelling is a parse error with a mechanical rewrite:

```
fun f(n) = body -- allowed (the one form)
fun f = (n) => body -- ERROR; write: fun f(n) = body
fun size = match ... -- ERROR; write: fun size(shape) = match shape with ...
fun x = 5 -- ERROR; not a function definition — use let
fun fib = memoize(...) -- ERROR (see §7.5)
```

Rationale, unchanged in substance: a block's members are all bound before any member's body can run (§7.3 — mutual visibility requires it), which is only sound if creating each member requires **zero evaluation**. The old rule asked whether a written RHS was a lambda literal; the header form has the property **by construction** — it can only denote a lambda — so the check is now the grammar itself. (SML's precedent: `fun` is clausal-only; the lambda-RHS spelling belongs to `let`, which keeps it, along with the match function — the special-purpose keyword is the one that always shows its header.)

The match-function rewrite names the parameter and the scrutinee. Match functions remain legal at every *expression* seat — a `let` RHS, a call argument, a pipe stage, an ascription — where §4.3's supplying seats hand them their parameter type; the retirement touches only the `fun` seat (Pattern Matching §6.7).

### 7.2 Declarations are read top-down

Every term binding — `let`, `var`, `fun`, and a module alias in term position (Modules §3) alike — is usable only **after** its declaration. There is no hoisting: dependencies sit above their dependents, and a file reads in the order it evaluates. The exceptions are knots, which are declared: the inside of a `fun` block (§7.3), whose members see each other, and the inside of an honor or honor group, whose instances do (Constraints §4.8).

The law is uniform across module top level and inner blocks, and it governs every kind of reference — a bare name, and equally a dot call, which is a reference to the operation it dispatches to (Method Syntax §4.4). It also governs every term-namespace name a type-namespace declaration binds — a union's or record's **constructors**, an `exception`'s constructor, a `constraint`'s **members** — in **value position**: `Box({ value = 1 })` above `record Box` is the same declared-later error as any other. A *type-position* reference (`b: Box`) is free, per the declarations' own order-insensitivity (Declarations Preamble §7.2). A **pattern-position** constructor (`Red =>`, a `catch` arm's exception) obeys the top-down law like a value-position one: a `match` sits below the union it inspects, and one rule covers every term-namespace mention that is not a type. An instance is read by this law too: every use of it — a member call at a known type in any spelling, an operator, interpolation, a `for` head, evidence handed to generic code, a base obligation, a derived instance's components — stands below its honor, and an instance member body is an ordinary reference site (Constraints §4.8).

```
-- ERROR: `twice` is declared later in this block; declarations are read top-down — move its
-- declaration above this use
let use: Int = twice(3)
let twice(n: Int): Int = n * 2

let twice(n: Int): Int = n * 2
let use: Int = twice(3) -- fine
```

Consequences:

- **The emitted JavaScript can never trip a temporal-dead-zone error.** The guarantee has two legs. Term bindings and value-position constructor and member references are safe by enforced source order — the ordering the compiler enforces is the ordering the emitted module evaluates, with no capture analysis and no transitive initialization checks. Evidence — instance dictionaries and factories — is safe by the same enforced order, every use standing below its honor (Constraints §4.8), and by emission position besides: constructing it evaluates nothing, and it is emitted before all term bindings (Constraints §6.3).
- Type-namespace declarations are untouched: `record`, `union`, `type`, `constraint`, and `exception` remain order-insensitive among themselves per Declarations Preamble §7.2, and an `honor` may mention types and constraints declared anywhere. What obeys this section is the *value-position use* of the term names they bind, and every use of an instance, per the paragraph above.
- A reference to a name that is declared *later in the same block* is not a bare "unknown name": the resolver knows where the declaration sits and says so (§10).

### 7.3 Mutual recursion: the `fun` block *(#700)*

A **`fun` head** — the keyword alone, or carrying a §4.2 binder list, `fun<a: Eq>` — ending its logical item opens a layout block of **members**: a **member block** (Lexer & Layout §2.1's kind), a declaration sequence with no value — the final-expression law belongs to expression blocks, and nothing assigns or passes a member block. Inside the block, every member's body sees every member, earlier and later alike. This and the honor knot (Constraints §4.8) are the language's only forward visibility among terms, and each exists because mutual recursion cannot be spelled without it. Instances have the same construct, the honor group, of which a lone honor is the one-item spelling.

```
fun
    even(n: Int): Bool = if n == 0 then True else odd(n - 1)
    odd(n: Int): Bool = if n == 0 then False else even(n - 1)
```

- **Members are header-syntax definitions** (§7.1), one per block item — no `fun` repetition, no `name = lambda` lines. Each member's `=` opens its ordinary binding-body block. An empty block is a parse error.
- **Export is per member**: an `export` marker at the member's left margin exports that member (Modules §4.1/§4.1.1) — the common shape is a public face over private workers, and the marker sits on the line that names what crosses. `export` before the block head is a parse error with the per-member advice (§10), and markers are legal only in a module-level block — a member of an inner block's `fun` takes none, drawing Modules §4.1's below-module-level refusal. Doc comments attach per member (Doc Comments §4.2).
- **Member names bind at the enclosing scope** — module level or the enclosing block — usable *after* the block per §7.2. The block binds no name of its own; to code outside it, a block is ordinary.
- **The head's binder list is the block's.** Its type variables are declared variables (§4.1) — rigid, scoped over every member — and its constraint list is the §4.2 contract for every member that mentions the variable. Sharing is **opt-in by placement**: two members that write `a` share one rigid, which is what makes a constrained knot spellable (§7.4); a member that does not write it is untouched. Members take no binder lists of their own — a member-line `<...>` is refused with the head advice (§10); refused, not foreclosed. A type variable a member's own annotations write that the head does **not** declare is the member's own — rigid, scoped to that member (§4.1's scoped-to-the-declaration rule, the member being the declaration) — so two members that coincidentally write one spelling share nothing: the head is the only sharing route, which is what keeps a shared spelling from silently strengthening anyone's contract. A named record tail (Products §4) has no such route: a head declares type variables, never tails, so a member's `...a` is its own — or, in a block nested in a declaration whose signature writes `...a`, that declaration's, as a type variable the signature writes is (§4.1) — and two members' own tails are separate, whatever their spellings (§7.4). A head variable no member's type mentions takes §10's unmentioned-variable row, exactly as a fused `fun`'s binder its type does not mention does. SML's ground: `fun … and …` is one declaration whose tyvarseq scopes the chain — this is that construct with layout playing the role of `and`.
- **A lone `fun f(…) = …` is the fused spelling of the one-member block** — identity on every axis: visibility (self-reference legal, §3.3), typing, binder (the §4.2 list after the name is the head's list), emission (§9 — identical up to vertical separation, the head's own source line), and §7.1. A single-member block is also legal; canonical formatting rewrites neither spelling into the other (`notes/canonical-formatting-and-naming.md`).
- **Non-cross-referencing members are legal** (SML: one declaration regardless). **The block bounds visibility, not typing**: the monomorphic knot of §7.4 is still the strongly-connected component of actual references, computed within the block and typed dependencies-first; independent members do not restrict each other's generality.
- **Adjacency runs are retired.** Two adjacent `fun`s are two blocks. A forward reference between them gets §7.2's declared-later diagnostic, extended with the block rule — only members of one `fun` block recurse together; wrap both definitions as its members (§10). Backward references between separate `fun`s stay legal, as between any generalized bindings: outside the knot, functions meet through schemes; inside it, through the block's live monotypes.

### 7.4 Recursion is monomorphic

`fun` accepts type parameters freely and generalizes like `let` (§8). But **recursive calls — direct or mutual, within the SCC (computed within the block, §7.3) — are at the definition's own monomorphic type**; no polymorphic recursion. This requires no special enforcement: within the SCC the function's type is a not-yet-generalized monotype, so a recursive use at a different instantiation fails ordinary unification. Generic recursive functions (`map`, `fold`) work fine — the *outside world* instantiates them freshly; only the recursive knot is monomorphic.

**A member's written signature is read where the knot opens.** Before any member's body is checked, each member's not-yet-general type takes the parameter and result types its header writes: a hole, and any part the header leaves unwritten, is left to inference, and the member's own arrows are its body's, settled at the knot's close (Effects §3.4). So a sibling's call meets what the text wrote, in any order of the members, as it meets the arity the text writes. The written types are the member's monotype, never a scheme (`decisions-ml-dialect-annotations-2026-08.md` §9.11), so they add no typing power (§2.4 there). Where they decide a dot call's subject or a colour, that is a determinacy rule, and the spelling without them is the fundamental one: the module's function (`Vector.isEmpty(b(n))`), or the wrapper at the use (`() => pass(k, p)()`, Effects §3.4). A written result type is the member's face, against which its body is checked as any function's is (Effects §3.4, "a member is its value"), and a sibling's use that disagrees with what a member writes is refused at that use. The knot's effect colours are the same monotypes: a sibling's colour is never pinned by a caller's *defaulting* (ordinary unification — handing the sibling to a `->` demand — still pins it, and a pinned sibling the source arm then claims is Effects §4.3's refusal at that demand), the source arm and then the conduit arm are run to a fixpoint over the component at the knot's close, and only then do the unconstrained colours default, the faces widen, and the sibling calls' mark obligations settle (Effects §3.4, #868). Inside the knot, a recursive call hands on only the callbacks its caller was given, at every application, so no other function becomes a callback's colour at every call (Effects §3.4, #1218).

Two corollaries are normative, because each surfaces in ordinary programs *(#368)*:

- **Evidence at the knot is the identity suffix.** An SCC-internal reference is at the definition's own monomorphic type, so for every constrained variable the caller's and callee's schemes share, the call passes the caller's own dictionary parameter, unchanged — the identity instantiation. A recursive occurrence in value position closes over the same dictionaries (Constraints §6.1's evidence-in-scope shape). The suffix is read in the callee's own order (FFI Part 9 §6.2; for a variable introduced by first use, §6.2.1's implementation-chosen placement — the guarantee is that both ends of the knot read one order, not which). A constrained variable of the callee's scheme that is *not* among the caller's own resolves as at any external call site — pinned, defaulted, or refused on the ambiguity path where nothing fixes it and its constraints admit no default (a variable occurring only in constraints is never quantified silently: `decisions-ml-dialect-generalization-2026-08.md` §4.1's Step 2, the defaulting/ambiguity path of its §13; Numeric Literals §4/§6) — and never by minting a new instantiation: dictionary-sharing §6.2 states the same fact from the emitter's side (a recursive occurrence sees a monotype and cannot demand new instantiations).

- **A declared head admits no instantiation inside the knot.** A declared type variable is rigid — scoped to its declaring member, or, written on the head, to its block (§4.1, §7.3) — and within the SCC every use of a member is at its not-yet-general type: a sibling reaches a headed member only at the declared variables themselves, which its written signature carries from where the knot opens. A concrete use from inside the knot is refused (the ordinary §7.4 failure). Two rigids the knot links are refused too — two members' own annotation variables meeting through the knot (the same spelling or two; a spelling shares nothing, §7.3), or a nested block's head entangled with an outer variable. *(#700.)* The legal spellings are: drop the members' own variable annotations and let inference link the knot, or declare **one head on the block** that every member sharing the variable writes — and that spelling exports directly: the head's binder satisfies Modules §4.1.1's constraint-writing requirement for every exported member (Modules §4.1.1), so a knot exporting two or more functions no longer needs the non-recursive wrapper #698 recorded as its only spelling; the wrapper remains legal. The refusal takes §10's SCC hint. The acceptance it declines — a member participating at its declared *scheme*, Haskell's signature rule, which would also license polymorphic recursion — is rejected doctrine, not a gap: `decisions-ml-dialect-annotations-2026-08.md` §2.4 (derivability) and §9.11 record it; the block adds no typing power (it is pure scoping — the one binder was always able to be written on a fused `fun`, and the block only lets several members stand under it). **Two members' own named record tails** that the knot makes meet are refused the same way, the same name on each included, and with one spelling fewer, since no head declares a tail (§7.3): write the later member's tail as a bare `...`, which inference links to the earlier member's, or drop the later member's annotations. Either keeps the tail open. Products §4 owns the report, which names both members; a sibling's use of a member at a closed record is that section's closed report, as a concrete use is the ordinary failure above.

**Evidence reaches a body only through a declaration that quantifies the variable** *(#1048)*. A declared variable's dictionary exists exactly where a declaration's generalization quantifies it: that declaration's scheme takes it as a trailing parameter, and every body its right-hand side encloses closes over it. So a demand on a declared variable is admissible only inside such a declaration. A block head's variable is quantified by the members whose types mention it, and by no other member, nor by a `fun` nested in one (the variable is the head's, not the nested function's to quantify). A knot member's own variable is quantified only by the members whose types mention it, so a sibling that reaches it through the shared type without its own type mentioning it has no dictionary for it. A demand no enclosing declaration carries is refused at the demand (§10) — once per declaration and constraint, at its first such demand, never left for emission to find missing: on a module the checker accepts, no demand reaches emission without its evidence (closure doc §13.6's invariant).

### 7.5 Memoized recursion (the one restricted pattern)

Memoization is `Function.memoize` and `Function.memoizeRecursive` (`memoization.md`), and `let cheap = Function.memoize(expensive)` is unremarkable. Neither is writable in Hexagon: the table is mutable state a closure would have to capture, which Statements §6.2 and §6.4 rule out, so the compiler provides it (`memoization.md` §1). The only restricted pattern is the self-referential one-liner `fun fib = Function.memoize((n) => ... fib ...)` — rejected by §7.1 (there is no `fun name =` production), for the same reason OCaml's `let rec` rejects non-lambda RHSes: creating a recursive binding must evaluate nothing. Spelled with `let`, it is §6's self-reference refusal, whose advice there names the idiom (`memoization.md` §6). The blessed idiom is **open recursion**: write the function taking "itself" as a parameter, and tie the knot with `Function.memoizeRecursive`:

```
let fibOpen(self: (Int) -> Int, n: Int): Int =
    if n <= 1 then n else self(n - 1) + self(n - 2)
let fib = Function.memoizeRecursive(fibOpen)
```

The spec-level summary: Hexagon supports memoization of any pure function whose argument honors `Hash`, and memoized recursion via open recursion; it rules out only the self-referential single binding.

---

## 8. Generalization (observable rules)

The inference engine uses Algorithm J with union-find type variables and level-based generalization. This section fixes the observable behavior; detailed compiler architecture is outside the language surface:

1. **Generalization happens at `let`/`fun` bindings** (and at module export, per the Modules spec). A generalized binding is polymorphic; each *use* instantiates fresh type variables.
2. **Value restriction (ML-style; list completed and rationale corrected 2026-08-01, #205 — closure doc `decisions-ml-dialect-generalization-2026-08.md`):** a `let` RHS is generalized in full **only if it is a syntactic value** — a lambda literal, a literal, a **reference (possibly module-qualified) to an immutable term binding** (a `let`, a `fun`, a parameter, a pattern binder, a constraint member (Constraints §2.2), or an import — never a `var` read, which is a state observation, not a value; closure doc §2.3), a constructor application of values, a **record literal whose field values are values**, or a tuple of values. A function *call* is not a value, and neither is a value an iterable's adaptation elaborates at its seat (Collections Part 5 §3.4): the adaptation is an application of the instance's `toSeq`, so a right-hand side with one anywhere on its value tree — `words` itself at `let view: Seq(String) = words`, `Some(words)` at `Option(Seq(String))`, `(words, 1)` at `(Seq(String), Int)` — generalizes exactly as its explicit spelling (`Some(Iterable.toSeq(words))`) does, under item 7, and the read-through below never reads through it. In the everyday case the verdict is the one the value reading would give — `Seq` is covariant, so an unconstrained element variable generalizes either way (`let e: Seq(a) = Vector.empty` is `Seq(a)`), and a binding whose value is not a function never quantifies a constrained one — and where the two readings differ, an element type with a variable in a contravariant or invariant position (`Seq((a) -> Int)`), the explicit spelling's verdict is taken: no variable gains polymorphism by hiding the call, and none is lost that the explicit call keeps. (Numeric Literals §5.1's widenings are applications too; their results carry no type variable, so the question never arises for them.) Given any generic producer — say a local `let makeEmpty() = []`, of type `() -> Vector(a)` —
   ```
   let xs = makeEmpty()
   ```
   `xs` is not condemned to monomorphism by this item alone: item 7's relaxed rule governs every non-value RHS and generalizes exactly the unconstrained, covariant-only variables — for `xs`, all of them, `Vector(+a)` being a compiler-side claim (closure doc §5.3; a parameterized type with neither a written claim nor a table row is invariant, and its variables are declined). A variable item 7 *declines* — constrained, or occurring in a non-covariant position — gets an unsolved monomorphic `?1`; the first use fixes it, permanently, and the diagnostic for a later conflicting use points at the **pinning use**, never "the body" (§10, #206). (A variable refused by *levels* is a different creature: it belongs to the environment and was never this binding's to solve.)

   Rationale, corrected (2026-08-01, #205; the prior text here blamed mutation and effects): the classic ML hole — an effectfully produced mutable cell generalized polymorphically — is *inexpressible* in Hexagon (Statements §6.4: no ref cells, no mutable fields; §6.2: `var` crosses no lambda boundary), and no foreign call returns a type containing a variable (FFI Part 4 §12.4 — a coupling recorded in the closure doc §3: lifting that deferral must revisit this rule). What the restriction actually guards is **constraint coherence under the evaluate-once rule** — it is Hexagon's monomorphism restriction. Generalizing an expansive *constrained* binding (`let y = double(42)` at `<a: Num> a`) would force either one shared computed value used at several representations (incoherent: the computation is representation-sensitive) or evidence abstraction re-running the RHS per use (observably breaking "a binding evaluates once"). Literals escape the dilemma — their elaboration `fromNat(payload)` re-runs per use and the lexer's range cap keeps every instance exact (Numeric Literals §3, §5) — which is why they are values and computations are not. The workaround for a declined variable is the familiar ML one: call the producer where the element type is known, or annotate.

   **"In full" is bounded by the evidence seat** *(added 2026-08-01, #205/#207 round 3 — closure doc §13.6)*: evidence has exactly one seat, the trailing parameter suffix of a function (Constraints §6.1), so a value binding quantifies a **constrained** variable only when the type of the binding's **one evaluated value — the right-hand side as a whole, never a component a pattern projects from it** *(reading corrected 2026-08-02, closure doc §13.6 round 4)* — is a function type. At a value binding of any other type — a record literal, a tuple, a constructor application; the rule keys on the evaluated value's *type*, never the RHS's syntactic form — a variable still carrying constraints after Numeric Literals §4's defaulting (which runs first, unchanged: its "would otherwise be quantified" test is answered before this rule speaks, so `let x = 42` still defaults at its own binding) is **declined**: an unsolved monomorphic `?n`, first-use-pins-it, item 7's own fallback. So `let g = describe`, with `describe : <a: Tag> (a) -> String`, generalizes — `g`'s own type is the function the suffix rides (§9's bare-reference emission) — while `let holder = { f = describe }` pins `a` at the first use of `holder.f` and emits with the concrete instance, exactly as when the record row was not yet on the list. A **destructuring** `let` therefore never quantifies a constrained variable *(2026-08-02, closure doc §13.6 round 4)*: the seat is read at the scrutinee — the one value the binding evaluates — and a pattern that destructures presupposes a non-function scrutinee, functions having no components. At `let (g, n) = (describe, 1)` the aggregate is allocated once and `g` names a projection of that allocation, so there is no per-instantiation construction for evidence to ride: every constrained variable declines and pins, for every name the pattern binds, `as` names and arbitrary nesting included, while unconstrained variables in the same components still generalize in full (`let (e, n) = (Seq.empty, 1)` gives a polymorphic `e`; the same is promised for constructor-pattern components — `let Box(e) = Box(Seq.empty)` — but not yet delivered, a pre-existing checker defect, #213 *(recorded 2026-08-02, closure doc §13.6 round 5)*). A pattern that is, after read-through — grouping parentheses, and a typed pattern, which takes nothing apart (Pattern Matching §2.9) — a bare binder over a function-typed RHS keeps the seat — it names the constructed value itself: `let (g: (a) -> String) = describe` generalizes as `let g: (a) -> String = describe` does. The scheme this rule refuses to build, a non-function carrying residual constraints, is one the language has no representation for; the refusal is this rule at the binding, **never** an emission-time diagnostic (closure doc §13.6's invariant, restated 2026-08-02: every scheme with a nonempty residual constraint set describes the binding's entire evaluated value — the binder carrying it names that value itself, never a pattern component — and that value's type is a function type). Unconstrained variables are untouched — `let r = { pull = () => None }` generalizes in full. An **annotated** value binding — equally an unannotated one whose right-hand-side ascription declared the rigid variable (Ascription spec §3.1); the arm keys on the variable's declaredness, not the binder's own annotation — whose rigid variable this rule declines is a hard error at the declaration, §4.1's family (§10's row; exports inherit it via their mandatory signatures, Modules §4.1.1); under a destructuring `let` a rigid variable is declared by the binding's annotation on the whole pattern (`let p: T = e`, Pattern Matching §6.3), by a type written inside the pattern (Pattern Matching §2.9), or by an RHS **ascription** (Ascription spec §3.1), and a declared variable the destructuring sentence would otherwise pin is the same hard error, read at the scrutinee as the sentence is: at `let (g, n): ((a) -> String, Int) = (describe, 1)`, as at `let (g, n) = ((describe, 1): ((a) -> String, Int))`, `a` is refused at the declaration. A rigid variable can neither be quantified nor pinned; a fully concrete annotation leaves no residual constraint, and the rule never fires.

   **The test reads through pure wrappers.** It asks what the RHS *means*, not what punctuation surrounds it. Parentheses only group, an ascription only pins a type without evaluating (Ascription spec §3 — an ascription of a syntactic value is a syntactic value, unless the ascription adapts it to a `Seq`, a call as above), and a RHS written on the following line only opens a block holding that one expression (Lexer & Layout §2.1) — so

   ```
   let id = (x) => x
   let id = ((x) => x)
   let id =
       (x) => x
   ```

   are one binding written three ways, and all three generalize. Every other rule that reads what a RHS *means* reads it the same way: the exported-signature check (§4.1), the evidence a constrained binding carries (Constraints §6.1), and the emitted shape (§9). Layout is layout; it does not decide whether a binding is polymorphic. *(#700.)* No rule declines to read through any more: the once-recorded exception, §7.1's written-form check on a `fun` RHS, is retired with the RHS itself — `fun` is header-only, and the grammar admits no wrapper to read through.

   **A block of more than one item is not read through**, and is not a value even when its final expression is a lambda:

   ```
   -- load : () -> Table(k, v),  find : (Table(k, v), k) -> v,  Table transparent
   let lookup =
       let table = load()
       -- key's type: pinned by first use (contravariant); the result type: generalizes (item 7)
       (key) => find(table, key)
   ```

   Its earlier items run when the binding is bound, and code that has already run is precisely what *full* generalization is withheld from — the symmetry with §7.3's block visibility noted at the end of this section. Item 7 still applies per variable *(revised 2026-08-01, #205)*: here the argument variable occurs contravariantly and is pinned by the first use, while the unconstrained result variable generalizes — soundly, because the once-loaded table, typed with no known element type, can by parametricity contain no elements (closure doc §4.4). The rewrite for a pinned variable is the ML one again: lift the earlier items into the enclosing block, where they are bound once and what remains on the right-hand side is a lambda, hence a value.
3. **`fun` generalizes exactly like `let`** — a member is written in header syntax (§7.1), hence always denotes a lambda, always a value, so `fun` members always generalize — per member, at the member's SCC within its block (§7.3). Recursive uses are monomorphic per §7.4.
4. **`var` never generalizes — and nothing else may generalize a `var`'s type** *(completed 2026-08-01, #205/#207)*. The first half is its own rule, independent of the value restriction — see the Statements, Blocks & Mutability spec for `var` in full. The second half is what item 7 makes necessary to state: the variables of a `var`'s monotype belong to the environment for the whole of the `var`'s scope, so no binding in that scope — item 2's values and item 7's expansive bindings alike — may quantify them, and any use anywhere in the scope, an assignment included, pins them (Statements §6.1's first-use-pins rule, unchanged). The case that forces the sentence: `var v = Seq.empty`, then `let e = v` — an expansive binding, since a `var` read is not a value (item 2) — with `e` used at two element types and `v` later assigned. Before item 7 no expansive binding quantified anything, so the alias could not leak the `var`'s unsolved variable; now item 7 must **decline** it, or the later assignment pins a variable `e`'s scheme had already quantified — one shared, assignable binding observed at several types at once. Levels are the mechanism (the `var`'s variables sit at its owning block's level, hence in every inner binding's environment); the observable rule is this item's, and a conflicting later use gets the pinning-use diagnostic (§10).
5. **Lambda parameters are monomorphic within their scope.** Inside `(f) => ...`, the parameter `f` has one type per instantiation of the enclosing function; it cannot be used at two different types. The classic demonstration:
   ```
   let id = x => x
   (id(1), id("a")) -- fine: id is let-bound, each use instantiates fresh

   -- ERROR: f is lambda-bound, monomorphic; cannot be both Int -> ? and String -> ?
   let apply = f => (f(1), f("a"))
   ```
   This is HM's let-polymorphism / lambda-monomorphism split and is the single most surprising rule for the target audience; diagnostics should be written with care here.
6. Header sugar and explicit-lambda forms generalize identically **by construction** (one AST node, §3.2).
7. **The relaxed rule *(added 2026-08-01, #205; Garrigue's relaxed value restriction, with a clause OCaml never needed)*:** a `let` RHS that is **not** a syntactic value still generalizes, **per variable**, exactly those type variables of the binding's inferred type that are **(a) unconstrained** — the variable does not occur free in the argument of any residual constraint of the binding (compound arguments included: `Show(Vector(?1))` constrains `?1`) — **and (b) covariant-only** — every occurrence is in a covariant position under the variance analysis (closure doc `decisions-ml-dialect-generalization-2026-08.md` §5: transparent constructors inferred, opaque constructors per their declared claims — Modules §4.2.1 — compiler-known constructors per the compiler-side claim table, closure doc §5.3; `->` flips its argument position) — level admission as always. Every other variable stays an unsolved monomorphic `?n`, first-use-pins-it, per item 2 (one exception: a colour a use read a written `->!` as, which is that `->!` again, Effects §3.4); defaulting does **not** fire on a clause-(a)-declined variable's account — item 7's decision *is* Numeric Literals §4's "would otherwise be quantified" test (closure doc §4.4). An **annotated** expansive binding (ascription-declared rigid variables included — Ascription spec §3.1) puts its rigid variables through the same three clauses: all pass and the binding generalizes; any declined is a hard error at the declaration in §4.1's diagnostic family — a rigid variable can neither be quantified nor pinned — with exports inheriting the error through their mandatory signatures (Modules §4.1.1; closure doc §4.1). Soundness rests on three legs, each normative elsewhere: parametricity of pure Hexagon code (exception payloads admit no type variables — Exceptions §2); monomorphic foreign externs (FFI Part 4 §12.4 — lifting that deferral must revisit this item); and the intrinsic parametricity obligation (`intrinsics.md` §4.2). Clause (a) is load-bearing and is Hexagon's own — OCaml ships this rule without it because OCaml has no constraints; dropping it would reopen item 2's coherence dilemma. Decided; do not re-litigate (closure doc §4.3, §9.5).

There is a pleasing symmetry the implementer can lean on: block visibility (§7.3) and *full* generalization (§8.2) are both privileges of syntactic values — of code that has not executed yet. Item 7's remainder is bounded precisely by what already-executed code can never contain: an element at a type nothing could have produced *(sentence adjusted 2026-08-01, #205)*. Values' privilege carries one bound of its own kind — item 2's evidence-seat rule *(2026-08-01, #205/#207)* — because value-ness is a fact of *timing* and the seat is a fact of *representation*: no amount of not-having-run gives a record somewhere to carry a dictionary.

---

## 9. JS emission

Readable, idiomatic output is a language goal; emission shape is part of the contract.

| Hexagon | JS |
|---|---|
| `fun f(n) = body` | `function f(n) { ... }` — a function declaration |
| a `fun` block (§7.3) | invisible: each member a `function` declaration at the block's textual position, in member order; `export` members take the ordinary export emission. The one-member block and the fused spelling emit identically up to vertical separation — the head's source line becomes a blank line where items precede the block |
| `let f = () => body` / `let f() = body` | `const f = () => ...` at its textual position |
| `let f = x => body` / `let f(x) = body` | `const f = x => ...` at its textual position |
| `let f = (x, y) => body` / `let f(x, y) = body` | `const f = (x, y) => ...` at its textual position |
| anonymous lambda in expression position | JS arrow function |
| `f(x, y)` | `f(x, y)` — n-ary call, no tuple/array allocation, no spread |
| `let log(msg): Unit = ...` | a JS function that simply returns nothing (`Unit` ↔ `undefined`, Primitive Types §9; `void` in `.d.ts` return position) |

Notes:

- The `fun` → `function` mapping is sound *because of* §7.1: the header-only grammar guarantees a member is evaluation-free, so a block's members all exist before any member's body runs — which is what §7.3's mutual visibility needs. JavaScript hoists `function` declarations further than the language grants, but §7.2's top-down law means no conforming program can observe the difference, and no reference can trip a TDZ error at runtime.
- The same lambda AST node emits differently depending on its binding (`function` under `fun`, `const` + arrow under `let`); the emitter dispatches on the binding form, not the RHS shape.
- Arrow emission preserves the zero/one/many visual model: `() =>` for no parameters, `x =>` for one, `(x, y) =>` for several. A grouped unary source lambda, `(x) =>`, and unary header sugar, `f(x)`, therefore emit the canonical `x =>` form; the redundant grouping is not preserved. TypeScript function types still use their grammatically required parenthesized parameter list in `.d.ts`.
- Names pass through unchanged when legal as JavaScript bindings. JavaScript reserved-word collisions use deterministic `__`-prefixed locals; Lexer §3 owns that reserved prefix.
- *(Added, #205/#207.)* A binding whose RHS is a bare reference to a **constrained** function emits the bare reference — `let twice = double`, with `double : <a: Num> (a) -> a`, emits `const twice = double;`, and `let f = m`, with `m` a constraint member, emits `const f = m;` — whenever the binding discharges none of the reference's constraints; every consumer appends the same trailing evidence suffix it would have appended to the original. Constraints §6.1 owns the rule and its boundary with the evidence-in-scope case, which still eta-expands.

---

## 10. Diagnostics checklist (implementer-facing)

Diagnostics obey the Rewrite Rule (Declarations Preamble §1.1): where a legal spelling of the intent exists, the error names it.

**Where a report stands** *(#1063)*. A report about a constraint demand carets where this program's source made the demand, and says only what is true there.

- **A copy at a use.** Using a binding copies its scheme's demands to the use: a reference, a call, a dot call or a pattern. A report about one carets the use, as it is written there: the reference, the callee's name at a call, or the member's name at a dot call. It never carets the callee's declaration, which may be in another module.
- **A derived demand.** A demand reached through a structural type's component, or through an instance's argument, carets the demand it was reached from.
- **Seat wording.** Wording about the seat that made a demand is never said at a use. That wording is "integer literal cannot have type `X`", the literal that Numeric Literals §6 and Ascription §5 name, the numeric tower riders, `bitwise.md` §9's logic word, and Collections Part 5 §3.3's loop-head report.
- **A called member.** One copy stands at its seat: a constraint member's own constraint, where the member is called in one of the spellings Numeric Literals §5.1 names (bare, qualified, as a pipe stage, or by the dot). `n.subtract(n)`, `Signed.subtract(n, n)` and `n |> Signed.negate` are the operation, as `n - n` is. A grouped callee, `(Signed.negate)(n)`, is none of those spellings, and `let f = Signed.subtract` calls nothing: `f` generalizes as any alias does (§8.2), so `f(n, n)` is a use of `f`, and a report about the demand it copies carets `f`.
- **Once per place.** Demands that fail alike at one place are one report. The exception is refusals of two declared variables, since each is repaired at its own binder.
- **Blocked defaulting.** Numeric Literals §6's blocked-defaulting report stands where an annotation can pin the stuck type, which may be a value the call supplies rather than the use.

| Situation | Error |
|---|---|
| Uppercase-start function/binding name | hard error: term bindings require a non-uppercase-start name (§2) |
| Self-reference in `let` RHS (any depth) | "`x` is not in scope in its own `let` definition; `let` is non-recursive — use `fun`" (§6); where the RHS is a call to `Function.memoize` or `Function.memoizeRecursive`, the open-recursion rewrite instead (§6, `memoization.md` §6) |
| `fun f = (n) => …` (the retired lambda-RHS spelling) | parse error: "`fun` defines functions by header; write `fun f(n) = …`" — the rewrite is mechanical from the lambda's own parameters (§7.1) |
| `fun f = match …` (the retired match-function RHS) | parse error, the header rewrite naming parameter and scrutinee: "write `fun size(shape) = match shape with …` — a match function stays legal on a `let` and at call sites" (§7.1; Pattern Matching §6.7) |
| Any other `fun name = …` (`fun x = 5`, `fun fib = Function.memoize(...)`) | parse error: "`fun` defines functions by header; write `fun f(params) = …`, or bind the value with `let`" (§7.1, §7.5) |
| `export` before a `fun` block head | parse error: "`export` marks members: put it on each member to export" (§7.3) |
| Binder list on a member line inside a block | parse error: "members take no binder lists; declare the variable on the block head: `fun<b: Show>`" (§7.3) |
| `fun` block head with no members | parse error: "a `fun` block needs at least one member; write one, or remove the head" (§7.3) |
| Value- or pattern-position reference to a term name declared later in the same block — binding, constructor, or constraint member; any reference form | "`twice` is declared later in this block; declarations are read top-down — move its declaration above this use" (§7.2; the dot-call phrasing is Method Syntax §4.4/§9's) |
| Mutual reference between two separate `fun`s (the retired adjacency run included) | the declared-later family, extended: "only members of one `fun` block recurse together; wrap both definitions as its members" (§7.3) |
| Dot call targeting a member of the caller's own `fun` block | Method Syntax §4.4/§9 own it — "a dot call cannot target its own `fun` block; spell the call by name: `twice(b)`" |
| Lambda (hence any `fun` body) **reads** an outer `var` | Statements §6.2/§9.3 own it — "`shift` is a `var` and cannot be used inside a lambda; copy it to a `let` first: `let s = shift`" |
| Lambda (hence any `fun` body) **assigns** an outer `var` | Statements §6.2/§9.3 own it — "…cannot be updated inside a lambda; use a `for` loop for mutable iteration, or have the lambda return the updated value and assign it outside" |
| Call with wrong number of arguments | "`f` expects N arguments, got M" (§5) |
| Passing a tuple where multiple arguments are expected | arity error (§5); consider a hint suggesting destructuring |
| A function of n parameters where the expected function takes one of its parameters as an n-part tuple — `(k, v) => …` at a `Map` entry callback (`collection-combinators.md` §5.2) | the refusal stands (§5: no tuple application) and names the destructuring parameter: "the function expected here takes one parameter, a pair `(String, Int)`, but the lambda spreads it over two parameters; destructure the pair in one parameter: `((k, v)) => …`". A lambda that is the whole value handed at the seat is caret and rewritten in its own parameters as written, `_` and patterns included, the other parameters kept (`(acc, (k, v)) => …`); any other function, a choice between functions included, is wrapped: "…but this function takes two parameters; wrap it in a lambda that destructures the pair: `((a, b)) => f(a, b)`". The tuple's type is shown only when it holds no type variable the program did not write. Where no one expected parameter is a tuple whose parts make up the difference, or the mismatch lies inside a parameter's own function type, the plain arity error stands |
| `() =>` meets a `Unit -> T` annotation, or a unit-typed parameter meets `() -> T` | "`Unit -> T` takes a unit *value*; a zero-parameter function is `() -> T`" + the corrected annotation (§5.3) |
| A zero/one arity mismatch where the parameter is not known to be `Unit` | say what is provable without claiming `Unit`: "expected a zero-parameter function, but this one takes a parameter; write `() => ...`", or the eta-wrap row below (§5.3) |
| `f()` where `f: Unit -> T`, or `f(())` where `f: () -> T` | "`f` takes one unit argument; write `f(())`" / "`f` takes no arguments; write `f()`" (§5.3) |
| A thunk passed where `a -> b` is expected | "a zero-parameter function cannot be passed where a one-parameter function is expected; generics do not abstract over arity, so wrap it: `_ => thunk()`" (§5.3) |
| `((x, y)) => e` written meaning two parameters | Pattern Matching §6.5 owns it — "one parameter destructuring a tuple; remove the outer parentheses for two parameters" |
| Polymorphic recursion — any SCC-internal use of a member at other than its own not-yet-general type (§7.4): an occurs-check failure (`grow([x], n - 1)`), a concrete instantiation of a headed member, or another declared variable's rigid | ordinary unification failure (occurs-check included), carrying the SCC hint: name the rule — members of a recursive knot are checked together at not-yet-general types (the knot is the SCC, never the whole §7.3 block). Two message families, each with its own fence. Rigid-vs-concrete (the forced-to-a-concrete-type row above) stays and is correct in kind, but must never surface a type the body did not demand — defaulting's proposal on the errored variable is not a body demand (the pinning-use row's own law). The knot refuses as one: its other declared variables, left unquantified because it failed, are its **survivors**, and take no report of their own — defaulting never proposes a type for a declared variable (Numeric Literals §4, #704), and the evidence row does not speak for them. Rigid-vs-rigid ("`a` and `a` are distinct declared type variables") qualifies each side by its declaring site — "`a` declared on `isEven`, `a` declared on `isOdd`"; a side declared on a block head is qualified by the head, located by its span (the head binds no name) — and offers §7.4's spellings — one head on the block, annotation-free members inference links, or a non-recursive wrapper — never "use one type variable name in both annotations", which the refused program may already satisfy |
| Two members of one recursive knot whose own named record tails meet, `...a` on each or `...a` and `...b` (§7.4; a head declares no tail, §7.3) | Products §4/§6 own it — "`...a` written on `f` and `...b` written on `g` are separate, but members of a recursive knot are checked together at not-yet-general types; write `g`'s tail as `...`, or drop `g`'s annotations and let inference link the knot", the earlier member first; never Products §4's "use one name", which the refused program may already satisfy |
| Lambda parameter used at two types | unification failure (§8.5); diagnostic should distinguish this from other type errors if feasible |
| A use conflicts with a type pinned by an earlier use of a binding's undergeneralized variable | the error points at the **pinning use** ("`e`'s element type was fixed to `BigInt` by this earlier use") and never claims the binding's *body* required the type (§8.2/§8.7; #205, #206) |
| Annotated (incl. exported; ascription- and pattern-declared variables included — Ascription spec §3.1, Pattern Matching §2.9 — and named record tails, Products §4) expansive binding whose declared variable item 7 declines | hard error at the declaration, naming the clause that fired: "`a` is a declared type variable, but this right-hand side is a computation that cannot be generalized in `a` (`a` is constrained by `Num`)" / "(`a` occurs in argument position)" / "(`a` occurs in an invariant position)"; "bind where the type is known, or remove the annotation" (§8.7, §4.1 family; Modules §4.1.1; #205). A named record tail is named as one: "`...a` is a declared record tail, but this right-hand side is a computation that cannot be generalized in `...a` (`...a` occurs in an invariant position); bind where the type is known, or remove the annotation". A constrained variable declared by a list on the binding's name (§4.2) reads "remove `a` from the binder list, and bind where the type is known or remove the annotation": either exit alone leaves it unmentioned, which the #712 row refuses. Where the right-hand side names the variable, the list's exit adds "write a concrete type where the body names `a`", as that row's does. An unconstrained listed variable keeps the plain exits, since the #712 row does not refuse it |
| Annotated (incl. exported; ascription- and pattern-declared variables included — Ascription spec §3.1, Pattern Matching §2.9) **value** binding whose declared variable the evidence-seat rule declines (§8.2) | hard error at the declaration: "`a` is a declared type variable, but a binding whose type is not a function cannot carry its `Tag` constraint — evidence rides only a function's trailing parameters; annotate at a concrete type, or remove the annotation" (§8.2, §4.1 family; Modules §4.1.1; #205/#207, closure doc §13.6). A variable declared by a list on the binding's name (§4.2) reads "remove `a` from the binder list, and annotate at a concrete type or remove the annotation" — with "write a concrete type where the body names `a`" added where the right-hand side names it — for the same reason as the row above; the binding's own annotation is where the list is used, not a body name |
| A demand on a declared variable that no enclosing declaration quantifies (§7.4's evidence bullet, #1048) | refused at the demand: "`u` is a declared type variable, and this needs its `Frac` evidence, but `a`'s type does not mention `u`, so no call of `a` can supply it; use `u` in `a`'s parameter or result types", naming the member of the variable's own block (or the declaration that introduced it) that encloses the demand. A knot sibling's own variable takes the head advice instead, the head spelled whole so the advice compiles as written: "`u` is declared on `b`, and this in `a` needs its `FromBigInt` evidence, but `a`'s type does not mention it, and a knot member cannot name a sibling's variable; declare it on the block's head, `fun<u: FromBigInt>`, and write `u` in `a`'s signature too". The declaration named is never a local binding inside the member: the repair belongs in the member's type. A demand is attributed to where it was **made** — a dot call settled at a later generalization, or a requirement's components minted when its type became concrete, belong to the binding that wrote them. A demand whose declaration *does* mention the variable but was stopped from quantifying it by another demand is that demand's casualty, and is not reported separately; were such a demand ever the only one on its variable, it is reported as "`u` is a declared type variable, and this needs its `Num` evidence, but `c` cannot be generalized over `u`, so no call of `c` can supply it" rather than left for emission. A demand on a variable the unmentioned-variable row below has refused is not reported separately: that row, at the declaration, is the whole report — except a projection-bearing demand, which that row cannot name and which keeps Collections Part 2 §7.2.1's report |
| Declared type variable that carries a constraint, declared or demanded by the body, and occurs nowhere in the type it was declared for: a binder's function, a `fun` block head's members, a list on a binding's name (§4.2), or an ascription's or a pattern type's enclosing declaration *(#712)* | hard error at the declaration, before any defaulting: "`a` is a declared type variable, but this declaration's type does not mention it, so no call can choose it or supply its `Num` evidence; use `a` in a parameter or result type, or remove `a` from the binder list"; where the body names the variable, the second rewrite adds "and write a concrete type where the body names `a`", since removing the binder alone would leave those names to meet §4.1's forced-to-a-concrete-type row. Where the body demands a constraint the list does not entail, this row absorbs §4.2's refusal (the row below): the evidence it names is the whole list that row would advise — two of one declared name each qualified by its declaring module, whatever words were written, as Constraints §5.1.1's disambiguation bullet requires ("…supply its evidence for this module's `Heft` and the `Heft` declared in module `Lib`") — and its first rewrite adds the list, since using the variable alone would meet that refusal next — "…so no call can choose it or supply its `Eq`, `Num` evidence; use `a` in a parameter or result type and write `<a: (Eq, Num)>`, or remove `a` from the binder list and write a concrete type where the body names `a`"; at a block head, "and widen the head to `fun<a: (Eq, Num)>`". Where one of those demands has no spelling here (that row's fourth tier), no list can be written, and the first rewrite is dropped. A list on a binding's name whose value is not a lambda written without a binding annotation has no parameter list to point at: its first rewrite reads "use `a` in the binding's type", and where that type is not a function the first rewrite is dropped, since a constrained variable there would meet §8.2's evidence-seat refusal (`let v<a: Num>: Int = 3` → "…; remove `a` from the binder list"). An ascription-declared variable's rewrites are "ascribe a concrete type, or name a type variable the declaration uses" — at a value binding only the first, since a constrained variable there meets §8.2's evidence-seat refusal; a pattern-declared one's are the same, written in the pattern ("write a concrete type in the pattern", Pattern Matching §2.9). A declaration whose own written parameter or return type failed to resolve (`x: Nope(a)`) takes that failure's report alone — the unresolved type may be where the variable was meant to occur; an error anywhere else (an inferred result, another variable's refusal) excuses nothing. The type is the only place a call chooses a variable, and Hexagon has no call-site type application, so no call could ever supply the evidence (GHC's ambiguity check, for the same reason). Never defaulting's "requires `Int`", which names a type no body demanded. An **unconstrained** unused binder that the body demands nothing of (`let f<a>(x: Int): Int = x`) is legal: it needs no evidence, and a zero-information form misleads no one (Constraints §5.4) |
| Declared type variable forced to a concrete type | "`a` is a declared type variable, but the body requires `Int`; change the annotation to `Int`, or remove it to let the type be inferred" (§4.1) (ascription- and pattern-declared variables: the report is worded for that spelling — Ascription spec §5, Pattern Matching §2.9) |
| Body requires a constraint not entailed by the written constraint list | "`a` is declared to honor `Eq`, but the body requires `Hash`; write `<a: Hash>`, or remove the constraint annotation to let it be inferred" (§4.2) — the list rendered as §5.1 renders a generated binder list: bases removed, alphabetical by declared name. The list is **whole**: every constraint the body demands of the variable, merged with the declared ones, so applying the rewrite leaves no second refusal of this row behind. Each demand keeps its own report at its own caret, except that reports which read alike at one caret are one ("Once per place", above), and every report about one variable advises the same list: `export let f<a: Eq>(x: a): String = if x < x then show(x) else ""` is refused for `Ord` at `x < x` and for `Show` at `show`, and both advise `write <a: (Ord, Show)>`. So the report is decided when the module's declarations have all been checked: a demand made later in the body would otherwise be missing from the list advised at an earlier one. A projection-bearing constraint is never in the list, and a demand of one takes Collections Part 2 §7.2.1's report instead, since a list naming it is one the binder ban refuses; the same holds for the unmentioned-variable row's evidence clause and its advised list. A variable with a demand that no list here can spell (the fourth tier, below) has no whole list to write, so every refusal of that variable names that constraint too, drops the `write` rewrite, and keeps only the exits the fourth tier leaves: "`a` is declared to honor `Ord`, but the body requires `Show`, and also the constraint `Gate`, declared in module `Lib` and not exported; no constraint list here can name it — remove the constraint annotation to let it be inferred". A variable the unmentioned-variable row above refuses takes no report here: that row is the whole report, except for a projection-bearing demand, which keeps Collections Part 2 §7.2.1's. Where the variable is declared on a **block head**, the advice respells to the head and names the exceeding member — "`a` is declared to honor `Eq` on the block head, but `containsAll`'s body requires `Hash`; widen the head: `fun<a: Hash>`, or remove the head's constraint to let it be inferred" — never a member binder, which the block refuses (§7.3); the widen advice is the fused arm's maximal respell (entailed bases unrestated). Where the required constraint shares a spelling with a declared one but not a declaration (Constraints §5.1.1), each side qualifies by its declaring module — "`a` is declared to honor this module's `Heft`, but the body requires the `Heft` declared in module `Lib`" — the rigid-vs-rigid row's discipline for constraints, and the rewrite spells the required declaration per the advised-spelling law, module-routed where no spelling resolves here: "write `<a: (Heft, Lib.Heft)>` — `import Lib` and spell it `Lib.Heft`" — the route clause's "declared in" half elided because this message has already named the declaring module (the law's elision licence, Constraints §5.1.1); never the bare word already written, whose retry re-reports this row against itself. The block-head arm composes identically: the same law respells to the head — "widen the head: `fun<a: (Heft, Lib.Heft)>`" — carrying the route clause, never a member binder; and a required constraint with no spelling and no route takes the law's fourth tier — no rewrite: the report names the declaring module and, at a private function, the row's own standing exit ("remove the constraint annotation to let it be inferred" — inference carries what no binder here can spell); Modules §4.1.1 owns the export seat's exits (#715) |
| `<...>` type parameters on a lambda outside `let` RHS position, or anywhere other than a header, a binding's name, or a `fun` block head | parse error (§4.2) |
| A binder list on a binding's name **and** on the lambda it binds (`let f<a: Eq> = <b: Show>(x: b) => …`) | parse error at the lambda's list: "`f` already writes its binders on the name; a binding takes one binder list" (§4.2) |

---

## 11. Deferred / cross-references

- **Tuples and destructuring**: Products spec (tuple values, no 1-tuples, `()` as the nullary case) and Pattern Matching (destructuring in every binding position). This spec depends only on: no 1-tuples, `()` is the nullary case, no tuple↔argument-list conversion.
- **Operators**, including `|>` first-argument insertion: Operators §8. This spec contributes only the subject-first parameter-order convention (§5.4). Note for reading the examples: Hexagon prefers English logical operators (`not`, `and`, `or`, `implies`, `iff`) and uses `if ... then ... else ...` as its conditional expression — there is no C-style `? :` ternary (Operators spec).
- **Constraints** (`Num`, `Signed`, `honor`, base constraints): Constraints spec. This spec fixes only the `<a: C>` / `<a: (C1, C2)>` syntax (§4.2).
- **FFI** (complete; `ffi.md` is the entry point): `Nullable(a)` and boundary conversions are FFI Part 2; extern functions and bindings are Part 4; the boundary calling convention for functions and callbacks (identity convention, exact arity, `Unit` discarding) is Part 6; optional/default parameters, rest/variadics, and overloads at the boundary are recorded post-v1 deferrals (ffi.md §9.2). Nothing there leaks into pure Hexagon function semantics.
- **Polymorphism over parameter lists** (a type variable ranging over a *sequence* of parameter types, so one signature covers `() -> b`, `Int -> b`, and `(Int, String) -> b` alike): **post-v1**, recorded in §5.2. It is the form worth exploring for arity abstraction, and the same feature FFI variadics would need; a pseudo-type for the zero-ary domain alone is rejected in its favour. Until then, the seam is the eta-wrap (§5.3).
- **Constraint display in tooling**: settled here (§5.1) — source-shaped, the §4.2 binder bracket as a quantifier prefix. Constraints §9.4 records the resolution. The function arrow shape is fixed here too.
- **Type-system internals** (Algorithm J, levels, union-find): compiler architecture, not additional language surface. §8 owns the observable generalization rules, and §4.3 the observable checking-mode rules — expected-type propagation is language surface (#513). Rank-2 types do not arrive: the once-recorded annotation-gated pathway is retired by the derivability ruling (`decisions-ml-dialect-annotations-2026-08.md` §9.12), and §4.3's machinery hosts no such gate.
- **The elaboration schedule** (#517): §4.3's schedule is normative — non-lambda arguments first, lambda literals last, a lambda-literal callee after its arguments — so the pipe supplies in both §6.7 spellings, and contextual widening's targets include the written face at tower member calls, operators included (Numeric Literals §5.1's expected-type lift; every spelling since #808); an argument's spine — its literals, constructor applications, and forwarding forms — is read into its call's argument list (#1096), and a literal on no spine schedules its components the same way (#1066). The design ledger, the order-migration record, and the declined alternative (widening removal) live on #517.
- **Type holes** (`_` in annotation type positions): `decisions-ml-dialect-annotations-2026-08.md` owns semantics, positions, the total-contract fence, diagnostics, and the annotation-doctrine record; §4.1 notes only the surface.

---

## 12. Conformance correction record

**2026-08-01 — §8.2's list omitted record literals; the stdlib leaned on them.**
`Seq.hex`'s module-level producers are constructor applications **of record
literals** (`Seq({ pull = ... })`), a shape the written list did not include.
The list is repaired in place under #205 (which also adds references — the
Step 1 relaxation, a genuine rule change, not part of this correction). Whether
the shipped checker conformed to the written list or the repaired one was not
established at ruling time; the conformance suite must pin the repaired
behavior on both the bare record literal and the constructor-wrapped shape
(closure doc `decisions-ml-dialect-generalization-2026-08.md` §2.4, §11.1).

**2026-07-28 — a right-hand side was read with its layout block attached.**
Lexer & Layout §2.1 already gives every term binding a block and already says a
single wrapped expression "is simply the one-item case, so the ordinary
multi-line RHS is unaffected". The compiler did not read it that way: the block
reached every rule that inspects a right-hand side, so a binding written on the
following line was not a syntactic value, did not generalize, was not an
exported *function* for the §4.1 signature check, and — once generalized —
carried no constraint evidence into emission. Whether a `let` was polymorphic
depended on where it sat on the page. The implementation now peels the wrappers
that do not change what a right-hand side means, once, before any rule that
reads its meaning sees it; §7.1, which reads the written form instead, keeps its
own answer. *(#700 later retired §7.1's written-form check along with the `fun`
RHS itself; this record describes the rules as they stood.)* That much is a compiler defect correction. The one specification
addition is §8.2's ruling that a **multi**-item block is not read through and
does not generalize, which no document had decided. Implementation record and
credit live in `notes/compiler-conformance-defects.md` (issue #98).

**2026-07-24 — implemented in conformance with the existing rule.** Section
4.2 already required an error when a declared type was more general than its
body. The checker had represented user-written type variables with ordinary
unification variables, allowing an annotation such as `value: a` to collapse
silently to `Int`. The implementation now treats written annotation variables
as rigid during definition checking and checks written constraint lists for
completeness. This is a compiler defect correction, not a specification change.
The implementation record and Sol credit live in
`notes/compiler-conformance-defects.md`.
