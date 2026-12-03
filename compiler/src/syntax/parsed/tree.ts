/**
 * Parsed syntax records grammatical structure without resolving names or
 * attaching types. The first-round tree covers the expression-and-binding
 * slices implemented by the parser; recovery nodes preserve useful
 * structure after syntax errors without pretending invalid input is valid.
 */

import type { FollowingArrow } from "../../support/arrows.js";
import type * as Diagnostics from "../../support/diagnostics.js";
import type * as Source from "../../support/source.js";
import type { Documentation } from "../../support/documentation.js";
import type { ForeignLiteral } from "../../support/foreign-literal.js";

/**
 * A module's declared name — the header's own text (Modules §2.1, #829).
 *
 * Dotted names are one name, not a path: `text` is the whole spelling
 * (`Render.Geometry`) and `segments` its uppercase-start parts, which the
 * first-segment rule (Modules §2.2) reads and nothing else does.
 *
 * `declared` is false for the name a **headerless** file recovers under — the
 * basename derivation the fixit offers (§2.1). The derivation serves the fixit
 * only; a false flag is how every later pass knows the file said nothing.
 */
export interface ModuleName {
  readonly text: string;
  readonly segments: readonly Name[];
  readonly span: Source.Span;
  readonly declared: boolean;
}

/**
 * A refused import head, as `Module.refusedImportAliases` records it: the alias
 * the head's own rewrite would bind, and where the head stands.
 */
export interface RefusedImportHead {
  readonly alias: string;
  readonly span: Source.Span;
}

export interface Module {
  readonly kind: "Module";
  readonly fileId: Source.FileId;
  /**
   * The aliases a **refused import head** would bind under its own rewrite —
   * `Geometry` for `import geometry`, `Geo` for `import geometry as geo`.
   *
   * A refused head is an `ErrorItem`: it binds nothing, so uses below it draw
   * Modules §5.1 rule 1's unbound-alias report. What that report must not do is
   * carry an applied edit inserting the same line the head's own rewrite
   * already offers — "that line already offered, and the seats below it carry
   * none" (§5.1). Nothing else can say which line that is: the head is gone
   * from the tree by the time the resolver walks it, and the rewrite's spelling
   * is the parser's own derivation.
   *
   * The head's **span** travels with the alias because §5.1's suppression is
   * positional — *the seats below it* — so a seat has to be able to ask where
   * the head stands, not merely whether one exists.
   */
  readonly refusedImportAliases: readonly RefusedImportHead[];
  /** This module's declared name (Modules §2.1) — its identity (§1). */
  readonly name: ModuleName;
  readonly items: readonly Item[];
  readonly comments: readonly Source.Comment[];
  /**
   * Documentation attached to this module's declarations
   * (`spec/doc-comments.md` §4), keyed by the documented declaration's
   * span start. Metadata: no pass between the parser and emission reads
   * it, and none may branch on it.
   */
  readonly docs: readonly Documentation[];
  readonly span: Source.Span;
  readonly diagnostics: readonly Diagnostics.Diagnostic[];
  /**
   * Whether the parser read the file's code as written, the file's as
   * `diagnostics` is: the lexer, layout and parser reported no error but a
   * doc comment's, which is about the comment, and each empty honor's missing
   * block, which the missing-members fill writes. A fill that writes into a
   * block reads the block as the parser did, so it is offered only here.
   */
  readonly readAsWritten: boolean;
}

export type Item =
  | ImportItem
  | ExternBlockItem
  | ExternImportItem
  | LetItem
  | VarItem
  | LetPatternItem
  | FunItem
  | TypeAliasItem
  | RecordItem
  | ExceptionItem
  | ConstraintItem
  | HonorItem
  | PatternDeclarationItem
  | PatternAliasItem
  | UnionItem
  | ExprItem
  | ErrorItem;

export interface ExternBlockItem {
  readonly kind: "ExternBlock";
  readonly specifier: string;
  readonly declarations: readonly ExternDeclaration[];
  readonly span: Source.Span;
}

export interface ExternImportItem {
  readonly kind: "ExternImport";
  readonly specifier: string;
  readonly span: Source.Span;
}

/** FFI Part 5 §1's receiver member forms (#982). */
export type ReceiverConvention = "method" | "get" | "set" | "new";

export type ExternDeclaration =
  | ExternFunDeclaration
  | ExternLetDeclaration
  | ExternTypeDeclaration;

interface ExternDeclarationFields {
  readonly exported: boolean;
  readonly default: boolean;
  readonly foreignName?: Name;
  readonly localName: Name;
  readonly span: Source.Span;
}

export interface ExternFunDeclaration extends ExternDeclarationFields {
  readonly kind: "ExternFun";
  /**
   * FFI Part 5's receiver calling convention (#982), present on a `method`,
   * `get`, or `set` row and absent on a `fun`. The row is otherwise a callable
   * extern row of the `fun` shape — typed, checked and exported alike — whose
   * first parameter the emitter makes the JavaScript receiver.
   */
  readonly convention?: ReceiverConvention;
  /** A `static` member of an `extern class` (FFI Part 5 §6.3). */
  readonly static?: true;
  /**
   * The `extern class` row this member was declared in (§6), present on its
   * members and nothing else — the class whose type an instance member's subject
   * must be, and whose constructor object `new` and `static` rows reach.
   */
  readonly owner?: ExternTypeDeclaration;
  /**
   * The declared binders, present only inside the reserved boundary (#370,
   * `spec/intrinsics.md` §3.4): an intrinsic row may carry constraint brackets,
   * and the bounds are what make it an ordinary constrained function. A foreign
   * extern is refused before this is recorded, so the field is a boundary fact
   * as much as a syntactic one.
   *
   * Absent when the row wrote no brackets — the common case, and the only one
   * before #370.
   */
  readonly typeParameters?: readonly TypeParameter[];
  readonly parameters: readonly Parameter[];
  /**
   * The row's **outer arrow** — the effect contract every callable extern row
   * writes, foreign and intrinsic alike (FFI Part 4 §4.5, #869; Effects §6.1).
   * A row is a contract with no body to infer from, so the arrow stands where
   * an implementation header writes `:`, exactly as a constraint member header
   * does.
   *
   * Absent is `->`, the trusted purity claim; `constant` is `->!`, the honest
   * arrow for the unknown; `linked` is `>->`, the declared conduit, which seats
   * one colour variable at this arrow and at every `>->` the signature writes.
   * A row whose parameters carry no `>->` takes Effects §4.4's inlet-less
   * refusal at the arrow.
   */
  readonly effect?: ArrowEffect;
  /** The arrow token itself, so §4.4's refusal and a fixit can stand on it. */
  readonly arrowSpan?: Source.Span;
  readonly returnAnnotation: TypeAnnotation;
}

export interface ExternLetDeclaration extends ExternDeclarationFields {
  readonly kind: "ExternLet";
  readonly annotation: TypeAnnotation;
}

export interface ExternTypeDeclaration extends ExternDeclarationFields {
  readonly kind: "ExternType";
  readonly default: false;
  /**
   * Present when the row is an `extern class` header (FFI Part 5 §6.1): the type
   * is the class's, and its constructor object is what `new` and `static`
   * members reach. `default` is §6.4's default-export class, which has no
   * foreign name.
   */
  readonly foreignClass?: { readonly default: boolean };
  /**
   * The declared type parameters, present only inside the reserved boundary
   * (#927, `spec/intrinsics.md` §3.3): an intrinsic `type` row declares a
   * compiler-implemented type, and its arity is what §4.2 verifies against the
   * inventory. A foreign extern `type` stays monomorphic (FFI Part 4 §12.4), so
   * the field is a boundary fact as much as a syntactic one.
   *
   * Absent when the row wrote no list — arity 0, which §3.3 spells that way.
   *
   * Each carries its **variance claim** by the opaque-declaration rule (§3.3):
   * absent is the empty claim and means invariant, and a written `+`/`-` is a
   * claim §4.2's parametricity obligation holds the lowering to, trusted rather
   * than verified — there is no representation for §6.3 to check it against.
   */
  readonly parameters?: readonly DeclaredTypeParameter[];
}

export interface LetItem {
  readonly kind: "Let";
  readonly exported: boolean;
  readonly name: Name;
  readonly annotation?: TypeAnnotation;
  /**
   * The binder list written on the name when no parameter list follows —
   * `let alias<a: Show>: (a) -> String = describe` (Functions §4.2, #1047). A
   * header form's list lives on the lambda the parser builds, never here.
   */
  readonly typeParameters?: readonly TypeParameter[];
  readonly value: Expr;
  /**
   * The members a `widens` declaration names at its head (Constraints §4.7,
   * #546) — present exactly on a `widens` item, absent on every `let`.
   *
   * A `widens` declaration *is* a module-level term binding, so it takes the
   * binding item's shape rather than one of its own; what marks it is this
   * field and the name, which is **derived** from the last segment of the paths
   * rather than written. `name` therefore has no leading spelling to point at
   * and carries the member path's own span.
   */
  readonly widens?: readonly WidensTarget[];
  readonly span: Source.Span;
}

/**
 * One `Alias.member` path at a `widens` head (Constraints §4.7).
 *
 * The qualification is a **module alias** — the only kind there is (§2.2: no
 * constraint-specific namespace exists) — which is what lets the reach doctrine
 * self-enforce where no alias is in scope.
 */
export interface WidensTarget {
  readonly module: Name;
  readonly member: Name;
  readonly span: Source.Span;
}

/**
 * An `import` names a module and binds it, and nothing smaller (Modules §3,
 * #762, #829). One binding form reaches this tree — `import Geometry`,
 * `import Render.Geometry as Geo` — so the item carries the written module
 * name and the alias directly and there is no form to discriminate: the path
 * form, the named list, the namespace glob, the former `import module` head,
 * and the effect import are all refused in the parser, and none of them
 * survives as a shape a later pass has to read.
 *
 * There is no specifier. A module's name is its identity (Modules §1), and the
 * path of the file holding it means nothing to the language; the specifier the
 * emitter writes is computed from the two modules' names (§11.2).
 */
export interface ImportItem {
  readonly kind: "Import";
  readonly module: ModuleName;
  readonly alias: Name;
  readonly span: Source.Span;
}

export interface VarItem {
  readonly kind: "Var";
  readonly name: Name;
  readonly annotation?: TypeAnnotation;
  readonly value: Expr;
  readonly span: Source.Span;
}

export interface LetPatternItem {
  readonly kind: "LetPattern";
  readonly exported: false;
  readonly pattern: Pattern;
  /**
   * The binding's annotation, `let p: T = e` (Pattern Matching §6.3): the
   * value's expected type, a supplying seat and the home of its conversions,
   * whatever the left side is. A type written *inside* the pattern is a typed
   * pattern instead, and converts nothing (§2.9).
   */
  readonly annotation?: TypeAnnotation;
  readonly value: Expr;
  readonly span: Source.Span;
}

/**
 * The head of a `fun` block — the keyword alone, or carrying its §4.2 binder
 * list — shared by **reference** across every member the block declares
 * (Functions §7.3, #700).
 *
 * The head binds no name, so `id` is what every later pass groups on: two
 * adjacent blocks are two heads and never one group, which is the whole of the
 * adjacency-run retirement. `typeParameters` is the block's binder list — one
 * list, whose variables are one rigid each, scoped over every member — and is
 * absent on a bare head.
 */
export interface FunBlockHead {
  readonly id: number;
  readonly typeParameters?: readonly TypeParameter[];
  /** The head as written, for the diagnostics that must locate a nameless site. */
  readonly span: Source.Span;
}

export interface FunItem {
  readonly kind: "Fun";
  readonly exported: boolean;
  readonly name: Name;
  readonly value: LambdaExpr;
  /**
   * The block this member was written in, absent on the fused spelling
   * (Functions §7.3). A fused `fun f(…) = …` *is* the one-member block, so
   * absence is a fact about the spelling and never about the semantics — only
   * the diagnostics that name a repair read it.
   */
  readonly block?: FunBlockHead;
  readonly span: Source.Span;
}

export interface TypeAliasItem {
  readonly kind: "TypeAlias";
  readonly exported: boolean;
  readonly name: Name;
  readonly parameters: readonly Name[];
  readonly annotation: TypeAnnotation;
  readonly span: Source.Span;
}

/**
 * A type parameter as written in a declaration head, sigil included
 * (Declarations Preamble §2.1, Modules §4.2.1; closure doc
 * `decisions-ml-dialect-generalization-2026-08.md` §6.1).
 *
 * `claim` is absent for a bare parameter, and absent is the *empty claim* —
 * invariant. The two spellings must not both exist, or a reader has to ask
 * which one means what (§6.2).
 */
export interface DeclaredTypeParameter {
  readonly name: string;
  readonly claim?: "co" | "contra";
  /** The parameter as written, sigil included, for a report or an edit. */
  readonly span: Source.Span;
}

export interface UnionItem {
  readonly kind: "Union";
  readonly exported: boolean;
  readonly opaque: boolean;
  readonly name: Name;
  readonly parameters: readonly Name[];
  readonly declaredParameters: readonly DeclaredTypeParameter[];
  readonly derives: readonly Name[];
  readonly constructors: readonly Constructor[];
  /**
   * The **literal `extern enum`** marker (Foreign Enums §2.4): this declaration
   * was written `extern enum T = "up" as Up | …` at module scope, so its
   * constructors carry `literal` values and its runtime representation is those
   * values rather than Unions §6's tagged objects.
   *
   * The form is an ordinary nominal union everywhere the name, the constructor
   * namespace, matching, exhaustiveness and derivation are concerned — which is
   * why it takes the union item's own shape rather than one of its own. Only
   * emission and the `.d.ts` face read this marker.
   */
  readonly externEnum?: true;
  /**
   * The **object-reading** `extern enum`'s foreign source (Foreign Enums §2.1,
   * §3): the block's module specifier and the named export holding the enum
   * object. Present exactly when `externEnum` is set and the declaration was
   * written inside an `extern from` block rather than as §2.4's module-scope
   * literal head — which is what tells the two forms apart everywhere one has
   * to test which it is reading.
   *
   * The constructors of such a declaration carry `foreignName` where a literal
   * enum's carry `literal`; a union has this field exactly when its
   * constructors have that one.
   */
  readonly foreign?: ForeignEnumSource;
  readonly span: Source.Span;
}

/** Where an object-reading `extern enum` reads its members from (§2.1). */
export interface ForeignEnumSource {
  /** The enclosing `extern from` block's module specifier. */
  readonly specifier: string;
  /** The named export holding the enum object — `Key` in `enum Key as Direction`. */
  readonly name: Name;
}

export interface RecordItem {
  readonly kind: "RecordDeclaration";
  readonly exported: boolean;
  readonly opaque: boolean;
  readonly name: Name;
  readonly parameters: readonly Name[];
  readonly declaredParameters: readonly DeclaredTypeParameter[];
  readonly derives: readonly Name[];
  readonly fields: readonly RecordTypeField[];
  readonly span: Source.Span;
}

export interface ExceptionItem {
  readonly kind: "Exception";
  readonly exported: boolean;
  /**
   * Written with `fault` rather than `exception` (Exceptions §2): one grammar,
   * two kinds of throw. The head word is the declaration's truth; the name's
   * `Fault` ending, enforced both ways, is how the kind shows at every use.
   */
  readonly fault: boolean;
  readonly name: Name;
  readonly slots: readonly ConstructorSlot[];
  readonly span: Source.Span;
}

export interface ConstraintItem {
  readonly kind: "ConstraintDeclaration";
  /**
   * `export constraint` (Modules §4.1): the constraint name **and** its members
   * cross. One flag for both, because they are one declaration — §6.5's "an
   * exported constraint crosses as a reference to its declaration".
   */
  readonly exported: boolean;
  readonly name: Name;
  readonly subject: Name;
  readonly baseConstraints: readonly Name[];
  readonly impliedTypes: readonly ConstraintImpliedType[];
  readonly members: readonly ConstraintMember[];
  readonly span: Source.Span;
}

export interface ConstraintImpliedType {
  readonly name: Name;
  readonly span: Source.Span;
}

export interface ConstraintMember {
  readonly name: Name;
  readonly parameters: readonly Parameter[];
  readonly returnAnnotation: TypeAnnotation;
  /**
   * The header's **outer arrow** — the contract (Effects §13.1, #867). Absent
   * is `->`, exactly as on a `FunctionType`; `constant` is `->!`, the licence
   * for an instance to perform effects; `linked` is `>->`, the member's own
   * effect variable, quantified at the member and instantiated per call
   * (Effects §13.4).
   */
  readonly effect?: ArrowEffect;
  /** The arrow token itself, so §4.4's refusal and a fixit can stand on it. */
  readonly arrowSpan?: Source.Span;
  readonly defaultValue?: LambdaExpr;
  readonly span: Source.Span;
}

export interface HonorItem {
  readonly kind: "Honor";
  readonly constraint: ConstraintReference;
  readonly typeParameters: readonly TypeParameter[];
  readonly subject: TypeAnnotation;
  readonly derived: boolean;
  readonly impliedTypes: readonly HonorImpliedType[];
  readonly members: readonly HonorMember[];
  /**
   * The honor group this instance is an item of (Constraints §4.8, #1227):
   * absent for a lone `honor`, the fused spelling of the one-item group.
   */
  readonly group?: HonorGroup;
  readonly span: Source.Span;
}

/** An honor group's identity and extent: its items are one knot (§4.8). */
export interface HonorGroup {
  readonly id: number;
  /** From the `honor` head to the group's close. */
  readonly span: Source.Span;
}

/** A named view, optionally paired with its construction direction (#834). */
export interface PatternDeclarationItem {
  readonly kind: "PatternDeclaration";
  readonly exported: boolean;
  readonly name: Name;
  /** Absent exactly for an unheaded private declaration. */
  readonly head?: PatternDeclarationHead;
  readonly members: readonly PatternDeclarationMember[];
  readonly span: Source.Span;
}

export interface PatternDeclarationHead {
  readonly typeParameters?: readonly TypeParameter[];
  readonly components: readonly PatternComponent[];
  readonly result: TypeAnnotation;
  readonly span: Source.Span;
}

export interface PatternComponent {
  readonly name: Name;
  readonly annotation: TypeAnnotation;
  readonly span: Source.Span;
}

export type PatternDeclarationMember = PatternViewMember | PatternBuildMember;

export interface PatternViewMember {
  readonly kind: "PatternView";
  readonly name: Name;
  readonly value?: LambdaExpr;
  readonly delegate?: PatternDelegate;
  readonly span: Source.Span;
}

export interface PatternBuildMember {
  readonly kind: "PatternBuild";
  readonly name: Name;
  readonly value?: LambdaExpr;
  readonly delegate?: PatternDelegate;
  readonly span: Source.Span;
}

/** The one name grammar a pattern alias or delegation line admits. */
export interface PatternDelegate {
  readonly qualifier?: Name;
  readonly name: Name;
  readonly span: Source.Span;
}

export interface PatternAliasItem {
  readonly kind: "PatternAlias";
  /** Retained for the resolver to refuse `export pattern p = M.p`. */
  readonly exported: boolean;
  readonly name: Name;
  readonly target: PatternDelegate;
  readonly span: Source.Span;
}

export interface HonorImpliedType {
  readonly name: Name;
  readonly annotation: TypeAnnotation;
  readonly span: Source.Span;
}

export interface HonorMember {
  readonly name: Name;
  /**
   * The member's body, absent exactly on an accounting line (`pow = widened`),
   * whose "RHS" is the contextual keyword rather than an expression
   * (Constraints §4.7). The member itself is then **derived** from the module's
   * `widens` declaration — the resolver's post-pass supplies the lambda — so
   * every later pass still reads one.
   */
  readonly value?: LambdaExpr;
  /** The span of the `widened` keyword on an accounting line (§4.7). */
  readonly widened?: Source.Span;
  readonly span: Source.Span;
}

export interface Constructor {
  readonly name: Name;
  readonly slots: readonly ConstructorSlot[];
  /**
   * The JavaScript value this member names, on a **literal `extern enum`**
   * (Foreign Enums §2.4) and on nothing else. Present on every constructor of
   * such a declaration and absent on every constructor of an ordinary `union`,
   * which is what `UnionItem.externEnum` says once for the whole declaration.
   */
  readonly literal?: ForeignLiteral;
  /**
   * The foreign **property** this member reads, on an object-reading `extern
   * enum` (Foreign Enums §2.1) and on nothing else — `ARROW_UP` in `ARROW_UP as
   * Up`. Present on every constructor of such a declaration, which is what
   * `UnionItem.foreign` says once for the whole declaration; a constructor
   * carries this or `literal`, never both.
   */
  readonly foreignName?: Name;
  readonly span: Source.Span;
}

export interface ConstructorSlot {
  readonly name?: Name;
  readonly annotation: TypeAnnotation;
  readonly span: Source.Span;
}

export interface ExprItem {
  readonly kind: "ExprItem";
  readonly expression: Expr;
  readonly span: Source.Span;
}

export interface ErrorItem {
  readonly kind: "ErrorItem";
  readonly span: Source.Span;
}

export interface Name {
  readonly text: string;
  readonly startClass: "non-upper" | "upper";
  readonly span: Source.Span;
}

/**
 * A constraint reference as written — `Ord`, or `Geo.Ord` (Modules §3.3) — a
 * `Name` whose `text` carries the whole spelling, dot included, which is what
 * the resolver keys the module-alias lookup on.
 *
 * The one thing the spelling does **not** carry is where the qualifier stops,
 * and Modules §5.1 rule 1 needs that twice over: its reports underline the
 * qualifier, and its repair deletes the qualifier and its dot. The text cannot
 * be re-measured for either, because `Geo . Ord` is legal spacing and
 * normalizes to the same eleven characters — so both ranges are recorded here,
 * by the one place that saw both tokens.
 */
export interface ConstraintReference extends Name {
  /**
   * Where the qualifier stands — the `Geo` and the `Geo.` of `Geo.Ord`
   * (`Source.Qualification`) — or `undefined` where the reference is bare and
   * there is nothing to underline or drop.
   */
  readonly qualification?: Source.Qualification;
}

export type Pattern =
  | BindingPattern
  | WildcardPattern
  | UnitPattern
  | IntegerPattern
  | DecPattern
  | FloatPattern
  | TermSpellingPattern
  | ErrorPattern
  | StringPattern
  | VectorPattern
  | TuplePattern
  | RecordPattern
  | OrPattern
  | AsPattern
  | TypedPattern
  | DeclaredPattern
  | ConstructorPattern;

export interface BindingPattern {
  readonly kind: "Binding";
  readonly name: Name;
  readonly span: Source.Span;
}

export interface WildcardPattern {
  readonly kind: "Wildcard";
  readonly span: Source.Span;
}

export interface UnitPattern {
  readonly kind: "Unit";
  readonly span: Source.Span;
}

export interface AsPattern {
  readonly kind: "As";
  readonly pattern: Pattern;
  readonly name: Name;
  readonly span: Source.Span;
}

/**
 * A typed pattern, `(p: T)` (Pattern Matching §2.9): `p` at the written type,
 * a static claim that tests and converts nothing.
 *
 * Inside a pattern's parentheses every element is `pattern (: Type)?`, as an
 * expression's is (Ascription §2.1), so a tuple component's type shares the
 * tuple's parentheses: `(p1: T1, p2)`. The span says which: a typed pattern in
 * parentheses of its own spans them, and one sharing a tuple's starts where
 * its pattern does (`isBareTypedPattern`), as an ascription's does.
 */
export interface TypedPattern {
  readonly kind: "Typed";
  readonly pattern: Pattern;
  readonly annotation: TypeAnnotation;
  readonly span: Source.Span;
}

/**
 * Whether a typed pattern shares its parentheses with a tuple's components
 * (`(n: BigInt, d)`) rather than standing in its own (`((n: BigInt), d)`).
 */
export function isBareTypedPattern(pattern: TypedPattern): boolean {
  return pattern.span.start.offset === pattern.pattern.span.start.offset;
}

/** `(p1, …, pn)name`, whose name resolves in the pattern namespace (#834). */
export interface DeclaredPattern {
  readonly kind: "Declared";
  readonly components: readonly Pattern[];
  readonly name: Name;
  /**
   * The fraction pattern `p1 // p2` (Pattern Matching §2.10): a language form
   * that takes the prelude's `Rat` apart, carried as a declared pattern whose
   * two components are the sides and whose `name` is the `//` token. The
   * resolver ties it to the prelude's `Rat` by identity, never by spelling.
   */
  readonly fraction?: true;
  readonly span: Source.Span;
}

export interface OrPattern {
  readonly kind: "Or";
  readonly alternatives: readonly Pattern[];
  readonly span: Source.Span;
}

// #147: no `BooleanPattern`. `True`/`False` are nullary constructors, so
// they are `ConstructorPattern`s like `None`.
export interface IntegerPattern {
  readonly kind: "Integer";
  readonly decimal: string;
  /** A non-decimal literal's source form, sign included, without suffix (`-0xFF`). */
  readonly written?: string;
  /** Present for the monomorphic `n`-suffixed form. */
  readonly bigint?: true;
  readonly span: Source.Span;
}

export interface DecPattern {
  readonly kind: "Dec";
  readonly coefficient: string;
  readonly decimalPlaces: number;
  readonly span: Source.Span;
}

export interface StringPattern {
  readonly kind: "String";
  readonly value: string;
  readonly span: Source.Span;
}

/**
 * A `Float` literal pattern (Pattern Matching §2.5, #894) — the permanent ban
 * lifted once `Eq<Float>` was settled as SameValueZero (Decisions Batch §1).
 *
 * Both halves of Lexer §5's token ride along: the `value` is the correctly
 * rounded binary64, which is the literal's identity for coverage (§7.2), and
 * the `spelling` is what the arm test emits, exactly as an expression-side
 * `Float` literal does. A negative literal carries its sign in both (the token
 * never does — §2.5's signed-literal rule is the parser's).
 */
export interface FloatPattern {
  readonly kind: "Float";
  readonly spelling: string;
  readonly value: number;
  readonly span: Source.Span;
}

/**
 * A **term's spelling** written in pattern position (Pattern Matching §2.5,
 * §12) — `Float.nan`, `Helper.zero`, `-Float.infinity`.
 *
 * A qualified name in a pattern is a constructor's spelling, and one whose last
 * segment is non-uppercase-start is no constructor's: the parser refuses the
 * form and builds this node so that the *message* can be selected once names
 * resolve — the value sentence where the segment names a term, "module `Rat`
 * does not export `zilch`" where it names nothing, and Modules §5.1 rule 1's
 * report where the qualifier binds no module alias. `negated` is the `-` a
 * reader wrote before it, which rides the value sentence and is dropped by the
 * other two, which name no value.
 */
export interface TermSpellingPattern {
  readonly kind: "TermSpelling";
  readonly qualifier: Name;
  readonly name: Name;
  readonly negated: boolean;
  readonly span: Source.Span;
}

/**
 * A pattern that **failed to parse** (Pattern Matching §7.3's fourth tier).
 *
 * The refusing seat has usually already reported. A position-dependent refusal
 * may instead carry what the checker needs to finish its message. Either way this
 * stands where the pattern would have, so the arm survives into the tree. Coverage
 * reads it as `_` and reachability never lets it shadow an arm below it — "a report
 * fires only for cases that stay missing under every repair of the broken pattern"
 * — which is the whole reason a refused arm is kept rather than dropped.
 */
export interface ErrorPattern {
  readonly kind: "Error";
  /** A bare integer outside Int range, whose repair depends on this pattern's type. */
  readonly oversizedInteger?: string;
  readonly span: Source.Span;
}

export interface VectorPattern {
  readonly kind: "Vector";
  readonly elements: readonly Pattern[];
  readonly rest?: { readonly pattern?: Pattern; readonly index: number; readonly span: Source.Span };
  readonly span: Source.Span;
}

export interface TuplePattern {
  readonly kind: "Tuple";
  readonly elements: readonly Pattern[];
  readonly span: Source.Span;
}

export interface RecordPattern {
  readonly kind: "Record";
  readonly fields: readonly RecordPatternField[];
  readonly span: Source.Span;
}

export interface RecordPatternField {
  readonly name: Name;
  readonly pattern: Pattern;
  readonly span: Source.Span;
}

export interface ConstructorPattern {
  readonly kind: "Constructor";
  /**
   * The module a qualified constructor pattern reaches through — Modules §3.3's
   * `Geo.Circle(r)`, and the declaring prelude module's own name for a prelude
   * constructor (`Prelude.Less`, `Option.Some(v)`). Absent for the bare form.
   *
   * The escape hatch §5.4's constructor occlusion depends on: a module whose own
   * `union` has taken `Less` over still has to be able to match an `Ordering`.
   */
  readonly qualifier?: Name;
  readonly name: Name;
  readonly arguments: readonly Pattern[];
  readonly span: Source.Span;
}

export interface NamedType {
  readonly kind: "NamedType";
  readonly qualifier?: Name;
  readonly name: Name;
  /**
   * A placeholder the **parser** minted where a type could not be parsed and
   * the fault was already reported *(#867)*. The resolver stands down on it:
   * "unknown type `Invalid`" names a spelling no writer wrote, and one typo
   * owes one diagnostic.
   */
  readonly synthesized?: boolean;
  readonly span: Source.Span;
}

export interface AppliedType {
  readonly kind: "AppliedType";
  readonly qualifier?: Name;
  readonly constructor: Name;
  readonly arguments: readonly TypeAnnotation[];
  readonly span: Source.Span;
}

export interface TypeVariable {
  readonly kind: "TypeVariable";
  readonly name: Name;
  readonly span: Source.Span;
}

export interface TupleType {
  readonly kind: "Tuple";
  readonly elements: readonly TypeAnnotation[];
  readonly span: Source.Span;
}

export interface RecordType {
  readonly kind: "Record";
  readonly fields: readonly RecordTypeField[];
  readonly open: boolean;
  readonly tail?: Name;
  readonly span: Source.Span;
}

export interface RecordTypeField {
  readonly name: Name;
  readonly annotation: TypeAnnotation;
  readonly span: Source.Span;
}

/**
 * How a function type's arrow was written (Effects §2). Absent means `->` —
 * silent on both colours, and the silent *demand*.
 *
 * The following arrows (`linked` is `>->`; `support/arrows.ts` names the
 * rest) pass colours through: on each, the join of the callbacks the
 * signature has been handed by the time the arrow runs (§2.2). Where the
 * signature has no inlet for a colour to link to, the arrow is not re-read as
 * anything but refused, at the arrow (§4.4). The marked arrows are named for
 * their marks (Effects §1's alphabet): `bang` is `->!`, which marks both
 * colours, `tilde` is `->~`, the world colour, and `caret` is `->^`, the fail
 * colour.
 */
export type ArrowEffect = FollowingArrow | CallMark;

export interface FunctionType {
  readonly kind: "Function";
  readonly parameters: readonly TypeAnnotation[];
  readonly result: TypeAnnotation;
  /** Absent for `->`; see `ArrowEffect`. */
  readonly effect?: ArrowEffect;
  /** The arrow token itself, so a face fixit can replace exactly it. */
  readonly arrowSpan?: Source.Span;
  readonly span: Source.Span;
}

/** A type hole, `_` (closure doc `decisions-ml-dialect-annotations-2026-08.md`). */
export interface HoleType {
  readonly kind: "Hole";
  /**
   * The written constraint list of a constrained hole — `_ : Show`,
   * `_ : (Eq, Show)` — empty for a bare `_` (closure doc §4.4). A hole is the
   * only type operand that admits the suffix; the list itself is Functions
   * §4.2's, parsed by the sub-grammar binder lists use.
   */
  readonly constraints: readonly ConstraintReference[];
  readonly span: Source.Span;
}

export type TypeAnnotation =
  | NamedType
  | AppliedType
  | TypeVariable
  | TupleType
  | RecordType
  | FunctionType
  | HoleType;

export interface Parameter {
  readonly name: Name;
  readonly annotation?: TypeAnnotation;
  readonly span: Source.Span;
}

export type Expr =
  | NameExpr
  | UnitExpr
  | IntegerExpr
  | BigIntExpr
  | DecExpr
  | FloatExpr
  | StringExpr
  | VectorExpr
  | TupleExpr
  | RecordExpr
  | GroupExpr
  | AscriptionExpr
  | BlockExpr
  | LambdaExpr
  | IfExpr
  | WhileExpr
  | ForExpr
  | MatchExpr
  | TryExpr
  | BodyFormExpr
  | AssertExpr
  | CallExpr
  | PatternConstructionExpr
  | AccessExpr
  | IndexExpr
  | UnaryExpr
  | BinaryExpr
  | ComparisonExpr
  | AssignmentExpr
  | ErrorExpr;

export interface NameExpr {
  readonly kind: "Name";
  readonly name: Name;
  readonly span: Source.Span;
}

export interface UnitExpr {
  readonly kind: "Unit";
  readonly span: Source.Span;
}

// #147: no `BooleanExpr`. `True`/`False` are constructor *names*, so they are
// ordinary `Name` references; the reserved words `true`/`false` never reach a tree.
export interface IntegerExpr {
  readonly kind: "Integer";
  readonly decimal: string;
  /** A non-decimal literal's separator-free source form, without suffix (`0xFF`; `bitwise.md` §8). */
  readonly written?: string;
  readonly span: Source.Span;
}

export interface BigIntExpr {
  readonly kind: "BigInt";
  readonly decimal: string;
  /** A non-decimal literal's separator-free source form, without suffix (`0xFF`; `bitwise.md` §8). */
  readonly written?: string;
  readonly span: Source.Span;
}

export interface DecExpr {
  readonly kind: "Dec";
  readonly coefficient: string;
  readonly decimalPlaces: number;
  readonly span: Source.Span;
}

export interface FloatExpr {
  readonly kind: "Float";
  readonly spelling: string;
  readonly value: number;
  readonly span: Source.Span;
}

export interface StringExpr {
  readonly kind: "String";
  readonly parts: readonly StringPart[];
  readonly span: Source.Span;
}

export type StringPart = StringText | StringInterpolation;

export interface StringText {
  readonly kind: "Text";
  readonly value: string;
  readonly span: Source.Span;
}

export interface StringInterpolation {
  readonly kind: "Interpolation";
  readonly expression: Expr;
  readonly span: Source.Span;
}

export interface VectorExpr {
  readonly kind: "Vector";
  readonly elements: readonly Expr[];
  readonly span: Source.Span;
}

export interface TupleExpr {
  readonly kind: "Tuple";
  readonly elements: readonly Expr[];
  readonly span: Source.Span;
}

export interface RecordExpr {
  readonly kind: "Record";
  readonly spread?: Expr;
  readonly fields: readonly RecordField[];
  readonly span: Source.Span;
}

export interface RecordField {
  readonly name: Name;
  readonly punned: boolean;
  readonly value: Expr;
  readonly span: Source.Span;
}

export interface GroupExpr {
  readonly kind: "Group";
  readonly expression: Expr;
  readonly span: Source.Span;
}

/**
 * `(e: T)` — the ascription expression (Ascription §2.1). One parenthesized
 * *element* carrying a type; a tuple's components each get their own node, so
 * `(a: Int, b)` is a `Tuple` whose first element is an `Ascription`.
 *
 * The node wraps rather than replaces: `expression` is the element exactly as it
 * would have parsed unascribed, and `annotation` is the ordinary annotation
 * grammar's type, so holes and constrained holes arrive here for free. Nothing
 * downstream of the checker sees the node — an ascription erases (§4).
 */
export interface AscriptionExpr {
  readonly kind: "Ascription";
  readonly expression: Expr;
  readonly annotation: TypeAnnotation;
  readonly span: Source.Span;
}

export interface BlockExpr {
  readonly kind: "Block";
  readonly items: readonly Item[];
  readonly span: Source.Span;
}

/**
 * The expression a binding's right-hand side *means*, with the wrappers that do
 * not change that meaning peeled away: parentheses, which only group, and a
 * layout block whose one item is an expression, which only says the right-hand
 * side was written on the next line.
 *
 * Both wrappers are pure syntax, so every rule that reads what a right-hand side
 * *means* — the value restriction (Functions §8.2), the exported-signature
 * check, the evidence a constrained binding carries, its emitted shape — must
 * read through them, or the same program means two things depending on where it
 * sits on the page (issue #98). Peeling once at each binding site is how they
 * are kept in agreement; a *multi*-item block is left alone, because running its
 * earlier items is evaluation, and evaluation is exactly what the value
 * restriction is about.
 *
 * Not every rule asks what a right-hand side means. Functions §7.1 asks what a
 * `fun`'s right-hand side *is*, because hoisting rests on the written form
 * being a lambda literal; that check runs in the parser and this peel is
 * deliberately kept away from it (issue #113 owns the diagnostic it leaves).
 */
export function unwrapBindingValue(expression: Expr): Expr {
  let unwrapped = expression;
  for (;;) {
    if (unwrapped.kind === "Group") {
      unwrapped = unwrapped.expression;
      continue;
    }
    const only = unwrapped.kind === "Block" && unwrapped.items.length === 1
      ? unwrapped.items[0]
      : undefined;
    if (only?.kind !== "ExprItem") return unwrapped;
    unwrapped = only.expression;
  }
}

/**
 * The same peel, plus the ascription wrapper (Ascription §3): an ascription of a
 * syntactic value is itself a syntactic value, so a rule that asks what the
 * right-hand side *is* must see through it exactly as it sees through grouping
 * parentheses.
 *
 * Kept separate from `unwrapBindingValue` because the resolver *replaces* a
 * binding's value with that peel's result, and an ascription is not a wrapper
 * the resolver may drop — its type still has to be checked. Only the callers
 * that merely *classify* a right-hand side use this one.
 */
export function unwrapSyntacticValue(expression: Expr): Expr {
  let unwrapped = unwrapBindingValue(expression);
  while (unwrapped.kind === "Ascription") {
    unwrapped = unwrapBindingValue(unwrapped.expression);
  }
  return unwrapped;
}

export interface LambdaExpr {
  readonly kind: "Lambda";
  readonly parameters: readonly Parameter[];
  readonly typeParameters?: readonly TypeParameter[];
  readonly returnAnnotation?: TypeAnnotation;
  readonly destructurings?: readonly ParameterDestructuring[];
  readonly body: Expr;
  readonly span: Source.Span;
}

/**
 * A pattern parameter: the fresh binder the caller's argument lands in, paired
 * with the pattern that takes it apart. It stays on the *head* rather than
 * being desugared into the body by the parser, because the binders it
 * contributes are head binders (Statements §5, Pattern Matching §6.5) and only
 * the resolver knows the lambda's own scope — the one place where "head binder"
 * is expressible. The resolver opens the body with the equivalent `let` once
 * the binders are classified.
 */
export interface ParameterDestructuring {
  readonly pattern: Pattern;
  readonly name: Name;
  readonly span: Source.Span;
}

export interface TypeParameter {
  readonly name: Name;
  readonly constraints: readonly ConstraintReference[];
  readonly span: Source.Span;
}

export interface IfExpr {
  readonly kind: "If";
  readonly condition: Expr;
  readonly consequence: Expr;
  readonly alternative: Expr;
  // Set when the source omitted `else`: `alternative` is a synthesized `Unit`
  // (`else ()` sugar, Operators §11.2). The AST always carries both branches.
  readonly elseless?: boolean;
  readonly span: Source.Span;
}

export interface WhileExpr {
  readonly kind: "While";
  readonly condition: Expr;
  readonly body: BlockExpr;
  readonly span: Source.Span;
}

export interface ForExpr {
  readonly kind: "For";
  readonly pattern: Pattern;
  readonly iterable: Expr;
  readonly body: BlockExpr;
  readonly span: Source.Span;
}

export interface MatchExpr {
  readonly kind: "Match";
  readonly scrutinee: Expr;
  readonly arms: readonly MatchArm[];
  /**
   * The match catch expression's clause (Exceptions §5.4, #500): catch arms in
   * `catch`'s second seat, guarding the *scrutinee's evaluation only*. Absent is
   * the ordinary `match`; the arms are `try`'s arms in every respect, so they
   * share `MatchArm` and the whole of §5.2–§5.3.
   */
  readonly catchArms?: readonly MatchArm[];
  readonly span: Source.Span;
}

export interface TryExpr {
  readonly kind: "Try";
  readonly body: Expr;
  readonly arms: readonly MatchArm[];
  readonly span: Source.Span;
}

/**
 * The body forms that handle a failure (Exceptions §8.2, §8.3): `attempt`
 * gives the body's failure as data, `assume` says it cannot happen here. A
 * keyword followed by a body, on its line or in a block, eating to the right.
 */
export interface BodyFormExpr {
  readonly kind: "Attempt" | "Assume";
  readonly body: Expr;
  /** The keyword itself. */
  readonly keyword: Source.Span;
  readonly span: Source.Span;
}

/**
 * `assert condition` (Exceptions §8.7): the body form that checks a condition
 * and throws the prelude's `AssertionFault` where it does not hold. A keyword
 * followed by its condition, on its line or in a block, eating to the right.
 */
export interface AssertExpr {
  readonly kind: "Assert";
  readonly condition: Expr;
  /**
   * The condition's text on one line (§8.7's report): its tokens as written,
   * one space where anything stands between two, and `; ` where a line break
   * ends an item of a block.
   */
  readonly text: string;
  /** The keyword itself, whose place the report names. */
  readonly keyword: Source.Span;
  readonly span: Source.Span;
}

export interface MatchArm {
  readonly pattern: Pattern;
  /**
   * The arm's pattern is the kind pattern `fault x` or `fault _` (Exceptions
   * §5.2): it matches every fault, of any declaration. Carried on the arm
   * because the pattern is a whole catch arm's or nothing; the binder (or
   * `_`) is the arm's `pattern`, its span covering both words.
   */
  readonly fault?: true;
  readonly guard?: Expr;
  readonly body: Expr;
  readonly span: Source.Span;
}

/**
 * A call's mark (Effects §3.1), which is the arrows' mark: `bang` is `f!(x)`,
 * impure and may fail; `tilde` is `f~(x)`, impure and cannot fail; `caret` is
 * `f^(x)`, may fail. Absent is the bare call: pure,
 * and cannot fail.
 */
export type CallMark = "bang" | "tilde" | "caret";

export interface CallExpr {
  readonly kind: "Call";
  readonly callee: Expr;
  readonly arguments: readonly Expr[];
  /** #355 ruling 2: the mark sits before *this* argument list. */
  readonly mark?: CallMark;
  readonly markSpan?: Source.Span;
  /**
   * The mark is a reading (Effects §3.1): `f?(x)` is `mark` `caret` read, and
   * `f~?(x)` is `bang` read. The reading takes the mark's fail part.
   */
  readonly reading?: true;
  /** The mark was written `!?` or `^?`, which the parser reported; it owes no mark report of its own. */
  readonly markInError?: true;
  readonly span: Source.Span;
}

/** `(e1, …, en)name[!|?]`, the construction half of a declared pattern (#834). */
export interface PatternConstructionExpr {
  readonly kind: "PatternConstruction";
  readonly components: readonly Expr[];
  readonly name: Name;
  readonly mark?: CallMark;
  readonly markSpan?: Source.Span;
  /** The mark is a reading, `?` or `~?` (Effects §3.1): the call's failure read as `Option`. */
  readonly reading?: true;
  /** The mark was written `!?` or `^?`, which the parser reported. */
  readonly markInError?: true;
  /**
   * The fraction `top // bottom` (Operators §6.4): built as the prelude `Rat`'s
   * `create` builds it, carried as a construction whose two components are the
   * sides and whose `name` is the `//` token. The resolver ties it to the
   * prelude's `Rat` by identity, never by spelling.
   */
  readonly fraction?: true;
  readonly span: Source.Span;
}

export interface AccessExpr {
  readonly kind: "Access";
  readonly receiver: Expr;
  readonly field: Name;
  readonly span: Source.Span;
  /**
   * A dot nothing follows yet — `q.` at the end of a half-typed line. The
   * parser reported the missing name; `field` is empty, its span the empty
   * place just after the dot, so the receiver is still resolved and typed and
   * the dot can record what it would accept (Method Syntax §8.4). Kept only
   * where nothing attaches after it: a call, index, mark or further dot turns
   * it back into an `ErrorExpr`, as it was before.
   */
  readonly unfinished?: true;
}

export interface IndexExpr {
  readonly kind: "Index";
  readonly receiver: Expr;
  readonly index: Expr;
  readonly span: Source.Span;
}

export type UnaryOperator = "Negate" | "Not" | "BitNot";

export interface UnaryExpr {
  readonly kind: "Unary";
  readonly operator: UnaryOperator;
  readonly operand: Expr;
  readonly span: Source.Span;
}

export type BinaryOperator =
  | "Power"
  | "Multiply"
  | "Divide"
  | "Add"
  | "Subtract"
  | "Concat"
  | "BitAnd"
  | "BitOr"
  | "BitXor"
  | "Range"
  | "And"
  | "Or"
  | "Implies"
  | "Iff"
  | "Pipe";

export interface BinaryExpr {
  readonly kind: "Binary";
  readonly operator: BinaryOperator;
  readonly left: Expr;
  readonly right: Expr;
  /**
   * A `|>` stage's own mark, when the stage supplied no argument list —
   * `x |> save!` (#355 ruling 1). The pipe rewrite manufactures `save!(x)` and
   * carries it onto the call it creates. Only ever set on a `Pipe`.
   */
  readonly mark?: CallMark;
  readonly markSpan?: Source.Span;
  /** The stage's mark is a reading, `?` or `~?` (Effects §3.1). */
  readonly reading?: true;
  /** The stage's mark was written `!?` or `^?`, which the parser reported. */
  readonly markInError?: true;
  readonly span: Source.Span;
}

export type ComparisonOperator =
  | "Equal"
  | "NotEqual"
  | "Less"
  | "Greater"
  | "LessEqual"
  | "GreaterEqual";

export interface ComparisonExpr {
  readonly kind: "Comparison";
  readonly operands: readonly Expr[];
  readonly operators: readonly ComparisonOperator[];
  readonly span: Source.Span;
}

export interface AssignmentExpr {
  readonly kind: "Assignment";
  readonly target: Expr;
  readonly value: Expr;
  readonly span: Source.Span;
}

export interface ErrorExpr {
  readonly kind: "ErrorExpr";
  readonly span: Source.Span;
}
