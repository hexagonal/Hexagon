# Settled decisions awaiting specification

**Non-normative drafting checklist.** Remove each entry once its chapter covers it. The linked sections already exist.

## Local variables and type annotations

- [ ] Allow a local `var` to hold a function under the same rules as any other value, whether its type is written, inferred immediately or established later. Use ordinary binding syntax such as `var step = increment`. A known function type supplies the ordinary expected type for a lambda in the initialiser or an assignment. A later use cannot reopen a completed choice.
- [ ] Check every stored function against the one shared function type, including arity, arguments, result and [effects](values.md#purity-and-failure). Account for every possible assignment in the ordinary effect rules, including callback dependencies. Storing a function does not invoke it. Evaluate the expression producing it normally.
- [ ] A read obtains the current function value. An immutable copy can be called, returned or captured after reassignment. Reject a closure over the mutable binding itself, including an [implicit lambda from a call capture](values.md#evaluation). Use `let previous = step` before `step := x => previous(x)`. With compatible functions taking `Unit`, `step(step := next)` invokes the previous function and `(step := next) |> step` invokes the replacement.
- [ ] Permit type holes in local `var` annotations, including nested positions. A bare `: _` has exactly the effect of omitting the annotation. Each written `_` introduces one fresh inference variable at the declaration, before expanding aliases. Written structure still constrains the type. A hole supplies no concrete destination for widening. A constraint on a hole adds an ordinary requirement on its inferred type.
- [ ] Check the initialiser, assignments and reads against [one shared monotype](foundations.md#inference). A `var` never generalises. At each inner binding protect the variables of the solved storage type, including those introduced by a hole. An immutable copy cannot generalise them afresh. The enclosing definition can still generalise its own eligible parameters.
- [ ] Include all ordinary uses of shared variables before their [owner](foundations.md#which-definition-settles-a-type) applies ordinary defaults or rejects remaining ambiguity. Do not default at the declaration just because a hole carries a constraint. A hole cannot satisfy a demand for a concrete choice. Retain the restrictions on [local state](values.md#local-state) and [debugging](values.md#debugging).

## Natural subtraction

- [ ] Keep the [signed difference](fundamental-types.md#whole-numbers) for ordinary `Nat - Nat` with no wider requirement. Supply two ordinary functions on naturals. `Nat.minus(n, k)` returns the natural difference or faults with both operands when `k > n`. `Nat.checkedMinus(n, k)` returns the difference as `Some(value)` with `value: Nat`, or `None` on underflow. At equality both succeed with zero. Omit saturating subtraction and the bounded `Int.checkedSub` helper.

## Positions, ranges and iteration

- [ ] Use `Nat` for lengths, sizes, counts, one-based positions and traversal ordinals. Preserve the key type of a map. Count Unicode scalar values in strings. A search returning `Option(Nat)` can report a boundary beyond the last element for an empty match.
- [ ] Require `Nat` for scalar position brackets and `Vector.set`. Check `1 ≤ i ≤ length`. Keep `get` signed where provided, returning `None` for every invalid position. Keep `Vector.at` signed, counting negative indices from the end with `-1` last. Zero is invalid in both. For faulting access preserve the original request and size in `IndexFault(index: Int, size: Nat)`.
- [ ] Resolve brackets on a known receiver. For vectors, propagate established position and range keys and the resulting type equalities throughout the binding until stable. A whole position literal supplies a natural key. Process unresolved reads by nesting height, innermost first. Within a layer, hold a read whose receiver or key is a component of a [case or view still awaiting lookup](pattern-matching.md#waiting-for-information). Decide the other reads from the same facts. Preserve known slices and require remaining position keys to match `Nat`. Reject a receiver still unknown at its decision point. Propagate again and reconsider the waiting reads. Never infer a slice from the requested result or retry a failed position as a slice.
- [ ] Test both directions in one layer. Given `events: Vector(Event.Event)`, `names: Vector(String)` and an open `i`, match `events[i]` with bare cases `Window(w) => names[w]` and `At(k) => [names[k]]`. The first read selects a position independently of the cases. Its result resolves their names. Only then do the payloads establish `w: Range` and `k: Nat`, giving a slice and a position respectively. Also test a waiting receiver in `Group(items) => items[j]`.
- [ ] Test `xs[windows[i]]` with `windows: Vector(Range)` and `i: Nat`. For `choose(a: t, b: t): t`, check both orders of `(choose(windows[1], w), xs[w])` on known vectors. Both select a slice. Replacing `1` with an unknown `i` while `w` is also unknown requires more information. Annotating `i: Nat` suffices.
- [ ] Use natural endpoints, elements and length for `Range`. Ascending `lo..hi` and `Range.up(lo, hi)` include both ends, as does descending `Range.down(hi, lo)`. An unreachable end gives an empty range. Ascending `lo..<stop` excludes `stop` and is empty when `lo >= stop`. Give `..<` one token and the precedence and tight spacing of `..`. Forbid chaining, including mixed forms. Evaluate endpoints once in written order. Keep signed progressions available separately as sequences of integers.
- [ ] Reverse the included elements and switch direction even for empty and singleton ranges. `(1..<4).reverse()` gives 3, 2, 1. Reversing twice restores the range. Intersect ascending slices with positions 1 through length. Descending slices raise `SliceFault` even for empty and singleton ranges.
- [ ] Use `Iterable` directly for `for`. Remove implicit conversion of iterables to `Seq`. A parameter requiring a sequence needs an explicit `toSeq()` on a different iterable. Preserve the agreed representation-preserving views of existing sequences.

### Callback inference and collection examples

- [ ] Check the collection signatures against the [worked examples](callbacks.md#examples-of-local-decisions), including data-first `Vector.fold` and `Seq.map`, explicit `toSeq()` and the distinct callback requirements of eager and lazy operations.

## Implementation and Book follow-up

### Compiler follow-up for calls

- [ ] Test [whole-number defaults](fundamental-types.md#arithmetic-requirements-and-whole-number-defaults) with direct and forwarded arithmetic. Today's compiler requests an annotation for `1 / 3`, `quotient(1, 3)` and `[1, 2].map(halfOf)`. Require rational results. Keep `1 - 3` and `minus(1, 3)` at `Int`. Check that a stored natural still displays as a natural when widened at a separate use.
- [ ] Include [arithmetic requirements](callbacks.md#choosing-a-type) before choosing a built-in type. Today `halfOf(n)`, `describe(n)`, `twice(halfOf, i)`, `both(halfOf, n, i)` and both fresh and forwarded `Tag<Box(a)>` examples can fail with missing evidence on the source. Check inherited requirements, the separate missing descendant error, stored boxes and the rejection of `twice(x => halfOf(x), i)`.
- [ ] Test both orders of the [delayed box equality](methods.md#numeric-receivers) with a method and a plain call. Today the plain call on `Box(1)` can report missing `Frac<Int>`. With `r = shops[j]` and `r.scale(x)` requiring `Rat`, today's compiler can reject the open index or, with `j: Nat`, display natural values prematurely. Require rational displays in both versions.
- [ ] Retain the [method regression cases](../compiler/src/conformance/dot-subject-decided.test.ts) when replacing the old receiver restrictions. For #1173, check the exact call mark against the resolved operation before publishing the local function's effects. An unresolved call cannot silently count as pure. Test the earlier and later pins under [method calls](methods.md#function-boundaries). For #1182, `ident(r => r.run())({run = () => 7})` must select and call the field and return 7, as `ident(r => (r.run)())({run = () => 7})` does. Previously an unresolved call reached generated code and called `undefined`. Today's compiler rejects the first spelling. Require a resolved operation and checked arguments, evidence and effects for every emitted call.
- [ ] Test numeric method scheduling against both premature and partial choices. With a natural receiver `k` and `scale(k: Nat, by: Rat)`, today's compiler displays `1` and `2` in the first components of `[1, 2].map(x => (x.show(), k.scale(x)))`. The 2027 request rule requires `1/1` and `2/1`. Test both tuple orders, inferred and written receivers, and a mutually dependent pair where only one member needs an outside fact.
- [ ] Preserve the pipe's [input-first evaluation](values.md#evaluation) when lowering calls. When `quote(0)` raises `QuoteFault` and `badUnits()` raises `InputFault`, `quote(0)(badUnits())` must raise `QuoteFault` and `badUnits() |> (quote(0))` must raise `InputFault`. The current compiler evaluates the callee first in both. Also test a later slot in `badUnits() |> price(loadRate(), _)`. The input fault must prevent the rate lookup.

### Compiler follow-up for handlers

- [ ] Fix the current compiler bug in both `try … catch` and `match … catch`. A total identity view `pattern whole(e: Exn): Exn` with `view(x) = x` makes `(_)whole => 100` consume raised faults. With `OriginalFault => 300` next, the first arm must handle expected failures only, the second must handle `OriginalFault`, and `OtherFault` must propagate. Test against a plain `_` first arm. For 2027, check eligibility before invoking the view.
- [ ] Align the failure checker with open coverage. Given `union Policy = Retry | GiveUp` and a pure view `policy` from `Exn` to `Policy`, unguarded `(Retry)policy` and `(GiveUp)policy` arms with non-failing bodies must discharge the protected expected failure and shadow an added `_`. Today the checker retains the failure yet rejects the fallback.

### Compiler follow-up for declared patterns

- [ ] Preserve the [declared component list](patterns.md#inferring-a-private-head) at every use. The checker currently splits a tuple again after instantiation. Test a single pair component, `view(x) = x` at a pair, a single `Unit` component and an explicitly nested pair pattern. Reject two binders for a one-component declaration.
- [ ] Require a written head on self-use in either member. An unheaded self-use can currently compile with unbound arm names and fail with a JavaScript `ReferenceError`. Also test a wrong component count, a headed self-use and a result shared with the module whose arity is unsettled.

### Compiler follow-up for pattern matching

- [ ] Test [first demand](pattern-matching.md#first-demand-and-sharing) on an ordinary `match` with `0 => 600` before a view that faults on zero. Matching zero must return `600` without invoking the view. Repeat with an earlier successful handler. This is a 2027 evaluation change. Track the [fault admission bug](#compiler-follow-up-for-handlers) separately.
- [ ] Check [shadowed nested alternatives](pattern-matching.md#comparing-patterns). Reject the second `True` in `Some(True | True)`. Keep every useful written alternative when only a generated combination overlaps.

### Compiler follow-up for decimal views

- [ ] Fix the coverage bug for declared patterns on `Dec`. The checker currently returns an open decimal column before examining declared views. Keep the decimal representation opaque and the literal domain open, but check each written view by the ordinary coverage rules. With `pattern identityPart(part: Dec): Dec` and `view(d) = d`, a single arm `(n)identityPart => n` must be exhaustive without a fallback and must preserve the places of `1.20`. Add regression tests for this case, an irrefutable `let` binding and a refutable literal inside the view.

### Compiler follow-up for whole-function aliases

- [ ] Fix the missing `Eq` evidence during JavaScript emission for the accepted binding `let (f as g) = x => x == x`. Test independent instantiation of both aliases. The expression `(f("a"), f(True), g(3))` must return `(True, True, True)`. Compare with separate bindings `let f = x => x == x` and `let g = f`. Include an unconstrained alias and a constrained component that must remain shared.

### Book and platform topics

- [ ] Teach [discarding a result](patterns.md#binding-positions) with `let _ = e` and `ignore(e)`. Include the lookup and callback examples from [optional readings](exceptions.md#optional-readings).
- [ ] Cross-reference [nested optionality](sums.md#option) in JavaScript interoperability. Specify foreign failure representations and contract violations there, including the explicit foreign handler exception in [coverage and effects](exceptions.md#coverage-and-effects).

### Deferred library questions

- [ ] Omit standard `curry` and `uncurry` adapters in v1. Teach [captures](calls.md#captures) and [staged calls](functions.md#preserving-invocation-boundaries). Contrast fixing a value with repeating a computation on each invocation.
- [ ] Require a concrete use before introducing `Cell`, `Choice`, `partitionMap3` or typed accumulation via `Validation(e, a)`. Keep lossless interchange helpers for `Option(Result(a))` and `Result(Option(a))` for library review.

## Effects

- [ ] Revisit the [method deadline](methods.md#function-boundaries) for local functions. Preserve exact call marks, dependent effects and the obligation to check every reachable or unused definition before emission. Test the difference between a captured field selection and a method invocation.
- [ ] Specify `assume` for a potentially failing body. Preserve normal results, world interaction, faults and divergence. Turn an expected failure into `AssumptionFault` carrying its cause. Discharge the expected failure. The form takes no call mark. Reject a statically non-failing body.

## Constraints

- [ ] Give every inferred scalar reception requirement a writable public form. Check the combination of `Ring` and `Num` for integers, review `FromDec` for existing decimals and check the corresponding rational requirement. State the laws supporting each least type and agreement between conversion paths.
- [ ] Test a callback that requires `Integral` on the state itself. A wider state must still satisfy that requirement. Keep requirements on independent intermediate values local to those values.
- [ ] Test `let average(total, count: Nat) = total / count`. Check that the natural count adds no requirement beyond the proposed fractional constraint. Established built-in exact totals give `Rat` under [exact division](fundamental-types.md#exact-division). Keep a user-defined fractional total at its own type. Reject `average(1.5f, 3)`. Explain that `average` requires exact arithmetic and a floating version must [convert the count explicitly](fundamental-types.md#float).
- [ ] Within an instance member, a call resolved through that instance or another instance in its group may instantiate the selected scheme afresh. Check the requirements at the new arguments. Retain the [monomorphic rule for ordinary recursive functions](foundations.md#shared-names-and-requirements-in-recursive-functions).
- [ ] For nominal records and unions, compiler-derived structural `Ord` requires the corresponding derived structural `Eq`. Keep the prerequisite in [Products](products.md#derived-operations). A handwritten `Ord` may accompany derived `Eq` and must agree with it. Derived `Same` still permits a lawful handwritten `Eq`.
- [ ] Each implementation respects the parameter order of its constraint member. The implementation may choose different local names.

## Modules

- [ ] Decide whether an exported opaque generic type must state the requirements of its derived operations explicitly, including how to state an empty list.
- [ ] Explain how removing a requirement can change client generalisation and field resolution even when each previously valid concrete call still meets the new contract.
