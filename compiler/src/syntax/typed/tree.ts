/**
 * Typed syntax records the type inferred for every expression and scheme
 * assigned to every binding. Constraint requirements remain explicit so
 * elaboration can later choose a concrete operation or dictionary evidence.
 */

import type * as Diagnostics from "../../support/diagnostics.js";
import type * as Source from "../../support/source.js";
import type { Documentation } from "../../support/documentation.js";
import type * as Resolved from "../resolved/index.js";
import type { ForeignLiteral } from "../../support/foreign-literal.js";

declare const typeVariableIdBrand: unique symbol;

export type TypeVariableId = number & {
  readonly [typeVariableIdBrand]: "TypeVariableId";
};

// #147: `Bool` is not here. It left the primitive set and became the prelude
// union `False | True` (`stdlib/Bool.hex`), so it is a `UnionType` like any other.
// #159: `Unit` is not here either. It is the empty tuple — the arity-0
// `TupleType` — and the `Unit` spelling is surface syntax the checker maps to
// that type (Products §2.7).
export type PrimitiveName =
  | "Nat"
  | "Int"
  | "Float"
  | "String"
  | "BigInt"
  | "Exn";

export type Type =
  | PrimitiveType
  | RangeType
  | VectorType
  | MapType
  | SetType
  | ArrayType
  | JsMapType
  | JsSetType
  | JsValueType
  | NodeType
  | NullableType
  | VariableType
  | TupleType
  | RecordType
  | UnionType
  | NominalRecordType
  | ExternType
  | FunctionType
  | ErrorType;

export interface PrimitiveType {
  readonly kind: "Primitive";
  readonly name: PrimitiveName;
}

export interface RangeType {
  readonly kind: "Range";
  /** See `TypeQualifier`; absent for an occurrence the source wrote bare (#1073). */
  readonly qualifier?: TypeQualifier;
}

export interface VectorType {
  readonly kind: "Vector";
  readonly element: Type;
  /** See `TypeQualifier`; absent for an occurrence the source wrote bare (#1071). */
  readonly qualifier?: TypeQualifier;
}

export interface MapType {
  readonly kind: "Map";
  readonly key: Type;
  readonly value: Type;
  /** See `TypeQualifier`; absent for an occurrence the source wrote bare (#1071). */
  readonly qualifier?: TypeQualifier;
}

export interface SetType {
  readonly kind: "Set";
  readonly element: Type;
  /** See `TypeQualifier`; absent for an occurrence the source wrote bare (#1071). */
  readonly qualifier?: TypeQualifier;
}

export interface ArrayType {
  readonly kind: "Array";
  readonly element: Type;
}

/**
 * The borrowed view of a native JS `Map` (FFI Part 10 §1): zero-copy, read-only,
 * and faced as `ReadonlyMap<k, v>`. Distinct from `MapType`, the persistent
 * collection — the separation is permanent (Part 10 §1).
 */
export interface JsMapType {
  readonly kind: "JsMap";
  readonly key: Type;
  readonly value: Type;
}

/** The borrowed view of a native JS `Set` (FFI Part 10 §1); faced `ReadonlySet<a>`. */
export interface JsSetType {
  readonly kind: "JsSet";
  readonly element: Type;
}

/**
 * Any JavaScript value, about which Hexagon asserts nothing (FFI Part 11 §2):
 * representation-direct, crossing by identity, faced `unknown` — never `any`.
 * It has no type parameters, no instances, and unifies with itself alone.
 */
export interface JsValueType {
  readonly kind: "JsValue";
}

/**
 * The hidden, fixed-32, immutable runtime trie node (persistent-collections
 * design note §4). Not a user-facing type: it has no annotation syntax and only
 * appears inside runtime modules that build `Vector`/`Map`/`Set` over it.
 */
export interface NodeType {
  readonly kind: "Node";
  readonly element: Type;
}

export interface NullableType {
  readonly kind: "Nullable";
  readonly value: Type;
}

export interface VariableType {
  readonly kind: "Variable";
  readonly id: TypeVariableId;
}

export interface TupleType {
  readonly kind: "Tuple";
  readonly elements: readonly Type[];
}

export interface RecordType {
  readonly kind: "Record";
  readonly fields: readonly { readonly name: string; readonly type: Type }[];
  readonly tail?: TypeVariableId;
}

/**
 * The namespace alias one *occurrence* was written through — `Resolved`'s, ridden
 * into the typed tree so FFI Part 7 §2.4 rung 3 can read it.
 *
 * It rides the type rather than being looked up from the annotation syntax, so a
 * declaration the compiler **derives** rather than renders — a fundamental
 * specialization, a constructor arrow, a stable export wrapper — inherits the
 * qualifiers of the scheme it came from: they survive substitution because
 * substitution rebuilds a nominal node's *arguments* and keeps the node.
 */
export type TypeQualifier = Resolved.TypeQualifier;

export interface UnionType {
  readonly kind: "Union";
  readonly union: Resolved.UnionId;
  readonly name: string;
  readonly arguments: readonly Type[];
  /** See `TypeQualifier`; absent for an occurrence the source wrote bare. */
  readonly qualifier?: TypeQualifier;
}

export interface NominalRecordType {
  readonly kind: "NominalRecord";
  readonly record: Resolved.RecordId;
  readonly name: string;
  readonly arguments: readonly Type[];
  /** See `TypeQualifier`; absent for an occurrence the source wrote bare. */
  readonly qualifier?: TypeQualifier;
}

export interface ExternType {
  readonly kind: "ExternType";
  readonly externType: Resolved.ExternTypeId;
  readonly name: string;
  /**
   * The type arguments (#927): empty for a foreign extern type, which stays
   * monomorphic (FFI Part 4 §12.4), and non-empty for a parameterized intrinsic
   * `type` row's occurrence. A slot is invariant unless the row writes a
   * variance sigil (`spec/intrinsics.md` §3.3).
   */
  readonly arguments: readonly Type[];
  /** See `TypeQualifier`; absent for an occurrence the source wrote bare. */
  readonly qualifier?: TypeQualifier;
}

/** One spine arrow's colour at an instance (`Module.instanceColours`): impure, pure, or in error. */
export type InstanceColour = boolean | "error";

/**
 * A function type's colour (`spec/effects.md` §2), absent exactly where the
 * arrow is the pure constant. `"impure"` is the impure constant; `"error"` is a
 * colour in error, what a function does where the program failed to say it
 * (§3.5); a variable is a callback's colour, quantified in the enclosing scheme
 * like any other type variable (§3.4); a join is "as effectful as any of these"
 * (§2.4).
 */
export type Effect =
  | "impure"
  | "error"
  | { readonly variable: TypeVariableId }
  | { readonly join: readonly TypeVariableId[] };

export interface FunctionType {
  readonly kind: "Function";
  readonly parameters: readonly Type[];
  readonly result: Type;
  /** The world colour (`spec/effects.md` §1). */
  readonly effect?: Effect;
  /** The fail colour (`spec/effects.md` §1): absent where the arrow cannot fail. */
  readonly fail?: Effect;
}

export interface ErrorType {
  readonly kind: "Error";
}

export type ConstraintName = string;

export interface Constraint {
  readonly name: ConstraintName;
  /**
   * The identity of the constraint declaration demanded (`spec/constraints.md`
   * §5.1.1). Carried on a scheme so that an importing module discharges the
   * requirement against the *declaring* module's constraint rather than
   * against whatever its own source spells with that name.
   */
  readonly identity: string;
  readonly type: Type;
  readonly span: Source.Span;
  readonly dictionary?: string;
  /**
   * Set when the checker has already **reported** this requirement as
   * unsatisfied. Emission needs no evidence for it and must invent none: the
   * program is erroneous, one diagnostic already says so, and a second one
   * describing the missing dictionary would be the same failure told twice
   * (#344 — with every primitive's instances in source, a primitive
   * requirement that reaches emission without a dictionary is exactly this
   * case).
   */
  readonly unsatisfied?: boolean;
  readonly evidenceConstraint?: ConstraintName;
  /**
   * The same binder as `evidenceConstraint`, addressed by its declaration
   * rather than by its spelling. Set and unset together with it.
   *
   * The name reaches a reader; the identity reaches the evidence parameter. A
   * word is not a property of a constraint at a module border, so a route
   * published as a name alone lands two unrelated declarations on one seat
   * wherever a caller can see both.
   */
  readonly evidenceConstraintIdentity?: string;
  readonly evidencePath?: readonly string[];
  readonly dictionaryArguments?: readonly Constraint[];
  readonly structural?: boolean;
  /**
   * The constraint the checker resolved for each direct component of a
   * structurally satisfied type (#278, `spec/products.md` §2.5's implementer
   * note). Present exactly when `structural` is, and empty for the `Bool` pin
   * and `Concat<Vector(a)>`, which raise no component demand.
   *
   * Emission renders *these* rather than re-walking the type, so a component
   * with a hand-written instance is reached through that instance. The key is
   * the component's position in its container — a tuple index, a record field
   * name, `element`, `key`, `value`, or `Constructor.field` for a union slot —
   * because the derived `compare` and `show` bodies visit a record's fields in
   * name order while this list is in declaration order.
   */
  readonly components?: readonly ConstraintComponent[];
}

/** One direct component of a structural type, or of a derivation subject. */
export interface ConstraintComponent {
  /** The component's position: a tuple index, a field name, `element`, … */
  readonly key: string;
  readonly constraint: Constraint;
}

export interface Scheme {
  readonly variables: readonly TypeVariableId[];
  readonly constraints: readonly Constraint[];
  readonly type: Type;
  /**
   * Present exactly when this is a **constraint member's** scheme: the identity
   * of the constraint that declares it, and the subject variable it quantifies
   * (Constraints §2.2 — members are module-scope terms carrying the constraint).
   *
   * Carried across the module boundary because an importing module has no other
   * way to know that `describe` is `Describe`'s: without it, instantiating an
   * imported member's scheme projects no implied types (`#instantiate` matches
   * the requirement against `constraint`) and the member's own requirement is
   * just another operation constraint.
   */
  readonly constraint?: SchemeConstraint;
  /**
   * The quantified colours a colour in error met where the binding was
   * checked (`spec/effects.md` §3.5, #1223): a written callback's, whose pin
   * the error hides. A call's mark only one of them makes `!` is held back,
   * in an importer as at home. Absent where there are none.
   */
  readonly heldBack?: readonly TypeVariableId[];
  /**
   * The quantified colours that stand only on the own arrows of a function a
   * declaration's argument reads backwards, where a caller hands it in
   * (`spec/effects.md` §10, #1184): displayed as the constant `->!`, the
   * caller's choice, which is the face that writes back. Absent where there
   * are none.
   */
  readonly callersChoice?: readonly TypeVariableId[];
  /**
   * The quantified callback colours that have a parameter's name, each with
   * that name (`spec/effects.md` §10, #1523): what the gloss names this face's
   * own callbacks by. A module's `colourNames` is keyed by its own variables,
   * which an importer renumbers, so the names travel on the scheme, and where
   * a scheme carries the list it is the whole answer, empty or not. Present on
   * a module's `symbols`, where the outer arrow passes a colour through.
   */
  readonly colourNames?: readonly (readonly [TypeVariableId, string])[];
}

/** The constraint a constraint member's scheme belongs to; see `Scheme`. */
export interface SchemeConstraint {
  readonly name: ConstraintName;
  readonly identity: string;
  /** The declaration's subject, as a variable of this scheme. */
  readonly subject: TypeVariableId;
  /** The constraint's implied type members, as variables of this scheme. */
  readonly impliedTypes: readonly SchemeImpliedType[];
}

export interface SchemeImpliedType {
  readonly name: string;
  readonly variable: TypeVariableId;
}

export interface Symbol {
  readonly id: Resolved.SymbolId;
  readonly name: string;
  readonly kind: Resolved.SymbolKind;
  readonly bindingSpan: Source.Span;
  readonly scheme: Scheme;
  /** See `Resolved.Symbol.generated` — the declaration this was derived from. */
  readonly generated?: string;
  /** See `Resolved.Symbol.receiver` — an FFI Part 5 member's linkage (#982). */
  readonly receiver?: Resolved.ReceiverLinkage;
  /** See `Resolved.Symbol.intrinsic` — a door row's key, for inline lowering. */
  readonly intrinsic?: string;
  /** See `Resolved.Symbol.definition` — bound to a Hexagon function definition (#988). */
  readonly definition?: true;
  /** See `Resolved.Symbol.externFun` — bound by an `extern fun` row (#988). */
  readonly externFun?: true;
}

export interface Binding {
  readonly symbol: Resolved.SymbolId;
  readonly name: string;
  readonly scheme: Scheme;
  readonly span: Source.Span;
}

export interface FieldName {
  readonly text: string;
  readonly startClass: "non-upper" | "upper";
  readonly span: Source.Span;
}

export interface Module {
  readonly kind: "Module";
  readonly fileId: Source.FileId;
  readonly items: readonly Item[];
  readonly symbols: readonly Symbol[];
  readonly unions: readonly Union[];
  readonly records: readonly RecordDeclaration[];
  /** Prelude-supplied record identities by name; see `Resolved.Module`. */
  readonly preludeRecords: ReadonlyMap<string, Resolved.RecordId>;
  /** Prelude-supplied union identities by name; see `Resolved.Module`. */
  readonly preludeUnions: ReadonlyMap<string, Resolved.UnionId>;
  /** Prelude-visible instances (#153); see `Resolved.Module`. */
  readonly preludeInstances: readonly Resolved.PreludeInstance[];
  /** Prelude-visible nominal types (#227, FFI Part 7 §2.4); see `Resolved.Module`. */
  readonly preludeTypeImports: readonly Resolved.PreludeTypeImport[];
  /**
   * Exception declarations in scope here that this module did not write (#469);
   * see `Resolved.Module.visibleExceptions`. Carried past the checker because
   * emission needs it too: a catch arm's tag test is the `$hex`/`name` one only
   * where the pattern is known to be an exception's, and a constructor whose
   * declaration did not cross compiles to a union tag comparison no thrown value
   * ever satisfies.
   */
  readonly visibleExceptions: readonly ExceptionItem[];
  readonly externTypes: readonly ExternTypeDeclaration[];
  readonly comments: readonly Source.Comment[];
  /**
   * Documentation attached to this module's declarations
   * (`spec/doc-comments.md` §4), keyed by the documented declaration's
   * span start. Metadata: no pass between the parser and emission reads
   * it, and none may branch on it.
   */
  readonly docs: readonly Documentation[];
  /**
   * Every type hole this module wrote, with what it was filled with.
   *
   * Hover is a hole's only reporting channel (`decisions-ml-dialect-annotations-2026-08.md`
   * §7) and a hole is not a name, so the occurrence index cannot answer about
   * one. Metadata, like `docs`: nothing between here and emission reads it.
   */
  readonly typeHoles: readonly TypeHole[];
  /**
   * Every dot this module checked, with what the checker decided there — the
   * record completion after a value's dot reads (Method Syntax §8.4).
   *
   * Completion must offer exactly what the dot itself consults, and must read
   * it **as the dot judged it**, never off the final solved type: inference can
   * learn a receiver's type further down the body, after the dot was already
   * refused because the program's text did not decide it (§3.5). So the
   * checker writes its judgment down where it makes it. Metadata, like
   * `typeHoles`: nothing between here and emission reads it.
   */
  readonly dotSites: readonly DotSite[];
  /**
   * Each `match` with no arms yet, with the arms destruct writes there
   * (LANGUAGE-SERVER-PLAN.md section C, tier 2). Its splits of a variable or
   * `_` are worked out only where an editor asks (the checker's
   * `destructSplits`). Metadata, like `dotSites`: nothing between here and
   * emission reads it.
   */
  readonly destructs?: readonly Destruct[];
  /**
   * Whose callback each settled callback colour is, in a report's words —
   * "`outer`'s `action`" — so a face depending on a captured colour can name
   * its owner *(Effects §10)*. Where a join made one variable of several
   * callbacks' colours, the outermost of them.
   */
  readonly colourOwners: ReadonlyMap<TypeVariableId, string>;
  /**
   * Each settled callback colour's parameter, by name, where it has one: what
   * a face's own gloss names the callbacks a colour passes through by
   * *(Effects §10)*.
   */
  readonly colourNames: ReadonlyMap<TypeVariableId, string>;
  /**
   * This module's instances' own colours *(Effects §13.3)*, keyed
   * `${constraint identity}:${subject key} ${member symbol}`: whether each spine
   * arrow of the member is impure at the instance, its body read with every
   * callback pure, or in error where the body failed (§3.5). An importer's call
   * at the instance follows it. That key is the world colour's; the fail
   * colour's is the same followed by ` fail` (§1).
   */
  readonly instanceColours?: ReadonlyMap<string, readonly InstanceColour[]>;
  /**
   * The companion operations this module's dot calls reached in a module it
   * never textually imported (Method Syntax §8.2, #585). Empty for almost every
   * module.
   *
   * §4.2's operation set is import-insensitive, so a dot call can resolve to a
   * declaration no import here binds a name for — and then "the emitter adds
   * whatever dependency the resolved declaration's lowering requires". This is
   * the checker telling it which, because the checker is the pass that resolved
   * the call and the only one that knows where the operation lives.
   */
  readonly companionImports: readonly CompanionImport[];
  /**
   * This module's own project-root-normalized path, as `Resolved.Union`'s
   * `declaringPath` records a declaration's (Modules §11).
   *
   * Carried for one consumer: an object-reading `extern enum`'s member is a
   * **binding** of the module that declared it (Foreign Enums §3, §7.1), so a
   * match on that member somewhere else has to name that binding — and the
   * specifier is this path relativized against the declaring one. Absent for a
   * compilation with no module graph, where there is no second file to import
   * from either.
   */
  readonly modulePath?: string;
  readonly span: Source.Span;
  readonly diagnostics: readonly Diagnostics.Diagnostic[];
}

/**
 * What destruct writes, and where the dev asks for it:
 *
 * - On a `match` with no arms yet (`Module.destructs`), one arm per case of its
 *   subject's type, each a stand-in. `span` is the `match` and its subject,
 *   where the parser reports the missing block, and the arms are that report's
 *   repair.
 * - On a variable or `_` in an arm's pattern (the checker's `destructSplits`),
 *   the arm written once per case that still reaches it there, each with the
 *   arm's own body. `span` is the variable or `_`, and it is a refactoring.
 */
export interface Destruct {
  readonly span: Source.Span;
  readonly fix: Diagnostics.Fix;
}

/**
 * One companion operation a dot call reached with no import to name it by, and
 * everything emission needs to write that import (Method Syntax §8.2, #585).
 *
 * Everything here is the *exporting* module's, carried rather than looked up:
 * an operation that no import brought is an operation whose module is in no
 * table on this side either.
 */
export interface CompanionImport {
  readonly symbol: Resolved.SymbolId;
  /** The name the home module declared it under — its source spelling. */
  readonly imported: string;
  /** The specifier this module reaches the home module by (Modules §11). */
  readonly specifier: string;
  /**
   * Whether the operation is a constrained binding, whose exported face is the
   * trailing-evidence one under an internal spelling (FFI Part 7 §7). Read from
   * the exporter's published scheme; an importer's usual source for this is the
   * symbol table, which by construction does not hold this symbol.
   */
  readonly constrained: boolean;
  /**
   * The home module's internal export spellings, exactly as an `Import` item
   * carries them (`Resolved.ImportItem.internalNames`) and read by the same
   * rule, so a written import and a synthesized one cannot disagree about what
   * the exporter published.
   */
  readonly internalNames: Resolved.InternalNameInputs;
}

/**
 * One dot the checker met, and what it decided there (Method Syntax §8.4).
 *
 * Keyed by the name after the dot rather than by the whole access, because
 * that is where the editor's cursor is when it asks. A dot nothing follows yet
 * (`q.`, an unfinished `AccessExpr`) has an empty `name` just after the dot.
 */
export interface DotSite {
  readonly receiver: Source.Span;
  /** The name after the dot, as written so far. */
  readonly name: Source.Span;
  /**
   * Whether the program's text decides the receiver's type here (§3.1). False
   * where it does not — a dot call is refused there (§3.5) — and where the
   * receiver's own elaboration failed.
   */
  readonly decided: boolean;
  /**
   * What the dot accepts (§4.2, §11.2), as §8.4 lists it: a head-known
   * nominal's visible fields, its companion's operations and the members
   * honored at it; a declared type variable's bound members; a record row's
   * known fields. Where `decided` is false there are no companion candidates
   * and no members, only the fields a bare read reaches at the dot. An
   * operation or member this dot may not reach is left out: one declared
   * below it in its own file, in a `fun` block it stands inside (§4.4), or in
   * whose own `let` it stands, and one whose honor in this module stands below
   * the dot outside its knot (Constraints §4.8).
   */
  readonly candidates: readonly DotCandidate[];
}

export type DotCandidate = DotField | DotOperation | DotMember;

/** A field the receiver has: a declared record's visible field, a row's, or a tuple's `itemN`. */
export interface DotField {
  readonly kind: "Field";
  readonly name: string;
  /** The field's type at this receiver. */
  readonly scheme: Scheme;
  /** The field's declaration, where a declared record has one, for its documentation. */
  readonly declaration?: Source.Span;
}

/** An exported operation of the receiver type's companion (§4.2's first clause). */
export interface DotOperation {
  readonly kind: "Operation";
  readonly name: string;
  readonly symbol: Resolved.SymbolId;
}

/**
 * A constraint member the dot reaches (§4.2's second clause): one honored at
 * the receiver's type, or one of a declared type variable's bounds.
 */
export interface DotMember {
  readonly kind: "Member";
  readonly name: string;
  readonly symbol: Resolved.SymbolId;
  /** The constraint's declared name. */
  readonly constraint: string;
  /**
   * A tower member the type owns without honoring its rung (§4.2's ownership
   * clause): the call takes a written face, or is refused as the operator is.
   */
  readonly needsFace?: true;
}

/**
 * A `_` in an annotation and the type it elaborated to, generalized over
 * whatever variables survived at the binding — so a hole nothing fixed reads as
 * the variable it is rather than as an internal identity.
 */
export interface TypeHole {
  readonly span: Source.Span;
  readonly scheme: Scheme;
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

export type ExternImportItem = Resolved.ExternImportItem;

export interface ExternBlockItem {
  readonly kind: "ExternBlock";
  readonly specifier: string;
  /** Carried from the resolved tree unchanged; see `Resolved.ExternBlockItem`. */
  readonly intrinsic: boolean;
  readonly declarations: readonly ExternDeclaration[];
  readonly span: Source.Span;
}

export type ExternDeclaration =
  | ExternFunDeclaration
  | ExternLetDeclaration
  | ExternTypeDeclaration;

interface ExternDeclarationFields {
  readonly exported: boolean;
  readonly default: boolean;
  readonly foreignName?: string;
  readonly localName: string;
  readonly span: Source.Span;
}

export interface ExternFunDeclaration extends ExternDeclarationFields {
  readonly kind: "ExternFun";
  readonly binding: Binding;
  /** FFI Part 5's receiver convention (#982); see the parsed tree's field. */
  readonly convention?: Resolved.ReceiverConvention;
  /** A `static` class member; see the parsed tree's field. */
  readonly static?: true;
  /** The `extern class` a member belongs to (§6); see the resolved tree's field. */
  readonly ownerClass?: Resolved.ExternTypeId;
  readonly parameters: readonly Binding[];
  readonly result: Type;
}

export interface ExternLetDeclaration extends ExternDeclarationFields {
  readonly kind: "ExternLet";
  readonly binding: Binding;
  readonly type: Type;
}

export interface ExternTypeDeclaration extends ExternDeclarationFields {
  readonly kind: "ExternType";
  readonly default: false;
  readonly externType: Resolved.ExternTypeId;
  /** The declared type parameters and their claims (#927); see the resolved tree. */
  readonly parameters?: readonly Resolved.DeclaredTypeParameter[];
  /** Whether the row is door-declared and confined (#927); see the resolved tree. */
  readonly confined?: true;
  /** The nominal type's home module, carried for expected-type doors. */
  readonly declaringPath?: string;
  /** An `extern class` header (FFI Part 5 §6.1); see the parsed tree's field. */
  readonly foreignClass?: { readonly default: boolean };
}

export interface LetItem {
  readonly kind: "Let";
  readonly exported: boolean;
  readonly binding: Binding;
  readonly value: Expr;
  readonly span: Source.Span;
}

export type ImportItem = Resolved.ImportItem;

export interface VarItem {
  readonly kind: "Var";
  readonly binding: Binding;
  readonly value: Expr;
  readonly span: Source.Span;
}

export interface LetPatternItem {
  readonly kind: "LetPattern";
  readonly exported: false;
  readonly pattern: Pattern;
  readonly value: Expr;
  readonly span: Source.Span;
}

export interface PatternDeclarationItem {
  readonly kind: "PatternDeclaration";
  readonly exported: boolean;
  /** The prelude `Rat`'s private `fraction` pattern (`Resolved.PatternDeclarationItem`). */
  readonly fraction?: true;
  readonly identity: string;
  readonly name: string;
  readonly componentNames: readonly string[];
  readonly view: PatternMember;
  readonly build?: PatternMember;
  readonly span: Source.Span;
}

export interface PatternMember {
  readonly binding: Binding;
  readonly value: Expr;
  readonly delegated: boolean;
  readonly span: Source.Span;
}

export interface PatternAliasItem {
  readonly kind: "PatternAlias";
  readonly exported: boolean;
  readonly name: string;
  readonly target?: Resolved.PatternReference;
  readonly span: Source.Span;
}

export type Pattern =
  | BindingPattern
  | WildcardPattern
  | UnitPattern
  | IntegerPattern
  | DecPattern
  | FloatPattern
  | StringPattern
  | VectorPattern
  | TuplePattern
  | RecordPattern
  | OrPattern
  | AsPattern
  | DeclaredPattern
  | ConstructorPattern;

export interface DeclaredPattern {
  readonly kind: "Declared";
  readonly components: readonly Pattern[];
  readonly reference: Resolved.PatternReference;
  readonly span: Source.Span;
}

export interface BindingPattern {
  readonly kind: "Binding";
  readonly binding: Binding;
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
  readonly binding: Binding;
  readonly span: Source.Span;
}

export interface OrPattern {
  readonly kind: "Or";
  readonly alternatives: readonly Pattern[];
  readonly span: Source.Span;
}

// #147: no `BooleanPattern`. `True`/`False` are nullary constructors, so
// they are `ConstructorPattern`s like `None`.
/**
 * An integer literal pattern, checked **at the type of its position** (Pattern
 * Matching §2.5, #894 / #519).
 *
 * `type` is that position's resolved type, which §2.5 has already narrowed to
 * `Int`, `Nat`, `BigInt`, `Float`, or canonical `Dec`. The four primitives use
 * compiler-computed equality; `Dec` carries `equalityRequirement` so its public
 * numerical equality defines the arm test.
 * `requirement` is the `Num` evidence that builds a bare literal there, the same
 * constraint a `FromNat` expression carries. It is absent for the monomorphic
 * `n`-suffixed form and on an error program where the type never resolved.
 */
export interface IntegerPattern {
  readonly kind: "Integer";
  readonly decimal: string;
  /** A non-decimal literal's source form, sign included, without suffix (`-0xFF`). */
  readonly written?: string;
  /** Present for the monomorphic `n`-suffixed form. */
  readonly bigint?: true;
  readonly type: Type;
  readonly requirement?: Constraint;
  readonly equalityRequirement?: Constraint;
  readonly span: Source.Span;
}

export interface DecPattern {
  readonly kind: "Dec";
  readonly coefficient: string;
  readonly decimalPlaces: number;
  readonly type: Type;
  readonly requirement: Constraint;
  readonly span: Source.Span;
}

/**
 * A `Float` literal pattern (Pattern Matching §2.5, #894).
 *
 * Monomorphic `Float`, so it carries no evidence: the arm test is the
 * SameValueZero shape the emitter inlines (Decisions Batch §1.5), and the
 * `value` is the literal's coverage identity (§7.2) while the `spelling` is what
 * the test emits.
 */
export interface FloatPattern {
  readonly kind: "Float";
  readonly spelling: string;
  readonly value: number;
  readonly span: Source.Span;
}

export interface StringPattern {
  readonly kind: "String";
  readonly value: string;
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
  readonly name: string;
  readonly nameSpan: Source.Span;
  readonly pattern: Pattern;
  readonly span: Source.Span;
}

export interface ConstructorPattern {
  readonly kind: "Constructor";
  readonly symbol: Resolved.SymbolId;
  /** The local spelling, for display; `tag` is the declared name (#468). */
  readonly text: string;
  readonly tag: string;
  readonly nameSpan: Source.Span;
  readonly arguments: readonly Pattern[];
  readonly span: Source.Span;
}

export interface FunItem {
  readonly kind: "Fun";
  readonly exported: boolean;
  readonly binding: Binding;
  readonly value: LambdaExpr;
  readonly span: Source.Span;
}

export interface TypeAliasItem {
  readonly kind: "TypeAlias";
  readonly exported: boolean;
  readonly name: string;
  readonly parameters: readonly TypeVariableId[];
  readonly type: Type;
  readonly span: Source.Span;
}

/**
 * A declaration's parameter, its written claim, and the variance its
 * representation actually supports (closure doc
 * `decisions-ml-dialect-generalization-2026-08.md` §5, §6).
 *
 * Both are here because the editor shows both: hover on a parameterized opaque
 * type's parameter reports the declared claim *and* the computed variance, and
 * the difference between them is exactly what §8.2's code action offers to
 * close. Nothing downstream of the checker recomputes variance; this is the
 * one channel.
 */
export interface ParameterVariance {
  readonly name: string;
  /** Absent for a bare parameter — the empty claim, which means invariant. */
  readonly declared?: "co" | "contra";
  readonly computed: "unused" | "co" | "contra" | "inv";
  /** The parameter as written, sigil included; absent on a synthesized head. */
  readonly span?: Source.Span;
}

export interface Union {
  readonly id: Resolved.UnionId;
  readonly name: string;
  readonly parameters: readonly TypeVariableId[];
  readonly variance: readonly ParameterVariance[];
  readonly derives: readonly string[];
  readonly opaque: boolean;
  readonly representationVisible: boolean;
  readonly span: Source.Span;
  readonly constructors: readonly Constructor[];
  /** See `Parsed.UnionItem.externEnum` — Foreign Enums §2.4's literal form. */
  readonly externEnum?: true;
  /** See `EnumConversions`; present exactly with `externEnum`. */
  readonly conversions?: EnumConversions;
  /** See `Resolved.Union.foreign` — §2.1's object-reading form. */
  readonly foreign?: Resolved.ForeignEnumSource;
  /**
   * See `Resolved.Union.declaringPath`. Carried past the checker because
   * emission needs it for an object-reading enum: a member is a **binding** of
   * the declaring module, so a match on it in another module has to import that
   * binding, and this is the only record of where it lives.
   */
  readonly declaringPath?: string;
}

export interface Constructor extends Binding {
  readonly slots: readonly ConstructorSlot[];
  /** See `Parsed.Constructor.literal` — Foreign Enums §2.4's member value. */
  readonly literal?: ForeignLiteral;
  /** See `Parsed.Constructor.foreignName` — §2.1's foreign property. */
  readonly foreignName?: string;
}

/**
 * A literal `extern enum`'s two conversion bindings, typed (Foreign Enums
 * §5.2). Each `Binding` carries its own scheme, so the emitter's JavaScript and
 * its `.d.ts` face both read the signature off the binding rather than
 * rebuilding it.
 */
export interface EnumConversions {
  readonly fromJs: Binding;
  readonly toJs: Binding;
}

export interface ConstructorSlot {
  readonly field: string;
  readonly type: Type;
  readonly span: Source.Span;
}

export interface UnionItem {
  readonly kind: "Union";
  readonly exported: boolean;
  readonly opaque: boolean;
  readonly union: Resolved.UnionId;
  readonly name: string;
  readonly parameters: readonly TypeVariableId[];
  readonly derives: readonly string[];
  readonly constructors: readonly Constructor[];
  /** See `Parsed.UnionItem.externEnum` — Foreign Enums §2.4's literal form. */
  readonly externEnum?: true;
  /** See `EnumConversions`; present exactly with `externEnum`. */
  readonly conversions?: EnumConversions;
  /** See `Resolved.Union.foreign` — §2.1's object-reading form. */
  readonly foreign?: Resolved.ForeignEnumSource;
  readonly span: Source.Span;
}

export interface RecordDeclaration {
  readonly id: Resolved.RecordId;
  readonly name: string;
  readonly parameters: readonly TypeVariableId[];
  readonly variance: readonly ParameterVariance[];
  readonly derives: readonly string[];
  readonly opaque: boolean;
  readonly representationVisible: boolean;
  readonly constructor: Binding;
  readonly fields: readonly { readonly name: string; readonly type: Type; readonly span: Source.Span }[];
  readonly span: Source.Span;
}

export interface RecordItem extends RecordDeclaration {
  readonly kind: "RecordDeclaration";
  readonly exported: boolean;
  readonly record: Resolved.RecordId;
}

export interface ExceptionItem {
  readonly kind: "Exception";
  readonly exported: boolean;
  /** Declared with `fault` (Exceptions §2); see `Resolved.ExceptionItem`. */
  readonly fault: boolean;
  readonly binding: Binding;
  readonly slots: readonly ConstructorSlot[];
  /** The declaring module's brand identity (#488); see `Resolved.ExceptionItem`. */
  readonly owner: string;
  readonly span: Source.Span;
}

export interface ConstraintItem {
  readonly kind: "ConstraintDeclaration";
  /**
   * `export constraint` (Modules §4.1). Emission reads it: an exported
   * constraint's member forwarders and hoisted default helpers gain ESM exports
   * (Constraints §6.5), and an unexported one emits exactly as before.
   */
  readonly exported: boolean;
  readonly name: string;
  /** This declaration's identity (`spec/constraints.md` §5.1.1). */
  readonly identity: string;
  readonly subject: TypeVariableId;
  readonly baseConstraints: readonly DeclaredBaseConstraint[];
  readonly impliedTypes: readonly ConstraintImpliedType[];
  readonly members: readonly ConstraintMemberDeclaration[];
  readonly span: Source.Span;
}

/**
 * One entry of a constraint declaration's base list, in both currencies
 * (§5.1.1): the word this declaration's own module wrote, and the identity that
 * word denoted **there**.
 *
 * A base constraint is a name in the declaring module's scope, so a reader that
 * holds only the name can do nothing safe with it — `constraint Loud<a:
 * Describe>` says nothing about what an importer spells `Describe`, and §6.2
 * mints the base's dictionary slot from the *declaration* the name denoted, not
 * from the name. `Resolved.ConstraintItem` has carried the pairing since #276;
 * this closes the same gap on the Typed tree, where an honor header's binder
 * constraints already carry it (`HonorParameterConstraint`).
 *
 * The cross-module channel that carries the pairing in anger is the Resolved
 * one — a declaration travels through `Module.visibleConstraints` and reaches
 * the checker's `#constraintsByIdentity` as a `Resolved.ConstraintItem`, whose
 * `baseConstraintIdentities` is what `#baseConstraintsOf` reads. The field here
 * exists so that the Typed tree does not publish a base list a consumer could
 * only re-derive an identity for. Its one reader is the `.d.ts` dictionary
 * interface (FFI Part 9 §2.2, §7.1, #886), which names each base's slot and
 * imports each base's own interface by identity.
 */
export interface DeclaredBaseConstraint {
  readonly name: ConstraintName;
  readonly identity: string;
  /**
   * The dictionary slot this entry owns (Constraints §6.2), minted by the
   * checker's `#baseConstraintSlots` — the one seat an honor block's base
   * evidence is written from, so the `.d.ts` interface's slot field and the
   * JavaScript dictionary's key cannot part (#725).
   */
  readonly slot: string;
}

export interface ConstraintImpliedType {
  readonly name: string;
  readonly type: Type;
  readonly span: Source.Span;
}

export interface ConstraintMemberDeclaration {
  readonly binding: Binding;
  readonly parameters: readonly Binding[];
  readonly result: Type;
  readonly defaultValue?: LambdaExpr;
  readonly span: Source.Span;
}

export interface HonorItem {
  readonly kind: "Honor";
  readonly constraint: string;
  /**
   * The identity of the constraint declaration this instance answers
   * (`spec/constraints.md` §5.1.1), carried through from the Resolved node.
   * `constraint` is the spelling; this is what coherence compared.
   */
  readonly constraintIdentity: string;
  readonly typeParameters: readonly HonorTypeParameter[];
  readonly subject: Type;
  readonly derived: boolean;
  readonly dictionary: string;
  /** Constraints §6.1's member seats, named in the resolver; see `Resolved.MemberSeat`. */
  readonly memberSeats: readonly Resolved.MemberSeat[];
  readonly baseConstraints: readonly HonorBaseConstraint[];
  /**
   * For a derived instance, the constraint the checker resolved for each
   * component of the subject — the record's fields, or every constructor slot
   * of the union (#278). Empty for a hand-written instance, which has a body.
   */
  readonly components: readonly ConstraintComponent[];
  readonly impliedTypes: readonly HonorImpliedType[];
  readonly members: readonly HonorMember[];
  /**
   * The declaration's subject variable, when the checker found the declaration.
   *
   * Emission binds the completed dictionary to this variable so that a member
   * body written in the constraint's generic context — an inherited default, or
   * a parameterized instance's own recursive member use — resolves its evidence
   * to the instance under construction. The emitter used to look the declaration
   * up in its own module-local table, which silently yielded nothing once the
   * declaration could be an imported one.
   */
  readonly constraintSubject?: TypeVariableId;
  /**
   * Members inherited from an **exported** constraint's defaults
   * (Constraints §6.5): the body was hoisted to one helper at home, and every
   * inheriting instance fills the slot by reference to it rather than by a copy
   * of the body.
   *
   * Separate from `members` because there is no body here to carry — for an
   * imported constraint the checker could not materialize one anyway, the
   * default's expressions having been typed in another module. For an
   * *unexported* constraint this list is empty and the copies stay in `members`,
   * which is what keeps that emission byte-identical.
   */
  readonly inheritedDefaults: readonly InheritedDefault[];
  readonly span: Source.Span;
}

/** One default member filled by reference to its home module's helper (§6.5). */
export interface InheritedDefault {
  readonly name: string;
  /** The constraint member's symbol — the helper's identity at home. */
  readonly member: Resolved.SymbolId;
  /** The default body's source parameter count; the helper takes one more. */
  readonly arity: number;
  readonly span: Source.Span;
}

export interface HonorTypeParameter {
  readonly name: string;
  readonly variable: TypeVariableId;
  readonly constraints: readonly HonorParameterConstraint[];
  readonly span: Source.Span;
}

/**
 * One constraint written on an instance head's binder, carrying both currencies
 * (§5.1.1): the declaration's own spelling, which names the evidence parameter,
 * and the declaration's identity, which is what that parameter is found by.
 *
 * A header can only spell constraints in scope where it is written, so the
 * declaring module's resolution is the authority for the pairing.
 */
export interface HonorParameterConstraint {
  readonly name: ConstraintName;
  readonly identity: string;
}

/**
 * One base-constraint obligation an instance discharges, paired with the
 * **dictionary slot** it fills (Constraints §6.2).
 *
 * The slot rides here rather than being recomputed at the write side, because
 * it is not a property of this requirement at all: it is minted from the
 * *extending declaration's* base list, positionally, and the reader of the slot
 * — an entailment projection in some other module — mints it from that same
 * list. Handing emission a name to lowercase is exactly what let the two sides
 * come apart, an importer's alias moving one and not the other (#718).
 */
export interface HonorBaseConstraint {
  readonly slot: string;
  readonly constraint: Constraint;
}

export interface HonorImpliedType {
  readonly name: string;
  readonly type: Type;
  readonly span: Source.Span;
}

export interface HonorMember {
  readonly name: string;
  readonly value: LambdaExpr;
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

interface ExpressionFields {
  readonly type: Type;
  readonly span: Source.Span;
}

export type Expr =
  | NameExpr
  | UnitExpr
  | FromNatExpr
  | WidenNatExpr
  | WidenIntExpr
  | WidenBigIntExpr
  | WidenDecExpr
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
  | ThrowExpr
  | CallExpr
  | AccessExpr
  | IndexExpr
  | HashExpr
  | CollectionOperationExpr
  | LogicalNotExpr
  | LogicalExpr
  | ConstraintCallExpr
  | ComparisonChainExpr
  | RangeExpr
  | AssignmentExpr
  | ErrorExpr;

export interface NameExpr extends ExpressionFields {
  readonly kind: "Name";
  readonly symbol: Resolved.SymbolId;
  readonly text: string;
  /** See `Resolved.NameExpr.emitted`: the spelling emission must use, where it differs. */
  readonly emitted?: string;
  /** Companion dot calls consume their subject before presenting this callable. */
  readonly receiverBound?: boolean;
  /**
   * A constraint member's reference the checker decided at a known instance
   * (Effects §13.3): its own type is the instance's face, which hover shows
   * there in place of the member's contract (§10, §13.6).
   */
  readonly atInstance?: true;
  /**
   * Constraints this *value* reference resolved, when the reference is not a
   * call callee. A constrained generic function takes trailing evidence
   * (Constraints §6.1), and a call site supplies it — but a reference in value
   * position is handed on without one, so it must carry its own (defect 4).
   * Absent on callee references, where the enclosing `Call` owns the evidence.
   */
  readonly requirements?: readonly Constraint[];
}

export interface UnitExpr extends ExpressionFields {
  readonly kind: "Unit";
}

// #147: no `BooleanExpr`. `True`/`False` are constructor *names*, so they are
// ordinary `Name` references; the reserved words `true`/`false` never reach a tree.
/** A non-negative integer literal with its explicit `Num.fromNat` requirement. */
export interface FromNatExpr extends ExpressionFields {
  readonly kind: "FromNat";
  readonly decimal: string;
  /** A non-decimal literal's separator-free source form, without suffix (`0xFF`; `bitwise.md` §8). */
  readonly written?: string;
  readonly requirement: Constraint;
}

/** A contextual, exact `Nat -> a` injection through established `Num<a>` evidence. */
export interface WidenNatExpr extends ExpressionFields {
  readonly kind: "WidenNat";
  readonly value: Expr;
  readonly requirement: Constraint;
}

/** A contextual, exact `Int -> a` injection through established `Signed<a>` evidence. */
export interface WidenIntExpr extends ExpressionFields {
  readonly kind: "WidenInt";
  readonly value: Expr;
  readonly requirement: Constraint;
}

/** A contextual, exact `BigInt -> a` injection through established `FromBigInt<a>` evidence. */
export interface WidenBigIntExpr extends ExpressionFields {
  readonly kind: "WidenBigInt";
  readonly value: Expr;
  readonly requirement: Constraint;
}

/** A contextual, exact `Dec -> a` injection through established `FromDec<a>` evidence (Exact Integer Widening §9). */
export interface WidenDecExpr extends ExpressionFields {
  readonly kind: "WidenDec";
  readonly value: Expr;
  readonly requirement: Constraint;
}

export interface BigIntExpr extends ExpressionFields {
  readonly kind: "BigInt";
  readonly decimal: string;
  /** A non-decimal literal's separator-free source form, without suffix (`0xFF`; `bitwise.md` §8). */
  readonly written?: string;
}

export interface DecExpr extends ExpressionFields {
  readonly kind: "Dec";
  readonly coefficient: string;
  readonly decimalPlaces: number;
}

export interface FloatExpr extends ExpressionFields {
  readonly kind: "Float";
  readonly spelling: string;
  readonly value: number;
}

export interface StringExpr extends ExpressionFields {
  readonly kind: "String";
  readonly parts: readonly StringPart[];
}

export interface VectorExpr extends ExpressionFields {
  readonly kind: "Vector";
  readonly elements: readonly Expr[];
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
  readonly requirement: Constraint;
  readonly span: Source.Span;
}

export interface TupleExpr extends ExpressionFields {
  readonly kind: "Tuple";
  readonly elements: readonly Expr[];
}

export interface RecordExpr extends ExpressionFields {
  readonly kind: "Record";
  readonly spread?: Expr;
  readonly fields: readonly RecordField[];
}

export interface RecordField {
  readonly name: FieldName;
  readonly punned: boolean;
  readonly value: Expr;
  readonly span: Source.Span;
}

export interface GroupExpr extends ExpressionFields {
  readonly kind: "Group";
  readonly expression: Expr;
}

/**
 * `(e: T)` (Ascription §2.1). It survives to here so the analysis layer can find
 * an ascription by span; the elaborator then erases it, and no Core node, emitted
 * expression, or `.d.ts` entry records that it was written (§4).
 */
export interface AscriptionExpr extends ExpressionFields {
  readonly kind: "Ascription";
  readonly expression: Expr;
}

export interface BlockExpr extends ExpressionFields {
  readonly kind: "Block";
  readonly items: readonly Item[];
}

export interface LambdaExpr extends ExpressionFields {
  readonly kind: "Lambda";
  readonly parameters: readonly Binding[];
  readonly body: Expr;
}

export interface IfExpr extends ExpressionFields {
  readonly kind: "If";
  readonly condition: Expr;
  readonly consequence: Expr;
  readonly alternative: Expr;
  // See Parsed.IfExpr: set when the source omitted `else` (`else ()` sugar).
  // Carried this far so the emitter can erase the inserted branch rather than
  // emit a synthetic `else` (Operators §11.4).
  readonly elseless?: boolean;
}

export interface WhileExpr extends ExpressionFields {
  readonly kind: "While";
  readonly condition: Expr;
  readonly body: BlockExpr;
}

export interface ForExpr extends ExpressionFields {
  readonly kind: "For";
  readonly pattern: Pattern;
  readonly iterable: Expr;
  readonly body: BlockExpr;
  readonly iteration?: Constraint;
  /** Canonical source-owned `Iterable<String>` keeps native JS iteration. */
  readonly nativeStringIteration?: true;
}

export interface RangeExpr extends ExpressionFields {
  readonly kind: "Range";
  readonly start: Expr;
  readonly end: Expr;
}

export interface MatchExpr extends ExpressionFields {
  readonly kind: "Match";
  readonly scrutinee: Expr;
  readonly arms: readonly MatchArm[];
  /** The match catch clause's arms (Exceptions §5.4, #500); absent is a plain `match`. */
  readonly catchArms?: readonly MatchArm[];
  readonly union?: Resolved.UnionId;
}

export interface ThrowExpr extends ExpressionFields {
  readonly kind: "Throw";
  readonly exception: Expr;
  /** A reading (Effects §3.1). */
  readonly reading?: true;
}

export interface TryExpr extends ExpressionFields {
  readonly kind: "Try";
  readonly body: Expr;
  readonly arms: readonly MatchArm[];
}

export interface MatchArm {
  readonly pattern: Pattern;
  /** `fault x` / `fault _` (Exceptions §5.2); see `Resolved.MatchArm`. */
  readonly fault?: true;
  readonly guard?: Expr;
  readonly body: Expr;
  readonly span: Source.Span;
}

export interface CallExpr extends ExpressionFields {
  readonly kind: "Call";
  readonly callee: Expr;
  readonly arguments: readonly Expr[];
  readonly requirements: readonly Constraint[];
  /** A reading (Effects §3.1): the call's value as `Some`, its failure as `None`; `type` is the `Option`. */
  readonly reading?: true;
  /**
   * A reading's value widened where its `Option(T)` is written (Effects §3.1,
   * #1253 step 9c): the call's result widens into `T` inside `Some`, exactly as
   * `Some(…)` written around the call would widen it. Never the `Option` itself.
   */
  readonly readingWidening?: ReadingWidening;
}

/** The widening a reading applies to its call's result (`CallExpr.readingWidening`). */
export interface ReadingWidening {
  readonly kind: "WidenNat" | "WidenInt" | "WidenBigInt" | "WidenDec";
  readonly requirement: Constraint;
  readonly type: Type;
}

export interface AccessExpr extends ExpressionFields {
  readonly kind: "Access";
  readonly receiver: Expr;
  readonly field: FieldName;
  /** A dot nothing follows yet, its name empty and its type in error: see the parsed tree's. */
  readonly unfinished?: true;
  readonly tupleIndex?: number;
  readonly recordField?: string;
}

export interface IndexExpr extends ExpressionFields {
  readonly kind: "Index";
  readonly receiver: Expr;
  readonly index: Expr;
  readonly operation?:
    | "VectorElement"
    | "VectorSlice"
    | "StringElement"
    | "StringSlice"
    | "MapElement"
    // FFI Part 10 §4's bracket on a captured `JsMap`, separate from
    // `MapElement` because it carries no `Hash` requirement (§4.3) and lowers
    // to a native `has`/`get` pair rather than to the trie (§4.2).
    | "JsMapElement"
    | "ArrayElement";
  readonly requirements?: readonly Constraint[];
}

export interface HashExpr extends ExpressionFields {
  readonly kind: "Hash";
  readonly value: Expr;
  readonly requirement: Constraint;
}

/**
 * `Node` alone since the Map/Set arc closed (#373) — see the resolved tree's
 * note. `requirements` is accordingly always empty today: it existed for the
 * companion rows' `<k: Hash>`/`<a: Hash>` obligations, and the four `Node`
 * operations have none. It stays because the checker records requirements for
 * every expression kind uniformly, not because this one can carry any.
 */
export interface CollectionOperationExpr extends ExpressionFields {
  readonly kind: "CollectionOperation";
  readonly collection: "Node";
  readonly operation: string;
  readonly requirements: readonly Constraint[];
}

export interface LogicalNotExpr extends ExpressionFields {
  readonly kind: "LogicalNot";
  readonly operand: Expr;
}

export interface LogicalExpr extends ExpressionFields {
  readonly kind: "Logical";
  readonly operation: "And" | "Or";
  readonly left: Expr;
  readonly right: Expr;
}

export type ConstraintMember =
  | "negate"
  | "pow"
  | "multiply"
  | "divide"
  | "add"
  | "subtract"
  | "concat"
  | "bitAnd"
  | "bitOr"
  | "bitXor"
  | "bitNot"
  | "shiftLeft"
  | "shiftRight";

export interface ConstraintCallExpr extends ExpressionFields {
  readonly kind: "ConstraintCall";
  readonly constraint: ConstraintName;
  readonly member: ConstraintMember;
  readonly requirement: Constraint;
  readonly arguments: readonly Expr[];
}

export type ComparisonTest =
  | "Equal"
  | "NotEqual"
  | "Less"
  | "Greater"
  | "LessEqual"
  | "GreaterEqual";

export interface ComparisonStep {
  readonly test: ComparisonTest;
  readonly requirement: Constraint;
  readonly span: Source.Span;
}

export interface ComparisonChainExpr extends ExpressionFields {
  readonly kind: "ComparisonChain";
  readonly operands: readonly Expr[];
  readonly steps: readonly ComparisonStep[];
}

export interface AssignmentExpr extends ExpressionFields {
  readonly kind: "Assignment";
  readonly target: Expr;
  readonly value: Expr;
}

export interface ErrorExpr extends ExpressionFields {
  readonly kind: "ErrorExpr";
}

export function typeVariableId(value: number): TypeVariableId {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new RangeError("a type-variable id must be a non-negative safe integer");
  }
  return value as TypeVariableId;
}
