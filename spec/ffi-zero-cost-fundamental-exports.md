# Hexagon Spec: Zero-Cost Fundamental Exports

**Status:** Decided (July 2026), revised in place after external review (Sol) before landing — see **correction records §17**. §3.2's candidates judgment for a prelude module's exports stated 2026-11-02, confirmed by James: it is that module's own seat's (Modules §5.5). *(#876: a specialization or base-name generic edition whose signature names a captured foreign collection is published under its §6/§4.2 name as FFI Part 7 §7 occasion 4's stable export wrapper; the names and the ABI of §8.1 are unchanged, and what the name binds is Part 7's.)* Revised 2026-11-02, ruled by James (#1438): specializations only for an export with exactly one constrained type variable (§3.2); an export with two or more reaches JavaScript through its generic edition when §4.1 triggers it, and Hexagon's own calls to it at fundamental types through copies made on demand (§8.3); see correction record §17.3. Implemented by #1438; conformance: `compiler/src/conformance/copies-on-demand.test.ts`. The generic edition (§4) is not yet emitted (see #1442), so until it is, an export with two or more constrained variables has no typed JavaScript entry point. Revised 2026-11-02, ruled by James (§13.4), spec-only with implementation #1442: §4.1's non-fundamental clause binds only an export with one constrained variable, so fundamental evidence alone triggers the generic edition of an export with two or more; see correction record §17.4. Normative promotion of `spec/notes/ffi-zero-cost-primitive-exports.md`. This is a **component FFI spec**: it fixes the JavaScript/TypeScript export surface of constrained-polymorphic Hexagon functions — and only that. It is **not** the general FFI spec and does not begin it; extern syntax, boundary type mapping, and the rest of the FFI agenda remain owed to the FFI consolidation session. Revised 2026-12-03 (#1671): §8.1 item 7 divides what identifies a specialization between its source map, which carries its declaration, and its generated documentation, which also names its type tuple, since a source map holds no type.
**Scope:** The closed fundamental type set and its pre-v1 review obligation; the normative specialization-set algorithm (which named dictionary-free entry points exist), including the one-variable rule, and the copies Hexagon's own calls receive where that rule generates none; the generic base-name edition and its public-evidence trigger; the deterministic naming algorithm, base-name reservation, and hard collision errors; the required-emission contract separated from optimizer freedom; `.d.ts` faces for specializations (lowercase Hexagon-originated binders); ABI events; diagnostics; acceptance tests including the code-size acceptance obligation.
**Not in scope:** **Everything about dictionaries themselves** — evidence shapes, `Constraint.Dictionary<a>` declarations, handle homes and names (`signedInt`, `signedRat`), parameterized factories (`showVector(...)`), trailing-evidence ordering, base constraint nesting, branding, validation, and cross-package dictionary ABI — is owned normatively by FFI Part 9 (`ffi-part9-exported-dictionaries.md`); this document consumes those rules by reference and redesigns nothing. Also not in scope: extern declaration syntax; `Array(a)`/`Map`/`Set` boundary packages; `JsValue`; the internal (Hexagon-side) dictionary-passing scheme (Constraints §6, refined in direction by Part 9).
**Companions:** FFI Part 9 (`ffi-part9-exported-dictionaries.md`; dictionary ABI consumed); `spec/notes/ffi-exported-dictionaries.md` (historical decision source); `spec/notes/ffi-proto-spec-questions.md` §8; Constraints §4–§6 (lawfulness, coherence, dictionary compilation); Functions §4/§8 (typed forms, generalization); Primitive Types §1 (fundamental JS representations); Numeric Literals §5 (`fromInt` erasure); Decisions Batch 2026-07 §1.5 (`Eq<Float>` emission); Modules §4/§11 (the head's visibility slot, ESM emission).

Written for a future implementation session against the existing `hexc` architecture: Algorithm J, union-find tyvars, dictionary passing, whole-program compilation, readable-JS emission with `.d.ts`, `@hexagon/runtime`.

---

## 1. Doctrine *(revised — see §17.3, §17.4)*

Hexagon's zero-cost concrete-type rule extends through the JavaScript boundary:

> **An exported function with exactly one constrained type variable generates a direct monomorphic entry point for every lawful fundamental type at that variable. These entry points take no dictionaries and contain concrete emitted operations. An exported function with two or more constrained type variables generates none: JavaScript reaches it through the generic edition when §4.1 triggers it, and Hexagon's own calls reach it through copies made on demand (§8.3). A generic trailing-dictionary edition is added only when the compiled public instance graph contains a complete publicly obtainable evidence assignment, which for an export with one constrained variable must be at a non-fundamental type (§4.1).**

The resulting hybrid surface:

```text
one constrained variable, fundamental type -> named direct specializations
two or more constrained variables          -> base-name generic dictionary edition (§4.1)
public non-fundamental types               -> base-name generic dictionary edition
private/internal types                     -> no effect on the JS export surface
```

- **Linear code growth is deliberately accepted** in exchange for direct primitive entry points: an export gets at most one specialization per fundamental type, never a product of them (§3.2; §10 carries the measurement obligation). The design is analogous in purpose — not mechanism — to runtimes that specialize generic code for value types: JavaScript lacks the required generic runtime facility, so Hexagon exposes the specializations as named ESM functions.
- **Public capability, never internal call sites** (§5): whole-program typing determines internal call routing and §8.3's copies, but private implementation choices never reshape the foreign API.
- **The base name belongs to the generic edition** (§7): specializations are suffixed; user types never multiply named exports — they share the one dictionary edition.
- **Hexagon `export` promises Hexagon visibility; the foreign typed surface is this spec's.** `export` is the language's only cross-module visibility mechanism (Modules §1) and its contract is to Hexagon consumers. Presence on the JavaScript/TypeScript surface is *defined by this document's algorithms* and may lawfully be empty (§3.4) — a **stated exception** to the export-correspondence reading of Modules §11.1, not an accident of the algorithms.

---

## 2. The fundamental type set

### 2.1 The closed set

```text
Nat   Int   Float   BigInt   Bool   String   Unit
```

**"Fundamental" is a language category, not an inference from runtime size, representation, or current engine performance.** `Date`, `Array(a)`, `Nullable(a)`, the runtime collections (`Vector`, `Map`, `Set`, `Seq`, `Range`), records, unions, and user types do not enter the set merely because their JS representation is small or native (rejected alternative §11.1) — and, symmetrically, `Bool` is **in** the set by enumeration and stays there after its reclassification as a prelude union (#147; `decisions-ml-dialect-bool-2026-07.md` §3.3): membership is a language category, not an inference from type classification, so reclassification moves nothing, and Algorithm G's fundamental/non-fundamental split is unaffected. *(Clause added 2026-07-29, #147.)*

### 2.2 Pre-v1 review obligation

Before v1 freezes, perform **one explicit inventory review** of commonly used JavaScript primitive-like values. The review may add a type only by a language-design decision recorded in this document; it must not replace the closed set with a representation heuristic. (Revisit bar, §12.1.)

### 2.3 `.d.ts` faces of the fundamentals

Per Primitive Types §1 / Type System Overview §4 (`Bool`'s face per the pinned representation of the prelude union — Unions §6.2, #147), for use in §8's generated signatures:

| Fundamental | Parameter face | Return face |
|---|---|---|
| `Nat` | `number` | `number` |
| `Int` | `number` | `number` |
| `Float` | `number` | `number` |
| `BigInt` | `bigint` | `bigint` |
| `Bool` | `boolean` | `boolean` |
| `String` | `string` | `string` |
| `Unit` | `undefined` | `void` |

`Int` and `Float` specializations of one function may therefore carry identical TypeScript signatures (`plusInt`/`plusFloat`, both over `number`). This is deliberate: the names carry the semantic distinction the erased types cannot.

---

## 3. The specialization set: Algorithm S (normative)

### 3.1 Eligible declarations

Algorithm S applies to every **exported function declaration whose generalized scheme carries at least one constrained type variable** (`export let f<...> = ...` / `export fun f<...>(...) = ...`, Functions §4/§8). Exported monomorphic functions, unexported functions, and non-function exports are untouched by this spec. (Constrained non-function exported *values*, should the generalization rules ever admit one, are not covered here and are recorded for the FFI consolidation — §13.3.)

### 3.2 The algorithm *(revised — see §17.3)*

For an eligible export `f` with type variables `v1 … vn` **in declared order**, where `C(vi)` is the (possibly empty) set of constraints attached to `vi`:

1. **Partition** the variables: `vi` is *specializing* iff `C(vi)` is non-empty. Unconstrained variables never specialize (§3.3). **If two or more variables are constrained, the specialization set is empty** and the remaining steps do not apply: the export's foreign entry point is the generic edition alone, when §4.1 triggers it, and Hexagon's own calls to it at fundamental types reach §8.3's copies.
2. **Candidates per specializing variable:**
   `candidates(vi) = { F ∈ FundamentalSet | every K ∈ C(vi) has a lawful instance K<F> }`.
   Lawfulness is the ordinary Constraints §4/§5 judgment over the fundamental instances — e.g. `Num → {Nat, Int, Float, BigInt}` and `Signed → {Int, Float, BigInt}`; `Show`/`Eq` → whichever members of the closed set carry those instances per the prelude. *(Provenance note, #344 and the September 2026 String Iterable migration: "compiler/runtime-provided" is per-companion history now — the pre-registered constraints' instances this judgment consults at the primitives are prelude source in their companions, including `Iterable<String>` in `String.hex`; the binder ban (Collections Part 2 §7.2) keeps `Iterable` out of every `C(vi)`. The judgment and the sets are unchanged.)* No new instance judgment is introduced. For an export of a prelude module the judgment is that module's own: the instances seated at or before it (Modules §5.5), the only ones its body can reach. `Hex.Vector` is seated before `Hex.String`, which uses vectors, so `String` is never among its exports' candidates.
3. **Lawful tuples:** one tuple `(F)` for each `F ∈ candidates(v)`, where `v` is the one specializing variable. If `candidates(v)` is empty, there are none (§3.4). **A tuple is generated only when its fundamental type satisfies every constraint attached to `v`.**
4. **Emit one specialization per lawful tuple** `t = (F)`:
   - **name:** per Algorithm N (§6);
   - **signature:** `f`'s scheme with `v` substituted by `F`; unconstrained variables remain generic binders (§3.3); faces per §2.3;
   - **body:** the direct monomorphic elaboration of `f`'s body at `t`, under the required-emission contract (§8).
5. **Check names** for collisions (§6.2); any collision is a hard compile error.

**The judgment at `Unit` and `Bool`.** Clause 2 is the ordinary Constraints §4/§5 test at both; neither is a special case in the algorithm, and the routes differ:

- **`Unit`** is the empty tuple (Products §2.7). Its lawful instances are exactly the automatic structural ones at the vacuous arity — today `Eq`, `Ord`, `Show`, `Hash` (Products §2.5; `Hash` per Collections Part 2 §2.5) — and no `honor` can ever name it: instances key on type constructors, and `Unit` has neither a constructor name nor a home module (Constraints §9.3, §4.5's structural bullet; Modules §2). So `Unit ∈ candidates(vi)` precisely when every `K ∈ C(vi)` is one of those automatic structural instances, and a user constraint never has `Unit` among its candidates.
- **`Bool`** is a prelude union: its own four instances derive in its declaring module (Constraints §5.3), and for every other constraint it is an ordinary instance head. A lawful `honor K<Bool>` — for a user constraint `K`, necessarily in `K`'s own module, `Bool`'s declaring module being prelude source no user file can add to — puts `Bool` in `candidates(vi)` for `K`-constrained variables exactly as an instance at any other fundamental would. `Bool` is not distinguished here: each of the six non-`Unit` fundamentals has a home module no user file can add to, so a user constraint's fundamental instances are the ones written in the constraint's own module.

**The one-variable rule is the set's only limit.** It is a rule of the foreign surface, decided against §10's measurements, not an optimizer behaviour (§11.5). The implementation must still **measure** emitted code and `.d.ts` size (§10); any further threshold, opt-in, or grouping requires field evidence and an explicit design decision.

**Specializations are unconditional** for an eligible export with one constrained variable: they are generated whether or not any Hexagon source calls `f` at those types. A JS consumer may import `plusFloat` even when no Hexagon code calls `plus` at `Float` (§5).

### 3.3 Unconstrained type variables *(normative clarification — see §13.1)*

An unconstrained variable needs no evidence and therefore gains nothing from specialization; it stays a lowercase generic binder in every generated signature and contributes **no suffix element** to the name. In the Hexagon source it takes no binder at all — its annotation introduces it (Functions §4.2.1):

```hexagon
export let tag<a: Show>(x: a, y: b): String = ...
```

```ts
export declare function tagInt<b>(x: number, y: b): string;
export declare function tagString<b>(x: string, y: b): string;
// etc.: suffix elements come from `a` only
```

### 3.4 The zero-entry-point case: a stated exception to export correspondence *(reviewed and upgraded — see §17.2)*

If the specialization set is empty (the export has two or more constrained variables, or its one constrained variable has no fundamental candidates — e.g. a user constraint with no fundamental instances) **and** the §4 trigger is not met, the export contributes **no typed entry point to the foreign module surface at all**. This is **legal, not an error**, and it is doctrine, not an edge case (§1, last bullet):

- The export remains fully functional for its actual audience: **Hexagon consumers**, who import it, honor the constraint for their own types, and call it — the ordinary library pattern `export` exists to serve (Modules §1). A hard error here would forbid legitimate Hexagon-to-Hexagon code over a JS-surface concern, and has no Rewrite-Rule-compliant fixit (§11.7).
- The correspondence exception is narrower than it looks: the internal evidence-taking form may still appear in the emitted ESM as **plumbing** where cross-module dictionary access needs it (Modules §11.5) — outside `.d.ts`, unsupported. What is absent is the *typed, supported* surface.
- **Visibility obligations** (both binding): generated documentation must state that the export currently has no JavaScript entry points and what would create them (for an export with one constrained variable, a lawful fundamental instance or evidence completing a §4.1 assignment; for one with two or more, only evidence completing a §4.1 assignment); and the §10 build report must **list every zero-entry-point export by name**, so an author targeting JS consumers can inspect the truth at build time rather than discovering it from a missing import.
- Pre-registered v2 relief, if field evidence shows authors surprised: an **opt-in** "must be JS-callable" export annotation that turns this exact situation into the hard error, where the author has declared the intent the compiler would otherwise have to guess (§11.7).

---

## 4. The generic base-name edition: Algorithm G (normative)

### 4.1 The trigger *(corrected — see §17.1, §17.4)*

The base-name generic edition is emitted **iff** there exists at least one **complete, publicly obtainable evidence assignment** for the function's constrained variables, **whose component is non-fundamental where the function has exactly one constrained variable**. Precisely: an assignment of a **publicly nameable type** `Ti` to each specializing variable `vi` (a *type*, not a bare constructor — `Vector(String)` qualifies where `Vector` alone is not well-kinded) such that

1. for every `vi` and every `K ∈ C(vi)`, evidence for `K` at `Ti` is **publicly obtainable**, and
2. where the function has exactly one constrained variable, the type the assignment gives that variable is non-fundamental.

*Publicly obtainable* means there is a public **evidence expression** for it: a public handle per the exported-dictionaries public-evidence closure (FFI Part 9 §5), or a public factory applied to inputs that are themselves recursively publicly obtainable — e.g. `showVector(showString)` is the obtainable evidence for `Show` at `Vector(String)`.

- **Completeness is load-bearing.** The generic function requires evidence for *every* constrained variable; if any variable's constraints have no publicly obtainable evidence at *any* public type — fundamental or not — no JavaScript caller could lawfully call the edition, and it is not emitted. For ordinary prelude-constraint functions (`plus<a: Num>`) this rule coincides exactly with "some public non-fundamental instance exists", because fundamental evidence for prelude constraints is public (FFI Part 9 §3); the completeness condition matters only for multi-variable and user-constraint cases (§17.1).
- **Clause 2 is about the specializations, so it binds only an export with one constrained variable.** Such an export's named specializations (§3.2) are its entry points at the fundamental types its candidates admit, and the generic edition adds the non-fundamental ones; the clause binds it at a fundamental type outside its candidates too (§3.2 step 2). An export with two or more constrained variables has no specializations, so a complete assignment of fundamental types is a lawful call nothing else serves, and it triggers the edition: `shift<a: Bitwise, n: Integral>` has one at `(Int, Int)` (§13.4, test (l)). Where each of such an export's variables has a fundamental type honoring all of that variable's constraints, and those constraints are prelude constraints, their public handles complete an assignment (FFI Part 9 §3, §5), so the edition is emitted.
- **Private types and internal call sites never cause the edition to appear** (§5). Conversely, a qualifying public assignment causes it to appear **even if no Hexagon source instantiates `f` at those types** — JavaScript callers sit outside Hexagon call-site analysis.
- Adding the public instance that first completes a qualifying assignment adds the base-name export: an **additive ABI change** (§9). Removing the evidence that last sustains one removes it: breaking.

### 4.2 The edition's shape (by reference)

When triggered, the edition is exported under the **source base name** with the source parameters unchanged and constraint evidence as a **trailing suffix**, typed with constraint-qualified dictionary types and lowercase Hexagon-originated binders:

```ts
export declare function plus<a>(
  x: a,
  y: a,
  num: Num.Dictionary<a>,
): a;
```

Evidence ordering, dictionary type declarations, handle/factory homes, base constraint nesting, branding, and validation are **FFI Part 9's**; this document adds no rule to any of them and defers entirely.

---

## 5. Public capability, never internal call sites (normative)

The foreign export surface of a module is a function of exactly two inputs:

1. the module's **exported declarations** (Algorithm S), and
2. the **public instance graph** of the whole program (Algorithm G).

It is **never** a function of private types, unexported declarations, or which call sites exist in Hexagon source. Consequences, each normative:

- A private type honoring the constraint does not create the generic edition.
- An internal Hexagon call to `f` at any type creates nothing foreign.
- Removing every Hexagon call to `f` removes nothing foreign.
- Fundamental specializations exist unconditionally for eligible exports with one constrained variable (§3.2).
- §8.3's copies are compiler linkage, not foreign surface: which ones exist follows Hexagon's call sites, and no `.d.ts` names them.

---

## 6. Names: Algorithm N (normative)

### 6.1 The naming rule

```text
specialization name = source export name
                    ++ the fundamental type name at the specializing variable
```

- Type names are spelled exactly as the language spells them — `Nat`, `Int`, `Float`, `BigInt`, `Bool`, `String`, `Unit` — concatenated with no separator: `plus + Int → plusInt`.
- **Alpha-renaming type variables in source cannot change any generated name:** the suffix is a type name, never a variable spelling — consistent with the dictionaries note's ordinal-based ABI stance.
- Unconstrained variables contribute nothing (§3.3).
- **The source base name is reserved for the generic dictionary edition.** It is never used by a specialization, including when the edition is currently absent — reservation is what keeps the §4.1 trigger an *additive* ABI event.

### 6.2 Collisions are hard errors

A generated specialization name that collides with any explicit public export of the same module is a **hard compile error**:

```hexagon
export let plusInt(x: Int, y: Int): Int = x + y
export let plus<a: Num>(x: a, y: a): a = x + y
-- ERROR: generated specialization `plusInt` conflicts with exported `plusInt`;
--        rename one of the exports
```

Two **generated** names colliding (two eligible exports whose expansions produce the same identifier) is equally a hard error, naming both originating declarations and their type tuples *(normative clarification — see §13.1)*. **No silent mangling, numeric suffixing, or winner-by-source-order rule is permitted for ABI names** (rejected alternative §11.3). The fix is always a source rename, stated in the diagnostic. A specialization named as a public dictionary handle of its module (`areaInt`, from `export let area<a: Area>` beside `honor Area<Int>`) is FFI Part 9 §3.3's hard error, fixed by renaming the source export.

---

## 7. Worked example (single variable)

```hexagon
export let plus<a: Num>(x: a, y: a): a = x + y
```

Always-generated fundamental entry points (candidates(`a`) under `Num` = {Nat, Int, Float, BigInt}):

```ts
export declare function plusNat(x: number, y: number): number;
export declare function plusInt(x: number, y: number): number;
export declare function plusFloat(x: number, y: number): number;
export declare function plusBigInt(x: bigint, y: bigint): bigint;
```

```js
export function plusNat(x, y) {
  return x + y;
}
export function plusInt(x, y) {
  return x + y;
}
export function plusFloat(x, y) {
  return x + y;
}
export function plusBigInt(x, y) {
  return x + y;
}
```

If (and only if) a public non-fundamental `Num` instance exists — public `Rat` plus its public handle `numRat` — the module additionally exports the §4.2 generic edition. JavaScript sees:

```ts
plusInt(10, 20);
plusFloat(1.5, 2.5);
plusBigInt(10n, 20n);
plus(half, third, numRat);       // only with the public Rat evidence in the graph
```

---

## 8. Required emission versus optimizer freedom

### 8.1 Required (normative; the ABI)

1. **Every lawful specialization is a public named ESM export** appearing in the module's `.d.ts`, with the deterministic §6 name and the §2.3 faces.
2. **Direct bodies, dictionary-free.** A specialization's call path contains **no dictionary construction, passing, or member dispatch**. It is the concrete emission the existing specs already fix for that type — e.g. a `Num<Int>` body emits native `+`; an `Eq<Float>` body emits the SameValueZero form `a === b || (Number.isNaN(a) && Number.isNaN(b))` or its `$hex` helper (Decisions Batch §1.5); `fromNat` erases (Numeric Literals §5).
3. **Specializations are not wrappers over the generic edition** (rejected alternative §11.2). Calling one never touches evidence.
4. **Observable behaviour** of `fX(args)` is exactly `f` instantiated at `X` per the language semantics — same result, same exceptions, same evaluation order.
5. **The generic edition, when triggered, is exported under the base name** with trailing evidence per the dictionaries note; when not triggered it is absent, and the base name exports nothing.
6. **Determinism:** the foreign export set and every name in it are a pure function of the module's exported declarations and the public instance graph (§5); §8.3's linkage copies sit outside it. Two compilations of the same program produce identical foreign surfaces.
7. **A specialization's source map and its generated documentation identify it:** the source map maps its code to its originating Hexagon declaration (Source Maps §4), and the generated documentation names that declaration and its fundamental type tuple. A type is no place in the source, so a source map carries none.
8. **Semantic correctness never depends on tree shaking.** Bundlers *may* drop unused named specializations; the compiler must emit a correct module without assuming they will.

### 8.2 Optimizer freedom (non-normative; bounded by §8.1)

- **Fragment sharing:** specializations may share private implementation fragments — including one shared function re-exported under several names where bodies coincide (`plusInt`/`plusFloat`) — provided the observable emission stays direct and no dictionary dispatch is reintroduced on any shared path.
- **Inline vs helper:** per-site choice between inline expressions and on-demand `$hex` prelude helpers, per the existing emission doctrine (Decisions Batch §1.5, Unions §6.4).
- **Internal call sites are a separate question entirely.** A concrete internal call `plus(20, 22)` may emit `20 + 22`; it need not call exported `plusInt`, nor route through any export. Internal known-concrete calls emit the best direct code available; genuinely polymorphic internal functions carry trailing evidence (dictionaries note §1). Export generation and internal expression optimization never constrain each other.
- Ordering of exports in the emitted file, doc-comment placement, and `.d.ts` formatting are unconstrained.

### 8.3 Copies on demand for Hexagon's own calls (normative)

An exported function with two or more constrained type variables has no specializations (§3.2). Hexagon's own calls to it reach *copies* instead. A **copy** is a dictionary-free instantiation of such an export at one tuple of fundamental types. It is not a specialization: it has no §6 name, and it is not foreign surface (§5).

1. **Which calls.** Subject to item 2, a Hexagon call that instantiates each of the export's constrained variables at a fundamental type — in source, or in the instantiated body of a specialization or of another copy — reaches a copy at exactly that tuple, or emits that copy's body inline (§8.2). Decision 18 governs every other call.
2. **Which copies.** A copy exists only at a tuple that some item-1 call uses, and only where each of its types is among `candidates(vi)` under §3.2 step 2's judgment; a call at a tuple outside the candidates keeps trailing evidence. None is emitted at any other tuple: a program that calls `Map.max` only at `(Int, String)` gets at most one copy of it. §8.2's fragment sharing applies to copies as it does to specializations.
3. **Their bodies** obey §8.1 items 2 and 4: direct, with no dictionary construction, passing or member dispatch, and observably the export instantiated at that tuple.
4. **Their linkage.** A copy is emitted in the declaring module, whose unexported bindings its body may need; a prelude module's emitted text therefore depends on the program's calls (Packages §5.1). It takes a reserved `__` spelling (Lexer §3.2), distinct from every other name the module emits. Hexagon importers bind it, as they bind the internal trailing-evidence edition (FFI Part 7 §7). It is compiler linkage, outside the published foreign contract: no `.d.ts` declares it, and a JavaScript module that imports it anyway steps outside the boundary contract (FFI Part 1 §3.1).

---

## 9. ABI events

1. Fundamental specializations are public named ESM exports appearing in `.d.ts`; their names are deterministic under §6. Renaming the source export renames every specialization: **an ABI event**.
2. **Adding or removing a constraint** on an eligible export, or changing the fundamental set (§2.2 review), may add or remove specializations: **an ABI event**. Constraining a second type variable removes every specialization the export had, leaving the generic edition, when §4.1 triggers it, as its only entry point (§3.2), and it can add that edition on fundamental evidence alone (§13.4); removing that constraint restores the specializations, and can remove the edition.
3. **Adding or removing a lawful fundamental instance for an existing constraint** may add or remove named specializations — even when neither the constraint declaration nor the fundamental set changes (`candidates(vi)` moves, §3.2): **an ABI event**.
4. **The first complete qualifying evidence assignment** (§4.1) adds the base-name generic edition: an **additive** ABI event. Removing the evidence that sustains the **last** qualifying assignment removes it: a **breaking** ABI event.
5. Constraint-*member* changes affect the dictionary ABI (owned by the dictionaries note) but need not change any specialization name.
6. The pre-v1 fundamental-set review (§2.2) is the last free moment for set changes; afterwards §2's set is frozen ABI input.

---

## 10. Code-size acceptance (binding on the implementation)

Specializations are accepted **with instrumentation as the condition**:

- The compiler must **make available, per emitted module, the emitted JS size and `.d.ts` size attributable to generated specializations and to §8.3's copies** (count and bytes), so real exported APIs produce the field evidence the revisit bar (§12.2) requires. The same report must **list every zero-entry-point export** (§3.4) — the visibility half of that exception's bargain.
- **"Report" means a compiler-generated report or build metadata, produced via an instrumentation/reporting mode** — normal builds need not print byte accounting to the terminal. The obligation is that the information exists and is one flag away, not that every build is noisy.
- No threshold is enforced in v1. Any future cap, opt-in annotation, or grouping scheme enters by explicit design decision against that measured evidence — never as a silent optimizer behaviour (§3.2, §11.5).

---

## 11. Rejected alternatives (do not re-litigate)

### 11.1 Representation-heuristic fundamental set

Admitting `Date`, `Array`, `Nullable`, or "anything small/native" to the set by runtime-representation reasoning. Rejected: the set is a language category with ABI consequences; a heuristic set drifts with engines and imports permanent names from temporary performance facts. The §2.2 review admits members only by language-design decision.

### 11.2 Specializations as wrappers over the generic edition

`plusInt = (x, y) => plus(x, y, numInt)`. Rejected: reintroduces dictionary dispatch on exactly the entry points whose reason to exist is its absence; also couples the specializations' existence to the generic edition's (which is conditional). Fragment sharing that preserves direct emission remains permitted (§8.2).

### 11.3 Silent collision handling

Mangling, numeric suffixes, or winner-by-source-order when a generated name collides. Rejected for ABI names without qualification: a silently renamed export is a silently broken consumer. Collisions are hard errors with a rename fixit (§6.2).

### 11.4 Per-user-type named-export explosion

Generating `plusRat`, `plusCustomer`, … for public user types. Rejected, permanently: user types are unbounded and the surface would grow with the ecosystem rather than the language; public user instances compose through the **one** generic dictionary edition. (This is the load-bearing half of the hybrid: the closed set bounds the named surface.)

### 11.5 Optimizer-imposed combination caps

Any implicit limit on the Cartesian product. Rejected: the export surface is ABI (§8.1.6) and must be a deterministic function of declarations and the public graph; a size-triggered cap would make the foreign API depend on codegen internals. Caps, if ever, arrive by explicit design against §10's measurements; §3.2's one-variable rule is such a design (§11.9).

### 11.6 Call-site-driven export surface

Emitting specializations or the generic edition only where Hexagon source instantiates the function. Rejected: JS callers are invisible to call-site analysis; the surface would flap under private refactors, violating §5. Public capability is the only trigger. §8.3's copies do follow call sites, and do not reopen this: they are linkage for Hexagon's own calls, never foreign surface.

### 11.7 Hard error on zero-entry-point exports

Rejecting `export let f<a: MyConstraint>(...)` at compile time when no foreign entry point results ("cannot expose `f` to JavaScript: …"). Considered on review (§17.2) and rejected: **`export` is the language's only cross-module visibility mechanism** (Modules §1), and its primary audience is Hexagon consumers — the error would forbid ordinary Hexagon-to-Hexagon library exports over a JS-surface concern the author may not have. It also fails the Rewrite Rule (Sol-review closure §E.2): no local, mechanical rewrite preserves the Hexagon-side intent ("remove `export`" breaks Hexagon consumers; "add a fundamental instance" may be meaningless for the constraint) — and a restriction with no rewrite is returned to design by that rule's own converse. The legitimate concern — an author targeting JS silently getting nothing — is served instead by §3.4's two visibility obligations, with the **opt-in must-be-JS-callable annotation** pre-registered as v2 relief: the hard error exactly where the intent it enforces has been declared.

### 11.8 Unconditional generic edition

Always emitting the base-name edition, even with no public usable non-fundamental evidence. Rejected: it would export a function whose required evidence arguments no JS caller can lawfully obtain — a dead, misleading entry point. Conditional emission keeps the surface honest, and the trigger is additive when the first public instance arrives (§4.1). §4.1's trigger for an export with two or more constrained variables (§17.4) does not reopen this: it still requires a complete publicly obtainable assignment, so every edition it emits has a lawful call.

### 11.9 The full Cartesian product for multiple constrained variables

A specialization for every combination of fundamental candidates across two or more constrained variables. Rejected on measurement: `Map.max<k: Ord, v: Ord>` and `Map.min` came to 49 specializations each, which with the tuple dictionaries they need was most of the emitted `Map.js`, and the product grows up to seven to the power of the variable count. No colleague language pre-generates a product: Rust, MLton, .NET, Swift, GHC, Julia and C++ copy only for the types a program uses, and where a library offers copies to callers it cannot see, its author names the types (GHC's `SPECIALIZE`, Swift's `@_specialize`, C++ explicit instantiation). A bundler's tree shaking drops unused specializations, but §8.1 item 8 forbids relying on it, and unbundled output keeps every specialization.

### 11.10 A generic-only foreign surface for every export

Publishing every constrained export through its generic edition alone, with copies on demand for Hexagon's calls only. Rejected for one-variable exports: a JavaScript caller then passes evidence on every call, and once the generic body has run at more than one type its dictionary calls stay indirect — a tight `Num` loop measured about six times slower than its specialization. One-variable specializations grow linearly and keep the zero-cost promise where most constrained exports live; the generic-only surface is kept exactly where the product would have been (§3.2).

---

## 12. Revisit bars (recorded, binding on future sessions)

1. **Fundamental set:** one pre-v1 inventory review (§2.2), by language category, decision recorded here. After freeze, changes are §9.2 ABI events.
2. **The one-variable rule** (§3.2): revisit only with §10's measured output from real exported APIs.
3. **Naming:** revisit only on demonstrated collision frequency or unusable generated identifiers in the field.
4. **Never** make the public surface depend on private/internal call sites (§5 — a doctrine bar, not a revisit bar).
5. **Never** replace the generic dictionary edition with automatic per-user-type export explosion (§11.4).

---

## 13. Recorded clarifications and tensions (for Sol / the FFI consolidation)

### 13.1 Normative clarifications this promotion added to the note

Three gaps in the proto-note required rules to make the algorithms total; each is decided above in the only direction consistent with the note's own doctrine, and each is **flagged here for review** rather than silently interpolated:

1. **Unconstrained type variables do not specialize** and contribute no suffix element (§3.3) — forced by "dictionary-free" (they carry no evidence to erase).
2. **The zero-entry-point case is legal**, with visibility obligations, not an error (§3.4) — *reviewed: upgraded from algorithmic edge case to a stated doctrine exception to export correspondence, hard-error alternative rejected with reasons (§11.7, §17.2)*.
3. **Generated-vs-generated name collisions are hard errors** naming both origins (§6.2) — the note stated only the generated-vs-explicit case.

### 13.2 Contradictions with landed specs, recorded — not resolved here

1. **Constraints §6.4's former blanket claim** that nothing constraint-shaped appears in `.d.ts` is refined by FFI Part 9: generic editions expose evidence parameters and public instances expose handles/factories; monomorphic exports and Hexagon source remain dictionary-free. The refinement has been applied to Constraints §6.4.
2. **Modules §11.5's former plumbing-only claim** is likewise refined: public handles/factories (`signedRat`, `showVector`) are stable generated exports independent of current consumption under Part 9's public-evidence closure. The refinement has been applied to Modules §11.5.
3. **Constraints §6.1's former leading-parameter convention** for internal dictionary passing is superseded by FFI Part 9's trailing maximal-evidence suffix. Constraints §6.1 now records that refinement; this document merely depends on it for §4.2.

### 13.3 Deferred edge

Exported constrained-polymorphic **non-function values**, should generalization ever produce one, are unhandled here (§3.1) and belong to the FFI consolidation.

### 13.4 Fundamental evidence alone triggers the generic edition of an export with two or more constrained variables

§4.1's clause 2 asks for a non-fundamental component only of an export with one constrained variable, whose specializations already serve the fundamental types. An export with two or more constrained variables has no specializations (§3.2), so for it a complete assignment of fundamental types is enough. In the prelude, `Integral` is honored only at `Nat`, `Int` and `BigInt`, and `Bitwise` only at `Int` and `BigInt`, so a program that adds no public instance of either has no non-fundamental evidence for `export let shift<a: Bitwise, n: Integral>(x: a, by: n): a`. Its generic edition is triggered by `(Int, Int)`, with `bitwiseInt` and `integralInt`, and is its JavaScript entry point. Without it, `shift` would have no JavaScript entry point although every dictionary a call needs is public. §11.8's standard, that no edition is emitted without a lawful complete call (§17.1), still holds: completeness binds every export, and only the non-fundamental condition is lifted. Acceptance test (l) pins the case.

---

## 14. Diagnostics checklist

| Situation | Error / behaviour |
|---|---|
| Generated specialization collides with an explicit public export | **hard error:** "generated specialization `plusInt` conflicts with exported `plusInt`; rename one of the exports" |
| Two generated specializations collide | **hard error** naming both originating declarations and their type tuples; fixit: rename one source export |
| Eligible export with an empty specialization set (§3.4) and no §4 trigger | legal — a stated exception to export correspondence (§3.4); generated documentation states the export has no JavaScript entry points and what would create them; the §10 build report lists it by name |
| Generic edition absent on an export with one constrained variable (no public usable non-fundamental evidence) | not an error; generated documentation points JS callers to the named fundamental specializations (dictionaries note §11.6) |
| JS caller passes evidence to a specialization / omits evidence on the generic edition | dictionaries-note territory (its §11); no rule added here |
| Non-exported constrained function | no foreign surface, no diagnostic — nothing about this spec applies |

---

## 15. Decisions log

| # | Decision | § |
|---|---|---|
| 1 | Hybrid surface doctrine: named dictionary-free fundamental specializations + conditional base-name generic edition; private/internal never affects the public surface | §1, §5 |
| 2 | **Closed fundamental set: `Nat`, `Int`, `Float`, `BigInt`, `Bool`, `String`, `Unit`** — a language category, never a representation heuristic | §2.1, §11.1 |
| 3 | One explicit pre-v1 fundamental-set inventory review; additions only by language-design decision | §2.2 |
| 4 | Algorithm S: per-variable fundamental candidates by ordinary lawfulness; specializations **only for an export with exactly one constrained variable** (decision 21), unconditional for those exports | §3.2 |
| 5 | Unconstrained type variables stay generic binders; no suffix element *(clarification, flagged §13.1)* | §3.3 |
| 6 | Zero-entry-point case legal — a **stated doctrine exception to export correspondence** (`export` promises Hexagon visibility; the foreign typed surface is this spec's); documentation + build-report visibility obligations; hard-error alternative rejected; opt-in must-be-JS-callable annotation pre-registered v2 — corrected, §17.2 | §1, §3.4, §11.7 |
| 7 | Algorithm G: generic edition iff a **complete, publicly obtainable evidence assignment** exists for all constrained variables with **at least one non-fundamental component** (nameability-based, recursively obtainable); coincides with the simpler per-variable reading for prelude constraints; additive when first completed — corrected, §17.1; the component condition binds only an export with one constrained variable (decision 22) | §4 |
| 8 | Algorithm N: base name ++ the specializing variable's fundamental type name; alpha-renaming can never change a name; **base name reserved** for the generic edition even while absent | §6.1 |
| 9 | **All generated-name collisions are hard errors**; no mangling/suffixing/source-order winners for ABI names | §6.2, §11.3 |
| 10 | Required emission: direct dictionary-free bodies (never wrappers over the generic edition), deterministic surface, semantic equivalence, source-map/doc attribution, no tree-shaking dependence | §8.1 |
| 11 | Optimizer freedom bounded: fragment sharing and inline/helper choice allowed; **internal call sites are a separate question** and never route through exports by requirement | §8.2 |
| 12 | Lowercase Hexagon-originated `.d.ts` binders (`a`, `b`, `k`, `v`) throughout generated signatures; dictionary details owned by FFI Part 9 | §4.2, Scope |
| 13 | ABI events enumerated: constraint/set changes, first-public-instance additivity, rename ripple; member changes are dictionary-ABI only | §9 |
| 14 | **Code-size acceptance:** per-module measurement of the JS/`.d.ts` size of specializations and §8.3's copies is a binding implementation obligation; caps only ever by explicit design against that evidence | §10, §12.2 |
| 15 | Per-user-type export explosion rejected permanently; user types share the one generic edition | §11.4 |
| 16 | Constraints §6.4 / Modules §11.5 wording contradictions recorded for the FFI consolidation, unresolved here | §13.2 |
| 17 | `Bool` remains fundamental **by enumeration** after #147's prelude-union reclassification — membership is a language category, not type classification; Algorithms S/G/N unaffected; face `boolean` unchanged (now grounded in the Unions §6.2 pin) | §2.1, §2.3 |
| 18 | **§8.2's known-concrete freedom is taken as the implementation's standing choice** (#440): an internal call to an exported constrained declaration whose constrained variables all instantiate at fundamental types emits the Algorithm N specialization by name, or for an export with two or more constrained variables §8.3's copy (decision 21), where one exists (§3.2 step 2; §8.3 item 2) — no evidence, no generic edition; every other internal site (any type variable in play, any non-fundamental concrete instantiation, any unexported callee) keeps trailing evidence. The direction is the permitted converse of §5's bar and §11.6's rejection: call sites here *consume* an unconditional specialization, or create a §8.3 copy, which is linkage and not surface; the export surface still never depends on call sites | §5, §8.2, §11.6 |
| 19 | **The candidates judgment at `Unit` and `Bool`:** `Unit`'s lawful instances are exactly the automatic structural ones (today `Eq`/`Ord`/`Show`/`Hash`) and no `honor` can name it — never a candidate for a user constraint; `Bool` derives its own four in its declaring module and is otherwise an ordinary instance head — like every non-`Unit` fundamental, a user constraint reaches it from the constraint's own module | §3.2 |
| 20 | *(#876)* Specializations and the base-name generic edition whose signatures name a captured foreign collection are published as FFI Part 7 §7 occasion 4's stable export wrappers; names and §8.1's ABI unchanged | §4.2, §8.1; Part 7 §7 |
| 21 | *(#1438, ruled by James 2026-11-02)* **The one-variable rule replaces the full product:** an export with two or more constrained variables has no specializations and reaches JavaScript through its generic edition when §4.1 triggers it, which fundamental evidence alone can (decision 22); Hexagon's own calls to it at fundamental tuples reach dictionary-free `__` linkage copies, at most one per tuple used (§8.3). The product (§11.9) and a generic-only surface for every export (§11.10) are rejected | §3.2, §8.3, §11.9, §11.10, §13.4, §17.3 |
| 22 | *(§13.4, ruled by James 2026-11-02)* **Fundamental evidence alone triggers the generic edition of an export with two or more constrained variables:** §4.1's non-fundamental clause binds only an export with one constrained variable, whose specializations serve the fundamental types; completeness binds every export | §4.1, §13.4, §17.4 |

---

## 16. Acceptance tests (golden: exported surface, `.d.ts`, emitted JS, diagnostics)

```
-- (a) Single constrained variable: unconditional specializations, direct bodies
export let plus<a: Num>(x: a, y: a): a = x + y
-- exports (no public non-fundamental Num in graph):
--   plusNat, plusInt, plusFloat, plusBigInt (and nothing under the name `plus`)
--   plusInt emits: export function plusInt(x, y) { return x + y; }
-- No dictionary object, parameter, or member access appears in any of the four.

-- (b) Required emission is the concrete semantics, per type
export let same<a: Eq>(x: a, y: a): Bool = x == y
--   sameInt emits:    x === y
--   sameFloat emits:  x === y || (Number.isNaN(x) && Number.isNaN(y))
--                     (or the __floatEquals helper — Decisions Batch §1.5)
-- The two bodies differ: proof the specializations are direct emissions, not
-- one shared generic body behind two names.

-- (c) Generic edition appears exactly on public evidence (additive ABI)
-- program 1: record Rat = ... (private)  → no `plus` export, (a)'s surface only
-- program 2: export record Rat ... ; honor Num<Rat> = ... (public type, lawful instance)
--   → `plus` base-name edition appears:
--     export declare function plus<a>(x: a, y: a, num: Num.Dictionary<a>): a;
--   and plusNat/plusInt/plusFloat/plusBigInt are unchanged (names, signatures, bodies).

-- (d) Internal calls never shape the surface
let internal = plus(20, 22) -- emits: const internal = 20 + 22;
-- No Hexagon call to plus at Float exists anywhere; plusFloat is exported anyway.
-- A private type honoring Num changes nothing foreign.

-- (e) Two constrained variables: no specializations; generic edition; copies on demand
export let combine<a: Show, b: Eq>(x: a, y: b): String = ...
-- No combineIntInt, combineIntString, ... is exported or declared.
-- Publicly obtainable Show and Eq evidence exists (fundamental handles such as
-- showInt and eqString complete an assignment, §4.1), so the generic edition
-- is the foreign entry point:
--   export declare function combine<a, b>(x: a, y: b, showA: Show.Dictionary<a>,
--                                         eqB: Eq.Dictionary<b>): string;
-- An internal call combine(1, "x") calls a dictionary-free `__` copy at
-- (Int, String), emitted in combine's module, absent from the .d.ts; with no
-- internal call at (Float, Bool), no copy at (Float, Bool) exists.

-- (f) Unconstrained variables stay generic
export let tag<a: Show>(x: a, y: b): String = ...
--   export declare function tagInt<b>(x: number, y: b): string;
-- one suffix element only; `b` is a lowercase binder in .d.ts.

-- (g) Collision: hard error, no mangling
export let plusInt(x: Int, y: Int): Int = x + y
export let plus<a: Num>(x: a, y: a): a = x + y
-- ERROR: generated specialization `plusInt` conflicts with exported `plusInt`;
--        rename one of the exports

-- (h) Zero-entry-point case: legal, visible, and still a working Hexagon export
export constraint Weighty<a> = weight(x: a) -> Float -- no fundamental instances
export let heaviest<a: Weighty>(xs: Vector(a)): Option(a) = ...
-- with no public non-fundamental Weighty instance: no foreign typed entry
-- points. Not an error: another Hexagon module may import this one, honor
-- Weighty<Grams>, and call `Lib.heaviest` — that is what `export` is for.
-- Obligations checked: generated docs state the absence and the two ways an
-- entry point would appear; the §10 build report lists `heaviest` by name.

-- (i) Determinism / ABI stability
-- Recompiling an unchanged program yields byte-identical export names and .d.ts
-- signatures for all generated entry points. Alpha-renaming `a` to `t` in source
-- changes nothing foreign.

-- (j) Attribution and measurement (harness obligations, not goldens)
-- A specialization's source map maps it to its originating declaration, and
-- its generated docs name that declaration and its type tuple (§8.1.7). The
-- build reports per-module JS and .d.ts bytes attributable to specializations
-- and §8.3's copies (§10).

-- (k) Trigger completeness: one uncallable variable blocks the edition (§17.1)
export constraint Weighty<a> = weight(x: a) -> Float -- no fundamental instances
export let describe<a: Show, b: Weighty>(x: a, y: b): String = ...
-- Publicly obtainable Show evidence exists (e.g. showInt); but with no
-- publicly obtainable Weighty evidence for ANY public type, no complete
-- assignment exists → no `describe` generic edition. (Specializations: none
-- either — it has two constrained variables (§3.2) — so this export has no
-- foreign entry points, per §3.4.)
export record Grams = { n: Float }
honor Weighty<Grams> = ... -- public type, lawful instance
-- Now complete assignments exist (e.g. a=Int via showInt, b=Grams via its
-- public Weighty handle, FFI Part 9 §3) → the `describe` generic edition
-- appears. Additive.

-- (l) Two constrained variables, fundamental evidence only (§13.4)
export let shift<a: Bitwise, n: Integral>(x: a, by: n): a = ...
-- No specializations (§3.2). No public non-fundamental Bitwise or Integral
-- instance is in the graph, but (a=Int, n=Int) is a complete assignment of public
-- evidence (bitwiseInt, integralInt), so §4.1 triggers the generic edition:
--   export declare function shift<a, n>(x: a, by: n, bitwiseA: Bitwise.Dictionary<a>,
--                                       integralN: Integral.Dictionary<n>): a;
-- `shift` is not a zero-entry-point export (§3.4).
-- An internal call shift(1, 2) still reaches a dictionary-free copy (§8.3).
```

---

## 17. Correction records

Applied **in place** above; the corrected section is marked. §17.1 and §17.2 come from the July 2026 pre-landing review; later records are dated. Recorded per house rule: defect origin, rationale, rejected alternative marked do-not-relitigate.

### 17.1 Algorithm G: the trigger requires a complete evidence assignment (§4.1 corrected)

- **Defect:** §4.1 originally triggered the generic edition when *any one* constrained variable had usable public non-fundamental evidence, asserting the other variables could never block because fundamental dictionaries are public. The assertion is false for user constraints: in `combine<a: CustomA, b: CustomB>` with public non-fundamental `CustomA` evidence but no publicly obtainable `CustomB` dictionary for **any** type (a user constraint need not have fundamental instances at all), the emitted edition would require evidence no JavaScript caller can lawfully obtain — exactly the dead, misleading entry point §11.7 rejects the unconditional edition for.
- **Origin:** over-generalizing from the prelude constraints, whose fundamental handles are always public; "always dischargeable" was true of `Signed`/`Eq`/`Show` and silently universalized to all constraints.
- **Correction:** the trigger is existence of at least one **complete, publicly obtainable evidence assignment for all constrained variables, with at least one non-fundamental component** (§4.1). For single-variable prelude-constraint exports this coincides exactly with the previous reading; only multi-variable and user-constraint cases change — from emitting an uncallable export to emitting nothing. Acceptance test (k) pins the case.
- **Rejected alternative (do not relitigate):** the per-variable trigger ("any one variable has public non-fundamental evidence"), and any variant that can emit a generic edition lacking a lawful complete call — both fail §11.7's own honesty standard.
- **Credit:** Sol.

### 17.2 The zero-entry-point export: upgraded from edge case to stated doctrine exception (§1, §3.4 corrected; §11.7 added)

- **Defect:** §3.4 presented "an `export` with no foreign entry point" as a legal algorithmic edge case with a documentation note. The reviewer identified what was actually at stake: it conflicts with the export-correspondence reading of Modules §11.1 (a Hexagon export corresponds to an ESM export), and a user can explicitly write `export` and silently receive no JavaScript surface — a fact the document neither elevated to doctrine nor made visible at build time.
- **Origin:** treating the case as a totality obligation of Algorithm S (make the function total, move on) rather than as a decision about what `export` *means* at the foreign boundary.
- **Correction:** the reviewer's primary recommendation — a hard compile error — was **evaluated and rejected** (§11.7): `export` is the language's only cross-module visibility mechanism and its contract runs to Hexagon consumers, for whom such an export is fully functional; the error would forbid ordinary Hexagon-to-Hexagon library code, and no Rewrite-Rule-compliant fixit exists (Sol-review closure §E.2 returns such a restriction to design). The reviewer's alternative — deliberate acceptance, **recognized as a stated exception to export correspondence** — is adopted in full: doctrine bullet added (§1: "Hexagon `export` promises Hexagon visibility; the foreign typed surface is this spec's"), the correspondence exception scoped precisely (plumbing exports per Modules §11.5 already sat outside `.d.ts`; what may be absent is the typed, supported surface), and the silent-nothing concern answered with **two binding visibility obligations** (generated-docs statement + named listing in the §10 build report) plus a pre-registered v2 opt-in must-be-JS-callable annotation that provides exactly the recommended error where the author has declared JS-facing intent.
- **Rejected alternative (do not relitigate):** the unconditional hard error on zero-entry-point exports (§11.7). Revisit only via the pre-registered opt-in annotation, on field evidence of author surprise.
- **Credit:** Sol (the finding and the exception framing); the disposition between his two offered resolutions is this document's, per the Rewrite Rule.

### 17.3 The full product replaced by the one-variable rule (2026-11-02, #1438; §1, §3.2 revised; §8.3, §11.9, §11.10, §13.4 added)

- **Finding:** the first real exports with two constrained variables, `Map.max<k: Ord, v: Ord>` and `Map.min` (Collection Combinators §13), measured 49 specializations each on main at `d9a5f9c2`. Those specializations and the 27 KB of tuple `Ord` dictionaries they need came to about 41.7 KB of the 52.7 KB the module grew, taking `Map.js` from 22,076 B to 74,746 B. That is the measured output of a real exported API which §12.2's Cartesian-expansion bar then required.
- **Origin:** the product was accepted provisionally, with instrumentation as the condition (§10 as it then read), before any real export had two constrained variables.
- **Correction:** ruled by James on 2026-11-02. One-variable exports keep every lawful fundamental specialization. Exports with two or more get none, and reach JavaScript through the generic edition when §4.1 triggers it. Hexagon's own calls to them at fundamental tuples get copies on demand (§8.3). The ruling's "Hexagon's own calls get copies on demand" is read as covering exactly the calls that lost their specializations: a one-variable export's calls reach its specializations (decision 18), and calls at other types keep evidence.
- **Rejected alternatives (do not relitigate):** the full product (§11.9): esbuild's tree shaking was measured to drop every unused specialization, so its cost fell on unbundled output, which tree shaking cannot reach. A generic-only surface for every export (§11.10): a JavaScript call through a generic edition measured about six times slower on arithmetic once the edition had run at several types.

### 17.4 Fundamental evidence counts for an export with two or more constrained variables (2026-11-02; §1, §4.1 revised; §13.4 restated; §9, §11.8, §16 (e), (k), (l) amended)

- **Finding:** under the one-variable rule (§17.3), an export with two or more constrained variables has no specializations. Read for every export, §4.1's clause 2 then left `shift<a: Bitwise, n: Integral>`, in a program adding no public `Bitwise` or `Integral` instance, with no JavaScript entry point at all, although `bitwiseInt` and `integralInt` are public and complete a lawful call.
- **Origin:** clause 2 was written when every fundamental assignment had a specialization, to make the generic edition add only what the specializations did not cover. §17.3 removed the specializations of such exports and left the clause reading as before.
- **Correction:** ruled by James on 2026-11-02. Clause 2 binds only an export with one constrained variable. For an export with two or more, any complete publicly obtainable assignment triggers the edition. Completeness (§17.1) binds every export.
- **Rejected alternative (do not relitigate):** keeping clause 2 for every export, which leaves such an export with no foreign entry point while every dictionary a call needs is public; §3.4's visibility obligations would report the gap without closing it.
