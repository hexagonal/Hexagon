# Method calls

In `receiver.name(args)` the receiver type determines which operation `name` denotes. Its signature establishes relationships between types. The resulting types determine which implementation executes. Keep these decisions separate even when several implementations share one declaration.

## Forms

A value followed by a dot, an operation name and a possibly marked argument list forms a method call. Module qualification resolves a declaration directly. A positional projection such as `t.1(x)` selects the component and calls it. Outside a [bare pipe stage](calls.md#pipes), a bare `r.run` selects a field. It never constructs a function by binding a method's receiver.

| Form | Interpretation |
| --- | --- |
| `Vector.isEmpty(xs)` | Call the qualified declaration. |
| `xs.isEmpty()` | Look up `isEmpty` on the receiver. |
| `(r.run)()` | Require the field `run` and call its value. |
| `r.run()` | Resolve the name before determining whether to call a field or pass a receiver. |

For a field, evaluate the receiver once, select the field, then call that value with the written arguments. For a companion function or constraint member, pass the receiver once in position one, followed by the written arguments. Check the selected call by the [ordinary call rules](calls.md#inferring-a-call). The same [mark](calls.md#call-marks) applies in either case.

Only a whole written argument can be a [capture hole](calls.md#captures). Reject `names.map(_.trim())`. Write `names.map(String.trim)` or `names.map(x => x.trim())`. In `make().send(_)` creation of the capture delays evaluation of `make()` until each invocation. In `input() |> make().send(_)` evaluate `input()` first, then `make()`. Invoke the selected operation with the input in the indicated argument position.

## Establishing the receiver

Use the independently established outer type of the receiver, called its **head**. For instance, `Vector(a)` has head `Vector` even while `a` is open. Expand transparent aliases. Respect nominal identity, visibility and opaque representation boundaries. For a rigid type parameter use its declared bounds, including their bases. Apply the same rule to a rigid [projected answer](implied-types.md#reading-an-established-answer) with written bounds. A pending request alone supplies no receiver head.

Propagate [independent equations and compulsory outer structure](pattern-matching.md#lookup-and-equality) in the owning definition. Include the signatures of resolved names. One resolved method may establish the head needed by a second. An unresolved method contributes no equations from any possible signature.

```hexagon
let summary(xs) = (xs.isEmpty(), Vector.length(xs))
let reversed(xs) = (Vector.length(xs), xs.isEmpty())
let empty(xs) = xs.isEmpty()
```

Accept the first two definitions. The qualified operation independently requires a vector. Keep the written order of evaluation in each. Reject the third definition. Write `Vector.isEmpty(xs)` or annotate the receiver. Even a unique operation of that name in the entire program cannot establish the receiver.

For identity functions `asNat` and `asInt` on their respective concrete types, compare the following bodies with an open parameter `x`.

| Body | Decision |
| --- | --- |
| `(asNat(x), x.show())` | Accept. A natural parameter fixes the source. |
| `(asInt(x), x.show())` | Reject. A natural or integer can supply the request. |
| `(show(x), x.show())` | Reject. The inferred requirement on the flexible type does not establish a head. |

Reversing the components leaves each lookup decision unchanged. A written `a: Show` bound permits the subject-first member on `x: a`. Never choose from the growing set of inferred requirements on a flexible type. A later caller, a possible widening of an input, or the desired result of the method cannot establish its name.

## Selecting the operation

Use the same set of declarations for the same head, spelling and access context throughout inference.

* For an independently established structural record, require the field by the [field selection rule](records.md#field-selection). An open row can acquire a field requirement. Reject a missing field on a closed row.
* For a nominal or built-in head, include accessible fields, exported companion operations and visible subject-first constraint members for that head. A companion operation is a function exported by the head's home module whose first parameter has that head. A built-in type uses its designated companion. An unrelated function in lexical scope supplies no method.
* Determine [subject-first eligibility](constraints.md#subject-first-members) in the declaration. Check [member access](instances.md#access-to-evidence-and-members) before counting candidates. Include members offered through the declared instances for the head, including conditional instances before testing their conditions. Include arithmetic members explicitly made available for that source head. Never search companions of possible wider types.
* For a rigid type parameter or rigid projected answer include only the subject-first members of its written bounds and their bases. Function types have no companion. Tuples, including `()`, have no methods. Use `show(t)` for a tuple. Tuple projection follows the [tuple rules](tuples.md#selection-and-patterns).

Count distinct logical operations. Two paths to the same inherited member count once. A `widens` implementation and the member it supplies also count once. A separate declaration with the same spelling counts separately.

Reject zero or multiple claimants. A companion operation declared below the call still claims its name. Check whether the unique selected declaration can be referenced at the call site only after checking uniqueness. A later declaration cannot be used early merely because lookup took place later.

Perform this selection before testing callability, arity, parameter specialisation, instance conditions, effects or result type. A companion taking `Vector(Int)` claims its name for the `Vector` head. A receiver of type `Vector(Dec)` can then fail the ordinary argument check. Never retry a different operation.

```hexagon
export record Box = {size: Int -> Int}
export let size(b: Box): Int = 99
let b = Box({size = x => x + 1})
```

Reject `b.size(4)` even though only the field accepts the extra argument. The explicit field call `(b.size)(4)` returns 5. Calling `size(b)` returns 99. A visible field also competes when its type is not a function.

For `n: Nat` and `i: Int`, `n.add(i)` selects the addition member at the natural receiver. Ordinary inference then uses integer addition. Widening the first operand does not trigger lookup on `Int`.

## Waiting for a receiver

While a method waits, keep dependent argument and result positions shared with the receiver. Preserve their distinct types. Trace dependencies through aliases, projections and intervening calls. Defer any generalisation, [bracket decision](pattern-matching.md#waiting-for-information) or [call completion](callbacks.md#checking-fresh-callbacks) needing an unavailable contribution. Continue solving independent parts of the same expression.

* In `let item = xs.first()` an unknown result cannot be generalised while its operation is pending. A fully shared obligation can pass to the enclosing owner. All uses then share that decision. Unrelated variables remain eligible.
* In `let w = events[i].window()` followed by `names[w]`, suppose the independent position read yields an `Event` and its `window` method returns `Range`. Decide the event read first. Wait for the method before deciding the slice of `names`.
* Suppose `bill: Invoice -> Int`, `price: (Invoice, Nat) -> Dec` and `rs: Vector(Rat)`. In `(pick([1].map(k => r.price(k)), rs), bill(r))` the ordinary call establishes `Invoice`. The map finishes with decimal elements. Reject the common result with the stored rational vector in either tuple order. A rational-vector destination around the entire `pick` can reach the map before it finishes.

Resolve each operation once. If no progress remains after the [numeric receiver rule](#numeric-receivers), reject lookup still unresolved at its deadline. A cycle of unknown names cannot establish its own heads. Structural fallback for an independent field, final equalities of unconstrained arguments and ordinary defaults on shared inputs cannot rescue the lookup. In particular `(r.name, r.run())` alone fails on an open parameter. Write `(r.run)()` to require a field.

### Function boundaries

Apply the [ownership rule](foundations.md#which-definition-settles-a-type). For a method inside a function, find the innermost function containing that call, then the innermost binding whose right-hand side contains that function. Resolve the name no later than the end of that binding. Mutually recursive members share the component's boundary.

Use independent facts throughout that right-hand side and from earlier completed statements of enclosing blocks. Exclude later statements and siblings outside the binding, irrespective of the order in which the compiler visits them.

```hexagon
let run(source) =
    let act = () => source.forEach(value => ())
    let pinned: Seq(String) = source
    act()
```

Reject the definition. The pin arrives too late for `act`. Put the pin above `act` or annotate `source`. An independent qualified call in the same right-hand side, as in `let act = () => (xs.length(), Vector.length(xs))`, can establish the receiver. A binding inside that lambda which merely holds a value introduces no earlier function deadline.

```hexagon
let id(x) = x
let answer = id(r => r.run())({run = () => 7})
```

Here the lambda belongs to the right-hand side of `answer`. Its header gives a unary arrow. The signature of `id` shares that arrow with the callee of the outer call. The record argument fixes the input. The field call returns 7. Reject `let act = id(r => r.run())` in isolation even if a later use of `act` supplies that same record.

A written call mark constrains the invocation. Verify the actual effects of the resolved operation. Never treat an unresolved call as successful, even in an unused definition.

### Annotations across bindings

Restating a compulsory equation preserves the solutions for the same inference obligations. Writing a type earlier can change which variables generalise at an intervening binding.

Suppose `Store.nothing: Store -> Option(b)`, `Store.id: Store -> Int` and `greet: Customer -> String`, with a nominal `Customer` record having a `name` field.

```hexagon
let f(s) =
    let item = s.nothing()
    let read = () => match item with
        Some(p) => Some((p.name, p))
        None => None
    let text = match read() with
        Some((_, p)) => greet(p)
        None => "nobody"
    (text, Store.id(s))
```

The result of `s.nothing()` stays shared pending the head established by `Store.id(s)`. The payload remains shared through `read`. The use of `greet` establishes `Customer` before field fallback. Writing `s: Store` at the outset instead lets `item` generalise its covariant payload. In `read` its fresh instantiation now permits structural field fallback. The later nominal requirement fails. Write `let item: Option(Customer) = s.nothing()` to establish the payload explicitly.

## Numeric receivers

A local numeric position may need a decision before a method can be read. Decide it at its owner, or at the call checking a fresh callback when the position belongs to that call. An open parameter of the enclosing definition receives no such default.

1. Propagate all available independent facts. For each waiting numeric receiver position, include every supply, request, destination, equality or arithmetic requirement that can affect its choice. An unread method can hide any of these facts.
2. After ordinary equalities identify shared positions, draw a dependency from one numeric position to another when learning any such fact about the first requires resolving a method on the second. Follow intervening expressions. An unresolved lookup, bracket read or call that can hide such a fact is an outside dependency unless its resolution depends on the group itself. Group positions by mutual reachability, including each single position that depends on itself.
3. Wait for every outside dependency of every member. Once these are settled, decide the entire group simultaneously. Use the [ordinary numeric and callback choices](callbacks.md#checking-fresh-callbacks) on the independent information at each position. Exclude any supply, request, destination, equality or arithmetic requirement that depends on a choice by the group itself from this step. Distinct positions can select distinct types.
4. If any member still needs an open parameter or has no eligible choice, hold the whole group. Otherwise commit each choice, resolve the methods and check the deferred facts at those types. Propagate again. Never revisit a choice. Reject any remaining blocked group at its deadline.

An otherwise unconstrained whole numeral [defaults to `Nat`](fundamental-types.md#arithmetic-requirements-and-whole-number-defaults) here. Accept `42.show()`, a local `let k = 42` followed only by `k.show()`, and `[1, 2, 3].map(x => x.show())`. The corresponding loop obtains natural elements. Reject `let f(x) = (x + 1).show()` with no further information on `x`.

With `let k = 2` and `i: Int`, in `[1, k.add(i)].map(x => x.show())` resolve the addition before choosing the element type. It supplies an integer. Conversely, suppose `k.scale(x)` requires a rational second argument. In `[1, 2].map(x => (x.show(), k.scale(x)))` wait for that request. The elements become rational and their displays are `"1/1"` and `"2/1"`. Reversing the tuple retains those displays.

For `shops: Vector(Shop)` and an open index `j`, let `r = shops[j]`. Suppose `r.halveBox(b)` requires `b: Box(a)` with `a: Frac`. After `let b = Box(1)`, consider `(unbox(b).show(), r.halveBox(b))`, where `unbox: Box(a) -> a`. Wait for the read and method lookup. The stored box requires equality of its argument type. The resulting fractional requirement on the numeral gives `Rat`, so the first component is `"1/1"`.

For `ns: Vector(Nat)` accept `ns.fold((0, 1), ((a, b), x) => (b.add(x), a.add(x)))`. Both state positions settle together at `Nat`. For `xs: Vector(Int)` reject `xs.fold(0, (s, x) => s.add(x))`. The addition needs the receiver before it can contribute its result. The seed defaults to `Nat` and the integer return fails. Write `(0: Int)` or use `s + x`.

With [`cycle`](callbacks.md#supplies-and-requests), `i: Int` and `half: Rat`, `cycle(k => k.mod(2), i)` uses the integer lower bound when the independent supplies run out. Reject `cycle(k => k.add(half), i)` because the return fails at that choice. Accept `cycle(k => k + half, i)`. The arithmetic expression supplies a rational independently of any method lookup.
