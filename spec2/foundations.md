# Language foundations

Hexagon is a pure, strict ML dialect with first-class functions, algebraic data types and Hindley–Milner type inference extended with constraints and effects.

## Programs and interfaces

[Functions](functions.md) are values. They can be passed as arguments, stored in data and returned as results. A function has a definite number of parameters.

An expression that completes normally produces a value. A binding associates a name with a value. A block evaluates its items in order and its final expression supplies the result. Recursive functions use an explicit `fun` declaration.

Tuples and records combine values. A union describes alternatives, each with its own constructor and possible contents. Pattern matching selects an alternative and binds its contents. A module can expose a type and its operations while keeping its representation private.

A function's interface specifies its argument and result types, the constraints on its type parameters and the effects of invoking it. A requirement to write an exported interface is independent of what the compiler can infer.

[Calls](calls.md) supply arguments by position. Parameter names and constructor slot names do not form part of a function type. A local name that coincides with the name of a different slot is legal in a call or pattern.

Hexagon has no warning tier. Optional editor hints have no language semantics.

## Purity

Purity is a property of the program with `debug` bodies erased. A pure computation depends only on its inputs, including immutable captured values. Its only observable contribution to the program is its outcome.

Local mutation and loops are permitted in pure computations. The type system tracks interaction with the outside world and expected failure independently. A pure computation can raise an expected exception, fault or run forever.

[Values, evaluation and purity](values.md) defines the evaluation order and the observations an implementation must preserve.

## Inference

Inference must terminate. Fix the typing environment and the definition as written, including its annotations. If the typing rules admit the definition, the compiler must infer a principal type scheme. Otherwise it must reject the definition.

The scheme must itself be valid. Every other admissible typing of that definition must be an instance of the scheme, subject to its constraints and effect requirements. Instantiation leaves variables fixed by the surrounding environment unchanged. Conversions at a use of the definition are separate from instantiation.

Apply the following decisions in order. A binding can finish generalisation while a shared type still awaits information from its enclosing definition.

1. Infer the relationships between types and the requirements on them.
2. Generalise eligible variables, keeping the requirements that belong to the interface.
3. Apply the specified defaults to eligible ambiguities that remain local.
4. Reject any remaining ambiguity that requires a choice.

Each use of a generalised binding may instantiate its quantified variables afresh. A local `var` has one type throughout its lifetime. The principal scheme is required for the completed definition with its surrounding environment fixed.

### Which definition settles a type

The **owner** of an open type decision is the innermost binding, mutually recursive component or module responsible for settling it under the rules below. For a field selection the deciding information is the receiver type. For an append it is the exact arity of either tuple.

Each `let` has a generalisation boundary, including a binding of a computed expression. Check the members of a [mutually recursive component](#shared-names-and-requirements-in-recursive-functions) at one boundary. A function expression introduces parameters but no additional generalisation boundary. In `let get = p => p.name`, the boundary is the binding of `get`. In `apply(p => p.name, c)`, solve the lambda together with the call. Local bindings inside a lambda still have their own boundaries.

At each binding, solve the available ordinary type equations and apply their solution to the enclosing environment. Include parameters, captured values and the monomorphic parts of earlier bindings. A variable in this solved environment, or [determined by it](#determination-and-local-defaults), stays shared with that environment. For example, if a fresh `a` becomes the payload of an enclosing parameter `p: Option(a)`, the local binding cannot generalise `a`. The direction in which an equation was solved has no significance.

Before generalisation, discharge field and arity requirements whose answers are established. Solve the equations they imply and repeat until no further progress is possible. Then determine which types must stay shared under the [eligibility rules](#generalisation-and-sharing). Include types determined by those shared types. Use only information already established at this boundary. A possible future equation through an [unresolved append](tuples.md#local-bindings-and-append) establishes no such dependency.

Choose each field interpretation, operation and implicit conversion once in the original body. Before generalising a variable, settle every choice that depends on it. An unresolved choice may pass to the enclosing definition only when **all** the information it needs stays shared, whether captured or kept monomorphic by this binding. Carry one obligation for all uses. For [a waiting method](methods.md#function-boundaries), verify that the wait itself costs no generality. Otherwise apply the required fallback here or reject if none is available. Solve any resulting equations before generalising. Later equations can invalidate a choice. They cannot change it.

Generalise the binding's eligible independent variables without consulting later uses. Keep one type in the containing definition for each ineligible variable shared by those uses. Include all ordinary uses of shared types before their owner applies a fallback or default or rejects an ambiguity. A [debug body](values.md#debugging) contributes no information. Repeat the ownership check at each enclosing boundary. The defining module must settle every remaining choice before export.

Check every definition, including unused local definitions. A caller cannot reopen a completed definition to supply a missing decision.

### Generalisation and sharing

Consider each type variable separately. A binding can generalise only variables local to its definition. A variable shared with an enclosing parameter belongs to that enclosing scope. Generalisation quantifies eligible independent variables of the binding's type. Variables determined by them follow the same instantiation. A requirement alone cannot introduce a parameter that the caller has no way to determine.

Use the following eligibility rules for immutable bindings. A literal constant, an immutable reference and a function definition are **finished values**. A module-qualified name such as `Vector.contains` is a reference to the named definition. Module qualification performs no field selection.

Apply the classification recursively. Use the [direct constructor rule](sums.md#constructor-calls) for constructor applications and the [binding rule](patterns.md#generalisation-of-a-binding) for patterns. A tuple, record literal, vector literal or data constructor is finished when all its components are finished. Selecting a stored [record field](records.md#field-selection) or a [tuple position](tuples.md#selection-and-patterns) is finished exactly when its receiver is finished. Grouping and type annotations preserve the classification.

Other expressions are **computed**. Reading a `var` and invoking an ordinary function are computed, even for a pure function returning an immutable value. In `make().identity` the call makes the selection computed. The classification never changes [evaluation](values.md#evaluation). Selecting one component still evaluates the whole receiver once.

| Variable | Finished value | Computed expression |
| --- | --- | --- |
| Unconstrained | Eligible | Eligible only if it occurs covariantly throughout the types inspected below |
| Constrained | Eligible only at a binding naming the entire function value | Ineligible |

For covariance, inspect the binding's result type beginning in a positive position. Tuple components, record fields and covariant type parameters preserve the position. A function argument or contravariant parameter reverses it. The result of a function preserves it. An invariant parameter transmits both signs. An unused parameter transmits neither. A variable passes this test if no negative occurrence reaches it in any inspected type. Apply the other eligibility tests independently.

Infer variance for a [recursive group](sums.md#recursive-declarations) together. Start every formal parameter with no signs. Inspect every slot in a positive position, using the signs currently known for parameters of the group. Add the signs that reach each formal until none change. Across an abstraction boundary use the published variance. Variance alone permits no widening.

When a computed binding [retains an append](tuples.md#local-bindings-and-append), apply the variance test to the binding's type and also to the input, new component and result types of every append it retains, as they are known at that point. Start each test in a positive position. Include any known prefix of the result. A variable that fails the test in any of these types stays shared. An unknown type is not shared merely because it is unknown. Every use keeps the retained relations.

For generalisation eligibility, establishing the tuple's length earlier can allow more uses of the binding and never fewer, provided the operations and type relationships are unchanged.

A variable is constrained if its instantiation must supply evidence for an outstanding requirement. Include inherited constraints and markers with no members. Inspect the requirements remaining after ordinary instance resolution, including those inside a requirement on a complete product.

For a constrained variable, the entire right-hand side must be a function definition or an immutable reference to a function, allowing grouping and type annotations. Selecting or destructuring a component cannot confer this eligibility, even when the component is itself a function. A reference or selection cannot generalise a variable already kept shared. Preserve the original obligations of every [retained append](tuples.md#local-bindings-and-append).

```hexagon
let alike = x => x == x
let ops = {alike = x => x == x}
let test = ops.alike
let contains = Vector.contains
```

`alike` and `contains` can each be used at distinct types with their own `Eq` instances. The field in this particular `ops` has one shared argument type. The selection `test` retains that same type. Using `ops.alike` at `Bool` and `test` at `String` is an error.

```hexagon
let settings = {limit = 10}
let ops = {identity = x => x, limit = settings.limit}
let f = ops.identity
let {identity = g} = ops
```

The neighbouring field `limit` has a finished initialiser. Replacing `settings.limit` with `10` leaves the record finished. In both versions the unconstrained argument type of `identity` generalises. Each of `f` and `g` can be called at both `String` and `Bool`.

Apply the [ownership rule](#which-definition-settles-a-type) using this classification. An independent choice in a finished function must be settled at its binding, even when the function occurs inside a literal.

```hexagon
record Customer = {name: String}

let nameOf(c: Customer, settings: {limit: Int}) =
    let ops = {read = p => p.name, limit = settings.limit}
    ops.read(c)
```

Reject `nameOf`. At the binding of `ops`, the independent receiver `p` requires structural fallback for `.name`. The later call supplies a nominal `Customer` and cannot change that choice. Replacing `settings.limit` with `10` gives the same rejection. Writing `read = (p: Customer) => p.name` establishes the nominal receiver in time.

An ineligible local variable has one solution shared by all its uses. Incorporate the requirements of those uses before applying a local default. Evaluate the binding once, including when distinct uses instantiate an eligible variable differently. A use in a `debug` block [cannot decide the enclosing type](values.md#debugging).

```hexagon
let make<a: Show>(n: Int): Option(a) = None

let run() =
    let start = make(1)
    start == Some("Ada")
```

This definition must type-check. The use fixes `start` at `Option(String)`. The result of `run()` is `False`. The constraint in the signature of `make` applies even though this body ignores it.

If the only use were `start == None`, the payload would occur in the local type of `start` but nowhere in the interface of `run`. Its remaining `Show` and `Eq` requirements permit the [local default](#determination-and-local-defaults) of `Unit`. Returning `start` itself would put the payload in the result type of `run` and preclude that default.

**Every variable in an exported type must be generalised, fixed or determined by the exported parameters.** Apply the same check to its requirements. Solve the defining module without consulting importers. Occurrence in the public type does not by itself make a variable eligible for generalisation. If an ineligible shared variable would escape, reject the export and require a type that settles it. For example, exporting the result of `make(1)` with its payload still unresolved is an error. `export let start: Option(String) = make(1)` fixes the payload.

### Determination and local defaults

Solve ordinary equalities and [reduce implied types](implied-types.md#reducing-a-projection) with known definitions. Start with the type information supplied by the environment and the binding's arguments and result. Follow declared dependencies forward until no further types are determined. For example, a collection type `c` determines its element type `Item(c)`. Knowing only `Item(c)` does not determine `c`. Both `String` and `Vector(Char)` have element type `Char`. Apply [sharing and publication](implied-types.md#sharing-and-publication) to the remaining links at each boundary.

Keep a determined variable even if its only remaining use is in a constraint. In particular, a caller can supply evidence for an element type determined by its collection. Applying a default must never decide the receiver of an unresolved implied type, a pending conversion or a [tuple arity required by append](tuples.md#append-and-inference). An unsolved relation must be discharged by its own typing rule or reported at the definition that owns it.

When an unresolved append prevents the compiler from determining the remaining requirements on a local variable, keep the variable shared and pass it, with its requirements, to the enclosing definition. Apply the ordinary defaulting rules there, after the append has settled and all uses of shared types have been considered. Repeat if necessary up to the definition that owns the tuple. That definition must settle the append or be rejected. See [defaults after append](tuples.md#defaults-after-append).

Apply the following rule only to a free variable that remains local after generalisation and all uses of shared bindings. Exclude variables in the owner's surrounding environment, parameter types, result types or exported interfaces and any variables determined by that information. [Arithmetic defaults](fundamental-types.md#arithmetic-requirements-and-whole-number-defaults) and effect inference have their own rules. This rule supplies neither numbers nor effects.

1. Resolve each requirement through the selected instances, including structural derivation, until the remaining requirements on the variable are known. Check every inherited member as well as every directly declared member. A missing instance for a known type is an error.
2. Every such member must require an actual value of the variable's type as an input. A direct parameter qualifies, as does a mandatory component reached through tuple positions or record fields. For a remainder, the input must contain every component the remainder supplies, under the same rule. An optional payload, a vector element or a value obtainable only by calling a function does not qualify. A memberless constraint passes this test if its bases pass.
3. Substitute the one default of the appropriate kind at every occurrence of the same local variable. Use `Unit` for an ordinary type, no additional fields for a record remainder and no additional positions for a tuple remainder. Preserve fixed components and satisfy all absence requirements.
4. Check the resulting requirements. If the test fails or the default lacks a required instance, reject the ambiguity at its owner. Do not search for another type. Retain each outstanding [whole-product requirement](products.md#requirements-on-complete-products) with the substitution applied.

| Remaining operation | Can it justify this default? |
| --- | --- |
| Comparing two values of `a` | Yes. The operation needs both values. |
| Displaying a value of `a` | Yes. It needs a value of `a`. |
| `label : Vector(a) -> String` | No. It can identify the type even on an empty vector. |
| `zero : () -> a` | No. It supplies a value without receiving one. |

Thus `None == None`, `[] == []` and `show([])` are admissible with the ordinary structural instances. For `Show(Box(a))`, an instance requiring `Show(a)` passes the member test. An instance requiring a constraint with the `label` member above fails it. The outer operation alone cannot decide eligibility.

Generic code can use its arguments and the operations supplied by its interface. It cannot inspect a hidden type argument or distinguish implementations by the identity or storage of their evidence. This restriction also applies to trusted operations, specialisation and program-visible diagnostic output. A default supplies no additional permission to skip evaluation.

### Annotations and widening

An annotation may document an inferred type, restrict an interface, resolve an ambiguity or establish a type at which a widening rule applies. Generalisation of eligible variables requires no annotation.

After [collecting independent information across calls](calls.md#inferring-a-call), unify an argument and parameter that both remain unconstrained inference variables. The compiler must not assume a widening between them on the strength of a possible future instantiation. Independently established source and destination types may admit a conversion. Adding an annotation that establishes such a conversion can therefore change the principal scheme.

An [existing callback](callbacks.md#signatures-and-bodies) must match the required parameter and result types after instantiation. Scalar widening does not implicitly wrap the callback to convert its arguments or result.

For example, the following definition has type `(a -> a, a) -> a`.

```hexagon
let twice(f, x) = f(f(x))
```

The unmarked calls require a pure callback with no expected failure. Both calls use the same callback type. The inner result and the outer parameter unify, so the callback's input and output have the same type. Passing an existing `Int -> Nat` function as `f` fails this requirement.

With parameter declarations `f: Int -> Nat` and `x: Int`, the same body has a different typing. The inner call returns a `Nat` that widens to `Int` at the outer call. The outer call returns a `Nat`. The declared version has type `(Int -> Nat, Int) -> Nat`. No single choice of `a` in the original scheme gives this type.

## Constraints and laws

A [constraint](constraints.md) describes a capability and the laws an implementation must honour. A function can use the capability without knowing the representation of the type that provides it.

```hexagon
let double(x) = x + x
```

Hexagon infers a single type for the argument and result of `double`, with the constraint `Summable`. This constraint supplies addition and zero. The function needs neither multiplication nor division. It can double an integer or a quantity whose type honours `Summable`.

[Instance resolution](instances.md#resolving-a-requirement) must be coherent. With declarations, derivation requests and member overrides fixed, all valid resolutions of the same requirement must give observably equivalent behaviour.

Declaring a constraint instance commits its author to the laws of the constraint. The declaration alone supplies no proof of those laws.

**Algebraic equality alone never authorises a compiler rewrite.** A law establishes equality under the algebra's equality relation. A transformation must also preserve [observable behaviour](values.md#observable-behaviour), including any distinctions the equality relation ignores.

### Written requirements

In a fully written ordinary function signature, the parameter and result types introduce the independent type variables and product remainders. Read them as one scope. A name already bound in the enclosing type environment keeps that meaning. Use a fresh name for an independent variable. Each name has one [kind](products.md#complete-types-and-remainders) throughout the signature. Field labels and value parameter names do not bind types.

Write the requirements immediately after the function name, inside one pair of angle brackets. Omit the brackets when there are no requirements. Separate entries by commas. Each entry has one of the following forms.

| Form | Meaning |
| --- | --- |
| `a: Eq` | Require equality on the type `a`. |
| `{...r}: (Eq, Show)` | Require both equality and display on the complete record. |
| `(a, ...r): Ord` | Require ordering on the complete nonempty tuple. |
| `Item(c): Show` | Require display on the item determined by `c`. |

The subject to the left of the colon is a type variable, a structural record type, a tuple type or an [implied type projection](implied-types.md#requirements-on-answers). A remainder by itself is not a type. The right side names one constraint or a parenthesised, comma-separated group of constraints on that subject. Each applies independently.

An entry can refer to names written later in the signature. It cannot introduce an independent name. Reject a bare entry such as `a` or `...r`, even if the signature uses that name. Remove the entry and retain the occurrences in the types. The order in which names first appear has no effect on instantiation.

For a projection determine its owner independently of its answer. For example, in `<c: Iterable, Item(c): Show>`, a parameter of type `c` supplies the owner. A parameter of type `Item(c)` alone cannot do so. Check the evidence for the owner even when reduction erases a parameter. For an ordinary nominal application, check or reduce the requirement through its instance. With a vector display instance requiring display of the element, write `a: Show` in place of the invalid entry `Vector(a): Show`.

```hexagon
let describe<a: Show>(x: a): String = show(x)
let alias<a: Show>: (a) -> String = describe
```

The second form has no parameter list on the binding. Its written function type supplies the names. The same rules apply to the requirement list on that binding, including the [restriction on generalising constrained variables](#generalisation-and-sharing).

Reject a written requirement whose subject contains no type variable or remainder. Check such a concrete obligation directly at its use. Also reject a requirement when ordinary instance resolution establishes that it is impossible for every permitted instantiation. In particular, a required structural component with no eligible instance cannot be rescued by other unknown components. This check does not require a general satisfiability test for user-defined constraints.

| Invalid entry | Reason |
| --- | --- |
| `{name: String}: Eq` | The subject is concrete. |
| `{run: a -> a, ...r}: Eq` | The function field prevents derived equality for every filling of `r`. |
| `{...s}: Eq` when only `r` is in scope | No part of the signature supplies `s`. |

Check the body against the written requirements. Each declared variable must remain valid for all instantiations admitted by the signature. A compiler printing a signature must choose names that preserve its bindings in the destination scope.

### Shared names and requirements in recursive functions

The head of a `fun` block can declare names shared by its members. Separate entries with commas inside one pair of angle brackets. Omit the brackets for an empty list.

| Head | Meaning |
| --- | --- |
| `fun<a>` | Share an ordinary type variable. |
| `fun<...r>` | Share a remainder. Its uses must agree on its kind. |
| `fun<{...r}: Eq>` | Share `r` and require equality on the complete record. |

A requirement in the head shares all the names in its subject. Every new name in the head must occur in a parameter or result type of at least one member. An enclosing name retains its binding. A name introduced by a member alone is local to that member, even when another member uses the same spelling. Only the block head admits bare declarations of shared names.

Group members by mutual reachability through references within the block. Check each such component as one definition, dependencies first. Within a component, every reference to a member uses its one monomorphic type until the component has been checked. Instantiate members of already generalised components in the ordinary way.

At least one member must determine **all** the names of each head requirement from its own parameter and result types together with the enclosing environment. Combining partial information from separate entry points is insufficient. The requirement applies to each member that determines all its names.

Check every member as an independent entry point. Include obligations needed by its body and those passed on through monomorphic calls, transitively. Discharge concrete obligations and use available enclosing evidence. Reject a member that needs a remaining requirement whose subject it cannot determine.

```hexagon
fun<{...r}: Eq>
    check(x: Option({...r}), n: Int): Bool =
        if n == 0 then x == None else retry(n - 1)
    retry(n: Int): Bool =
        check(None, n)
```

Reject this block. The parameter of `check` determines `r`. Its sibling `retry` needs the same evidence to call `check`, but neither its signature nor the argument `None` determines `r`. Passing `x` through both functions with the same written type permits both entry points to supply the evidence. Apply the same independent check to [record exclusions](records.md#absence).

### Operations on complete products

For fixed inputs and a fixed complete product type, learning more about the product's shape must preserve the observable behaviour of every operation on the whole product. Selecting a record field or tuple position establishes that the component exists. A constraint on the whole product still applies to its complete type, including components the function never selects.

```hexagon
let check(p, q) = (p.name, p == q, same(p, q))

let a = {name = "Ada", balance = 5.0}
let b = {name = "Ada", balance = 5.00}
let c = {name = "Ada", balance = 6.0}
```

Both comparisons must account for `balance`. The call `check(a, b)` returns `("Ada", True, False)` because [decimal equality and sameness](fundamental-types.md#decimals) differ on retained places. The call `check(a, c)` returns `("Ada", False, False)`. Removing `p.name` from the result must leave both comparison results unchanged.

## One interpretation

Hexagon permits specified implicit conversions, including exact widening under Friendly Algebras. A programmer can add an integer to a decimal without writing a conversion. No such rule silently approximates the integer as a `Float`.

For a [method call](methods.md), the receiver determines which operation the name denotes. The operation's signature establishes relationships between types. The resulting types determine which implementation executes.

The compiler may solve the resulting requirements in several steps. If a requirement fails, it cannot go back and reinterpret the source to make a different operation fit.

Once the inputs and ordinary type arguments of a call are fixed, widening its result must preserve the computation that produced it. For example, using the result of an integer calculation as a decimal leaves the calculation itself in integer arithmetic.

## Portability

A portable program has the same meaning on every target. For the same inputs and responses from the outside world, each implementation must preserve the [observable behaviour](values.md#observable-behaviour) specified for the selected execution mode. [Development diagnostics](values.md#debugging) may include implementation-dependent information.

Platform libraries describe interactions with the outside world. Foreign interfaces describe how values and operations cross that boundary. The representation chosen by a backend gives portable code no additional operations or guarantees.
