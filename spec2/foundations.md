# Language foundations

Hexagon is a pure, strict ML dialect with first-class functions, algebraic data types and Hindley–Milner type inference extended with constraints and effects.

## Programs and interfaces

Functions are values. They can be passed as arguments, stored in data and returned as results. A function has a definite number of parameters.

An expression that completes normally produces a value. A binding associates a name with a value. A block evaluates its items in order and its final expression supplies the result. Recursive functions use an explicit `fun` declaration.

Tuples and records combine values. A union describes alternatives, each with its own constructor and possible contents. Pattern matching selects an alternative and binds its contents. A module can expose a type and its operations while keeping its representation private.

A function's interface specifies its argument and result types, the constraints on its type parameters and the effects of invoking it. A requirement to write an exported interface is independent of what the compiler can infer.

## Purity

Purity is a property of the program with `debug` bodies erased. A pure computation depends only on its inputs, including immutable captured values. Its only observable contribution to the program is its outcome.

Local mutation and loops are permitted in pure computations. The type system tracks interaction with the outside world and expected failure independently. A pure computation can raise an expected exception, fault or run forever.

[Values, evaluation and purity](values.md) defines the evaluation order and the observations an implementation must preserve.

## Inference

Inference must terminate. Fix the typing environment and the definition as written, including its annotations. If the typing rules admit the definition, the compiler must infer a principal type scheme. Otherwise it must reject the definition.

The scheme must itself be valid. Every other admissible typing of that definition must be an instance of the scheme, subject to its constraints and effect requirements. Instantiation leaves variables fixed by the surrounding environment unchanged. Conversions at a use of the definition are separate from instantiation.

At a binding, apply the following decisions in order.

1. Infer the relationships between types and the requirements on them.
2. Generalise eligible variables, keeping the requirements that belong to the interface.
3. Apply the specified defaults to eligible ambiguities that remain local.
4. Reject any remaining ambiguity that requires a choice.

Each use of a generalised binding may instantiate its quantified variables afresh. A local `var` has one type throughout its lifetime.

### Annotations and widening

An annotation may document an inferred type, restrict an interface, resolve an ambiguity or establish a type at which a widening rule applies. Generalisation of eligible variables requires no annotation.

When the argument and parameter types of an ordinary call are both unconstrained inference variables, unify them. The compiler must not assume a widening between them on the strength of a possible future instantiation. Independently established source and destination types may admit a conversion. Adding an annotation that establishes such a conversion can therefore change the principal scheme.

An existing callback must match the required parameter and result types after instantiation. Scalar widening does not implicitly wrap the callback to convert its arguments or result.

For example, the following definition has type `(a -> a, a) -> a`.

```hexagon
let twice(f, x) = f(f(x))
```

The unmarked calls require a pure callback with no expected failure. Both calls use the same callback type. The inner result and the outer parameter unify, so the callback's input and output have the same type. Passing an existing `Int -> Nat` function as `f` fails this requirement.

With parameter declarations `f: Int -> Nat` and `x: Int`, the same body has a different typing. The inner call returns a `Nat` that widens to `Int` at the outer call. The outer call returns a `Nat`. The declared version has type `(Int -> Nat, Int) -> Nat`. No single choice of `a` in the original scheme gives this type.

## Constraints and laws

A constraint describes a capability and the laws an implementation must honour. A function can use the capability without knowing the representation of the type that provides it.

```hexagon
let double(x) = x + x
```

Hexagon infers a single type for the argument and result of `double`, with the constraint `Summable`. This constraint supplies addition and zero. The function needs neither multiplication nor division. It can double an integer or a quantity whose type honours `Summable`.

Constraint resolution must be coherent. With declarations, explicit derivation choices and member overrides fixed, all valid resolutions of the same requirement must give observably equivalent behaviour.

Declaring a constraint instance commits its author to the laws of the constraint. The declaration alone supplies no proof of those laws.

**Algebraic equality alone never authorises a compiler rewrite.** A law establishes equality under the algebra's equality relation. A transformation must also preserve [observable behaviour](values.md#observable-behaviour), including any distinctions the equality relation ignores.

### Operations on complete products

For fixed inputs and a fixed complete product type, learning more about the product's shape must preserve the observable behaviour of every operation on the whole product. Selecting a record field or tuple position establishes that the component exists. A constraint on the whole product still applies to its complete type, including components the function never selects.

```hexagon
let check(p, q) = (p.name, p == q, same(p, q))

let a = { name = "Ada", balance = 5.0 }
let b = { name = "Ada", balance = 5.00 }
let c = { name = "Ada", balance = 6.0 }
```

Both comparisons must account for `balance`. The call `check(a, b)` returns `("Ada", True, False)` because [decimal equality and sameness](fundamental-types.md#decimals) differ on retained places. The call `check(a, c)` returns `("Ada", False, False)`. Removing `p.name` from the result must leave both comparison results unchanged.

## One interpretation

Hexagon permits specified implicit conversions, including exact widening under Friendly Algebras. A programmer can add an integer to a decimal without writing a conversion. No such rule silently approximates the integer as a `Float`.

For a method call, the receiver determines which operation the name denotes. The operation's signature establishes relationships between types. The resulting types determine which implementation executes.

The compiler may solve the resulting requirements in several steps. If a requirement fails, it cannot go back and reinterpret the source to make a different operation fit.

Once the inputs and ordinary type arguments of a call are fixed, widening its result must preserve the computation that produced it. For example, using the result of an integer calculation as a decimal leaves the calculation itself in integer arithmetic.

## Portability

A portable program has the same meaning on every target. For the same inputs and responses from the outside world, each implementation must preserve the [observable behaviour](values.md#observable-behaviour) specified for the selected execution mode. [Development diagnostics](values.md#debugging) may include implementation-dependent information.

Platform libraries describe interactions with the outside world. Foreign interfaces describe how values and operations cross that boundary. The representation chosen by a backend gives portable code no additional operations or guarantees.
