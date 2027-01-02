# Values, evaluation and purity

## Observable behaviour

A computation can return a value, raise an expected exception, raise a fault, or run forever. It can also interact with the outside world along the way.

An implementation must preserve which of these outcomes occurs. It must preserve the observable contents of the result, which exception or fault reaches which handler, and the order and contents of world interactions. This includes interactions before an exception or during a computation that never returns.

For example, if the first argument of a call faults and the second would print a message, the message must never appear. If both would fault, the first fault wins.

These requirements apply within each execution mode. **Production** replaces every `debug` block with `()` after type checking and before evaluation. **Development** executes the blocks and includes their diagnostic output in the ordered observations of the program. The [debugging rules](#debugging) specify which diagnostic information may vary.

## Evaluation

Hexagon evaluates expressions strictly. In an [ordinary call](calls.md#invocation), it evaluates the function expression, then each argument from left to right, then invokes the function. Each step must finish normally before the next begins.

| Form | Evaluation |
| --- | --- |
| `let x = e` | Evaluate `e` once when execution reaches the binding. Each use of `x` reads the resulting value. |
| `if c then a else b` | Evaluate `c`, then only the selected branch. |
| `x => e` | Create a function. Evaluate `e` on each invocation. |
| `f(y, _)` | Create the function `z => f(y, z)` with a fresh parameter. Evaluate `f` and `y` on each invocation. |
| `x \|> f(y)` | Evaluate `x`, then `f`, then `y`. Invoke `f` with the values of `x` and `y`, in that order. |
| `x \|> f(y, _)` | Evaluate `x`, then `f`, then `y`. Invoke `f` with the values of `y` and `x`, in that order. |

In an ordinary block, each expression used as a statement before the final result must have type `Unit`. Use `ignore(e)` or the [wildcard binding](patterns.md#binding-positions) `let _ = e` to discard a result deliberately. The expression still runs.

```hexagon
let checkDivisor(d: Rat) =
    ignore(1 / d)
```

This function returns `()` for a nonzero divisor. It faults for zero. An optimiser that removes the division must preserve that fault.

## Purity and failure

Purity and the effect annotations of ordinary code describe production behaviour. A pure computation depends only on its inputs, including immutable captured values, and contributes only its outcome. Reading a clock is impure. Computing the interval between two timestamps can be pure, however the program obtained them.

Function types track interaction with the world and expected failure independently. Four constant arrows give fixed bounds.

| Arrow | World interaction | Expected failure |
| --- | --- | --- |
| `->` | None | None |
| `->^` | None | Possible |
| `->~` | Possible | None |
| `->!` | Possible | Possible |

Check [call marks](calls.md#call-marks) at each invocation. A function's effects can also depend on those of callbacks it invokes. For example, a fold that invokes a callback and propagates its failures inherits the callback's effects. Creating, storing or returning a function does not itself invoke it. A pure computation can return a function that reads the clock.

Five [following arrows](effect-contracts.md#arrow-forms) express bounds that depend on the callbacks supplied. [Inferred effects](effects.md#invocation-summaries) can distinguish individual callbacks. All arrows permit faults and nontermination. A promise of totality is a separate guarantee.

Expected exceptions and faults are distinct even when their messages match. A handler for expected failure leaves faults alone. A program can catch a fault explicitly. Matching a declared exception or fault depends on the identity of the declaration. Two declarations with the same spelling and payload remain distinct.

[Exceptions](exceptions.md) specifies the difference between inspecting a stored value and handling a raised one.

## Local state

A local `var` holds one value at a time. A read produces the current value. Subsequent assignment leaves earlier reads unchanged. A function may return the value, but the mutable binding cannot escape or be captured by another function.

To evaluate `x := e`, first evaluate `e`. On normal return, replace the value of `x` with the result and yield `()`. If `e` raises an exception or fault, or never returns, the assignment performs no final write. Updates already performed during the evaluation of `e` remain in effect.

```hexagon
let sum(values: Vector(Int)) =
    var result: Int = 0
    for value in values do
        result := result + value
    result
```

Every call starts with its own `result`. No caller can observe its updates. This is a pure function. A loop that writes each value to a file also performs a world effect.

## Identity, equality and sharing

Ordinary values have no observable allocation identity. An implementation can copy a value or share its storage. An explicit identifier is data. A capability, such as a handle to an open file, can have identity that its operations reveal. Selecting an existing handle can be pure even when opening or using it is impure.

Each type determines what constitutes one abstract value, whether or not it honours `Same`. The abstract value of a tuple, record or union consists of its constructor, where applicable, and the abstract values of all its components, including private fields. For other types, the language or standard library specification defines the abstract value. The specification of a built-in or trusted standard library type may define its abstract value differently, even if its implementation uses a record or union.

Both comparisons below take two values of the same type.

| Constraint | Result is `True` exactly when |
| --- | --- |
| `Eq` (`x == y`) | The type's domain equality relates `x` and `y`. |
| `Same` (`same(x, y)`) | `x` and `y` denote the same abstract value of the type. |

`Same` requires `Eq`. For every pair of values of a type that honours `Same`, `same` is pure and must return normally. Sameness is reflexive, symmetric and transitive. In particular, `same(x, x)` is always `True`.

If `same(x, y)` is `True`, then `x == y` must be `True`. On such a type, a handwritten `Eq` must therefore be reflexive. For every value `x`, `x == x` must return `True`.

Equality need not imply sameness. For example, `1.0 == 1.00` is `True`, but `same(1.0, 1.00)` is `False` because the [retained decimal places](fundamental-types.md#decimals) differ.

### Substitution

If `same(x, y)` is `True`, substituting the value `y` for the value `x` in any well-typed computation must preserve its [observable behaviour](#observable-behaviour) in production. Hold the type arguments, constraint implementations, captured values, other inputs, initial state and responses from the outside world fixed.

This law covers private code and computations that interact with the world. Foreign operations exposed to Hexagon must respect it too. It applies to all subsequent uses of results and exception or fault payloads, even when their types have no comparison operation.

A built-in type or trusted standard library type may have multiple storage representations of the same abstract value. Its implementation may inspect and manipulate those representations. Every operation on the abstract type must respect the substitution law.

If `same(x, y)` is `False`, a computation can distinguish the values. With `x` held fixed, `z => same(x, z)` returns `True` for `x` and `False` for `y`.

The law applies to values already obtained. It gives no permission to skip or reorder the computations that produce them.

### Derivation

`Same` is a closed constraint. Only the compiler and trusted standard library code may supply its implementation. User code cannot implement or override `same`.

Derivation requires `Eq` for the complete type and `Same` for every component type. A handwritten `Eq` is permitted. The compiler derives `Same` automatically for eligible tuples and structural records. Nominal records and unions, including opaque types, require explicit opt-in. Only the module that declares the type may request derivation.

For union values with different constructors, a derived comparison returns `False`. In all other cases it returns `True` exactly when every corresponding component compares the same using its own `Same` instance. Match tuple components by position and record fields by name. The comparison includes private fields and is independent of the enclosing type's `Eq` implementation.

Derived comparison terminates because each recursive step descends into a smaller part of a finite value and each leaf comparison terminates.

For example, two invoices can compare equal by invoice number while a different private revision makes `same` return `False`. Deriving `Same` makes this distinction observable even without a revision accessor. Adding or changing a private field can therefore change the answers clients receive from `same`.

### Built-in values and collections

The [fundamental types](fundamental-types.md) specify the data that determine their sameness. For `Vector` and `Set`, sameness requires `Same` on the element type. For `Map`, it requires `Same` on both key and value types. Two collections compare the same exactly when their lengths agree and all corresponding entries compare the same componentwise.

| Collection | Entries in comparison order |
| --- | --- |
| `Vector` | Elements in position order |
| `Set` | Stored elements in ascending order |
| `Map` | Each stored key and its associated value, in ascending key order |

Two sets retaining `1.0` and `1.00` respectively as their sole elements compare equal by membership but differ under `Same`. Rebalancing a tree without changing the stored entries cannot affect either comparison.

Functions, lazy sequences, capabilities and arbitrary foreign values have no general `Same` instance.

## Optimisation and memoization

An implementation may share a pure computation only when it preserves the observations required in the selected mode. This applies to the same typed computation, including its selected operations and captured inputs. Two occurrences of the same source text can have different types.

### Functions

`Function.memoize` requires a pure function with no expected failure and a key type that honours `Same`. Each evaluation creates a function with its own initially empty cache.

1. Evaluate the argument on every call. A cached key matches the argument exactly when `same` returns `True`.
2. On a hit, return the saved value without invoking the function body.
3. On a miss, invoke the body. Save a normal result for subsequent calls. A returned `None` is a normal result.

A fault propagates without recording an answer for that invocation. An unfinished calculation supplies no cache entry. Re-entering it follows the ordinary call rules and introduces no fault of its own.

The argument of the memoized function is the entire cache key. A caller can select the data needed for a calculation before calling it. Suppose `Route.stops` returns a `Vector(String)` and `planForStops` is a pure function of that vector with no expected failure.

```hexagon
let cachedPlan = Function.memoize(planForStops)
let plan(route) = cachedPlan(Route.stops(route))
```

Each call to `plan` evaluates `Route.stops(route)`, including on a cache hit. Once a plan has been saved, another route with the same stops in the same order reuses it. The `Same` requirement applies to the vector. Neither the route nor the result needs that constraint.

### Sequences

A lazy `Seq` is a persistent value. A pull is pure and has no expected failure. It can report the end of the sequence or yield an element and a successor without consuming the original. Two traversals cannot advance each other. Reading a changing source once and caching its contents still requires an impure read.

`Seq.memoize` creates a lazy sequence without pulling its source. At each position the first successful pull saves either the end of the sequence or the element and a memoized successor. Repeated pulls at that position reuse this answer. A fault propagates and leaves the position available for another attempt. An unfinished pull supplies no answer and re-entry alone raises no fault.

For every finite number of pulls, the memoized sequence must preserve the source's production behaviour, including the elements, end position, faults and divergence. The same requirement applies from each successor.

### Resource limits

Execution time, storage consumption and allocation counts are implementation costs. The language describes execution with sufficient resources. Exhausting physical memory or stack space is an implementation limit outside the language's outcome guarantees. It supplies no portable, catchable Hexagon fault. An implementation must still preserve language-defined faults and nontermination independently of its resource limits.

## Debugging

Stack inspection is confined to `debug`. Physical frames, their order and their rendering may vary with the implementation. Inlining may remove a frame. It must preserve the identity and declared payload of an exception or fault. Catching one gives ordinary code no access to a stack trace.

A `debug` block yields `()` on normal completion and requires no effect mark. It may read surrounding values and use its own local variables. It cannot assign to an enclosing variable or perform ordinary world effects. Any expected failure must be handled inside the block.

**Debug blocks may observe the surrounding typing environment but must never influence it.** Both development and production builds check them. If displaying a value requires a missing `Show` constraint, the error belongs to the debug expression. The enclosing function retains its inferred interface.

In development, evaluate the body each time execution reaches the block. Display each standalone non-`Unit` expression through `Show`, one per line, before evaluating the next item. Bindings and `Unit` expressions are silent. Faults, including faults raised by `Show`, propagate normally. A computation in the block can diverge. Production skips all of this work. An `assert` outside a `debug` block runs in both modes.

For example, suppose `double(x: Int)` executes `debug x` and then returns `x + x`. In development, `double(5) + double(5)` displays two lines. An optimiser that shares the arithmetic must preserve both displays and their order relative to other observations.

Explicit memoization changes which bodies execute. Given `let cached = Function.memoize(double)`, the expression `cached(5) + cached(5)` displays one line on an initially empty cache. The second call skips the body. Likewise a cached sequence pull skips the producer's diagnostics. In production neither expression displays anything.
