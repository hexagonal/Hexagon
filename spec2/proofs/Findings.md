# Design findings

These examples explain limits on the rules in the [proof index](README.md). They add no typing rules.

### Comparing only the visible fields

Two customers can both be called Ada and have different balances. Selecting the name before comparing the customers must leave the balance in the comparison. A projection onto the name alone would be appropriate if the programmer explicitly requested that smaller value. See [complete product evidence](Foundations/Evidence.lean).

### Letting authors write `same`

Private code can read every field. Suppose an author's `same` ignores a private index. Rebuilding the index can change its height without changing the entries. A memoized function that reads the height could then return the old height for the rebuilt index. To prevent such omissions, the compiler derives `same` for user-defined types and includes every field. See [derived comparison](Values/Derived.lean).

### Memoizing by a partial key

Two routes have the same stops and different drivers. A cache indexed by stops that gives the body the entire route can return the first driver's name for the second route. A projected key works when the body receives only that key. A more permissive scheme would need a way to guarantee that every outcome depends only on the key. See [the two-call condition](Values/Content.lean) and [the key-only simulation](Values/Memoization.lean).

### Erasing only diagnostic output

A diagnostic can fault, transfer control to a handler or diverge. Removing its printed lines afterwards cannot recover the production run. Such filtering could replace erasure only under a stronger guarantee that the diagnostic always returns normally and cannot affect any other observation. See [execution](Values/Execution.lean).

### Normalising every decimal result

Both operands of `0.5 + 0.5` are canonical. The result `1.0` has an observable place that normalisation would remove. Replacing it with `1` at type `Dec` requires evidence that the distinction is unobservable in that use. See [the arithmetic boundary](Fundamental/CanonicalDecimal.lean).

### Leaving a suffix after an unknown tuple remainder

Consider a function that prepends `True` in one branch and appends it in the other. For the branches to have the same type, every component of the input must be a `Bool`. An unknown remainder with a fixed suffix can express the append alone. Reconciling the branches also needs a restriction on every component of an arbitrarily long remainder. A database join can often preserve the input rows as a pair and leave column selection to a projection. A recurring need for flat rows of unknown arity would be a reason to revisit the [tuple boundary](../tuples.md#append-and-inference).

### Learning from an unfinished append

Two equal completed tuples have equal last components and equal prefixes of the same length. Using this fact while the appends are pending would let two unresolved relations settle a field choice before either length was known. Similarly, transferring one known position at a time does not provide a stopping criterion. If `t` starts with one component followed by `u`, and `u` is `t` with one component appended, neither can have a finite length. The [solver](Tuples/Append/Solve.lean) consumes a relation only when one side has exact arity.

### Checking variance only on the appended component

Suppose `twin(x)` returns `(x, x)` and `right` takes a pair of type `(Option(a -> a), b)` and returns its second component. Consider `right((t append twin(None)).1)`. When a later pattern establishes that `t` is empty, the twins occupy the first position. Their shared type forces `b` to be `Option(a -> a)`. The argument position of `a` was already present in the required prefix. Checking only the binding result and the new component would miss it. The [counterexample](Foundations/Eligibility/Counterexample.lean) shows how two uses could then disagree.

### Requiring the entire intermediate tuple to be shared

An append can have a shared input arity and a fresh component type at each use. A second append to its complete result needs only the first result's length to determine its own length. Requiring the whole intermediate type to be shared would reject a [chain](Tuples/Append/Chain.lean) whose final pattern settles the original input arity. A chain with no source of exact arity still fails.

### Moving shared data out of a case

An invoice paired with a choice of details carries the same information as a choice in which each case contains the invoice. The [inverse maps](Sums/Factor.lean) act on values. During construction, moving a calculation across another can [change the first fault](Sums/Observation.lean) or replace a fault with divergence. A common label alone gives no permission to perform this rewrite.

### Introducing a separate sum for every position

A two-way partition needs a classifier and an ordered pass. [Stable routing](Sums/Stable.lean) uses two destinations and preserves duplicates. A library can name further outcomes in a union. Knowing the arity of a heterogeneous row alone would still leave a consumer needing to handle each column type. The partition example therefore gives no reason to infer a positional union from the row.

### Widening shared alternative bindings

When one alternative repeats a type variable across two slots, converting one occurrence can constrain the other. [Two explicit repairs](Patterns/Bindings/Explicit.lean) give different answers for the shared variable. A written view identifies which conversion the author intends. Splitting the alternatives into separate guarded arms can [change the outcome](Matching/Execution/Examples.lean) by giving the guard a second chance.

### Moving view calls ahead of tests

A view can fault even if its components are discarded. An earlier successful arm prevents that demand. Conversely a reached view test can matter even when its [arm cannot return](Matching/Coverage/Demands.lean). The same problem arises when moving a view ahead of [fault admission](Exceptions/Distinction.lean) in a handler.

### Treating every stored exception as an expected failure

A programmer can put a fault in an error result. Releasing that result raises the fault, which bypasses ordinary capture. The [two round trips](Exceptions/Bridge.lean) therefore have different domains. A result produced by capture already satisfies the narrower condition.

### Selecting a wider type by searching for instances

A constraint implemented only for decimals could make a call on a natural select the decimal implementation. Adding a natural implementation would then redirect an existing successful call. The [two instance tables](Calls/Arithmetic.lean) demonstrate this change. Following published bases and conditions on already known heads preserves successful choices under [coherent extension](Calls/Conditions.lean). This assumes existing declarations and name resolution remain fixed.

### Using a forwarded call as a fresh callback

For `let twice(f, x) = f(f(x))` and integer `i`, an existing fractional function permits a rational state. An unannotated lambda that calls the same function receives an integer state before its body is checked. Its rational return cannot feed the next invocation. The [feedback condition](Calls/Slot.lean) explains why replacing one spelling by the other before type checking can change acceptance.

### Flattening a sequence of calls

For a fixed binary function, combining its two curried stages recovers the result. Going the other way can postpone a fault from the first invocation until the second. The intervening program may never make that second call. The [stage criterion](Functions/Spine.lean) identifies when the prefixes return functions successfully.

### Publishing argument labels

Two functions of the same positional type can give the same names to opposite positions. A higher-order caller would need extra information to place those arguments. A single record argument carries its field names in the ordinary type, while a positional constructor retains its slot names for display. Reconsider labelled application if a use requires preserving both conventions across abstraction.

### Deciding a single numeric receiver in isolation

A method can conceal a required type for a different receiver. Even after removing dependencies internal to a cycle, one member can still be waiting on another operation outside the cycle. Committing the other members early can change a displayed result. The [group decision](Methods/Receivers.lean) accounts for external dependencies of every member.

### Selecting an instance by searching for a widening

Suppose the only accepted pairs of argument types are `(Int, Dec)` and `(Dec, Int)`. Neither pair overlaps the other. For two natural inputs both are reachable, yet neither is least. [Specialised heads](Instances/Flex.lean) can also change an earlier choice when a library gains a new instance. Revisit such heads only with a rule for independent determination and a way to express the remaining correlated requirements.

### Removing entailed requirements too early

An independent `Eq` occurrence can appear redundant beside `Ord` from a debug block. Removing it before excluding debug information loses the ordinary requirement. [Eligibility](Constraints/Timing.lean) has to account for each decision, even for two occurrences of the same name. An earlier simplification needs to preserve that information.

### Treating a supplied default as a copied value

A delivery total computed when a record is built can remain unchanged when a field is updated. An inherited operation calling a fee member must see the final implementation. [Completion](Instances/CompletionStudy.lean) checks both targets in the same table. Caching a result earlier requires a separate argument that every relevant input and dependency is fixed.

### Restoring a default through an edit

When a compiler derivation supplies exactly the required members, every default is already inherited. An extra instruction to restore one has no work to do. If user-defined derivations return, reconsider this only if they can supply defaulted operations. Restoring one half of a mutually recursive pair can reintroduce a loop.

### Reducing through an existing answer position

Suppose `Item(Grow(a)) = Grow(Item(a))` and `Item(Fixed(a)) = Int`. The equations `x = Grow(y)`, `y = Fixed(Item(x))` and `z = Item(x)` admit `z = Grow(Int)`. Eager expansion can turn the second equation into `y = Fixed(Grow(Item(y)))` and obscure the position already supplied by `z`. [Position reuse](Implied/Positions.lean) keeps that position and checks its defining request. Any alternative normalisation must preserve the links across different elimination orders.

### Allocating a fresh name for every projected child

A request that expands to `Grow(Item(a))` can reproduce the same unresolved problem at a fresh position. [The repeated equation](Implied/Examples.lean) explains why descent on a known owner alone does not justify unbounded allocation. Newly selected signatures supply a finite source of positions. Any broader allocation rule needs its own termination argument.

## Effects and callback contracts

### Freezing a parameter limit as a constant

A returned setter can accept the very callback that supplied its old field, even when the caller has yet to provide that callback. A constant silent limit can lose this case. A constant unrestricted limit can admit a saving action into a silent field. [Staged limits](Effects/Keep.lean) retain the reference to the enclosing input. [Common limits](Effects/Meet.lean) show why a choice made before substitution cannot always be recovered by intersecting after substitution.

### Taking the new arrow on every edit

A client can rely on every call admitted by the old field. [Preservation](Contracts/Schema.lean) checks exactly this condition and keeps the old contract visible after `set`. Rebuilding the product with a new field contract is available through `replace`. Even a quieter callback can therefore give different call marks under the two edits.

### Searching for linked permissions

Suppose granting both P and Q is forbidden and P requires Q. Each permission survives the individual test against the full upper bound. Their combination fails. [The linked example](EffectInference/EditLimits.lean) has a greatest answer, Q alone. The v1 check asks for an annotation here. It cannot conclude that the requirements are inconsistent. A solver that propagates mandatory consequences would still have to account for alternatives such as P requiring either Q or R.

### Reopening a method choice

Trying a different method after a later use adds information would make a previously selected interface provisional. [The binding trace](Methods/BindingTrace.lean) separates the facts a binding establishes from observations of its result. It assumes the ordinary selection rules for each step.
