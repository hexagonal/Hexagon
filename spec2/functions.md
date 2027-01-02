# Functions

A function value has a fixed number of parameters. One invocation receives one value for each parameter and performs the computation described by the body. Evaluating an expression to obtain the function and invoking the resulting function are separate computations. Either computation may raise an exception, fault or diverge.

## Function types

Write the parameter types in order, followed by an [effect arrow](effect-contracts.md#arrow-forms) and the result type. Arrows associate to the right. Effects are part of a function's type. An arrow describes one invocation. The result may itself be a function.

| Type | Invocation |
| --- | --- |
| `() -> Int` | No arguments |
| `Unit -> Int` | One argument, the empty tuple |
| `(Int, Int) -> Int` | Two arguments |
| `((Int, Int)) -> Int` | One pair |
| `Int -> Int -> Int` | One argument, returning a unary function |
| `(Int -> Bool, Int) -> Bool` | A unary function and an integer |

The parentheses around a single parameter type may be omitted when the type parses as that parameter. Apply the [list and tuple rules](tuples.md#argument-and-parameter-lists), including for a one-tuple. Arity is part of the type. Parameter names, patterns and constructor slot names are absent from the type.

Matching two function types requires equal arity and matching parameter types at corresponding positions, matching results and [compatible effect requirements](effect-contracts.md#comparing-contracts). Unify the type positions after instantiation. A conversion available between values of two types does not supply an implicit adapter between functions on those types.

## Definitions and lambdas

```hexagon
let charge(rate, units) = rate * units
let multiply = (rate, units) => rate * units
let increment = x => x + 1
let zero = () => 0
```

A function header on a `let` binding defines a lambda with the written parameters and body. The empty parameter list is explicit. A lambda with one parameter can omit the list parentheses. In a parenthesised list each outer comma separates parameters, subject to the trailing comma rule. Thus `(x, y) => x` takes two arguments and `((x, y)) => x` takes one pair.

The body is an expression, including a block whose final expression supplies its result. A `let` binding introduces its names after its right-hand side has been checked. A reference to a name in that right-hand side follows the preceding scope. Use [recursive definitions](#recursive-definitions) for self-reference or mutual reference.

Each parameter is an [irrefutable binding pattern](patterns.md#binding-positions). Check coverage separately for each parameter and require distinct bound names across the entire header. The resulting bindings are monomorphic within that invocation. An underscore in a parameter pattern discards its subject.

```hexagon
let pay({balance, fee}: {balance: Int, fee: Int}): Int = balance - fee
let net = pay({fee = 25, balance = 100})
```

Here `pay` has one parameter. Field names identify the two components of the record argument. The call returns `75`.

A `match` without a subject followed by an arm block is a unary function. Introduce a fresh parameter and use it as the subject of an ordinary [match](pattern-matching.md#execution). Check coverage across the arms. Match the argument on invocation.

```hexagon
let present = match
    Some(_) => True
    None => False
```

### Written interfaces

Write each parameter annotation after its pattern. Write a result annotation after the parameter list, before `=` in a definition and before `=>` in a lambda. The type following this colon describes the returned value, including the arrow of a returned function where applicable.

```hexagon
let plus(x: Int, y: Int): Int = x + y
let combine = (x: Int, y: Int): Int => x + y
let addOne: Int -> Int = x => x + 1
let shift(n: Int): Int -> Int = x => x + n
```

A private definition may omit annotations. An exported function requires a complete parameter and result interface, written on the definition or lambda, or as the whole type of the binding. Check all annotations that occur together. Infer the effect of a definition from its body. [Preserve the inferred dependencies](effects.md#preserving-an-interface) of any invocation whose arrow is left unwritten. Check a written whole arrow against the implementation. Calling a returned function has its own effects.

Use the [ordinary requirement list](foundations.md#written-requirements) on the binding. A declared type variable is rigid while checking the definition. Repeated occurrences in scope refer to the same variable. A definition must work for every instantiation its written interface permits.

A lambda introduces a scope for its parameters. Its enclosing binding supplies the [generalisation boundary](foundations.md#which-definition-settles-a-type). Apply the [binding rules](patterns.md#generalisation-of-a-binding) also when the right-hand side produces a function by computation. A computed function and a direct lambda can have the same arrow type and different eligibility for generalisation.

## Function creation

Creating a lambda retains the immutable values its body needs. The body and the parameter patterns do no work at creation. On every invocation use the values retained by that function and the arguments of that invocation. A function created in a loop retains the bindings of its own iteration. Reject capture of a [mutable binding](values.md#local-state). An immutable copy of its current value can be retained.

```hexagon
let quote(rate: Int) = units => rate * units
let standard = quote(12)
let amount = standard(3)
```

Here `quote(12)` runs once when execution reaches `standard`. Each use of `standard` obtains the resulting value. Generalising a binding never causes its right-hand side to run again.

## Recursive definitions

A standalone `fun` declaration forms a block with one member. A block introduced by `fun` on its own line contains one or more indented members. Write each member without a further `fun`. Adjacent declarations outside that block form separate bindings. Mark exports individually, using `export fun` for an exported standalone declaration or `export` on the member inside a block.

```hexagon
fun
    even = (n: Nat): Bool => if n == 0 then True else odd(Nat.minus(n, 1))
    odd(n: Nat): Bool = if n == 0 then False else even(Nat.minus(n, 1))
```

A member has a parameter list and a body, or a name bound directly to a function literal. The latter may be a lambda, a subjectless `match` or a [call capture](calls.md#captures). Preserve grouping, checked annotations and a layout block consisting solely of that expression. A block which first executes a statement fails this test.

```hexagon
union Tree = Leaf | Fork(Tree, Tree)

fun size = match
    Leaf => 1
    Fork(left, right) => size(left) + size(right)
```

Determine the call shape after [placing pipe inputs](calls.md#pipes). For example, `fun loop = step(loop, _)` has a fresh unary header, just like `fun loop = x => step(loop, x)`. Reject `fun loop = x |> step(loop, _)`. Filling the hole leaves an invocation. Reject a bare alias or a call returning a function even if the arrow type is already known.

Collect all member names, arities, patterns, written types and shared requirements before checking any body. Use the [block head and dependency rules](foundations.md#shared-names-and-requirements-in-recursive-functions). Every reference within a mutually recursive component has the member's one monomorphic type while checking that component. A reference to a completed component can instantiate its generalised scheme. Check each entry point's evidence independently. A member can be used as a function value under the [recursive effect rules](effect-inference.md#recursive-functions).

Make all the functions available to one another before any member body executes. Initialisation cannot require reading an as yet unbound member. In particular, reject the following block even if the type equations have a solution.

```hexagon
fun
    f = g()
    g = () => f
```

Calling `g` to obtain `f` would require the value of `f` during its own initialisation.

## Preserving invocation boundaries

For a fixed, typed program, applying a lambda to expressions evaluates each argument once in [call order](calls.md#invocation) and binds the resulting values. Substituting an unevaluated argument into every occurrence of its parameter can duplicate it or discard it. Even an unused argument can fault.

For an already obtained unary function value `f`, forwarding a plain argument as `x => f(x)` preserves the invocation's behaviour. For `x => make()(x)` the computation `make()` takes place on each invocation. Replacing that expression by `make()` moves the computation to function creation and may change how many times it runs.

```hexagon
let staged = rate => charge(rate, _)
let combined = (rate, units) => staged(rate)(units)
```

For a fixed binary function value `charge`, these two stages followed by a combined invocation give the original result on the same argument values. The converse conversion can lose the behaviour of the first stage. If `g(rate)` raises a fault, `g(rate)(_)` still creates a function normally. The fault arises when that function is invoked. A program that discards it may never raise the fault.

Any transformation must preserve [observable behaviour](values.md#observable-behaviour) in each execution mode, including diagnostics, pattern tests, handling boundaries and effects before an unsuccessful computation. These rules establish no equality operation on function values.
