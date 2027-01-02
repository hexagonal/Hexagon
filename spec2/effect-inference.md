# Effect inference

Infer how much a function may do and how much its callbacks may do. These are different questions. A function can accept an action that may fail, handle the failure and have no escaping failure of its own.

```hexagon
let hold(a): () -> Unit = a
let use(k) = k^()
```

The result of `hold` requires a silent action. Infer `a: () -> Unit`. Reject the same definition with `a: () ->! Unit`. In `use` the missing world mark requires silence on that dimension. The failure mark must be justified. Infer a pure callback permitted to fail. A caller may supply a silent callback and write `use(noop)`.

## Ownership and positions

Settle [ordinary types](foundations.md#which-definition-settles-a-type), operation identities, evidence choices and relevant coverage before deciding effects. Carry pending checks with their owner. Effect inference cannot select an overload, change an ordinary instantiation, reopen a generalised binding or choose a different pattern interpretation.

Identify the invocation positions in the resolved type at each program site. Include actual type arguments. Check declared slots separately and stop expansion at nominal declarations. Recursive data does not generate an unbounded sequence of new positions.

Keep the following information separately for world interaction and expected failure.

* Each unwritten callback input has one **permission** at its definition. It either admits the effect or requires silence. Never infer a following promise for an abstract parameter. Respect every written permission, including arrows inside a function the parameter receives.
* For a function receiving callbacks, record its **input requirements**. These give the minimum domain the supplied function must accept. Include everything that can be handed to it by this definition, directly or through other functions or storage.
* Each invocation has an [effect summary](effects.md#invocation-summaries). An inferred summary can depend on any subset of the available inputs. A written contract supplies the published bound and imposes a separate check on its implementation.

Keep independent formal inputs distinct when their ordinary types are unified. A shared use of one parameter still has one permission. The following call can depend on both `a` and `b`.

```hexagon
let choose(flag: Bool, a, b) = (if flag then a else b)!()
```

A separate bare `a()` in the body would require silence only of `a`. The marked call could then obtain both effects from `b`. If both inputs were constrained to silence the mark would fail.

## Inferring demands and effects

Work at the owning definition with one set of equations for a mutually recursive component. A permission still to be chosen can be represented by a symbolic bit, fixed across all uses of that definition. Keep it distinct from the actual behaviour substituted for an argument at a call.

1. Form the invocation summaries from [evaluation and application](effects.md#combining-effects). For an abstract callback keep its independent inputs wherever permitted. Apply written following promises. At a use requiring the maximum behaviour of an input, evaluate it at its definition permissions.
2. For each receiving position combine the requirements of every use. In `g!(h)` the domain required of `g` includes everything `h` is permitted to do. An actual receiver may accept more. If `g` is forwarded to a second receiver, include what that receiver can supply to it. Preserve the original measured effect of `g`. Check both directions at an [invariant slot](effect-contracts.md#combining-and-storing-functions). For unfinished receivers required to agree, first propagate the combined demands to both sides. Restrict permissions only after this propagation. Respect fixed domains.
3. Solve the inferred requirements and summaries **together**. Start with no demands and silent inferred invocations. Propagate contributions, including those obtained by substitution at each call, until nothing grows. Use the least solution. A written interface used at a call supplies its specified bound throughout. Keep obligations to check the body, arguments, marks and protection boundaries even when the enclosing summary discards their effects.
4. Use the [permission procedure](#choosing-permissions) below. If it succeeds, it selects the widest permissions. Fix them for this definition. Substitute them for permission bits in the solution. Retain the distinct dependencies on actual caller inputs. Check all obligations before publishing the interface.

Equivalently, for fixed permissions compute the least effects and demands at those permissions. A circular demand with no source requires no extra capacity. If a further use hands the receiver a callback permitted to fail, include that demand throughout the cycle. Each inferred summary ranges over a finite set of inputs and a constant. Combining and substituting summaries are monotone, so iteration from silence terminates independently of traversal order.

For `w: ((() ->! Unit) ->! Unit) ->! Unit`, reject `w!(strict)` when `strict` can receive only silent actions. The written type permits `w` to supply a saving action. No particular implementation or absence of other calls can relax that requirement.

## Fresh callback inputs

Use the receiving signature to determine the input domain of a [fresh callback](callbacks.md#signatures-and-bodies) with unwritten parameter types. At a shared type variable use the common interface of independently supplied values. If neither determines the domain, infer the open permissions normally. Check a written parameter at its written permission and an existing function at its own definition. In all cases check the resulting callback against the receiving contract.

```hexagon
let visit(f: (() -> Unit) ->! Unit): Unit = f!(noop)
let runner(k: () ->! Unit): Unit = k!()
```

Accept `visit(k => k())`, `visit(runner)` and `visit((k: () ->! Unit) => k!())`. The last two callbacks accept a wider domain but are silent on the supplied domain. Reject `visit(k => k!())` and `visit(k => assume k^())`. The unwritten input must be silent here, so neither positive mark is justified.

## Choosing permissions

Collect requirements at the definition, including from unused bindings. Apply [contract comparison](effect-contracts.md#comparing-contracts) on the admitted inputs. A written result can restrict an open input. A written parameter or a completed interface is fixed. At a call an omitted dimension requires the invocation to be silent on that dimension, even if the enclosing function permits it.

For example, `let quiet(k): () -> Unit = () => assume k^()` places two requirements on `k`. The returned function must exclude world interaction. The protected body must permit failure. Infer `k: () ->^ Unit`. Replacing `k^()` by `k!()` fails because the call would require the excluded world effect.

On each dimension use requirements `L ≤ R` over the open permissions of this owner. Both sides are monotone Boolean functions. For a given permission assignment, evaluate the least demands and summaries above. A permitted effect or required domain on the left requires the corresponding capacity on the right. Silence uses zero on the right. Combining effects uses OR. A common domain can require AND when several producers must all accept an argument. These operations on permissions do not change the form of an invocation summary.

Use the original requirement for each contract position, use, domain direction and omitted mark. For a summary comparison at fixed permissions, check the zero assignment and each independent input alone at its permitted maximum. Keep the same comparison when that maximum is zero. For nested functions first align and substitute as in [comparing contracts](effect-contracts.md#comparing-contracts). Positive marks are checked at the resulting candidate. They cannot choose between restrictions.

1. Begin with the set U of all open permissions. Written permissions and constant contributions remain fixed throughout.
2. For each p in U, discard p if some requirement has L true with only p enabled and R false with all of U enabled. Test all permissions against the same U. Remove the discarded permissions together and repeat until U is unchanged.
3. Check every original requirement and mark at U. Accept U if all checks pass. Report a conflict for an impossible requirement. If the procedure cannot resolve linked permissions, require a written type. Do not claim that no widest answer exists merely because this procedure failed.

A solution contained in U cannot contain a discarded permission. Monotonicity would make the left side true and the right side false in that solution. Each changing round removes at least one permission. Every successful result is the greatest permitted assignment. Order and repetition of the same requirements do not affect it. A transformation of the requirements, including splitting one by introducing another permission, must preserve this procedure's decisions.

For example, suppose `g1(h1)` and `g2(h2)` establish the domains of two silent receivers, with permissions P and Q for the two actions. Let `job = {run = if b then g1 else g2}`. An edit `{job set run = strict}` installing a receiver of silent actions only requires `P AND Q` to be zero. Each permission passes alone. Their combination fails, so require a type. An additional use `g1(h2)` makes the left side `(P OR Q) AND Q`. Now Q alone violates the requirement. Keep P and require silence of Q.

With the original intersection and a further requirement `P ≤ Q`, the widest solution allows Q alone. The procedure still requires a type. Likewise a positive mark on `h1!()` cannot settle the original intersection. An annotation fixing one permission can resolve either case. A later caller cannot choose the definition's permissions.

## Checking marks

At each invocation evaluate the substituted summary at the permitted maximum of the enclosing inputs. Check the [exact mark](calls.md#call-marks) before discharging any captured failure. A positive mark needs an actual source in that bound. A silent dimension must have none. Check even calls inside unused definitions and check each [protected computation](exceptions.md#assuming-success) at its owner.

Do this once for the definition. A quieter argument at a later use changes the caller's bound through substitution. It does not cause the compiler to check the body's marks again. A fresh lambda checked at a call can have a narrower input domain than a separately defined function that fits the same position. Check each at its own domain.

When a required mark disagrees, identify the invocation and the permitted effects there. For a rejected callback identify the input or use imposing the restriction. For a broader written interface identify the arrow responsible. A fix must preserve the distinction between invoking a supplied callback and ignoring it in favour of a captured one.

## Recursive functions

Keep one ordinary monotype per member of a [recursive component](functions.md#recursive-definitions). A member may receive any callback that fits, including a fresh lambda, a different member, a repeated argument or arguments in a different order. A receiver can itself have unwritten inputs. Use the same permissions at every recursive edge. Substitute the actual arguments of **that edge** into the member's summary.

```hexagon
fun go(n: Int, f: () ->! Unit, q: () -> Unit): Unit =
    if n == 0 then f!() else go(n - 1, q, q)
```

The base case contributes the effect of `f`. The recursive invocation substitutes the silent `q` for both parameters. Require the bare recursive call. Reject `go!(n - 1, q, q)`. An outside call supplying a saving action as `f` needs `!`. In a cycle with no source a mark alone cannot justify itself.

A member can be aliased, selected, stored, passed or returned, including in data. A local helper, alias or saved stage depending on an unfinished member retains its links to the component until its effects and permissions settle. Keep its own parameters distinct and apply ordinary generalisation to unrelated type variables. No alias introduces polymorphic recursion or circumvents the initialisation check.

```hexagon
fun later(n: Int, a: () ->! Unit, b: () ->! Unit) =
    if n == 0 then b else later(n - 1, a, b)
```

Obtaining the function is silent. Its invocation depends only on `b`. Accept `later(1, save, noop)()`. With a written result `() >-> Unit`, use that promise inside and outside the component. Require `later(1, save, noop)!()` and check the returned function against the promise for every admitted input.

For a [group of instances](instances.md#groups-and-availability) retain its own ordinary typing and availability rules. Solve effects of mutually dependent known implementations together. A member contract bounds the implementation. The [choice of effects at a call](instances.md#effects-of-implementations) still depends on how the operation was selected.
