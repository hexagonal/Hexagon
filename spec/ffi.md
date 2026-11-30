# Hexagon FFI: Consolidation and Conformance (Part 12)

**Status:** Decided and promoted after Sol review (July 2026). Drafted per `spec/notes/ffi-roadmap.md` Part 12; the draft's two bounded open questions and the naming-audit finding were resolved at promotion review and are recorded closed in §§11–12: the generated `Hex` alias uses **first-free numeric suffix probing** against every top-level identifier a module's items can put in its `.d.ts` (§11.1); Foreign Enums' `fromJsT` **keeps `Option`**, with the precise boundary between `Option` and the decoders' thrown `JsConversionError` stated (§11.2); and the `NullableCase`/`JsKind` constructor collision is resolved by **qualified-only prelude exposure of both unions' constructors** (§12; extended for #511 to Part 11's other two utility unions). Reconciliation corrections applied in place: the ESM invariant admits inbound `default fun`/`default let` bindings (§5.8); the checked-failure invariant permits explicitly owned `Option` projections (§5.10); Part 6's deferral is callback-*visible* `this` (§2, §9.2); stdlib obligations are split from ship-versus-defer candidates (§9.1); the `.d.ts` conformance row scopes the `Hex` import to need (§8). This document remains an **index, reconciliation layer, and conformance matrix — not a redesign and not a concatenation**.
**Revised 2026-11-03 (#1447):** the `JsValue` row of §8's matrix follows Part 11's kept looks (Part 11 §3, §4.2).
**Scope:** Authority and reading model; component index; consolidated terminology; surface ownership router; cross-part invariants; master representation/face summary; the assembled diagnostic and acceptance matrices; consolidated deferrals; companion discharges; the closed review resolutions; the global naming audit.
**Not in scope:** any new FFI semantics (Parts 1–11 and Foreign Enums own everything); corpus-wide archival/removal of drafting history (`spec/notes/v1-spec-consolidation-plan.md`'s later consolidation, not this closeout); the stdlib listing (debts routed there are enumerated in §9.1, not designed here).

---

## 1. Authority and reading model

- **Parts 1–11 and `ffi-foreign-enums.md` remain normative.** They are not pasted here and are not demoted. The promotion amendments named in §§11–12 have been recorded in their owning parts, so this file introduces no parallel rule.
- **`ffi.md` is the canonical FFI entry point**: start here, follow the ownership map (§4) to the part that owns the question, and read detail there. Where two parts state the same rule, §5 names the single authoritative owner; the other statement is a restatement and yields to it.
- **Precedence within the corpus:** a part's own scope is authoritative for its topic; correction records and review-resolution sections (each part's §-stable practice) supersede the corrected text they annotate; this index supersedes nothing.
- Component (non-FFI) specs cited throughout — Exceptions, Modules, Unions, Products, Functions, Operators, Loops, Collections Parts 1–5, Constraints, Method Syntax — remain authoritative for their own subject matter exactly as each part records.

## 2. Component index

| Part | Topic | File | Principal surface / decision | Key dependencies | Deferrals / exported debts |
|---|---|---|---|---|---|
| 1 | Boundary doctrine & type mapping | `ffi-part1-boundary.md` | trusted-declaration doctrine; four categories (the captured foreign collection replacing the borrowed view, #876); master table; nested-adapter hard error (§5.3); the capture walk, its positions and six refusals (§5.4); numeric trust; `JsError` door; `Hex` namespace, `Hex.Range` | Exceptions §6; Primitive Types; Loops §8 | `Hex`-alias scheme (**resolved**, §11.1 here); async/Promise semantics |
| 2 | `Nullable` & captured `Array` | `ffi-part2-nullable-array.md` | zero-wrapper `Nullable` + idempotence; `NullableCase`/`toCase`; captured `Array` — snapshot at every crossing, both directions (#876); accessor pair; `.length` rewrite error; conversion suite | Part 1; Collections Parts 1/3/5 | flow narrowing (language deep dive); default parameters |
| 3 | `Seq` interoperation; the raw `Stream` crossing (#355, §14 there) | `ffi-part3-seq.md` | one-iterator memoizing adapter; fresh adapter per crossing, no identity cache; replayable export; no deterministic disposal; `Stream(a)` crosses raw — per-pull shim, no memoization, no identity promise | Part 1 §2.3/§5.3; Loops §6; `stream.md` | async iteration; callback-position adapters; resource-managed disposal (the single-pass type itself now exists — `stream.md`) |
| 4 | `extern` modules & bindings | `ffi-part4-extern-bindings.md` | `extern from` block; foreign-name-first `as`; `fun`/`let` split; `type`; `default`; `extern import`; elision rule; `extern let` stability | Part 1; Modules §2–§3/§8.1 | globals; CommonJS; overloads; rest; string export names; generics (family) |
| 5 | Receiver members & classes | `ffi-part5-extern-classes.md` | `method`/`get`/`set` subject-first; fresh-read rule; honest-`Unit` set; stable convention-preserving wrappers; `extern class` = opaque type + flat companions; `new as create`; statics; all-or-nothing visibility; dot-call reach | Parts 1/4; Method Syntax | typed upcasts across foreign inheritance; symbol-keyed members; selective visibility; subclass-dependent APIs |
| 6 | Functions & callbacks | `ffi-part6-functions-callbacks.md` | identity calling convention; exact arity / no runtime validation; `Unit` discarding rule; exception round trips; representation-direct callbacks with same-object identity, plus conversion wrappers (no identity promise) for captured-collection signatures (#876); callback `this` ignored | Parts 1/3/4/5; Functions §5/§9; Exceptions §6–§7 | adapting callbacks; wrapper caches; async callbacks; callback-**visible** `this` and receiver-aware callback types (invocation-supplied `this` is already ignored and unobservable in v1) |
| 7 | Exports & `.d.ts` | `ffi-part7-exports.md` | export correspondence; named-ESM-only; lowercase binders; `Hex` import; records/unions/constructor materialization; **uniform opaque brand**; exceptions incl. nullary function shape; direct-vs-wrapper rule (occasion 4: captured-collection signatures; exported captured value bindings refused, #876) | Parts 1/3/6; Modules §11; Unions §6; Exceptions §7 | — (constrained exports routed to 8–9) |
| 8 | Zero-cost fundamental exports | `ffi-zero-cost-fundamental-exports.md` | closed seven-type set; Algorithms S/G/N; complete-public-assignment trigger; base-name reservation; collision hard errors; ABI events | Parts 7/9; Constraints §6 | pre-v1 fundamental-set review (§2.2 there) |
| 9 | Exported dictionaries | `ffi-part9-exported-dictionaries.md` | `Constraint.Dictionary<a>` completed-member shape + inference-bearing brand; instance-home rule for handles/factories; public-evidence closure; (ordinal, constraint) suffix; maximal-constraint elimination; direct export unless ABI plumbing; dictionary ABI | Parts 7/8; Constraints §5–§6; Modules §7 | variadic evidence seam; package ABI metadata (package spec) |
| 10 | `JsMap` / `JsSet` | `ffi-part10-js-map-set.md` | captured collections — a fresh native `Map`/`Set` at every crossing, both directions (#875), `ReadonlyMap`/`ReadonlySet` faces; no-`Hash` native equality (stated loudly); `jsMap[k]`+`KeyFault`, `has`-before-`get`, no fusion; no set brackets; 2 `Iterable` rows; `fromSeq`; 4 snapshot conversions, inward cycle-checked, throwing `JsConversionError` | Parts 1/2/3/11; Collections Parts 1/4/5; Operators §10 | `keys`/`values` projections; set algebra; mutable door; `WeakMap`/`WeakSet` |
| 11 | `JsValue`, decoding, conversion failure | `ffi-part11-js-value-errors.md` | `JsValue` (`unknown` face, absorbs nullish); `JsValue.from` a release seat, refused at an unresolved type variable (#876); total property-free `kind`; strict scalar decoders + captured `toArray`; **`JsConversionError` = a tracked exception** (`(reason, path, message)`, #1427); closed 5-segment path vocabulary; conservative `JsError.message`/`stack`; checked wrongness and foreign throws never mixed | Parts 1/2/10; Exceptions §6 | composable decoder family (stdlib ledger); `toJsMap`/`toJsSet` (cross-realm revisit bar) |
| — | Foreign enums | `ffi-foreign-enums.md` | `extern enum` = foreign-backed nullary union over stable enum-object members; `Object.is` matching; generated checked `fromJsT`; reverse mappings ignored; literal form for object-free literal unions and `const enum` carriers (#773) | Parts 1/4; Unions | flags excluded; `const enum` and object-free literal unions take the literal form (#773); `fromJsT` keeps `Option` (**resolved**, §11.2 here) |

## 3. Common terminology (consolidated by reference; no alternatives exist)

| Term | Meaning | Owner |
|---|---|---|
| **representation-direct** | value already has its declared JS representation; crosses unchanged | Part 1 §2.1 |
| **captured foreign collection** | a foreign collection copied at every declared crossing, both directions, type-directed and recursive; the copy is Hexagon's stable value and no foreign code can reach it ("captured" in this sense only — an `extern enum`'s member values are read at initialization, not captured in this sense) | Part 1 §2.2, §5.4 (instances: Part 2 §6, Part 10 §2) |
| **borrowed foreign view** *(retired)* | the former zero-copy category under a foreign stability contract; no member remains | Part 2 §13.2, Part 10 §14 (records) |
| **conversion wrapper** | the per-crossing function wrapper a captured-collection *callback value* receives; copies captured arguments and results at each invocation; no identity promise | Part 6 §5.5 |
| **stable export wrapper (occasion 4) / copying wrapper** | the stable module-level wrapper an exported Hexagon function (Part 7) or an extern binding (Part 4 §4.3) with a captured position receives; identity-stable, allocated once | Part 7 §7 occasion 4; Part 4 §4.3 |
| **adapted foreign capability** | supported top-level wrapper establishing stronger Hexagon semantics (`Iterable<a>` → `Seq(a)`) | Part 1 §2.3, Part 3 |
| **converted value** | explicit eager named operation building a new representation | Part 1 §2.4 |
| **trusted declaration / contract violation** | declarations are believed; violation ⇒ unspecified affected observations, no runtime checks | Part 1 §1/§3.1 |
| **defined checked failure** | a named conversion/decoder's own specified failure — distinct from contract violation | Part 1 §3.3 |
| **identity crossing** | the runtime object *is* the value on both sides (`Vector`, opaque values, functions) | Part 1 §4.2 |
| **stable module-level wrapper** | named boundary-function wrapper allocated once with its ESM binding; identity-stable | Part 6 §1 (occasions), Part 7 §7 (emission) |
| **fresh per-value adapter** | per adapted value, created at each crossing; never identity-cached | Part 3 §2.1 |
| **shallow conversion** | named conversions change only the collection they name; elements keep value and identity | Part 1 §5.1 |
| **Hexagon-owned value vs. foreign collection** | `Hex.*` persistent values cross by identity; `Array`/`JsMap`/`JsSet` are captured copies of foreign storage | Part 1 §4.1 |
| **`JsError` (foreign control) vs. `JsConversionError` (checked wrongness)** | foreign throws travel the one foreign door, `JsError`; checked wrongness throws the tracked `JsConversionError` *(#1427)*; never mixed, told apart by constructor | Part 11 §1 (channel doctrine), Exceptions §6 (`JsError` itself) |
| **`.d.ts` face vs. runtime representation** | what TypeScript is told vs. what the value is; faces may be weaker (`Seq` → `Iterable`), never false | Part 1 §4.1; Part 7 §2 |

## 4. Surface ownership map

| You are asking about… | Go to |
|---|---|
| what a type looks like across the boundary; category; failure doctrine; nested-position legality | Part 1 (§4 table; §5.3) |
| `Nullable` companion surface, `toCase`, `Option` conversions; `Array` accessors, slices, sparse holes, the capture contract | Part 2 |
| foreign iterables, `Seq` adapters, retention, iterator closure, exported replayability | Part 3 |
| `extern from`, aliasing, `fun`/`let`, `type`, `default`, `extern import`, elision, annotations | Part 4 |
| `method`/`get`/`set`, receiver wrappers, `extern class`, `new as create`, statics, class visibility, dot calls on extern types | Part 5 |
| foreign enums (`extern enum`, `fromJsT`) | `ffi-foreign-enums.md` |
| arity, calling convention, `Unit`, callbacks, callback identity, exception round trips | Part 6 |
| what gets exported, `.d.ts` shapes, constructors, opaque brands, exceptions-for-JS, wrapper-vs-direct | Part 7 |
| fundamental specializations, generated names, the generic-edition trigger | Part 8 |
| dictionary types, evidence handles/factories, suffix ordering, dictionary ABI | Part 9 |
| `JsMap`/`JsSet` surfaces, brackets, iteration, conversions, `fromSeq` | Part 10 |
| `JsValue`, `kind`, strict decoders, `JsConversionError`, paths, `JsError.message`/`stack` | Part 11 |

## 5. Cross-part invariants (stated once; owners authoritative)

1. **No implicit deep conversion.** Named conversions are shallow; an extern signature is a recursive representation contract, never a traversal request. — Part 1 §5.1–5.2.
2. **No general defensive validation of trusted declarations.** Checks live only in named operations establishing invariants or protocol-required minimums. — Part 1 §1/§3.2.
3. **Wrapper occasions are a closed set:** adapted top-level positions; receiver members; constrained generic editions *only when public ABI plumbing requires one* (a matching internal trailing-evidence function exports directly); exported Hexagon functions, published generic editions, and extern bindings whose signatures name a captured collection, and the captured-collection members of public dictionary handles and factory results (#876; Part 7 §7 occasion 4, Part 4 §4.3, Part 9 §3.4/§4/§9). — Part 6 §1 (the set); Part 7 §7 + Part 9 §9 (the direct-export correction).
4. **Every named boundary-function wrapper is allocated once with the thing it rides and is identity-stable for that thing's life — module-level for every occasion but a factory result's member wrappers (#876; Part 9 §4); per-value adapters and per-crossing conversion wrappers may be fresh** — the wrapper/adapter distinction is never blurred. — Part 6 §1; Part 3 §2.1; Part 6 §5.5.
5. **V1 callback signatures are representation-direct**, recursively, and cross as the same JS function object both ways — or name a captured collection and cross through a per-crossing conversion wrapper with no identity promise (#876); adapter-requiring callback signatures are hard errors. — Part 6 §5.
6. **A captured foreign collection is copied at every declared crossing, in both directions, by the type-directed walk; through the published boundary, foreign mutation cannot change a collection value Hexagon retains; positions the walk cannot reach are refused** (the one route outside the published boundary — importing a reserved internal name — is a boundary-contract violation, Part 1 §5.4). — Part 1 §2.2, §5.4; Part 2 §6 (#876); Part 10 §2 (#875).
7. **`Seq` positions are persistent; adapters memoize one outcome per node; every crossing gets a fresh adapter and repeated crossings of single-shot sources observe current position** (rewrite: cross once, share the `Seq`). — Part 3 §2.1/§4.
8. **ESM only; named exports only, in one direction**: bindings import ESM, and an inbound extern declaration **may bind a JavaScript default export** (`default fun`/`default let`, and `default class` per Part 5) — but Hexagon **emits named exports only and never emits its own default export**; `export` is the sole foreign-export permission (one stated exception: Part 8 §3.4). — Part 4 §1–§2/§6; Part 7 §1.
9. **All nominal opaque `.d.ts` faces use the one non-exported-`unique symbol` brand mechanism** — opaque records, opaque unions, extern types, extern class types; dictionary brands are the same mechanism with an inference-bearing slot — save the Part 7 §2.3-pinned types, which take no brand: a pinned type's declaration seat is the pin's transparent alias (#622; Part 7 §14.5). — Part 7 §5; Part 9 §2.2.
10. **Checked wrongness throws `JsConversionError`; foreign throws travel `JsError`; the two never mix and neither is synthesized from the other.** The composable decoding surface throws the tracked `JsConversionError` so reasons and paths compose *(#1427)*; **explicitly owned partial projections may instead return `Option` where their specification says so** (the generated foreign-enum `fromJsT` is the blessed instance — §11.2). — Part 11 §1/§5; Foreign Enums §5.2.
11. **Nullish absorption is one idempotency principle over a closed designated set:** `Nullable(Nullable(a)) ≡ Nullable(a)`, `Nullable(JsValue) ≡ JsValue`; no structural nullish analysis. — Part 11 §8 (Part 2 carries the propagated rule).
12. **Part 10's shallow conversions originate `MapKey`/`SetElement` path segments only — never `MapValue`**, which is reserved for genuinely value-traversing conversions. — Part 11 §6.3; Part 10 §7.3.
13. **Every callable extern row writes its effect arrow** — one of the four constants, or a following arrow such as `>->`, before its result, on `fun`, `method`, `get`, `set`, `new as`, the `static` forms, and intrinsic rows alike; the keyword says how JavaScript is invoked and the arrow what a caller accommodates, independently; setters are `->!` only; a user row's arrow is trusted, an intrinsic row's verified. — Part 4 §4.5; Part 5 §2.1, §4.1; Intrinsics §4.2; Effects §6.1.

## 6. Master representation and TypeScript-face summary

Final names and faces only; the authoritative full table is **Part 1 §4.1**, detail per owner:

| Family | Runtime representation | `.d.ts` face | Detail |
|---|---|---|---|
| `Nat`/`Int`/`Float`/`BigInt`/`String`/`Unit` | native primitives; `Unit` = `undefined` | `number`/`number`/`number`/`bigint`/`string`/`void`-in-return | Part 1 §4/§6 |
| tuples / structural records / nominal records | JS arrays / POJOs | TS tuples / structural object types | Part 1; Part 7 §3 |
| unions / `Option(a)` / `Bool` / exceptions *(`Bool` reclassified from the primitives row 2026-07-29, #147; face unchanged)* | tagged POJOs, every union alike — sole exception the prelude `Bool`, pinned to `boolean` (Unions §6.2); branded `Error` | discriminated unions; `boolean` for `Bool`; `Error & {$hex…}` | Unions §6; Exceptions §7; Part 7 §4/§6 |
| `Nullable(a)` | `a \| null \| undefined` (zero wrapper) | the same union | Part 2 |
| `Array(a)` | captured JS array — Hexagon's copy, made at the crossing (#876) | `ReadonlyArray<a>` | Part 2 §6 |
| `Seq(a)` | runtime sequence / inbound memoizing adapter | `Iterable<a>` (export is stronger: replayable) | Part 3 |
| `Vector` / persistent `Map` / `Set` / `Range` | runtime objects, identity crossing | `Vector<a>` / `Map<k,v>` / `Set<a>` / `Range`, from their companions, aliasing the `Hex.*` interfaces | Part 1 §8 |
| `JsMap(k,v)` / `JsSet(a)` | captured native `Map`/`Set` — Hexagon's copy, made at the crossing (#875) | `ReadonlyMap<k,v>` / `ReadonlySet<a>` | Part 10 |
| `JsValue` | any JS value, identity | `unknown` | Part 11 |
| opaque families (opaque record/union, extern `type`, extern class) | erased/foreign value, identity | generated private-symbol brand — save Part 7 §2.3-pinned types, whose declaration seat is the pin's alias (#622) | Part 7 §5 |
| `extern enum` | the enum object's own member values, read at initialization, or the declaration's own literals (the literal form) | per `ffi-foreign-enums.md` §7.2 — brand for the object-reading form, the literal union for the literal form | Foreign Enums |
| functions/callbacks | n-ary JS functions, same order, same object | function types | Part 6 |
| dictionaries (JS-facing evidence) | frozen-where-practical runtime records | `Constraint.Dictionary<a>` (branded) | Part 9 |

## 7. Complete diagnostic matrix

Assembled by phase and ownership; wordings and Rewrite-Rule remedies live with the owners — nothing new is introduced here.

**Extern declaration syntax and aliasing (compile):** callable-with-`let` / `fun`-without-params → Part 4 §4.2; function-typed extern `let` → Part 6 §2.4; case-illegal foreign name needs alias → Part 4 §3.2; `as` on `default` → Part 4 §6; bodies / missing annotations → Part 4 §1; callable row with `:` or no arrow, inlet-less `>->` on a row → Part 4 §4.5/§13; setter arrow other than `->!` → Part 5 §4.1; `new` result not the class's type → Part 5 §6.2; specifier names a Hexagon module → Part 4 §2.1; generic extern declaration → Part 4 §12.4; extern-enum member list problems → Foreign Enums §2/§8.

**Receiver/class shape (compile):** missing subject; non-crossable receiver; wrong-class subject; `get`/`set` arity; non-`Unit` `set`; getter/setter name clash (alias rewrite); `new` without `as`; per-member `export`; `extends` → all Part 5 §11.

**Unsupported nesting and callbacks (compile):** adapter-requiring type in a direct aggregate or foreign collection → Part 1 §5.3 (single owner; Parts 2/3/8/10 inherit); adapter-requiring callback signature → Part 6 §5.4 (three named rewrites); captured collection beneath one of the five Hexagon runtime containers the walk cannot enter (`Vector`, `Map`, `Set`, `Seq`, `Stream`), inside a Hexagon opaque representation, in an exception payload (Exceptions §2), as an exported value binding (Part 7 §7), or `JsValue.from` at an unresolved type variable (Part 11 §2) → Part 1 §5.4 (single owner of the six refusals; #876).

**Exports, names, collisions (compile):** generated specialization/name collisions and generated-vs-generated → Part 8 §6.2; handle/factory-vs-explicit-export, handle-vs-specialization and handle-vs-generated-export (`isHexError`, `extern enum` conversions) collisions, and handles sharing one name → Part 9 §3.3, §12; import/binding collisions → Modules §5 (Part 4 §3.2 inherits); `Hex`-alias and brand-identifier collisions in generated `.d.ts` → emitter obligations, Part 1 §8 / Part 7 §5 (alias algorithm fixed at §11.1 here).

**Constrained exports and evidence (compile + TS-side):** missing/mismatched evidence (TS brand catches) → Part 9 §12; absent generic edition documentation pointer → Part 9 §12; ABI incompatibility report → Part 9 §11.

**Foreign collections and brackets (compile + runtime):** `.length` habit → Part 2 §6.3; write-position brackets → Collections Part 1 §3.3 (Parts 2/10 inherit); `jsSet[x]` → Part 10 §5; absent key → `KeyFault`/`None` per Part 10 §4; out-of-bounds/`IndexFault`, slice behavior → Part 2 §6.3 (Collections Part 3 doctrine).

**Checked decoding (runtime; a defined checked failure, thrown as `JsConversionError` — not a contract violation):** `Shape`/`Range`/`Cycle` reasons with paths → Part 11 §5–§6; enum `fromJsT` miss → `None`, Foreign Enums §5.2 (`Option` boundary recorded at §11.2 here); revoked-proxy asymmetry (`kind` total vs `toArray` → `JsError`) → Part 11 §3/§4.2.

**Deliberately not diagnosed (contract violations; unspecified observations):** numeric contract violations; foreign mutation racing a capture copy (unspecified for that acquisition alone, Part 1 §5.4); wrong-arity/ill-typed JS calls into exports; `extern let` reassignment; fabricated dictionaries/brands; resource-owning iterators fed to `Seq` — Part 1 §3.1 owns the doctrine; Parts 2/3/4/6/9/10 record the instances.

## 8. Acceptance and conformance matrix

Each row: the observable claim an implementation must satisfy, and the owner whose acceptance material (tests, worked examples, algorithms) defines it. Component test sketches are not duplicated here.

| Category | Observable claim | Owner |
|---|---|---|
| Parsing & checking | extern blocks/members/enums parse per grammar; all §7 compile diagnostics fire with their named rewrites; nested-adapter and callback rejections fire at declaration site | Parts 4–6, 1 §5.3; Foreign Enums §9 |
| Capture walk (#876, #875) | at every declared position whose type names a captured collection the value is copied, both directions; the `JsMap`/`JsSet` copy is a fresh native `Map`/`Set` with the source's `size`, entries read once each in insertion order, keys and values carried through the walk at their declared types — by identity except where the type names a captured collection, which is rebuilt fresh — so no collapse arises either way (Part 10 §2, §4.3); Hexagon-to-Hexagon calls, intrinsic rows, and runtime-module calls do not copy; the `Array` copy has the source's `length`, reads each index once in index order, and is dense (a source hole becomes a stored `undefined`); aggregates rebuilt component-wise, other elements by identity; callback conversion wrappers per crossing; exported functions export the stable export wrapper publicly and the internal edition under a reserved name; extern bindings denote a copying wrapper; the six refusals fire at declaration/export with their rewrites; `JsValue.from` refused at a type variable; `toArray` copies | Part 1 §5.4; Part 2 §6.2; Part 6 §5.5; Part 7 §7; Part 11 §2/§4.2 |
| Readable JS emission | bindings emit named ESM imports; calls emit at declared arity with source order; receiver members emit receiver forms; brackets emit the two-step `has`/`get`; match/constructor emission per component specs | Parts 4–6, 10; Modules §11; Unions §6 |
| `.d.ts` emission | one `.d.ts` per module; **exactly one type-only `Hex` import, present only when a `Hex.*` face is needed** (§11.1's alias probing on collision); lowercase binders in declared order; faces per §6 exactly (final names, no provisional forms) | Part 7; Part 1 §8; §11.1 |
| Identity & wrapper allocation | representation-direct exports/functions are the raw objects; each wrapper occasion allocates exactly one wrapper with stable identity for the life of what it rides — module-level for every occasion but a factory result's member wrappers; per-crossing conversion wrappers for callback values carry no identity promise; direct export of matching trailing-evidence functions except where a captured position puts the stable export wrapper under the public name | Parts 6 §1, §5.5, 7 §7, 9 §4, §9; Part 5 §2.3 |
| Iterator persistence & crossings | `Seq.next` never consumes; one iterator, one memoized outcome per node; fresh adapter per crossing; exported `Seq` yields independent cursors; protocol failures memoized; native protocol access order | Part 3 §§2–7 |
| Callbacks & exceptions | same function object both directions for a representation-direct signature; a per-crossing conversion wrapper copying captured arguments and results, with no identity promise, for a signature naming a captured collection (#876); extra JS args harmless; Hexagon throws stay branded through foreign frames; foreign throws land in `JsError`'s branch; `Unit` results discarded inbound, genuine `undefined` outbound | Part 6 §§2–5, §10 |
| Opaque branding & constructors | brand-only faces for all four opaque families (Part 7 §2.3-pinned types excluded, #622); no runtime artifact; constructors materialized at export (records, unions, exceptions — nullary exceptions function-shaped with fresh stacks) | Part 7 §§3–6 |
| Constrained specialization & dictionary ABI | Algorithm S/G/N surfaces exactly; base-name reservation; handles/factories per instance-home rule, named for both parties; suffix by (ordinal, constraint) after maximal-constraint elimination; frozen public handles; ABI events as listed | Part 8 §§3–10, §16; Part 9 §§3–8, §11 |
| Map/Set behavior | native-equality lookups with no `Hash`; bracket/`KeyFault` semantics incl. present-`undefined`; no fusion; insertion-order iteration; four conversions' collapse/cycle semantics; `fromSeq` construction | Part 10 §§3–7 |
| `JsValue` & decoding | ten-kind total property-free `kind` (revoked proxy → `Object`, unless found to be an array before; that finding kept); strict decoders' exact success conditions; `toArray` unguarded probe → `JsError`; `toArray`'s look kept once per object; path composition, 1-based positions, current+first-seen cycle paths; conservative `message`/`stack` per algorithm | Part 11 §§3–7 |

## 9. Deferred and externally owned work (consolidated, not designed)

### 9.1 V1 stdlib work (global ledger per `v1-spec-consolidation-plan.md`)

**Obligations — the stdlib listing must deliver these:**

1. **The composable `JsValue` decoder family** — field/record traversal, element-wise decoders, `nullable`/`oneOf`/defaults, and map/set decoders, built over Part 11's primitives, error structure, and path vocabulary. A real v1 stdlib debt; ledger entry issued by Part 11 §10.
2. **Qualified companion homes for `NullableCase.*`, `JsKind.*`, `JsConversionReason.*`, and `JsPathSegment.*` constructors** (§12's resolution, extended for #511) — the prelude inventory must provide all four.
3. **The `Array(a)` conversion quartet** (Part 2 §9) — `Vector.toArray` (#238), `Array.toVector` (#237, the ruling that named it), and `Array.toSeq` (#1076) have shipped — the first through the intrinsic door from `stdlib/Vector.hex`, the second as ordinary Hexagon in `stdlib/Array.hex` (`stdlib-roadmap.md` §5.1), the third as the member of `stdlib/Array.hex`'s own `Iterable<Array(a)>` (Part 2 §8.1); `Array.fromSeq` remains owed (Collections Part 5 §1's suite doctrine obliges the `toSeq`/`fromSeq` pair), and is absent — never a declared-but-throwing stub — until implemented exactly per Part 2 §9 (Part 2 §9.1). A mirror of `stdlib-roadmap.md` §2's row, the debt's ledger of record under that file's rule 1; this heading's "global ledger" is flagged against that rule at Part 2 §9.1, not decided here.

**Candidates — ship-versus-defer decisions the listing owns, each with its recorded revisit bar; none is a mandatory v1 surface:**

4. **`toJsMap`/`toJsSet` classification decoders** — carrying Part 11 §13.1's cross-realm revisit bar (no portable `Array.isArray`-equivalent).
5. **`JsMap.keys`/`JsMap.values` projections and `JsSet` algebra reads** (Part 10 §9 — derivable today via `toSeq` combinators or conversion).
6. FFI-adjacent companion conveniences referenced by the parts (e.g. `Nullable` helpers, conversion aliases) — whatever the listing adopts must honor the decided semantics and update the ledger.

### 9.2 Post-v1 language/FFI deferrals (each with its recorded owner and revisit bar)

- **Async/Promise integration** — `AsyncSeq`, rejection channels, promise-returning/async callbacks (Part 1 §4.4; Part 3 §10; Part 6 §8).
- **Overloads; rest/variadic; optional/default parameters** (Part 4 §11; Part 6 §8) — variadic trailing-evidence extraction pre-registers runtime brand validation (Part 9 §10).
- **CommonJS binding forms; ambient globals; arbitrary-string export names; symbol-keyed members** (Part 4 §11; Part 5 §12).
- **Generic extern declarations/classes** — deferred as one family (Part 4 §12.4).
- **Callback adapters, wrapper identity caches, callback-visible `this` and receiver-aware callback types** (Part 6 §8; single concrete-foundational-API revisit bar). Invocation-supplied `this` is not deferred — it is already ignored and unobservable (Part 6 §6).
- **Mutable foreign collections; `WeakMap`/`WeakSet`** (Part 10 §9).
- **Unsafe casts** — excluded by doctrine; any proposal re-argues Part 11 §1.
- **Single-pass/resource-managed stream type** (Part 3 §10 — must not be called `Seq`) — *partially discharged for #355: the single-pass type is `Stream(a)` (`stream.md`; raw crossing, Part 3 §14). The resource-managed half — prompt disposal — remains open (Part 3 §10 deferral 4).*
- **Typed upcasts across foreign inheritance** (Part 5 §13.1); **selective class-member visibility** (Part 5 §7); **opaque callables/constructor objects as values** (Part 4 §11; Part 5 §12).
- **Flow-sensitive narrowing** — a language/type-system deep dive, not FFI (Part 2 §2.5).
- **Package/runtime-subpath layout, dictionary-ABI metadata, cross-package resolution** — `packages.md` (stage one decided; the dictionary-ABI metadata half is stage two, Packages §5.2; Part 9 §11/§13.3).

## 10. Companion discharges applied at promotion

1. **`spec/notes/ffi-roadmap.md`** — mark Parts 4–12 statuses current (all drafted; 1–11 Decided) and the roadmap itself Completed/historical, mirroring `collections-roadmap.md`'s closeout.
2. **`spec/notes/ffi-proto-spec-questions.md`** — every section is now promoted (§§1–4 → Part 1–3 corpus, §5 → Parts 4–5, §6 → Part 6, §7 → Part 7, §8 → Parts 8–9, §9 → Part 10, §10 → Part 11, §11–§12 discharged); mark superseded/historical with the promotion map.
3. **`spec/notes/ffi-agenda.md`**, **`spec/notes/ffi-exported-dictionaries.md`**, **`spec/notes/ffi-zero-cost-primitive-exports.md`** — fully discharged/promoted; mark historical.
4. **`ffi-part1-boundary.md` §10 and `ffi-part7-exports.md` §2.1** — the `Hex`-alias scheme is **fixed** at §11.1 here (first-free numeric suffix probing over all top-level `.d.ts` identifiers a module's items can contribute; generated alias only, user exports never renamed): close Part 1 §10.1 with a pointer, and add the one-line algorithm reference to Part 7 §2.1. The row-finalization markers for `JsMap`/`JsSet`/`JsValue` are already cleared.
5. **Verify applied** (issued earlier, listed for closure): Part 11 §10's four notes (Part 1 row; Exceptions §6.1; Part 2 nullability propagation; stdlib ledger entry); Part 7 §10's three (Modules §11.4; Unions §6.5; Exceptions §7.5); Part 5 §9's Method Syntax coverage extension; Part 10 §10's three (Part 1 row; Collections Part 4 §10.4; Collections Part 5 §4 rows).
6. **`spec-roadmap.md`** — the FFI milestone is complete; the planned v1 corpus consolidation precedes the stdlib listing.
7. **`ffi-foreign-enums.md` §5.2 and `ffi-part11-js-value-errors.md` §4** — record §11.2's resolved boundary, one sentence each: generated closed-set membership projections (`fromJsT`) return `Option`; the composable decoder family throws `JsConversionError` *(#1427)*; other explicitly owned partial projections may use `Option` where their specification says so.
8. **`ffi-part2-nullable-array.md` §3 and `ffi-part11-js-value-errors.md` §3/§5.1** — one line each recording §12's resolution (as extended for #511): `NullableCase`, `JsKind`, `JsConversionReason`, and `JsPathSegment` constructors are qualified-only in the prelude inventory (no bare auto-import); representations unchanged.
9. **Stdlib-listing ledger** — add §9.1's obligation 2 (qualified companion homes for all four unions' constructors) alongside the decoder-family entry Part 11 already issued; §9.1's candidates 3–5 enter as ship-versus-defer rows with their revisit bars, not obligations.

## 11. Review resolutions (closed at promotion)

*(Retitled from "Open questions"; §-numbers stable.)*

### 11.1 The deterministic `Hex`-alias collision scheme — resolved

**Sources:** Part 1 §8/§10.1 formerly required deterministic resolution no later than Part 12; Part 7 §2.1 restated that requirement. Before Part 12 no part stated the algorithm; it is fixed here and propagated back to both owners:

> **First-free numeric suffix probing on the generated import alias:** try `Hex`, then `Hex_1`, `Hex_2`, …, taking the first candidate that collides with **no top-level identifier the module's items can put in that `.d.ts` file, regardless of TypeScript namespace** (exported types, exported terms, generated brand symbols, other generated aliases, and Part 7 §1.1's contested vocabulary (#662) — one flat check, since a namespace import alias occupies both TS spaces and per-namespace subtlety buys nothing). **Only the generated import alias is ever renamed; a user export is never renamed.** `Hex` remains the normal spelling — the probe moves past it only in the rare module that itself emits a top-level `Hex`. The suffix takes an underscore — `Hex_1`, never `Hex1` — the emitted JavaScript's own idiom.

The scheme is deterministic (a pure function of that identifier set, which Part 7 §2.4 fixes before rendering) and is recorded in Part 7 §2.1 (§10.4), which states the underscore suffix for every compiler-chosen `.d.ts` spelling and records the refusal of the doubled form. The `Hex` alias itself no longer needs it: since #1073 only the collection companions' declaration files import the runtime declaration module, and nothing in them contests the name (Part 1 §8.3 obligation 2).

### 11.2 Foreign-enum `fromJsT` versus Part 11's decoding doctrine — resolved

**Sources:** Foreign Enums §5.2 (`fromJsT : JsValue -> Option(T)`); Part 11 (its decoding surface, which throws `JsConversionError`, #1427). **Resolution: `fromJsT` keeps `Option`**, and the precise boundary is:

- **generated closed-set membership projections** (the foreign-enum `fromJsT` family) return `Option` — a miss has one meaning and no structure worth a reason or path;
- **the composable `JsValue` decoder family** throws the tracked `JsConversionError` *(#1427)*, so reasons and paths compose through nested traversals;
- **other explicitly owned partial projections may use `Option` when their own specification says so.**

Deliberately **not** claimed: that every single-reason check uses `Option`, or that every checked conversion throws. The boundary is ownership-explicit, not shape-inferred; a new conversion states its failure type in its owning spec. The one-sentence recordings in Foreign Enums §5.2 and Part 11 §4 were applied under §10.7.

## 12. Global naming audit (finding resolved at promotion)

Method: all public FFI-introduced names (types, constructors, exceptions, constraints, functions, companion modules, generated exports) checked across parts, per-namespace, accounting for Hexagon's separate term/type/constructor namespaces (Modules §5) and prelude occlusion (Modules §5.4).

**Clean (cross-namespace coexistence, correct by rule):** `Array` type vs. `JsKind`'s `Array` constructor; `Range` type vs. `JsConversionReason`'s `Range` constructor (the constructor is now qualified-only, on the extension's separate ground below); `String`/`Bool`/`BigInt` types vs. `JsKind` constructors (all `JsKind` constructors are qualified-only per the resolution below); `Value` (`NullableCase`) unique among constructors; `KeyFault`/`IndexFault`/`SliceFault`/`JsError`/`JsConversionError` distinct; generated specialization names collision-checked by Part 8 §6.2 at compile time by construction; companion-module names (`Nullable`, `JsValue`, `JsMap`, `JsSet`, `JsError`) unique in the module-alias namespace.

**One genuine same-namespace collision, found and resolved:**

> **`Undefined` and `Null` are constructors of both `NullableCase(a)` (Part 2 §3) and `JsKind` (Part 11 §3)** — two prelude unions sharing two constructor names in the constructor namespace, which the prelude cannot auto-import unqualified (Modules §5). The representations are the same shape — both tagged POJOs (Unions §6.2), `{tag: "Null"}` in each — so this was a source-namespace question only.
>
> **Resolution:** **all constructors of both utility unions are qualified-only in the prelude inventory** — not just the colliding pair:
>
> ```text
> NullableCase.Undefined   NullableCase.Null   NullableCase.Value(value)
>
> JsKind.Undefined   JsKind.Null   JsKind.Bool     JsKind.Number   JsKind.BigInt
> JsKind.String      JsKind.Symbol JsKind.Function JsKind.Array    JsKind.Object
> ```
>
> This is ordinary companion-module qualification (Modules §5.3) — the constructors are simply **not auto-imported as bare prelude terms**; qualified constructor use in expressions and patterns is the existing `Geo.Circle(r)` mechanism, nothing new. Runtime representations are unchanged. Uniform qualification for both whole unions (rather than the colliding pair alone) keeps each union's constructor surface one-rule.

**Extension *(#511)*: the same rule covers Part 11's other two utility unions, on user-vocabulary grounds rather than collision grounds.** `JsConversionReason`'s and `JsPathSegment`'s constructors are qualified-only in the prelude inventory:

```text
JsConversionReason.Shape   JsConversionReason.Range   JsConversionReason.Cycle(firstSeen)

JsPathSegment.Field(name)     JsPathSegment.Index(index)      JsPathSegment.MapKey(position)
JsPathSegment.MapValue(position)   JsPathSegment.SetElement(position)
```

The audit above checked FFI-introduced names against each other; what it did not price is the prelude spending common user words. `Shape`, `Range`, `Field`, and `Index` are ordinary names for user declarations, and a bare prelude constructor under such a spelling is occluded only by a user declaration in the *constructor* namespace; a same-spelled user declaration that introduces no such constructor — `union Shape = Circle | Square`, or a type alias — leaves it standing (Modules §5.4's occlusion list, read per namespace; §5.1 rule 3), so a bare term-position `Shape` in that user's own module would still have meant the prelude's constructor, and the resulting message would have named a union that appears nowhere in the program. Boundary-error vocabulary is overwhelmingly *matched*, rarely constructed, so the qualified spelling costs little exactly where these names are used. The rule that results is uniform: **every constructor of the four boundary utility unions (`NullableCase`, `JsKind`, `JsConversionReason`, `JsPathSegment`) is qualified-only; no boundary utility union spends bare prelude terms. The stdlib inventory must provide all four qualified homes** (§9.1's obligation 2).

No other same-namespace collision was found.

**Subsumed by the prelude's default** *(#742)*. Modules §5.5 now seeds no union constructor bare unless the union is one of the three open unions (`Bool`, `Option`, `Result`), so the four boundary utility unions are qualified-only by the default rather than by a list of their own — the inventory records them as such (`stdlib-roadmap.md` §1), and the compiler carries no manifest for them. The resolution above stands as the record of the first case and of the user-vocabulary ground that Modules §5.5 generalised into its selection test; nothing here is weakened, and the qualified homes remain §9.1's obligation.

---

*Drafting history, per-part review trails, and superseded notes are deliberately retained in the component files; their archival belongs to the later v1 corpus consolidation (`spec/notes/v1-spec-consolidation-plan.md`), not to this closeout.*
