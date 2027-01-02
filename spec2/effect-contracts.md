# Effect contracts

A written arrow places a bound on one invocation. Check the implementation against the bound for every admitted input. A call through that contract uses the published bound even if the implementation does less. The rules for [known constraint implementations](instances.md#effects-of-implementations) distinguish a direct call from taking the member as a value.

## Arrow forms

| Arrow | World interaction | Expected failure |
| --- | --- | --- |
| `->` | None | None |
| `->~` | Possible | None |
| `->^` | None | Possible |
| `->!` | Possible | Possible |
| `>->` | Follows | Follows |
| `>~>` | Follows | None |
| `>^>` | None | Follows |
| `>~>^` | Follows | Possible |
| `>^>~` | Possible | Follows |

The first four arrows are constant. On a following dimension use the OR of exactly the independent inputs visible in the written signature by this invocation. These five additional spellings occur only in types. At the call site use the ordinary [marks](calls.md#call-marks).

For example, a function that runs a callback, handles every expected failure and otherwise performs no effects can have type `(() ->! Unit) >~> Unit`. Supplying a pure, fallible action requires a bare call. Supplying an action that can interact and fail requires `~`.

## Scope of a promise

Read a signature from its first invocation through successive results. At an invocation include the independent inputs of its callback parameters and those already supplied to earlier stages. Include each eligible position of a callback, including an invocation of a function that callback can return. A later stage's own parameters are unavailable to earlier stages. A function nested in result data inherits the enclosing signature's inputs and adds its own. Sibling results supply no inputs to each other.

After expanding transparent aliases include callbacks at [visible structural positions](effects.md#structural-parameters), including through the results of earlier callbacks. A callback's own following arrow refers only to its own signature. It cannot follow a sibling field. In a written following promise require at least one visible independent input on **each** following dimension. Determine membership from the written parameter types when checking the signature. Preserve those positions through instantiation and conversion. Learning that a type variable denotes a function cannot add an input to an existing promise. An unannotated parameter, a type variable, an open remainder and a path through nominal or opaque data supply no new visible input to a written promise. A local signature cannot borrow inputs from its lexical surroundings.

In `let f(a: () ->! Unit, b): () >-> Unit = () => b!()` the promise follows only `a`. The implementation could satisfy this promise only with a silent `b`, which cannot justify the written `!`. Reject the definition.

| Type | Decision |
| --- | --- |
| `(() ->~ Unit, () ->^ Unit) >-> Unit` | Accept. The two dimensions have different inputs. |
| `(() ->~ Unit) >-> Unit` | Reject. No input permits expected failure. |
| `(() ->! Unit) -> (() >-> Unit)` | Accept. The result can follow the earlier action. |
| `Nat >-> ((() ->! Unit) >-> Unit)` | Reject the first arrow. Its callback arrives too late. |

## Callback parameters

A constant arrow on a callback parameter specifies the effects accepted there. On each dimension it permits, introduce an independent input for that invocation position. On a forbidden dimension the value is silent. Check the receiving body at the permitted maximum. Keep the input in its [summary](effects.md#invocation-summaries) wherever the body's effect depends on it.

A callback can itself receive functions. Its parameter types specify what the receiving body may hand it. A supplied callback must accept that entire domain. For an independent input use the supplied callback's effect at the maximum permitted inputs of **that domain**. Retain any dependence on captured inputs. This is the least constant upper bound on the domain. Once measured, preserve that bound when forwarding the abstract callback. Knowing that a particular use supplies less does not recover its implementation.

A following arrow on a callback parameter promises a particular dependency. Start a separate signature for that callback. On a following dimension require its effect to be bounded by the callbacks handed to **it** through that stage. Each use inside the receiving body applies this full promise to the supplied arguments. It contributes no independent input to the enclosing signature on that dimension. Apply the constant rule on the other dimension if appropriate.

```hexagon
let runner(k: () ->! Unit): Unit = k!()
let skip(k: () ->! Unit): Unit = ()
let pass(h: () ->! Unit, g: (() ->! Unit) >-> Unit): Unit = g!(h)
let wide(h: () ->! Unit, g: (() ->! Unit) ->! Unit): Unit = g!(h)
```

Suppose `noop: () -> Unit` and `save: () ->! Unit`. Let `always` accept any such action and invoke `save` independently.

| Arguments | Following parameter | Constant parameter |
| --- | --- | --- |
| `noop, runner` | `pass(noop, runner)` | `wide!(noop, runner)` |
| `save, runner` | `pass!(save, runner)` | `wide!(save, runner)` |
| `noop, skip` | `pass(noop, skip)` | `wide(noop, skip)` |
| `save, skip` | `pass!(save, skip)` | `wide(save, skip)` |
| `noop, always` | Reject the argument | `wide!(noop, always)` |

The summary of `pass` follows `h`. The summary of `wide` follows the independent behaviour of `g`. Changing a published parameter arrow can change both argument admission and the required call mark.

## Comparing contracts

First require matching [ordinary function types](functions.md#function-types). A source function fits a target contract exactly when the following hold at each stage.

1. Every argument admitted by the target fits the source parameter. Apply the comparison recursively in this reversed direction, including the complete domains of nested functions.
2. For every such input the source's invocation effect is at most the target's on each dimension. Align corresponding parameters and substitute the incoming behaviours into the source summary. Preserve captured inputs. Compare only on admitted inputs.
3. At the same inputs the source result fits the target result. Continue through result data and later invocations.

For a source expecting a constant permission and a target offering a follower, substitute the follower's promised effect at the full domain the source may supply. Dropping the old independent input would lose the effect of a callback the source can invoke.

```hexagon
let send(g: (() ->! Unit) ->! Unit, h: () ->! Unit): Unit = g!(save)
let disguised: ((() ->! Unit) >-> Unit, () ->! Unit) >-> Unit = send
```

Reject the second binding. The target's outer arrow follows only `h`. The source may hand `save` to `g`. With `runner` and `noop` the proposed contract would permit a bare invocation that runs `save`. A source with the same parameter types and body `h!()` fits. Apply the same comparison through an alias, a branch or a saved intermediate function.

For summaries over independent bits with fixed permissions it suffices to compare on the all-zero assignment and on each permitted single input alone. Every other assignment combines those contributions by OR. First perform domain checking and substitution. Equal results on a narrower domain cannot establish equal domains.

## Declared slots

Read each declared record field and union payload slot as a result with no enclosing callbacks. A stored function can follow its own callback parameters, including those from earlier stages. Exclude sibling slots and callbacks captured from the maker. Check each value placed in the slot and preserve the promise through selection and patterns.

```hexagon
record Report = {run: (String ->! Unit) >-> Unit}
record Later = {start: (() ->! Unit) -> (() >-> Unit)}
record Bad = {run: () >-> Unit}
```

Accept `Report` and `Later`. Reject `Bad`. With a silent `discard: String -> Unit`, accept `report.run(discard)`. Reject construction of a `Report` whose function can save independently of the supplied emitter.

A structural record written in a function result is part of that signature. In `let build(k: () ->! Unit): {run: () >-> Unit} = {run = k}` the field follows `k`. A constant arrow on a structural parameter component gives a permission. A constant arrow in a written contract on a stored value supplies the bound used on extraction. Arrows written in type alias bodies must be constant. Expansion cannot acquire new dependencies from the use site.

## Editing a function component

In a [product edit](products.md#expected-types-and-widening), check the new value of `set` against the selected component's full contract in the original direction of supply. Compare on every admitted input. Return the old contract. In `replace` infer the new component independently. Neither operation invokes a stored action by installing it.

```hexagon
let quiet = {render = noop}
let loud = {render = save}
let put(row, x) = {row set render = x}
```

With `noop: () -> Unit` and `save: () ->! Unit`, reject `{quiet set render = save}`. In `{loud set render = noop}` the renderer still requires `!`. In `{loud replace render = noop}` the renderer requires a bare call. A replacement lambda receives no parameter types from the old field. For a nominal `Event` and `log: String ->~ Unit`, use `{form replace onInput = (e: Event) => log~(e.text)}` to retain that parameter type.

The ordinary type of `put` is `({render: a, ...r}, a) -> {render: a, ...r}`. In `put(quiet, save)` the shared variable already has a [common interface](effects.md#preserving-an-interface) at entry. Accept the call. Its renderer requires `!`. The edit cannot change that common contract. In contrast, [supplying the row first](effects.md#interfaces-of-later-stages) can fix the field before supplying the replacement.

```hexagon
let relaunch(job, x) =
    (job.render)!()
    {job set render = x}
```

Here the call establishes an action field with its own invocation input. The new action has an independent input. Infer a silent replacement because it must fit even when the field is silent. A diagnostic for a saving argument must identify the edit that imposed this restriction.

## Combining and storing functions

At a position where one common function interface is still to be inferred, keep the arguments accepted by **every** producer. Include the initialiser and every possible assignment when determining the single interface of a local `var`. On this common domain take the OR of their effects and the common result interface. Align local inputs before combining summaries. Apply the comparison recursively, reversing direction on entry to parameter types. In a consuming position collect the combined input requirements. A receiver must accept everything any producer can hand it. For example, when one producer may hand it a saving action and another may supply only silent actions, measure it on the domain including saving actions.

For corresponding limits on an effect, keep only sources permitted by every limit. A constant one imposes no restriction, zero allows no source and a dependency allows exactly its identified inputs. Intersect the allowed sets after aligning their binders. Preserve the original scope of each promise. A following parameter can act on a supplied callback even though it supplies no independent input. Never treat it as silent on that account.

Form the common interface at the choice, before substituting later callers. Two distinct captured inputs can have no shared source even if a later caller supplies the same action for both. Compare each producer to the common interface using [domain checking and substitution](#comparing-contracts). Reject incompatible requirements. A call through a choice can consequently reject an argument that would pass at each separate call.

At the binding that fixes the ordinary type of a function position in an invariant slot, settle its interface. Preserve references to enclosing inputs and outstanding obligations owned by enclosing or recursive definitions. Finishing those obligations cannot add later producers at a settled position. Where the ordinary type remains open and shared, keep the position open with it.

For `box: a -> Cell(a)` with a cell supporting reads and writes, `box(noop)` fixes a silent action. Reject a later write of `save`. A broad value contract at construction permits that write. In `box((noop, None))` the open optional payload cannot keep the first position open. In `box(k)` with callback parameter `k`, writing back `k` is valid at every assignment of that input.

Follow the [variance of type positions](foundations.md#generalisation-and-sharing). A read requires the produced value to fit the requested interface. A write requires the value to fit the receiving slot. At a settled invariant position require agreement in both directions, including the admitted domains and effects on them. This includes an opaque type argument treated invariantly. No later use may widen a settled slot.

For example, a cell that both returns and accepts a runner cannot be reinterpreted as a cell of arbitrary saving functions. The new view would allow a write that invalidates the original reader's bare call on a silent argument. Two runners following different arguments can also disagree even if each has the same maximum effect.

Within an invariant type argument, a written arrow cannot express dependence on the stored function's own callbacks. Leave that slot inferred or write a constant bound at construction if all producers and consumers fit. A nominal `Report` already has a checked field contract. Storing a `Report` in a cell keeps that contract.
