# Sums

A [product](products.md) supplies every component and permits selection of one. A sum selects one alternative and an exhaustive [match](pattern-matching.md) provides for every possible alternative. A value of a sum consists of a case and the product of that case's components, called its **payload**. Different cases remain distinguishable even when their payloads coincide.

## Nominal unions

```hexagon
union Payment =
    | Cash
    | Transfer(cents: Nat, account: Nat)
    | Refund(Int)
```

A `union` declaration introduces a nominal type and one or more distinct constructors. Write the type name, any type parameters, any requested derivations, `=` and the cases separated by `|`. The first bar is optional. Type names and constructor names begin with an uppercase letter. The type and constructor names enter the type and value namespaces respectively. Constructor names must be distinct among declarations in a module.

A union is closed. Only its declaration supplies cases. The declaration also determines constructor identity. An alias preserves identity. Two declarations with the same cases introduce different types. Hexagon provides no structural or positional union type. [Exn](exceptions.md#the-open-sum) has its own extension rule.

Each case declares a fixed number of slots in order. Give all slots distinct labels or leave them all unlabelled. Each slot type must be well formed using the declaration's type parameters. A constructor of a parameterised union instantiates those parameters consistently across its slots and result. For example, in `union Pairing(a) = Pair(a, a) | Empty`, `Pair` takes two arguments of one type and returns `Pairing` of that type. `Empty` can inhabit `Pairing(a)` for every `a`.

A nullary constructor such as `Cash` is a value. Its empty payload has one possible value. A case declared as `Done(Unit)` takes one argument, as in `Done(())`.

The number of cases alone does not determine how many values the type has.

| Declaration | Values |
| --- | --- |
| `union Ready = Ready` | One |
| `union InvoiceId = InvoiceId(Nat)` | One per natural number |
| `union Blocked = Blocked(Never)` | None |

[`Never`](fundamental-types.md#never) is the empty sum. A user declaration cannot omit all cases. A single-case union retains its own type. Access to a constructor for construction or matching requires visibility of that constructor.

## Constructor calls

A constructor with slots is a pure function. A labelled case publishes its labels in declaration order. Supply a positional prefix followed by every remaining slot by label exactly once, in any order. Either part may be empty. Unlabelled cases require positional arguments. Resolve the constructor before checking labels.

```hexagon
let a = Transfer(1, 9)
let b = Transfer(1, account = 9)
let c = Transfer(account = 9, cents = 1)
```

All three construct the same value. Evaluate arguments once in written order. Place their results in the indicated slots. Thus `Transfer(account = readAccount(), cents = readAmount())` evaluates `readAccount()` first. Positional arguments follow positions even when their local names coincide with other labels.

Ordinary calls and captures apply. An immutable alias retains the published labels. In `Transfer(_, account = 9)` the hole supplies the first parameter of a new function. Multiple direct holes must occur in increasing slot order. Reject `Transfer(account = _, cents = _)`. The programmer can write `(a, c) => Transfer(account = a, cents = c)` or `(c, a) => Transfer(account = a, cents = c)` to choose the order. A capture evaluates its callee and fixed arguments on each invocation.

For [generalisation](foundations.md#generalisation-and-sharing), a constructor application is finished exactly when the head refers directly to the constructor declaration and all arguments are finished. Qualification, import renaming, grouping and checked annotations preserve a direct reference. After `let make = Transfer`, applying `make` is computed even though it retains the labels.

For finished-value classification of a saturated call through a pipe, place the input in its argument slot and apply the same direct constructor test. Classify the input and every fixed argument as written. Both `(x => x) |> Some` and `(x => x) |> Some(_)` are finished. A call through an immutable alias of `Some` remains computed, as does `read() |> Some`. Preserve input-first evaluation even when the input fills a later slot.

### Labels and records

The following are separate designs.

| Case declaration | Construction | Slots |
| --- | --- | --- |
| `Rect(width: Float, height: Float)` | `Rect(width = 2f, height = 3f)` | Two |
| `Rect({width: Float, height: Float})` | `Rect({width = 2f, height = 3f})` | One structural record |

A [nominal record](records.md#nominal-records) constructor also takes one structural record. A [case pattern](patterns.md#constructor-patterns) for the second design can bind the entire row, ignore it or select just its width.

Constructor labels name slots in calls and patterns. They introduce no fields, even on a single-case union or when every case has the same label and type. Obtain components by matching.

## Common data

```hexagon
union Change = Sent(address: String) | Paid(cents: Nat)
record Event = {invoice: InvoiceId, change: Change}
```

Here every event has an invoice by construction. Select it with `event.invoice`. Another design places the invoice inside each alternative.

```hexagon
union Event =
    | Sent(invoice: InvoiceId, address: String)
    | Paid(invoice: InvoiceId, cents: Nat)

let invoice(event: Event) =
    match event with
        Sent(id, _) => id
        Paid(id, _) => id
```

The function answers a common question about the cases. A new case requires the function to account for it. On a known union, reject `event.invoice` and explain that the union has no fields. Suggest `event.invoice()` if it resolves to an accessible operation requiring only the receiver. Otherwise suggest matching. Never reinterpret a selection as a call.

These designs illustrate distributivity. Pairing an invoice with a choice of address or amount corresponds to choosing between an invoice with an address and an invoice with an amount. Moving the invoice into the selected case and taking it back are inverse operations on values. The correspondence permits no implicit conversion between declarations or reordering of evaluation.

## Derived operations

Only the declaring module can request structural derivation of `Eq`, `Ord`, `Show` and `Same` for a nominal union. For example, `union Box(a) derives (Eq, Show) = Box(a)` requires the corresponding operations on `a`. Resolve each requested operation on every declared slot type, including private slots and slots in impossible cases. A parameter unused by those requirements needs no evidence.

For example, in `union Report(a) = Ready | Unavailable(Never, a)`, deriving `Eq` requires `Eq` on `a`. The `Never` slot supplies its own equality. A match can omit `Unavailable` because that case cannot occur. The derivation still checks both slots. Apply the [prerequisites for nominal products](products.md#derived-operations) and the [closed rules for Same](values.md#derivation).

Compare the cases first. Different cases are unequal and order by declaration, earlier first. Inspect no payloads in that comparison. For the same case, compare slots in declaration order by the product rules, stopping at the first difference. A nullary case matches itself. Preserve the effects of evaluation, including faults and divergence in a reached operation.

Derived `Show` gives the case name alone for a nullary case. Otherwise append the slot displays in parentheses, separated by a comma and a space in declaration order. For a labelled case with at least two slots, prefix each display with its label, a space, `=` and a space. For example, the displays are `Some(42)`, `Transfer(cents = 1, account = 9)` and `Rect({height = 3, width = 2})` for a rectangle carrying one structural record of natural numbers. Call spelling has no effect on display.

## Recursive declarations

Nominal records and unions can refer to themselves and each other. Establish names and arities for the group before checking slots. In checking an alias for a cycle, follow type arguments and expand aliases without opening nominal declarations. Reject an alias that can reach itself by this expansion.

```hexagon
union Tree(a) = Leaf(a) | Fork(Tree(a), Tree(a))
record Widget = {label: String, onClick: Widget -> String}
```

A slot can store a function taking the enclosing type. Calls through such functions can diverge even without an explicit recursive binding. The [`fun` rule](foundations.md#programs-and-interfaces) governs recursive bindings. It provides no termination guarantee. A type declaration need not admit a finite value. Apply [conservative coverage](pattern-matching.md#possible-values) and infer [variance](foundations.md#generalisation-and-sharing) for the group.

## Recursive derivation

Within a module check compiler derivations together for each requested operation, including forward references and cycles. Resolve against all otherwise applicable instances declared or requested in the module before checking availability. An ambiguous member remains ambiguous even if only one provider is ready.

1. Allocate an entry for each requested operation on a declared type. Start with its written requirements and the direct requirements from its slots and prerequisites.
2. At a use of another entry, propagate each of its requirements through the corresponding actual argument. Follow actual arguments only as demanded. Repeat until no further requirements arise. A parameter passed around a cycle without a demand acquires no requirement.
3. Check each entry separately. A written contract must cover its inferred requirements. Preserve extra written requirements. Publish each entry's own requirements.
4. Make an entry available at the latest position among its request and all providers needed transitively, including prerequisites. A handwritten provider or explicit group counts at completion of ordinary checking. A cycle through a handwritten body requires an explicit group. Never move a body or admit an earlier use. Report an outstanding provider and its availability point if the selected operation is unavailable. Never fall back to another operation.

This calculation must admit a finite translation using fixed operation choices, structural products and capabilities on formal parameters. Refer to recursive entries by their declared head.

```hexagon
union Nest(a) derives (Eq) = Item(a) | Deeper(Nest((a, a)))
```

`Item` needs `Eq` on `a`. At `Deeper`, equality on `(a, a)` reduces to the same requirement. Stop there. Do not unfold successive instantiations or impose a nesting limit. Reject automatic derivation when reduction to the finite form fails. Report the originating slot and the failing substitution.

A call from an instance member through that instance or another in its group can instantiate the selected scheme afresh. Check the required evidence at the new arguments. The [monomorphic rule for ordinary recursive functions](foundations.md#shared-names-and-requirements-in-recursive-functions) remains in force.

Generate recursive calls and supply evidence for a child when traversal reaches it. Preserve case and slot order, short-circuiting and failures. Deriving `Same` requires structural descent through every recursive cycle. An arbitrary handwritten operation supplies no termination guarantee.

## Standard sums

Of the four structural operations, `Option` and `Either` supply `Eq`, `Show` and `Same` subject to the [ordinary derivation requirements](#derived-operations) on their type arguments. [`Exn`](exceptions.md#the-open-sum) supplies only `Show`. Consequently `Result(a)` supplies only `Show`, requiring `Show` on `a`. None of these four types supplies `Ord`.

### Option

Suppose a table has type `Map(Int, Option(String))`. Looking up a key gives `Option(Option(String))`.

| Table entry | Lookup result |
| --- | --- |
| No row | `None` |
| Row with no name | `Some(None)` |
| Row with a name | `Some(Some("Ann"))` |

```hexagon
union Option(a) derives (Eq, Show, Same) = Some(value: a) | None
```

Use `None` for normal absence. A customer lookup can succeed with no row. Issuing an invoice for a missing customer can instead [raise an expected exception](exceptions.md) because the operation cannot fulfil its contract.

Construction, matching, storage, lookup and `map` preserve nesting. Never add or remove an optional layer implicitly to satisfy an expected type. `map` skips the callback on `None` and wraps its result on `Some`, even if that result is optional. `flatten` merges one adjacent pair. It maps `None` and `Some(None)` to `None` and `Some(Some(x))` to `Some(x)`. `flatMap` maps with an optional result and merges once. A consumer can use the flattened value without loss exactly when it treats the two missing cases alike.

Business names can clarify the distinction, as in `union Edit(a) = Keep | Clear | Set(value: a)`. At a JavaScript boundary, nested `Nullable` collapses to one level. `Nullable.toOption` merges `undefined` and `null`. Where `undefined` represents omission, use `Nullable.toCase` to distinguish omission, an explicit clear and a supplied value.

### Result

```hexagon
union Result(a) derives (Show) = Ok(value: a) | Err(error: Exn)
```

A caller can [capture expected failure](exceptions.md#capturing-failure) to keep the reason alongside the possibility of success. Constructing `Err(e)` stores `e` without raising it. Either kind of `Exn` can be stored.

### Either and partitioning

```hexagon
union Either(a, b) derives (Eq, Show, Same) = First(a) | Second(b)
```

Both cases are normal results. `Result.toEither : Result(a) -> Either(a, Exn)` maps `Ok(x)` to `First(x)` and `Err(e)` to `Second(e)` without changing or throwing the payload.

| Operation on `Vector(a)` | Callback result | Output, in order |
| --- | --- | --- |
| `partition` | `Bool` | Original elements giving `True`, then those giving `False`, as two vectors |
| `partitionMap` | `Either(b, c)` | `(Vector(b), Vector(c))` containing the `First` and `Second` payloads respectively |

Both visit the input left to right, call the callback once per reached element and propagate its effects. Each normal classification contributes to exactly one group. Preserve order and duplicates within each group. Empty input produces two empty vectors without calling the callback. Expected failure, fault or divergence stops traversal with that outcome and all preceding effects intact. No partial groups are returned.

```hexagon
cells.partitionMap(cell => (attempt Currency.decode^(cell)).toEither())
```

This collects decoded amounts and expected exceptions separately. A three-way split can use a domain union, a loop and local variables.
