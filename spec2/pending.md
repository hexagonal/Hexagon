# Settled decisions awaiting specification

**Non-normative drafting checklist.** Remove each entry once its chapter covers it. The linked sections already exist.

## Local variables and type annotations

- [ ] Allow a local `var` to hold a function under the same rules as any other value, whether its type is written, inferred immediately or established later. Use ordinary binding syntax such as `var step = increment`. A known function type supplies the ordinary expected type for a lambda in the initialiser or an assignment. A later use cannot reopen a completed choice.
- [ ] Check every stored function against the one shared function type, including arity, arguments, result and [effects](values.md#purity-and-failure). Account for every possible assignment in the ordinary effect rules, including callback dependencies. Storing a function does not invoke it. Evaluate the expression producing it normally. A read supplies no argument labels.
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

## Implementation and Book follow-up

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

- [ ] Require a concrete use before introducing `Cell`, `Choice`, `partitionMap3` or typed accumulation via `Validation(e, a)`. Keep lossless interchange helpers for `Option(Result(a))` and `Result(Option(a))` for library review.

## Effects

- [ ] Specify `assume` for a potentially failing body. Preserve normal results, world interaction, faults and divergence. Turn an expected failure into `AssumptionFault` carrying its cause. Discharge the expected failure. The form takes no call mark. Reject a statically non-failing body.

## Recursive function definitions

- [ ] Permit both `fun f(x) = body` and `fun f = x => body`. Inside one `fun` block, allow members of either form in any combination, without repeating `fun`. Treat a standalone definition as a one-member block. Adjacent declarations remain separate.
- [ ] Require a direct function literal when using the right-hand-side form. Grouping and a layout block containing just that expression preserve it. A scrutinee-less `match` function is a unary lambda with a fresh implicit parameter. Bind every member before any body runs. Reject an eager call, a bare alias or an initialisation block that runs statements before producing the function. Having a function type alone is insufficient.
- [ ] Obtain each member's arity, parameter patterns and written parameter and result types from the header or the lambda before checking bodies. Preserve the shared block binder, explicit labels and per-member export requirements. Lambda parameter names alone publish no labels. Apply the same [dependency grouping, monomorphic recursion and independent evidence checks](foundations.md#shared-names-and-requirements-in-recursive-functions) to both spellings. Introducing a lambda here creates no additional generalisation boundary.

## Functions and calls

- [ ] Apply [compulsory argument equality](pattern-matching.md#lookup-and-equality) to ordinary calls. For an existing argument, require type equality when the independent equations exclude every permitted nonidentity widening at that position. Otherwise retain the directed requirement and propagate any compulsory outer structure. A parameter of type `Nat` or `Ordering` fixes the whole source type. A parameter of type `Vector(Int)` establishes a vector whose elements may still be `Nat` or `Int`. Accept both orders of `(total(xs), xs[1])` with `total` taking `Vector(Int)`. Reading a `Vector(Nat)` still yields a `Nat`. Likewise a case carrying a `Nat` can supply an `Int` argument without changing the binding.
- [ ] Keep `let n = 3` followed by `(asInt(n), asDec(n))` legal in either order. Apply the ordinary ownership and eligibility rules for local numeric defaults. Test `(asNat(x), asInt(x))` and `(xs[i], asInt(i))` on a known vector in both orders. The `Nat` requirement in each establishes the source before the widening.

- [ ] Keep a single positional function type. A function declaration may publish a complete list of distinct labels in parameter order. Local binder names alone publish nothing. Adding labels preserves positional calls.
- [ ] Resolve the operation before matching labels. A labelled call requires the complete published list. Labels cannot select an operation, infer an unknown callback’s parameter order or trigger re-elaboration.
- [ ] Immutable aliases retain the published list. A checked plain function type annotation adds no labels and removes none. A choice retains a list only if every result arm publishes the same complete list in the same order.
- [ ] A plain callback parameter, a read of a `var` or a function obtained from a call, field or collection supplies no labels. Contrast `let step = deduct` with `let step = id(deduct)`.
- [ ] Supply a positional prefix, then name every remaining slot exactly once in any order. Either part may be empty. A method receiver occupies the first slot. Preserve [written evaluation order](values.md#evaluation) independently of slot placement.
- [ ] Each direct `_` occupies a whole positional argument or the whole value of a labelled argument. Each introduces a fresh parameter. The holes must occur in increasing slot order. Nested calls own their own holes. Evaluate the callee and fixed arguments on each invocation.
- [ ] Reject crossed holes. Show both explicit lambdas, one with parameters in written order and one in slot order. Use fresh names and keep the callee and argument expressions in place.
- [ ] Evaluate a pipe’s input first. It supplies one value, even for a tuple. With no direct hole, insert it first. With one, fill that hole once. With several, report the capture’s arity and the single supplied argument.

- [ ] Specify which constructor positions accept an independent destination. Contrast checking `Box(n)` and `Box(i)` against `Box(Int)` with inferring the choice without a destination. Preserve the [established-value rule](pattern-matching.md#one-result-type).

### Open question for Calls

- [ ] Revisit decision 3 on [branch results](pattern-matching.md#one-result-type). Decide when an open scalar retains an algebraic requirement and when a collection needs a concrete element type. Compare `if b then x else n`, `pick(x, n)` and `x + n` for `n: Nat`. Distinguish a shared input from a fresh result variable. Algebraic evidence alone cannot establish a permitted view of stored data.
- [ ] Test the narrowest-request proposal before settling residual argument equalities. Propagate concrete requests from each choice result back to its still-open arms. At each input consider the requested type that can supply every request. Test linked choices, multiple consumers and requests depending on unfinished results. For requests for `Vector(Int)` and `Vector(Dec)`, the candidate is `Vector(Int)`. Neither of `Vector(Dec)` and `Vector(Rat)` supplies the other.
- [ ] Check uses that supply no request. With `totalDec` taking `Vector(Dec)` and `rs: Vector(Rat)`, the sole request in `(totalDec(xs), if b then xs else rs)` would choose `Vector(Dec)` and the choice would fail. Writing `xs: Vector(Int)` permits both uses. Decide whether inference should find this solution.

### Callback inference and collection examples

- [ ] Collect independently established argument types and callback signatures together. Include written lambda parameter types. Check the body against settled choices. It can constrain still-open variables but cannot reopen a choice. A name alone does not settle a polymorphic function. Keep [evaluation order](values.md#evaluation) independent of inference.
- [ ] With `xs: Vector(Int)` and `start: Int = 1`, test `xs.fold(start, (sum, x) => sum + x//4)`. Reject the rational result at the settled integer accumulator and suggest `(start: Rat)`. With that ascription, accept and return `9/2` on `[6, 8]` and `1/1` on `[]`. Also test `(sum: Rat, x) => sum + x//4` beside the original start and a callback with a known `(Rat, Int) -> Rat` signature. Both allow the initial widening. With a bare `0` the body can settle the open accumulator at `Rat`.
- [ ] Contrast `(sum, x) => (sum + x//4).floor()` when `Rat.floor` returns `Int`. On `[6, 8]` the integer start gives `4: Int` and the rational start gives `4/1: Rat`. On `[]` they give `1: Int` and `1/1: Rat` without calling the callback.
- [ ] Test `Seq.map((1..n).toSeq(), label)` with `label: Int -> String`. Conversion produces `Seq(Nat)` and the callback permits selection of its `Seq(Int)` view. For `let half(n) = n / 2`, accept `xs.map(half)` on vectors of `Nat`, `Int` and `Rat`. Reject it on a stored `Vector(Dec)`. Suggest `xs.map(x => half(x))` for per-element conversion.

## Constraints

- [ ] Within an instance member, a call resolved through that instance or another instance in its group may instantiate the selected scheme afresh. Check the requirements at the new arguments. Retain the [monomorphic rule for ordinary recursive functions](foundations.md#shared-names-and-requirements-in-recursive-functions).
- [ ] For nominal records and unions, compiler-derived structural `Ord` requires the corresponding derived structural `Eq`. Keep the prerequisite in [Products](products.md#derived-operations). A handwritten `Ord` may accompany derived `Eq` and must agree with it. Derived `Same` still permits a lawful handwritten `Eq`.
- [ ] The constraint member supplies the labels. Each implementation must respect that parameter order. A helper’s own labels do not change the member’s interface or by themselves invalidate the instance.

## Modules

- [ ] Decide whether an exported opaque generic type must state the requirements of its derived operations explicitly, including how to state an empty list.
- [ ] Explain how removing a requirement can change client generalisation and field resolution even when each previously valid concrete call still meets the new contract.

- [ ] Include published labels and their order in module interfaces. An exported alias must explicitly republish labels to expose them and may only confirm the source’s complete list.
