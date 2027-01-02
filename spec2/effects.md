# Effects

A call can interact with the world, raise an expected exception, do both or do neither. Its **effect** bounds these two possibilities independently. A permitted effect need not occur on any particular execution. A [call mark](calls.md#call-marks) reports the bound at that invocation.

```hexagon
let run(action: () ->! Unit) = action!()
```

The parameter permits both effects. The body must be valid for the full permission, hence the mark on `action!()`. The effect of `run` depends on the supplied action. Given the following four functions, these are the propagating calls.

| Argument | Type | Call |
| --- | --- | --- |
| `noop` | `() -> Unit` | `run(noop)` |
| `log` | `() ->~ Unit` | `run~(log)` |
| `fail` | `() ->^ Unit` | `run^(fail)` |
| `save` | `() ->! Unit` | `run!(save)` |

Reject both `run(save)` and `run!(noop)`. A function body may invoke an action on only some paths. The caller uses the same static bound regardless of the path taken.

## Combining effects

Use two bits, world interaction and escaping expected failure. Zero excludes the effect and one permits it. Compare bits with zero below one. Combine contributions by inclusive OR separately on each dimension. The least bound is zero on both. [Faults and nontermination](values.md#purity-and-failure) require neither bit. Effect checking supplies no licence to discard or reorder an evaluation.

* Reading an ordinary value, forming a function and manipulating local state add neither effect. Include the effects of evaluating initialisers, right-hand sides and operands. Retain the [restrictions on local state](values.md#local-state).
* For a sequence, combine the contributions of all its computations. For a choice include the test or subject, the pattern tests, guards and alternative bodies. For iteration include the source, tests and body. A repeated contribution has the same bound as a single one. Do not use a prediction about the data, number of iterations or normal return to omit a contribution.
* For a call, include each evaluation of the callee, receiver and arguments exactly once in the [specified order](calls.md#invocation). Add the effect of invoking the function, including its parameter patterns and body. Use the declared effect for a primitive or foreign operation. Construction of an ordinary data value adds no invocation effect of its own. A function stored in it keeps its own invocation bounds.
* A [throw](exceptions.md#raising-a-value) contributes expected failure unless established to raise a fault. Apply the [coverage rule](exceptions.md#coverage-and-effects) to discharge protected failure. Keep contributions from outside the protection, including handler bodies, even when a particular caller supplies a silent callback. A handler that can log contributes world interaction even if that caller cannot trigger the log.
* An [optional reading](exceptions.md#optional-readings) removes the invocation's expected failure. [`attempt`](exceptions.md#capturing-failure) and [`assume`](exceptions.md#assuming-success) remove the expected failure of the entire protected computation. No form removes world interaction.
* Check [debug blocks](values.md#debugging) separately. They make no contribution to the surrounding effect or to the permissions inferred for surrounding parameters.

## Invocation summaries

For each invocation keep an **invocation summary** on each dimension. This is a constant bit and a finite set of inputs. Each input denotes the corresponding effect of one callback invocation position. For an assignment of bits to the inputs, the answer is the constant OR the bits of all the listed inputs. With a constant one discard the set. With constant zero an empty set means silence.

For a summary `(c, S)` and input assignment `x`, write its value as `c OR any(x[i] for i in S)`. In particular, the summary for a single independent input `i` is `(0, {i})`. The constant summaries are `(0, {})` and `(1, {})`.

Combine summaries by OR of the constants and union of the sets. Discharging failure replaces just the protected failure summary with zero and the empty set. A world input never stands for a failure input or conversely. These rules compute bounds even for programs in which one effect determines whether another is exercised.

Use separate inputs for distinct formal callbacks even when their ordinary types unify. Repeated uses of the same formal invocation share one input. Distinguish applying a callback from invoking a function obtained from it. Distinguish corresponding parameters of separate functions. In a returned function preserve references to captured inputs and introduce fresh inputs for its own parameters.

For example, let `start` have type `() ->! (() ->! Unit)`. A function that takes `start`, calls `start!()` and discards the result depends only on its first invocation. Passing a silent factory that returns `save` leaves that function silent. Invoking the returned action as well would add the second input.

```hexagon
let later(a: () ->! Unit, b: () ->! Unit) =
    a!()
    () => b!()
```

On each dimension the first invocation depends only on `a`. The second depends only on `b`. Using the four actions above, accept `later!(save, noop)()`, `later(noop, save)!()` and `later~(log, fail)^()`. Saving the intermediate function leaves these decisions unchanged.

## Structural parameters

Treat the visible fields of a structural record parameter and the positions of a tuple parameter as separate parameters for effect inference. Apply this rule recursively after expanding transparent aliases. Give each callback invocation its own input wherever its [parameter contract](effect-contracts.md#callback-parameters) supplies one. Use the same rule for written and inferred parameter types. Destructuring or selecting a component preserves the identity of its input.

```hexagon
let preview(job: {render: () ->! Unit, audit: () ->! Unit}) =
    (job.render)!()
let separate(render, audit) = render!()
```

Accept both `preview({render = noop, audit = save})` and `separate(noop, save)`. Require `preview!({render = save, audit = noop})`. The permission on the field determines how the body must call it. Only the supplied renderer contributes to the effect of invoking `preview`. Evaluating both field expressions still contributes to the effect of the whole expression.

Keep obtaining a product separate from invoking a function in it. For `start: () ->! {run: () ->! Unit}`, evaluating `(start!().run)!()` uses both inputs. Where a callback takes arguments before yielding a product, measure each returned component over the full domain that the receiver can supply at those earlier stages.

Stop discovering independent inputs at nominal and opaque types, including declared records, unions and collections. Use their stored interfaces. Do not invent separate inputs for individual elements or constructors. Preserve existing dependencies when forwarding a value through a type variable. A broader contract already imposed on the argument value remains in force.

## Applying a summary

1. Use the interface obtained by ordinary [call inference](calls.md#inferring-a-call). For a constraint operation use the [implementation or contract](instances.md#effects-of-implementations) selected at that site. Check that each supplied callback meets its [parameter contract](effect-contracts.md#callback-parameters).
2. For each independent input supplied at this stage, obtain the corresponding argument's summary on the domain promised to that position. For an abstract function with a following promise use the [following rule](effect-contracts.md#callback-parameters). Retain references to captured inputs.
3. Substitute simultaneously. Replace each supplied input by its summary and combine the replacements with the original constant. Keep unsupplied inputs of later stages distinct. Apply the substitution also to the returned value's invocation summaries, including those inside data. Supplying the same value twice can make two dependencies coincide.
4. Check the mark against the two resulting invocation bits at the [definition's permitted inputs](effect-inference.md#checking-marks). Keep the symbolic result for the enclosing computation. Account for any capture of failure at the boundary it protects.

Apply these rules after [placing pipe inputs](calls.md#pipes) and expanding [captures](calls.md#captures). A mark inside a capture belongs to the delayed call. Forming the capture does not perform that call or evaluate its delayed operands.

## Interfaces of later stages

A [completed stage](calls.md#completed-stages) fixes an interface, including references to enclosing inputs in parameter limits as well as results. At an application substitute the supplied behaviours first. Compare a later argument with its limit at every admitted assignment of the remaining inputs, keeping occurrences of the same input correlated. A permitted maximum alone cannot stand for the limit.

```hexagon
let setter(row) = x => {row set render = x}
let later(job: {render: () ->! Unit}) = setter(job)
let again(job: {render: () ->! Unit}) =
    let change = setter(job)
    change(job.render)
```

Accept `again` and the version with `setter(job)(job.render)`. The same callback fits its own limit at every assignment. Reject an independent replacement parameter of type `() ->! Unit` in its place. That action could save when the original renderer is silent. With `quiet = {render = noop}` and `loud = {render = save}`, reject `later(quiet)(save)` and accept `later(loud)(save)`.

The returned parameter of `later` carries the limit fixed by instantiating the first stage. An independently introduced parameter in `x => {job set render = x}` instead has one permission to infer for the entire definition. It must be silent here. A constant written parameter accepting only silent actions can restrict the returned function. A constant permission accepting all actions would exceed the inferred domain. Display the captured limit when no written arrow expresses it.

## Preserving an interface

Keep the permitted domains and both summaries of every invocation in the inferred interface. Preserve them through naming, instantiation, storage, selection, patterns and passage through a type variable. A function of type `a -> a` preserves the supplied interface. When several functions supply the same type variable, use their common interface. In `let first(x: a, y: a): a = x`, the result type identifies neither argument separately. Require `first(noop, save)!()` even though the body returns the first action. An independent written contract or a [common type for alternatives](effect-contracts.md#combining-and-storing-functions) can give the result a broader bound.

```hexagon
let id(x) = x
let k(a: () ->! Unit, b: () ->! Unit) = () => b!()
let broad(a: () ->! Unit, b: () ->! Unit): () >-> Unit = () => b!()
```

Accept `k(save, noop)()` and `id(k)(save, noop)()`. The written result of `broad` follows both arguments. Require `broad(save, noop)!()`. All three first applications to the two actions are silent.

An exported [function header](functions.md#written-interfaces) with written parameters and result still publishes the inferred effect of the invocation described by that header. A whole written function type publishes its written arrow. A separately compiled client must obtain the same information as a local client. It needs no implementation body.

Identify bound inputs by their binding signature, parameter and position within the type, including the invocation stage. Compare corresponding bound inputs up to consistent renaming. Moving a signature into or out of a product does not change its local binders. A captured input keeps its original identity. Neither an absolute path from the root of a value nor a parameter number alone determines this correspondence.

An inferred dependency can select a proper subset of callbacks. When no [written arrow](effect-contracts.md#arrow-forms) expresses it exactly, display the dependencies on each dimension. Identify any suggested annotation that would broaden them.
