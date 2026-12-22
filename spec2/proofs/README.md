# Hexagon 2027 proof index

These models provide evidence for specific rules in the [language specification](../README.md). They do not verify a compiler. Each row quotes the draft and gives the scope of the evidence. The same sentence can have several independent checks.

With Python 3.9 or later and Elan on the path, run the following command from the repository root.

```sh
python3 spec2/proofs/verify.py
```

The driver uses [the pinned Lean toolchain](lean-toolchain) and its bundled libraries. It compiles the sources in an empty directory with warnings treated as errors. It checks every indexed quotation and theorem reference, rejects local axioms, and audits the dependencies of all theorem declarations, including generated ones. Only `propext`, `Classical.choice` and `Quot.sound` are permitted.

When a rule or a definition changes, review its evidence in the same change. Check the hypotheses and conclusion against the revised meaning. Update quotations, repair or retire displaced results, and identify gaps. A matching quotation cannot detect a changed definition elsewhere. [Design findings](Findings.md) describe the counterexamples behind several rules.

## [Language foundations](../foundations.md)

The inference model starts with a finite system of first-order equations and directed matches for one pure definition. [Terms](Foundations/Terms.lean) and [Unifier](Foundations/Unifier.lean) supply the terminating solver. Only atoms fixed independently by the ordinary equations are candidates for conversion. All remaining variables can be generalised. These results leave generic call grouping, effects, local generalisation and defaulting open.

| Module | Specification | Theorems | Evidence and limits |
| --- | --- | --- | --- |
| [FixedSource](Foundations/FixedSource.lean) | If the typing rules admit the definition, the compiler must infer a principal type scheme. | `FixedSource.principal` `FixedSource.exactEdges` | For the fragment above, either no typing exists or the inferred scheme denotes exactly all valid typings. |
| [Twice](Foundations/Twice.lean) | The inner result and the outer parameter unify, so the callback's input and output have the same type. | `Twice.unannotated` `Twice.annotated` `Twice.witness` | The open and annotated versions have different sets of typings. The example uses the four exact scalar types. |
| [Annotation](Foundations/Annotation.lean) | Adding an annotation that establishes such a conversion can therefore change the principal scheme. | `Annotation.changed` `Annotation.restricts` `Annotation.polymorphic` | Separates compatible additional equations from annotations that enable a new conversion. |
| [Bounds](Foundations/Bounds.lean) | No single choice of `a` in the original scheme gives this type. | `Bounds.noOrdinaryScheme` | Even the union of the open and scalar-annotated possibilities cannot be expressed by one ordinary unconstrained scheme in the model. |
| [Evidence](Foundations/Evidence.lean) | For fixed inputs and a fixed complete product type, learning more about the product's shape must preserve the observable behaviour of every operation on the whole product. | `ProductStudy.stable` `ProductStudy.recover` | Reassembling components in the complete order preserves the selected evidence, assuming consistent implementations. No choice of remainder syntax is needed. |

## [Values, evaluation and purity](../values.md)

Execution uses finite command trees, ordered events, one mutable cell and an explicit divergence outcome. It does not model infinite streams of output. The comparison proofs assume the specified abstract contents and correct leaf comparisons. The cache model uses pure bodies with no expected failure. A single call is represented by its outcome, so nested re-entry, concurrency and resource limits remain outside the simulation.

| Module | Specification | Theorems | Evidence and limits |
| --- | --- | --- | --- |
| [Execution](Values/Execution.lean) | **Production** replaces every `debug` block with `()` after type checking and before evaluation. | `Execution.erasure` `Execution.independent` `Execution.isolated` | Production agrees with execution after erasure and is independent of diagnostic information. Assumes well-formed diagnostics. |
| [Execution](Values/Execution.lean) | If `e` raises an exception or fault, or never returns, the assignment performs no final write. | `Execution.assignment` `Execution.effectsRemain` | The right side runs first. A prior write survives a later fault. |
| [Execution](Values/Execution.lean) | An optimiser that shares the arithmetic must preserve both displays and their order relative to other observations. | `Execution.sharing` `Execution.handling` `Execution.skipDivergence` | Concrete examples distinguish sharing, caught diagnostic faults and divergence from erasure. |
| [Derived](Values/Derived.lean) | For union values with different constructors, a derived comparison returns `False`. | `Derived.exact` `Derived.exacts` | Finite tagged trees and component lists compare exactly. Assumes field alignment and well-typed values. |
| [Derived](Values/Derived.lean) | On such a type, a handwritten `Eq` must therefore be reflexive. | `Derived.eqDependency` | Reflexivity is necessary and sufficient for derived sameness to imply a given Boolean equality on the abstract values. |
| [Derived](Values/Derived.lean) | This law covers private code and computations that interact with the world. | `Derived.everything` `Derived.world` | Substitution holds for any mathematical function of the abstract value, including a state transition with fixed initial world. Foreign implementations must honour the abstraction separately. |
| [Components](Values/Components.lean) | Two collections compare the same exactly when their lengths agree and all corresponding entries compare the same componentwise. | `Components.list` `Components.collection` `Components.mapComparison` | Covers ordered sequences of stored representatives, including key and value pairs. Assumes the traversal order. |
| [Content](Values/Content.lean) | Every operation on the abstract type must respect the substitution law. | `Content.descent` `Content.cache` `Content.noPeek` `Content.twoCalls` | Layout-independent functions factor through the abstract value. A layout detector breaks cache transparency. Two calls suffice to impose agreement on a successful hit. |
| [Layout](Values/Layout.lean) | Rebalancing a tree without changing the stored entries cannot affect either comparison. | `Layout.rotation` `Layout.ordered` `Layout.compareAfterRotation` | A rotation preserves the entry list. Equal lists give identical ordered folds, including early exits. |
| [Components](Values/Components.lean) | Rebalancing a tree without changing the stored entries cannot affect either comparison. | `Components.rebalance` | The componentwise comparator ignores this change of layout. |
| [Caching](Values/Caching.lean) | A cached key matches the argument exactly when `same` returns `True`. | `Caching.hit` `Caching.correct` `Caching.wrongKey` | A sound test preserves answers and table validity. Comparing only numerical equality can return a wrong scale. |
| [Memoization](Values/Memoization.lean) | The argument of the memoized function is the entire cache key. | `Joint.adaptive` `Joint.Queue.reuse` | Under this rule a finite adaptive client observes direct evaluation. Distinct queue layouts can share a result after projecting their elements. |
| [Memoization](Values/Memoization.lean) | A fault propagates without recording an answer for that invocation. | `Joint.one` | An unsuccessful call preserves the valid table, including when computing the key fails. |
| [Caching](Values/Caching.lean) | For every finite number of pulls, the memoized sequence must preserve the source's production behaviour, including the elements, end position, faults and divergence. | `Caching.everyPrefix` | Assumes sound internal cursor matching. No public sequence comparison is required. |
| [Caching](Values/Caching.lean) | The second call skips the body. | `Caching.explicitHit` | A successful miss followed by a hit produces one diagnostic line in the example. |

## [Fundamental types](../fundamental-types.md)

The exact models use unbounded integers. Fractions with positive denominators represent intermediate values. Reduction yields a canonical rational. Decimal arithmetic operates on the stored pair, and its numerical laws use a quotient by numerical equality. The storage model demonstrates feasibility independently of any backend.

| Module | Specification | Theorems | Evidence and limits |
| --- | --- | --- | --- |
| [BuiltinWidening](Fundamental/BuiltinWidening.lean) | Subtraction widens both operands to `Int` before computing the difference. | `SignedValues.naturalLaw` | The signed result uniquely solves the subtraction equation and is negative precisely when the first natural is smaller. Assumes the selected operand types. |
| [BuiltinWidening](Fundamental/BuiltinWidening.lean) | The built-in exact types support the following widening of existing scalar values. | `BuiltinWidening.exactValue` `BuiltinWidening.path` | Direct and indirect paths agree before rational reduction. |
| [Compact](Fundamental/Compact.lean) | The five widenings from `Nat` and `Int` preserve storage representation on every backend. | `Compact.natural_views` `Compact.integer_views` `Compact.decimal_identity` `Compact.rational_identity` | One representation realises all five views while preserving decimal places and rational identity. Each backend still needs to implement the guarantee. |
| [DecimalLaws](Fundamental/DecimalLaws.lean) | Arithmetic retains the places specified above. | `DecimalLaws.retained` `DecimalLaws.val_add` `DecimalLaws.val_mul` `DecimalLaws.val_sub` | Checks scale and arithmetic value independently. |
| [DecimalLaws](Fundamental/DecimalLaws.lean) | The pair is observable, including at zero. | `DecimalLaws.same_num` `DecimalLaws.zeros_observable` `DecimalLaws.trailing_zero` | Value and scale identify the pair. Cancelling a quantity preserves its scale. |
| [CanonicalDecimal](Fundamental/CanonicalDecimal.lean) | The canonical form has the fewest places that preserve the numerical value. | `CanonicalDecimal.preserves` `CanonicalDecimal.fewest` `CanonicalDecimal.uniquely_shortest` | The reference algorithm gives the unique shortest pair. |
| [CanonicalDecimal](Fundamental/CanonicalDecimal.lean) | Every decimal zero has canonical form `(0, 0)`. | `CanonicalDecimal.of_zero` | Covers every natural scale. |
| [CanonicalDecimal](Fundamental/CanonicalDecimal.lean) | Arithmetic retains the places specified above. | `CanonicalDecimal.arithmetic_boundary` | Canonical operands can produce a noncanonical result. |
| [RationalSemiring](Fundamental/RationalSemiring.lean) | Each numerical value has one such pair. | `RationalSemiring.reduced_value` `RationalSemiring.unique` | Reduction preserves value and equivalent coprime pairs coincide. |
| [RatField](Fundamental/RatField.lean) | Zero is `0/1`. | `RatField.zero_iff` | A canonical fraction with numerator zero equals the integer embedding of zero. |
| [RatField](Fundamental/RatField.lean) | If the supplied denominator is negative, negate both arguments before reducing the fraction to lowest terms. | `RatField.create_signed` `RatField.create_zero` `RatField.sign_example` | Covers signed construction and the example with denominator −8. |
| [DecimalLaws](Fundamental/DecimalLaws.lean) | No finite decimal represents `1/3`. | `DecimalLaws.no_third` `DecimalLaws.representable` | Exact representation at scale p is possible precisely when the reduced denominator divides ten to the power p. |
| [RatField](Fundamental/RatField.lean) | The result type is independent of whether the quotient is an integer or a finite decimal. | `RatField.divide_iff` `RatField.decimal_division` | The rational operation recovers its dividend for nonzero divisors. Decimal division agrees with conversion first. Result typing is an assumption. |
| [BuiltinWidening](Fundamental/BuiltinWidening.lean) | If the denominator or divisor evaluates to zero at runtime, the operation raises `DivideByZeroFault`. | `QuotientValues.writtenZero` `QuotientValues.dynamicZero` | Distinguishes written and evaluated zero after classification. Syntax recognition is outside the model. |
| [NumeralValues](Fundamental/NumeralValues.lean) | It denotes repeated addition of the destination algebra's one, starting from its zero. | `NumeralValues.Semiring.agrees` `NumeralValues.Semiring.binary_correct` | Any compatible additive embedding and a binary algorithm give the same numerical value. |
| [Places](Fundamental/Places.lean) | A whole numeral requires a `Semiring`. | `Places.record` `Places.routes` `Places.allDec` | Decimal numerals agree with both integer widening routes. Every stored pair has a spelling in the model with sign handled separately. |
| [DecimalSyntax](Fundamental/DecimalSyntax.lean) | Only lowercase `f` serves as a numeric suffix. | `DecimalSyntax.onlyF` `DecimalSyntax.roundtrip` | Checks generated decimal spellings in a token model. Excludes hexadecimal disambiguation and floating conversion. |
| [Precision](Fundamental/Precision.lean) | For example, `9007199254740993f` rounds to `9007199254740992f`. | `Powers.firstLoss` | The two neighbours are representable and the midpoint is not. This significand model does not implement tie-breaking or IEEE arithmetic. |
| [Scalars](Fundamental/Scalars.lean) | A `String` is a finite ordered collection of `Char` values. | `TextModel.elements` `TextModel.inverse` `TextModel.both` | Scalar lists round-trip using UTF-8 and UTF-16 and preserve concatenation. Assumes well-formed encodings. |
| [Scalars](Fundamental/Scalars.lean) | Inside a string, U+FEFF is an ordinary element, including at the beginning. | `TextModel.incompatible` | A decoder cannot both preserve every scalar and always strip a leading U+FEFF. |
