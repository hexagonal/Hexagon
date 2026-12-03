# Hexagon Compiler

This folder contains the beginning of `hexc`, the Hexagon compiler.

The platform-neutral TypeScript core now includes shared source coordinates,
structured diagnostics, the complete physical lexer, and the indentation layout
pass. Forty-one vertical compiler slices now carry the public pipeline through `Source.File -> Lexed.File
-> LaidOut.File -> Parsed.Module -> Resolved.Module -> Typed.Module -> Core.Module ->
Emitted output` for a deliberate language subset.

The initial parser supports module and nested block items, `let` and local `var` bindings,
module-level exports, function-header sugar and lambdas, directly recursive `fun`
bindings plus nested tuple and structural-record patterns, primitive, tuple, structural-record,
and declared union annotations, tuple and structural-record literals with construction
punning, immutable record spread updates, payload union declarations and constructor
patterns, primitive and negative Int/String/Bool pattern literals, Unit, nested
or-patterns with shared bindings, and as-patterns,
guarded match arms, direct tuple/record matching, inclusive ranges, `while`, `for..in`
over `Range` and `String`, and
string interpolation, mandatory-`then` inline and multiline `if`, calls, field access,
indexing, assignment, generic unions, nominal records, exception declarations and
guarded full-pattern `try`/`catch` arms, completed user constraint declarations and honors, implied type
declarations and ground bindings, `derive` and declaration-header `derives`, explicit
constrained binders, `Seq(a)`, relative imports, explicit right-associative function
types with zero, one, or many parameters, and the complete operator precedence table.
Compiler-known primitive companions provide the decided `Int`/`BigInt`
`div`/`mod`/`quot`/`rem`/`gcd` families, `BigInt.lcm`, and `Float.mod`/`rem`;
the Hexagon-written `stdlib/Rat.hex` module is their first exact-arithmetic client.
Whole-project checking now transports coherent instances across imports, and ESM
emission exposes only reserved evidence handles for dependent Hexagon modules. The
Playground uses that boundary to compile and execute the canonical `Rat` source as
the first member of its deliberately provisional fundamental stdlib.
Transparent parameterized type aliases, qualified type paths, opaque record and union
exports, and module-level `extern` imports with named, aliased, default, effect, value,
function, and opaque-type declarations are also implemented. Receiver members, classes,
and enums remain later FFI slices and receive targeted diagnostics.

The initial resolver assigns stable symbols to sequential `let` bindings, directly
recursive `fun` bindings, local `var` bindings, loop-head patterns, and lambda parameters. It implements lexical block scopes
and head-binder shadowing, resolves primitive, tuple, record, and union annotations, and
assigns stable identities to generic unions, nominal records, their constructors,
exception constructors, constraint members, and imported bindings. It
diagnoses illegal `let` self-reference, unknown names and types, rebinding, duplicate
parameters, mutable-capture rejection, alias cycles, and calls made before a recursive
function's captured sequential values are available. Function declarations in one block
form a mutual-recursion group.
Relative named, aliased, namespace, and effect imports plus nominal companion lookup
are implemented, including qualified type syntax and opaque imported representations.
Implied type names have owner-relative
scope inside their constraint and instances; attempted v1 references outside those
owners receive implied-type-specific diagnostics.

The initial checker implements the Hindley–Milner core with private union-find
variables, inferred and explicitly annotated n-ary function types, structural tuple and open-row record types,
generic nominal union and record types, nested constructor-payload and record-pattern binding,
primitive literal, Unit, structural, nested or-, and as-patterns, guarded arms,
irrefutable single-constructor and exhaustive Bool/closed-union or-pattern
destructuring, payload-sensitive exhaustive union/Bool/Unit matching with
structural catch-all enforcement,
let-generalisation, the
value restriction, lambda monomorphism, primitive types, integer defaulting,
operator and interpolation constraints, tuple and record access, exact/open record
annotations with anonymous or named additional-field tails, immutable record updates,
conditionals, calls, monomorphic assignment, inclusive `Range`, `while`, and
concrete `Range`/`String`/`Seq(a)` iteration,
first-argument pipe insertion, and block sequencing. Typed syntax records an
immutable type for every expression and a scheme for every binding. Declarations,
generic call-site evidence, explicit and inferred constraints, required-member user
constraints, base constraints, inherited defaults, coherent ground and parameterized
instances, nominal derivation, concrete implied type substitution, the
projection-bearing constraint binder ban, concrete exception payloads, guarded full-pattern
exception handling, imported schemes, and nominal dot-call
resolution. Type variables written in function annotations are rigid during
definition checking while still collecting inferred constraints; explicit
constraint lists reject body demands they do not entail rather than silently
strengthening. Exported values require type annotations; exported functions
require annotated parameters and results plus explicit maximal constraint lists,
with entailed base constraints rejected as redundant. Exported signatures cannot
expose private nominal or foreign types, and imported opaque
records reject construction, field access, destructuring, and updates outside their home
module. Extern signatures are monomorphic, annotation-driven, and checked for their
implemented boundary adaptations. The public dictionary ABI and later FFI validation
remain future slices. Primitive annotations
constrain inference and are erased after checking rather than leaking into Core.
Direct recursion uses one monotype inside its own body and generalizes only after
the recursive knot closes.

Spec-linked semantic conformance tests live under `src/conformance`; the first
Functions cases exercise rigid declared type variables and written-constraint
completeness through the compiler's public pipeline.

The initial elaborator receives pipes already rewritten to calls, removes grouping
and overloadable operator syntax, turns
integer conversion and interpolation into explicit semantic operations, selects
primitive or dictionary evidence, lowers derived logic, and preserves comparison
chains as a single-evaluation Core form. The Core IR remains typed and
source-attributed without copying JavaScript syntax. Generic calls carry their
trailing evidence explicitly; forms awaiting checker support remain later slices.

The experimental emitter produces deterministic readable ESM and `.d.ts` text
without performing filesystem writes. It emits private and exported bindings,
functions, blocks, primitive operations, dictionary-backed generic bodies,
conditionals, interpolation, tuple arrays and positional indexing, record objects
and field access, nullary union strings, tagged payload unions and their
single-constructor and exhaustive or-pattern destructuring, compact `switch`
matches and ordered guarded/literal/structural/nested-or-pattern tests, semantic helpers,
short-circuiting comparison chains,
and recursive `fun` bindings as hoisted function declarations, generic nominal data,
branded real-`Error` exceptions with nested guarded handlers and implicit rethrow,
constraint dictionaries, imported ESM graphs, local mutation as
JavaScript `let`/assignment, replayable iterable ranges and memoized lazy sequences,
generator-backed `Seq.iterate`/`map`/`filter`/`take`, `while`, and native
`for..of` loops for Range/String/Seq iteration. Module-level foreign bindings emit direct
ESM imports; `Seq` results and values receive one stable boundary adapter, while `Unit`
results discard the foreign return value. Implied type bindings are checked and
then erased; their term members remain ordinary dictionary fields. Exported constrained functions receive
direct dictionary-free fundamental editions, with deterministic names, collision
diagnostics, and byte-counted generated regions. Declarations cover
exported primitives, tuples, structural records, discriminated payload unions and
their constructors, nominal records, exceptions, unconstrained polymorphic functions,
and fundamental specializations. Exported aliases remain named TypeScript aliases;
opaque records and unions receive collision-safe private-symbol brands without exporting
their constructors. Exported opaque foreign types receive the same collision-safe
brand treatment, and exported foreign values and functions retain their declared signatures.
Every emitted module carries a source map (`spec/source-maps.md`). The conditional generic
constrained edition, public dictionaries, richer types, and the finalized portable target
profile remain later emission slices.

Documentation comments (`spec/doc-comments.md`, ruling #191) run the length of the
pipeline as metadata. The lexer classifies `{-- ... -}` trivia at the opener; the
parser groups the comments into blocks, attaches each to the declaration its next
physical code token begins, and reports the hard errors for the ones that document
nothing; the module carries what attached, keyed by the documented declaration's
span, so no pass between them can branch on documentation. Emission turns it into
JSDoc at the seats that correspond — the emitted binding in the `.js`, the
`export declare`, type declaration, materialized constructor, or record property in
the `.d.ts` — escaping JavaScript's block closer and inventing no seat where none
exists. A line comment is never documentation, and `///` is refused as `//` is. The attachment
also records the *names* a reader would point at to ask what each block says —
the one name most forms introduce, every binder of a destructuring `let`, and
for an `honor` block the constraint in its head, the only name it writes. Those
are the key `queries/documentation.ts` gives the editor services: hover and
completion show doc content at every documentable position (§8), including the
local binders and `honor` members that reach neither emitted artifact.

A tool that shows a module's TypeScript faces for inspection shows its
`Emitted.Declarations` text, the shipped `.d.ts` itself (FFI Part 1 §8.3
obligation 6). Private bindings reach no declaration file; a tool that shows them
shows the JavaScript, which `emitJavaScript` writes with private fundamental
editions included when `previewPrivateSpecializations` asks for them.

The compiler API supports explicit source-file roots through
`compileProject(files, { roots: [file.id] })`. It checks the selected modules and
their required dependencies, while discovery, syntax and module-identity
diagnostics still cover the supplied project sources. Selecting a file selects
all modules declared in it. Omit `roots` to retain whole-project compilation;
interactive analysis sessions continue to use that mode.

`CompiledProject.roots` maps explicit root file identities and source paths to
declared module names and output layout addresses. Writers must handle ordinary
modules, `runtimeDeclarations` and `runtimeGlobals`. The executable
and declaration smoke test is `node scripts/test-root-selection.mjs` after a
compiler build. The [Node CLI](../cli/README.md) uses this API to provide the
`hexc check` and `hexc build` commands.

Development commands, run from this folder:

```text
npm ci
npm run check
npm test
npm run build
```

- [Roadmap](ROADMAP.md)
- [Global naming doctrine](architecture/naming.md)
- [Readability and commenting doctrine](architecture/readability-and-comments.md)
- [Testing doctrine](architecture/testing.md)
- [Implementation and environment](architecture/environment.md)
- [Compilation roots and running modules](architecture/compilation-roots.md)
- [JavaScript target doctrine](architecture/javascript-target.md)

The implementation language is TypeScript 7 or later.
