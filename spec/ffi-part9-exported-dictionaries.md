# Hexagon FFI Part 9: Exported Constraint Dictionaries

**Status:** Decided (July 2026), revised in place after external review (Sol) before landing. §8's restatement of Part 8 §4.1 follows Part 8's 2026-11-02 revision (Part 8 §13.4, §17.4). **Amended (#876):** a public dictionary handle, a public factory's result, and a published generic edition whose types name a captured foreign collection take stable copying wrappers beside the unwrapped internal dictionary, internal factory, and internal edition ordinary Hexagon evidence uses; inbound evidence is not walked; the costs are stated — §3.4, §4, §9, §10. **Implementation status:** §2's `Constraint.Dictionary<a>` interface is emitted, its base slots named as the JavaScript dictionary names them (§7.1, #725); the rest of the public-evidence surface — §3–§5's handles, factories, and closure — is not yet emitted (#886), and Part 8's base-name generic edition is not yet published (#1442); the amended wrappers land with them (#992). The checker's half of §3.4 — Part 1 §5.4's refusals at an exported constraint's member annotations — is implemented. Normative promotion of `spec/notes/ffi-exported-dictionaries.md` (§§3–10 of which Part 8 defers to by name). The note's two delegated completions were confirmed in §13: handles and factories live in the instance declaration's home module under the lowercased other-party name, and evidence suffixes retain maximal constraints per variable before ordering. Preserves Part 7's corrected wrapper rule: a constrained generic edition exports the matching internal trailing-evidence function directly; a stable wrapper exists only when public ABI plumbing requires one (§9). Revised 2026-11-15: the Companions line cites Constraints for coherence and instance visibility, an instance being visible where a module's imports reach its module (Modules §7.1); the part's rules are unaffected.
**Scope:** `Constraint.Dictionary<a>` declaration shapes and nominal TypeScript branding; constraint-owned fundamental handles (`Signed.int`); type-owned non-fundamental handles (`Rat.signed`); parameterized dictionary factories (`Vector.show(Show.string)`); the public-evidence closure and ownership/nameability rules; trailing evidence ordering; base constraint nesting and duplicate elimination; the relationship to Part 8's Algorithm G trigger; emission, identity, collisions, validation policy, and cross-package dictionary ABI.
**Not in scope:** the specialization set, Algorithm S/G/N mechanics, and the fundamental type set (Part 8, `ffi-zero-cost-fundamental-exports.md` — Decided; **this part does not repeat the specialization algorithm**); constraint semantics, instance coherence, and the orphan rule (Constraints §2–§6 — consumed); general export correspondence and `.d.ts` structure (Part 7); package-resolution mechanics (`packages.md`).
**Companions:** Constraints §5–§6 (coherence and instance visibility; dictionaries; base constraint slots; evaluation-freeness; the §6.4 `.d.ts` flag this part discharges for the generic-edition case); Part 7 §1/§2/§7 (correspondence, lowercase binders, direct-vs-wrapper); Part 8 §4–§6/§9 (trigger, public capability, names, ABI events); Modules §7/§11.5 (home module; dictionary emission); Functions §5.4 (subject-first).

---

## 1. Doctrine

Constraint dictionaries are invisible and unnameable in Hexagon source (Constraints §6). At the JavaScript/TypeScript boundary they become compiler/runtime-produced evidence objects **only where a JS caller needs the generic edition of a constrained-polymorphic export**. Three compilation regimes remain distinct, and the foreign surface adds an entry-point form, not a fourth semantic regime:

1. **Known concrete Hexagon code** resolves instances statically and erases evidence.
2. **Genuinely polymorphic Hexagon code** carries dictionaries internally as a trailing suffix.
3. **JavaScript calling a generic constrained export** passes compiler-produced dictionaries explicitly in the same stable trailing suffix.
4. **JavaScript fundamental specializations** (`plusInt`, `plusFloat`, …) are named monomorphic entry points with direct bodies and no dictionaries — Part 8's surface, referenced, not restated.

The boundary never requires runtime type dispatch, prototype inspection, global instance search, JS-authored instance records, or automatic per-user-type function explosion. JavaScript composes evidence from **public handles and factories**; it never constructs a dictionary field-by-field as the supported path (fabrication is possible, as everywhere in JS, and governed by the trusted boundary — §10).

---

## 2. `Constraint.Dictionary<a>`

### 2.1 One dictionary type per constraint

`Dictionary` is a TypeScript-only public type, one for each exported constraint, declared in the `.d.ts` of the constraint's home module inside a **type-only namespace named for the constraint**, so every use site qualifies it by the constraint's name:

```ts
Num.Dictionary<a>
Signed.Dictionary<a>
Eq.Dictionary<a>
Show.Dictionary<a>
```

These are **not** one universal dictionary type; each describes the operation record for one constraint at one value type. The qualifier names the constraint, not its module: a module exporting several constraints declares a namespace for each (`Alpha.Dictionary<a>` and `Beta.Dictionary<a>` from one file), and where a constraint and a type of its module share a name, the `.d.ts` declares both under it, TypeScript merging the namespace with the type and with any constructor of that name. The constraint's own `.d.ts` spells the namespace bare. Every other `.d.ts` binds it by a type-only **named** import from the constraint's home, never by a namespace import of that module, whatever qualifier the source wrote: a base written `Lib.Describe` is imported as `Describe`. The line is Part 7 §2.4's minted import, rung 5's, probed and placed as that rung's lines are, and where the home also exports a type of that name, the one line binds both; `Hex/Ord.d.ts` binds its base this way (§7.1):

```ts
import type { Eq } from "./Eq.js";
```

Inside a constraint's namespace, `Dictionary` is the interface itself, so a type the file spells `Dictionary` — declared in the module or imported into the file — would be captured there. A member's face reaches such a type through a file-level alias, minted under Part 7 §2.4's probe and written once, ahead of the brand of the first interface that needs it, with as many type parameters as the type takes. Outside the namespace the type keeps its own name, and the Hexagon line keeps the Hexagon face:

```hexagon
export union Dictionary(k) = Entry(k)
export constraint Lookup<a> =
    find(x: a, d: Dictionary(a)) -> Dictionary(Int)
    act(x: a, f: () ->! Unit) ->! Dictionary(a)
```

```ts
export type Dictionary<a> = { tag: "Entry"; item1: a };
export declare const Entry: <a>(item1: a) => Dictionary<a>;
type Dictionary_1<a> = Dictionary<a>;
declare const lookupDictionaryBrand: unique symbol;
export declare namespace Lookup {
  interface Dictionary<a> {
    readonly [lookupDictionaryBrand]: a;
    readonly find: (x: a, d: Dictionary_1<a>) => Dictionary_1<number>;
    /** Hexagon: `(a, () ->! Unit) ->! Dictionary(a)` */
    readonly act: (x: a, f: () => void) => Dictionary_1<a>;
  }
}
```

A type with no parameters takes `type Dictionary_1 = Dictionary;`. A qualified spelling (`Words.Dictionary`) and a base constraint named `Dictionary` (its slot typed `Dictionary.Dictionary<a>`) read their head as a namespace, which the interface is not, and need no alias; a file with no type spelled `Dictionary` writes none.

An exported constraint publishes its interface when it declares no implied type and every base constraint publishes one, the condition followed through bases of bases and across modules; any other constraint publishes nothing. A constraint that declares an implied type (Collections Part 2 §5) cannot bound a type variable in v1 (Collections Part 2 §7.2), so nothing can ask for its evidence; a base that publishes no interface — unexported, declaring an implied type, or itself over such a base — would leave the extending constraint's slot for it (§7.1) with no type to name. `Dictionary` has no runtime constructor or value, and its namespace holds types only, so it emits no JavaScript; handles and factories are the runtime surface (§3–§4).

### 2.2 Declaration shape: completed member set, nominal brand

The public dictionary shape is the constraint's **completed member set, including inherited defaulted operations**. `Eq.Dictionary<a>` contains both `equals` and `notEquals` even when the originating `honor Eq<T>` supplied only `equals` — the dictionary is the constraint's full API, not the instance author's keystroke record:

```ts
// Hex/Eq.d.ts  (#829: the standard library emits under Hex/, Packages §6; these comments name the emitted files, and these examples leave out the standard library's documentation lines)
declare const eqDictionaryBrand: unique symbol;
export declare namespace Eq {
  interface Dictionary<a> {
    readonly [eqDictionaryBrand]: a;
    readonly equals: (left: a, right: a) => boolean;
    readonly notEquals: (left: a, right: a) => boolean;
  }
}
```

```ts
// Hex/Num.d.ts
declare const numDictionaryBrand: unique symbol;
export declare namespace Num {
  interface Dictionary<a> {
    readonly [numDictionaryBrand]: a;
    readonly add: (left: a, right: a) => a;
    readonly multiply: (left: a, right: a) => a;
    readonly fromNat: (value: number) => a;
  }
}
```

```ts
// Hex/Signed.d.ts
import type { Num } from "./Num.js";
declare const signedDictionaryBrand: unique symbol;
export declare namespace Signed {
  interface Dictionary<a> {
    readonly [signedDictionaryBrand]: a;
    readonly Num: Num.Dictionary<a>;
    readonly subtract: (left: a, right: a) => a;
    readonly negate: (value: a) => a;
    readonly fromInt: (value: number) => a;
  }
}
```

The interface's rows come in one order: the brand; then one slot for each base constraint, in the extending declaration's written base-list order (§7.1); then every member in declaration order, defaulted members included. A member is a read-only property holding one TypeScript arrow, `readonly name: (parameters) => result`, its parameters named as the member's header names them; a name JavaScript reserves takes Part 7 §1.2 rule 4's `__<name>` spelling (a parameter `class` is `__class`). The interface's own type parameter is always `a`, whatever the declaration calls its subject.

- **The brand is Part 7 §5's non-exported `unique symbol` mechanism**, with one deliberate difference: the brand slot carries the type parameter (`readonly [brand]: a`), making `Eq.Dictionary<Rat>` and `Eq.Dictionary<number>` nominally distinct *and* inference-bearing — TypeScript can identify the value type from the evidence argument (diagnostic quality, §12). It is declared ahead of the namespace and spelled from the constraint's name, first letter lowered, then `DictionaryBrand` (`eqDictionaryBrand`); where that spelling is already in use, the brand moves aside to Part 7 §2.1's underscore suffix (`taggerDictionaryBrand_1`), as Part 7 §5's brands do. What counts as in use may reach past the names the file declares — a member parameter of that name moves the brand too; the brand is never exported, so where it lands changes nothing a consumer writes.
- **Branding is nominal TypeScript evidence, not runtime validation** (§10). Base constraint slots appear as nested dictionary fields (§7.1); members use the boundary faces of their Hexagon signatures with lowercase binders (Part 7 §2.2). A member whose contract carries a colour (any arrow but `->` — Constraints §2, Effects §13) has one TypeScript arrow like any face, and its Hexagon face rides the documentation line Effects §10 already emits for coloured faces; the prelude's dictionaries carry none, every prelude member being `->` (Effects §13.5) *(#867)*. That line prints the member's face without the constraint's own bound, which the interface already states. An author's doc comment on a member rides the same block, the Hexagon line after it (Doc Comments §7.3), and the constraint's own doc comment rides the namespace line:

```hexagon
{-- A thing that speaks. -}
export constraint Speak<a> =
    {-- Say it once. -}
    speak(x: a) -> String
    {-- Say it while doing something. -}
    act(x: a, f: () ->! Unit) ->! String
```

```ts
declare const speakDictionaryBrand: unique symbol;
/** A thing that speaks. */
export declare namespace Speak {
  interface Dictionary<a> {
    readonly [speakDictionaryBrand]: a;
    /** Say it once. */
    readonly speak: (x: a) => string;
    /**
     * Say it while doing something.
     *
     * Hexagon: `(a, () ->! Unit) ->! String`
     */
    readonly act: (x: a, f: () => void) => string;
  }
}
```

- **A member's own type variable is its arrow's own generic.** Where a member's header writes a type variable other than the subject, the interface binds only the subject, so the member's arrow binds the rest, lettered after the subject in the order the face first reaches them, whatever the header called them: `one(x: a, y: b) -> b` prints `readonly one: <b>(x: a, y: b) => b;`, and in a constraint whose subject is written `x`, `n(v: x, y: b, z: a) -> (a, b)` prints `readonly n: <b, c>(v: a, y: b, z: c) => [c, b];`. Constraints §2 states what such a variable is: the member's own, chosen afresh at each use and unconstrained, so the arrow's generic takes no dictionary parameter; a constraint on one has no spelling in v1 (Constraints §9 item 6).

---

## 3. Evidence handles and ownership

### 3.1 The home rule

Every lawful instance whose constraint and instance-head components are publicly nameable receives a **public handle** (nullary evidence) or **factory** (parameterized evidence, §4). Where it lives and what it is called follow one rule:

> **A handle or factory is exported from its instance's home module** — which, by the orphan rule (Modules §7), is either the type's home module or the constraint's home module — **and is named after the other party, lowercased.**

The two cases the decision note enumerated are this rule's two branches:

- instance declared with the **type** (the normal user-package case) → **type-owned**, named by the constraint: `Rat.signed`, `Customer.eq`;
- instance declared with the **constraint** (the fundamental instances; a user constraint honored for another package's type) → **constraint-owned**, named by the type: `Signed.int`, `MyShow.vector(...)`.

The rule is a derivation of ownership reality rather than a preference: only the instance's home module is guaranteed to exist in the declaring package — a user package honoring its constraint for `Vector` cannot add exports to the runtime's `Vector` module. Confirmed at review (§13.1).

### 3.2 Constraint-owned fundamental handles

Fundamental evidence lives under the constraint namespace for discoverability:

```ts
// Hex/Num.d.ts
export declare const nat: Num.Dictionary<number>;
export declare const int: Num.Dictionary<number>;
export declare const float: Num.Dictionary<number>;
export declare const bigInt: Num.Dictionary<bigint>;

// Hex/Signed.d.ts
export declare const int: Signed.Dictionary<number>;
export declare const float: Signed.Dictionary<number>;
export declare const bigInt: Signed.Dictionary<bigint>;
```

giving `Num.nat`, `Num.int`, `Signed.int`, `Signed.float`, `Signed.bigInt`, `Eq.string`, `Show.bool`, and so on. These remain useful even though fundamental *function* entry points are specialized (Part 8): factories and generic editions need composable evidence — `Vector.show(Show.string)` has nowhere else to get its element dictionary — and an export with two or more constrained variables, which has no specializations, is reached from JavaScript at fundamental types only through its generic edition and these handles.

### 3.3 Type-owned handles

Public non-fundamental evidence lives in the public type's companion module under the lowercase constraint name:

```ts
// Hex/Rat.d.ts
import type { Num } from "@hexagon/runtime/num";
import type { Signed } from "@hexagon/runtime/signed";

export declare const num: Num.Dictionary<Rat>;
export declare const signed: Signed.Dictionary<Rat>;
export declare const eq: Eq.Dictionary<Rat>;
export declare const show: Show.Dictionary<Rat>;
```

```ts
import * as Rat from "./Hex/Rat.js";
plus(half, third, Rat.num);
```

`Rat.signed` is ordinary namespace-import qualification — packages never mutate a central runtime object or attach properties to the `Rat` runtime value.

### 3.4 Materialization, freezing, identity

A public handle forces its instance dictionary to be **materialized as a module-level constant with stable ESM identity** — the same export-forces-materialization principle as Part 7 §12.2's constructors — even when no internal Hexagon code ever reifies that dictionary (internal known-concrete calls keep erasing evidence; Constraints §6.1). Dictionary objects **should be frozen** (`Object.freeze`) where practical; freezing is strongly recommended, not load-bearing (§10). Instance construction is evaluation-free (Constraints §6.3), so materialization has no initialization-order story.

**Captured foreign collections in member types** *(#876)*. A handle is a record of functions crossing outbound, and FFI Part 1 §5.4's walk applies to it as to any aggregate: when the dictionary type names a captured foreign collection (`Array(a)`, `JsMap(k, v)`, `JsSet(a)`) — a member returning or taking one — the **public handle's affected members are stable copying wrappers**, allocated once with the handle, each running FFI Part 1 §5.4's walk over its captured parameters on entry and its captured result on exit at every invocation; members naming none are the instance functions themselves; a nested base-dictionary slot (§7.1) inside a public handle **is** that base instance's own public handle, already wrapped by this paragraph — never a second wrapping, so `ord.Eq` and the base's handle are one object. An exported constraint's member parameters and result are boundary positions in their own right (FFI Part 1 §5.4's table), so Part 1 §5.4's refusals 1 and 2 apply at the member annotation, whether or not §5's closure publishes a handle (and item 7 as well: the member's face is the constraint's declaration while its body is an `honor` checked against that declared row, so an open row in a member signature would let an honor body read a field no face lists — a JavaScript caller through the public handle then hands it a live foreign value; every exported member signature is closed). The public handle keeps this section's stable identity and may still be frozen. It is then a **distinct object from the internal dictionary** — the unwrapped record ordinary Hexagon evidence uses (Constraints §6), which cross-module Hexagon polymorphic calls continue to pass and which copies nothing. **Public evidence passed back into a generic edition is accepted without an inbound dictionary walk**: lawful evidence is Hexagon's own linkage returning, and a fabricated dictionary is already §10's contract violation. The public wrappers inside such evidence remain active, so **an edition executing under public evidence pays the wrappers' copies at each member call** — a cost linear in the collection at every invocation, repeated as often as the edition invokes the member, never constant-time — accepted as a stated qualification of FFI Part 1 §5.4's copy-free internal-call principle: ordinary internal evidence is unwrapped, and execution under public evidence bears its boundary-wrapper costs. The §5 closure and Part 8's Algorithm G are unaffected; FFI Part 1 §5.4's nesting refusals and `JsValue.from` refusal apply to member types exactly as to any declared type, and dictionary generation bypasses none of them. This two-object shape is the compiler's specifically defined treatment of its own handles and does not lift Part 7 §7's refusal of ordinary exported non-function values (FFI Part 1 §5.4 item 4).

---

## 4. Parameterized dictionary factories

An instance whose evidence depends on other evidence is a real **factory function**; the public name is still the home rule's (§3.1):

```ts
// Hex/Vector.d.ts
export declare function show<a>(
  element: Show.Dictionary<a>,
): Show.Dictionary<Hex.Vector<a>>;

// Hex/Option.d.ts
export declare function eq<a>(
  element: Eq.Dictionary<a>,
): Eq.Dictionary<Option<a>>;

// Hex/Map.d.ts
export declare function show<k, v>(
  key: Show.Dictionary<k>,
  value: Show.Dictionary<v>,
): Show.Dictionary<Hex.Map<k, v>>;
```

```ts
plus(vecA, vecB, Vector.signed(Signed.int));       // if such an instance exists
render(items, Vector.show(Show.string));
```

- **"Parameterized dictionary factory" is the compiler term; the public surface is deliberately the short companion operation** `Vector.show(...)`. The name matches the implementation exactly: a real function accepting required dictionaries and returning the composed dictionary object.
- **Factory argument order** follows the instance head's declared type-parameter order; where one parameter requires several dictionaries, that parameter's evidence is ordered by the §6 constraint ordering. Argument order is ABI (§11).
- **Factories may memoize by input-dictionary identity.** Memoization is an implementation optimization and must not change evidence semantics; it is sound because global coherence (Constraints §5) guarantees two lawful dictionaries for the same public instance cannot disagree within one program graph. Callers must not rely on the *identity* of factory results either way — only handles (§3.4) promise stable identity.
- Factories are exported functions with stable ESM identity, exported directly per §9 (except the captured-collection case below, where the public factory is its own binding).
- *(#876)* A factory whose **result** dictionary type names a captured foreign collection has two bindings, as a handle has two objects (§3.4): the **public factory**, exported under the home rule's name, returns the public shape — affected members as stable copying wrappers, constructed with the result, so the wrappers live as long as the result and no longer — and the **internal factory** ordinary Hexagon evidence applies (Constraints §6.1; `dictionary-sharing.md` §3) is a separate function returning the unwrapped dictionary. A captured-collection result is therefore where the two stop being one binding, and the public name is not §9's direct-export case. The result-identity contract above is unchanged; dictionary **inputs** take no inbound walk (§3.4), so a memoizing factory may see two lawful input identities for one instance — the public handle and the internal dictionary — which the identity clause above already declines to promise anything about — and memoization, where used, is per binding, since a table shared across the two would hand a public caller an unwrapped result. A public factory result's **nested base-dictionary slot** (§7.1) is the base instance's own public handle, or that base's public factory result, already wrapped — never a second wrapping and never the unwrapped internal base; where the base instance has no public evidence (§5 condition 3 failing), the composed evidence stays private with §12's explanatory diagnostic (via §5).

---

## 5. The public-evidence closure

Public evidence is determined by **nameability, not current consumption**. A handle/factory exists iff:

1. the constraint is public;
2. the instance head's outer type constructor is public;
3. every type and evidence component appearing in the handle or factory signature is public;
4. the lawful instance is present in the compiled program graph.

A dictionary type naming a captured foreign collection changes nothing here: the handle or factory appears, with §3.4's wrapped members *(#876)*. When these hold, the handle/factory appears **even if no exported generic function currently consumes it** — public capability is stable under refactoring, supports separately compiled packages, and supplies composable inputs for factories needed elsewhere. This closure is exactly what Part 8 §4.1 consumes as "publicly obtainable": a public handle, or a public factory applied to recursively publicly obtainable inputs.

Internal instances remain compiler plumbing; their existence never reshapes a foreign module's public surface (Part 8 §5). Because instances ignore Hexagon's `export` syntax entirely (Constraints §5.3 — `export honor` remains illegal), evidence exposure is **generated from this rule**, never written by the user.

An instance failing condition 3 alone (a private type inside the factory signature) stays private with the §12 explanatory diagnostic when something exported would have needed it.

---

## 6. Trailing evidence and ordering

### 6.1 Two-ended elaboration

Hexagon privileges the first ordinary argument as the subject; evidence is neither a subject nor a source argument:

```text
pipe/source supplies from the left:  [subject] [ordinary arguments]
compiler/evidence supplies from the right:                        [evidence]
```

> Pipes elaborate at the left edge; constraint resolution elaborates at the right edge.

Source-level argument positions never move when evidence is inserted or erased; a Part 8 specialization removes only the suffix.

### 6.2 The ordering rule

For multiple constrained variables, evidence occupies a deterministic suffix ordered by **(type-variable ordinal, constraint name)** — the variable's position in the declared type-parameter list first, then the constraint name alphabetically within one variable. Ordinals, not spellings: alpha-renaming type variables in source can never change the ABI (the same stance as Part 8 §6.1's naming).

```hexagon
export let inspect<a: (Eq, Show), b: Ord>(subject: a, other: b): String = ...
```

```ts
export declare function inspect<a, b>(
  subject: a,
  other: b,
  eqA: Eq.Dictionary<a>,
  showA: Show.Dictionary<a>,
  ordB: Ord.Dictionary<b>,
): string;
```

Suffix **positions** are the ABI; the `.d.ts` parameter names (`eqA`, `showA`, …) are representative documentation, generated as lowercase-constraint + variable for readability, and carry no contract — a same-named tie (the paragraph below) disambiguates the generated names, which stay representative either way.

Within one variable the second key can tie: two **distinct declarations sharing a spelling** (Constraints §5.1.1). No module can declare such a pair, but a head meets one wherever two declarations' spellings converge — two imports, or the module's own declaration beside one — and spells it through the qualified form (`<u: (MA.Fancy, MB.Fancy)>`, Modules §3.1 — the one route, an import binding a module and nothing smaller, #762). Same-named entries order **positionally, by the written order of the declared conjunction** — the resolution the base-slot contest already takes (Constraints §6.2), and one every exported function can supply, Modules §4.1.1 refusing to export a function that leaves a constraint undeclared. An *inferred* same-named pair — possible only on a function no export accepts — takes no specified order, on §6.2.1's terms exactly *(#286)*.

#### 6.2.1 The ordinal's extent

The ordinal is a position in the **declared** type-parameter list, so it is defined exactly where such a list exists. Functions §4.2.1 makes a second introduction form canonical — a type variable is introduced by its first appearance in a parameter or return annotation — and a private function may mix the two:

```hexagon
let mix<b: Show>(x: a, y: b): String = show(x) ++ show(y)
```

`a` takes an evidence slot, its `Show` demanded by `show(x)` and discharged by nothing, while appearing in no declared list. It has no declared position and can have none: Modules §4.1.1 refuses to export a function that leaves a constraint undeclared, and writing the binder that makes the function exportable is the same act that gives its variables ordinals. Such a variable therefore takes no **public** position. Its evidence is internal, where it sits within the suffix is the implementation's, and no conforming program can observe it — this section's ABI is unaffected, because every constrained variable in an exported scheme is declared. A variable introduced by first use and left *unconstrained* raises no question at all: it takes no evidence and so needs no ordinal.

Unspecified is not unstable. An implementation still places the whole suffix deterministically, so that a callee's parameters and every call's arguments read one order; that agreement is a correctness obligation, and only the choice among orders is free.

---

## 7. Base constraints and duplicate elimination

### 7.1 Nesting

Base-constraint evidence is **nested in the extending constraint’s dictionary as slots** (Constraints §6.2 — the slot is the base declaration’s own name, verbatim; #718):

```ts
// Hex/Ord.d.ts
import type { Ordering } from "./Ordering.js";
import type { Eq } from "./Eq.js";
declare const ordDictionaryBrand: unique symbol;
export declare namespace Ord {
  interface Dictionary<a> {
    readonly [ordDictionaryBrand]: a;
    readonly Eq: Eq.Dictionary<a>;
    readonly compare: (left: a, right: a) => Ordering;
    readonly max: (left: a, right: a) => a;
    readonly min: (left: a, right: a) => a;
  }
}
```

Each slot takes exactly the name the JavaScript dictionary gives its key — one minting, Constraints §6.2's, contested slots numbered in the written base-list order — and is typed by its base's own interface, `Base.Dictionary<a>`. A base declared in another module is reached through §2.1's named import of its namespace, and that import writes the base's module as any face's import does (Part 7 §2.4's Reachability), so `Hex/Eq` is written wherever `Hex/Ord` is. The slot's name is Constraints §6.2's answer and the namespace's local is Part 7 §2.4's probe's, so the two need not agree. Over `<a: (A.Tag, B.Tag, Eq)>` they do — slots `Tag`, `Tag_1` and `Eq`, typed `Tag.Dictionary<a>`, `Tag_1.Dictionary<a>` and `Eq.Dictionary<a>` through `import type { Tag } from "./A.js"`, `import type { Tag as Tag_1 } from "./B.js"` and `import type { Eq } from "./Hex/Eq.js"` — but a module that also declared a `Tag` of its own would move both locals and neither slot.

A JS caller passes only the most specific required dictionary; an `Ord.Dictionary<a>` discharges both `Ord<a>` and `Eq<a>`.

### 7.2 Duplicate elimination: maximal constraints only

When a declaration constrains one variable with both a constraint and its (transitive) base constraint, the suffix must not request the base constraint’s evidence separately — it is already inside the extending constraint’s dictionary. The rule, stated normatively:

> Per constrained variable, the evidence suffix contains dictionaries for the **maximal constraints** only — those that are not (transitive) base constraints of another constraint declared on the same variable. Elimination happens before the §6.2 ordering is applied; the eliminated constraint's members are reached through the retained dictionary's nested slot.

So `<a: (Eq, Ord)>` produces one `Ord.Dictionary<a>` parameter, and the emitted body reaches `equals` as `ord.Eq.equals` (the slot is the base declaration’s name verbatim — Constraints §6.2, #718). Consequences, ABI-relevant: adding an extending constraint that newly subsumes a previously maximal constraint **changes the suffix** and is a breaking ABI event (§11); the internal Hexagon convention and the public edition apply the same canonicalization, which is what keeps §9’s direct export possible. Confirmed at review (§13.2).

---

## 8. Relationship to Part 8

By reference, adding nothing to Part 8's algorithms:

- **The generic base-name edition exists iff Algorithm G's trigger holds** (Part 8 §4.1): at least one complete, publicly obtainable evidence assignment for all constrained variables, with a non-fundamental component where the export has exactly one constrained variable (Part 8 §13.4). "Publicly obtainable" is §5's closure, recursively through factories.
- **The source base name is reserved** for the generic edition even while absent (Part 8 §6.1), which keeps the first qualifying public instance an **additive** ABI event and the loss of the last one a **breaking** event (Part 8 §9.4).
- **Fundamental specializations are not wrappers** over the edition and take no dictionaries (Part 8 §8.1); handles exist independently of specializations because factories and editions consume them (§3.2).
- Private types and internal call sites never reshape the surface (Part 8 §5); this part's §5 closure is the "public instance graph" input to that rule.

---

## 9. Emission: direct export, wrapper only for plumbing

The generic edition uses **the same trailing-evidence convention as internal polymorphic code** (§6, §7.2 canonicalization shared). Consequently, in the common case there is nothing to wrap:

> When the internal trailing-evidence function already has the public convention — source parameters in order, canonical evidence suffix — **it is exported directly**, with raw identity and stable ESM binding (Part 7 §1). A **stable module-level wrapper** is generated **only when public ABI plumbing requires one**: a supported top-level adapted position in the same signature (an `Iterable<a>` parameter declared `Seq(a)`, Part 3), a named conversion's required validation, an internal form that no longer matches the public convention (e.g. the optimizer split or specialized the only internal edition under Part 8 §8.2's freedoms), or *(#876)* **a signature naming a captured foreign collection** (FFI Part 1 §5.4; Part 7 §7 occasion 4) — the public base name then binds the stable export wrapper, which walks the captured source parameters and result, and the unwrapped edition retains a reserved internal spelling for Hexagon importers (Part 7 §7 occasion 4) — the direct-export emission below is the no-split case, exactly as occasion 4 does for an unconstrained export. The edition's *evidence* parameters are not walked (§3.4, §10).

This is Part 7's corrected direct-vs-wrapper rule applied to constrained exports. Where a wrapper exists it follows the corpus wrapper discipline: allocated once with the ESM binding, stable JS identity, no defensive validation (Part 6 §1; Part 7 §7). Representative emission of the direct case:

```js
export function plus(x, y, num) {
  return num.add(x, y);
}
```

---

## 10. Validation policy

- *(#876)* **Inbound evidence is not walked.** A dictionary arriving in the trailing suffix is accepted as it is (§3.4): lawful public evidence is Hexagon's own; a fabricated one is the contract violation below.
- **Fixed-arity v1 calls perform no routine evidence validation.** TypeScript's nominal brands (§2.2) catch ordinary mistakes statically; untyped JavaScript remains governed by the trusted boundary (Part 1 §1/§3.1). A fabricated or mutated dictionary is a contract violation with unspecified affected observations.
- **Dictionaries should be frozen where practical** (§3.4); freezing is hygiene, not a checked invariant. No language targeting JS can prevent deliberate boundary lies without the universal validation Hexagon rejects for ordinary fast calls.
- **The future variadic seam is recorded, not designed** (deferred with rest parameters, Part 4 §11): trailing evidence remains mechanically compatible with a typed variadic tuple and right-edge extraction, and *that* future case is pre-registered as one where runtime brand recognition **is** recommended, because an omitted dictionary could otherwise consume the final ordinary rest argument. Nothing about v1 changes.

---

## 11. Cross-package dictionary ABI

Public dictionaries from separately compiled Hexagon packages interoperate **only against a compatible `@hexagon/runtime` dictionary ABI version**. The ABI commitments:

- constraint member names and callable signatures (the completed member set, §2.2), a member's own type parameters among them — their count and order, where its header writes any;
- base constraint slots and their names — the base declarations’ own names, contested slots numbered in the extending declaration’s written base-list order (§7.1; Constraints §6.2), which makes **reordering a contested base list** an ABI event;
- evidence suffix ordering and duplicate-elimination canonicalization (§6.2, §7.2) — which makes **reordering a same-named conjunction** in an exported binder an ABI event, exactly as a contested base list's is *(#286)*;
- brand identity/recognition: one non-exported `unique symbol` for each interface, its slot carrying the subject (§2.2);
- factory argument order (§4);
- runtime package major compatibility.

**Adding, removing, or renaming a constraint member — including adding a defaulted member — is a public dictionary-ABI event**, as is changing base constraint structure, factory argument order, or evidence ordering (Part 8 §9.5 points here). Package metadata/interface files must eventually record the dictionary ABI/runtime version; the mechanics belong to the second distribution stage (Packages §5.2), which inherits this requirement; the first stage ships source and crosses no compiled boundary.

---

## 12. Diagnostics checklist

| Situation | Diagnostic (rewrite named) | Owner |
|---|---|---|
| JS call missing its evidence suffix (caught by TS) | the `.d.ts` names the expected `Constraint.Dictionary<a>` parameters; generated documentation lists candidate public handle homes (`Signed.int`, `Rat.signed`, `Vector.show(...)`) | §6, docs obligation |
| mismatched evidence in TypeScript | the nominal brand identifies the expected value type (`Eq.Dictionary<Rat>` vs supplied `Eq.Dictionary<number>`) | §2.2 |
| generated handle/factory name colliding with an explicit public export of the same module | hard error naming the instance and the explicit export; **fix is a source rename — the compiler never silently renames public evidence** (Part 8 §6.2 family) | §3 |
| public instance with an unnameable signature component, referenced by an exported generic surface | handle stays private; error explains which component is private and that exporting it would publish the evidence | §5 |
| incompatible runtime/dictionary ABI between packages | report both packages and both ABI versions where metadata permits, before the call | §11 |
| generic edition absent (no qualifying public assignment) on an export with one constrained variable | not an error — generated documentation points JS callers at the Part 8 specializations | §8 |
| generic edition absent on an export with two or more constrained variables (no complete public assignment) | not an error — Part 8 §3.4's zero-entry-point case and its visibility obligations | §8; Part 8 §3.4 |
| exported constraint member whose parameter or result names a captured foreign collection beneath one of Part 1 §5.4 item 1's containers or inside an opaque representation | Part 1 §5.4 items 1, 2 at the member annotation | §3.4 |

---

## 13. Review resolutions

### 13.1 The instance-home rule (§3.1)

**Confirmed.** The decision note enumerated two ownership cases (fundamental → constraint-owned; user type → type-owned) but omitted a user constraint honored for a type whose module the declaring package cannot touch (`honor MyShow<Vector(a)>`, lawful at the constraint's home). The unified rule — **home = the instance declaration's home module; name = the other party, lowercased** — covers all three without a new mechanism. Leaving the third case handle-less would contradict the public-evidence closure.

### 13.2 Duplicate-evidence elimination (§7.2)

**Confirmed.** Canonicalization retains **maximal constraints per variable, eliminating subsumed base constraints before ordering, identically in the internal and public conventions**. Keeping duplicates is redundant; applying elimination only after assigning positions would make positions unstable under equivalent constraint lists.

### 13.3 Runtime constraint-module layout (deferred, not blocking)

`@hexagon/runtime/signed`-style subpath specifiers, where an example uses one, are representative; the normative content is the dictionary type's qualified spelling, `Signed.Dictionary<a>`, and its home: the type-only namespace named for the constraint, declared in the constraint's home module (§2.1). How a handle is spelled is §3's, and nothing here fixes its qualifier. Exact specifier layout belongs to runtime packaging (with the Packages spec's second distribution stage, Packages §5.2). Flagged so promotion doesn't accidentally freeze a path spelling.

---

## 14. Decisions log (quick reference)

| Decision | Where |
|---|---|
| Evidence objects exist at the boundary only for JS callers of generic editions; three regimes + entry-point form; no runtime dispatch, instance search, or JS-authored instances | §1 |
| One `Dictionary` type per exported constraint, in a type-only namespace named for the constraint in its home module's `.d.ts` (`Signed.Dictionary<a>`): one namespace for each of a module's constraints, merged with a same-named type; reached elsewhere by a type-only named import of the namespace, never a namespace import, one line for a home's type and namespace spelled alike; a type the file spells `Dictionary` reached inside the namespace through a file-level alias; published only by an exported constraint declaring no implied type whose bases all publish one, transitively; no universal dictionary type; no runtime `Dictionary` value | §2.1 |
| Dictionary shape = the constraint's **completed member set including inherited defaults**; rows in order: brand, base slots, members; subject printed `a`; parameters named as the header names them; nominal brand via non-exported `unique symbol` whose slot carries `a` (inference-bearing); a coloured member's Hexagon face on its documentation line, without the constraint's bound; a member's own type variable is its arrow's own generic | §2.2 |
| **Home rule:** handle/factory exported from the instance declaration's home module, named after the other party lowercased — yielding constraint-owned `Signed.int` and type-owned `Rat.signed` as two branches (confirmed at review) | §3.1, §13.1 |
| Public handles force dictionary materialization: module-level constants, stable ESM identity, frozen where practical | §3.4 |
| Parameterized evidence is a real companion factory (`Vector.show(Show.string)`); argument order = instance-head parameter order (ABI); memoization licensed by coherence, identity of results unpromised | §4 |
| Public-evidence closure: nameability (4 conditions), never consumption; generated, never written (`export honor` stays illegal); feeds Part 8 §4.1's "publicly obtainable" | §5 |
| Two-ended elaboration doctrine; suffix ordered by (type-variable ordinal, constraint name), a same-named tie — two declarations, one spelling — by the declared conjunction's written order; positions are ABI, parameter names representative; the ordinal reaches exactly the declared variables, and a first-use constrained variable — never exportable — takes no public position | §6, §6.2.1 |
| Base constraint evidence nested (Constraints §6.2), each slot named as the JavaScript dictionary's key and typed `Base.Dictionary<a>`; callers pass the most specific dictionary; **suffix contains maximal constraints only**, eliminated before ordering, same rule internally and publicly (confirmed at review) | §7, §13.2 |
| Part 8 relationship by reference: Algorithm G trigger, base-name reservation, additive/breaking ABI events; specializations are not wrappers; handles independent of specializations | §8 |
| **Direct export of the internal trailing-evidence function when conventions match; stable wrapper only for ABI plumbing** (Part 7 correction preserved); wrapper discipline unchanged where one exists | §9 |
| No routine runtime evidence validation; TS brands mandatory; freeze recommended; variadic right-edge extraction deferred with pre-registered brand-validation recommendation | §10 |
| Cross-package compatibility requires a compatible dictionary ABI; member/base constraint/ordering/factory-order changes are ABI events (defaulted members included); metadata requirement inherited by the package spec | §11 |
| *(#876)* Captured foreign collections in dictionary types: public handle members, public factory results (per-result stable copying wrappers, a separate public factory binding), and published generic editions (Part 7 §7 occasion 4's stable export wrapper on source positions) are wrapped; internal dictionary, internal factory, and internal edition stay unwrapped; a nested base slot is the base's own handle; inbound evidence is never walked; an edition executing under public evidence pays the wrappers' copies at each member call — a stated, non-constant-time qualification of the copy-free internal-call principle; closure and Algorithm G unchanged; nesting and `JsValue.from` refusals not bypassed; D15's refusal of ordinary exported values not lifted | §3.4, §4, §5, §9, §10 |
