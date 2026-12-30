# Fundamental types

The fundamental types describe values that have the same meaning on every target. Their definitions say what a program can observe. A backend chooses how to store them subject to the guarantees below.

Every type in this chapter honours [`Eq` and `Same`](values.md#identity-equality-and-sharing). For two values of the same type, the following table specifies exactly when `same` returns `True`. Equality agrees with sameness except for `Dec` and `Float`.

| Type | Condition for sameness |
| --- | --- |
| `Bool` | Both values have the same constructor. |
| `Unit` | Always. Both values are `()`. |
| `Never` | There are no values to compare. |
| `Nat`, `Int`, `Rat` | Both values denote the same number. |
| `Dec` | Both the coefficient and the number of places agree. |
| `Float` | Both are NaNs, both are infinities of the same sign, or both are equal finite numbers with the same sign. Positive and negative zero are distinct. |
| `Char` | Both values denote the same Unicode scalar value. |
| `String` | Both contain the same sequence of Unicode scalar values. |

## Bool

`Bool` is a union with two constructors, `False` and `True`, in that order. They compare as `False < True`. A condition requires a `Bool`. A number or a collection needs an explicit test, such as `n != 0`.

`not` evaluates its operand once and reverses the Boolean value. Each binary logical operator evaluates its left operand exactly once. If that evaluation returns normally, the table determines whether to evaluate the right operand. Each required evaluation of `b` occurs exactly once.

| Expression | When is `b` evaluated? | Result if skipped |
| --- | --- | --- |
| `a and b` | When `a` is `True` | `False` |
| `a or b` | When `a` is `False` | `True` |
| `a implies b` | When `a` is `True` | `True` |
| `a iff b` | Whenever `a` returns normally | Never skipped |

When evaluated, `b` supplies the result of the first three forms. The last compares the two Boolean values for equality.

## Unit

`Unit` is the empty tuple type. Its only value is `()`. Returning `()` communicates successful completion. The [function arrow](values.md#purity-and-failure) tells the caller whether a computation may interact with the world or raise an expected exception.

The distinction matters inside other types. `Some(())` contains a value. `None` contains none.

## Never

`Never` is the empty [sum](sums.md). It has no values. The pure function `Never.eliminate : Never -> a` evaluates its argument normally. No invocation can receive a value, so its result type is unrestricted. There is no implicit conversion from `Never`. Inference never defaults to it.

`Never` supplies `Eq`, `Ord`, `Show` and `Same`. Each operation can eliminate its input of type `Never`.

## Exact numbers

| Type | Values |
| --- | --- |
| `Nat` | The natural numbers, starting at zero |
| `Int` | All integers |
| `Dec` | Finite decimals with a retained number of places |
| `Rat` | All rational numbers |

These types have no fixed limit on the number of digits. Arithmetic within their domains is exact. Machine word size imposes no wraparound, rounding or overflow threshold.

### Whole numbers

`Nat` expresses a nonnegative count, length or position. `Int` also represents negative values. Each has a single zero.

With two `Nat` operands and no wider requirement, addition and multiplication give `Nat`. Subtraction widens both operands to `Int` before computing the difference. Negating a `Nat` also gives an `Int` under the same conditions.

```hexagon
let start: Nat = 5
let finish: Nat = 3
let displacement = finish - start
```

`displacement` is the `Int` value `-2`. Reversing the operands changes the value to `2` and leaves the type alone. No runtime comparison chooses the result type.

### Decimals

A `Dec` has an integer coefficient `c` and a natural number of places `p`. Its numerical value is `c / 10ᵖ`. The pair is observable, including at zero.

| Expression | Coefficient | Places |
| --- | ---: | ---: |
| `5` at type `Dec` | 5 | 0 |
| `5.00` | 500 | 2 |
| `1.20 + 0.8` | 200 | 2 |
| `1.20 * 0.8` | 960 | 3 |
| `1.20 - 1.2` | 0 | 2 |

Addition and subtraction align both coefficients to the larger number of places. Multiplication multiplies the coefficients and adds the places. Negation changes the sign of the coefficient and preserves the places.

Equality and ordering use the numerical value. [Sameness](values.md#identity-equality-and-sharing) compares both components. Consequently `5.0 == 5.00` is `True`, although their places differ.

The canonical form has the fewest places that preserve the numerical value. While the number of places is positive and the coefficient is divisible by ten, divide the coefficient by ten and remove one place. Every decimal zero has canonical form `(0, 0)`. Normalisation is explicit. Arithmetic retains the places specified above.

For `x = 1.20`, both `x + x` and `2 * x` give `2.40`, whereas `2.0 * x` gives `2.400`. Likewise, `x - x` gives `0.00`. Replacing that difference with a zero-place decimal would violate the [rule for algebraic rewrites](foundations.md#constraints-and-laws) wherever the places can be observed.

### Rationals

A `Rat` has an `Int` numerator and a strictly positive `Nat` denominator. The two are coprime. Each numerical value has one such pair. Zero is `0/1`.

`Rat.create(n, d)` and `n//d` take an `Int` and a `Nat` in that order. For a nonzero denominator they reduce the pair to lowest terms. Rebuilding the [canonical parts](patterns.md#fraction-patterns) recovers the original rational.

The operands of `//` have those fixed destinations. Evaluate each once, left to right. Powers and prefix negation bind more tightly than `//`. Multiplication and division bind less tightly. Write `1//2 / 1//3`. Reject chained construction such as `1//2//3`.

Display a rational in lowest terms with one slash, including a denominator of one, as in `2/1`. Use `/` for a signed divisor. For example, `6 / (-8)` gives `-3/4`. With no other requirements, `let third = 1 / 3` binds a `Rat`. This default for a stored result does not specialise a generalised division function.

Every finite decimal has an exact rational value. Converting `1.50` gives `3/2` and loses the distinction between `1.50` and `1.5`. The reverse direction can require rounding. No finite decimal represents `1/3`.

### Exact division

For operands of the built-in exact types, in the absence of another arithmetic requirement, `/` widens both operands to `Rat` as needed and returns their exact rational quotient. The result type is independent of whether the quotient is an integer or a finite decimal.

| Expression | Result type | Reduced value |
| --- | --- | --- |
| `finish / start` with the natural numbers above | `Rat` | `3/5` |
| `6 / 3` with two `Int` operands | `Rat` | `2/1` |
| `1.00 / 3.0` | `Rat` | `1/3` |

For rational construction and built-in exact division, the compiler must reject a denominator or divisor written as a literal zero. This check applies even in unreachable code. Signs, parentheses and type annotations around the literal do not affect the check. A name or a calculation is never a literal, even when constant folding can determine its value.

If the denominator or divisor evaluates to zero at runtime, the operation raises `DivideByZeroFault`. For example, `Rat.create(1, 0)` is rejected at compile time, whereas `let d: Nat = 0` followed by `Rat.create(1, d)` faults when evaluated. [Floating-point division](#float) follows separate rules.

### Numerals and widening

A whole numeral requires a `Semiring`. It denotes repeated addition of the destination algebra's one, starting from its zero. For example, in arithmetic modulo seven the numeral `8` denotes the same element as `1`. This interpretation of a numeral gives no implicit conversion from an existing `Nat` into an arbitrary algebra.

The built-in exact types support the following widening of existing scalar values.

| Source | Wider destinations | Meaning |
| --- | --- | --- |
| `Nat` | `Int`, `Dec`, `Rat` | Same integer, with zero decimal places or denominator one where applicable |
| `Int` | `Dec`, `Rat` | Zero decimal places or denominator one |
| `Dec` | `Rat` | Reduce the coefficient over ten raised to the number of places |

The five widenings from `Nat` and `Int` preserve storage representation on every backend. An existing value can be read at the destination type without rebuilding it. The `Dec` to `Rat` conversion has no such guarantee.

### Arithmetic requirements and whole-number defaults

At a [call decision](callbacks.md#choosing-a-type), collect the arithmetic requirements on each shared position. Include requirements entailed through declared bases on that subject. For the built-in exact types, signed arithmetic requires at least `Int` and exact division requires `Rat`. Subtraction and negation require signed arithmetic. These minima restrict a choice among built-in exact types. They do not require a generic function to specialise or a user-defined number to convert to a built-in type.

When an eligible whole-number position remains local and undetermined at its [owner](foundations.md#which-definition-settles-a-type), default it to the least built-in exact type meeting its arithmetic requirements. With no further arithmetic requirement this gives `Nat`. Apply the rule separately to components of a literal. Keep generalised positions polymorphic. Check every remaining requirement at the chosen type. A missing instance is an error.

For `let quotient(x, y) = x / y` and `let minus(x, y) = x - y`, storing `quotient(1, 3)` gives the same `Rat` as storing `1 / 3`. Storing `minus(1, 3)` gives `-2: Int`. In `show(42)` the numeral defaults to `Nat`.

### Widening stored values

Each of the five representation-preserving numeric widenings lifts through any finite nesting of `Option`, `Result`, `Vector` and `Seq`. Preserve the enclosing constructors. Only the success type varies in `Result`. An error retains its original exception. Reuse the stored representation, including a suspended producer, its continuation and any memo table. Creating the view performs no traversal or pull. The producer keeps its original operations and evaluation order.

For example, `Seq(Option(Nat))` can supply `Seq(Option(Dec))`. A stored `Option(Dec)` cannot supply `Option(Rat)`. No other stored type gains this permission from variance or layout. In particular, `Option((Nat, Int))` cannot supply `Option((Int, Int))`.

## Float

`Float` represents IEEE 754 binary64 values, including subnormal numbers, positive and negative zero, both infinities and NaN. Each application of `+`, `-`, `*` or `/` rounds independently to binary64, to nearest with ties to even. Arithmetic overflow produces the appropriately signed infinity. Invalid operations such as `0f / 0f` produce NaN.

An implementation may reassociate operations or fuse a multiplication with an addition or subtraction only when it preserves the specified observable behaviour. For example, `134217729f * 134217727f - 18014398509481984f` gives `0f`. The product rounds up before the subtraction. A single rounding of the combined expression would give `-1f`.

Floating arithmetic is separate from exact arithmetic. A known floating operand or a written floating type can select floating operations. A function inferred to require an exact algebra such as `Summable` cannot be instantiated at `Float`.

| Source | Interpretation |
| --- | --- |
| `5` | Whole numeral in an exact algebra |
| `5.0` | Exact `Dec` with one place |
| `5f`, `5.0f` | `Float` |
| `0xff` | Whole numeral for 255. Both letters are hexadecimal digits. |

Only lowercase `f` serves as a numeric suffix. An unsuffixed literal remains exact even in a floating context. If `x` is a `Float`, Hexagon rejects `x + 1`. Write `x + 1f`. Converting an existing exact value to `Float` requires an explicit operation.

Convert a floating literal's exact numerical value directly to binary64, rounding once to nearest with ties to even. For example, `9007199254740993f` rounds to `9007199254740992f`. A literal that rounds to infinity is a compile-time error. Use `Float.infinity` for intentional infinity. Underflow follows the same rounding rule and may produce a subnormal value or zero.

Hexagon equality treats all NaNs as equal and the two zeros as equal. Ordering puts NaN after positive infinity. Sameness distinguishes the zeros and treats all NaNs alike. For example, `1f / 0f` gives positive infinity and `1f / -0f` gives negative infinity. Replacing one zero with the other can change a pure result.

## Char and String

A `Char` is one Unicode scalar value, in the inclusive range U+0000 to U+D7FF or U+E000 to U+10FFFF. Surrogate code points cannot occur as characters.

A `String` is a finite ordered collection of `Char` values. Its length counts these elements. Iteration visits them in order. Concatenation preserves every element of the left string followed by every element of the right string.

| String | Length | Elements |
| --- | ---: | --- |
| `""` | 0 | None |
| `"😀"` | 1 | U+1F600 |
| `"é"` | 1 | U+00E9 |
| `"e\u{301}"` | 2 | U+0065, U+0301 |

Strings are equal exactly when they contain the same scalar values in the same order. The last two strings can look alike and compare unequal. Concatenation and equality perform no implicit Unicode normalisation.

Order `Char` values by their numerical scalar values. Compare strings lexicographically in that order. The first differing pair of elements determines the order. A proper prefix precedes the longer string. For example, `"\u{E000}" < "\u{10000}"` is `True` on every target.

UTF-8 and UTF-16 encode strings. Neither determines their length or elements. A decoder or file format specifies how to handle ill-formed input and whether to consume or emit a byte order mark. Inside a string, U+FEFF is an ordinary element, including at the beginning.
