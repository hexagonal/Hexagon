# Hexagon FFI Part 6: Functions and Callbacks

**Status:** Decided (July 2026), revised in place after external review (Sol) before landing. Normative promotion of `spec/notes/ffi-proto-spec-questions.md` §6. The draft's two clarifications were confirmed in §12: a foreign callable declared with a `Unit` result discards its return value, and a function-typed extern `let` is a hard error with the `fun` rewrite. Review also tightened branded-exception re-entry (§4) and the receiver-independence contract for raw inbound function values (§5.3/§6). **Amended (#876):** a callback signature naming a captured foreign collection (Part 1 §2.2 — `Array(a)`, `JsMap(k, v)`, `JsSet(a)`) crosses through a **conversion wrapper** that copies those arguments and results at each invocation, with no identity promise — §5.5; the representation-direct subset and its identity guarantee (§5.1–§5.2) are unchanged for every other signature. **Amended (#988):** the `Unit` discard is at every call Hexagon types `Unit`, a call of a foreign function value included — `void` in value position, a statement in a `Unit` tail, no wrapper — and is not written where the callee is known to answer `undefined`; generic code that calls a foreign function at a type variable is a named limit (§3.1, §3.2, §5.3). An extern `let` whose type is a function type through an alias is refused as the written-out arrow is (§2.4).
**Scope:** The boundary calling convention for function values in both directions; fixed visible arity and the no-validation arity doctrine; lowering (the identity, and the exhaustive list of places a wrapper exists instead); `Unit` at the boundary; foreign throws and Hexagon exceptions crossing through calls and callbacks; the v1 representation-direct callback subset, its identity guarantees, and the rejection of adapter-requiring callback signatures; conversion wrappers for captured-collection signatures (§5.5); callback `this`; retention and capture.
**Not in scope:** extern declaration syntax and receiver members (Parts 4–5 — consumed, not restated); the `Seq` adapter itself (Part 3); the export surface, `.d.ts` generation, and stable export wrappers' emission details (Part 7); constrained functions and trailing dictionary evidence (Parts 8–9); Promise semantics, async callbacks, and rejection channels (deferred with the async specification; Part 1 §4.4).
**Companions:** Functions §5/§5.1/§5.3/§9 (n-ary application, displayed types, nullary functions, emission); Exceptions §6–§7 (`JsError`, virtual wrapping, branded representation, two-stage discrimination); Part 1 §1–§5 (trusted boundary, categories, master table, nested-adapter restriction); Part 3 §9.3 (callback-position `Seq` rejection assigned here); Part 4 §4 (`fun`/`let`, first-class extern references); Part 5 §2.3 (stable convention-preserving wrappers).

---

## 1. Doctrine: the calling convention is the identity

Hexagon's visible source argument order is preserved in emitted JavaScript, and Hexagon's n-ary functions **are** n-ary JavaScript functions (Functions §9). For representation-direct signatures — the common case; §5.5 names the one other shape — the boundary calling convention is therefore the identity:

- **No currying and no uncurrying exist anywhere.** Hexagon has no currying (Functions §1) and the boundary introduces none: a two-parameter Hexagon function is a two-parameter JS function, called as `f(x, y)` on both sides. There is no arguments-object packing, no tuple lowering, no spread.
- **Subject-first APIs and pipe-to-first rewriting remain intact at the boundary.** The pipe is resolved before emission (Operators §8); what crosses is the ordinary call.
- **Constraint evidence, when required, forms a trailing suffix** rather than occupying the subject slot — referenced here, governed by Parts 8–9.
- **Extern receiver members lower their first visible subject argument to the JavaScript receiver** — Part 5's rule, restated for completeness, not modified.

Wrappers exist only where a named rule puts one, and this list is exhaustive for v1:

| Wrapper | Owner |
|---|---|
| stable export wrapper for a supported top-level adapted position (e.g. incoming `Iterable<a>` declared `Seq(a)`) | Parts 3/7; Part 4 §4.3 for the extern-binding face |
| stable convention-preserving wrapper for first-class receiver members (`method`/`get`/`set`/`new`, incl. static) — the same wrapper also performs Part 1 §5.4's walk when the member's signature names a captured foreign collection (#876); not an additional occasion | Part 5 §2.3 |
| stable export wrapper for a generic constrained export when its internal calling convention needs public-ABI plumbing; otherwise the trailing-evidence function exports directly | Parts 7–9 |
| stable export wrapper for an exported Hexagon function whose signature names a captured foreign collection (`Array(a)`, `JsMap(k, v)`, `JsSet(a)`) — occasion 4 | Part 7 §7; Part 1 §5.4 |
| stable copying wrapper for an extern binding whose signature names a captured foreign collection | Part 4 §4.3; Part 1 §5.4 |
| stable copying wrappers on a public dictionary handle's captured-collection members — and, allocated with the result, on a public factory result's | Part 9 §3.4, §4 |

**Every boundary function wrapper in this table is allocated once with the thing it rides and has stable JS identity for that thing's life** — module-level, with its ESM binding, for every occasion but a factory result's member wrappers, which are allocated with the result (whose identity Part 9 §4 promises nothing about either way). This statement is about the named callable wrapper, not fresh per-value adapters created by a call (Part 3 §2.1), and not the per-crossing **conversion wrapper** a *callback* value receives (§5.5), which is a value-level artifact like an adapter — the two names are kept apart on purpose. No representation-direct v1 callback signature requires any wrapper at all (§5), which is what makes that subset's identity trivial rather than cached.

---

## 2. Arity

### 2.1 Hexagon calling foreign: exact declared arity

Hexagon calls checked extern callables (and inbound function values, §5.4) at their **exact declared arity** — the fixed visible arity of Part 4 §9, checked at compile time like every Hexagon call (Functions §5: "`f` expects 2 arguments, got 1"). The emitted call supplies exactly the declared arguments; the compiler never pads, drops, or reorders. An API's optional slot is modeled honestly with `Nullable(...)` and an explicit `Nullable.undefined` argument (Part 4 §9); rest parameters and overloads remain deferred (Part 4 §11).

### 2.2 JavaScript calling Hexagon: the trusted contract, no validation

A JavaScript caller of an exported Hexagon function is expected to satisfy its generated `.d.ts`. Under the trusted-boundary doctrine (Part 1 §1):

- **Extra JS arguments are naturally ignored** — an n-ary JS function ignores extras; this is a fact of the representation, documented, not a validated behavior.
- **Missing or invalid arguments violate the boundary contract**, with unspecified affected observations (Part 1 §3.1).
- **No general runtime arity validation is inserted.** No wrapper counts `arguments`; ordinary exported functions remain the direct emitted functions.

### 2.3 JavaScript invoking a Hexagon callback

The same two facts apply per invocation: JavaScript APIs that supply extra callback arguments (`forEach`'s `(value, index, array)`) are harmless against a Hexagon callback declared with fewer parameters — the extras are ignored by the representation. Supplying *fewer* arguments than the callback's declared parameters, or ill-typed ones, is a contract violation by the foreign API's binding declaration.

### 2.4 Function-typed extern `let` is a hard error

Part 4 §4.1's strict distinction — `fun` declares callable, `let` declares non-callable value — is sharpened here for the annotation-only corner: an extern `let` whose declared type is a function type is a hard error, since it declares a callable while dodging the callable keyword.

> extern callable declarations use `fun`; a binding of type `Int -> Int` is callable — write `fun f(x: Int) -> Int`

The rule reads the type, not its spelling: a declared type that is a function type once aliases are expanded — a plain alias, a parameterized one, an imported one — is refused too, and the report names the alias as written. With `type F = Int ->! Unit`, the row `let cbv: F` draws:

> extern callable declarations use `fun`; `F` is a function type, so the binding is callable — write `fun cbv(…)` with that type's parameters, arrow and result

`Nullable(F)` is not a function type, and an extern `let` of it stays a value.

Nothing is lost: an extern `fun` is already usable first-class (Part 4 §4.3). This is the confirmed Part 4 callable/value distinction, including the annotation-only spelling (§12.2).

---

## 3. `Unit` at the boundary

### 3.1 Faces

`Unit`'s JS representation is `undefined`; its `.d.ts` face is `void` in return position and `undefined` elsewhere (Part 1 §4.1). A `Unit`-returning Hexagon function or callback returns JavaScript `undefined` (Functions §9) whatever its tail: a call there answers `undefined` by §3.2's discard, and a tail that reads a `Unit` name, field, slot or element returns `undefined`, never what it read. Nothing is manufactured at the boundary. Meaningful callback results are preserved — a callback declared `Event -> Bool` returns its `boolean` to the foreign caller unchanged.

### 3.2 A declared `Unit` result is discarding, not trusting

**Every call Hexagon types `Unit` discards its result.** When Hexagon calls a foreign callable declared with result `Unit`, the foreign return value — whatever it is — is **discarded**: the call yields `()`, and the emitter never propagates a foreign return value into a `Unit`-typed position. The rule is stated at the call, where Hexagon knows the type, so it reaches a foreign function however Hexagon holds it: an `extern fun` row or receiver member declared `Unit`, and equally a function **value** whose type's result is `Unit` — an extern `fun`'s function-typed result, a function-typed record field, one under `Nullable`, a callback JavaScript hands over or hands back (§5.3). Declaring `: Unit`, on a row or inside a function type, therefore does *not* assert that the JavaScript implementation returns `undefined`; it asserts that the result is meaningless and unobserved.

This is the one deliberately lenient spot in the trusted boundary, and it is lenient by construction rather than by validation: discarding costs nothing, and it matches both TypeScript's `void`-assignability culture and this corpus's existing practice — Part 5's `set` emission (`request.timeout = 5000;`) already discards the JS assignment-expression value under the honest-`Unit` doctrine. The rejected alternative — treating a value-returning JS function declared `: Unit` as a §3.1 contract violation — would make every fire-and-forget use of a value-returning JS API (`array.push`, chaining APIs, `Map.prototype.set`) formally undefined behavior, for no observable benefit. Confirmed at review (§12.1).

**Emission writes the discard at the call**, by the call's position:

- **value position**: the call under `void` — `let u: Unit = g!(1)` emits `const u = void g(1);`, and a field's function, `r.run!(1)`, emits `void (r.run)(1)`;
- **the tail of a function or lambda whose result is `Unit`**: the call is a statement and the function returns nothing — `let run(cb: Int ->! Unit): Unit = cb!(1)` emits `const run = cb => { cb(1); };`, a lambda handed to a foreign API emits `f => { f(1); }`, a block ends in the bare call (`cb(2);`) with no `return`, and a `try` whose result is `Unit` holds the call as a statement inside the `try`;
- **statement position**: the call as written, since JavaScript discards there already.

No wrapper is introduced: a function value is the JavaScript object it was, so its identity holds (§5.3), and nothing is added where the call already stands as a statement.

**Where the discard would do nothing, none is written.** A call whose callee is known to answer `undefined` emits as the plain call: a Hexagon function definition, local or imported, whose own result is `Unit` (not a type variable called at `Unit`), which returns `undefined` whatever its tail (§3.1); an `extern fun` row declared `Unit`, whose own emission already discards; and the few compiler-supplied operations known to answer nothing. A receiver member's `Unit` call is already under `void` in value position and takes no second. Every other callee may hold a foreign function, and its `Unit` call discards: a parameter, a `let` bound to a value, a field, a call's result, a constraint member, whose honor may be any value, and a generic function whose declared result is a type variable, called at `Unit` — with `let apply<a>(f: () ->! a): a = f!()`, `apply!(g0)` emits `void apply(g0)`.

**A named limit: generic code.** The discard is at a call Hexagon types `Unit`. Generic code that calls a foreign function at a type variable — `Vector.map!(xs, g)` with `g` a foreign `Int ->! Unit` — cannot know that the result is `Unit`, so the structure it builds may hold what the foreign function returned. Nothing in Hexagon observes it: `Unit`'s instances are constants, the `()` pattern tests nothing (Pattern Matching §2.3), and a `Unit` tail returns `undefined` (§3.1). It is visible only where that structure, or a `Unit` value read out of it, crosses back to JavaScript (`JsValue.from(us)`; `export let raw: Unit = v`), which is an unspecified observation (Part 1 §3.1). Wrapping every inbound function whose result is `Unit` would close it, at the price of §5.3's identity for every such value, and is not done.

**Foreign `Unit` data is a separate case**, which the discard does not reach because no call is made. `Unit` data a foreign value carries — an `extern let`, a record field, a tuple slot or an element declared `Unit` — is representation-direct and trusted (Part 1 §4.1), so what JavaScript put there crosses unchanged. It is unobservable in Hexagon for the same reasons as the limit above, and visible only where it crosses back out to JavaScript.

The rule is direction-specific: it governs the calls Hexagon makes. An **exported Hexagon** function declared `: Unit` genuinely returns `undefined` whatever its body calls (§3.1), so its `void` face is honest with nothing added at the boundary.

### 3.3 Nullary functions

`() -> r` is a zero-parameter function on both sides; no unit value is passed in either direction (Functions §5.3). `Unit` never appears as a manufactured argument.

---

## 4. Foreign throws and exceptions across the boundary

Exceptions require **no boundary-specific mechanism in either direction**; this section consolidates what existing specs already fix.

### 4.1 Inbound: branded exceptions remain domestic; other throws use `JsError`

Any throw entering Hexagon from a foreign call — an extern `fun`/`method` call, a `get`/`set` property operation, a `new` construction, or an inbound function value's invocation (§5.3) — goes through Exceptions §7.4's ordinary two-stage discrimination. A branded Hexagon exception or fault remains domestic even if it travelled through foreign frames; every other thrown value takes the `JsError` foreign branch, with the raw value bound directly and no wrapper allocated (the wrapping is virtual, Exceptions §6.2). No arbitrary thrown value is decoded (Part 1 §1). JS's degenerate throws (`throw null`, `throw "oops"`) are unbranded and therefore foreign; the discriminator's null guard handles them. Whether a foreign throw is tracked is the row's claim (Effects §6.1): through a row that may fail it is a failure the call's mark shows, and through one that claims it cannot it breaks that claim and arrives untracked, a `JsError` all the same.

### 4.2 Outbound: Hexagon exceptions are honest JS throws

A Hexagon exception or fault thrown into JavaScript — whether by an exported function or by a Hexagon callback executing under a foreign caller — is the branded `Error` object of Exceptions §7.1: real stack, `name` discriminant, flat payload fields, `$hex` brand. Foreign code catches it as an ordinary `Error`; its `.d.ts` face, where exported, is Exceptions §7.5's intersection type. Nothing is unwrapped, translated, or double-wrapped at the boundary.

### 4.3 Through callbacks: round trips compose from the two rules above

A Hexagon callback that throws propagates a JS throw through the foreign caller (§4.2); if that throw travels through foreign frames and returns into a Hexagon `try` (the extern call that invoked the API), it is **still branded** — the domestic branch of the discrimination catches it as the Hexagon exception it never stopped being. A foreign callback invoked *by* Hexagon (an inbound function value) that throws surfaces as `JsError` (§4.1). A foreign API that catches, swallows, or replaces a Hexagon callback's throw does what that API does — the boundary makes no delivery promise on behalf of foreign control flow.

**What a row accepts says where a callback's failure goes.** A row's callback parameter is a callback like any (Effects §2.3, §2.4). A row that runs its callback and lets a throw come back out through its own frames, `Array.prototype.forEach`'s shape, writes the callback `->!` and its own arrow `>->`, and a caller's failure reaches the caller's mark. A row whose foreign code would swallow a throw or report it elsewhere — a listener, a timer, a scheduler — writes the callback `->~`: it accepts a callback that is impure and refuses one that may fail, so the failure is handled before the callback is handed over (`attempt`, a catch-all; Exceptions §5, §8.2).

---

## 5. Callbacks: the two v1 shapes

### 5.1 The rule and the mechanism

Callbacks are required for a usable JavaScript FFI, and v1 supports two shapes. The first and common one is the **representation-direct callback signature**: every callback parameter and result type crosses without per-call work, recursively under the nested-adapter rule (Part 1 §5.3). Such callbacks are passed as **the same JavaScript function object in both directions** — no wrapper, no copy, no identity translation:

```hexagon
extern from "event-source"
    export type Event
    export type Target

    export fun addListener(
        target: Target,
        callback: Event -> Unit,
    ) ->! Unit

    export fun removeListener(
        target: Target,
        callback: Event -> Unit,
    ) ->! Unit
```

`Event` is an opaque representation-direct foreign value and `Unit` is JavaScript `undefined`; no wrapper is required. Passing the same Hexagon function to `addListener` and then `removeListener` passes the same JS function identity naturally — the listener actually deregisters. **No wrapper cache exists in v1.** For these signatures identity preservation is a consequence of the representation, not a caching feature; for the one shape that does take a wrapper (§5.5) the cache is the deferred surface of §8 item 2, and v1 answers the identity question there with a foreign shim instead.

### 5.2 What qualifies

Representation-direct callback eligibility is applied recursively: primitives and native values, `Nullable`, records and unions in their specified emitted representations, declared exceptions and `Exn`, genuine Hexagon runtime values (`Hex.Vector`/`Hex.Map`/`Hex.Set`, crossing by identity), opaque extern types, `JsValue` *(#876; identity-crossing, and the type §5.5's workaround relies on)*, and function types built from the same set. **`Array(a)` is no longer in this set** *(#876)*: it is a captured foreign collection (Part 1 §2.2), copied at every crossing, and a callback invocation is a crossing — a signature naming it takes §5.5's conversion wrapper instead. Ordinary Hexagon functions are n-ary JavaScript functions with the same visible argument order (§1), so a function-typed callback parameter or result nests without ceremony.

A practical shape this admits: Node-style error-first callbacks, declared honestly against an opaque error type —

```hexagon
extern from "legacy-io"
    export type IoError

    export fun readText(
        path: String,
        callback: (Nullable(IoError), Nullable(String)) -> Unit,
    ) ->! Unit
```

### 5.3 Inbound function values

A foreign function entering Hexagon at a function-typed boundary position — an extern `fun`'s function-typed result, a function-typed record field, a callback handed back — is, symmetrically, the raw foreign function object as the Hexagon function value when its signature is representation-direct. Hexagon calls it at its exact declared arity (§2.1); its throws follow §4.1's discrimination; its declared signature is trusted (Part 1 §1); a call of it that Hexagon types `Unit` discards its result at the call (§3.2), never through a wrapper. Crossing back out, it is still the same object. A signature naming a captured collection takes §5.5's wrapper in this direction too: the Hexagon function value is a wrapper that copies the captured arguments on the way out and the captured result on the way in, at each call.

Because no wrapper binds a receiver, the declaration also asserts that this raw function is **receiver-independent**: calling it with no meaningful JavaScript `this` must satisfy the signature. A function-valued property that relies on its owning object as `this` is not honestly representable as a detached function value; bind it as an extern `method` with an explicit subject when possible, or use a JavaScript shim that binds the receiver.

### 5.4 Adapter-requiring callback signatures are rejected

The canonical example:

```hexagon
extern from "stream-tools"
    fun visit(callback: Seq(Int) -> Unit) ->! Unit
```

An arbitrary JS `Iterable<number>` would require a fresh persistent-`Seq` adaptation **at each callback invocation**, which drags in wrapper identity, retention, failure memoization, and lifetime questions that v1 deliberately refuses (Part 3 §10). V1 does not generate that wrapper. This is a hard error at the extern declaration, and it discharges the rejection Part 3 §9.3 and §11 assigned to this part. Per the Rewrite Rule, the diagnostic identifies the nested adapter-requiring type and names the three rewrites:

> callback parameter `Seq(Int)` requires a boundary adapter, which v1 callbacks do not support; use a type that crosses without an adapter (`Array(Int)` crosses through §5.5's conversion wrapper), perform an explicit eager conversion at a controlled boundary, or bind through a small JavaScript shim

The same rejection applies to any adapter-requiring type anywhere in a callback signature, in either direction, under Part 1 §5.3's recursive rule. It does **not** affect already-decided top-level `Seq` crossing (`extern fun values() ->! Seq(Int)`), whose one stable boundary adapter remains supported (Part 3), and it does not reach captured collections, which are not adapters and have their own wrapper (§5.5).

### 5.5 Captured-collection signatures: the conversion wrapper, with no identity promise *(#876)*

The second supported shape. A callback signature that names a captured foreign collection anywhere — `Array(Int) -> Unit`, `(Nullable(IoError), Array(Row)) -> Unit`, `Int -> Array(String)` — cannot cross as the same function object, because a captured collection is copied at every crossing (Part 1 §2.2, §5.4) and each invocation of the callback *is* a crossing. Such a callback crosses as a **conversion wrapper**: a fresh function, created where the callback value crosses, that at each invocation runs Part 1 §5.4's walk over every argument and the result at their declared types — copying the captured collections, carrying everything else by identity — and calls the original. A Hexagon callback handed to JavaScript is wrapped so that the arrays JavaScript passes in become Hexagon's own copies and the arrays Hexagon returns leave as copies; a foreign function value entering Hexagon (§5.3) is wrapped the other way round. Nothing else about the callback changes: arity is the declared arity (§2), `Unit` discards (§3.2), throws follow §4, foreign `this` is ignored (§6). **The wrapper faces as an ordinary n-ary JavaScript function in §1's sense**: its `length` is that arity and its `name` is empty — it is anonymous, as an arrow written in argument position is — and both properties carry the descriptors an ordinary function's carry. The wrapper contributes no spelling of its own, in particular no reserved `__` local (Lexer §3.2), and it reads nothing off the function it wraps, because the walk probes nothing (Part 1 §5.4).

**No identity promise.** The wrapper is created per crossing and is never cached: passing the same Hexagon function to a foreign API twice produces two wrapper objects, and a foreign API that registers and deregisters callbacks *by identity* — `addListener`/`removeListener` — will not match them. This is the recorded departure from §5.1's identity guarantee, of the same kind Part 3 §14.2 records for `Stream`, and it is confined to signatures that name a captured collection: a callback over events, primitives, records, and runtime collections keeps the same-object guarantee exactly as before. The recommended shape for a registration API whose payload is an array is a small **foreign shim that retains the wrapper and returns a disposal handle** — `subscribe(target, cb)` returning an unsubscribe function — so that removal never needs the identity the wrapper cannot supply; the alternatives are declaring the payload `JsValue` and decoding it with `JsValue.toArray` inside the callback, which makes the copy an explicit named step and leaves the callback representation-direct, or binding through an opaque foreign handle (Part 1 §2.2). An identity cache keyed by function and signature is the deferred upgrade (§8 item 2), now with a concrete customer; it is not part of v1.

---

## 6. Callback `this` is ignored

JavaScript may invoke any callback with a `this` value. **Hexagon callbacks cannot observe it, and v1 simply ignores it.** The original function object may be passed directly; JS invocation-supplied `this` has no Hexagon binding, and emitted Hexagon functions never read `this`. APIs that require callback code to observe the callback receiver are unsupported in v1: use an explicit receiver argument or a JavaScript shim. Symmetrically, §5.3's raw inbound function values must not require a receiver the Hexagon function type cannot express.

This is distinct from — and does not weaken — extern `method` (Part 5), where *Hexagon supplies* an explicit first subject and emission restores that subject as the JS receiver. The exclusion here is about `this` flowing *into* a Hexagon function's body, which has no slot for it.

---

## 7. Retention and capture

Callback retention by JavaScript is permitted and unbounded: foreign code may store a Hexagon function, call it later, call it repeatedly, or never call it. Nothing about crossing the boundary changes a Hexagon function's semantics — it closes over its environment per ordinary rules, and Hexagon's existing ban on capturing `var` across lambda boundaries (Statements) remains exactly as it is. **No synchronous/escaping/`@noescape`-style annotation exists or is planned**: the ban is checked at the lambda, not at the boundary, so the boundary needs no unverifiable claim about when foreign code will invoke what it holds.

---

## 8. Deferred surfaces (recorded, not designed)

Excluded from v1 and reserved for a later FFI/async deep dive; nothing here pre-commits their design:

1. **Callback arguments or results requiring `Seq`** or any other runtime boundary adapter (§5.4; Part 3 §10.3).
2. **Wrapper caching** keyed by original function plus boundary signature — §5.5's conversion wrappers are the first customer (a captured-collection callback registered and removed by identity); designing the cache means answering the retention question Part 3 §2.1 records against identity caches, and v1 answers it with the foreign-shim workaround instead.
3. **Callback-visible JavaScript `this`** or receiver-aware callback types (§6).
4. **Promise-returning callbacks, async callbacks, and rejection-channel integration** — await the async specification (Part 1 §4.4).
5. **Optional, overloaded, or rest/variadic callback signatures** — deferred with their extern-declaration counterparts (Part 4 §11).
6. **Runtime identity guarantees for callbacks repeatedly crossing through different adapting signatures** — meaningless until (1)–(2) exist.

**The revisit bar** for this family: a concrete foundational JavaScript API that cannot be bound honestly with representation-direct callbacks or a small explicit shim.

---

## 9. Diagnostics checklist

| Situation | Diagnostic (rewrite named) | Owner |
|---|---|---|
| adapter-requiring type in a callback parameter or result (either direction) | the §5.4 error: names the nested type; rewrites = representation-direct type / explicit eager conversion / JS shim | §5.4 (discharges Part 3 §9.3/§11's assignment) |
| captured collection (`Array(a)`) in a callback signature | not a diagnostic — the callback crosses through a conversion wrapper; identity is not promised, documented with the shim workaround | §5.5 |
| captured collection beneath one of the five Hexagon runtime containers the walk cannot enter, or in a Hexagon opaque type's representation, inside a callback signature | Part 1 §5.4's refusals, at the declaration | Part 1 §5.4 |
| function-typed extern `let` | "extern callable declarations use `fun`; a binding of type `Int -> Int` is callable — write `fun f(x: Int) -> Int`" | §2.4 |
| extern `let` whose declared type is a function type through an alias (plain, parameterized, imported) | "extern callable declarations use `fun`; `F` is a function type, so the binding is callable — write `fun cbv(…)` with that type's parameters, arrow and result" — the alias named as written (`Cb(Int)`, `Lib.G`); `Nullable(F)` is not refused | §2.4 |
| arity mismatch at a Hexagon call of a boundary function | ordinary Functions §5 compile-time arity error, unchanged | §2.1 |
| JS caller passing too few/ill-typed arguments to an exported function or Hexagon callback | not a diagnostic — contract violation, unspecified observations (Part 1 §3.1) | §2.2–2.3 |
| throw entering through a boundary call or inbound-function invocation | not a diagnostic — branded Hexagon exception remains domestic; every other value takes the runtime `JsError` path | §4.1 |
| raw inbound function value whose implementation requires `this` | not detectable — contract violation; bind as extern `method` or use a receiver-binding JS shim | §5.3, §6 |
| API requiring callback-visible `this` | not detectable — documented unsupported; explicit receiver argument or shim | §6 |

---

## 10. Acceptance sketches

```hexagon
-- (a) Identity round trip: same function object out, registered and removed
let onEvent(e: Event): Unit = log(Event.describe(e))
addListener!(target, onEvent)
removeListener!(target, onEvent) -- same JS identity; actually deregisters

-- (b) Extra JS callback arguments are harmless
-- foreign: array.forEach(cb) invokes cb(value, index, array)
extern from "helpers"
    fun each(values: Array(Int), callback: Int ->! Unit) >-> Unit
each!(xs, n => JsArray.push!(total, n)) -- index/array ignored by representation

-- (c) Meaningful callback result preserved
extern from "helpers"
    fun filter(values: Array(Int), keep: Int -> Bool) ->! Array(Int)

-- (d) Unit result is discarding
extern from "collections"
    type JsArray
    method push(arr: JsArray, value: Int) ->! Unit
    fun pushTo(arr: JsArray) ->! (Int ->! Unit)
JsArray.push!(arr, 3) -- JS push returns the new length; discarded
let add = pushTo!(arr) -- a foreign function value: the raw object (§5.3)
let u: Unit = add!(4) -- its answer discarded at the call: `const u = void add(4);`

-- (e) Hexagon exception through a callback, caught back in Hexagon
try
    -- a pure callback: the conduit's call is bare
    each(xs, n => if n < 0 then throw(Negative) else ())
catch
    Negative => ... -- still branded through the foreign frames
    JsError(e) => ... -- a throw from `each` itself lands here

-- (f) Rejected: adapter in callback position
extern from "stream-tools"
    -- ERROR (§5.4): names Seq(Int), offers the three rewrites; top-level Seq unaffected
    fun visit(callback: Seq(Int) -> Unit) ->! Unit
```

---

## 11. Open questions — none

The decision record for this part was complete, and §12 records the review resolution of its two draft clarifications. The genuinely undecided neighboring surfaces are all §8 deferrals with named owners.

---

## 12. Review resolutions

### 12.1 The `Unit`-discarding rule (§3.2)

**Confirmed.** A declared `Unit` result on a foreign callable means the emitter discards the foreign return value; it is not a trusted assertion that the implementation returns `undefined`. The rationale is §3.2's TypeScript `void` culture, Part 5 `set` precedent, and support for deliberately ignored value-returning APIs such as `array.push`.

### 12.2 Function-typed extern `let` (§2.4)

**Confirmed.** A function-typed extern `let` is a hard error sharpening Part 4 §4.1's callable/value distinction, with the `fun` rewrite named. Part 4 §4.1/§4.2 now records the annotation-only case directly.

---

## 13. Decisions log (quick reference)

| Decision | Where |
|---|---|
| Calling convention is the identity: visible order preserved; n-ary ↔ n-ary; no currying/uncurrying, packing, or spread; pipes resolved before emission; evidence trailing (Parts 8–9) | §1 |
| Exhaustive v1 boundary-function-wrapper occasions (adapted-position export wrapper, receiver-member wrapper, constrained-export ABI wrapper when needed); each wrapper is module-level and stable, distinct from fresh per-value adapters; matching constrained ABIs export directly; the only callback wrapper is §5.5's per-crossing conversion wrapper | §1, §5.1, §5.5 |
| Hexagon calls boundary callables at exact declared arity (compile-checked); no padding or reordering | §2.1 |
| JS callers governed by `.d.ts` contract: extras naturally ignored (representation fact), missing/invalid = contract violation; **no runtime arity validation** | §2.2–2.3 |
| Function-typed extern `let` is a hard error → `fun` (confirmed at review); *(#988)* a function type through an alias too — plain, parameterized or imported — the report naming the alias; `Nullable` of one stays a value | §2.4, §12.2 |
| `Unit`: `void`/`undefined` faces; **declared `Unit` result is discarding, not trusting** (confirmed at review); exported Hexagon `Unit` genuinely returns `undefined`; nullary functions pass no unit | §3, §12.1 |
| Exceptions need no boundary mechanism: branded Hexagon exceptions remain domestic on re-entry; other inbound throws → `JsError` (virtual wrapping, two-stage discrimination); outbound Hexagon throws are branded `Error`s; no delivery promise through foreign control flow | §4 |
| V1 callbacks = representation-direct signatures, recursive under Part 1 §5.3, as the same JS function object both directions, identity by representation, not caching, no wrapper cache of any kind; **plus** *(#876)* signatures naming a captured collection, through a per-crossing conversion wrapper that copies captured arguments and results at each invocation, **no identity promise** (foreign shim with a disposal handle as the workaround; identity cache deferred) | §5.1–5.2, §5.5 |
| Inbound foreign function values are the raw function object as the Hexagon value, symmetric on re-crossing; wrapped instead when the signature names a captured collection (§5.5) | §5.3 |
| Raw inbound function values assert receiver independence; a function requiring foreign `this` uses extern `method` or a JS shim | §5.3, §6 |
| Adapter-requiring callback signatures: hard error at declaration with three named rewrites; discharges Part 3 §9.3/§11; top-level `Seq` crossing unaffected | §5.4 |
| Callback `this` ignored; unobservable from Hexagon; receiver-requiring APIs → explicit argument or shim; distinct from extern `method` | §6 |
| Unbounded foreign retention permitted; `var`-capture ban unchanged; no escape annotations ever inserted at the boundary | §7 |
| Deferred: adapting callbacks, wrapper caches, callback `this`, async callbacks, optional/overload/rest callback signatures, cross-signature identity — one revisit bar (concrete foundational API) | §8 |
| *(#876)* The receiver-member wrapper of Part 5 §2.3 performs the walk when the member's signature names a captured collection — the third walk-carrying binding beside Part 7 §7 occasion 4 and Part 4 §4.3; not a new wrapper occasion | §1 |
| *(#988)* **Every call Hexagon types `Unit` discards its result**, at the call, whatever holds the foreign function — an `extern fun` row, a receiver member, or a function value (a function-typed result or field, under `Nullable`, a callback handed over or back): `void` in value position, a statement in a `Unit` tail, as written in statement position; no wrapper, so the value keeps its identity; no discard written where the callee is known to answer `undefined` (a Hexagon definition whose own result is `Unit`, an `extern fun` row, a receiver member, compiler-supplied operations known to answer nothing), while a constraint member and a generic function called at `Unit` discard; a `Unit`-returning Hexagon function returns `undefined` whatever its tail; the conversion wrapper discards; **named limit**: generic code that calls a foreign function at a type variable keeps its results in what it builds, unobservable in Hexagon and visible only to JavaScript; wrapping inbound functions to close it would cost §5.3's identity and is not done | §3.1–3.2, §5.3, §5.5 |
