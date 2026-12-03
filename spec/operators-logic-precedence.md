# Hexagon Spec — Operators, Logic & Precedence

**Status:** Decided (v1), except items explicitly marked deferred. Amended 2026-11-13 (#1538): §6.2 says that two minus signs are written apart. Amended 2026-11-14 (#1542): `//` writes a fraction, at its own level 5 (§3, §6.4). Amended 2026-11-14 (#1545): a divisor or bottom written as a literal zero is refused when the program is compiled (§6.1, §6.4, §15; Division & Remainder §12). Amended 2026-11-16 (#1561): §11.3, the formatter never collapses a multiline conditional (Canonical Layout §1). Amended 2026-11-16 (#1573): a condition runs from `if` to its `then` and may be carried across lines (§11.1–§11.3, §15; Lexer & Layout §2.4), and a loop's body written on its head's line eats to the right (§3, §3.2). Amended 2026-11-16 (#1590): §12, a line ending in `:=` opens a block for the RHS (Lexer & Layout §2.1). Amended 2026-11-17 (#1602): §11.3, a conditional stays on one line up to 60 code points, and an `else if` chain never does (Canonical Layout §15). Amended 2026-12-03 (#1666): the body form `assert` eats to the right, as `assume` does (§3, §3.2, §15), and §3.3's pipe example names a function of the program's own, `check`.
**Scope:** The complete v1 operator inventory; the precedence and associativity table; word-based logical operators (`not`, `and`, `or`, `implies`, `iff`) and their desugarings; comparison operators, chaining, and the single-evaluation rule; arithmetic operators including `**`; the concatenation operator `++`; the pipe operator `|>`; the fraction form `//`; the `if … then … else` expression (mandatory `then`; `else` omissible as `Unit` sugar, §11.2); the grammatical placement of `..`, `:=`, `=>`, `[]`, `.`, and call syntax.
**Not in scope:** Semantics of indexing/slicing (`xs[i]`, `xs[lo..hi]`) beyond precedence — owed to the collections/indexing spec. Semantics of `Range` construction — Loops, Ranges & Iteration spec is authoritative; this spec only fixes `..`'s precedence. `match` — pattern-matching spec; referenced here only as a member of the eats-to-the-right family. Constraint mechanics (dictionary passing, coherence) — Constraints spec.
**Companions:** Constraints (operator→member elaboration targets, prelude constraint listing), Primitive Types (per-type instance inventories, `Ord String`), Numeric Literals (literal elaboration under operators), Loops/Ranges/Iteration (`..` semantics, `while`/`for` condition grammar by reference), Statements/Blocks/Mutability (`:=` semantics, discard rule), Exceptions (edit note §14.2), Functions (`=>`, header sugar).

---

## 1. Overview and governing principles

### 1.1 Operators elaborate to constraint members; nothing else is overloadable

Hexagon has **no user-defined operators and no operator overloading**, permanently — this is a language identity decision, not a v1 deferral. The only extensibility an operator has is the one the constraint system already provides: each *value-level* operator is fixed sugar for a named constraint member, and a type participates in the operator by honoring the constraint. Elaboration table:

| Operator | Elaborates to | Constraint |
|---|---|---|
| `+` `*` | `add`, `multiply` | `Num` |
| `-` (binary) | `subtract` | `Signed` |
| `-` (unary) | `negate` | `Signed` |
| `/` | `divide` | `Frac` |
| `**` | `pow` | `Pow` (new — §6.3) |
| `++` | `concat` | `Concat` (new — §7) |
| `==` | `equals` | `Eq` |
| `!=` | `notEquals` | `Eq` |
| `<` `>` `<=` `>=` | `compare` | `Ord` |
| `band` `bor` `bxor` | `bitAnd`, `bitOr`, `bitXor` | `Bitwise` (`bitwise.md`) |
| `bnot` | `bitNot` | `Bitwise` |

Everything else in the operator inventory is a **structural form** owned by the language, not by any type: `not`/`and`/`or`/`implies`/`iff` (primitive on `Bool`, §4), `..` (builds a `Range`, Loops spec), `//` (writes and takes apart a `Rat`, §6.4), `|>` (pre-inference syntactic rewrite, §8), `=>` (lambda), `:=` (assignment statement-expression), `.` (field access), `()` (call), `[]` (index/slice), `if/then/else` (§11). None of these consult an instance table and none can be redefined.

Consequence for the implementer: after elaboration, the type checker sees only ordinary calls (`add(x, y)`, `equals(a, b)`, `notEquals(a, b)`) plus the handful of structural node kinds. Operators do not exist in the typed AST.

*(#808.)* The table reads in both directions at emission. An operator is the member's everyday spelling on the way in, and — wherever this spec's lowerings (§4.5, §5.1, §6) give the operator a native JavaScript shape at a primitive representation — it is the member's emitted face on the way out, for every spelling of the member: where a person would write a JavaScript operator, the compiler writes that operator, so `i.equals(j)`, `Eq.equals(i, j)`, and `i == j` all emit `i === j`, and `s.concat(t)` emits what `s ++ t` emits (Constraints §6.1 owns the rule; Method Syntax §8.1 carries the worked list). Where the operator itself lowers to a call — `**` at the guarded `Int`/`Nat`/`BigInt` instances — or no JavaScript operator carries the member — `compare` — every spelling keeps the call.

### 1.2 Words for logic, symbols for algebra

Logical operators are **English words only**: `not`, `and`, `or`, `implies`, `iff`. Bitwise operators are words too — `band`, `bor`, `bxor`, `bnot` (`bitwise.md` §3) — so the two families never share a symbol, and no spelling changes meaning by operand type. The symbolic forms `!`, `&&`, `||` do not exist as operators — `&&` and `||` are not tokens, and `!` is not negation *(amended for #355: `!` is now a token, the impure call mark — Effects §3, Lexer §8.1; a `!` in prefix-expression position still gets the fixit "Hexagon spells logical negation `not`", selected by the parser)*. Arithmetic and comparison stay symbolic, matching mathematics.

Lineage: Python and Lua spell logic with words as their *only* form; Pascal, Ada, and SQL established the tradition. Ruby is the cautionary precedent — it offers both `&&` and `and` *with different precedences*, a well-known bug factory. Hexagon avoids the trap by having exactly one spelling.

### 1.3 Precedence philosophy: mathematics first, JS second

Where mathematical/logical convention (as codified in Lean 4's core precedences) and JS convention conflict, **mathematics wins**; JS is followed only where it agrees or where math is silent. The two places this bites in v1:

- `not` sits *below* the comparisons (§3), as in Python and as in the mathematical reading of `¬(a = b)` — not above them as C-family `!` is.
- `-2 ** 2` is legal and means `-(2 ** 2)` (§6.2); JS makes it a `SyntaxError`.

Levels are numbered **1 = tightest** with no gaps and no reserved slots. Since operators can never be user-defined, nothing hangs on the numbers; they exist so diagnostics and documentation can say "level 9" unambiguously. Keep the table small — every level must earn its row.

---

## 2. Operator inventory (complete, v1)

**Value-level (constraint-backed):** `+` `-` `*` `/` `**` `++` `==` `!=` `<` `>` `<=` `>=` unary `-`; the bitwise words `band` `bor` `bxor` `bnot` (`bitwise.md`).
**Logical:** `not` `and` `or` `implies` `iff`.
**Structural:** `.` `()` `[]` `..` `//` `|>` `:=` `=>` `if/then/else` (`match` joins from the pattern-matching spec).

Deliberately absent (see §13 for reasoning): `%`, `^`, `&&`, `||`, `!` (bare), symbolic bitwise operators and shift operators, compound assignment (`+=` etc.), any Elvis/coalescing operator, any user-definable operator.

---

## 3. The precedence table

| Level | Operators | Associativity | Category |
|---|---|---|---|
| **1** (tightest) | `.`  `f(...)`  `xs[...]` | left | Postfix |
| **2** | `bnot` | prefix | Bitwise complement |
| **3** | `**` | right | Exponentiation |
| **4** | `-` (unary) | prefix | Numeric negation |
| **5** | `//` | none (non-associative, non-chaining) | Fraction (§6.4) |
| **6** | `*`  `/` | left | Multiplicative |
| **7** | `+`  `-`  `++` | left | Additive / concatenation |
| **8** | `band` | left | Bitwise conjunction |
| **9** | `bxor` | left | Bitwise exclusive or |
| **10** | `bor` | left | Bitwise disjunction |
| **11** | `..` | none (non-associative, non-chaining) | Range |
| **12** | `==` `!=` `<` `>` `<=` `>=` | chaining (§5) | Comparison |
| **13** | `not` | prefix | Logical negation |
| **14** | `and` | left | Conjunction |
| **15** | `or` | left | Disjunction |
| **16** | `implies` | right | Implication |
| **17** (loosest infix) | `iff` | left | Biconditional |
| **18** | `\|>` | left | Pipe |
| — | `=>`, `if/then/else`, `match`, `for`/`while … do`, `attempt`, `assume`, `assert` | eats-to-the-right (§3.2) | Prefix expression forms |
| — | `:=` | non-associative, statement-level | Assignment (§12) |

The bitwise levels (2, 8–10) take Lean 4's `~~~`, `&&&`, `^^^`, `|||` positions (`bitwise.md` §3.2). The logic tail (12–17) mirrors Lean 4's ordering exactly: comparisons above `¬` above `∧` above `∨` above `→` (right-associative) above `↔`. `implies` right-associativity is the logic convention (`a → b → c` ≡ `a → (b → c)`); `iff` left-associativity matches Lean's `↔`.

### 3.1 The `not` position (change from the early draft — do not resurrect)

`not` binds **looser than comparisons, tighter than `and`** — the Python position. Therefore:

```
not a == b -- parses as not (a == b)
not a < b < c -- parses as not (a < b and b < c)
not a and b -- parses as (not a) and b
```

The early draft placed `not` above the comparisons (C-family habit), making `not a == b` mean `(not a) == b` — a parse that requires `a : Bool` and is almost never what was typed, while contradicting the plain-English and mathematical reading. Rejected; recorded here so it is not re-litigated. Note the pleasant consequence: `(not a) == b` is still expressible with parens, and `a != b` remains the idiomatic spelling of "not equal."

### 3.2 Eats-to-the-right forms

`=>` (lambda), `if … then … else` (§11), `match`, the loops `for … do` and `while … do` (Loops §2.1, §4), and the body forms `attempt`, `assume` and `assert` (Exceptions §8.2, §8.3, §8.7) are **prefix expression forms whose body extends as far right as possible** — maximal munch, ended only by a closing delimiter, a layout boundary, or end of input. They have no level number because they are not infix: they may appear (a) anywhere parenthesized, and (b) bare as the **final operand** of any infix expression, where they swallow the rest of the line.

```
1 + if c then a else b -- 1 + (if c then a else b)
xs |> Seq.map(x => x + 1) -- lambda is map's argument (delimited by the paren)
f(x) + match y with ... -- match is the right operand of +
x => x |> f -- the whole pipe is the lambda body
```

A loop's body eats to the right where it is written on its head's line, after `do`, exactly as a branch after `then` does: `for name in names do name |> print` runs `name |> print` for every `name`. No forced parentheses when the form is rightmost — that is the point. A bare eats-right form in a *non-final* operand position is a parse error with the fixit "parenthesize the `if`/lambda/`match`" (or the loop, the `attempt`, the `assume` or the `assert`). So `assume Int.parse^(s) |> f` is `assume (Int.parse^(s) |> f)`: a pipe stage runs after its left side, and there is no `|> assume`. Likewise `assert xs |> isSorted` is `assert (xs |> isSorted)`, and there is no `|> assert`.

### 3.3 `|>` vs `=>`

Pipe is the loosest infix operator, sitting just above the eats-right family. Two consequences, both intended: `xs |> Seq.map(x => x + 1)` parses the lambda inside `map`'s argument list, and `x => x |> f` parses the entire pipe as the lambda body (per §3.2 the lambda ate to the right). Everything logical pipes cleanly: `a and b |> check` is `(a and b) |> check`.

---

## 4. Logical operators

All five operate on `Bool` only. There is no truthiness anywhere in Hexagon; a non-`Bool` operand is an ordinary type error, and the diagnostic never suggests coercion.

### 4.1 Semantics and primitives

| Operator | Primitive? | Definition | Evaluation of operands |
|---|---|---|---|
| `not a` | yes | — | `a` always |
| `a and b` | yes | — | `a` always; `b` iff `a` is `True` |
| `a or b` | yes | — | `a` always; `b` iff `a` is `False` |
| `a implies b` | no | `not a or b` | `a` always; `b` iff `a` is `True` |
| `a iff b` | no | `equals(a, b)` on `Bool` — see §4.3 | **both, always** |

`and` and `or` are the primitive short-circuit forms and compile to JS `&&`/`||` directly. `implies` desugars *before* type checking to `not a or b` and therefore short-circuits for free: `False implies loop()` returns `True` without evaluating the right side. Emission: `!a || b`. These native emissions — with `not`'s `!` — are mandatory, and they are **licensed by `Bool`'s representation pin** (§4.5). *(Operand spellings respelled and license added 2026-07-29, #147.)*

### 4.2 Why logic is not constraint-backed

`not`/`and`/`or` could conceivably elaborate to members of some `Boolean`-algebra constraint. Rejected: short-circuit evaluation is incompatible with ordinary call semantics (a member call `and(a, b)` evaluates both arguments), and Hexagon has no by-name parameters to rescue it. Logic is structural, monomorphic on `Bool`, and emits native JS operators — which is also exactly what readable-JS wants.

### 4.3 `iff` and the death of a draft claim

The early draft defined `iff` as `(a implies b) and (b implies a)` and claimed it short-circuits. Under the single-evaluation rule (§5.4) that definition requires binding both operands to temporaries first — at which point *both operands are always evaluated* and no short-circuiting remains. The claim was false; strike it.

Given that, the honest and simpler definition wins: **`a iff b` is Boolean equality.** It elaborates to `equals(a, b)` at `Bool` and emits `a === b` — a native emission carrying the same §4.5 pin license as the rest of the family. Same truth table as the double implication, one evaluation of each operand, no temporaries, one token of output. Diagnostics and docs must describe `iff` as "true when both sides agree" and must state that both operands are always evaluated (the one member of the logic family that does not short-circuit).

### 4.4 On the length of `implies`

`implies` is the longest keyword in the family. Alternatives considered: a symbolic `==>` (rejected — the words-only rule is worth more than the keystrokes, and `==>` collides visually with `=>` at exactly the moment a reader can least afford it) and abbreviations (`imp`, `impl` — cryptic; `impl` additionally reads as Rust's implementation keyword). No natural shorter English word exists. `implies` stands; material implication is rare enough in application code that its length is a feature — it marks the interesting line.

### 4.5 `Bool` is a union; the native emissions are licensed by the representation pin (2026-07-29, #147)

Since the ML-dialect ruling, `Bool` is not a primitive: it is the prelude union `union Bool derives (Eq, Ord, Show, Hash) = False | True` (Unions §8), so this section's operands are **union-typed values**. `True`/`False` are the only value spellings; the reserved words `true`/`false` produce the Lexer §4.1 redirect. Nothing about the operators' typing changes — they remain structural forms monomorphic on `Bool` (§1.1, §4.2), and the no-truthiness rule of §4's lead-in survives verbatim.

What must be stated here is the representation dependency:

> The mandated native emissions of this section — `and` → `&&`, `or` → `||`, `not` → `!`, `implies` → `!a || b` (§4.1), `iff` → `a === b` (§4.3) — and §11's direct branch on an `if` condition (inherited by `while`, Loops §4) are legal **only because the compiler pins `Bool`'s runtime representation to the JS `boolean`** (Unions §6.2: `True` emits `true`, `False` emits `false`; full ruling `decisions-ml-dialect-bool-2026-07.md` §3). Against the unpinned tagged-object representation, `&&` on `{tag: "False"}` would be truthy nonsense. This section is a recorded dependent of the pin: any future session revisiting the pin must treat every emission named here as breaking with it.

Consequently `Bool` is the **sole exception** to Unions §1's "`match` is the only eliminator" doctrine — the five logic operators and `if`/`while` conditions eliminate a `Bool` without `match`. The carve lives at Unions §1/§8; every user-declared union remains match-only without exception. The exception is representation-blind at the source level: no field access, predicate, or cast is exposed, and no Hexagon program can observe the pinned representation from inside the language.

---

## 5. Comparison operators and chaining

### 5.1 Elaboration

`==` and `!=` elaborate through `Eq`: `equals(a, b)` and `notEquals(a, b)`. `notEquals` has the default `not equals(a, b)` but an instance may override it while preserving that law. The relational four elaborate through `Ord`'s required member `compare(x: a, y: a) -> Ordering`:

| Source | Elaboration |
|---|---|
| `a < b` | `compare(a, b) == Ordering.Less` |
| `a > b` | `compare(a, b) == Ordering.Greater` |
| `a <= b` | `compare(a, b) != Ordering.Greater` |
| `a >= b` | `compare(a, b) != Ordering.Less` |

*(Correction: the table's constructor names originally read `LT`/`GT` — the Haskell spelling Decisions Batch §3 rejected; corrected to the pinned `Less`/`Equal`/`Greater`. See #275.)*

The early draft's primitive-operator table (`<=` as `a < b or a == b`, etc.) is superseded by the `compare`-based story — one member, one instance obligation, derived operators total by construction, and no double evaluation of operands in the derived forms.

**Implementer note (one representation):** the elaborations above are constructor tests on the `Ordering` result — never sign tests on a number; int-returning `compare` is the rejected alternative (Decisions Batch §3). Derived and hand-written instances return the same `Ordering` values — the shared tagged constants (Unions §6.2) — where derived `Ord` is declaration-index order, never JS `<` on the tags (Unions §7) — and a dictionary's `compare` slot holds exactly that `(a, a) -> Ordering` function (FFI Part 9 faces it so). Numeric comparators remain legal as internals; what is forbidden is a number anywhere a `compare` result is observable — a dictionary's `compare` slot, an exported face, a value user code can reach. Adapting a dictionary's `compare` into a numeric comparator for a host API (an `Array.prototype.sort` callback, say) is the consumer's own conversion and is fine.

Operands normally share one type. The two operands are siblings of one expression
tree (Numeric Literals §5.1's expression home, #1062), whose home is chosen before the
`Eq`/`Ord` operation is selected: an established `Nat` may widen through `Num.fromNat`,
an established `Int` through `Signed.fromInt`, and a decimal-point literal promotes,
wherever in either operand they stand. Thus `count < cost` is a Float comparison when
`count : Int` and `cost : Float`, `price < n * 1.5` a `Dec` comparison at `price : Dec`,
and `Int` versus `Int` an exact Int comparison. Non-numeric comparisons gain no coercion.

**Codegen fast path (mandatory for readable JS):** when the `Ord`/`Eq` dictionary is a known primitive (or pinned-`Bool`) instance, emit the direct JavaScript operation only when it preserves that instance's semantics. *(#808.)* The fast path's lowering is the text every spelling of the member takes at that instance — `i.equals(j)` and `Eq.equals(i, j)` emit what `i == j` emits, helper forms included (Constraints §6.1). `Int` and all-BMP-safe `String` handling per Primitive Types §5 may use native operators directly (a union's derived `Eq` compares tags, `x.tag === y.tag`, then payloads — never a native operator on the value); `Bool` — since #147 a prelude union, not a primitive — takes the native path under its representation pin (§4.5): `===` on booleans *is* the derived `Eq<Bool>`, and JS `<` on booleans agrees with derived `Ord`'s declaration order `False | True` by construction (Unions §6.2), so no declaration-index table is needed. *(Reclassified 2026-07-29, #147.)*

`Float` is the mandatory exception. `Eq<Float>` is SameValueZero (Decisions Batch §1), so bare `===` and `!==` are wrong for `NaN`. Given operands evaluated once as `x` and `y`, the fast paths are:

```js
// x == y
x === y || (Number.isNaN(x) && Number.isNaN(y))

// x != y
!(x === y || (Number.isNaN(x) && Number.isNaN(y)))
```

An on-demand helper with the same semantics is equally valid where it reads better. `Ord<Float>`'s relational operators always take the total `compare` fixed by Decisions Batch §1 *(a licence to use native relationals "when neither operand can be `NaN`" once stood here, never exercised; retired under Constraints §6.1's rule that an emitted shape follows the algebra and never an operand's value — #808/#810)*. The polymorphic case emits the dictionary call. `Ord String` remains codepoint-lexicographic with the BMP fast path — Primitive Types is authoritative.

Types without the instance simply cannot use the operator: `==` on functions is a compile error ("functions have no `Eq` instance"), and the relational four on discriminated unions are a compile error unless the union has an explicit `Ord` (the standing rule: logic must not depend on declaration order; the diagnostic is "ordering is not defined for union `Shape`").

### 5.2 Chaining

A run of comparison operators at level 12 is parsed as a **chain**, desugaring to a conjunction of pairwise comparisons with shared middle operands bound once (§5.4):

```
a < b < c -- a < b and b < c
a <= b < c -- a <= b and b < c
lo <= x <= hi -- the idiom the feature exists for
a == b == c -- a == b and b == c
```

Chains short-circuit left-to-right exactly as the desugared `and`s do.

### 5.3 Chain restrictions (decided)

- **Directional consistency.** A chain may use the *ascending family* {`<`, `<=`, `==`} or the *descending family* {`>`, `>=`, `==`} — never both. `a < b > c` is a compile error: "comparison chains cannot mix `<` and `>`; split into `a < b and b > c`." Python permits the mix; it is nearly always a bug or unreadable, and the fixit costs one `and`. `==` is a member of both families (`a < b == c` is legal and means `a < b and b == c`).
- **`!=` does not chain.** `a != b != c` does not mean "all three distinct" in any language that allows it, and everyone reads it as though it does. Compile error: "`!=` does not chain; write the pairwise comparisons explicitly." `!=` remains a perfectly ordinary non-chained binary operator.

### 5.4 Single-evaluation rule

Whenever a desugaring duplicates an operand syntactically, the compiler binds it to a hidden temporary so every source operand is **evaluated exactly once**, in left-to-right source order. Clients include comparison-chain middles and the inline `Float` SameValueZero fast path:

```
a < f() < c
-- conceptually:  let _m = f()
--                a < _m and _m < c
-- emits:         a < (_m = f()) && _m < c   — or a statement-lifted let,
--                whichever the expression context permits; readable either way
```

(`iff` left this club when it became Boolean equality — §4.3. The rule is stated generally because future desugarings inherit it.) Temporaries are invisible: never nameable, never in diagnostics, never in the `.d.ts`.

---

## 6. Arithmetic operators

### 6.1 The `Num`/`Signed`/`Frac` arithmetic family

`+` and `*` elaborate to `Num`; binary `-` to `Signed.subtract`; `/` to `Frac.divide`. Operands normally share one type after Numeric Literals §5.1 has injected an established `Nat` through `Num.fromNat` or an established `Int` through `Signed.fromInt`. `Int + Int` stays Int; `Int * Nat` widens Nat to Int; and `count * cost` is Float when `count : Int` and `cost : Float`. Nat honors Num but not Signed; Int honors both but not Frac. Where no expectation lands, the home is the one the expression's values establish (Numeric Literals §5.1's expression home, #1062): where the operation's seat lands a concrete expected type carrying the operator's constraint instance, Numeric Literals §5.1's expected-type lift selects that type as the operation's home instead — `let mean: Float = sum / size` is `Frac<Float>` division of two injected `Int`s, and `let x: Int = n - m` is `Signed<Int>` subtraction of two injected `Nat`s. Numeric literals elaborate per the Numeric Literals spec. There is no `%` operator (§13). *(#808.)* The operators are spellings of these members and nothing more: the same member spelled bare, qualified through its constraint, as a pipe stage, or by the dot (`count.multiply(price)`) elaborates identically — the same operand widening, the same expected-type lift, the same home, save that a dot call's receiver closes before the dot resolves (Method Syntax §2.2) (Numeric Literals §5.1's tower member call; Method Syntax §1). A companion-qualified spelling (`Float.multiply`) is a written face the operands widen into.

`Float` and `Rat` both honor `Frac`, with type-owned failure and precision semantics:
Float division is native IEEE 754 division, while Rat division is exact and throws
`DivideByZeroFault` for a zero divisor. A divisor written as a literal zero at `Rat` is
refused when the program is compiled, in every spelling of the member's call (Division &
Remainder §12); at `Float` it answers as IEEE 754 does. `Int` and `BigInt` do not honor `Frac`; their
named division families state the quotient and remainder convention explicitly.

### 6.2 Unary minus

Level 4, elaborates to `negate`. Interactions, all decided:

- `**` binds tighter on its left: `-2 ** 2` is `-(2 ** 2)` = `-4` — the mathematical reading of −2². JS refuses to parse this (`SyntaxError`, demanding parens); Hexagon follows math, not JS, per §1.3. **Emission must therefore parenthesize:** `-(2 ** 2)`, which is legal JS.
- The *right* operand of `**` may begin with unary minus: `2 ** -3` is `2 ** (-3)` (Python's rule; the right operand of a right-associative level-3 operator parses at a level that admits prefixes).
- Adjacent to a numeric literal, `-42` is still negation applied to the literal `42` — there are no negative literals; `negate(fromNat(42))` folds at compile time for the monomorphic cases, emitting `-42`.
- **Two minus signs are written apart.** `--` begins a comment (Comments §2), so a negation of a negation, or a subtraction of a negative, puts a space or a parenthesis between the signs: `- -x` or `-(-x)`, and `x - -1`. Written together, `x --1` is `x` followed by a comment.

### 6.3 `**` — exponentiation and the `Pow` constraint

`**` is chosen over `^` (Python/JS spelling; `^` is no operator — better absent than meaning XOR to half the audience and power to the other half). `^` is the fail mark at calls and on arrows (Effects §1), never an operator, so `x^(y + 1)` on a non-function takes the `**`/`bxor` redirect (Lexer §10).

**Right-associative, because mathematics says so:** `a ** b ** c` means `a ** (b ** c)` — a tower of exponents is read top-down, i.e. right-to-left, and left association would make the parenthesized form `(a**b)**c = a**(b·c)`, a different and less useful function. Record for the curious implementer: JS and Python happen to agree with math here, so no conflict arises — the JS divergence is only the unary-minus refusal (§6.2).

**`**` is the algebraist's power, and its exponent is an `Int` — by type.** Mathematics has two operations that share the word: the *algebraic* power (exponent in ℤ — repeated multiplication and, where reciprocals exist, its inverse), meaningful at every numeric type and exact wherever the type is; and the *analytic* power (`exp(y·ln x)`, exponent in ℝ), meaningful only where approximation is the contract — at `Float`, through the named door `Float.pow` (Primitive Types §3). `**` is the first alone. The ML family reached this split unanimously — Haskell's `^`/`^^` against a `Floating`-only `**`, F#'s `pown` beside a float-only `**`, Lean's `zpow` against `Real.rpow` — and the split is what lets every instance below be exact and lets most partiality be *typing* rather than a runtime guard.

Elaboration target — a small prelude constraint (edit note to Constraints §7):

```
constraint Pow<a: Num> =
    pow(value: a, exponent: Int) -> a
```

`pow` is not folded into `Num` (it would obligate every `Num` instance forever) nor into `Frac`. The exponent seat is a **concrete `Int` parameter** — the established constraint-member shape of `Num.fromNat` and `Signed.fromInt`, here behind an operator: at `value ** exponent`, the left operand elaborates at the instance subject exactly as the §6.1 family's operands do (the home its expression's values establish where no expectation lands, the written face where one does — Numeric Literals §5.1's lift, which at `**` reaches the **base seat only**), and the right operand is checked at `Int`, excluded from common-type unification. The exponent seat is an ordinary written-`Int` seat, so §5.1 applies *into* it independently: in `a ** b ** c` the right spine is expected at `Int` and runs there — a tower of exponents is `Int` arithmetic over one typed base, which is what right-associativity (§6.2) always meant.

Instances:

| Instance | Semantics | Emission |
|---|---|---|
| `Nat` | exact for `exponent >= 0` within the safe range under Nat's ordinary overflow contract; **`exponent < 0` throws `NegativeExponentFault`** — a fractional result cannot be a `Nat`. *(The guard is new with the `Int` exponent seat: the old homogeneous member's `Nat` exponent refused negatives by type.)* | source member in `stdlib/Nat.hex` — Hexagon guard over the raw-native door key `natPow` |
| `Int` | exact for `exponent >= 0` within the safe range (overflow policy = ordinary Int arithmetic, Primitive Types §2.1); **`exponent < 0` throws `NegativeExponentFault`** — a fractional result cannot be an `Int`, same species of partiality as `Int.div`'s zero check | source member in `stdlib/Int.hex` — Hexagon guard over the raw-native door key `intPow` |
| `Float` | **total.** IEEE 754, native `**`; a negative exponent is an ordinary float reciprocal power. No guard exists to write — every `Int` exponent has a `Float` answer | source member in `stdlib/Float.hex`, the derived restriction of the `Float.pow` door (§6.3.1) |
| `BigInt` | exact; **`exponent < 0` throws `NegativeExponentFault`** (JS `**` on bigints throws `RangeError`; we brand our own — Exceptions edit note §14.2) | source member in `stdlib/BigInt.hex`, the derived restriction of the `BigInt.pow` door (§6.3.1); the derivation converts the `Int` exponent explicitly — JS `**` never mixes `bigint` and `number` |
| `Dec` | exact for non-negative exponents, retaining the base's decimal places multiplied by the exponent; exponent zero returns `1d`. Every negative exponent throws `NegativeExponentFault`; a retained-place product outside the nonnegative `Int` range throws `DecimalPlacesOverflowFault` before unscaled-integer exponentiation (`dec.md` §4) | ordinary source member in `stdlib/Dec.hex` (validation status in `dec.md`) |
| `Rat` | **exact, at either sign.** A negative exponent inverts the base first, so `(2/3) ** -2` is exactly `9/4` — the case `Pow<Int>` structurally cannot serve and `Rat` serves perfectly. `0 ** negative` reaches `Rat`'s ordinary `DivideByZeroFault` through the smart-construction boundary (`rat.md` §4). A fractional exponent is refused **by the type of the seat**, not by any guard — the runtime `FractionalExponentError` this row once carried is deleted with the homogeneous signature that made it reachable | source member in `stdlib/Rat.hex` — exact `BigInt` exponentiation of the canonical top/bottom pair through the `BigInt.pow` door |

The polymorphic case is the ordinary dictionary call. `pow` is also directly callable as a member, like every constraint member — bare, or qualified through a companion, where Modules §5.3's generalisation law decides which face the qualified spelling shows (§6.3.1).

A non-`Int` exponent at `**` — or at the member in any other spelling, `i.pow(2n)`, `Pow.pow(i, 2n)` (#808; Method Syntax §9 row 14) — is a type error with a mandatory fixit (§14.1 family), branched on the exponent's type: at `Float`, "the exponent of `**` is an `Int`; for a fractional exponent at `Float`, use `Float.pow(value, exponent)`"; at `BigInt`, "the exponent of `**` is an `Int`; for a `BigInt` exponent, use `BigInt.pow(value, exponent)`" — the spelling `2n ** 3n` is the fixit's target case; at any other type, the plain seat error with no door named. A door is named only where the base reaches that door's value seat: `f ** 2n` at a `Float` base names no `BigInt.pow`, since `BigInt.pow(f, 2n)` would not compile, and an offer that does not compile is no fixit (the Rewrite Rule).

#### 6.3.1 The two power doors — `Float.pow` and `BigInt.pow`

Two companions declare a wider face of their own `Pow` member — `widens` declarations (Constraints §4.7 owns the form; Modules §5.3's generalisation law is the substance: the declaration accepts every call the member accepts, agrees with it on the shared domain, and the member is its **derived restriction** — one implementation, one written body, each honor block accounting for its member with `pow = widened`):

- **`widens Pow.pow(value: Float, exponent: Float): Float`** in `Float.hex` — the analytic power, total, honestly IEEE (`NaN` edges and all): `Float.pow(2.0, 0.5)` is `√2`'s nearest double. The `Pow<Float>` member is this door restricted to integer exponents — derived, the `Int` seat arriving through the check's certified exact conversion.
- **`widens Pow.pow(value: BigInt, exponent: BigInt): BigInt`** in `BigInt.hex` — the exact power at exponents beyond `Int`'s range, whose useful domain the host defines (`1n`, `0n`, `-1n` bases answer at any non-negative exponent; elsewhere implementation limits apply as they do to all `BigInt` growth); `exponent < 0` throws `NegativeExponentFault` at either face, the guard living once in the one body. The `Pow<BigInt>` member is this door precomposed with the exact `Int -> BigInt` conversion — derived likewise.

The qualified spellings `Float.pow`/`BigInt.pow` and the dot calls `x.pow(y)` denote the doors — the widest face of the one operation (Modules §5.3, Method Syntax §6.1). The operator `**` always elaborates to the member. Companions without a wider power (`Int.hex`, `Nat.hex`, `Rat.hex`) declare no door, and their qualified `pow` spellings denote the members, as uniform access always read.

### 6.4 `//` — writing a fraction

`top//bottom` is the fraction whose top is `top` and whose bottom is `bottom`: a `Rat`, built as `Rat.create(top, bottom)` builds it, in lowest terms with a positive bottom (`rat.md` §3). It is not division — `/` divides (§6.1) — and it is a structural form, not a constraint member (§1.1): no type honors anything to take part, and nothing redefines it. The same spelling takes a fraction apart in a pattern (Pattern Matching §2, `rat.md` §3).

- **Level 5, between unary minus and `*` `/`.** A fraction is written whole before arithmetic reaches it: `half * 1//2` is `half * (1//2)`, `x / 2//3` is `x / (2//3)`, and `1//2 * 3//4` is `(1//2) * (3//4)`. A sign belongs to its side: `-1//3` is `(-1)//3`, and `1//-3` is `1//(-3)`, the right side admitting a prefix as every infix right operand does. `**` binds tighter: `2 ** 3//4` is `(2 ** 3)//4`. Postfix forms bind tighter still, so a dot call on a fraction groups it: `(5//2).round()`.
- **Non-associative and non-chaining.** `1//2//3` is a parse error: "`//` does not chain; a fraction has one top and one bottom — to divide one, write `(1//2) / 3`".
- **The sides are integers.** Each side is a `BigInt` seat, as `Rat.create`'s parameters are: an integer literal there is a `BigInt`, and a `Nat`, `Int` or `BigInt` enters through Numeric Literals §5.1's widening. Each side is its own expression, ending at its seat, and the fraction is one `Rat` value in the expression around it. A side whose type the text decides as `Rat`, `Dec` or `Float` — a decimal literal among them — is refused at that side with the division that was meant: "a fraction's top and bottom are integers, and `r` is a `Rat` — to divide, write `r / 2`"; at a `Dec` side the division is written at `Rat`, `Rat.fromDec(d) / 2`, since `Dec` alone has no exact `/` (Exact Integer Widening §9). A side of any other type is the ordinary seat error.
- **Evaluation.** The top is evaluated, then the bottom, each once, and the fraction is built as `Rat.create` builds it. A zero bottom throws `DivideByZeroFault` when it runs, as `Rat.create` does. A bottom written as a literal zero is refused when the program is compiled (Division & Remainder §12): `1//0` does not compile, and `1//zero` faults when it runs. Nothing else about `//` can fail, and it takes no mark (Effects §3): `Rat.create` is pure, and its fault is no colour.
- **One `Rat`, by identity.** `//` builds and takes apart the prelude's `Rat`, named by identity and never by spelling (Intrinsics §7): a module that declares its own `Rat` hides the name (Modules §5.4), and `1//3` there is still the prelude's fraction. `//` is written only where that `Rat` is seated: not in a prelude module seated before it (Modules §5.5), and not in `Rat.hex`, which builds with its own `create` and reads its own fields, as no machinery needs `Seq` while checking `Seq.hex` (Intrinsics §7).
- **Emission.** A fraction emits the build call a person would write, `Rat.create(1n, 3n)`, reaching the `Rat` module as any prelude companion's call does (Modules §11); a `//` pattern reads the top and bottom as `Rat.top` and `Rat.bottom` return them.

Colleagues. Julia writes a fraction `1//3`, an operator of its own between the bit shifts and multiplication (the manual's precedence table: "Fraction `//` Left"); Hexagon takes Julia's spelling and level, and refuses the chain Julia associates. OCaml's Zarith writes `1 // 3` for "a rational from two `int`s" (`Q.( // )`), at OCaml's multiplicative level. Lean 4 writes `/.` for `Rat.divInt`, at multiplication's own level 70 (§13 records why that level was not taken). Haskell's `%` (`Data.Ratio`) sits at multiplication's level too.

---

## 7. `++` — concatenation and the `Concat` constraint

Binary, level 7 (additive), left-associative. Elaborates to a new prelude constraint (edit note to Constraints §7):

```
constraint Concat<a> =
    concat(x: a, y: a) -> a
```

- **v1 instance: `String`.** Emission for the monomorphic case is JS `+` — readable and exactly right, and safe *because* Hexagon's types prevent the mixed-operand accidents that make JS `+` on strings a hazard.
- **`List(a)` instance owed to the collections spec** — the operator was chosen with lists in mind; nothing here blocks it.
- Left-associativity note for implementers: `a ++ b ++ c` as `(a ++ b) ++ c` is O(n²) if `concat` copies; the collections spec may fuse chained emission (`[...a, ...b, ...c]`). String chains fold into one `+` chain naturally.

Lineage: Haskell, Elm, PureScript, and (as `<>`/append) the broader ML family. Overloading `+` for strings was rejected: `+` is `Num.add` and `String` is not `Num`; keeping algebra and joining as separate operators is both the FP tradition and a genuine diagnostic improvement (`"a" + "b"` errors with "did you mean `++`?" — mandatory fixit, see §14.1).

`++` and `+`/`-` sharing level 7 is harmless in practice — mixing them in one expression is invariably a type error anyway — and saves a table row.

---

## 8. `|>` — the pipe

**Token from F#, semantics from ReScript** — record this loudly, since F# programmers will assume currying semantics. F#'s `x |> f` applies a curried function to its *last*-supplied argument. Hexagon has no currying; its pipe is **first-argument insertion**, a purely syntactic rewrite performed *before* type inference:

```
a |> f(b, c) -- rewrites to f(a, b, c)
a |> f -- rewrites to f(a) (bare form: allowed)
-- show(Signed.negate(x))
x |> Signed.negate |> show
-- Seq.take(Seq.filter(Seq.map(xs, x => x + 1), p), 3)
xs |> Seq.map(x => x + 1) |> Seq.filter(p) |> Seq.take(3)
```

- Left-associative, level 18 (loosest infix — §3.3 covers the two `=>` interaction cases).
- **Desugar shape:** if the right operand is syntactically a call `E(args…)`, rewrite to `E(a, args…)`; otherwise treat the whole right operand as a callee and rewrite to `RHS(a)` (this is what makes the bare form and `a |> (x => x + 1)` work). Because the rewrite precedes inference, the type checker, constraint resolution, and dictionary insertion never know pipes exist.
- **Typing rides the rewritten application** (Functions §4.3): when the bare-form rewrite makes the callee a lambda literal — `a |> (x => …)`, `a |> match …` — that application elaborates its argument before its callee, so the lambda's parameter reads its type off `a`. This is the elaboration schedule only; the evaluation-order footnote below is unchanged.
- *(#355.)* **A pipe stage is a call, so it takes a call mark** (Effects §3). A stage with its own argument list marks that list as any call does: `x |> take!(3)` rewrites to `take!(x, 3)`. The bare form's mark stands at the end of the stage — `x |> save!` — and the rewrite carries it onto the call it builds: `save!(x)`. Every mark and reading rides the same way: `text |> Int.parse^`, `text |> Int.parse?`, `line |> log~`. The stage end is one of the mark's two grammatical seats (Effects §3.2; Lexer §8.1); the checker still never knows pipes exist — it sees the rewritten, marked call.
- **Evaluation-order footnote:** the rewrite moves `a` into argument position, so JS evaluation order runs the callee expression before `a`. Observable only when the callee expression itself has effects; accepted, not worth a temporary.
- The pipe is why the stdlib convention exists: **the first parameter of every stdlib function is the subject being operated on** (ReScript/OCaml order). One data-last straggler breaks every chain it appears in. This convention is normative for the prelude and stdlib specs.
- Emission: pipes have vanished before codegen; the emitted JS is the plain nested calls. When nesting gets deep the emitter may lift intermediates to `const` locals for readability — its call.

---

## 9. `..` — precedence resolved

The Loops spec deferred `..`'s precedence here with recorded intent; that intent is now **decided as recorded**:

- **Level 11: looser than arithmetic and the bitwise operators, tighter than comparison.** `1..n+1` is `1..(n+1)`; `a*2..b*2` is `(a*2)..(b*2)`; `0..n band mask` is `0..(n band mask)` (`bitwise.md` §3.2).
- **Non-associative and non-chaining:** `1..2..3` is a parse error — final phrasing (owed to Loops §10.2): "`..` does not chain; a range has exactly two endpoints."
- Comparisons apply to a `Range` value only via whatever instances `Range` has (`Ord` it has not — Loops §3.6), so the level-11/level-12 boundary almost never matters; it exists so `x in 1..10` reads unambiguously in any future syntax that combines them.

Everything else about ranges — inclusivity, emptiness, `Int`-onlyness, laziness, `Range.up`/`Range.down` — lives in the Loops spec and is not restated.

---

## 10. Postfix forms and suffix construction

Field access, calls, and indexing are all level 1, left-associative, freely
interleaved: `a.b[i].c(x)[1..3]`. Suffix construction is a primary at the
same binding strength, with the restricted parenthesised-primary seat below;
it cannot attach to a call's argument list.

- `.` — field access (records, tuples' `itemN`); also the module-path separator (`Int.div`) — same token, resolved by what the left side names. `e.name(args…)` with a non-uppercase-start `name` and an immediately following argument list is a dot call, decided at the dot (Method Syntax §2.1, §3); `(e.name)(args…)` remains two postfix operations, field access then call.
- `f(args)` — call.
- `(args)name` — suffix construction, a parenthesised primary followed immediately by a pattern name (Pattern Declarations §3.2, §14). An optional trailing mark or reading (`!`, `^`, `~`, `?`, `~?`) belongs to construction before any following postfix operation is read. To mark a call on a constructed function, group it: `((x)factory)!(y)`.
- `xs[i]` — indexing; `xs[lo..hi]` — slicing (any `Range`-valued expression is legal between the brackets, not just a literal `..`). **Semantics deferred to the collections/indexing spec**; the standing decisions this table must not contradict: indexing is 1-based, out-of-bounds `xs[i]` throws `IndexFault`, and whether a slice clamps or throws is that spec's open question. This spec contributes only the grammar: `[` after a primary expression is postfix indexing, never a list literal — the lexer/parser distinguish by position, and `[1..10]` in expression-head position is reserved for whatever the collections spec decides literals look like.

---

## 11. `if … then … else`

The conditional is an **expression**, this spec owns it fully, and the Loops spec's by-reference use of "the `if` condition's grammar" (for `while`) resolves here.

### 11.1 Condition

Bare expression, no required parentheses, must be `Bool` — no truthiness, and the diagnostic for a non-`Bool` condition never suggests coercion. (Parentheses are of course *allowed*; they're just parentheses.) The condition runs from `if` to its `then`, the head's closing word, and may be carried across lines up to it: a line deeper than the conditional's item continues it, and brackets hold it open (Lexer & Layout §2.4). `while` inherits exactly this, per the Loops spec's reference, with `do` for its closing word. The condition is consumed directly — the emitted JS branches on the `Bool` value itself (§11.4), an elimination without `match` that is **licensed by the representation pin** (§4.5; Unions §1/§8 carry the carve). *(License recorded 2026-07-29, #147.)*

### 11.2 Mandatory clauses

```
if condition then trueExpression else falseExpression
```

`then` is mandatory, always. An indented line after the condition carries the
condition on (§11.1), so an `if` whose condition meets anything but `then` —
the end of its item, or a token that cannot continue it — is a parse error,
reported at the `if` (§15). An `if` without `else`
is legal **sugar for `else ()`**: the parser inserts a unit false branch, so
every compiler representation from Parsed onward still carries both branches —
the sugar exists only in source text. The whole form then checks as usual,
which forces the `then` branch to `Unit`. An else-less `if` whose `then`
branch is not `Unit` is a type error with a mandatory fixit: *"an `if`
without `else` produces `Unit`; its `then` branch is `String` — add an
`else` branch to produce a value."* The doctrine is unchanged: every
conditional is an expression with a value on every path — the omitted
branch's value is `()`.

Dangling `else` needs no new grammar: eats-to-the-right (§3.2) makes the
inner conditional of `if c1 then if c2 then a else b` claim the `else`, so
an `else` always attaches to the nearest unmatched `then`; parenthesize the
inner conditional to override. The relaxation does not extend to `match` —
there is no implicit `Unit` arm, and exhaustiveness is untouched. (Lineage:
this is the F# rule for else-less `unit` conditionals, adopted July 2026 on
re-examination of the original strict decision; Statements §10.3 records
the reversal.)

Eats to the right (§3.2): `expr2` extends as far as possible, so `1 + if c then a else b` is `1 + (if c then a else b)` and `if c then a else b + 1` is `if c then a else (b + 1)` — the `else` arm ate the `+ 1`. Chained: `if c1 then a else if c2 then b else c` nests rightward with no special grammar. Both arms are parts of one expression tree (Numeric Literals §5.1's expression home, #1062) and meet at its home: a landed expected type where it is concrete (Functions §4.3's forwarding), otherwise the widest type the tree's values establish — established `Nat` through `Num.fromNat`, established `Int` through `Signed.fromInt`, established `BigInt` through `FromBigInt.fromBigInt`, a decimal-point literal by promotion — in either arm order. Outside the tower each arm meets a landed type that leaves it nothing to fill in at its own turn, so an arm that cannot meet it is refused where it stands, in either arm order — several in one report, the first labelled with the others (Functions §4.3, Numeric Literals §6, #1107). The whole form has the home as its type; `match` and `try` arms join identically.

### 11.3 Canonical formatting

A conditional of up to 60 code points, with or without `else`, stays on one line (Canonical Layout §15):

```
if isTall then 5 else 6
```

Otherwise, `then` stays on the condition line and each branch is an indented block:

```
if condition then
    trueExpression
else
    falseExpression
```

This multiline spelling is canonical for a conditional wider than 60, for one
that holds another conditional, and wherever a branch takes more than one line.
The formatter never collapses it, since it keeps the author's line breaks
(Canonical Layout §1), and with Apply width limits on it writes it for a
conditional on one line that is wider than 60 or holds another (Canonical
Layout §3.5, §15). A block arm's value is its final expression per the standard
block rule.

A branch that begins with brackets spread over lines opens them on its `then`
or `else` line instead. Its closing bracket begins the line after its contents,
at that line's indentation, and an `else` that follows begins the line after it
(Canonical Layout §9.4 rule 4; `notes/canonical-formatting-and-naming.md` H11,
whose example shows `else {`).

A condition too long for one line is carried on at two levels, each carried-on
line beginning with its operator, and `then` ends the condition's last line
(Canonical Layout §5.1, §9.4). The branch is measured from the `if`'s line, not
from the line where the condition ends (Canonical Layout §5.3), unless it opens
brackets on the `then` line, which are measured from that line (Canonical Layout
§5.2, §9.4 rule 4):

```
if configured and connected
        and notExpired(session) then
    start(session)
```

`then` may also begin a line of its own, at its item's column or deeper, as
OCaml writes it (Lexer & Layout §2, §2.4). That spelling is legal but not
canonical: the canonical `then` ends the condition's last line, where it shows
that the branch follows.

`else if` is syntactically `else` whose expression is another mandatory-`then`
conditional; there is no dedicated construct. A chain is never written on one
line (Canonical Layout §15), and canonically keeps each `else` and its `if`
together on a line. Align each `else if` and the final `else` with the first
`if`, and indent each branch body one level:

```hexagon
if leftProduct < rightProduct then
    Ordering.Less
else if leftProduct > rightProduct then
    Ordering.Greater
else
    Ordering.Equal
```

This layout keeps a chain of alternatives at one indentation level. It changes
no association rule: each `else if` starts the preceding conditional's false
branch, and the final `else` belongs to the last conditional. Writing the nested
conditional beneath a separate `else` remains legal, but is not canonical for a
chain. A false branch with preceding statements remains an ordinary block.

An effect-position conditional canonically uses the else-less form:

```
if delayed then print("Order delayed")
```

Writing the desugared `else ()` explicitly is legal but not canonical — the
sugar exists exactly so the unit ceremony is never written. A conditional
that produces a value always writes both branches (its else-less spelling
is a type error per §11.2, not a style choice).

### 11.4 Emission

Value position: JS ternary `c ? a : b` when both arms are single expressions — the readable choice; statement-lift to `if/else` with a `let` when an arm contains statements. Statement/`Unit` position: plain JS `if`/`else if`/`else`; an else-less source conditional emits an else-less JS `if` — the inserted `()` branch is erased, never a synthetic `else`. `iff`/`implies` inside conditions emit per §4.

---

## 12. `:=` — grammatical placement

Semantics live in Statements/Blocks/Mutability (`var`-only target, `Unit`-typed, monomorphic). Grammar, fixed here: `:=` is the loosest binding form of all and **non-associative** — `x := y := z` is a parse error ("`:=` does not chain; assignment produces `Unit`"), independently of the type error it would also be. The RHS admits eats-right forms bare: `x := if c then a else b` and `f := (n) => n + 1` parse as expected. A line ending in `:=` opens a block, as a line ending in a binding's `=` does, and the RHS is that block (Lexer & Layout §2.1). Compound assignment (`+=` and family) remains rejected per the Statements spec; the revisit bar recorded there is unchanged.

---

## 13. Rejected alternatives (do not re-litigate without new information)

| Rejection | Reasoning |
|---|---|
| `&&`, `||`, `!` | Words-only logic (§1.2). One spelling, no Ruby-style dual-precedence trap. `&&`/`||` are lex errors with fixits; `!` as *negation* gets the same `not` redirect, parser-selected since #355 made `!` the call-mark token (§1.2). |
| `not` above comparisons (early-draft position) | §3.1. `not a == b` must mean `not (a == b)`; Python/Lean position adopted. |
| `iff` as desugared double implication | §4.3. Under single-evaluation it never short-circuited anyway; Boolean equality is the same truth table with simpler everything. |
| Symbolic implication `==>` | Words-only rule; visual collision with `=>`. |
| User-defined/custom operators, operator overloading | Permanent identity decision (§1.1). Operators are fixed sugar for constraint members; extensibility lives in `honor`. |
| `%` operator | Modulo has two live conventions (floored/truncated); a symbol hides the choice, a name documents it. `Int.mod` (floored) is the way. |
| `^` for power | Means XOR to the C/JS audience, power to the math audience — unresolvable; `**` chosen, and `^` is no operator: it is the fail mark (Effects §1), a call-mark and arrow token only. |
| `+` overloaded for string concatenation | `+` is `Num.add`; joining is `++`/`Concat` (§7). Diagnostic fixit covers the JS habit. |
| Left-associative `**` | Math reads exponent towers right-to-left (§6.3). |
| JS's `-2 ** 2` SyntaxError | Hexagon parses it as `-(2 ** 2)`, the mathematical reading (§6.2); emission parenthesizes. |
| Direction-mixed comparison chains (`a < b > c`) | §5.3; error with split-into-`and` fixit. |
| Chaining `!=` | §5.3; `a != b != c` universally misread as "all distinct." |
| `pow` as a `Num` member | Would obligate every `Num` instance forever; separate `Pow` constraint (§6.3). |
| Homogeneous `pow(x: a, y: a)` (the original member shape) | Retired for the `Int` exponent seat (§6.3). One signature straddled two operations — algebraic power (ℤ exponent, every type) and analytic power (ℝ exponent, `Float` only) — and every runtime guard `Pow` ever carried patched that seam; at `Rat` the seam demanded a `FractionalExponentError` for exponents the algebra almost never serves. The ML family splits the two unanimously (Haskell `^`/`^^` vs `**`, F# `pown`, Lean `zpow` vs `rpow`); the heterogeneous member makes the fractional-exponent refusal *typing* and leaves the analytic power to the `Float.pow` door. |
| Perfect-power extraction for rational power (succeed when an exact root exists) | Rejected permanently, in any spelling — the operator's typing now forecloses the fractional exponent, and the rejection equally forecloses any **named** door (`Rat`-exponent `pow`, `root`, `sqrt` over `Rat`). Success would be a number-theoretic property of the base's prime factorization, so meaning-preserving rewrites would move the throw boundary: a perfect-power product succeeds where its refactored factors throw twice. Algebra must commute with definedness (friendly-numerics tenet 5); an exponent's integrality is a statable operand predicate — now a type — a factorization is not (§6.3). |
| Symbolic bitwise and shift operators (`&`, `\|`, `^`, `~`, `<<`, `>>`, `>>>`) | The bitwise operations are the words of `bitwise.md` §3; shifts are named calls; `^` and `~` are marks, never operators (Effects §1), and `\|` stays with unions and patterns (`bitwise.md` §10). |
| Comparison operators as four primitive members | Superseded by single `Ord.compare` (§5.1): one obligation, derived totality, no double evaluation. |
| `//` at Lean's level, with `*` and `/` (`/.` is `infixl:70` in Lean 4 core, as `*` and `/` are) | At multiplication's level `half * 1//2` would group as `(half * 1)//2`, and `x / 2//3` as `(x / 2)//3`, whose top is a division; the level between unary minus and `*` reads both as written (§6.4). Wherever the text decides the operands' types, every program Lean's level accepts, this level accepts with the same value: the grouping moves only a whole-number factor between the top and the outside, and `(a * b)//c` equals `a * (b//c)`. They part where only inference gives an operand its type: `let half(x) = x * 1//2` takes a `BigInt` at Lean's level and a `Rat` at this one, so a call such as `Vector.map(bigs, half)` with `bigs : Vector(BigInt)` compiles under the first and is refused under the second. Julia's level was ruled for the reading (#1542). |
| Julia's left-associative `//` | Julia reads `1//2//3` as `(1//2)//3`, its `//` also dividing a fraction. Here both sides are integers, so a chain would put a fraction where a top must be an integer; it is refused as a chain, `/` named, as `..` refuses a range of three endpoints (§6.4, §9). |

*(A certain two-character coalescing operator from the early draft was also considered and does not exist.)*

---

## 14. Edit notes to existing specs

### 14.1 Diagnostics owed elsewhere
- **Loops §10.2:** final phrasing for `1..2..3` is "`..` does not chain; a range has exactly two endpoints" (§9).
- **Loops §4:** the `while` condition grammar reference resolves to §11.1 here.

### 14.2 Exceptions spec
- Add **`NegativeExponentFault`** to the fault registry (thrown by the `Nat`/`Int`/`BigInt` instances on `exponent < 0` — and by the `BigInt.pow` door; the `**` operator reaches it through those instances). Same branding scheme (`$hex` carrying the declaring module per #488, `name` discriminant) as `IndexFault`/`DivideByZeroFault`. *(#344: its declared home is `stdlib/Pow.hex`.)*

### 14.3 Constraints spec §7 (prelude listing)
- Add `Pow<a: Num>` with member `pow(value: a, exponent: Int) -> a`; instances `Nat`, `Int`, `Float`, `BigInt`, `Rat` (§6.3); the `Float.pow`/`BigInt.pow` doors generalise their members (§6.3.1, Modules §5.3).
- Add `Concat<a>` with member `concat(x: a, y: a) -> a`; instance `String` in v1, `List` owed to collections (§7).

### 14.3a Primitive Types — `Int.div`/`Int.mod` convention REOPENED (deep-dive owed before v1)

The floored convention recorded as decided in Primitive Types §2 is **downgraded to leaning**. Euclidean semantics (result always in `[0, |n|)` — Lean 4, Dart, Boute) is now a live contender on math-first grounds; floored (Knuth, Python) remains the other candidate; truncated (JS `%`) remains rejected by both camps. The deep-dive must settle: (a) floored vs Euclidean for `Int.mod`/`Int.div` and `BigInt` mirrors — they differ only when the divisor is negative; (b) whether both families ship under distinct names (Haskell `div`/`mod` + `quot`/`rem`, Elm `modBy`/`remainderBy`); (c) confirmation that no operator spelling returns with the decision (this spec's §13 `%` rejection is *not* reopened — the ambiguity survey is the reason it exists). Until the deep-dive lands, no spec may cite a specific `Int.mod` result on negative operands.
- ~~`Bool` standard constraints must include `Eq` (load-bearing for `iff` — §4.3) alongside `Show`; `Ord Bool` remains that spec's call.~~ **Discharged 2026-07-29, #147:** the fiat constraint list this note targeted (Primitive Types §4) is deleted — `Bool` is now the prelude union `union Bool derives (Eq, Ord, Show, Hash) = False | True` (Unions §8), so the `Eq` instance `iff` needs is carried by the `derives` clause itself, and `Ord` is settled by declaration order. The requirement survives; its address moved.
- §5.3's "string concatenation" of interpolation chunks may now be described as `Concat`-backed conceptually; codegen unchanged (template literals).

### 14.5 Stdlib/DESIGN conventions
- Normative: **first parameter is the subject** across the entire stdlib (§8). One straggler breaks pipes.

---

## 15. Diagnostics checklist

| Situation | Error / fixit |
|---|---|
| `!` in prefix-expression position | "Hexagon spells logical negation `not`" — parser-selected since #355 made `!` the call-mark token (Lexer §8.2/§10; a mark outside its grammatical seats gets Effects §9's mark-position error) |
| `^` or `~` in prefix or infix position, and `x^(y)` on a callee that is not a function | the `**` (power), `bxor` and `bnot` redirects, parser-selected: `^` and `~` are the fail and never-fails marks (Effects §1), tokens only in a mark's seats (Lexer §8.3/§10) |
| `&&` / `\|\|` | lex error: "use `and` / `or`" |
| Non-`Bool` operand to logic ops, or an `if`, `while` or `assert` condition | ordinary type error; **never** suggest truthiness or coercion |
| `a < b > c` | "comparison chains cannot mix `<` and `>`; split into `a < b and b > c`" |
| `a != b != c` | "`!=` does not chain; write the pairwise comparisons explicitly" |
| Relational op on a union without `Ord` | "ordering is not defined for union `Shape`" |
| `==` on functions | "functions have no `Eq` instance" |
| `"a" + "b"` | type error + fixit "did you mean `++`?" (mandatory) |
| `intA / intB` | type error + fixit pointing at `Int.div` / `Int.mod`, and at a written `Float` or `Rat` face for real division (Numeric Literals §5.1's lift; the same rider on the member's other spellings — Method Syntax §9 row 15, #808) |
| `decA / decB` with no `Rat` home | "type `Dec` has no `Frac` instance; write a `Rat` type, or use `Dec.divide` with a place count" (Exact Integer Widening §9) |
| `1//2//3` | "`//` does not chain; a fraction has one top and one bottom — to divide one, write `(1//2) / 3`" (§6.4) |
| A `//` side that is a `Rat`, `Dec`, or `Float` (a decimal literal among them) | "a fraction's top and bottom are integers, and `r` is a `Rat` — to divide, write `r / 2`"; at a `Dec` side the division is written at `Rat`, `Rat.fromDec(d) / 2` (§6.4) |
| `//` with nothing to its left; a syntax error after a `//` on its line | the parser's two comment refusals, Comments §3.1: "a fraction needs a top; for a comment, write `--`", and the note "for a comment, write `--`" added to the syntax error |
| `1//0`: a bottom written as a literal zero | "a fraction's bottom is never zero, so `1//0` has no value; write the bottom that was meant", with the note "a fraction's bottom written as a literal is checked when the program is compiled" (§6.4; Division & Remainder §12.5) |
| `r / 0` at `Rat`, in any spelling: a divisor written as a literal zero | "division by zero: `r / 0` has no value; write the divisor that was meant", with the note "a divisor written as a literal is checked when the program is compiled" (§6.1; Division & Remainder §12.5) |
| A zero bottom or `Rat` divisor not written as a literal | runtime `DivideByZeroFault`, "Rat.create: bottom is zero" or "Rat.divide: divisor is zero" (§6.1, §6.4) |
| `1..2..3` | "`..` does not chain; a range has exactly two endpoints" |
| Eats-right form in non-final operand position | parse error + "parenthesize the `if` / lambda / `match`" (or the loop, the `attempt`, the `assume` or the `assert`, §3.2) |
| `if` whose condition meets anything but `then`: the end of its item, or a token that cannot continue it, such as a deeper line meant as the branch (§11.2; Lexer & Layout §2.4) | parse error at the `if` + "`if` requires `then`; write `if condition then` before the indented true branch", with a fixit ending the condition's last line with `then`; the lines the condition took in draw no report of their own |
| Else-less `if` whose `then` branch is not `Unit` | type error + fixit "an `if` without `else` produces `Unit`; its `then` branch is `String` — add an `else` branch to produce a value" |
| `x := y := z` | "`:=` does not chain; assignment produces `Unit`" |
| `**` at `Nat`/`Int`/`BigInt` with negative exponent (and `BigInt.pow` likewise) | runtime `NegativeExponentFault` |
| non-`Int` exponent at `**` (`x ** 0.5`, `2n ** 3n`) — and at the member's other spellings (`i.pow(2n)`, `Pow.pow(i, 2n)`; #808) | type error, mandatory fixit branched on the exponent's type — `Float.pow` for a `Float` exponent, `BigInt.pow` for a `BigInt` one, the plain seat error otherwise (§6.3) |
| Bitwise and logic spellings crossed (`p band q` at `Bool`, `x and y` at `Int`); JavaScript's `&`, `\|`, `^`, `~`, `<<`, `>>`, `>>>` | `bitwise.md` §9 owns the rows: each refusal offers the other family's spelling or the named shift |

---

## 16. Decisions log

| Decision | Where |
|---|---|
| Operators are fixed sugar for constraint members; no user operators, no overloading, permanently | §1.1 |
| Words-only logic; `&&`/`\|\|` are lex errors with fixits; prefix-position `!` keeps the `not` redirect, parser-selected (#355 — `!` is the call-mark token) | §1.2 |
| Math-first precedence; small unnumbered-gap table, 1 = tightest, numbers non-load-bearing | §1.3, §3 |
| `not` below comparisons, above `and` (Python/Lean position; draft position rejected) | §3.1 |
| `=>`/`if`/`match` eat to the right; legal bare as final operand, parse error elsewhere | §3.2 |
| `\|>` loosest infix, just above the eats-right family | §3.3 |
| `and`/`or` primitive short-circuit → `&&`/`\|\|`; `implies` = `not a or b`, right-assoc | §4.1 |
| `iff` = Boolean equality (`equals` at `Bool` → `===`); both operands always evaluated; draft short-circuit claim struck | §4.3 |
| Relational four elaborate via single `Ord.compare`; native-operator fast path mandatory for primitives — `Float` excepted, whose relational four always take the total `compare` (the NaN-freedom licence retired, #808/#810) | §5.1 |
| `==` elaborates to `Eq.equals`; `!=` elaborates to defaultable `Eq.notEquals` | §1.1, §5.1 |
| Chains: directionally consistent families {`<`,`<=`,`==`} / {`>`,`>=`,`==`}; `!=` never chains | §5.3 |
| Single-evaluation rule: duplicated operands bound once, left-to-right, invisible temporaries | §5.4 |
| `**` level 3, right-assoc (math); tighter than unary minus on its left, admits it on its right; JS's `-2**2` SyntaxError not adopted, emission parenthesizes | §6.2–6.3 |
| `Pow<a: Num>` member is `pow(value: a, exponent: Int)` — the algebraic power; `Nat`/`Int`/`BigInt`/`Dec` throw `NegativeExponentFault` on a negative exponent, `Float` is total over it, `Rat` exact at either sign (a zero base with a negative exponent excepted — `DivideByZeroFault`, `rat.md` §4); a fractional exponent is a type error; analytic power = the `Float.pow` door, `BigInt` exponents = the `BigInt.pow` door (both `widens` declarations, their members the derived restrictions, qualifiable-not-bare — Constraints §4.7) | §6.3, §6.3.1 |
| `++` = `Concat.concat`; level 7 with `+`; `String` in v1, `List` owed; `+` on strings rejected with fixit | §7 |
| Pipe: F# token, ReScript first-arg semantics, pre-inference rewrite; bare `a \|> f` = `f(a)`; subject-first stdlib convention normative | §8 |
| `..` level 11 (looser than arithmetic and the bitwise operators, tighter than comparison), non-assoc, non-chaining | §9 |
| Postfix `.`/call/`[]` level 1; indexing/slicing semantics deferred to collections spec | §10 |
| Every `if` requires `then`; else-less `if` = sugar for `else ()` (forces `Unit` `then` branch; F# rule, adopted July 2026 reversing the original strict decision); canonical for effect conditionals; canonical multiline form keeps `then` on the condition line and indents branches; condition = bare `Bool` expr, inherited by `while` by reference | §11 |
| *(#1573)* The condition runs from `if` to its closing word `then` and may be carried across lines up to it, by deeper lines and open brackets (Lexer & Layout §2.4); canonically carried on at two levels with `then` ending its last line, a `then` beginning a line legal but not canonical; `while` takes the same condition with `do`; a loop's body on its head's line joins the eats-right family | §3, §3.2, §11, §15 |
| `:=` loosest, non-associative, does not chain | §12 |
| `Bool` is a prelude union (#147): §4's operands are union values, `True`/`False` the only spellings; the native logic/condition emissions are licensed by the Unions §6.2 representation pin; `Bool` is the sole exception to Unions §1's match-only elimination | §4.5, §11.1 |
| *(#808)* At a primitive representation every spelling of an operator-backed member emits the operator's lowering verbatim; `**` at the guarded instances and `compare` keep the call | §1.1, §5.1; Constraints §6.1 |
| *(#1542)* `//` writes a fraction: a structural form that builds and takes apart the prelude's `Rat`, by identity, through `Rat.create`, `top` and `bottom`; level 5, between unary minus and `*` `/` (Julia's level, ruled over Lean's); non-associative and non-chaining; both sides integers at `BigInt` seats, a `Rat`, `Dec` or `Float` side refused with `/` named; a zero bottom faults at run time; the table is 18 levels | §3, §6.4, §13 |
| Bitwise words `band`/`bor`/`bxor` (contextual) and `bnot` (hard) elaborate to `Bitwise`; Lean levels — `bnot` 2 above `**`, `band` 8 > `bxor` 9 > `bor` 10 between additive and `..`; the table is 18 levels; `Bitwise` is a tower rung, so `Nat`/`Int`/`BigInt` operands meet at the wider home and a written face lifts (`bitwise.md` §5.1) | §1.1, §3; `bitwise.md` |
| *(#1545)* A bottom of `//`, or a divisor of `/` at `Rat`, written as a literal zero is refused when the program is compiled, as at every exact division (Division & Remainder §12); a zero the text does not write faults at run time | §6.1, §6.4, §15 |
| *(#1666)* `assert` joins the eats-to-the-right forms, as `assume` did (Exceptions §8.7): it checks everything to its right, and there is no `\|> assert`; §3.3's pipe example names the program's own `check` | §3, §3.2, §3.3, §15 |

---

## 17. Acceptance tests (golden: parse tree, inferred type, emitted JS)

```
-- (a) Precedence tour
a < b and c or d implies e iff f
--  ((((a < b) and c) or d) implies e) iff f
--  emits: ((a < b && c) || d ? e : true) === f   — implementer may prefer
--         (!( (a<b&&c) || d ) || e) === f; either is acceptable readable JS

-- (b) not below comparisons (the fixed footgun)
not a == b -- not (a == b) → emits !(a === b)
not a and not b or c -- ((not a) and (not b)) or c → (!a && !b) || c

-- (c) Chains: single evaluation, short-circuit, direction rule
1 <= f(x) <= 10 -- let _m = f(x); 1 <= _m and _m <= 10
a < b > c -- ERROR: mixed-direction chain (fixit: split)
a != b != c -- ERROR: != does not chain

-- (d) iff evaluates both sides, once each
sideA() iff sideB() -- emits sideA() === sideB(); both effects run

-- (e) implies short-circuits
False implies loop() -- True; loop() not evaluated → !false || loop()

-- (f) Exponentiation, the math way
2 ** 3 ** 2 -- 2 ** (3 ** 2) = 512
-2 ** 2 -- -(2 ** 2) = -4 → emits -(2 ** 2)
2 ** -3 -- Float: 0.125; Int: NegativeExponentFault at runtime
2 ** 10 -- Int 1024 → emits Int.pow(2, 10)

-- (g) Concatenation
-- s.concat(t) and Concat.concat(s, t) at String emit what s ++ t emits: s + t (#808; Constraints §6.1)
"foo" ++ "bar" ++ s -- String → emits "foo" + "bar" + s
"a" + "b" -- ERROR: String is not Num; did you mean `++`?

-- (h) Pipe, including both => interaction cases
xs |> Seq.map(x => x + 1) |> Seq.take(3) -- Seq.take(Seq.map(xs, x => x + 1), 3)
x |> Signed.negate |> show -- show(Signed.negate(x))
let f = x => x |> g -- lambda body is the whole pipe: f = x => g(x)

-- (i) Range precedence
1..n+1 -- 1..(n + 1)
a*2..b*2 -- (a * 2)..(b * 2)
1..2..3 -- ERROR: `..` does not chain

-- (j) if eats right; short inline form
1 + if c then a else b -- 1 + (if c then a else b) → 1 + (c ? a : b)
if c then a else b + 1 -- else arm is (b + 1)

-- (k) Canonical multiline form
let clamp(x, lo, hi) =
    if x < lo then
        lo
    else
        if x > hi then
            hi
        else
            x
-- clamp : (Int, Int, Int) -> Int  (at an Int call site)

-- (l) := grammar
total := if c then a else b -- fine; RHS is the eats-right if
x := y := z -- ERROR: `:=` does not chain

-- (m) Bitwise levels (bitwise.md §11 carries the full set)
flags band mask == 0 -- (flags band mask) == 0
a bor b bxor c band d -- a bor (b bxor (c band d))
bnot x ** 2 -- (bnot x) ** 2; -x ** 2 stays -(x ** 2)

-- (n) Fractions (§6.4)
half * 1//2 -- half * (1//2), at half : Rat
x / 2//3 -- x / (2//3)
1//2 * 3//4 -- (1//2) * (3//4) = 3/8
-1//3 -- (-1)//3
1//-3 -- 1//(-3) = -1/3
2 ** 3//4 -- (2 ** 3)//4 = 2/1
(5//2).round() -- 3n; the dot call needs the parentheses
let third = 1//3 -- Rat → emits Rat.create(1n, 3n)
1//2//3 -- ERROR: `//` does not chain
r//2 -- ERROR at r : Rat: to divide, write `r / 2`
1.5//2 -- ERROR: a fraction's top and bottom are integers — write `1.5 / 2`
1//0 -- ERROR: a fraction's bottom is never zero, so `1//0` has no value
1//zero -- DivideByZeroFault when it runs, after `let zero = 0`
let q: Rat = 1 / 0 -- ERROR: division by zero: `1 / 0` has no value
let x: Float = 1 / 0 -- Infinity: `Float` is not checked

-- (o) A condition carried across lines (§11.1; Lexer & Layout §2.4)
if ready
        and not stale then -- one condition: the deeper line carries it on to `then`
    run()
if (ready and
        not stale) then -- brackets hold the condition open as well
    run()
if ready
    run() -- ERROR at the `if`: `if` requires `then`
```
