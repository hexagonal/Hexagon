# Design findings

These examples explain limits on the rules in the [proof index](README.md). They add no typing rules.

### Comparing only the visible fields

Two customers can both be called Ada and have different balances. Selecting the name before comparing the customers must leave the balance in the comparison. A projection onto the name alone would be appropriate if the programmer explicitly requested that smaller value. See [complete product evidence](Foundations/Evidence.lean).

### Memoizing by a partial key

Two routes have the same stops and different drivers. A cache indexed by stops that gives the body the entire route can return the first driver's name for the second route. A projected key works when the body receives only that key. A more permissive scheme would need a way to guarantee that every outcome depends only on the key. See [the two-call condition](Values/Content.lean) and [the key-only simulation](Values/Memoization.lean).

### Erasing only diagnostic output

A diagnostic can fault, transfer control to a handler or diverge. Removing its printed lines afterwards cannot recover the production run. Such filtering could replace erasure only under a stronger guarantee that the diagnostic always returns normally and cannot affect any other observation. See [execution](Values/Execution.lean).

### Normalising every decimal result

Both operands of `0.5 + 0.5` are canonical. The result `1.0` has an observable place that normalisation would remove. Replacing it with `1` at type `Dec` requires evidence that the distinction is unobservable in that use. See [the arithmetic boundary](Fundamental/CanonicalDecimal.lean).
