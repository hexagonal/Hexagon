# Constraints in JavaScript

Inside Hexagon, the type checker chooses the instance for a constrained call. JavaScript
does not have Hexagon's instance system, so the required operations must become
ordinary JavaScript values.

In JavaScript, a Hexagon constraint is represented by a small object containing the
operations required by that constraint. This object is called a **constraint
dictionary**.

For example, ignoring its private compiler brand, a generated `Eq<Customer>`
dictionary has the general shape:

```js
const eqCustomer = Object.freeze({
  equals: (left, right) => left.id === right.id,
  notEquals: (left, right) => !eqCustomer.equals(left, right),
});
```

A generic function can receive this object and call `eqCustomer.equals(...)`. There is
no runtime search, prototype lookup, or hidden class hierarchy. It is a JavaScript
object containing functions. **Dictionary** describes the object's job; it is not a
special kind of JavaScript object. Hexagon generates these dictionaries from lawful
instances rather than asking JavaScript callers to invent competing ones.

Most JavaScript callers should not have to pass a dictionary for ordinary primitive
types. Hexagon therefore gives constrained exports two complementary forms:

- direct named functions for fundamental types, when the function has one constrained
  type; and
- one dictionary-taking generic function, for public user types and for functions with
  several constrained types.

## Fundamental types receive direct functions

Consider:

```hexagon
export let plus<a: Num>(left: a, right: a): a = left + right
```

Hexagon gives JavaScript callers direct functions for the fundamental numeric types:

```ts
export declare function plusNat(left: number, right: number): number;
export declare function plusInt(left: number, right: number): number;
export declare function plusFloat(left: number, right: number): number;
export declare function plusBigInt(left: bigint, right: bigint): bigint;
```

The complete fundamental set is:

```text
Nat  Int  Float  BigInt  Bool  String  Unit
```

This is a fixed language category. Records, unions, arrays, sequences, collections, and
user-defined types do not become fundamental merely because their JavaScript
representation happens to be simple.

Each constraint selects the fundamental types that actually honor it. `Num` applies to
`Nat`, `Int`, `Float`, and `BigInt`, so `plus` receives exactly those four functions. Another
constraint may produce a different subset. A function receives at most seven direct
functions, one for each fundamental type.

The generated name preserves a distinction that TypeScript cannot express in its type
alone. `plusInt` and `plusFloat` both accept `number`, but they promise different
Hexagon semantics.

## Direct really means direct

Representative JavaScript for `plus` is unsurprising:

```js
export function plusNat(left, right) {
  return left + right;
}

export function plusInt(left, right) {
  return left + right;
}

export function plusFloat(left, right) {
  return left + right;
}

export function plusBigInt(left, right) {
  return left + right;
}
```

These functions take no dictionaries. They are not wrappers around a generic function
that performs dictionary calls internally. The compiler emits the concrete operation
for each type.

Direct code must still preserve Hexagon's semantics. For example, `Eq<Float>` treats
`NaN` as equal to itself. Its generated equality cannot use bare JavaScript `===`, even
though `===` would be shorter. Removing dictionary plumbing must not change the
language's rules.

## Several constrained types use the generic function

A function with two or more constrained type variables receives no direct functions.
Their number would multiply: two variables that each admit all seven fundamental types
would need 49 of them. JavaScript calls such a function through its generic function,
described in the next section, passing the dictionaries its constraints require (see
"Dictionary parameters come last"):

```hexagon
export let combine<a: Show, b: Eq>(x: a, y: b): String = ...
```

```ts
combine(3, "x", showInt, eqString);
```

Hexagon code still calls `combine` without dictionaries. When a Hexagon call uses
fundamental types, as `combine(3, "x")` does, the compiler makes a private
dictionary-free copy for exactly those types, and only for the combinations the program
actually calls. These copies are not part of the JavaScript API.

An unconstrained type variable stays generic and does not count. `tag<a: Show>(x: a,
y: b)` has one constrained type, so it receives `tagInt`, `tagString`, and the rest, and
`b` adds no name suffix.

## User types use the generic function

Named functions cover the bounded fundamental set. Public user types share one generic
function under the original source name:

```ts
export declare function plus<a>(
  left: a,
  right: a,
  num: Num.Dictionary<a>,
): a;
```

The final `num` parameter is a constraint dictionary. The JavaScript implementation
uses its operations:

```js
export function plus(left, right, num) {
  return num.add(left, right);
}
```

A public `Rat` type with a public `Num<Rat>` dictionary can call it like this:

```ts
plus(half, third, numRat);
```

The generic function appears only when JavaScript could call it with dictionaries it
can obtain, one for each constraint. For a function with one constrained type, at
least one of them must be for a non-fundamental type such as `Vector(Int)` or `Rat`,
because the direct functions already cover the fundamental types. A function with
several constrained types has no direct functions, so fundamental dictionaries alone
are enough. The following function gets a generic function even when no non-fundamental
type honors `Bitwise` or `Integral`:

```hexagon
export let shift<a: Bitwise, n: Integral>(x: a, by: n): a = ...
```

```ts
shift(1, 2, bitwiseInt, integralInt);
```

A one-type function's generic function, once it appears, accepts fundamental
dictionaries too: `plus(1, 2, numInt)` works, though `plusInt(1, 2)` is the direct
route. If the necessary dictionaries are private, exporting the function would give
JavaScript callers an unusable entry point, so the generic function is omitted.

The original source name remains reserved for this generic form even while it is
absent. Direct functions always carry type suffixes such as `plusNat` and `plusInt`.

## Dictionary types describe their objects

Each constraint owns a distinct TypeScript dictionary type:

```ts
Num.Dictionary<a>
Signed.Dictionary<a>
Frac.Dictionary<a>
Eq.Dictionary<a>
Show.Dictionary<a>
```

There is no universal dictionary whose contents are guessed at runtime. The TypeScript
type states exactly which functions the object contains.

A dictionary contains the constraint's complete operation set, including operations
with defaults. `Eq.Dictionary<a>` therefore contains both `equals` and `notEquals`,
even when the Hexagon instance inherited `notEquals`:

```ts
declare const eqDictionaryBrand: unique symbol;
export declare namespace Eq {
  interface Dictionary<a> {
    readonly [eqDictionaryBrand]: a;
    readonly equals: (left: a, right: a) => boolean;
    readonly notEquals: (left: a, right: a) => boolean;
  }
}
```

The private TypeScript brand prevents an unrelated object with coincidentally similar
fields from being accepted accidentally. Ordinary calls remain trusted boundary calls;
Hexagon does not deeply inspect every dictionary object at runtime. The dictionaries
Hexagon publishes are frozen: TypeScript refuses an assignment to one of their
operations, and at runtime the assignment throws a `TypeError`.

## Dictionaries have predictable homes

Each public dictionary is exported from the module where its instance is written. Its
name joins the instance's two parts: the constraint's name with a lowercase first
letter, then the type's name.

```ts
import { numInt, signedInt, eqInt } from "./Hex/Int.js";
import { numRat, signedRat, fracRat } from "./Hex/Rat.js";
import { showString } from "./Hex/String.js";
```

`Num<Int>` is written in Hexagon's `Int` module, so `numInt` comes from `Hex/Int.js`.
Your own types work the same way. A module that declares
`export record Customer derives (Eq, Show)` also exports `eqCustomer` and
`showCustomer`. A module that only uses an instance written elsewhere does not export
it again.

These are ordinary named ESM exports, not properties installed on a `Rat` or `Num`
object, so your editor can offer `numInt` and `numRat` as soon as you type `num`. To
write a dictionary type yourself, import the constraint's name as a type from the
constraint's module:

```ts
import type { Num } from "./Hex/Num.js";
```

Some dictionaries depend on other dictionaries. Hexagon exports an ordinary factory
function for them, named the same way:

```ts
showVector(showString)
eqOption(eqInt)
showMap(showString, showInt)
```

`showVector(showString)` returns the dictionary for `Show<Vector(String)>`. The
factory takes the element dictionary needed to build the collection dictionary.

## Dictionary parameters come last

Ordinary source parameters retain their order. Dictionary parameters are appended at
the right edge:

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

This preserves Hexagon's subject-first convention:

```text
subject and ordinary arguments first
constraint dictionaries last
```

Pipes and dot calls keep supplying the first ordinary argument. Generating a direct
function removes only the dictionary parameters; it never moves a source parameter.

Dictionary order is stable: declared type-variable position first, then constraint
name. A base constraint is stored inside the more specific dictionary. An
`Ord.Dictionary<a>` therefore includes its required `Eq.Dictionary<a>`, and a caller
passes the `Ord` dictionary rather than repeating both.

## Public declarations determine the JavaScript API

The generated JavaScript surface depends on:

- the module's exported constrained functions; and
- the public dictionaries available in the compiled program.

It does not depend on private types, private dictionaries, or which calls happen inside
Hexagon. Removing the last internal use of `plus(Int, Int)` does not remove `plusNat` and `plusInt`.
Adding a private `Num<Secret>` instance does not add the generic `plus` function. The
private copies of a function with several constrained types do follow Hexagon's calls,
and for that reason they are never part of the JavaScript API.

JavaScript callers are invisible to Hexagon's analysis of internal calls. Keeping the
foreign surface tied to public declarations makes it stable under private refactoring.

A constrained export may have no JavaScript entry point. This happens when it has no
direct functions and no generic function: a function with one constrained type whose
constraint no fundamental type honors, when JavaScript cannot obtain a dictionary for
a public user type either; or a function with several constrained types when
JavaScript cannot obtain a complete set of dictionaries for any combination of types.
The export remains usable by other Hexagon modules. Generated
documentation and build reports identify the missing JavaScript surface: the Playground
shows a note naming such exports beside the generated code, though the command-line
build does not print one.

## Generated names are public API

A direct-function name is the source export name followed by its fundamental type
name:

```text
plus + Int = plusInt
plus + BigInt = plusBigInt
```

Renaming a type variable from `a` to `value` cannot change the JavaScript API, because
the suffix is a type name, never a variable spelling.

If a generated name collides with an explicit export or another generated name, the
compiler reports an error naming both declarations. It never silently adds numbers,
mangles the name, or chooses one export by source order.

Dictionary names are generated too. `honor Area<Int>` beside
`export let area<a: Area>` would export two `areaInt`s, a dictionary and a direct
function, so the compiler asks you to rename `area`. Two dictionaries of one module
that would share a name are the one exception: a module that honors a constraint for
two imported types both called `Box` may have no name it could change, so Hexagon
publishes neither dictionary. The Playground lists both instead, beside its note about
exports with no JavaScript entry point; the command-line build does not print the list.

Renaming the source function renames every generated function, and renaming a
constraint or a type renames its dictionaries. Constraining a second type variable
removes every direct function, leaving only the generic function, if it appears.
Changing constraints, fundamental instances, public dictionaries, dictionary
members, factory parameters, or dictionary-parameter order can also change the
JavaScript and TypeScript API. Packages
that exchange dictionaries must use compatible Hexagon runtime dictionary formats.

## Summary

- a constraint dictionary is a JavaScript object containing the operations required by
  one Hexagon constraint;
- an exported function with one constrained type receives a direct dictionary-free
  function for each permitted fundamental type;
- a function with several constrained types receives none: JavaScript calls its generic
  function, and Hexagon's own calls at fundamental types use private copies;
- the fundamental set is `Nat`, `Int`, `Float`, `BigInt`, `Bool`, `String`, and `Unit`;
- generated names append the fundamental type name;
- unconstrained type variables remain generic and add no suffix;
- public user types share a generic function under the original source name;
- generic dictionary parameters come after all ordinary source parameters;
- dictionary types describe complete, branded operation objects;
- each public dictionary is exported from the module where its instance is written,
  named for its constraint and type (`numInt`), and dependent dictionaries are
  created by factories;
- private implementation choices never reshape the JavaScript API; and
- generated names and dictionary shapes are public compatibility commitments.

Ordinary concrete calls remain direct. Genuinely generic JavaScript calls remain
possible by passing small, explicit objects containing the required operations.
