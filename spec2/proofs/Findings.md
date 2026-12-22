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
