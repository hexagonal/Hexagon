# Calls

A call applies one function to one complete list of positional arguments. Ordinary functions, constraint members, callable `extern` declarations and [constructors with slots](sums.md#constructor-calls) use the same convention. A [method call](methods.md) first determines the operation and the role of the receiver.

## Invocation

In `f(e1, e2)` evaluate `f`, then `e1`, then `e2`, each once. Perform each argument's required conversion when supplying that argument. If any step does not return normally, do not start the next. When all argument values are available, run the [parameter patterns](patterns.md#binding-positions) in declaration order, then the body. Run a conversion of the result only on normal return.

Arity must match exactly. Reject both excess and missing arguments. `f()` supplies zero arguments. `f(())` supplies one. A tuple has its own delimiters and fills one slot. In `g(x)(y)` check and execute two calls. The first must return a unary function before the second can invoke it. Evaluation of `y` follows the first invocation.

Parameter patterns test distinct subject positions even if two arguments read the same variable. When eliminating an immediate constructor call followed by a match, preserve argument order, [view sharing](pattern-matching.md#first-demand-and-sharing), coverage and the boundary of any [attached handler](exceptions.md#protected-expressions). A fault evaluating an argument of the subject is inside that handler. The same fault in the selected arm is outside it. An implementation can eliminate the intermediate allocation if it preserves these observations.

### Completed stages

In `f(x)(y)` each argument list belongs to a separate call. Wherever the first call settles a type position, keep its interface throughout the returned value, including in a later parameter. A later argument must fit that interface. It cannot reopen the choice. Apply the same rule when the intermediate value is named. Positions still open follow the usual [destination rules](callbacks.md#destinations-through-calls).

```hexagon
let hold(x: a): a -> a = y => x
let c = hold(noop)
```

With `noop: () -> Unit` and `save: () ->! Unit`, reject both `hold(noop)(save)` and `c(save)`. Accept `hold((noop: () ->! Unit))(save)`. Its resulting action requires `!`. Inside a definition an established interface may still refer to an [enclosing input](effects.md#interfaces-of-later-stages).

### Call marks

A mark immediately before the argument list describes that invocation. Check it against the function's effects for the actual instantiation, including [dependencies on callbacks](effects.md#applying-a-summary). Require an exact match. A bare call requires neither world interaction nor expected failure. All forms permit faults and nontermination.

| Invocation | World interaction | Expected failure | Normal result |
| --- | --- | --- | --- |
| `f(x)` | No | No | `a` |
| `f^(x)` | No | Propagate | `a` |
| `f~(x)` | Yes | No | `a` |
| `f!(x)` | Yes | Propagate | `a` |
| `f?(x)` | No | Capture | `Option(a)` |
| `f~?(x)` | Yes | Capture | `Option(a)` |

Here `a` is the function's result type. “Yes” means the invocation may interact with the world. Check the mark at the [owning definition](effect-inference.md#checking-marks). The [optional readings](exceptions.md#optional-readings) protect only invocation. Account separately for evaluation of the callee, receiver and arguments. In `find?(parse^(text))` a failure of `parse` propagates. In `getRule^(rate)(units)` the first invocation may raise an expected exception and the second must be pure with no expected failure.

## Captures

A whole argument written `_` leaves its position open. Count only the holes in the immediate argument list. After accounting for any [pipe input](#pipes), a list with holes forms a function literal. Introduce one fresh plain parameter per hole in written order. The body is the original call with each direct hole replaced by its corresponding parameter. Preserve the call mark there. Check the full list against the callee's arity, counting the holes.

| Expression | Expansion |
| --- | --- |
| `price(rate, _)` | `units => price(rate, units)` |
| `price(_, _)` | `(x, y) => price(x, y)` |
| `f(_, g(_, 2), _)` | `(x, y) => f(x, z => g(z, 2), y)` |
| `Vector.map(_, multiply(2, _))` | `xs => Vector.map(xs, x => multiply(2, x))` |
| `g(_)(_)` | `y => (x => g(x))(y)` |

A nested call owns its holes. The last expansion invokes `g` with one argument. If `g` returns a function, the result of that invocation remains a function. In `g(_)(7)` the value `7` goes to the first stage. Write `x => g(x)(7)` to fix the second argument of two successive calls.

Creating the capture evaluates neither the callee nor the fixed arguments. Evaluate them afresh on each invocation with the evidence for that invocation. In `let applyRate = charge(readRate(), _)` each call of `applyRate` evaluates `readRate()`. To evaluate it once, bind the rate first. Function creation is subject to the ordinary [capture restrictions](functions.md#function-creation).

The expansion determines arity, effects, [recursive initialisation](functions.md#recursive-definitions), [generalisation](foundations.md#generalisation-and-sharing) and [callback inference](callbacks.md#signatures-and-bodies). In particular, `Both(label(), _)` is a function literal even when `label()` is computed. A binding of the entire capture `sameAs(_, _)` may generalise an eligible equality requirement. In a pattern, `_` discards a value and introduces no parameter.

## Pipes

Read `|>` from left to right. Each stage receives the preceding result as **one value**. Evaluate that input once before evaluating the stage's callee, receiver or fixed arguments. If the input does not return, the stage never begins. For typing, place the input expression in its slot without introducing a generalisation boundary.

* A bare callee receives the input as its only argument. A bare stage `c.send` forms the method call `c.send(input)`. Grouping the selection as `(c.send)` requires a field. Both evaluate the input first. A mark at the end of a bare stage belongs to this call, as in `text |> Int.parse^`.
* For a stage with an argument list and no direct hole, insert the input before the written arguments. A method retains its receiver. Group a call that produces the callee to apply its result to the input.
* For one direct hole, supply the input at that position. The resulting call has no direct holes. For more than one, reject the stage. Report the number of parameters left open and the single argument supplied.
* Keep the stage's mark on its invocation. Evaluate the remaining expressions in ordinary call order. Each nested capture still forms its own function.

| Pipe | Evaluation before invocation | Arguments in parameter order |
| --- | --- | --- |
| `a() \|> f(b())` | `a()`, `f`, `b()` | Result of `a`, result of `b` |
| `a() \|> f(b(), _)` | `a()`, `f`, `b()` | Result of `b`, result of `a` |
| `a() \|> (make())` | `a()`, then `make()` | Result of `a` |

If `quote(0)` and `badUnits()` raise different faults, `quote(0)(badUnits())` raises the former and `badUnits() |> (quote(0))` raises the latter. In `badUnits() |> price(loadRate(), _)` the fault prevents the rate lookup.

When `rate` is a local `var`, `units |> price(rate, _)` reads it directly. The unfilled `price(rate, _)` would capture the mutable binding and is invalid. Classify a saturated constructor call after placing the input, using the [direct reference rule](sums.md#constructor-calls).

## Inferring a call

A **type position** is a whole type or a component of it. Positions identified by an equation share one choice of type. A source type is **established** at a position when the expression and its independent inputs determine that type without consulting the present use.

Allocate the callee, argument and result types once. Instantiate a generalised scheme once per reference. For a callee with an undetermined type, require a function type with the arity of the complete call, one type per parameter and one result. All uses of the same monomorphic callee share that arrow. Reject incompatible arities, infinite types and incompatible effect demands.

Apply the following rules at the [owning definition](foundations.md#which-definition-settles-a-type). These are dependencies between decisions. A compiler may visit expressions in any order that gives the same decisions.

1. Collect ordinary equations, written types, known signatures and the requirements of each use. A match from an argument to a parameter is directed. Keep the source, destination and permitted conversion at the use.
2. Propagate [compulsory equalities](#compulsory-equality) together with independent structural facts and resolved signatures. Register the [header of each fresh callback](callbacks.md#signatures-and-bodies). Wait for missing facts required by a [method](methods.md#waiting-for-a-receiver), case, field or bracket choice.
3. Collect contributions at shared positions. Apply the [type choice rule](callbacks.md#choosing-a-type), follow [nested destinations](callbacks.md#destinations-through-calls) and complete [fresh callbacks](callbacks.md#checking-fresh-callbacks) where required. Preserve open inputs belonging to an enclosing definition. Propagate each newly established fact before making a dependent choice.
4. Settle [open inputs](#open-inputs) and [common results](#common-results). When an argument and parameter remain unconstrained inference variables with no independent reason for a conversion, unify them. Discharge outstanding checks at the selected types. Generalise, default or reject under the [inference rules](foundations.md#inference).

Do not infer a conversion from the possibility of a future instantiation. A failed check cannot change a previous choice. Evaluate only the calls and conversions reached at run time.

### Compulsory equality

For an existing argument require equality if the independent equations exclude every permitted nonidentity widening at the use. Otherwise retain the directed requirement and propagate whatever outer structure every permitted solution shares. Repeat after new equations. Apply the same rule to [pattern lookup](pattern-matching.md#lookup-and-equality).

A parameter of type `Nat` or of a fixed nominal type such as `Ordering` establishes the source type. An `Int` parameter alone permits either `Nat` or `Int`. A `Vector(Int)` parameter establishes the vector head. Keep a distinct element position until the evidence fixes it. Retain the original storage requirement even after learning the head.

For `total: Vector(Int) -> Int`, both `(total(xs), xs[1])` and `(xs[1], total(xs))` allow the read to proceed. If `xs` is a natural vector the read produces a natural. Likewise, on a known vector, `(xs[i], asInt(i))` and its reverse establish a natural position when the read takes a position. Widen at `asInt`.

An equation forced by a supplied value can establish a name for lookup. Its origin still matters. It cannot give an independent destination to a neighbouring argument, operand or arm.

## Open inputs

An open input has a type still shared with a parameter or an enclosing definition. A **request** for a concrete type arises where a consumer requires a value of that type. Collect requests by shared type position, including through component selection and unfinished results. A value supplied beside the input in a call or choice is a contribution. Its presence alone makes no request.

At a position with concrete requests, select the narrowest actual request. It must be a type requested at that position and must supply all requests by the conversions permitted at their respective uses. Keep scalar conversions separate from [stored views](fundamental-types.md#widening-stored-values). Check the resulting types together with every other use. If no such request exists or the checks fail, require an annotation. Never invent a third type to reconcile incompatible requests.

For example, take `asInt`, `asDec` and `asRat` to be identity functions on their respective concrete types. In `(asInt(id(x)), asDec(x))` the parameter `x` has type `Int` in either expression order. The same result follows from `asInt(apply(id, x))` with `id: a -> a` and `apply: (a -> b, a) -> b`. For an existing `n: Nat`, `asInt(id(n))` preserves the natural result of `id(n)` and widens at `asInt`.

A whole numeral with its own immutable binding is subject to [numeric defaulting](fundamental-types.md#arithmetic-requirements-and-whole-number-defaults). Apply compulsory equations and arithmetic requirements on its own type. A consuming use that permits widening does not turn the numeral into an open input. After `let k = 2`, `(k.show(), asRat(k))` displays `"2"` in the first component. The call converts the stored natural. The same distinction applies inside a bound literal. A fresh literal at a call still participates in that call's choice.

After `let n = 3`, both `(asInt(n), asDec(n))` and `(asDec(n), asInt(n))` are legal. The binding owns the choice of type for the stored number. Each use widens the natural independently. With an open parameter `x`, both `(asNat(x), asInt(x))` and the reverse establish `Nat` if `asNat: Nat -> Nat`.

For an open vector, consider these requests on its element type. A stored request comes from passing the vector. A scalar request comes from passing a value read from it.

| Stored requests | Scalar requests | Inferred element |
| --- | --- | --- |
| `Int`, `Dec` | None | `Int` |
| `Dec`, `Rat` | None | Annotation required |
| `Dec`, `Rat`, `Int` | None | `Int` |
| `Dec` | `Rat` | `Dec` |
| `Rat` | `Dec` | Annotation required |
| `Rat`, `Int` | `Dec` | `Int` |

Collect the whole list before choosing. A stored decimal vector cannot supply a stored rational vector, although an extracted decimal can supply a rational. With `totalDec` and `totalRat` requiring the corresponding vectors and `rs: Vector(Rat)`, reject both of the following for otherwise open inputs.

```hexagon
(totalDec(xs), if b then xs else rs)
(totalDec(xs), totalRat(ys), if b then xs else ys)
```

Only `totalDec` requests a type for `xs`. Choosing `Vector(Dec)` leaves an incompatible choice. Writing `xs: Vector(Int)` permits a rational vector result. In the second example, writing `ys: Vector(Int)` instead permits a decimal vector result.

A request on a component reaches its owner. In a function matching `None => 0//1` and `Some(x) => asRat(x)` infer `Option(Rat) -> Rat`. Writing `Option(Dec)` on the parameter permits scalar conversion after extraction. A caller with a stored `Option(Dec)` cannot pass it to the inferred function. For `None => None` and `Some(x) => Some((asDec(x), asRat(x)))` infer an `Option(Dec)` input.

### Inputs without a concrete request

When an open scalar input shares a position with established exact numbers and has no concrete request, retain one type for the input and that position. Require it to receive each supplied number faithfully. Faithful reception preserves the mathematical value. For example, conversion to a [rational](fundamental-types.md#rationals) can discard the number of decimal places. Require the operations in the expression independently. A [whole numeral](fundamental-types.md#numerals-and-widening) requires interpretation in the destination algebra. It does not supply an existing natural.

For `n: Nat` and `pick: (a, a) -> a`, the expressions `if b then x else n`, `pick(x, n)` and `x + n` all require the open type of `x` to receive natural values. Addition also requires the addition operation. Carry the requirement in the inferred interface. A caller can supply a wider type with the required evidence. Convert the natural at its use. Scalar evidence never authorises a view of stored data.

Where an open input must agree with stored values and no concrete request fixes it, settle the unrequested positions and the result together. With `ns: Vector(Nat)`, `if b then xs else ns` alone gives `xs: Vector(Nat)`. Retain ordinary polymorphism when there is no determining contribution.

## Common results

For a fresh result position with an independent destination, check its contributions at that destination. Otherwise collect all contributions before choosing the least permitted common result. Follow [fresh construction](callbacks.md#fresh-construction) and [the result rule for choices](pattern-matching.md#one-result-type). Respect the conversion available at each position. If no result works, reject. A fresh variable confined to a result can take its type from another contribution without fixing an unrelated open input.

For exact built-ins use the least type in the [widening relation](fundamental-types.md#numerals-and-widening) that admits every contribution and meets the [arithmetic requirements](callbacks.md#choosing-a-type) at that position. For stored views, preserve the entire permitted wrapper path. Other stored types require equality. When nothing supplies a concrete result, retain the equations and requirements for ordinary inference.

A binding can share an unfinished input with its owner. In this example `ns` and `ms` are natural vectors, `total` requires an integer vector and `totalDec` requires a decimal vector.

```hexagon
let p = if b then xs else ns
let q = if b then p else ms
(total(p), totalDec(q), q)
```

Both requests reach `xs`. Choose `Vector(Int)` for `xs`. The least results for `p` and `q` are also `Vector(Int)`. Widen only the argument to `totalDec`. A completed local result cannot be rebuilt because of a later use.

## Repeated calls

```hexagon
let both(f, x, y) = (f(x), f(y))
let report(f, n: Nat, i: Int) = (f(n), f(i))
```

Collect the calls of a monomorphic function and its shared aliases by parameter position. Preserve the one result type across the calls. The unmarked calls here require a pure function with no expected failure.

* Infer `(a -> b, a, a) -> (b, b)` for `both`. The two open inputs and the parameter of `f` unify.
* Infer `(a -> b, Nat, Int) -> (b, b)` for `report` with the requirement that `a` faithfully receive integers. The same interface results from using `both(f, n, i)` as the body, or reversing the two direct calls. An existing `Dec -> String` works. A `Nat -> String` fails.
* In `let twice(f, x) = f(f(x))` the inner result and outer parameter unify. The [written version](foundations.md#annotations-and-widening) can establish a different relationship explicitly.

For `(f([n]), f([i]))` the fresh elements can retain the scalar requirement. The same applies to `(f(Box(n)), f(Box(i)))` with `union Box(a) = Box(a)`. For completed natural and integer vectors, infer a common domain of `Vector(Int)` unless independently directed. Reject completed `Box(Nat)` and `Box(Int)` together. Calls of a generalised binding instantiate its scheme independently.
