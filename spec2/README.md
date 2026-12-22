# Hexagon 2027

**Language specification · Draft for review**

Hexagon is a pure, strict dialect of ML. A programmer can usually write a function without declaring its types. The inferred interface describes the values it accepts, the operations it needs and the effects a call may have.

1. [Language foundations](foundations.md) explains how to read a program and its inferred interface.
2. [Values, evaluation and purity](values.md) defines what a program can observe and what an implementation must preserve.
3. [Fundamental types](fundamental-types.md) defines truth values, the empty tuple, numbers and text.
4. [Products](products.md) defines complete product types, shared remainders, evaluation and derived operations.
5. [Tuples](tuples.md) specifies positional products, projection, destructuring and edits, including when an append has a type.
6. [Records](records.md) specifies structural and nominal records, field selection, absence and edits.

Examples are fragments of Hexagon source. Each stands alone unless the surrounding text supplies a definition. A type written in an example may illustrate a particular use of a more general expression.

This draft covers the portable language. It leaves the full typing rules, library interfaces and platform conventions to their own chapters.
