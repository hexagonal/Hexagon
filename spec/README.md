# Hexagon Specification Corpus — Canonical Index

**Status:** Decided and promoted after Sol review (July 2026), per `notes/v1-spec-consolidation-plan.md` Part 2 and the approved Part 1 inventory (`notes/v1-spec-inventory.md`). This is the entry point for the whole corpus: authority rules, the ownership map, and minimal reading sets. It states no language rule and summarizes none.

## Authority rules

1. **The focused specifications below are normative.** This index and the router files only navigate; where an index and an owning spec appear to disagree, the owning spec wins.
2. **Archived notes are non-normative.** Everything under `notes/archive/` (populated in consolidation Part 7) is drafting history: excluded from default reading sets, unable to override any promoted spec. Until Part 7 lands, files marked *historical* in the inventory have the same standing in place.
3. **Cross-cutting closure documents** (`decisions-batch-2026-07.md`, `decisions-sol-review-2026-07.md`, `decisions-ml-dialect-bool-2026-07.md` *(added 2026-07-29, #147)*, `decisions-ml-dialect-unit-2026-07.md` *(added 2026-07-30, #159)*, `decisions-ml-dialect-comments-2026-07.md` *(added 2026-07-30, #171; superseded 2026-11-13, #1538 — it governs no point)*, `decisions-ml-dialect-generalization-2026-08.md` *(added 2026-08-01, #205)*, `decisions-ml-dialect-annotations-2026-08.md` *(added 2026-08-06, #317)*, `decisions-ml-dialect-fun-blocks-2026-08.md` *(added 2026-08-31, #700)*) are **authoritative until consolidated into their host specs**; where a host has not yet applied a recorded decision, the closure document governs.
4. **Edit-note convention:** a cross-spec correction is recorded as an *edit note in the originating document* and applied on next touch of the target; until applied, the originating document governs that point.
5. **Section numbers are stable forever.** Specs never renumber; they append, or add correction records / review-resolution sections that supersede the text they annotate in place.
6. **The Rewrite Rule** is doctrine corpus-wide. Its permanent host is `declarations-preamble.md` §1.1 *(corrected 2026-07-28 — the hosting foreseen here has happened; originating record: `decisions-sol-review-2026-07.md` §E)*. This index does not restate it.

## Live corpus ownership map

Every normative owner appears exactly once. The explicitly marked router and guide rows are live navigation material, not authorities.

| Area | File | Owns |
|---|---|---|
| Lexical | `lexer.md` | tokens, literals lexically, strings, comments interface |
| Lexical | `lexer-layout.md` | layout, blocks, `;`, indentation rules |
| Lexical | `comments.md` | comment forms |
| Lexical | `doc-comments.md` | doc-comment recognition, attachment, content model, JSDoc emission *(added 2026-08-01, #191)* |
| Lexical | `canonical-layout.md` | the canonical layout Format document and Format selection write: line ends, indentation, blank lines, spacing within a line, where comments stand, breaking a line that is too long, the two options |
| Lexical | `numeric-literals.md` | numeric literal grammar, defaulting |
| Declarations | `declarations-preamble.md` | declaration forms, headers, order-insensitivity |
| Declarations | `functions.md` | lambdas, `let`/`fun`, arity, application, generalization, function emission |
| Declarations | `statements-blocks-mutability.md` | statements, blocks, `var`/mutability, binder classes |
| Declarations | `modules.md` | module identity (the `module` header, several modules per file), the path-free `import`, export/visibility, acyclicity, ESM emission |
| Declarations | `packages.md` | packages: the `hexagon.json` manifest, package names as namespaces, the visible module set and its resolution, npm distribution with source shipped, whole-program compilation across packages, stage-two compiled distribution recorded (#829) |
| Declarations | `intrinsics.md` | the intrinsic door: `extern from "hex:intrinsic"`, keys, gate, how compiler machinery names compiler-known types, door deprecation schedule |
| Router | `type-system-overview.md` | non-authoritative legacy orientation; superseded by `language.md` at Part 3 |
| Types | `primitive-types.md` | `Nat`/`Int`/`Float`/`BigInt`/`String`, `Show`/display *(`Bool` reclassified to `unions.md` §8 + the #147 closure doc, 2026-07-29; §4 there is the pointer. `Unit` reclassified to `products.md` §2.7 + the #159 closure doc, 2026-07-30; §9 there is the pointer)* |
| Types | `string-text-processing.md` | `String.hex` text-processing surface, codepoint operations, Unicode whitespace, default casing and full case folding, exact and case-insensitive matching |
| Types | `regex.md` | the `Regex` library (#927): the RE2-path dialect, leftmost-first matching over codepoints, the `Regex.hex` surface, the `Regex.Syntax` tree, the `Hex.Runtime.Regex` engine's obligations, the door inventory, literal-pattern emission |
| Types | `products.md` | tuples (incl. `Unit`, the empty tuple — #159), structural/nominal records, rows, field access |
| Types | `unions.md` | `union` declarations, `match` surface, representations |
| Types | `integral-constraint.md` | the `Integral` constraint |
| Types | `bitwise.md` | the `Bitwise` constraint, `band`/`bor`/`bxor`/`bnot`, named shifts and 32-bit conversions, hexadecimal/octal/binary literals |
| Types | `integer-widening.md` | `FromBigInt`, exact-integer construction laws, and prerequisite integration; contextual widening is owned by `numeric-literals.md` |
| Types | `math.md` | the `Math` module: Float mathematical functions, edge cases, and approximation contract |
| Types | `rat.md` | exact `BigInt`-backed rational values |
| Types | `dec.md` | exact retained-place decimals, canonical `d` literals, rounding and conversion APIs, including the rounded `Float` door |
| Types | `numeric-parsing.md` | one tracked `parse` per numeric type, its literal grammar, `NumberFormatError`, the round-trip law |
| Types | `friendly-numerics.md` | the friendly-numerics doctrine (#517): the seven tenets, the two-worlds membrane, the comparative position — principles only; every rule stays with its owning spec |
| Types | `constraints.md` | constraints, `honor` instances, coherence, dictionaries, defaults |
| Control | `operators-logic-precedence.md` | operator inventory, precedence, pipe, `if/then/else`, bracket grammar |
| Control | `pattern-matching.md` | patterns, exhaustiveness, binders |
| Control | `pattern-declarations.md` | the `pattern` declaration: a pure `view`, an optional `build`, the expected-type door |
| Control | `exceptions.md` | `exception` and `fault`, `throw`, `try`/`catch` and the `fault` pattern, `attempt`, `assume` and `assert`, `JsError`, branded representation |
| Control | `loops-ranges-iteration.md` | `for`/`while`, `Range`, `Seq` semantics, `Iterable` machinery |
| Control | `method-syntax.md` | dot calls, `CompanionOf`, the subject the program's text decides |
| Control | `division-remainder.md` | division/remainder/modulo semantics; the refusal of a divisor written as a literal zero at every exact division |
| Effects | `effects.md` | the effect discipline: two colours (impurity, failing), each of two points; the nine arrows; a colour per callback; the four call marks and the reading; handling; enforcement; trusted claims; the `Seq`/`Stream` posture; effect contracts |
| Effects | `stream.md` | `Stream(a)`, the impure sequence: type, protocol, v1 module surface |
| Effects | `program-io.md` | program I/O under Node: the `File`, `Stdio` and `Process` modules, `FileError`, strict UTF-8 reads, the writers' endings, the arguments, the exit status, the playground's stand-in terminal |
| Collections | `collections-part1-decisions.md` | foundational decisions: `Vector` choice, naming doctrine, accessor pair |
| Collections | `collections-part2-hash-and-type-members.md` | `Hash`, constraint `type` members |
| Collections | `collections-part3-vector.md` | `Vector(a)` full spec |
| Collections | `collections-part4-map-set.md` | persistent `Map`/`Set`, brackets/`KeyFault`, JS-boundary semantics |
| Collections | `collections-part5-iterable.md` | user `Iterable`, instance table, `String` iteration, `Seq` seats (an iterable adapts where a sequence is expected), closeout |
| Collections | `collection-combinators.md` | the combinator families over `Vector`/`Set`/`Map` (`map`, `filter`, `fold`, `find`, `any`, `all`, and `Vector`'s positional names), `Map.map`'s entries in, entries out and `DuplicateKeyFault`, and no combinators on the foreign collections |
| Tooling | `source-maps.md` | the source map every build writes: its format and how it names its sources, the stops it maps, the one line it adds to a module, a function's editions, stepping over the standard library |
| Closure docs | `decisions-batch-2026-07.md` | six cross-spec decisions (incl. SameValueZero `Eq<Float>`) until hosted |
| Closure docs | `decisions-sol-review-2026-07.md` | seven review resolutions (incl. Rewrite Rule §E) until hosted |
| Closure docs | `decisions-ml-dialect-bool-2026-07.md` | the ML-dialect doctrine pivot and the `Bool`-as-prelude-union ruling (#147) until hosted |
| Closure docs | `decisions-ml-dialect-unit-2026-07.md` | the `Unit`-as-empty-tuple ruling (#159) until hosted |
| Closure docs | `decisions-ml-dialect-comments-2026-07.md` | the `(* *)` block-comment ruling (#171); superseded by Comments §14 (#1538), and the record of the ruling only |
| Closure docs | `decisions-ml-dialect-generalization-2026-08.md` | generalization relaxed (Steps 1+2), declared variance, the claim table (#205) until hosted |
| Closure docs | `decisions-ml-dialect-annotations-2026-08.md` | the annotation doctrine record, type holes `_` (#317, carrying #315) until hosted |
| Closure docs | `decisions-ml-dialect-fun-blocks-2026-08.md` | the `fun` block, header-only `fun`, the `var` function-type ban (#700) until hosted |
| FFI | `ffi.md` | **FFI entry point**: index, terminology, invariants, conformance (Part 12) |
| FFI | `ffi-part1-boundary.md` | boundary doctrine, categories, master type table |
| FFI | `ffi-part2-nullable-array.md` | `Nullable`, `NullableCase`, captured `Array` |
| FFI | `ffi-part3-seq.md` | `Seq` boundary adaptation and export |
| FFI | `ffi-part4-extern-bindings.md` | `extern from`/`import`, bindings, `type`, `default` |
| FFI | `ffi-part5-extern-classes.md` | `method`/`get`/`set`, `extern class`, receiver wrappers |
| FFI | `ffi-part6-functions-callbacks.md` | calling convention, arity, `Unit`, callbacks |
| FFI | `ffi-part7-exports.md` | export correspondence, `.d.ts`, opaque brands, constructors |
| FFI | `ffi-zero-cost-fundamental-exports.md` | fundamental specializations (Algorithms S/G/N), ABI events |
| FFI | `ffi-part9-exported-dictionaries.md` | dictionary types, evidence handles/factories, dictionary ABI |
| FFI | `ffi-part10-js-map-set.md` | captured `JsMap`/`JsSet`, brackets, conversions |
| FFI | `ffi-part11-js-value-errors.md` | `JsValue`, `kind`, strict decoding, `JsConversionError`, paths |
| FFI | `ffi-foreign-enums.md` | `extern enum` |
| Routers | `spec-roadmap.md` | remaining work, deferrals, pending cross-spec edits (Part 5 target) |
| Guides | `notes/hexagon-for-typescript-coders.md` | active reader guide (supporting, non-normative) |
| Guides | `notes/canonical-formatting-plan.md` | gradual source-formatting rollout (supporting, non-normative) |

The canonical routers `language.md`, `spec-roadmap.md`, and `stdlib-roadmap.md` are
promoted. Newly discovered stdlib debt is recorded only in `stdlib-roadmap.md`.

## Minimal reading sets

Load the set for the task; add files only when a cited section demands it. `ffi.md` §4 routes within the FFI without loading all parts.

| Task | Read |
|---|---|
| **Parser** | Base: `lexer.md`, `lexer-layout.md`, `comments.md`, `doc-comments.md` (attachment), `declarations-preamble.md`, `functions.md` §3–§5, `operators-logic-precedence.md`, `pattern-matching.md` (grammar), `pattern-declarations.md` (the `pattern` head and member block), `statements-blocks-mutability.md`; add the ownership-map file for the feature syntax being changed (FFI syntax routes through `ffi.md`) |
| **Resolver / checker** | `declarations-preamble.md`, `functions.md`, `statements-blocks-mutability.md`, `modules.md`, `intrinsics.md` (gate §5; naming compiler-known types §7), `products.md`, `unions.md`, `constraints.md`, `integral-constraint.md`, `method-syntax.md`, `pattern-matching.md`, `pattern-declarations.md` (resolution, the door, coverage), `numeric-literals.md` (defaulting), `effects.md` (colours, marks, enforcement), closure docs (rules not yet hosted) |
| **Emitter** | `functions.md` §9, `unions.md` §6, `products.md` (representation), `exceptions.md` §7, `modules.md` §11, `loops-ranges-iteration.md`, `collections-part3-vector.md` / `collections-part4-map-set.md` (emission notes), `doc-comments.md` §7 (JSDoc), `pattern-declarations.md` §6 (the pattern object and its face), `ffi.md` + owning parts per feature (especially Parts 7–9), `source-maps.md` (the stops a module's map names) |
| **Modules work** | `modules.md`, `packages.md`, `declarations-preamble.md`, `constraints.md` §5 (coherence/orphans), `ffi-part4-extern-bindings.md`, `intrinsics.md`, `ffi-part7-exports.md`; for stage-two distribution add `spec/notes/package-constraint-interfaces-sol-2026-09.md` (non-normative seed) and FFI Part 9 §11 |
| **Collections work** | `collections-part1-decisions.md` through `collections-part5-iterable.md`, `loops-ranges-iteration.md`; for the JS boundary add `ffi-part10-js-map-set.md` |
| **FFI work** | `ffi.md` first, then the owning part(s) via its §4 router; `exceptions.md` §6–§7 and `modules.md` §11 as cited |
| **Stdlib work** | `collections-part1-decisions.md` §3 (naming/accessor doctrine), `collections-part5-iterable.md` §10, `method-syntax.md` §4/§15 (dot-callability constraints), `intrinsics.md` (how stdlib source names compiler-provided implementations), `ffi.md` §9.1, `stdlib-roadmap.md` *(pending)*; prelude rules in `modules.md` §6 |
| **Documentation work** | `notes/hexagon-for-typescript-coders.md`, `canonical-layout.md`, `notes/canonical-formatting-plan.md`, `type-system-overview.md` *(orienting, stale — prefer `language.md` once it lands)*, `spec-roadmap.md`, this file |

## Historical material

Superseded roadmaps, proto-specs, reviews, and imported chats identified by the approved inventory move to `notes/archive/` in consolidation Part 7. They are non-normative, excluded from every reading set above, and may never override a promoted specification; consult them only to research how a decision was reached.
