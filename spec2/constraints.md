# Constraints

A constraint states a requirement on one type, its **subject**. An instance establishes that a particular subject honours the constraint. It supplies the declared operations and implied types and commits the author to the [laws of the constraint](foundations.md#constraints-and-laws).

```hexagon
constraint Sink<s> =
    accept(out: s, token: Token) -> s

constraint Write<a> =
    write<s: Sink>(value: a, out: s) -> s
```

Assume a type `Token` for the pieces of a document. In `write(invoice, counter)`, the type of the invoice selects the writer. The type of the counter selects how to accept a token. The same invoice writer can emit the same tokens into a text destination.

## Declarations

Write `constraint`, an uppercase constraint name and a single type variable in angle brackets. The variable binds the subject throughout the declaration. It must stand for a complete type. A function, a complete product with a remainder and a fully applied nominal type are complete types. A remainder alone and a constructor awaiting a type argument are not. There is no second subject on which to dispatch.

A subject binder may specify [bases](#bases). To declare members, follow the head with `=` and a nonempty indented list. Each entry is either a function header with an optional default body or an [implied type declaration](implied-types.md). Omit the equals sign and list for a [marker](#markers). A constraint declaration is at module scope. Prefix it with `export` to make the constraint and its members public.

Resolve constraint names by declaration identity. Constraint names have their own namespace. A function member introduces a term in the declaring module. Apply ordinary module-level checks for duplicate term names. Reject repeated member names in the same declaration. A type member belongs to its constraint. Two constraints may each declare a type member called `Item`.

Resolve constraint names in headers across the module before checking the bodies. All members of the same declaration are in scope in its defaults, including members written later. A reference from a body to a term of another declaration still observes ordinary declaration order.

## Bases

```hexagon
constraint Listed<a: Show> =
    title(x: a) -> String = show(x)
    summary(x: a) -> String = "[" ++ title(x) ++ "]"
```

Here `Show` is a base of `Listed`. Write several direct bases as in `constraint Printable<a: (Ord, Show)>`. Every base applies to the same subject. Reject cycles of base requirements, including direct self-reference.

A requirement for a constraint entails every transitive base requirement on its subject. Use the [same instance](instances.md#coherence) through all paths. If two bases both require `Eq`, they share one `Eq` implementation and one declaration of each of its members. Distinct declarations remain distinct even when their names and types coincide.

An instance must establish its bases independently under its own premises. It cannot supply new implementations of inherited members inside the child instance. Establishing all bases does not establish the child. For example, `show(x)` alone cannot infer `Listed`.

### Markers

```hexagon
constraint Key<a: Ord>
constraint Audited<a>
```

A marker declares no members of its own. It can have any number of bases, including zero. The same ownership, availability and coherence rules apply as for other constraints. A type honours a marker only through an instance or a rule explicitly supplying it. The marker can carry an additional promise even when all operational evidence comes from its bases.

Forward an unsatisfied marker requirement through a helper just as for an operation. Preserve it during [generalisation and local defaulting](foundations.md#determination-and-local-defaults). A memberless declaration passes the test on its own members vacuously. Check its bases and require the actual default type to honour the marker. First reduce a conditional instance on an established wrapper to the requirements of that instance.

To require two existing capabilities, write `<a: (Ord, Show)>`. This imposes no additional promise or instance. Hexagon has no constraint abbreviation declaration.

## Function members

A function header gives a term name, an optional list of requirements, a parenthesised list of typed parameters, an effect arrow and a result type. Write all parameter types and the result type. Use the [ordinary arity and parameter rules](functions.md#definitions-and-lambdas). A header without a body requires an implementation. A header followed by `=` and an expression supplies a [default](instances.md#defaults-and-overrides).

The function type is the contract for one invocation. It includes the parameter order, result and [effect contract](effect-contracts.md#arrow-forms), including any dependence on callbacks. An implementation may choose different parameter names. Parameter names do not label arguments.

### Determining the subject

Check each member in the declaration, before considering possible instances. The types of its parameters and result **together** must determine the subject and every independent type variable and remainder of the member.

1. Expand transparent aliases. Check projection obligations and reduce [independently known implied types](implied-types.md#reducing-a-projection).
2. Count the variables exposed by the resulting function type. Descend into arguments of rigid nominal constructors, function parameters and results, tuple positions and record fields. Include a named remainder at its legal prefix or field set. Equality of the complete products then determines the remainders.
3. Stop at an unresolved projection. The owner cannot be recovered from the answer. A variable erased by reduction contributes no occurrence. A requirement, a default body or the current set of instances cannot supply a missing occurrence.

| Member in a constraint on `a` | Result |
| --- | --- |
| `table() -> Table(a)` | Accept. The result determines `a` even if the table stores no value of type `a`. |
| `apply(f: a -> Bool) -> Bool` | Accept. The callback type determines `a`. |
| `title() -> String` | Reject. The subject is absent. |
| `count(x: Item(a)) -> Nat` with only an `Iterable` base | Reject. The same item can belong to different collections. |
| `count(x: Item(Vector(a))) -> Nat` | Accept when the vector instance reduces the item to `a`. |
| `count(x: Item(Readings(a))) -> Nat` | Reject when every such collection has item `Int`. |

An aggregate may declare `type State`. If two aggregates have the same state type, `merge(x: State, y: State) -> State` cannot select the aggregate. Write `merge(g: g, x: State, y: State) -> State` for a constraint on `g`.

Determination by a type is distinct from the [input test for defaulting](foundations.md#determination-and-local-defaults). A phantom type argument can determine a type without providing an input value of that type.

### Subject-first members

A member is **subject-first** exactly when its first parameter type, after the same expansion and reduction in the declaration, is the subject variable itself. A zero-parameter member cannot qualify. Record this property once. It determines eligibility for [method lookup](methods.md#selecting-the-operation).

For example, `describe(part: Item(a), owner: a) -> String` determines its subject through the second parameter. A particular instance with `Item(Path) = Path` cannot turn it into a subject-first member. Conversely an identity alias of the subject in first position preserves eligibility.

## Member requirements

Other free type variables and named remainders introduced by the member's function type belong to that member. Each invocation of its scheme instantiates them afresh. A shared monomorphic use of a function value follows the [ordinary sharing rules](foundations.md#generalisation-and-sharing).

Use the [written requirement list](foundations.md#written-requirements) immediately after the member name. Omission adds no requirements. Apply the same rules to complete products and to [projected subjects](implied-types.md#requirements-on-answers).

* Every variable and remainder of a member requirement must belong to that member. Establish this by binder identity after expanding aliases. Include owners of projections before reducing away any dependencies.
* A requirement on the enclosing subject belongs among the bases. Reject a mixture of the subject and member variables in a requirement. For example, in a constraint on `a`, reject `Item(Source(a, s)): Show` even if the item subsequently reduces to `s`. Parameter and result types may combine both kinds of names.
* Require the evidence at each use, including a reference to the member as a value. Preserve the obligation when a particular implementation ignores it. A member requirement supplies no premise for constructing the enclosing instance.
* A member can require its own constraint on a different, local variable. Members of `Write` and `Sink` can each require the other constraint on local variables. These edges do not participate in the base cycle test.

Check a default or implementation for arbitrary rigid choices of the member variables under exactly the declared assumptions and their implications. A local bound and its bases supply subject-first members for lookup. Check [implementation annotations](instances.md#naming-member-variables) against this same contract.

### A writer with two destinations

Assume the opening declarations, a union `Token` with cases `Name(String)` and `Count(Nat)`, and an `Invoice` with fields `ref: String` and `qty: Nat`. The module declaring `Write` can supply both instances below.

```hexagon
honor Write<Invoice> =
    write(value, out) =
        let next = accept(out, Name(value.ref))
        accept(next, Count(value.qty))

honor<a: Write> Write<Vector(a)> =
    write(values, out) =
        var state = out
        for value in values do
            state := write(value, state)
        state

let inspect<a: Write>(value: a): (Nat, String) =
    (write(value, emptyTally).tokens, write(value, emptyText).text)
```

Let `emptyTally` and `emptyText` be initial states of two types honouring `Sink`. The first counts each accepted token and the second appends its rendering. For a vector of three invoices the first result is six. Each call of `inspect` needs one writer. Its two uses of `write` choose different destinations. The vector writer forwards the destination evidence unchanged to each element writer.

### A numeric member

```hexagon
constraint Loan<l> =
    owed<n: Semiring>(loan: l, principal: n, rate: n) -> n

record TwoYears = {reference: String}

honor Loan<TwoYears> =
    owed(loan, principal, rate) =
        let factor = 1 + rate
        principal * factor * factor
```

Here the term is fixed at two years and the same rate applies each year. The caller can supply exact decimal amounts and rates or exact rational ones. The member requires one `Semiring` for the two inputs and the result. It makes no promise about differentiation. Apply the ordinary [arithmetic rules](callbacks.md#lower-bounds) at each use.

## Using a member

An accessible member is a function value. Resolve its declaration as for any other term, including ordinary module qualification. An instance binding implements that declaration. It introduces no competing overload. A member obtained by reference, passed as an argument or saved in a binding retains its contract and evidence obligations under ordinary instantiation and generalisation.

For a dot call first [select the operation](methods.md#selecting-the-operation). Use its signature to establish type relationships. The resulting subject determines the [implementation](instances.md#resolving-a-requirement). Neither arity, instance search nor a desired result can choose between competing declarations.

When combining requirements, keep the origin and dependencies of each occurrence. At each decision first select the occurrences eligible to influence it. Only then remove duplicates and requirements entailed through bases on the same established subject. Combine the remaining demands before computing [reception bounds](callbacks.md#lower-bounds) or an arithmetic minimum. Repeat this selection for each decision using the original occurrences.

For example, suppose ordinary code requires `Eq` on `a` and a [debug block](values.md#debugging) uses `Ord` on the same type. Although `Ord` entails `Eq`, removing the ordinary requirement and then discarding the debug requirement would incorrectly leave neither. First exclude the debug occurrence from production inference. Retain the ordinary `Eq` requirement.

Likewise a return that depends on resolving a [numeric receiver](methods.md#numeric-receivers) cannot remove an independent input bound. Once two variables are equated, combine eligible requirements on them. Keep requirements of independent variables separate.
