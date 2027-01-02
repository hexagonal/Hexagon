# Exceptions

A function that cannot fulfil its contract can raise an expected exception. The caller can propagate the failure, handle it, retain the reason as data or discard the reason. A fault reports a defect or violated precondition. [Function arrows](values.md#purity-and-failure) track expected failure independently of world interaction. Every arrow permits faults.

## The open sum

`Exn` is one nominal, open sum. Each module-level `exception` or `fault` declaration extends it with one constructor. No other union admits extensions.

```hexagon
exception Offline
exception Rejected(line: Nat)
exception Wrapped(cause: Exn)
fault BrokenFault
```

Use the [ordinary constructor rules](sums.md#constructor-calls) for slot names and positional calls. [Constructor patterns](patterns.md#constructor-patterns) also match by position. The payload product is fixed and closed. Neither declaration permits type parameters or free type variables. A fault's declared name must end in `Fault`. An expected exception's name must not.

Constructing a value fixes its declaration identity, kind and payload. An alias preserves identity. Independent declarations with identical names and slots remain distinct. Pure tests observe these immutable facts. An implementation must never infer them from mutable host properties, getters or a diagnostic stack. [Stack inspection](values.md#debugging) cannot determine ordinary program outcomes.

Of `Eq`, `Ord`, `Show` and `Same`, `Exn` supplies only `Show`. Its dedicated pure display uses the declared constructor name and positional previews of immutable payloads. An explicit immutable message takes precedence and is preserved in full. An empty message leaves just the name. Never require every payload to support `Show`, invoke arbitrary user formatting or read foreign properties or a stack. Platform rules govern foreign previews.

For a payload of type `Exn`, use the stored exception's own display as its preview. Apply its own message rule inside the surrounding constructor. For example, wrapping `Offline` or `Rejected(4)` gives `AssumptionFault(Offline)` or `AssumptionFault(Rejected(4))`. A cause named `Declined` with message `"closed"` gives `AssumptionFault(Declined: closed)`. An empty message gives `AssumptionFault(Declined)`.

Use a closed union within a declaration for a family of reasons that clients must handle exhaustively.

```hexagon
union Decline = OverLimit | Closed
exception DeclinedError(reason: Decline)

let explain(reason: Decline) =
    match reason with
        OverLimit => "over limit"
        Closed => "account closed"
```

Adding a reason requires a new case in `explain` even if the handler that calls it has a fallback for other exceptions.

## Stored exceptions

An `Exn` is an ordinary value until raised. Match it directly, inside a larger pattern or in an irrefutable binding. Alternatives, aliases, guards and declared views have their ordinary meanings.

```hexagon
let shouldRetry(r: Result(a)) =
    match r with
        Ok(_) => False
        Err(Offline) => True
        Err(_) => False
```

The last arm includes stored faults. Each kind pattern takes a bare name or `_`. A pattern `fault e` matches any fault and binds `e: Exn`. Use `fault _` to discard the value. At the JavaScript boundary, `foreign raw` matches an unrecognised foreign failure and binds `raw: JsValue`. An outer `as` binds the original `Exn`. Foreign representations and contract violations are governed by the platform.

A resolved exception or fault constructor and either kind pattern establish `Exn` at their position. After [scope and aliases](pattern-matching.md#lookup-and-equality) are checked, reject an unknown bare constructor at an established `Exn` position and ask for module qualification. There is no closed list of possible owners to search.

For every `Exn` position, distinguish the mentioned declarations by identity and apply ordinary coverage to their payloads. Also account separately for an unknown expected declaration, an unknown fault and any applicable foreign failures. Retain these possibilities even in a whole-program compilation. Naming all current declarations cannot establish exhaustiveness.

## Raising a value

Evaluate the argument of `throw` once. It must have type `Exn`. On normal return raise that value with its original kind. The throw itself has no normal result and its result type is fresh. It contributes no world interaction. Retain effects of evaluating the argument.

Use `throw(BrokenFault)` for a known fault and `throw^(Offline)` for an expected exception. Use `throw^(e)` for a general `Exn`. Reject `throw^(BrokenFault)` because the direct throw of a known fault cannot raise an expected exception. The static mark never reclassifies a runtime value.

A direct fault construction, including a nullary fault, establishes a fault. Read a pipe as its corresponding call. Grouping preserves this evidence. For a pattern name require evidence that the very value bound to it is a fault at every occurrence binding that name across alternatives. The evidence applies in data matches as well as handlers.

| Pattern or binding | Rethrow |
| --- | --- |
| `fault e` or `BrokenFault as e` | `throw(e)` |
| `Wrapped(fault inner) as e` | `throw(inner)` for the cause and `throw^(e)` for the wrapper |
| `Wrapped(e) \| fault e` | `throw^(e)` since the stored cause can be either kind |
| `let copy = e` | `throw^(copy)` since a copy has type `Exn` without the direct evidence |

## Protected expressions

```hexagon
let importOrQueue(send: () ->! Unit, queueForRetry: () ->~ Unit) =
    try send!()
    catch
        Offline => queueForRetry~()
```

`try` protects its body, a single expression or a block. On normal return use its result. An attached `catch` on an explicit `match` protects **only evaluation of the subject**. On normal return perform the data match outside that protection.

```hexagon
let classify(read: () ->^ Exn) =
    match read^() with
        Offline => "stored offline"
        _ => "other stored value"
    catch
        Offline => "raised offline"
        _ => "other expected failure"
```

Returning `BrokenFault` selects the data wildcard. Raising `BrokenFault` bypasses both wildcards and propagates the fault.

Evaluate the protected expression once. If it raises a value, try the handler arms in order. A `catch` takes one or more arms with the ordinary [matching and guard rules](pattern-matching.md#execution), subject to admission below. All pattern tests, views, guards and bodies of the enclosing match and handler execute outside this protection. A new failure in any of them escapes this handler.

If no handler accepts, propagate the original throw unchanged, preserving all preceding effects. Implicit rethrow contributes no normal result. Apply [one result type](pattern-matching.md#one-result-type) to the protected body's normal result for `try` or the data bodies for `match`, together with the handler bodies.

## Admission to a handler

Check **each outer alternative** before demanding any view. Grouping, annotations and `as` preserve this rule. A raised fault can enter only through its named constructor or a `fault` pattern. An ordinary wildcard, binder or view admits expected failures only, including applicable foreign failures. Then apply ordinary matching to the admitted value. Inside a payload or view result use data matching throughout.

| Handler pattern | Admitted matches |
| --- | --- |
| `_` | Every expected failure |
| `_ \| BrokenFault` | Every expected failure and just the named fault |
| `fault _ \| _` | Both kinds |
| `Wrapped(fault cause)` | A raised `Wrapped` containing a stored fault |
| `(_)whole` for an identity view | Every expected failure and no raised fault |

In a data match the second alternative in `_ | BrokenFault` is shadowed. In a handler it remains useful. An earlier named fault arm with a false guard gives a later ordinary view no permission to inspect the raised fault.

## Coverage and effects

Use the same resolved patterns for [structural shadowing and coverage](pattern-matching.md#coverage-and-shadowing). A handler may leave gaps. Reject structurally shadowed arms and alternatives. Reject an expected-only arm over a protected computation statically known to have no expected failure, retaining the platform exception for explicit foreign handlers. A pure arrow alone never excludes a fault.

Discharge the protected computation's expected-failure contribution exactly when unguarded alternatives cover every potentially inhabited expected failure. Include the open remainder and applicable foreign failures. Count no guarded arm towards discharge. No fault arm is necessary. In `importOrQueue`, all other expected exceptions still propagate.

For a shared view `policy` returning `union Policy = Retry | GiveUp`, unguarded `(Retry)policy` and `(GiveUp)policy` cover the expected failures and shadow an added ordinary wildcard. If earlier unguarded arms structurally shadow such a wildcard they already discharge expected failure. The converse can fail. For a view returning `Option(Never)`, its `None` case alone suffices for discharge. The declared `Some(_)` shape still permits an explicit fallback.

Combine the failure contributions as follows.

```text
outside failure OR (protected failure AND NOT covered)
```

Outside contributions include the tests, guards and bodies that run outside protection, including the normal continuation. Preserve every world dependency, including those of the protected expression. Determine coverage from settled types at the owning definition independently of the failure being solved. Carry the check until that information is available. Never choose an operation to obtain coverage.

Check callback-dependent handlers at their definition. Handling a callback's failure does not require a non-failing callback. Substituting a non-failing callback later does not invalidate the definition.

## Capturing failure

```hexagon
let number = Int.parse^(text)
let optional = Int.parse?(text)
let recorded = attempt Int.parse^(text)
```

The first propagates failure, the second discards its cause and the third retains it. `attempt` takes a potentially failing expression or block and protects the entire body. Reject `attempt` over a body statically known to have no expected failure, even if the body can fault. It produces [`Result(a)`](sums.md#result) for a body returning `a`. Parenthesise the capture to operate on the result, as in `(attempt Int.parse^(text)).toOption()`.

| Outcome of the body | Outcome of `attempt` |
| --- | --- |
| Return `x` | Return `Ok(x)` |
| Raise expected `e` | Return `Err(e)` |
| Raise a fault or diverge | Propagate the same outcome |

Preserve world effects in order. `Result.orThrow : Result(a) ->^ a` returns the payload of `Ok` and raises the payload of `Err` with its original kind.

* `(attempt body).orThrow^()` restores the outcome of `body` with the same effects in the same order.
* For an evaluated `r`, `attempt r.orThrow^()` returns `r` unless `r` is an `Err` holding a fault. In that case the fault propagates. `attempt` itself never produces such an `Err`.

## Assuming success

Use `assume` when the programmer can justify a precondition that the type leaves open. For example, `assume Int.parse^("8080")` returns an integer. Failure of that parse would violate the assumption.

Both `assume` and `attempt` protect one evaluation of an entire expression or block. Include evaluation of the callee, receiver and arguments. Require potential expected failure **before** discharge. Check once at the [owning definition](effect-inference.md#checking-marks), after ordinary resolution, recursive effects and permissions settle. Use the [effect visible at the call](instances.md#effects-of-implementations). Neither protection nor a mark creates a failure source.

On normal return `assume` returns the value unchanged. If the body raises an expected exception `e`, including an applicable foreign failure, raise the prelude's `AssumptionFault(cause: Exn)` with that original value as its cause. A local declaration of the same name cannot intercept construction. Preserve faults, divergence and all preceding world effects. Construction and pure display must never inspect a foreign property or a stack.

```hexagon
let required(k: () ->! Unit): Unit = assume k!()
```

The body discharges expected failure and retains the world effect of `k`. Accept `required(noop)` for a silent action and require `required~(save)` for one that can interact and fail. Reject `assume noop()` in isolation. Substitution of a silent argument into a checked function does not repeat the admission check.

The form takes no mark and has the body's result type. Pass an independent destination to the final expression as for `try`, respecting completed bindings and calls. Classify the result as [computed](foundations.md#generalisation-and-sharing). A returned function keeps its later effects. A returned `Exn` supplies no direct evidence of a fault.

A programmer may also construct `AssumptionFault(BrokenFault)` directly. The [handler pattern](#admission-to-a-handler) `AssumptionFault(fault _)` can match that stored cause. Raising the fault itself within `assume` propagates it unchanged.

## Optional readings

On a call that may fail, replace `^` with `?` or `!` with `~?` to discard the reason. Retain world interaction. Each reading adds exactly one outer [`Option`](sums.md#option) through aliases and generic functions alike. Return `Some(x)` on every normal return, including `None`, `Err(e)` and `()`. Return `None` on a raised expected exception. Preserve faults and divergence.

Protect only invocation. Evaluate the callee, receiver and arguments outside the handler. In `find?(Int.parse^(text))` a parse failure escapes. In `(attempt find^(Int.parse^(text))).toOption()` it gives `None`. With the same protected computation the reading agrees with capturing and discarding the reason.

Suppose `find` is a fallible lookup returning `Option(Customer)`.

| Expression | Question | Miss | Outage |
| --- | --- | --- | --- |
| `find^(k).isSome()` | Does the customer exist? | `False` | Propagates |
| `find?(k).isSome()` | Did the lookup complete normally? | `True` | `False` |
| `find?(k).flatten().isSome()` | Did it return a customer? | `False` | `False` |

Propagate failure when the cause matters. Use a reading when it can be discarded. Flatten when failure and absence deserve the same answer.

Both expressions below return `Option(Option(Int))`. With the reading on `map`, skipping the callback counts as success. With the reading inside the callback, the outer layer records whether there was input.

| Input `x` | `Option.map?(x, Int.parse)` | `Option.map(x, s => Int.parse?(s))` |
| --- | --- | --- |
| `None` | `Some(None)` | `None` |
| `Some("bad")` | `None` | `Some(None)` |
| `Some("7")` | `Some(Some(7))` | `Some(Some(7))` |

Reject a reading on a call known to have no expected failure. If `names.get?(1)` already returns the required option without the mark, report the invalid mark once, suggest `names.get(1)` and suppress the resulting mismatch. If a valid reading introduces an unwanted second layer, report both complete types, explain which layer the mark added and suggest `.flatten()` if the two missing cases should coincide. A well-typed use requires no diagnostic.

### Supplying a reason

`Result.toOption` maps `Ok(x)` to `Some(x)` and every `Err` to `None`. For an evaluated option `x`, `x.toResult(make)` returns `Ok(v)` on `Some(v)` and `Err(make())` on `None`. Similarly `x.orThrow^(make)` returns `v` or raises the supplied exception. Invoke the exception builder only for `None`. Preserve faults and divergence during construction.

If the builder returns normally, `x.toResult(make).toOption()` restores `x`, even if the supplied reason is a fault stored as data. To restore absence with `x.orThrow?(make)` the builder must supply an expected exception. A raised fault propagates. Supplying a replacement reason cannot in general recover a discarded one.
