# Callbacks and nested calls

A function's signature can identify several positions as having the same type. A compiler must retain both that equality and the reason a type became known. For example, a vector supplied to one argument can constrain the common result without authorising a neighbouring callback to run at that vector's element type.

## Signatures and bodies

Instantiate an existing function's signature at its use. Relate its parameters and result to the required arrow by ordinary equality. Include its constraints and effect requirements. A polymorphic function may leave positions open after instantiation. Never inspect its definition to obtain extra equations.

A lambda supplied directly at a call is a **fresh callback**. This includes a subjectless `match` and the lambda produced by a [capture](calls.md#captures). Include lambdas at any depth in fresh tuple, record and vector arguments. The nearest receiving call checks them. A lambda supplied to a direct constructor belongs to that constructor. Stop at an intervening call or a completed binding. Grouping and checked annotations preserve the lambda. Use the parameter list, written parameter and result types, and any arrow written around the lambda before checking its body. The invocation inside a capture belongs to its body.

```hexagon
let id(x) = x
let apply(f, x) = f(x)
```

In `apply(id, value)` the instantiated signature `a -> a` identifies the input and result of `apply` immediately. In `apply(x => x, value)` the fresh unary header supplies no such equality. The body establishes it later. Both calls return their argument. An enclosing destination can reach different positions in the two expressions.

Collect headers, ordinary equations and independently established inputs together. Apply the same rules to a lambda in callee position, including an immediate invocation through a [pipe](calls.md#pipes). Its arguments can establish its parameter types. None of these decisions reorders evaluation.

## Destinations through calls

A **destination** is an independently required type at a use. Sources include a written annotation, a declared return type and a receiving parameter fixed by its signature or independent signature equations. A known callback arrow can therefore establish a destination before the other arguments are checked.

A supplied value contributes its own type. A neighbouring argument, arm or operand does not direct an unfinished producer merely because both results must agree. The same applies to a capability, a lower bound, a type learned by reading a fresh body and an equality compulsory only because a supplied value has no wider view.

Apply these rules per type position, including positions inside a product or type application.

1. Use the producer's signature and its own established inputs. Resolve what they already determine. Retain outstanding [fresh components](#fresh-construction) and positions requiring a [fresh callback check](#checking-fresh-callbacks).
2. Propagate an independent destination through still-open positions identified by the instantiated signatures. Follow those links to any depth, including through unfinished choices. A written type on a component constrains that component. Preserve all equalities between positions.
3. At a completed position check the permitted conversion of the result. At an [open input](calls.md#open-inputs) belonging to an enclosing definition record the request for its owner. A later use of a shared input cannot direct an independent producer beside it.
4. Check the remaining bodies with the available information. An equality learned there cannot send a destination back through a call already checked. A conflict is final.

A method requires an independently known receiver head. If obtaining the head requires finishing the receiver's body, finish it first. The chosen method can direct only positions still open at that point.

For the following examples, `prices: Vector(Dec)`, `rs: Vector(Rat)`, `pick: (a, a) -> a` and `asRats: Vector(Rat) -> Vector(Rat)`. The result of `map` has the element type returned by its callback. The signature of `reverse` preserves the element type.

| Expression | Decision |
| --- | --- |
| `asRats(prices.map(p => p))` | Convert each returned decimal to a rational as the vector is built. |
| `asRats(id(prices.map(p => p)))` | The signature of `id` carries the destination. |
| `asRats(apply(id, prices.map(p => p)))` | The existing callback provides the same equality. |
| `asRats(apply(x => x, prices.map(p => p)))` | Reject. The forwarding body supplies the equality too late. |
| `prices.map(p => p) \|> id \|> asRats` | Accept through both call positions. |
| `asRats(prices.map(p => p).reverse())` | The known vector head permits lookup before the map body finishes. |
| `pick(prices.map(p => p), rs)` | Reject in either argument order. The completed decimal vector has no rational view. |
| `asRats(pick(prices.map(p => p), rs))` | Accept. The outer requirement reaches the map. |

For an open parameter `v`, reject `(asRats(v), pick(v, prices.map(p => p)))`. The request on `v` cannot direct the map. Accept `asRats(pick(v, prices.map(p => p)))`. Here the receiving parameter supplies a destination for the whole choice.

## Fresh construction

Keep the contribution of each component of an unfinished literal, with the conversion permitted where that component is written. Collect by [product position or field](products.md#expected-types-and-widening), by vector element and by [constructor parameter](#constructor-destinations). Include the direct exits of [unfinished choices](pattern-matching.md#one-result-type). A fresh component can still be converted when another contribution at the same position is an established value.

Through an ordinary call retain these contributions wherever its instantiated signature shares the unfinished position with its result. The signature alone cannot turn an established input into fresh construction. Complete a position when its type is fixed, when a callback requires its [local decision](#checking-fresh-callbacks), or at its binding subject to the [sharing rules](foundations.md#which-definition-settles-a-type). No later use can reopen a completed calculation.

Let `price: Dec`, `half: Rat`, `counts: Vector(Nat)` and `singleton: a -> Vector(a)`. Retain `rs`, `asRats` and `pick` from above.

| Expression | Decision |
| --- | --- |
| `pick(id([price]), rs)` | Convert the fresh element to `Rat`. |
| `pick(singleton(price), rs)` | Reject. The existing scalar fixes the ordinary call at `Dec`. |
| `asRats(singleton(price))` | Reject for the same reason. Write `singleton((price: Rat))`. |
| `counts ++ [price] ++ rs` | Both groupings give `Vector(Rat)`. |
| `[price].append(price).append(half)` | The fresh element position remains available. Both decimals convert. |
| `[].append(price).append(half)` | The empty literal retains a fresh element position. |
| `pick(counts.append(price), rs)` | Reject. The stored receiver and scalar establish a decimal vector. |

In the last example use `counts.append((price: Rat))`. An annotation around the completed call arrives too late. With `let saved = [price]` the binding produces a decimal vector. Neither `id(saved)` nor a new use of `saved` restores its element expression.

### Constructor destinations

Resolve the constructor and check arity before applying a destination. Use the [direct constructor reference](sums.md#constructor-calls) test after filling any pipe slot. For a saturated direct construction this test applies even when a slot expression is computed. [Finished-value classification](foundations.md#generalisation-and-sharing) additionally inspects the arguments for generalisation.

Instantiate the declaration once per application. Substitute each established result argument into every corresponding slot. At an open position collect recursively by shared type parameter across slots, cases and choices. A case omitting that parameter contributes nothing to it. Preserve fixed slot types, equalities, requirements and each conversion site. Check a stored payload or completed result by the ordinary rules.

```hexagon
union Box(a) = Box(a)
union Tree(a) = Leaf(a) | Fork(Tree(a), Tree(a))
let make = Box
let use(box: Box(Int)) = box
```

With `n: Nat` and `i: Int`, accept `use(Box(n))`, `use(id(Box(n)))` and `use(n |> Box(_))`. An alias or wrapper follows ordinary call inference. Reject `use(make(n))` and accept `use(make((n: Int)))`.

* `Box(if b then n else i)`, `if b then Box(n) else Box(i)` and `pick(Box(n), Box(i))` all have type `Box(Int)`.
* `Fork(Leaf(n), Leaf(i))` has type `Tree(Int)` in either order. After `let t = Leaf(n)` reject `Fork(t, Leaf(i))`. A fresh `Leaf(n)` beside a stored `Tree(Int)` can convert the natural before construction.
* With `b: Bool` in scope, `let f(x) = if b then Box(x) else Box(n)` shares the input type with the box parameter and requires faithful natural reception. For `asRat: Rat -> Rat`, `let g(x) = (if b then Box(x) else Box(n), asRat(x))` has type `Rat -> (Box(Rat), Rat)`. Only `asRat` requests a concrete type.

For `union Shipment(a) = UnitPrice(a) | PriceList(Vector(a)) | Unpriced`, consider a choice between `UnitPrice(half)` and `PriceList([price])`. Both arms produce `Shipment(Rat)`. The decimal converts inside the fresh vector. Replacing `[price]` with an existing `prices: Vector(Dec)` fails because the stored vector has no rational view. An additional arm returning `Unpriced` leaves both decisions unchanged.

## Checking fresh callbacks

After independent signature equations, identify every still-open position occurring in the parameter **or result** types of fresh callbacks at this call. Include ignored parameters. Follow equalities and nested type structure. Apply this test to each position independently. An unrelated position remains available for joint collection. A choice of fresh lambdas in one callback argument contributes the headers and returns of all its alternatives.

Settle each such local position at this call. If a position belongs to an enclosing input, send its requirements to that owner. Do the same for a captured input. A callback can make demands on its environment without owning the choices there.

## Choosing a type

Apply this order separately to each position the call must settle. Keep unfinished construction available through the result when no fresh callback at this call shares its position and no independent fact settles it. Preserve every conversion site.

1. Solve the available ordinary equations. Include the public requirements of instantiated signatures and written headers. Resolve each requirement on an independently known outer type through its [unique instance](instances.md#resolving-a-requirement) as far as the known structure permits. Preserve the [link to an unsettled owner](implied-types.md#ordinary-equations-and-links) while collecting independent information about the answer. Include the resulting conditions on the corresponding components. Follow declared bases transitively on the same subject. Propagate newly available facts until stable. Never choose an unknown subject by searching the available instances.
2. If established arguments contribute and no unfinished construction shares the position, take their least permitted common type together. A whole numeral alone supplies no concrete type.
3. Otherwise use an independent destination that reaches the position in time.
4. Otherwise collect all established inputs together, including values inside unfinished constructions. If there are any, take their least permitted common type.
5. Apply the [timing rule for reception bounds](#lower-bounds). Check the fresh bodies together against the decisions so far. At positions still open, collect body supplies, including returned values and values handed to functions received by the callback. Take their least permitted common type. With no supplies, use an eligible reception bound if present. Otherwise use the [narrowest actual request](calls.md#open-inputs) from the bodies, if any.
6. For remaining variables continue ordinary inference. Apply [whole-number defaults](fundamental-types.md#arithmetic-requirements-and-whole-number-defaults) only when due at the owning definition. Check all original requirements and conversions at their sites. Reject a failed choice.

Each choice from supplies or a reception bound must also meet the [arithmetic minimum](fundamental-types.md#arithmetic-requirements-and-whole-number-defaults) and any eligible reception bound at that position. Check a destination or actual request as given. Never raise it to meet a requirement. An arithmetic minimum alone supplies neither a value nor a destination. A requirement first discovered in a fresh body cannot revise a choice already made.

Account for [pending dependencies](methods.md#numeric-receivers) before treating information as absent. Propagate compulsory facts before unifying otherwise open arguments and parameters. A settled position stays fixed. A type chosen from supplied inputs can require a conversion on return. It has no authority to direct a nested producer inside the body.

The body may refer to an as yet unknown type. Collecting its equations, supplies and requests and then discharging them is one check. A compiler must not try alternative typings of the expression.

### Requirements through other types

Suppose `Invoice` requires `Financial`, which requires `Frac`. An existing natural passed to `quote: a -> String` requiring `Invoice` on `a` selects `Rat` and must supply `Invoice<Rat>`. With a separate constraint `Tag` having no arithmetic base and only a decimal implementation, `tag(n)` on a natural fails. Write `tag((n: Dec))` to select the decimal implementation. If a constraint requires signed arithmetic and has only a decimal implementation, a natural selects `Int` and the missing implementation is an error.

For `union Box(a) = Box(a)`, suppose the instance for `Tag<Box(a)>` requires `Frac` on `a`. In `tag(Box(n))` the known head `Box` exposes that condition while the construction is still open. Convert `n: Nat` to `Rat` inside the constructor. With `let tagBox(x) = tag(Box(x))` the inferred requirement on `x` gives the same choice in `tagBox(n)`. By contrast, after `let b = Box(n)`, `tag(b)` fails. The stored `Box(Nat)` cannot widen.

### Lower bounds

A public requirement to receive an existing exact scalar faithfully establishes a lower bound when the source type is the least type satisfying that reception requirement. Use the entailed requirement, regardless of how it arose. For the four built-in scalar sources the respective bounds are `Nat`, `Int`, `Dec` and `Rat`. Combine applicable bounds at the same position by taking the strongest. A requirement for integer reception includes natural reception. A requirement for a `Semiring` alone establishes no such bound.

Combine the bound with the first available supplies at that position. A bound alone neither supplies a value nor directs a nested producer. If there is no independent destination or established input, inspect the [variance signs](foundations.md#generalisation-and-sharing) across all fresh callback types, starting positive at each complete arrow.

* If the position occurs negatively and never positively, take the least type entailed by the signature before checking the bodies, provided it satisfies the other independent requirements.
* Otherwise wait for body contributions. In particular a function supplied to the callback may itself receive a value from that body. Apply step 5 of [choosing a type](#choosing-a-type).

Variance determines timing only. It grants no conversion of a stored type. Require the selected type to satisfy every independent requirement. Never search for a larger instance.

| Fresh callback type | Occurrences of `a` | With just an integer bound |
| --- | --- | --- |
| `a -> b` | Negative | Settle at `Int` before the body |
| `((a, c)) -> b` | Negative | Same for a pair parameter |
| `Vector(a) -> b` | Negative | Same for the element |
| `Key(a) -> Bool` for covariant `Key` | Negative | Same for the payload |
| `(a -> Bool) -> Bool` | Positive | Wait for the argument to the supplied function |
| `a -> a` | Both | Wait for the return |

Use [`both` and `report`](calls.md#repeated-calls) with `n: Nat`, `i: Int` and `asRat: Rat -> Rat`. Both `report(x => (x, asRat(x)), n, i)` and `both(x => (x, asRat(x)), n, i)` give `x: Int`. In `let mixed(f, x, i: Int) = (f(x), f(i))`, the input and the integer bound together give the same answer for `mixed(x => (x, asRat(x)), n, i)`.

Suppose `withTest` and `withKey` each take a callback of the indicated type in the table and an `Int`, with an integer reception requirement on `a`. Let `half: Rat`. In `withTest(test => test(half), i)` the body supplies the rational to `test`. Choose `Rat`. In `withKey(key => agrees(key, half), i)` the parameter has already become `Key(Int)`. For `union Key(a) = Key(a)` and `agrees: (Key(a), a) -> Bool` requiring equality, reject the call. A stored key cannot widen. Writing `(key: Key(Rat)) => agrees(key, half)` establishes the required signature in time.

### Supplies and requests

```hexagon
let relay(produce, use) =
    let v = produce()
    (v, use(v))

let halfOf(x) = x / 2
let cycle(f, i: Int) = f(f(i))
```

With `n: Nat = 6`, `relay(() => n, x => halfOf(x))` gives `(Nat, Rat)`. The actual natural supplied by the first body takes precedence over the rational request in the second. Passing the existing `halfOf` to `relay(() => n, halfOf)` contributes its signature before the bodies and gives `(Rat, Rat)`.

In `relay(() => n, x => x.show())` the method waits for the natural supplied by the other body. With `i: Int`, `both(halfOf, n, i)` and `report(halfOf, n, i)` both give `(Rat, Rat)`. The integer reception bound in `report` combines with the fractional requirement. Accept `twice(halfOf, i)` at `Rat`. Reject `twice(x => halfOf(x), i)` because the fresh body must return an integer. The whole numerals in `[1, 2].map(halfOf)` default to `Rat`.

With `let describe(x) = (show(x), x / 2)` and `n: Nat = 5`, `describe(n)` gives `("5/1", 5//2)`. Both uses share the fractional parameter. In `(show(n), n / 2)` the conversion occurs only at division and the first component is `"5"`.

In `cycle(x => x + half, i)` with `half: Rat` the body supplies a rational and the integer bound permits it. In `twice(x => x + half, i)` the actual argument `i` has already fixed the input at `Int`. Reject the rational return.

## Examples of local decisions

With `let steps(start, next) = next(next(start))` and `let packedSteps((start, next)) = next(next(start))`, reject both `steps(i, x => x + half)` and `packedSteps((i, x => x + half))` for `i: Int` and `half: Rat`. The fresh callback receives and must return an integer in either form.

### Accumulators

Take `xs: Vector(Int)`, `start: Int = 1` and a fold whose accumulator type occurs in the seed, the callback's first parameter and result, and the fold result.

```hexagon
xs.fold(start, (sum, x) => sum + x//4)
```

Reject the rational return at the settled integer accumulator. The following alternatives establish a rational accumulator in time.

```hexagon
xs.fold((start: Rat), (s, x) => s + x//4)
xs.fold(start, (s: Rat, x) => s + x//4)
xs.fold(start, (s, x): Rat => s + x//4)
xs.fold(start, ((s, x) => s + x//4 : (Rat, Int) -> Rat))
```

All four give `9/2` on `[6, 8]` and `1/1` on the empty vector. A type written only on `(s + x//4: Rat)` arrives too late. An existing `update: (Rat, Int) -> Rat` supplies its arrow immediately. The capture `update(_, _)` puts the call to `update` inside a fresh body.

An outer `asRat: Rat -> Rat` cannot rescue `asRat(xs.fold(start, (s, x) => s + x//4))`. In `asRats(xs.fold([start], (s, x) => s.append(x//4)))` the fresh vector permits the destination to reach the element. This also works with `[price]` for `price: Dec`. With existing `let mean(s, x) = (s + x) / 2` and `let minus(s, x) = s - x`, `xs.fold(start, mean)` uses `Rat` and `asRat(xs.fold(start, minus))` widens a completed integer result. Reject `prices.fold(start, mean)` on a stored decimal vector.

A bare `0` permits the body to settle the accumulator. `xs.fold(0, (s, x) => s + x)` gives `Int`. In `let total(xs: Vector(Int), start) = xs.fold(start, (s, x) => s + x)` the open input and result share a type admitting integer values and addition. Counting with a numeral and `n + 1` alone requires only the numeral and the operation.

Apply the rule by component. With `((n, t), x) => (n + 1, t + x//4)` the seed `(0, 0)` leaves the second component open. With `(0, start)` report the conflict at component 2. Similarly reject `xs.fold([start], (s, x) => s.append(x//4))` and accept seeds `([start]: Vector(Rat))`, `[0]` and `[]`.

For `(sum, x) => (sum + x//4).floor()`, where the floor returns `Int`, the same computation on `[6, 8]` returns `4: Int` with the integer seed and `4/1: Rat` with the rational seed. On `[]` the respective seeds return unchanged. No callback runs.

### An outer destination

Let `residue: Int -> Int` compute the remainder modulo five.

```hexagon
xs.fold(0, (s, x) => residue(s + x))
```

The body supplies an integer. On `[6, 8]` the result is `4`. Adding `1//2` on either side gives `9/2`. An independent rational destination for the fold, or for the whole addition through its shared arithmetic position, instead fixes the open accumulator at `Rat`. Reject the argument to `residue`. Writing `(0: Int)` fixes the fold before the outer conversion.

```hexagon
let last(xs: Vector(Int), start) =
    asRat(xs.fold(start, (s, x) => residue(s + x)))
```

Here the accumulator shares an enclosing input. The body's integer request and the outer rational request both reach `start`. Infer `(Vector(Int), Int) -> Rat`.

With `half: Rat`, accept `xs.fold(half, (t, y) => t + xs.fold(0, (s, x) => residue(s + x)))`. The supplied outer seed does not direct the inner fold. A written `(t, y): Rat => …` does and fails. Similarly accept `xs.fold(rs, (s, x) => [price])`. A body returning `prices.map(p => p)` needs an independent destination such as `(s, x): Vector(Rat) => …`. An outer `asRats(prices.fold([], (acc, p) => acc.append(p)))` supplies its own destination.

### Predicates and producers

For `isOdd: Int -> Bool`, `pick([0].filter(p => isOdd(p)), rs)` gives a rational vector through a completed integer vector. Replacing `rs` with `counts` gives an integer vector. With `small: Rat -> Bool` reject `pick([0].filter(p => small(p)), prices)`. Writing `([0]: Vector(Dec))` fixes the element before the scalar request. Accept `pick([0].filter(p => p > 1), rs)`. The comparison requests no concrete type.

Assume an existing generic `big` can test both decimals and rationals. Accept `pick([price].filter(big), rs)`. Reject the variants with `p => big(p)`, `big(_)` or `_ => True`. Each fresh predicate receives the element, even when ignored, and finishes it as a decimal. Accept `asRats([price].filter(p => big(p)))`.

For `orElse: (a, () -> a) -> a` reject `pick(orElse([price], () => [price]), rs)`. The fresh result shares the vector type. Accept `asRats(orElse([price], () => [price]))`. For `keep: (a, () -> Bool) -> a` accept `pick(keep([price], () => True), rs)`. Its callback shares no position with the vector.

With `label: Int -> String` and `n: Nat`, `Seq.map((1..n).toSeq(), label)` uses the integer view of the natural sequence. The function `halfOf` above can be mapped directly over vectors of naturals, integers and rationals. Reject it on a stored decimal vector. Write `prices.map(x => halfOf(x))` to convert each extracted scalar.

For `toRat: Int -> Rat` and `toDec: Int -> Dec`, accept `pick(toRat, n => price)` and the corresponding `if` in either order. Convert the fresh return. Reject `pick(toRat, toDec)`. Neither existing function receives an implicit wrapper.

### Callbacks in constructors

```hexagon
union Job(a, c) = Job(a, (a, Int) -> a, c) | Finished(a, c)
union Lazy(a) = Lazy(() -> a)
```

For `n: Nat` and `i: Int`, infer `Job(Rat, Int)` for `if b then Job(0, (s, x) => s + x//4, n) else Finished(i, i)`. The callback supplies a rational for `a`. The independent position `c` stays available for joint collection. Replacing `0` with an established integer fails without help such as a written `Job(Rat, Int)` destination.

Reject `if b then Lazy(() => price) else Lazy(() => half)`. Each constructor checks its own fresh return. Write `Lazy(() => (price: Rat))` in the first arm. Accept `Lazy(if b then (() => price) else (() => half))` at `Lazy(Rat)`. The two fresh returns participate in a single local choice.
