# Pattern matching

A `match` expression evaluates a subject and selects one arm. Each arm has a [pattern](patterns.md), an optional `when` guard of type `Bool` and a body after `=>`. The pattern's names are local to its guard and body. Each arm has a fresh scope.

```hexagon
let describe(count: Option(Nat)) =
    match count with
        None => "unknown"
        Some(n) when n > 0 => "in stock"
        Some(_) => "empty"
```

Write at least one arm. A data match must be exhaustive. The subject can have an initially unknown type. An explicit subject can also have an attached [`catch`](exceptions.md#protected-expressions).

A bare `match` followed by arms is a unary function literal. It has a fresh implicit parameter and matches that parameter on invocation. Write neither a subject nor `with` in this form. It cannot have an attached `catch`.

```hexagon
let present = match
    Some(_) => True
    None => False
```

## Execution

1. Evaluate the subject once. On normal return try arms in written order.
2. Within the arm try the pattern in [written test order](patterns.md#forms-and-bindings). A mismatch discards the bindings made on the failed route. In `p | q` a mismatch of `p` continues with `q`. A success of `p` commits to that alternative. A later mismatch outside the choice never reopens it.
3. If the entire pattern mismatches, continue with the next arm. Otherwise evaluate its guard, if any, once with the successful bindings. On `False` discard the bindings and continue with the next arm. Keep all effects already performed. Never try another alternative of this arm after entering its guard.
4. An absent guard or `True` selects the body. Evaluate only that body. A failure, fault or divergence anywhere in this sequence has its ordinary outcome. It cannot cause a retry.

In `((True)a | (True)b, True)` suppose view `a` returns `True` and the second tuple component is `False`. The arm mismatches without demanding `b`. The following alternatives overlap on one input.

```hexagon
let choose(pair: (Int, Int)) =
    match pair with
        (0, x) | (x, 0) when x > 0 => x
        _ => -1
```

On `(0, 0)` the first alternative binds `x`. The guard runs once and the fallback returns `-1`. Both alternatives are useful. Each can also match inputs that the other cannot.

### First demand and sharing

Invoke a view the first time its test is reached, even if every component is ignored. For example, when `0 => 600` precedes a view that faults on zero, a subject of zero returns `600` without that fault. The same rule applies inside handlers after checking [admission](exceptions.md#admission-to-a-handler).

On normal return retain the observation for this match. Reuse it on every later demand for the same declaration at the same subject position, including after a failed subpattern or a false guard. An alias denotes the same declaration. A position identifies the path from this subject through cases, slot positions, record fields, element positions, fraction numerators and denominators, and enclosing view results. Equal values in different positions do not share an observation by virtue of equality. On a singleton vector the first and last element occupy one position.

Discard observations when the match ends. Start afresh for each invocation or new binding match. In [development](values.md#debugging) a shared view performs its diagnostics only on first demand. Optimisation must preserve this behaviour. In particular an impossible body can still have a reached test that faults or diverges.

## Inferring the subject

Require only the information needed at each position. Use the same rules for an explicit subject, an implicit parameter and a [binding pattern](patterns.md#binding-positions). A wildcard or binder supplies no test. Instantiate each resolved constructor signature once. Equate its result with the subject type and its slots with the corresponding positions. Instantiate a resolved view similarly, equating its input with the subject and its outputs with the component positions. A string pattern establishes `String`. [Numeric literals](patterns.md#numeric-literal-patterns) contribute their requirements. Never specialise a rigid type parameter to make a pattern fit.

### Lookup and equality

Look up a bare constructor lexically first. If absent, use only the accessible constructor of that name belonging to the independently established type at the position. Qualification fixes the declaration. Respect aliases, visibility and [pattern name collisions](patterns.md#names-and-visibility). Never search for a type by enumerating declarations or instances. Knowing `Option` alone cannot settle a bare name inside `Some`.

```hexagon
let rank(value) =
    match value with
        Some(Equal) => 1
        Some(Ordering.Less) => 0
        Some(Greater) => 2
        None => 3
```

Suppose `Ordering.Less` designates a constructor of a visible three-case ordering type and neither other name has a competing binding. The qualified case establishes the payload type. Accept all six orders of the three `Some` arms.

Allocate the subject, component and binder types once. Propagate the following information together until no further facts follow.

* Ordinary type equations, including shared bindings and annotations.
* Signatures of resolved cases and views, [field requirements](records.md#field-selection) and the equations of determined bracket reads.
* Compulsory argument equalities and the outer structure common to every permitted way of satisfying a directed argument requirement.

For an existing argument, equality is compulsory when the independent equations exclude every permitted nonidentity widening at that position. Otherwise retain the directed requirement. A parameter of type `Nat` or of a nominal ordering type fixes its whole source type. A `Vector(Int)` parameter establishes a vector but its elements could still be `Nat` or `Int`. For `total` taking `Vector(Int)`, both `(total(xs), xs[1])` and `(xs[1], total(xs))` establish a vector receiver. If `xs` is a `Vector(Nat)`, the read yields a `Nat`. Likewise, passing a bound `Nat` to an `Int` parameter preserves the binding's type.

A compulsory equality arising from a supplied value does not by itself give an [independent destination](callbacks.md#destinations-through-calls) to another argument, operand or arm.

A waiting signature supplies no equations between its slots and subject. In particular, an imported view cannot establish the home needed for its own collision check using its signature or the patterns on its output. Commit each lookup once. Propagating additional equations never re-elaborates an expression or changes a selected operation.

### Waiting for information

Before generalising, keep components of an unresolved case or view shared with the subject, including nested dependencies. Carry one unresolved choice across an inner binding only when [everything it needs remains shared](foundations.md#which-definition-settles-a-type). Unrelated variables remain eligible. After resolution a view's result can have parameters independent of its subject. Do not reopen a completed binding to generalise again.

An independently determined bracket read can establish the type needed for lookup. At a bracket decision, process reads by nesting height, innermost first. In one layer hold any read whose receiver or key depends on a component of a case, view or [method call](methods.md#waiting-for-a-receiver) still awaiting lookup. Decide the others from the same facts. Require a known receiver. For vectors preserve an established slice key and otherwise require a natural position. Propagate again after each decision layer and reconsider waiting reads. A case pattern or desired result cannot choose a slice or cause a failed position to be retried.

```hexagon
let labels(events: Vector(Event.Event), names: Vector(String), i) =
    match events[i] with
        Window(w) => names[w]
        At(k) => [names[k]]
```

Suppose the only cases of `Event.Event` are `Window(Range)` and `At(Nat)`. The first read independently selects a position. Its result settles both case names. Their signatures then establish a slice for `w` and a position for `k`. A read such as `items[j]` in `Group(items)` also waits for the receiver.

If propagation stops with the remaining reads waiting on unknown names, reject unresolved lookup at its owner. Require the owner of each unresolved case or view before structural field fallback, numeric defaults or final call equalities. None can rescue an unknown case or view owner. For a method waiting on a local numeric choice, apply the [numeric receiver rule](methods.md#numeric-receivers). Inference order never determines test order.

## Possible values

Check coverage once the outermost definition containing the pattern has settled its types. Use final information about shared variables. Treat generalised parameters as unknown. An omitted case contributes no type equation, constraint or default. In particular, omission cannot choose `Never`.

Use the following conservative test for whether a type can supply a value.

* `Never` cannot. A visible product cannot if any required component cannot. The empty tuple can.
* A visible closed sum can if at least one case has a possible payload. A nullary case always has a possible payload.
* Summarise each visible declaration once as a formula in its parameters. A reference from a slot to any declaration in its own mutually recursive group counts as possible, whatever the arguments. Continue checking the other slots. Apply other visible summaries at their actual arguments. Opening a written nested constructor for a pattern test still exposes its declared slots.
* Treat remaining types as potentially inhabited, including unknown and opaque types and functions returning `Never`. A collection can be empty even if its element type is `Never`.
* An [open sum](exceptions.md#the-open-sum) includes future alternatives. A view's output type constrains what the view can return normally. It supplies no proof that the subject itself is empty.

In `union Plan(a) = Done(a) | Retry(Plan(Never), a)` the recursive slot counts as possible. For `Plan(Int)` a match must account for `Retry` as well as `Done`. For `Plan(Never)` the separate required `a` slot makes each case impossible.

## Coverage and shadowing

Use two versions of the same question. Can a candidate pattern still succeed after earlier unguarded arms?

| Check | Shapes to consider | Error |
| --- | --- | --- |
| Exhaustiveness | Possible shapes only | An added wildcard can still succeed. |
| Irrefutability | Possible shapes only | A wildcard can still succeed after the single unguarded pattern. |
| Structural shadowing | All declared shapes, retaining an unspecified slot at an empty leaf | A written arm or alternative can never contribute a successful match. |

Treat an empty leaf as an unspecified slot only for the last test. This creates no value or type equation. A guard contributes nothing to coverage, even `when True`. Preceding unguarded arms can shadow a guarded arm. Check every written arm normally, including impossible ones, for typing, constraints and effects. A rejection should identify a missing shape or the earlier patterns that cover the rejected shape.

```hexagon
union Outcome(a, e) = Success(a) | Failure(e)

let extract(result: Outcome(Dec, Never)) =
    match result with
        Success(x) => x
```

The one arm suffices. Adding `Failure(e) => Never.eliminate(e)` or a wildcard is legal. After both unrestricted cases an additional wildcard is shadowed. Without information fixing the error type, the single arm is incomplete.

### Comparing patterns

The following procedure defines the checks. It suffices to distinguish shapes tested by the written patterns.

1. Start at the root and split on the cases, component positions and literal tests required by the rows under consideration. Keep a residual class for any other possible case or literal. For an unrestricted pattern retain all compatible shapes. Follow a product's tested components together, respecting the enclosing case and all surrounding tests.
2. For vectors distinguish the lengths needed to align the tested prefixes and suffixes. Let `E` be the largest exact length, `P` the largest tested prefix and `S` the largest tested suffix, using zero for an absent maximum. Consider each length from zero through `max(E, P + S)` separately. Beyond both limits a single longer class suffices. Require possible elements for nonempty vectors in the exhaustiveness test.
3. Use [numeric test identity](patterns.md#numeric-literal-patterns) and canonical rational parts. Treat opaque tests as independent except for repetitions of the same test. A declared view adds an independent observation at its position. Validate [fraction literals](patterns.md#fraction-patterns) first, looking through grouping, annotations and `as`. Translate whole and decimal literals at `Rat` to their canonical pairs. Then compare the two components independently. Infer no further relationship from reduction laws. Thus `0//1` shadows a subsequent rational literal `0` but leaves `0//d` legal. Never present an invalid pair as a possible rational value. On reaching a view, consider every normal result consistent with its component types and any previously shared observation. Combine rows using the same declaration. Apply the ordinary rules recursively to those components, even when the original subject is opaque or a decimal.
4. For each remaining shape follow the written alternatives with first-success priority. Test a guarded arm for usefulness before its guard. Omit it entirely when calculating coverage or shadowing of later arms. Stop extending a path when no further test can distinguish shapes. A missing case is a path along which all unguarded arms can mismatch. A test that cannot return normally supplies no such continuation.
5. A written alternative is useful if some successful route through its whole enclosing pattern selects that occurrence before the guard. Include earlier unguarded arms and earlier alternatives on that route. Reject shadowed occurrences at any depth. Diagnose the whole arm when it is shadowed. An overlap involving only one combination generated by expanding nested alternatives is insufficient.

For example, after `(True, False)` the `True` in `(True | False, False)` is shadowed. After `(False, False)` each written alternative of `(True | False, True | False)` can still contribute. Accept that second arm.

Different enclosing cases can achieve coverage through different views. At one position, covering `Empty` through `front` and `More` through `back` leaves the independent possibility that `front` returns `More` and `back` returns `Empty`. Report that gap. Do not infer a relationship from implementations or reconstruction laws. This calculation neither evaluates a view at compile time nor licenses earlier runtime evaluation.

## One result type

`if` and `match` each have one result type. A condition requires `Bool`. Count each written body once, including guarded and impossible arms. Alternatives sharing a body contribute one result. An omitted case contributes nothing. An omitted `else` where permitted contributes `()`. A [handler](exceptions.md#protected-expressions) adds its written bodies to the same calculation.

When an independent destination is established, check every result against it. Otherwise collect all direct exits before choosing. Follow nested choices, grouping and the final expression of a block. Respect checked annotations, binding boundaries and established call results. Never reopen a completed producer. For compatible established built-ins take the least common permitted destination. Reordering or regrouping the same contributions cannot settle their type differently. Reject incompatible established results.

A fresh variable belonging only to the choice result takes the information supplied by the other results at that position. Preserve equalities between positions and all outstanding requirements. If no result determines the variable, continue ordinary inference. Two empty vectors supply no reason to choose a natural element type. A type still shared with a parameter or enclosing definition follows the [open input rules](calls.md#open-inputs).

For [fresh products](products.md#expected-types-and-widening) of matching shape, collect recursively by tuple position or structural field name, retaining all equalities between positions. A stored product requires equality of the whole type. For [direct constructor applications](callbacks.md#constructor-destinations) collect by shared result parameter. At a fresh vector literal collect the element expressions against the common element destination. Apply the [permitted views of stored values](fundamental-types.md#widening-stored-values) to established results. In particular a stored `Vector(Nat)` can supply `Vector(Dec)` or `Vector(Rat)`. A stored `Vector(Dec)` cannot supply `Vector(Rat)`.

| Contributions | Result |
| --- | --- |
| `(n, i)` and `(i, n)` for `n: Nat` and `i: Int` | `(Int, Int)` |
| Fresh `(n, True)` and a stored `(Int, Bool)` | `(Int, Bool)` |
| Stored `(Nat, Bool)` and stored `(Int, Bool)` | Error |
| `None`, `Some(n)` and `Some(i)` | `Option(Int)` |
| Completed `Box(Nat)` and `Box(Int)` for a user union | Error |
| `Never.eliminate(e)` and `n` for `e: Never` | `Nat` |
| `e` and `n` | Error |

The two separate bodies `Deposit(n) => n` and `Adjustment(i) => i` can give `Int` for natural deposits and signed adjustments. The [shared binding](patterns.md#alternatives) rule still requires equality.

Given `counts: Vector(Nat)`, `fee: Dec` and `exact: Vector(Rat)`, the following has type `Vector(Rat)`.

```hexagon
if a then (if b then counts else [fee]) else exact
```

Convert `fee` before constructing the fresh singleton. A completed `let local = if b then counts else [fee]` has type `Vector(Dec)`. It cannot supply a stored `Vector(Rat)` because decimal-to-rational conversion can change representation. Writing `let local: Vector(Rat) = if b then counts else [fee]` establishes the destination in time.

Check effects and expected failure independently of result selection. Evaluate the condition or subject once. Preserve test, guard and component order. Only the selected body and its conversions run. Convert a completed result only on normal return.
