# Products

A product combines finitely many components into one value. A [tuple](tuples.md) identifies each component by position. A [structural record](records.md) identifies each by field name. A [nominal record](records.md#nominal-records) also has the identity of its declaring type.

## Complete types and remainders

A complete product type describes the whole operand, including any components represented by a variable. An open product type describes a family of complete types. Every instance at a concrete type has a definite finite shape.

| Type | Required components | Remainder |
| --- | --- | --- |
| `(String, Int)` | Exactly two positions | None |
| `(String, ...r)` | A first position of type `String` | The ordered sequence of subsequent component types |
| `{name: String}` | Exactly one field | None |
| `{name: String, ...r}` | A field `name` of type `String` | All other field names and types |

Each row of the table is independent. An ordinary type, a tuple remainder and a record remainder are three distinct kinds of type argument. A single binder cannot serve more than one kind. In type notation, `...r` stands for the components supplied by the remainder. The remainder itself is neither a value nor a component type. `(...r)` and `{...r}` are product types.

Within a signature every occurrence of a bound remainder denotes the same sequence or the same field map. Each instantiation of the signature chooses it once. A fresh binder in another scope is independent. Referring to an enclosing binder in a callback preserves the sharing.

For a fixed complete type and a fixed selection of fields or initial positions, the remaining components are uniquely determined. Conversely, combining the selected components with that remainder recovers the complete type. All descriptions of the same operand must agree, including those learned from different occurrences.

```text
({amount: Int, ...r}, String) -> {amount: String, ...r}
```

If the input record also has `id: Int` and `paid: Bool`, the result has exactly those additional fields with those types. The signature alone does not require the values of `id` and `paid` to be preserved. The semantics of [record replacement](records.md#record-edits) do.

## Type equality

Unify two tuple types by matching corresponding positions. Unify structural record types by matching equal field names. Apply the resulting component equations and remainder equations together with the ordinary type equations of the definition. Nominal records unify only at the same declaration with unifying type arguments.

The following rules specify the required solutions for open products.

- **Tuples.** Match the common prefix. If one side still has explicit positions, the other must have a remainder that can begin with precisely those positions. Equate its remaining tail with the first side's tail. A closed end contributes the empty sequence.
- **Structural records.** Match common labels. Each field present explicitly on only one side must be supplied by the other side's remainder. A closed side cannot supply a missing field. After these obligations, the fields left on the two sides are one common remainder. It must respect the exclusions from both sides.
- **Shared variables.** Apply each solution throughout the inference problem. Preserve independent variables wherever equality does not require them to coincide. Retain the most general solution, including all restrictions on a shared remainder. Choosing an empty remainder during matching would lose valid callers.
- **Finite types.** Reject an equation forcing a type or remainder to contain itself through one or more constructors or added components. This check crosses record, tuple and ordinary type boundaries. Equating a variable with itself imposes no restriction.

For example, matching `(a, ...r)` with `(Bool, String, ...s)` gives `a = Bool` and makes `r` consist of `String` followed by `s`. Matching `{id: Int, ...r}` with `{paid: Bool, ...s}` makes `r` contain `paid: Bool` and `s` contain `id: Int`. Both share all further fields, which must exclude `id` and `paid`.

An operation requiring an operand of unknown shape introduces fresh component types and a fresh remainder for the information it needs. Repeated selections of the same component on the same instantiated operand type share the solution. An undeclared extra field or position on a closed operand is an error. [Field selection](records.md#field-selection) specifies when a receiver becomes structural.

Branches of a conditional must admit a common result type. There is no implicit deletion of fields, truncation of tuples or introduction of optional fields to reconcile shapes. A `debug` body checks its selections against the solved enclosing types. It cannot require a new position, field or constraint of an enclosing parameter.

## Construction and edits

Evaluate component expressions once each, from left to right in source order. A selection or destructuring evaluates its operand once and uses the resulting components. Each edit evaluates its receiver once and then any supplied value once. A step that raises an exception, faults or diverges prevents all subsequent steps of that operation. These rules also apply to components that a later operation discards.

An edit produces a value. The receiver remains available unchanged. Retain every untouched component's value and type, including components supplied by a remainder. A change of position due to insertion or removal preserves the moved component. No edit flattens a product supplied as one value.

The words introducing edits are contextual. They can be used as ordinary names elsewhere. Each edit has its own delimiters. Edits compose by nesting.

### Expected types and widening

When a fresh tuple or structural record literal has an independently established expected product type, check the corresponding component expressions against their expected types. Apply permitted [scalar widenings](fundamental-types.md#numerals-and-widening) at those expressions. Check nested fresh literals by the same rule.

An established tuple or record retains its component types. A call returning a product is checked as a call, even if its body constructs a literal. Grouping an expression leaves these rules unchanged.

```hexagon
let invoice(n: Int, price: Dec) =
    let fresh: (Dec, Dec) = (n, price)
    let stored = (n, price)
    (fresh, stored)
```

The result has type `((Dec, Dec), (Int, Dec))`. Supplying `stored` where `(Dec, Dec)` is required is an error. The same distinction applies to a literal field and a field of a stored record.

For `set`, the selected component supplies the required type. Check the new value against it. An established receiver cannot be widened to make an update fit. Preserve the complete [effect contract](effect-contracts.md#editing-a-function-component), including its admitted arguments and its dependencies on each input. A replacement may do less. The result retains the original contract.

For `replace`, `add`, `insert`, `prepend` and `append`, infer the new component independently of any previous component and of the expected result. An expected type for the edited product may constrain unknowns by ordinary equality. It cannot introduce a conversion inside the edit after the fact.

```hexagon
let fresh(n: Int): {total: Dec} = {total = n}
let edited(n: Int): {total: Dec} = {{} add total = n}
let written(): {total: Dec} = {{} add total = 3}
```

Accept `fresh`. The expected field type permits widening `n` to `Dec`. Reject `edited`. The edit produces `{total: Int}`, which fails the result annotation.

Accept `written`. The type of the [whole numeral](fundamental-types.md#numerals-and-widening) is still open. Equating the result field with `Dec` interprets `3` directly at `Dec`, with zero decimal places. No widening is involved.

## Requirements on complete products

A constraint can have a complete product type as its subject in an inferred, written or imported interface. A requirement applies to every component of that subject for which the operation requires evidence. Learning about one component does not restrict the operation to the components known so far.

```hexagon
let sameData(p, q) =
    {p remove onClick} == {q remove onClick}
```

The type is `({onClick: a, ...r}, {onClick: b, ...r}) -> Bool` with the requirement `Eq({...r})`. The old handlers may have different types. Neither needs equality. Another function field left in the record prevents ordinary structural equality.

```hexagon
let sameSettings(p, q) =
    {p replace onClick = None} == {q replace onClick = None}
```

The parameter and result types are the same as for `sameData`. Here the comparison includes the replacement field. Its local payload type is settled by the [defaulting rule](foundations.md#determination-and-local-defaults). The requirement is `Eq({onClick: Option(Unit), ...r})`.

The notation `Eq(T)` above describes a requirement. In a [written signature](foundations.md#written-requirements) the subject comes first. The two definitions can be written in full as follows.

```hexagon
let sameData<{...r}: Eq>(
    p: {onClick: a, ...r},
    q: {onClick: b, ...r}
): Bool =
    {p remove onClick} == {q remove onClick}

let sameSettings<{onClick: Option(Unit), ...r}: Eq>(
    p: {onClick: a, ...r},
    q: {onClick: b, ...r}
): Bool =
    {p replace onClick = None} == {q replace onClick = None}
```

Both parameter lists introduce `a`, `b` and the shared record remainder `r`. A field written in a requirement excludes its name from the same remainder everywhere in the signature. For example, `{total: Dec, ...r}: Eq` requires an input of type `{...r}` to lack `total`, even if the result is only `Bool`.

Preserve the complete subject of each outstanding requirement in the exported signature. Instantiate it with the same substitutions as the rest of the signature. A compiler may inspect the components to establish eligibility and assemble an implementation. It must not replace the public requirement with separate requirements on the pieces. Evidence for the whole gives the program no general operation to obtain evidence for a component.

For example, suppose a field `total` is added between `account` and `zone` in the comparison order. The old record compares less in both cases below. The new field compares greater in both.

| `account` | `total` | `zone` | Comparison of the edited records |
| --- | --- | --- | --- |
| Less | Greater | Equal | Less |
| Equal | Greater | Less | Greater |

The old comparison result and the added field's comparison result alone cannot determine the new answer.

## Derived operations

The compiler supplies structural `Eq`, `Ord` and `Show` for tuples and structural records when every component supplies the corresponding operation and the constraint's prerequisites hold. User code cannot supply competing instances for these structural types. Derivation for a nominal record requires explicit opt-in by its declaring module. A derived operation includes private fields. For nominal records and [unions](sums.md#derived-operations), derived structural `Ord` requires derived structural `Eq`. A handwritten `Ord` may accompany derived `Eq` and must agree with it. A lawful handwritten `Eq` can accompany derived `Same`. See [recursive derivation](sums.md#recursive-derivation) for joint requirements and availability. The [closed rules for Same](values.md#derivation) apply independently.

Use one traversal order for derived `Eq`, `Ord` and `Show` on each complete type.

| Product | Traversal order |
| --- | --- |
| Tuple | Increasing position, starting at 1 |
| Structural record | Ascending field name in [String order](fundamental-types.md#char-and-string) |
| Nominal record | Field declaration order |

- `Eq` compares corresponding components until the first unequal pair and returns `False` there. If all agree, return `True`.
- `Ord` compares corresponding components lexicographically. Return the first ordering other than equality. If none differs, return equality. The ordering must agree with equality on the complete type.
- `Show` displays each component in traversal order.

If a required component operation does not return normally, propagate that outcome. Do not invoke any skipped operation. Two empty products of the same type compare equal without a component call. Fields written in opposite orders in structural literals still compare in the same order. Their initialisers run in their respective source orders.

For example, suppose a nominal record declares `zone` before `code`. Its derived equality returns `False` when the zones differ, even if comparing the codes would fault. For a structural record with the same fields, `code` comes first and the fault propagates.

The order is observable even for pure programs. An earlier unequal component can prevent a later comparison from faulting or diverging. Renaming a structural field or reordering nominal field declarations can change the outcome. Replacing one operation with another requires [preservation of observable behaviour](values.md#observable-behaviour).

For structural dates with fields `year`, `month` and `day`, comparison starts with `day`. For chronological order use an explicit key such as `dates.sortBy(d => (d.year, d.month, d.day))`. Use as a collection key also requires the separate `Key` obligations.

### Display

Use each component's own `Show` result. Separate entries with a comma and one space. Enclose tuple entries in parentheses and retain the comma after a sole entry. Enclose record entries in braces. Each record entry consists of the field name, ` = ` and the displayed value. Derived nominal display uses the same delimiters and declaration order. The empty forms have no interior space.

| Value | Derived display |
| --- | --- |
| `()` | `"()"` |
| `(True,)` | `"(True,)"` |
| `((True,), False)` | `"((True,), False)"` |
| `{}` | `"{}"` |
| `{z = False, a = True}` | `"{a = True, z = False}"` |
