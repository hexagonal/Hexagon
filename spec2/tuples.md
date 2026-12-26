# Tuples

A tuple is a finite ordered product. Its **arity** is its number of components. Component types may differ. A component that is itself a tuple occupies one position. A generic operation can leave the arity open if its typing rule requires only a known prefix.

## Tuple notation

| Expression | Type, given `x: A` and `y: B` | Meaning |
| --- | --- | --- |
| `()` | `Unit` | Empty tuple |
| `(x)` | `A` | Grouped expression |
| `(x,)` | `(A,)` | One-tuple |
| `(x, y)` | `(A, B)` | Pair |
| `((x,), y)` | `((A,), B)` | Pair whose first component is a one-tuple |

The same comma rule applies to tuple expressions, types and patterns. Parentheses around a single item group it. A comma after that item forms a one-tuple. A list of two or more items may end in a comma without changing the arity. Write [`Unit`](fundamental-types.md#unit) for the empty tuple type and `()` for its value and pattern.

Tuple construction evaluates the components in increasing position order. The result has exactly those components. The [literal checking rule](products.md#expected-types-and-widening) applies when a tuple type is expected.

### Argument and parameter lists

Delimiters belonging to a call, a function parameter list or the inputs of a function arrow delimit a list. A trailing comma in such a list does not turn it into a tuple. A tuple supplied as one argument has its own parentheses.

| Form | Meaning |
| --- | --- |
| `f()` | Call with no arguments |
| `f(())` | Call with one argument of type `Unit` |
| `f(x,)` | Call with the single argument `x` |
| `f((x,))` | Call with a one-tuple |
| `f(x, y)` | Call with two arguments |
| `f((x, y))` | Call with a pair |
| `() -> Bool` | No parameters |
| `Unit -> Bool` | One parameter of type `Unit` |
| `(x,) => x` | Return the single argument |
| `((x,)) => x` | Destructure a one-tuple and return its component |
| `(Bool,) -> Int` | One parameter of type `Bool` |
| `((Bool,)) -> Int` | One parameter of type `(Bool,)` |

There is no implicit conversion between a tuple and an argument list.

## Selection and patterns

Use `t.i` to select position `i`. A position is a positive integer written in decimal digits. Positions begin at 1. The projection dot following an expression introduces a position when followed by digits. Consume the digit sequence alone. Thus `t.1.2` means `(t.1).2`, while `1.2` at the start of an expression is a decimal literal.

A projection requires at least `i` components. Its type and value are those of the selected component. Position zero, a negative position, a computed position and a position beyond a known arity are errors. Projection never takes a position counted from the end.

A tuple pattern requires exactly the arity written. Match its subpatterns against the corresponding positions in order. A wildcard `_` ignores one component. Destructuring a one-tuple extracts its component. Matching `()` requires `Unit`.

```hexagon
let (name, (paid,)) = ("Ada", (True,))
let first(t) = t.1
let firstOfPair((x, _)) = x
```

Here `name` is `"Ada"` and `paid` is `True`. The projection in `first` accepts any nonempty tuple. The pattern in `firstOfPair` requires a pair.

## Open tuple types

A tuple type may end with one remainder `...r`. Each instantiation supplies a finite sequence of zero or more component types. The preceding positions form the fixed prefix. The remainder is part of the type syntax. It introduces no value binding or variable-length argument list.

| Types supplied by `r` | `(...r)` | `(String, ...r)` |
| --- | --- | --- |
| None | `Unit` | `(String,)` |
| `Int` | `(Int,)` | `(String, Int)` |
| `Int`, `Dec` | `(Int, Dec)` | `(String, Int, Dec)` |

The type of `first` is `((a, ...r)) -> a`. The type `((...r)) -> Bool` takes one tuple of any arity. The form `(...r) -> Bool` is invalid because the input list of an arrow has fixed arity. A remainder cannot precede another component or another remainder. The types `(...r, b)`, `(...r, ...s)` and `(a, ...r, ...r)` are invalid.

To require at least `i` positions in an open tuple with a shorter known prefix, extend that prefix to length `i` with fresh component types and a fresh tail. Equate the old remainder with this extension. Apply the equation at every occurrence of the old remainder. In particular, selecting `t.3` also establishes that `t.1` and `t.2` exist, without determining their types.

## Tuple edits

The outer parentheses are part of the edit. In a call write `f((t set 3 = "hello"))`. The call's argument list cannot supply the edit's own delimiters. Numbered edits use the same position notation as selection.

For a tuple `t` of arity `n`, the following table specifies the result. Each operation follows [product evaluation](products.md#construction-and-edits).

| Expression | Required position | Result |
| --- | --- | --- |
| `(t set i = x)` | 1 through `n` | Check `x` against the existing type at `i`. Return the same tuple type with that component updated. |
| `(t replace i = x)` | 1 through `n` | Give position `i` the type and value of `x`. |
| `(t remove i)` | 1 through `n` | Delete position `i`. Shift every later component left by one. |
| `(t insert i = x)` | 1 through `n + 1` | Place `x` at `i`. Shift each original component at or after `i` right by one. |
| `(t prepend x)` | Any arity | Insert at 1. |
| `(t append x)` | Exact arity required | Insert at `n + 1`. |

Insertion at `i` requires only the first `i - 1` positions to exist. All positions after that prefix may remain open. Insertion and removal change arity by one. Neither `set` nor `replace` changes arity.

```hexagon
let one = (() insert 1 = True)
let empty = (one remove 1)
let nested = (one append ("Ada", False))
```

These produce `(True,)`, `()` and `(True, ("Ada", False))`. In `((t append b()) prepend a())` the evaluation order is `t`, `b()`, `a()`, even though the value from `a()` ends up first.

## Append and inference

Prepending has the general type `((...r), a) -> (a, ...r)`. For an append, the exact arity of the input or result must become known within the [definition that owns the decision](foundations.md#which-definition-settles-a-type). The types at those positions may remain polymorphic.

1. Give each written append occurrence a fresh result type. Record the relation between its input, new component and result separately from the ordinary type equations.
2. Solve the ordinary equations, including those contributed by annotations, patterns and the uses of shared types. A known prefix followed by an unconstrained remainder gives a lower bound only.
3. If an input has exact arity `n`, equate the result with its `n` component types followed by the new type. If the result has exact arity `m`, require `m > 0`, equate the input with its first `m - 1` components and equate the new type with its last component. Discharge the relation and resume ordinary solving.
4. Continue until no further relation can be discharged. Reject inconsistent equations. Reject any relation still unresolved at its owner's boundary. Do not default a remainder or try possible lengths to establish the missing arity.

Until the exact arity of one side is known, the append relation itself supplies no type information about its input, new component or result. Ordinary equations can constrain each of the three independently. Do not transfer a known prefix across the relation, infer equal inputs or components from equal results, or infer equal results from equal inputs and components. Two written appends retain separate relations even when their operands are identical. These restrictions also apply when choosing a field, operation or implicit conversion.

```hexagon
let stamp((name, amount), id) = ((name, amount) append id)
let tag(t, id): (String, Dec, Int) = (t append id)
```

The first definition accepts any pair and returns a triple. The second establishes the input type `(String, Dec)` from the result and requires an `Int` final component.

```hexagon
let inspect(t, x) =
    let result = (t append x)
    let (first, second) = result
    (second, first)
```

The pattern establishes that the shared result is a pair. The input must therefore be a one-tuple. The inferred type of `inspect` is `((a,), b) -> (b, a)`.

```hexagon
let lastColumn(t, x) = (t append x)
let primary(t) = (t append True).1
let decorate(t, flag) =
    if flag then (t prepend True) else (t append True)
```

Reject each definition. None establishes an exact arity. In `primary` the first component would be the new value for an empty input and an old component otherwise. In `decorate` the type checker cannot impose a condition on every position of an unknown tail to reconcile the branches.

### Local bindings and append

A local binding may retain a pending append when the unknown that controls the input or result arity [stays shared](foundations.md#which-definition-settles-a-type) with the enclosing definition. This includes a captured tuple and a tuple parameter kept monomorphic by the binding. Sharing only the new component is insufficient.

This permission extends transitively when the complete result of one retained append is the input of the next. The chain must start from a shared arity. A cycle alone cannot justify waiting. This rule concerns arity only. It supplies no component type and cannot postpone a field, operation or conversion choice that depends on a component still unknown through an append.

A helper with its own independent tuple must establish the arity before its callers are considered. No pending relation can leave the definition that owns the tuple or appear in an exported interface.

Keep the original obligation, even for an unused binding. For each use, instantiate the binding's type, equations, requirements and retained append relations together. Use one fresh substitution for the [eligible variables](foundations.md#generalisation-and-sharing) per use, including independent variables in the retained relations whose connection to the result depends on arity. Preserve the captured types and every ineligible variable across all copies. All copies carry the original interpretation of the body. This copies typing information only. The binding is evaluated once.

```hexagon
let label(t) =
    let marked() = (t append True)
    let (name, mark) = marked()
    (mark, name)

let report(t) =
    let attach(x) = (t append x)
    let (first, ok) = attach(True)
    let (second, title) = attach("Ada")
    (first, second, ok, title)

let outer(x) =
    let push(t) = (t append x)
    push(("Ada",))
```

* `label` has type `((a,)) -> (Bool, a)`. The pair pattern fixes the arity of the captured `t` and settles the original append in `marked`.
* `report` has type `((a,)) -> (a, a, Bool, String)`. The function `attach` generalises its independent argument. Either pair pattern establishes the same one-tuple input for both calls. Requiring a pair at one call and a triple at the other fails.
* Reject `outer`. The tuple belongs to `push`. Its later call cannot supply the missing arity.

```hexagon
let stampTwice(t) =
    let one = (t append True)
    let two = (one append False)
    let (name, first, second) = two
    (name, first, second)
```

The first append uses the shared input `t`. The second uses the complete result of the first, so both may wait. The triple pattern establishes that `one` is a pair and `t` a one-tuple. The inferred type is `((a,)) -> (a, Bool, Bool)`.

An append may wait even when a field choice in the same expression must be settled. Suppose `greet` takes a nominal `Customer` with an accessible `name` field.

```hexagon
let describe(t) =
    let read() = (greet(t.1), (t append True).1.name)
    let (only,) = t
    read()
```

Reject `describe`. The call establishes `t.1: Customer`, but the append has no exact arity when `read` is generalised. The receiver of `.name` has not been identified with the captured first component. [Field selection](records.md#field-selection) therefore requires a structural record. The later pattern reveals a conflict. Moving the pattern before `read` establishes the arity in time for the nominal selection.

The same restriction applies at a computed binding.

```hexagon
let early(t) =
    let n = (t append True).1.name
    let (only,) = t
    (greet(only), n)
```

Reject `early`. At the binding of `n`, the tuple `t` is shared. The receiver of `.name` occurs in the known prefix of the pending result and nothing yet requires its type to stay shared. Settle the selection by structural fallback here. The later pattern and call require a nominal `Customer` at that position.

### A computed function with a shared input

```hexagon
let apply(f, x) = f(x)
let id(x) = x

let inlineMark() = apply(t => (t append True), ("Ada",))

let storedMark() =
    let mark = id(t => (t append True))
    mark(("Ada",))
```

Both functions return `("Ada", True)`. In `inlineMark` the call supplies the arity directly. In `storedMark` the type of `t` is in argument position in the computed function type. It stays shared, so the call settles the original append as well as its instance. Every call must agree on the complete input type. Adding `mark(())` or `mark((True,))` to the same block would fail. Without any information establishing either arity, the original obligation still fails, even if `mark` is unused.

Writing `let mark = t => (t append True)` instead gives a finished function with an independent tuple parameter. Reject this binding before considering its calls. The same applies to `let mark = (t => (t append True), 0).1`. Both components are finished, so [the selection is finished](foundations.md#generalisation-and-sharing). The later call cannot supply the missing arity.

```hexagon
let tags() =
    let tag = id(t => (t append None))
    let (_, flag) = tag(("Ada",))
    let (_, name) = tag(("Ada",))
    (flag == Some(True), name == Some("Ada"))
```

Here `id` has the definition above. Accept `tags`. The input type is shared as in `storedMark`. The payload of `None` occurs only covariantly and can instantiate separately at `Bool` and `String`.

### Eligibility of computed results

```hexagon
let useBoth(t) =
    let none = (t append (x => x, None)).1.2
    let () = t
    (none == Some(True), none == Some("Ada"))
```

Accept `useBoth`. At the binding of `none`, the appended pair has type `(a -> a, Option(b))`. The argument occurrence of `a` keeps it shared. The payload `b` remains eligible. Once the pattern fixes `t` at `Unit`, each use selects its own instance of `Option(b)`. With `let f = (t append (x => x)).1` and the same pattern, calling `f` at both `Bool` and `String` fails because both calls share `a`.

### Defaults after append

Suppose `make` has the signature given in [Generalisation and sharing](foundations.md#generalisation-and-sharing).

```hexagon
let display(t) =
    let text = show((t append None))
    let (_,) = t
    text

let checked(t) =
    let item = make(1)
    let text = show((t append item))
    let (_,) = t
    (text, item == Some("Ada"))
```

Both functions take a one-tuple `(c,)`. In `display`, the requirements on the payload of `None` are still unknown at the binding of `text`. The pattern settles the append. The [local default](foundations.md#determination-and-local-defaults) then gives the payload type `Unit`. Retain `Show((c, Option(Unit)))` on the complete pair.

In `checked`, the pattern settles the same arity. The comparison fixes the shared `item` at `Option(String)`, so no payload default applies. Retain `Show((c, Option(String)))`. Applying a default as soon as the arity became known would wrongly reject the comparison.
