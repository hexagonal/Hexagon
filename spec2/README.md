# Hexagon 2027

**Language specification · Draft for review**

Hexagon is a pure, strict dialect of ML. A programmer can usually write a function without declaring its types. The inferred interface describes the values it accepts, the operations it needs and the effects a call may have.

1. [Language foundations](foundations.md) explains how to read a program and its inferred interface.
2. [Values, evaluation and purity](values.md) defines what a program can observe and what an implementation must preserve.
3. [Fundamental types](fundamental-types.md) defines truth values, the empty tuple, the empty sum, numbers and text.
4. [Products](products.md) defines complete product types, shared remainders, evaluation and derived operations.
5. [Tuples](tuples.md) specifies positional products, projection, destructuring and edits, including when an append has a type.
6. [Records](records.md) specifies structural and nominal records, field selection, absence and edits.
7. [Sums](sums.md) defines nominal unions, their constructors, recursive derivation and the standard sums.
8. [Patterns](patterns.md) specifies tests, bindings, alternatives and declared views.
9. [Pattern matching](pattern-matching.md) specifies execution, subject inference, coverage and the common result of a choice.
10. [Exceptions](exceptions.md) defines the open sum `Exn`, raising, handling and capture of expected failure.
11. [Functions](functions.md) defines function types, lambdas, recursive definitions and invocation boundaries.
12. [Calls](calls.md) specifies application, captures, pipes and the inference of argument and result types.
13. [Callbacks and nested calls](callbacks.md) defines when a destination can guide construction or the checking of a function body.
14. [Method calls](methods.md) specifies receiver lookup, collisions and the timing of dependent decisions.
15. [Constraints](constraints.md) defines subjects, bases, markers and the requirements of individual members.
16. [Instances and evidence](instances.md) specifies implementation selection, defaults, overrides and recursive groups.
17. [Implied types](implied-types.md) defines type members, instance equations and inference from owners to answers.
18. [Effects](effects.md) defines world interaction, escaping expected failure and the effects of invoking a function with particular callbacks.
19. [Effect contracts](effect-contracts.md) specifies the nine arrows, their scope and the comparison of higher-order and stored functions.
20. [Effect inference](effect-inference.md) determines permissions, recursive effects and the checks at each invocation.

Examples are fragments of Hexagon source. Each stands alone unless the surrounding text supplies a definition. A type written in an example may illustrate a particular use of a more general expression.

This draft covers the portable language. It leaves the full typing rules, library interfaces and platform conventions to their own chapters.

## Editing this specification

Follow [Canonical Layout](../spec/canonical-layout.md) in Hexagon examples, including inline fragments and examples in the proof files. On one line, leave no space just inside parentheses, square brackets, braces, binder angles or interpolation holes. Write `f(x)`, `[x, y]`, `{name: String}`, `{row set paid = True}`, `<a: Eq>` and `"${name}"`. Preserve any separation needed to keep tokens and comments intact.

When new syntax outgrows the layout rules, update the rules, the formatter and its tests together with the specification.
