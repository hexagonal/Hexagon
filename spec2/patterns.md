# Patterns

A pattern describes a test of a value at a **subject position** and the names bound on success. A position can be the root of a match, a component of a product, the payload of a case or a result of a view. The rules apply recursively. A mismatch rejects a pattern. A fault or divergence during a test has its ordinary outcome.

## Forms and bindings

| Pattern | Requirement and bindings |
| --- | --- |
| `_` | Accept any value and bind nothing. |
| `x` | Bind the value to a fresh local name. A binder never tests a previous value of that name. |
| `(p)` | Apply `p`. |
| `(p: T)` | Require the type at this position to be `T` and apply `p`. |
| `p as x` | On success also bind the original value at this position to `x`. |
| `"yes"` | Require `String` and compare the string value. |
| `()`, `(p,)`, `(p, q)` | Require a tuple of exactly the written arity and match its components. |
| `{name, age = years}` | Require those fields on a structural record. Bind `name` and `years`. |
| `[first, ...middle, last]` | Require a vector with at least two elements and bind the intervening vector to `middle`. |

A type annotation performs no conversion. In particular it cannot widen a payload before binding it. Grouping and annotations introduce no runtime tests. Bind each name at most once along any route through the pattern.

In order from weakest to strongest, the pattern operators are `as`, `|` and `//`. Other structural forms bind more tightly. Thus `Left(x) | Right(x) as whole` binds `whole` on either success. Use grouping to place an alias on a component.

Match [tuple positions](tuples.md#selection-and-patterns) and [record fields](records.md#record-patterns) in written order. A record pattern permits other fields. A tuple pattern has no remainder. In `Customer({name})` the nominal record constructor exposes its structural row to the inner pattern, subject to visibility.

A vector pattern without a rest requires exactly the written length. At most one `...` or `...name` can appear, at any position. Require enough elements for the explicit prefix and suffix together. Align these with the two ends. A named rest binds the intervening vector, possibly empty, of the same element type. Test length before matching the explicit elements in written order. Stop at the first mismatch in every product or vector.

## Constructor patterns

A visible constructor tests for its own case. Write a nullary case by name. For a case with slots, account for every slot once, using a positional prefix and then any remaining [labels](sums.md#constructor-calls) in any order. An unlabelled constructor takes only positional patterns. A wildcard ignores one slot.

```hexagon
match payment with
    Cash => 0
    Transfer(account = _, cents = n) => n
    Refund(_) => 0
```

Test the case first. On success test the selected slots in the order written in the pattern. Stop at the first mismatch. In `Rect({width})` one slot supplies a record. In `Rect(width = w, height = _)` two slots are tested. The latter requires the labels on the constructor.

[Exception constructors and kind patterns](exceptions.md#stored-exceptions) also work at nested positions. Only the outer alternatives of a handler have a separate admission rule.

## Numeric literal patterns

Interpret a literal at the type of its position. At each reached test interpret the numeral afresh and compare using `Eq` with the original subject on the left. Repeated tests can repeat development diagnostics. Identifying repeated tests for coverage does not share their execution. A test cannot widen the subject. Retain the original value in any binding, including its decimal places or the sign of a floating zero. Preserve faults and divergence in interpretation and comparison.

| Pattern | Requirement | Concrete choice in the absence of other demands |
| --- | --- | --- |
| `0`, `8` | `Semiring` and `Eq` | `Nat` |
| `-8`, `-0` | Also `Negatable` | `Int` |
| `0.50` | Exact decimal, or its exact rational value at an independently established `Rat` | `Dec` |
| `0.50f` | `Float` only | `Float` |

Collect the requirements for each position independently of arm order. Apply [ordinary inference](foundations.md#inference), including generalisation before defaulting. A function testing its otherwise unrestricted parameter against `0` and `_` retains both `Semiring` and `Eq`. A leading minus on a whole numeral applies negation even to zero. Reject `-0` at `Nat` and suggest `0`. A fraction pattern can independently establish `Rat`. No unsuffixed numeric pattern accepts `Float`.

Use numeric equality for [shadowing](pattern-matching.md#coverage-and-shadowing) at known built-in types. At `Dec`, `1` and `1.00` coincide. At `Rat`, treat `0.5` as the pair `1//2` and `1` as `1//1`. At `Float` compare the rounded binary64 values, including equality of the two zeros.

For an abstract or user-defined algebra, identify a repeated test at the same position by its numeral, any negation and the resolved operations. Track its normal answer consistently. Never run user code to decide overlap. A finite list of such tests cannot establish exhaustiveness. Distinct numerals can coincide at an instantiation. In arithmetic modulo seven, a test of `1` before `8` wins on their common value. Specialisation cannot invalidate the definition or reorder its tests.

## Fraction patterns

```hexagon
let n//d = 2//6
```

The expression [constructs a rational](fundamental-types.md#rationals). The pattern requires `Rat` and tests its canonical `Int` numerator followed by its positive `Nat` denominator. Here `n` is `1` and `d` is `3`. Rebuilding `n//d` restores the rational. An unrestricted pair of component patterns covers every rational.

Reject a nonpositive literal denominator. When both components are literals, require the absolute numerator and denominator to be coprime. Reject the pattern `2//6` and suggest `1//3`. Never silently reduce a pattern. These are errors even where the subject type makes the enclosing case impossible.

## Alternatives

In `p | q` try `p` first and use `q` only on mismatch. A successful alternative commits locally. See [ordered matching](pattern-matching.md#execution) for later tests and guards.

Every alternative must bind the same names, each exactly once on each written route, including impossible routes. Match occurrences by name regardless of position. Unify the types supplied for each name. Check a shared guard and body once under the resulting bindings. No implicit widening occurs at a shared binding.

```hexagon
union Entry = Deposit(Nat) | Adjustment(Int)

pattern int(value: Int): Nat
    view(n) = Int.fromNat(n)

let amount(entry: Entry) =
    match entry with
        Deposit((n)int) | Adjustment(n) => n
```

The view explicitly supplies an `Int`. With `Deposit(n) | Adjustment(n)` the two occurrences of `n` would require `Nat` and `Int` to unify. Report the name, both positions and their types. Explain that a declared pattern can supply a common type. Never infer or recommend a particular conversion from its signature.

Suggest separate arms only for an unguarded outer choice. Even there, [separate bodies](pattern-matching.md#one-result-type) can select different operations. Splitting a guarded choice can retry after a false guard. Splitting a nested choice can reopen a successful alternative after another component mismatches.

## Declared patterns

A module can publish several named observations of one type, including an opaque type. Each declaration supplies one `view` and optionally one `build`. Select the declaration by its written name. No view has priority.

```hexagon
export pattern clock(hours: Nat, minutes: Nat): Time
    view(t) = (hours(t), minutes(t))
    build = create

let (h, m)clock = time
let halfPastNine = (9, 30)clock
```

A pattern declaration is a module item. Its name begins like a value name and belongs to the pattern namespace. A written head gives a nonempty list of named component types and the subject type after `:`. The types introduce their variables in one scope as in an [ordinary function signature](foundations.md#written-requirements). A pattern takes no angle-bracket list. The written component list fixes the arity. Component names document positions and introduce no bindings. Check both members against the same head. Its type parameters are rigid in both bodies. Each member supplies a definition with plain parameter names or delegates to a named function. Reject repeated or unknown members.

| Components | `view` | `build` |
| --- | --- | --- |
| One of type `T` | `S -> T` | `T -> S` |
| Two of types `T` and `U` | `S -> (T, U)` | `(T, U) -> S` with two parameters |

For more components the view returns the corresponding tuple and the builder takes one argument per component. Both suffix arguments and subpatterns are positional. Reject `(hours = 9, minutes = 30)clock`.

An exported pattern requires a written head. A pattern used in its own `view` or `build` also requires a written head. In both cases the list is known before checking either body.

### Inferring a private head

A private pattern may give just its name and infer its members together. The declaration owns one generalisation boundary for both members.

1. Equate the view input and the builder result, if present. A builder with two or more parameters requires the view result to be the tuple of those parameter types. A unary builder equates its parameter with the whole view result. Solve the declaration's equations and ordinary choices together without consulting later uses.
2. Read the resulting list once at this boundary. A known tuple of arity at least two supplies that many components. Other results, including `Unit`, a one-tuple and a generalised type variable, supply one. Require a written head if a remaining tuple shape obligation or a result variable shared with the enclosing module leaves the count unsettled. Require the builder to have the resulting arity.
3. Store the component list in the pattern interface. Instantiation, aliasing, matching and coverage preserve its length. Never split a component again when its type becomes a tuple.

```hexagon
pattern both
    view(p) = p
    build(x, y) = (x, y)

pattern whole
    view(x) = x
```

In `both` the builder fixes the subject as a pair, so the view supplies two components. The generalised identity view `whole` always supplies one. On a pair, use `(pair)whole` or `((x, y))whole`. To expose a known pair as one component, write the head explicitly, as in `pattern contents(pair: (Int, String)): Box`.

A pattern's quantified variables carry no constraint requirements. Reject any such residual requirement, written or inferred. Operations with evidence settled in the declaration are permitted. For example, `view(x: Int) = x == 0` can use integer operations. An inferred `view(x) = x == 0` with no other information would require `Semiring` and `Eq` on its parameter. Reject the declaration instead of defaulting the parameter to `Nat`.

### Matching and construction

Both members require the pure arrow `->`. They may fault or diverge. In a pattern, `(p, q)clock` demands the view and then matches its components in written order. Even `(_, _)clock` demands it. In an expression, the suffix requires a builder. Evaluate the arguments as usual, including their effects, then invoke the builder. The suffix accepts no effect or failure-handling mark. Calling a function returned by construction is a separate call.

Whenever a view returns components, its builder, if present, must return normally on them and restore the same abstract value. The author must guarantee [substitutability](values.md#substitution) even if the type has no `Same` instance. Equality under `==` alone is insufficient. Construction can canonicalise other inputs. A builder confers no extra coverage information.

### Classifications

A function returning an ordinary union can classify an opaque value.

```hexagon
union Contact = ByEmail(String) | ByPhone(String)

let classify(customer: Customer) =
    if prefersEmail(customer) then
        ByEmail(email(customer))
    else
        ByPhone(phone(customer))

pattern preferred(contact: Contact): Customer
    view = classify
```

Match `classify(customer)` directly for a single classification. The suffix permits nesting and [first demand](pattern-matching.md#execution).

```hexagon
match customerOption with
    None => "missing"
    Some((ByEmail(e))preferred) => e
    Some((ByPhone(p))preferred) => p
```

These two cases share one observation. The union returned by a view follows the ordinary coverage rules. Distinct public observations together may reveal information that no single observation reveals. The declaring module must account for their combined effect on abstraction.

### Names and visibility

Use a bare suffix in both directions. A local declaration or explicit pattern alias takes precedence over imports. Duplicate local pattern names are errors. An explicit module import contributes its exported patterns. Multiple paths to the same declaration count once. Reject a collision of distinct imported declarations at use. Resolve a clash with an explicit alias such as `pattern batchFront = Batch.front`. Aliasing preserves declaration identity for both sharing and coverage.

In pattern position also consider the exported pattern of that name in the established nominal subject's defining module. Reject a collision with a different imported declaration. A local declaration or explicit alias settles the name even on an abstract subject. If an imported name needs a collision check and the defining module cannot be settled, require an alias. A structural type has no defining module. Construction requires the name in scope. Never infer an owner by searching modules or instances.

When a case needs a missing suffix, suggest accessible views with the appropriate case result while retaining the written subpatterns. For example, suggest `(More(x, rest))front` and `(More(x, rest))back` for a queue. Never insert a suffix implicitly, even with a single candidate.

## Binding positions

Each immutable `let` pattern, parameter and loop head must [cover its subject](pattern-matching.md#coverage-and-shadowing) as one unguarded arm. Alternatives are allowed. Irrefutability guarantees that a normally returned result cannot be rejected. It guarantees neither termination nor freedom from faults. A `var` binds one name.

* **Immutable bindings.** Evaluate the right-hand side once and perform all reached tests even if their bindings go unused. `let _ = e` discards a value. `ignore(e)` remains available. An expression statement still requires `Unit`.
* **Parameters.** Check coverage independently for each parameter. A parameter of type `Never` cannot excuse an incomplete pattern on another parameter. A single impossible tuple parameter follows the product rule. Bind each name once across the header. On invocation evaluate arguments in [call order](values.md#evaluation), put the values in slots, then run parameter patterns in declaration order before the body. This applies to named functions, lambdas and constraint member implementations. Parameter bindings are monomorphic in the body.
* **Loops.** Use the item type supplied by `Iterable`. Bind each yielded item afresh before the body. Captures retain that iteration's values. Bindings are monomorphic. A loop never implicitly skips a mismatching item. Use an explicit match or filter.

### Generalisation of a binding

After unifying the pattern, apply [generalisation](foundations.md#generalisation-and-sharing) once per variable across the entire immutable binding. Preserve finished components and existing sharing. For each computation inspect its full result, including the full result of every declared view on every route, even if discarded. Include its retained append types. Evidence needed to perform the binding stays shared across uses. Project eligible variables to the names they reach.

For constrained generalisation, a name denotes the entire function when only grouping, annotations or `as` separate it from the pattern root. Both names in `let (f as g) = x => x == x` qualify. A name inside a product, constructor or view does not.
