# Hexagon FFI Part 9: Exported Constraint Dictionaries

**Status:** Decided (July 2026), revised in place after external review (Sol) before landing. §8's restatement of Part 8 §4.1 follows Part 8's 2026-11-02 revision (Part 8 §13.4, §17.4). **Amended (#876):** a public dictionary handle, a public factory's result, and a published generic edition whose types name a captured foreign collection take stable copying wrappers beside the unwrapped internal dictionary, internal factory, and internal edition ordinary Hexagon evidence uses; inbound evidence is not walked; the costs are stated — §3.4, §4, §9, §10. **Implementation status:** §2's `Constraint.Dictionary<a>` interface is emitted, its base slots named as the JavaScript dictionary names them (§7.1, #725), and so is §3's public handle of every ground instance §5 admits, frozen (§3.4), with §3.3's collision errors and §5's build-report lines; the public factories of instances with type parameters (§4) are not yet published, and what is published for the compiler-built instances of `Unit`, `Vector`, tuples, and anonymous records is not yet settled (#886); Part 8's base-name generic edition is not yet published (#1442); the amended wrappers land with them (#992). The checker's half of §3.4 — Part 1 §5.4's refusals at an exported constraint's member annotations — is implemented. Normative promotion of `spec/notes/ffi-exported-dictionaries.md` (§§3–10 of which Part 8 defers to by name). The note's two delegated completions were confirmed in §13: handles and factories live in the instance declaration's home module, and evidence suffixes retain maximal constraints per variable before ordering. Preserves Part 7's corrected wrapper rule: a constrained generic edition exports the matching internal trailing-evidence function directly; a stable wrapper exists only when public ABI plumbing requires one (§9). Revised 2026-11-15: the Companions line cites Constraints for coherence and instance visibility, an instance being visible where a module's imports reach its module (Modules §7.1); the part's rules are unaffected. Revised 2026-11-30, ruled by James (#886 stage 2, #1444): a handle is named for both of its instance's parties, `numInt`, and exported from the module the instance is written in and from no other (§3.1, §3.2, §13.1); a public handle is frozen (§3.4, §13.4); a handle named as an explicit export, a Part 8 specialization, or a compiler-generated export of its module is an error, and two of a module's handles under one name publish neither (§3.3); an instance meeting §5's first two conditions is never refused a handle silently (§5); an instance whose constraint names `Seq`, `Array`, `JsMap`, or `JsSet` is withheld until #992 (§5, §13.4).
**Scope:** `Constraint.Dictionary<a>` declaration shapes and nominal TypeScript branding; public evidence handles, each named for both of its instance's parties and exported from the instance's module (`signedInt`, `signedRat`); parameterized dictionary factories (`showVector(showString)`); the public-evidence closure and ownership/nameability rules; trailing evidence ordering; base constraint nesting and duplicate elimination; the relationship to Part 8's Algorithm G trigger; emission, identity, collisions, validation policy, and cross-package dictionary ABI.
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

Every lawful instance whose constraint and instance-head components are publicly nameable receives a **public handle** (nullary evidence) or **factory** (parameterized evidence, §4); §5 states the conditions exactly. Where it lives follows one rule:

> **A handle or factory is exported from the module its instance is written in, and from no other.**

By the orphan rule (Modules §7) that module is the type's home module or the constraint's. The prelude's fundamental instances are written with their types (`honor Num<Int>` in `Int`), so `Hex/Int.js` exports `numInt`; a user constraint honored for another package's type is written at the constraint's home, which exports that handle. A module that imports an instance exports no handle for it: the dictionary it passes on in transit is plumbing (Dictionary Sharing §8).

The rule is a derivation of ownership reality rather than a preference: only the instance's home module is guaranteed to exist in the declaring package — a user package honoring its constraint for `Vector` cannot add exports to the runtime's `Vector` module. Confirmed at review (§13.1).

### 3.2 The handle's name

A handle is named for both of its instance's parties: the constraint's declared name with its first letter lowered, then the bare name of the head's type — `eqBox`, `numInt`, `fromBigIntRat`. One rule names every handle, whichever party's module the instance is written in. Only the constraint's first letter is lowered (`IO` gives `iO…`); a qualified head contributes its bare name (`honor Describe<Types.Box>` publishes `describeBox`); a `type` alias as the head contributes the name of the type it expands to (`honor IO<IntAlias>`, with `type IntAlias = Int`, publishes `iOInt`); and since the head's name begins with an uppercase letter, a handle is never a JavaScript reserved word. In a module `Shapes`:

```hexagon
export constraint Describe<a> =
    describe(x: a) -> String

export record Box derives (Eq) = { n: Int }
honor Describe<Box> =
    describe(b) = "box"
```

```ts
// Shapes.d.ts (excerpt)
import type { Eq } from "./Hex/Eq.js";
export declare const eqBox: Eq.Dictionary<Box>;
export declare const describeBox: Describe.Dictionary<Box>;

// Hex/Int.d.ts (excerpt)
export declare const numInt: Num.Dictionary<number>;

// Hex/Rat.d.ts (excerpt)
export declare const fromBigIntRat: FromBigInt.Dictionary<Rat>;
```

The declaration types the handle by its constraint's interface (§2) at the head's ordinary face, the namespace bound as §2.1 binds it everywhere: bare in the constraint's own `.d.ts`, elsewhere by a type-only named import from the constraint's home. A TypeScript caller imports the handle by name from the instance's module, and the namespace only to write a dictionary type of its own:

```ts
import { numInt } from "./Hex/Int.js";
import type { Num } from "./Hex/Num.js";
function plus<a>(x: a, y: a, numA: Num.Dictionary<a>): a { return numA.add(x, y); }
export const n: number = plus(1, 2, numInt);
```

The name carries both parties for two reasons: a qualifier `Num` cannot be both the module (`import * as Num`) and the constraint's type-only namespace (`import type { Num }`), TypeScript reading the two imports as one duplicate identifier; and a name of one party is not unique in its module, which would export `eq` twice where two of its types honor `Eq`. A handle is an ordinary named ESM export: no runtime object collects handles, and none is a property attached to a type's or a constraint's runtime value.

Fundamental handles are useful even though fundamental *function* entry points are specialized (Part 8): factories and generic editions need composable evidence — `showVector(showString)` has nowhere else to get its element dictionary — and an export with two or more constrained variables, which has no specializations, is reached from JavaScript at fundamental types only through its generic edition and these handles.

### 3.3 Names that collide

A handle's name is generated, so it can meet another public name of its module. Three such meetings are **hard errors**, each naming both and the source rename that fixes it, since the compiler never silently renames public evidence (§12):

- a handle named as an explicit export of its module: the fix is renaming the export;
- a handle named as a Part 8 specialization of its module, which arises where a constrained export is named as the lowered constraint beside one of that constraint's fundamental instances — `export let area<a: Area>` beside `honor Area<Int>` makes `areaInt` twice: the fix is renaming the constrained export, `area`;
- a handle named as an export the compiler generates for its module — the guard `isHexError` that exporting an exception generates (Exceptions §7.6), or an `extern enum`'s `fromJs…` and `toJs…` conversions (Foreign Enums §5.2): the error names what generates the other name and offers exactly the renames in the module that change one name and not the other. The guard's name is fixed, so renaming the constraint or the head type separates the two, whichever the module declares (either, where it declares both). A conversion's name is `fromJs` or `toJs` followed by its enum's name, so where the enum is the instance's head, renaming it renames the handle with it, and only renaming the constraint separates the two; where the constraint is declared in another module, the error says that no rename in this module separates them.

Two of a module's instances whose handles would take one name — heads of one bare name from two modules (`honor Describe<A.Box>` beside `honor Describe<B.Box>`), or two concatenations that meet (`Tag<IntBox>` and `TagInt<Box>`, both `tagIntBox`) — **publish neither handle**, and no error is reported: no source rename need exist, the two `Box`es belonging to other modules, and the program is lawful Hexagon whatever JavaScript can reach. The build report lists both (§5).

### 3.4 Materialization, freezing, identity

A public handle forces its instance dictionary to be **materialized as a module-level constant with stable ESM identity** — the same export-forces-materialization principle as Part 7 §12.2's constructors — even when no internal Hexagon code ever reifies that dictionary (internal known-concrete calls keep erasing evidence; Constraints §6.1). Where no member is wrapped (the next paragraph), the handle **is** that constant, exported under the handle's name beside the module's `__` linkage export of it (Dictionary Sharing §8), and a dictionary with a handle **is frozen** (`Object.freeze`) where it is defined:

```js
// Shapes.js (excerpt)
const __Describe_Box = Object.freeze({ describe: __Describe_Box_describe });
export { __Describe_Box };
export { __Describe_Box as describeBox };
```

A handle's base slot (§7.1) holds its base instance's handle, the same object: `ordBool.Eq === eqBool`. A dictionary with no handle is plumbing and is not frozen. Nothing Hexagon emits writes to a dictionary, so freezing changes no program's results; it makes a write through a handle throw, and it is hygiene, not load-bearing (§10). Instance construction is evaluation-free (Constraints §6.3), so materialization has no initialization-order story.

**Captured foreign collections in member types** *(#876)*. A handle is a record of functions crossing outbound, and FFI Part 1 §5.4's walk applies to it as to any aggregate: when the dictionary type names a captured foreign collection (`Array(a)`, `JsMap(k, v)`, `JsSet(a)`) — a member returning or taking one — the **public handle's affected members are stable copying wrappers**, allocated once with the handle, each running FFI Part 1 §5.4's walk over its captured parameters on entry and its captured result on exit at every invocation; members naming none are the instance functions themselves; a nested base-dictionary slot (§7.1) inside a public handle **is** that base instance's own public handle, already wrapped by this paragraph — never a second wrapping, so `ordBox.Eq` and `eqBox` are one object. An exported constraint's member parameters and result are boundary positions in their own right (FFI Part 1 §5.4's table), so Part 1 §5.4's refusals 1 and 2 apply at the member annotation, whether or not §5's closure publishes a handle (and item 7 as well: the member's face is the constraint's declaration while its body is an `honor` checked against that declared row, so an open row in a member signature would let an honor body read a field no face lists — a JavaScript caller through the public handle then hands it a live foreign value; every exported member signature is closed). The public handle keeps this section's stable identity and is frozen as every handle is. It is then a **distinct object from the internal dictionary** — the unwrapped record ordinary Hexagon evidence uses (Constraints §6), which cross-module Hexagon polymorphic calls continue to pass and which copies nothing. **Public evidence passed back into a generic edition is accepted without an inbound dictionary walk**: lawful evidence is Hexagon's own linkage returning, and a fabricated dictionary is already §10's contract violation. The public wrappers inside such evidence remain active, so **an edition executing under public evidence pays the wrappers' copies at each member call** — a cost linear in the collection at every invocation, repeated as often as the edition invokes the member, never constant-time — accepted as a stated qualification of FFI Part 1 §5.4's copy-free internal-call principle: ordinary internal evidence is unwrapped, and execution under public evidence bears its boundary-wrapper costs. The §5 closure and Part 8's Algorithm G are unaffected; FFI Part 1 §5.4's nesting refusals and `JsValue.from` refusal apply to member types exactly as to any declared type, and dictionary generation bypasses none of them. This two-object shape is the compiler's specifically defined treatment of its own handles and does not lift Part 7 §7's refusal of ordinary exported non-function values (FFI Part 1 §5.4 item 4).

---

## 4. Parameterized dictionary factories

An instance whose evidence depends on other evidence is a real **factory function**; its public name and home are a handle's (§3.1, §3.2):

```ts
// Hex/Vector.d.ts
export declare function showVector<a>(
  element: Show.Dictionary<a>,
): Show.Dictionary<Hex.Vector<a>>;

// Hex/Option.d.ts
export declare function eqOption<a>(
  element: Eq.Dictionary<a>,
): Eq.Dictionary<Option<a>>;

// Hex/Map.d.ts
export declare function showMap<k, v>(
  key: Show.Dictionary<k>,
  value: Show.Dictionary<v>,
): Show.Dictionary<Hex.Map<k, v>>;
```

```ts
plus(vecA, vecB, signedVector(signedInt)); // if such an instance exists
render(items, showVector(showString));
```

- **"Parameterized dictionary factory" is the compiler term; the public surface is deliberately an ordinary function named as a handle is**, `showVector(...)`. The name matches the implementation exactly: a real function accepting required dictionaries and returning the composed dictionary object.
- **Factory argument order** follows the instance head's declared type-parameter order; where one parameter requires several dictionaries, that parameter's evidence is ordered by the §6 constraint ordering. Argument order is ABI (§11).
- **Factories may memoize by input-dictionary identity.** Memoization is an implementation optimization and must not change evidence semantics; it is sound because global coherence (Constraints §5) guarantees two lawful dictionaries for the same public instance cannot disagree within one program graph. Callers must not rely on the *identity* of factory results either way — only handles (§3.4) promise stable identity.
- Factories are exported functions with stable ESM identity, exported directly per §9 (except the captured-collection case below, where the public factory is its own binding).
- *(#876)* A factory whose **result** dictionary type names a captured foreign collection has two bindings, as a handle has two objects (§3.4): the **public factory**, exported under §3.2's name from §3.1's home, returns the public shape — affected members as stable copying wrappers, constructed with the result, so the wrappers live as long as the result and no longer — and the **internal factory** ordinary Hexagon evidence applies (Constraints §6.1; `dictionary-sharing.md` §3) is a separate function returning the unwrapped dictionary. A captured-collection result is therefore where the two stop being one binding, and the public name is not §9's direct-export case. The result-identity contract above is unchanged; dictionary **inputs** take no inbound walk (§3.4), so a memoizing factory may see two lawful input identities for one instance — the public handle and the internal dictionary — which the identity clause above already declines to promise anything about — and memoization, where used, is per binding, since a table shared across the two would hand a public caller an unwrapped result. A public factory result's **nested base-dictionary slot** (§7.1) is the base instance's own public handle, or that base's public factory result, already wrapped — never a second wrapping and never the unwrapped internal base; where the base instance has no public evidence (§5 condition 3 failing), the composed evidence stays private with §12's explanatory diagnostic (via §5).

---

## 5. The public-evidence closure

Public evidence is determined by **nameability, not current consumption**. A ground instance — one with no type parameters, written or derived — has a public handle iff:

1. its constraint publishes a dictionary interface (§2.1), so a sealed constraint, one declaring an implied type, and one over such a base give none;
2. its head is a fundamental type (Part 8 §2) or a type exported from its home module — an exported opaque type counts, a private type does not;
3. each of its base slots (§7.1) holds a public handle: its base instance's, published by this same rule in this module or in the base instance's own module;
4. it is not **withheld**: until the boundary wrappers its members would need are emitted (#992), an instance of a constraint a member of which names `Seq`, `Array`, `JsMap`, or `JsSet` anywhere in a parameter or result, or of a constraint extending such a constraint, has none; and
5. no other instance of its module meeting conditions 1–4 would take its handle's name (§3.3).

An instance with type parameters has a public factory iff:

1. the constraint is public;
2. the instance head's outer type constructor is public;
3. every type and evidence component appearing in the factory signature is public;
4. the lawful instance is present in the compiled program graph.

When these hold, the handle or factory appears **even if no exported generic function currently consumes it** — public capability is stable under refactoring, supports separately compiled packages, and supplies composable inputs for factories needed elsewhere. Once #992's wrappers lift condition 4, a dictionary type naming a captured foreign collection changes nothing here: the handle or factory appears, with §3.4's wrapped members *(#876)*. This closure is exactly what Part 8 §4.1 consumes as "publicly obtainable": a public handle, or a public factory applied to recursively publicly obtainable inputs.

A ground instance meeting conditions 1 and 2 is never refused a handle silently: it publishes one, or §3.3's error names it, or Part 8 §10's build report lists it with its reason — `withheld` (condition 4), `tie` (condition 5), or `base` (condition 3), the last naming the base instance its slot holds. A base slot holds no public handle where its base instance published none, whether in this module or in another, which the record then names; or where the slot holds a dictionary the compiler builds in place, as a slot for a base at `Bool` does outside `Hex.Bool`: `honor Pretty<Bool>`, for `constraint Pretty<a: Show>`, publishes no `prettyBool`, and its record names `Show<Bool>`. The report lists nothing that conditions 1 and 2 refuse — a sealed constraint, one declaring an implied type, a private head — and no instance with type parameters: the declaration shows why.

Internal instances remain compiler plumbing; their existence never reshapes a foreign module's public surface (Part 8 §5). Because instances ignore Hexagon's `export` syntax entirely (Constraints §5.3 — `export honor` remains illegal), evidence exposure is **generated from this rule**, never written by the user.

An instance failing a factory's condition 3 alone (a private type inside the factory signature) stays private with the §12 explanatory diagnostic when something exported would have needed it.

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
- **A public handle is frozen** (§3.4); freezing is hygiene, not a checked invariant. No language targeting JS can prevent deliberate boundary lies without the universal validation Hexagon rejects for ordinary fast calls.
- **The future variadic seam is recorded, not designed** (deferred with rest parameters, Part 4 §11): trailing evidence remains mechanically compatible with a typed variadic tuple and right-edge extraction, and *that* future case is pre-registered as one where runtime brand recognition **is** recommended, because an omitted dictionary could otherwise consume the final ordinary rest argument. Nothing about v1 changes.

---

## 11. Cross-package dictionary ABI

Public dictionaries from separately compiled Hexagon packages interoperate **only against a compatible `@hexagon/runtime` dictionary ABI version**. The ABI commitments:

- constraint member names and callable signatures (the completed member set, §2.2), a member's own type parameters among them — their count and order, where its header writes any;
- base constraint slots and their names — the base declarations’ own names, contested slots numbered in the extending declaration’s written base-list order (§7.1; Constraints §6.2), which makes **reordering a contested base list** an ABI event;
- evidence suffix ordering and duplicate-elimination canonicalization (§6.2, §7.2) — which makes **reordering a same-named conjunction** in an exported binder an ABI event, exactly as a contested base list's is *(#286)*;
- brand identity/recognition: one non-exported `unique symbol` for each interface, its slot carrying the subject (§2.2);
- handle names (§3.2) — which makes **renaming a constraint or a head type** an ABI event, since it renames every handle it names;
- factory argument order (§4);
- runtime package major compatibility.

**Adding, removing, or renaming a constraint member — including adding a defaulted member — is a public dictionary-ABI event**, as is changing base constraint structure, factory argument order, or evidence ordering (Part 8 §9.5 points here). Package metadata/interface files must eventually record the dictionary ABI/runtime version; the mechanics belong to the second distribution stage (Packages §5.2), which inherits this requirement; the first stage ships source and crosses no compiled boundary.

---

## 12. Diagnostics checklist

| Situation | Diagnostic (rewrite named) | Owner |
|---|---|---|
| JS call missing its evidence suffix (caught by TS) | the `.d.ts` names the expected `Constraint.Dictionary<a>` parameters; generated documentation lists candidate public handles and factories with their modules (`signedInt`, `signedRat`, `showVector(...)`) | §6, docs obligation |
| mismatched evidence in TypeScript | the nominal brand identifies the expected value type (`Eq.Dictionary<Rat>` vs supplied `Eq.Dictionary<number>`) | §2.2 |
| generated handle/factory name colliding with an explicit public export of the same module | hard error naming the instance and the explicit export: "the public handle `describeBox` of instance `Describe<Box>` conflicts with exported `describeBox`; rename `describeBox`"; **fix is a source rename — the compiler never silently renames public evidence** (Part 8 §6.2 family) | §3.3 |
| handle name colliding with a Part 8 specialization of the same module | hard error naming the instance and the constrained export: "the public handle `areaInt` of instance `Area<Int>` conflicts with the specialization `areaInt` generated from `area`; rename `area`" | §3.3; Part 8 §6.2 |
| handle name colliding with an export the compiler generates for the same module (the `isHexError` guard; an `extern enum`'s conversions) | hard error naming the instance and what generates the other name, and offering exactly the renames in the module that change one name and not the other: "the public handle `isHexError` of instance `Is<HexError>` conflicts with the guard `isHexError` that exporting an exception generates; rename `Is` or `HexError`", "the public handle `fromJsMode` of instance `FromJs<Mode>` conflicts with the conversion `fromJsMode` that `extern enum Mode` generates; rename `FromJs`"; where no rename in the module separates the two names (a conversion's collision, the constraint declared elsewhere), the error says so | §3.3 |
| two instances of one module whose handles would take one name | not an error — neither publishes; the build report lists both (`tie`), and any instance whose base slot held one (`base`) | §3.3, §5 |
| instance withheld until #992 | not an error — no handle; the build report lists it (`withheld`) | §5 |
| instance a base slot of which holds no public handle | not an error — no handle; the build report lists it (`base`), naming the base instance, and its module or that the compiler builds it in place | §5 |
| public instance with an unnameable signature component, referenced by an exported generic surface | handle stays private; error explains which component is private and that exporting it would publish the evidence | §5 |
| incompatible runtime/dictionary ABI between packages | report both packages and both ABI versions where metadata permits, before the call | §11 |
| generic edition absent (no qualifying public assignment) on an export with one constrained variable | not an error — generated documentation points JS callers at the Part 8 specializations | §8 |
| generic edition absent on an export with two or more constrained variables (no complete public assignment) | not an error — Part 8 §3.4's zero-entry-point case and its visibility obligations | §8; Part 8 §3.4 |
| exported constraint member whose parameter or result names a captured foreign collection beneath one of Part 1 §5.4 item 1's containers or inside an opaque representation | Part 1 §5.4 items 1, 2 at the member annotation | §3.4 |

---

## 13. Review resolutions

### 13.1 The instance-home rule and the handle's name (§3.1–§3.3)

**Confirmed; the name ruled by James 2026-11-30 (#886 stage 2, #1444).** The decision note enumerated two ownership cases (fundamental instances at the constraint's module; a user type's at the type's) but omitted a user constraint honored for a type whose module the declaring package cannot touch (`honor MyShow<Vector(a)>`, lawful at the constraint's home). The unified rule — **home = the module the instance is written in** — covers all three without a new mechanism. Leaving the third case handle-less would contradict the public-evidence closure. **Name = both parties, the constraint's first** (§3.2): a name of one party under its module's qualifier cannot be typed beside §2.1's namespace and is not unique in a module whose two types honor one constraint, while the two-party name is one rule for every instance, and the fundamental instances stay where they are written. Declined: an object per type or per constraint holding its handles as properties (four emitted shapes, one of which has no `.d.ts` spelling, and a module collecting another's instances must import it, which can close an initialization cycle); and reserved `__` names (Lexer §3.2 files a public spelling a generator chooses as a face, and a handle is written at every generic call). Two handles of one module under one name publish neither rather than failing (§3.3), since no source rename need exist.

### 13.2 Duplicate-evidence elimination (§7.2)

**Confirmed.** Canonicalization retains **maximal constraints per variable, eliminating subsumed base constraints before ordering, identically in the internal and public conventions**. Keeping duplicates is redundant; applying elimination only after assigning positions would make positions unstable under equivalent constraint lists.

### 13.3 Runtime constraint-module layout (deferred, not blocking)

`@hexagon/runtime/signed`-style subpath specifiers, where an example uses one, are representative; the normative content is the dictionary type's qualified spelling, `Signed.Dictionary<a>`, and its home: the type-only namespace named for the constraint, declared in the constraint's home module (§2.1). How a handle is named and where it is exported are §3's. Exact specifier layout belongs to runtime packaging (with the Packages spec's second distribution stage, Packages §5.2). Flagged so promotion doesn't accidentally freeze a path spelling.

### 13.4 Freezing and withholding (§3.4, §5)

**Ruled by James 2026-11-30 (#886 stage 2).** A dictionary with a public handle is frozen where it is defined, and only such a dictionary: nothing Hexagon emits writes to a dictionary, so freezing changes no program's results, and private dictionaries are plumbing, outside the public promise. An instance of a constraint whose member names `Seq`, `Array`, `JsMap`, or `JsSet` is withheld rather than published raw until #992's wrappers exist, since the raw dictionary would cross the boundary without the copy or adapter its members need (§3.4); it is listed in the build report, not refused, and its constraint's interface (§2) is published regardless. No standard-library instance is withheld.

---

## 14. Decisions log (quick reference)

| Decision | Where |
|---|---|
| Evidence objects exist at the boundary only for JS callers of generic editions; three regimes + entry-point form; no runtime dispatch, instance search, or JS-authored instances | §1 |
| One `Dictionary` type per exported constraint, in a type-only namespace named for the constraint in its home module's `.d.ts` (`Signed.Dictionary<a>`): one namespace for each of a module's constraints, merged with a same-named type; reached elsewhere by a type-only named import of the namespace, never a namespace import, one line for a home's type and namespace spelled alike; a type the file spells `Dictionary` reached inside the namespace through a file-level alias; published only by an exported constraint declaring no implied type whose bases all publish one, transitively; no universal dictionary type; no runtime `Dictionary` value | §2.1 |
| Dictionary shape = the constraint's **completed member set including inherited defaults**; rows in order: brand, base slots, members; subject printed `a`; parameters named as the header names them; nominal brand via non-exported `unique symbol` whose slot carries `a` (inference-bearing); a coloured member's Hexagon face on its documentation line, without the constraint's bound; a member's own type variable is its arrow's own generic | §2.2 |
| **Home rule:** handle/factory exported from the module its instance is written in, and from no other (confirmed at review); **name:** the constraint's name with its first letter lowered, then the head type's bare name (`numInt`, `signedRat`, `describeBox`; an alias head by the type it expands to), one rule for every instance, never a reserved word, imported by name; an ordinary named ESM export, no runtime object collecting handles (ruled 2026-11-30) | §3.1, §3.2, §13.1 |
| Collisions: a handle named as an explicit export, a Part 8 specialization, or a compiler-generated export of its module is a hard error fixed by a source rename (the export; the constrained export; for a generated export, exactly the renames that change one name and not the other: the constraint or the head type against the fixed `isHexError`, the constraint alone against an `extern enum`'s conversion); two handles of one module under one name publish neither, listed in the build report, no error | §3.3, §12 |
| Public handles force dictionary materialization: module-level constants, stable ESM identity; a dictionary with a handle frozen where it is defined, and the handle that constant where no member is wrapped; a base slot holds the base's handle, the same object | §3.4, §13.4 |
| Parameterized evidence is a real factory function named and homed as a handle is (`showVector(showString)`); argument order = instance-head parameter order (ABI); memoization licensed by coherence, identity of results unpromised | §4 |
| Public-evidence closure: never consumption; a ground instance's handle by five conditions (published interface; fundamental or exported head; a public handle in every base slot; not withheld until #992; no name shared in its module), a factory by nameability (4 conditions); an instance meeting the first two never refused silently: §3.3's error names it, or the build report lists it as withheld, tied, or lacking a base's handle; generated, never written (`export honor` stays illegal); feeds Part 8 §4.1's "publicly obtainable" | §5, §13.4 |
| Two-ended elaboration doctrine; suffix ordered by (type-variable ordinal, constraint name), a same-named tie — two declarations, one spelling — by the declared conjunction's written order; positions are ABI, parameter names representative; the ordinal reaches exactly the declared variables, and a first-use constrained variable — never exportable — takes no public position | §6, §6.2.1 |
| Base constraint evidence nested (Constraints §6.2), each slot named as the JavaScript dictionary's key and typed `Base.Dictionary<a>`; callers pass the most specific dictionary; **suffix contains maximal constraints only**, eliminated before ordering, same rule internally and publicly (confirmed at review) | §7, §13.2 |
| Part 8 relationship by reference: Algorithm G trigger, base-name reservation, additive/breaking ABI events; specializations are not wrappers; handles independent of specializations | §8 |
| **Direct export of the internal trailing-evidence function when conventions match; stable wrapper only for ABI plumbing** (Part 7 correction preserved); wrapper discipline unchanged where one exists | §9 |
| No routine runtime evidence validation; TS brands mandatory; public handles frozen; variadic right-edge extraction deferred with pre-registered brand-validation recommendation | §10 |
| Cross-package compatibility requires a compatible dictionary ABI; member/base constraint/ordering/factory-order changes are ABI events (defaulted members included), as is renaming a constraint or a head type, which renames its handles; metadata requirement inherited by the package spec | §11 |
| *(#876)* Captured foreign collections in dictionary types: public handle members, public factory results (per-result stable copying wrappers, a separate public factory binding), and published generic editions (Part 7 §7 occasion 4's stable export wrapper on source positions) are wrapped; internal dictionary, internal factory, and internal edition stay unwrapped; a nested base slot is the base's own handle; inbound evidence is never walked; an edition executing under public evidence pays the wrappers' copies at each member call — a stated, non-constant-time qualification of the copy-free internal-call principle; closure and Algorithm G unchanged; nesting and `JsValue.from` refusals not bypassed; D15's refusal of ordinary exported values not lifted | §3.4, §4, §5, §9, §10 |
