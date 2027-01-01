# Records

A record is a finite product with distinct named fields. A structural record type is determined by its field names and their types. A nominal record type is introduced by a `record` declaration. Two nominal declarations with identical fields still introduce distinct types.

## Structural records

```hexagon
type CustomerRow = {name: String, age: Int}

let row: CustomerRow = {age = 42, name = "Gary"}
```

The `type` declaration is an alias. The order of fields in the literal and in the alias has no effect on type equality. A closed type requires exactly the fields it lists. For example, the literal above cannot also have a `paid` field at type `CustomerRow`.

Use `name: T` for a field in a type and `name = e` for an initialiser. Field names are term identifiers. A bare field name in a literal abbreviates initialisation from the binding of that name. Thus `{name, age}` constructs `{name = name, age = age}`. A missing binding is an error. Write fields separated by commas, with an optional trailing comma after the last field. Reject duplicate names.

The empty structural record has type `{}` and value `{}`. It is distinct from the empty tuple. Record construction evaluates initialisers in written order, including when a different order appears in an annotation. A fresh literal follows [component checking](products.md#expected-types-and-widening).

## Open record types

A record type ending in `...r` admits the additional fields supplied by the record remainder `r`. The type `{...r}` admits any structural record when `r` is fresh and unrestricted. The type `{name: String, ...r}` requires a `String` field named `name`. Its `r` cannot contain another `name`.

A record type contains at most one remainder. Write it last. The order of required fields has no significance. Repeating a [shared remainder](products.md#complete-types-and-remainders) in several types requires every additional field name and type to agree. A record remainder carries no nominal identity.

### Absence

In an open record type, `no f` requires the field `f` to be absent. There is no value associated with an absence. `{paid = False}` and `{paid = None}` both have a field `paid`. Neither satisfies `{no paid, ...r}`.

Record each exclusion on the corresponding remainder. For example, in `{id: Int, no total, ...r}`, the remainder may contain neither `id` nor `total`. Reject simultaneous presence and absence of the same name in one record. Instantiating or equating remainders must preserve all exclusions. A closed record already determines the absence of every unlisted name.

An inferred signature may omit an exclusion exactly when the remaining visible type information implies it. Consider the two functions below.

```hexagon
let priced(row, x: Dec) = {row add total = x}

let amount(row, x: Dec) =
    let pricedRow = {row add total = x}
    pricedRow.total
```

| Function | Type |
| --- | --- |
| `priced` | `({...r}, Dec) -> {total: Dec, ...r}` |
| `amount` | `({no total, ...r}, Dec) -> Dec` |

The result of `priced` excludes `total` from the same `r` through field uniqueness. No such occurrence remains in the result of `amount`. Omitting `no total` there would admit a duplicate. Determine redundancy after settling local variables and retaining the interface's requirements. A visible occurrence in a callback type or whole-product requirement counts. A field hidden inside an opaque result supplies no such information.

In a [recursive component](foundations.md#shared-names-and-requirements-in-recursive-functions), propagate exclusions through all uses of the same remainder. Check visibility separately for each entry point. Include every otherwise invisible exclusion in its inferred signature. A fully written signature must state each such exclusion explicitly.

```hexagon
fun<...r>
    invoice(x: Option({invoice: Int, no receipt, ...r}), n: Int): Bool =
        if n == 0 then True else receipt(None, n - 1)
    receipt(x: Option({receipt: Int, no invoice, ...r}), n: Int): Bool =
        if n == 0 then True else invoice(None, n - 1)
```

The shared `r` must exclude both `invoice` and `receipt`, even when the recursive calls pass `None`. Each parameter implies one exclusion by field uniqueness and must state the other. Omitting `no receipt` would allow a caller of `invoice` to supply a remainder containing `receipt`, making the sibling's record type invalid.

## Field selection

For `p.name`, evaluate `p` once and return the value of its `name` field. The field's type is the selection's type. Selection requires that the field exist and be accessible.

Resolve the receiver using the independent type information available to [the definition that owns the decision](foundations.md#which-definition-settles-a-type). A selection on an unsettled receiver records a requirement for that field. It does not immediately decide between a nominal and a structural receiver.

Before structural fallback, equate the result types of selections of the same field on the same instantiated receiver type. Repeat as equations identify further receivers. When a selection waits on a shared receiver, its field type stays shared with that receiver, even if it occurs only in a result position. Two independent instantiations of a polymorphic receiver can have different field types.

1. If the receiver is nominal, use its declaration with the actual type arguments. Reject a missing or inaccessible field.
2. If the receiver is structural, impose the field requirement on its structural type. A closed type missing the field is an error.
3. If ordinary type equations leave the receiver undetermined, infer a structural record with the required fields and a fresh remainder. Never search nominal declarations by field name.

Apply this decision consistently to all selections and type-preserving edits of a shared receiver. A known non-record receiver is an error. These rules concern field selection. The [method rule](methods.md#establishing-the-receiver) governs method calls.

```hexagon
record Customer = {name: String, age: Int}
let greet(c: Customer) = c.name
let before(p) = (p.name, greet(p))
let after(p) = (greet(p), p.name)
let nameOf(p) = p.name
```

Both `before` and `after` require a `Customer`. The call to `greet` establishes the receiver type in either order. The separate definition of `nameOf` has type `({name: a, ...r}) -> a`. A later call cannot reinterpret it as a nominal field selection.

With the same `Customer` and `greet`, consider the following definitions.

```hexagon
let describe(p) = (p.owner.name, greet(p.owner))

let both(p) =
    let read() = p.name
    (greet(p), read())

let independent(p) =
    let read(x) = x.name
    (greet(p), read(p))
```

In `describe`, both reads of `owner` have type `Customer`, in either order. The type of `p` is `{owner: Customer, ...r}`. In `both`, the helper captures `p`, so the selection waits for the equations of `both` and uses the nominal field. Reject `independent`. Its helper must settle its own parameter `x` before the call, giving it a structural record type.

Given `let p = {apply = x => x}`, the two selections in `let (f, g) = (p.apply, p.apply)` instantiate `p` independently. The expression `(f(True), g("Ada"))` is valid.

### Inline and stored functions

With the same `Customer` declaration, both functions below return a `String`.

```hexagon
let apply(f, x) = f(x)
let id(x) = x

let inlineName(c: Customer) = apply(p => p.name, c)

let storedName(c: Customer) =
    let get = id(p => p.name)
    get(c)
```

In `inlineName`, the signature of `apply` equates the lambda parameter type with the type of `c` before fallback. In `storedName`, the call to `id` makes `get` a computed binding. Its receiver type occurs in a function argument position and stays monomorphic. The call `get(c)` therefore establishes `Customer` for the one shared selection and `String` for its result. A second call requiring a structural receiver would conflict.

Replacing the binding with `let get = p => p.name` makes it a finished function. Its independent parameter must admit a field interpretation before generalisation. Structural fallback applies, so the later call with a `Customer` fails.

## Record patterns

A structural record pattern requires the named fields and allows other fields. It does not bind the unmentioned fields. Match the subpatterns in the order written in the pattern, each against the field with the corresponding name. Stop at the first failure. A bare name binds that field under its own name. Duplicate field names are an error.

```hexagon
let {name, age = years} = {age = 42, name = "Gary", paid = True}
```

This binds `name` to `"Gary"` and `years` to the value of `age`. The field `paid` has already been evaluated. A pattern `{}` requires a structural record and selects no fields. A type annotation `{}` instead requires the empty structural record. Use a nominal constructor pattern to destructure a nominal record.

## Record edits

Each expression below edits one field. The receiver is an expression. The field name is written directly. Its presence or absence is checked statically. The [common edit rules](products.md#construction-and-edits) determine evaluation and preserve all other fields.

| Expression | Receiver requirement | Result type |
| --- | --- | --- |
| `{row add total = x}` | `{no total, ...r}` | `{total: b, ...r}` |
| `{row set total = x}` | `{total: a, ...r}` | `{total: a, ...r}` |
| `{row replace total = x}` | `{total: a, ...r}` | `{total: b, ...r}` |
| `{row remove total}` | `{total: a, ...r}` | `{...r}` |

In the table `a` is the existing field type and `b` is the type of the new value. For `set`, check `x` against `a`. The selected operation determines the rule. A failed `add` cannot become a `set`, and a failed `set` cannot become a `replace`.

For a receiver with `total: Dec` and an argument `n: Int`, `{row set total = n}` retains `Dec` and stores the integer with zero decimal places. The expression `{row replace total = n}` produces `total: Int`. With `total: Nat`, the same `set` fails. The type `Int` gives no assurance that `n` is nonnegative.

Removing the only field produces `{}`. Removing a field and adding it again permits a different type. Adding distinct fields on two branches to the same receiver cannot produce equal shapes. Both fields must initially be absent.

```hexagon
let extendKey(row, id) =
    {row replace key = (row.key, id)}
```

The inferred type is `({key: k, ...r}, a) -> {key: (k, a), ...r}`. Every other column keeps its type and its value. Using `set` here would require `k` to equal `(k, a)`. Reject this infinite type.

## Nominal records

A `record` declaration introduces a type and a constructor. The constructor takes one structural record with exactly the declared fields at the specified types. Apply the [nominal component rule](implied-types.md#aliases-and-nominal-data) to every field at declaration, including through aliases. In a parameterised declaration, instantiate the field types with the same type arguments throughout. A constructor pattern matches the declared type and exposes that structural record to its subpattern, subject to the declaration's visibility.

```hexagon
type CustomerRow = {name: String, age: Int}
record Customer = {name: String, age: Int}

let row: CustomerRow = {age = 42, name = "Gary"}
let customer = Customer(row)
let Customer({name}) = customer
let report = {name = customer.name, age = customer.age}
```

The types of `row` and `report` are structural. The type of `customer` is `Customer`. A type annotation alone cannot construct a nominal record. Reject `let c: Customer = {name = "Gary", age = 42}`. Passing `customer` directly to a parameter requiring a structural row also fails.

A nominal `set` is permitted exactly where the program may read all fields and directly reconstruct that record. Check the replacement against the existing field type and preserve the complete nominal type, including its type arguments. Permission to read a single field does not grant reconstruction. For example, a module can expose an invoice amount while keeping its revision private and providing a function to revise both together.

The operations `add`, `remove` and `replace` require structural receivers, even when the proposed replacement happens to have the old type. To edit a report structurally, construct it explicitly from accessible fields as above. Nominal types follow the [opt-in rules for derived operations](products.md#derived-operations).

```hexagon
record Reading derives (Eq, Ord, Show) = {zone: Int, code: Int}
let reading = Reading({code = 7, zone = 2})
let changed = {reading set code = 8}
```

Both values have type `Reading`. The constructor evaluates `code` first in this literal. The derived operations visit `zone` first. Thus `show(changed)` returns `"{zone = 2, code = 8}"`.
