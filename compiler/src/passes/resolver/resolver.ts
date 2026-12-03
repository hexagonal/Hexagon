/**
 * The first resolver assigns stable identities to local bindings and replaces
 * textual references with those identities. It deliberately covers only the
 * binding forms admitted by the current parser: sequential lets and vars,
 * directly recursive functions, patterns, lambda parameters, and owner-relative
 * implied type names.
 */

import { constantMarks, isFollowing, markedArrow, writtenArrowText } from "../../support/arrows.js";
import * as Diagnostics from "../../support/diagnostics.js";
import {
  declaredConstraintIdentity,
  honoredMemberClaim,
  honorsInSourceOrder,
  isPreRegisteredConstraint,
  NON_REDECLARABLE_CONSTRAINTS,
  PRE_REGISTERED_CONSTRAINT_MEMBERS,
  preRegisteredConstraintIdentity,
  STRUCTURAL_CONSTRAINTS,
} from "../../constraints.js";
import {
  INTRINSIC_INVENTORY,
  INTRINSIC_SPECIFIER,
  type IntrinsicGrade,
  intrinsicKeys,
  intrinsicTypeId,
  publicTypeKey,
  publicTypeKind,
  isPublicTypeKind,
  isIntrinsicScheme,
  nearestIntrinsicKey,
} from "../../intrinsics.js";
import { relativeSpecifier } from "../../support/paths.js";
import { displayModuleName, type ImportRepair, moduleImportLine } from "../../packages.js";
import * as Source from "../../support/source.js";
import { dropQualifierFix, ImportRepairs } from "../../support/import-placement.js";
import { patternExportName } from "../../support/generated-names.js";
import * as Parsed from "../../syntax/parsed/index.js";
import * as Resolved from "../../syntax/resolved/index.js";
import { hardKeywordSpellings } from "../../syntax/lexed/token.js";

export interface ModuleInterface {
  readonly module: Resolved.Module;
  readonly terms: ReadonlyMap<string, Resolved.Symbol>;
  /** Exported suffix patterns, in their own namespace. */
  readonly patterns: ReadonlyMap<string, Resolved.PatternReference>;
  readonly unions: ReadonlyMap<string, Resolved.Union>;
  readonly records: ReadonlyMap<string, Resolved.RecordDeclaration>;
  /**
   * Exceptions this module exports, by declared name. Their *names* are in
   * `terms` like any other constructor — this is the **declaration** beside it,
   * which an importer's checker needs in order to know the symbol is an
   * exception constructor at all and to read its payload slots
   * (`Resolved.Module.visibleExceptions`, #469).
   */
  readonly exceptions: ReadonlyMap<string, Resolved.ExceptionItem>;
  readonly aliases: ReadonlyMap<string, Resolved.TypeAliasItem>;
  readonly externTypes: ReadonlyMap<string, Resolved.ExternTypeDeclaration>;
  readonly instances: readonly InstanceInterface[];
  /**
   * Constraints this module exports, by declared name (Modules §4.1) — the ones
   * an importer may **name**, in a binder or through a module alias.
   */
  readonly constraints: ReadonlyMap<string, Resolved.ConstraintItem>;
  /**
   * The members of those constraints, by declared name (Modules §3.1: they
   * arrive with the constraint).
   *
   * Deliberately not folded into `terms`. A member is an ordinary module-scope
   * term once it is in scope, but it is not an independently importable export:
   * `import { describe }` naming only a member is refused (§3.1's "cannot be
   * imported severally", §12.4). Qualified access through a module alias reads
   * this map after `terms`, which is what makes `Geo.describe(x)` an ordinary
   * term reference (§3.3).
   */
  readonly constraintMembers: ReadonlyMap<string, Resolved.Symbol>;
  /**
   * Every constraint declaration reachable from this module, **exported or
   * not**, deduplicated by identity — metadata for the checker, never scope.
   *
   * Private ones are here on purpose, and they are the point of the channel: a
   * base constraint crosses because it *is* part of the declaration (§6.5), so
   * `export constraint Big<a: Small>` over a private `Small` puts `Small` in
   * every importer's base graph while leaving it unnameable everywhere. See
   * `Resolved.Module.visibleConstraints` for why one hop is not enough.
   */
  readonly visibleConstraints: readonly Resolved.ConstraintItem[];
  /**
   * The terms above bound by a **`widens` declaration** — a companion's own
   * wider face of a constraint member it honors at its own type (Constraints
   * §4.7, Modules §5.3's generalisation law; #541, form #546).
   *
   * Such a binding inherits the member's visibility rule: it is *qualifiable,
   * not a bare export*. It stays in `terms`, because `Float.pow` and the dot
   * call are exactly the spellings it owns; what it never does is enter a
   * consumer's bare scope or count as an exporter for §5.5's collision
   * arithmetic, so bare `pow` keeps its one exporter (`Pow.hex`'s member)
   * however many companions widen their `pow`.
   *
   * Read off the **declaration form**, never off a spelling coincidence: since
   * #546 the form declares exactly the properties the binding has, so no
   * signature question and no name collision decides visibility.
   */
  readonly widensBindings: ReadonlySet<string>;
  /**
   * The pattern `//` builds and takes a fraction apart with (Operators §6.4,
   * Pattern Matching §2.10), published by the prelude's `Rat` alone. It is no
   * export — `Rat` exports no pattern, and no spelling names it — so it is
   * reached by identity, through this field, and never through `patterns`.
   */
  readonly fraction?: Resolved.PatternReference;
}

export interface InstanceInterface {
  readonly identity: string;
  readonly constraint: string;
  /**
   * The identity of the constraint declaration this instance answers
   * (`spec/constraints.md` §5.1.1). Minted by the declaring module and passed
   * through untouched, like `identity` — an importer that re-derived it from
   * `constraint` would be back to keying coherence on a spelling.
   */
  readonly constraintIdentity: string;
  readonly typeParameters: readonly Resolved.TypeParameter[];
  readonly subject: Resolved.TypeAnnotation;
  readonly impliedTypes: readonly Resolved.HonorImpliedType[];
  readonly dictionary: string;
  /**
   * Whether the declaring module derived this instance — see
   * `Resolved.InstanceImport.derived`, which this becomes on the far side. The
   * declaring module's word, so it passes through a transit re-export untouched
   * exactly as the two fields below do.
   */
  readonly derived: boolean;
  /** The source instance declared by the fixed `String` companion. */
  readonly canonicalStringIterable?: true;
  /**
   * The instance's member seats under this interface's spellings (#444), and
   * the path of the module that declared it — see `Resolved.InstanceImport`,
   * whose two fields these become on the far side. Both pass through a transit
   * re-export untouched, because both are the declaring module's word.
   */
  readonly memberSeats: readonly Resolved.MemberSeat[];
  readonly declaringPath?: string;
  readonly span: Source.Span;
}

/**
 * Which of Statements §5's two binder classes a pattern's binders take. The
 * class comes from the binder's *position*, never from the pattern's grammar:
 * the same `{name}` is sequential on a `let` LHS and a head binder in a lambda
 * head or a match arm.
 *
 * - `"sequential"` — a `let` pattern. Scopes over the open-ended rest of its
 *   block, so it may not reuse any name in scope (§5.1 rule 1).
 * - `"head"` — a match arm, a catch arm, or a `for..in` binder. Governs a region
 *   the construct delimits and owns a scope of its own, so it may shadow
 *   anything (rule 2) with nothing to collide against.
 * - `"parameter"` — a pattern parameter. A head binder as well, but one that
 *   shares the lambda's scope with the parameters beside it, so the one name it
 *   may not take is a sibling parameter's (rule 3).
 */
type BinderClass = "sequential" | "head" | "parameter";

/**
 * A block's term declarations that the walk has not reached yet, plus the `fun`
 * symbols the block declares. Both exist for one diagnostic: a name that is not
 * in scope but *is* declared further down reads top-down (Functions §7.2), and
 * when both sides are `fun`s of the same block the split-group rule (§7.3) is
 * the actual repair.
 */
interface BlockDeclarations {
  readonly later: Map<string, LaterDeclaration>;
  readonly funSymbols: Set<Resolved.SymbolId>;
  /**
   * The prelude names this scope's own declarations take over — Modules §5.4's
   * **reservation**. Where the block declares a name the prelude binds, the
   * prelude's binding is invisible for the whole block, from its first item on,
   * and every reference resolves as if the prelude did not bind the name. That
   * is what makes a use above the binder read like a use above any other
   * declaration: `#findLaterDeclaration` answers it, not the prelude.
   *
   * Fixed when the frame is built, never narrowed as the walk passes the
   * declaration — "the whole block" is the point, and after the binder the
   * binding itself is what the lookup lands on anyway.
   */
  readonly reserved: Set<string>;
}

/**
 * `owner` is the declaring form for a name a type-namespace declaration binds —
 * what a diagnostic must tell the reader to move, since the constructor is not
 * itself movable.
 *
 * `move` overrides the whole noun phrase instead, for a binder whose movable
 * item is not "*something*'s declaration": an `import` binds its term names
 * without declaring them, so §7.2's repair there is "move **the import** above
 * this use" (Modules §3), in value and pattern position alike.
 */
interface LaterDeclaration {
  readonly name: Parsed.Name;
  readonly fun: boolean;
  readonly owner?: string;
  readonly move?: string;
}

/**
 * What one `import` item's **type-namespace** half bound, decided before any
 * item is walked (Modules §3). The item reads it rather than redeciding it, so
 * that a name a collision refused is refused in one place — and so that the term
 * half, which the item still owns, can tell which constraints it must bring
 * members for.
 */
interface ImportTypeBindings {
  /** What this line put in the constraint namespace; see `ConstraintImport`. */
  readonly constraints: readonly Resolved.ConstraintImport[];
  /** Whether the alias bound here — a duplicate spelling (§5.2) binds none. */
  readonly aliasBound: boolean;
}

/**
 * The two conversion bindings a literal `extern enum` introduces (Foreign Enums
 * §5.2), as names to declare: `fromJsT` and `toJsT` for a local type name `T`.
 *
 * The spellings prefix the **unchanged** local type name — no acronym case
 * conversion — which is what lets several enums live in one binding module.
 * Both carry the declared name's span, having none of their own.
 */
function enumConversionNames(name: Parsed.Name): readonly [Parsed.Name, Parsed.Name] {
  return [
    { text: `fromJs${name.text}`, startClass: "non-upper", span: name.span },
    { text: `toJs${name.text}`, startClass: "non-upper", span: name.span },
  ];
}

/**
 * The **term**-namespace names a type-namespace declaration binds: a union's and
 * record's constructors, an exception's, a constraint's members. Functions §7.2
 * governs their references — value position, and equally the pattern position a
 * constructor reaches; the type names beside them are not here, because a
 * type-position mention is order-free.
 */
function termNamesBound(
  item: Parsed.Item,
): readonly { readonly name: Parsed.Name; readonly owner: string }[] {
  if (item.kind === "Union") {
    const constructors = item.constructors.map(({ name }) => ({ name, owner: "union" }));
    if (item.externEnum !== true) return constructors;
    // A literal `extern enum` binds two more term names than its constructors:
    // the conversions of Foreign Enums §5.2, `fromJsT` and `toJsT`. They are
    // written by no one, so they carry the declared type name's span — which is
    // the seat a reader points at to ask where `fromJsTri` came from, and the
    // one the rebinding label names when an explicit binding contests it.
    return [
      ...constructors,
      ...enumConversionNames(item.name).map((name) => ({ name, owner: "enum" })),
    ];
  }
  if (item.kind === "RecordDeclaration") return [{ name: item.name, owner: "record" }];
  if (item.kind === "Exception") return [{ name: item.name, owner: "exception" }];
  if (item.kind === "ConstraintDeclaration") {
    return item.members.map(({ name }) => ({ name, owner: "constraint" }));
  }
  return [];
}

/** Sequential binders are `let`s; both head classes are pattern binders. */
function declaredKind(binderClass: BinderClass): Resolved.SymbolKind {
  return binderClass === "sequential" ? "let" : "pattern";
}

/**
 * An English list of **two or more** parts — `a and b`, `a, b, and c` — for a
 * diagnostic that must enumerate rather than pick. A caller with one part has
 * nothing to enumerate and does not reach here.
 *
 * The conjunction is the caller's, because one list reads two ways in one
 * message: the homes a name has are *all* of them, the rewrites offered are any
 * *one* of them.
 */
function conjoin(parts: readonly string[], conjunction: "and" | "or"): string {
  const last = parts.at(-1)!;
  const leading = parts.slice(0, -1);
  return leading.length === 1
    ? `${leading[0]} ${conjunction} ${last}`
    : `${leading.join(", ")}, ${conjunction} ${last}`;
}

/**
 * One route to a prelude name that is not in the bare set (Modules §5.5, #742):
 * a module that exports it, and what a rewrite of a bare reference to it looks
 * like when spelled through that module.
 *
 * A name may have several — the collection vocabulary is shared by design
 * (`empty` has four homes) — and they are recorded in prelude order, which is
 * the order §10 says the refusal enumerates them in.
 */
interface PreludeRoute {
  /** The exporting module's basename, which is the alias its qualified spelling uses. */
  readonly home: string;
  /**
   * Which of §5.5's channels this route belongs to. A constructor names only its
   * qualified spelling; a member names the declaring module; a function names
   * every exporter.
   */
  readonly channel: "function" | "member" | "constructor";
  /**
   * Whether the first parameter's type is the one the dot dispatches on — the
   * home module's own type for a function (Method Syntax §4.2), the constraint's
   * subject for a member (Method Syntax §7). The dot form is offered exactly
   * where this holds; `Num.fromNat(value)` has no receiver to write it with.
   *
   * Read off the **declaration**, which is where the fact lives; the message
   * then spells the form with the *call's* arguments, never the declaration's
   * parameter names (§5.5).
   */
  readonly dotCallable?: true;
  /**
   * The declared parameter count, where the export is a function.
   *
   * The dot form is offered only where the call's own arity matches it. A call
   * written at the wrong arity is a mistake this refusal is not reporting, and
   * `hash(a, b)` rendered as `(a).hash(b)` would answer it with a second one —
   * so the message drops to the non-call shape and names the routes without
   * pretending to rebuild the call.
   */
  readonly arity?: number;
  /**
   * Set on a member of a constraint whose instances at structural types are
   * **automatic** (`STRUCTURAL_CONSTRAINTS` — `Eq`, `Ord`, `Show`, `Hash`;
   * Constraints §4.5's structural bullet).
   *
   * Such an instance is not in Method Syntax §4.2's honored table, so the dot
   * does not fire at a structural receiver even though the constraint is
   * satisfied there: `[1, 2]` has `Hash`, and `([1, 2]).hash()` is still
   * refused. The refusal reads this to drop the dot form at a written vector
   * literal, where the two facts meet.
   *
   * Keyed off the **declaring constraint's identity**, never its spelling. What
   * that buys is narrow and worth stating exactly: it is about a *second prelude
   * constraint* declaring a same-spelled member — `Hash`'s `hash` is structural,
   * another prelude constraint's `hash` is not, and only the identity tells them
   * apart. A **user's** constraint is not the case: its member occludes the
   * prelude layer whole (§5.4), so no refusal is reached at all and no route of
   * the prelude's is consulted.
   *
   * No program distinguishes the two keyings *today*, and that is a property of
   * the inventory rather than of this code: every structural constraint is
   * pre-registered and non-redeclarable, so a structural member's spelling is
   * always declared by its own structural constraint, which is always seated —
   * and the dot is gated on *any* structural route, so marking a second one
   * changes no message. `prelude-bare-set.test.ts` pins that property, so a
   * structural constraint that is not pre-registered reddens a row rather than
   * silently widening this flag. The identity is what stays right when it does.
   */
  readonly structural?: true;
}

/**
 * The basename of the module a value of this annotation's type dispatches to,
 * or `undefined` where nothing does.
 *
 * Method Syntax §4.2 reads the receiver's type and looks for the operation in
 * that type's home module — its companion for a primitive (`Int.hex` for `Int`),
 * its declaring module for a nominal, and the compiler-owned collections'
 * own modules for `Vector`, `Map` and `Set`. That is the whole question a
 * refusal has to answer before it offers a dot form, and it is answerable here,
 * without types, because a prelude signature's first parameter is written out.
 *
 * Conservative by construction: a shape not listed answers `undefined`, and the
 * refusal falls back to naming the qualified spelling alone — a message that is
 * never wrong, only less helpful.
 */
function annotationCompanion(annotation: Resolved.TypeAnnotation): string | undefined {
  switch (annotation.kind) {
    case "Primitive":
      return annotation.name;
    case "Union":
    case "RecordDeclaration":
    case "ExternType":
      return annotation.name;
    case "Vector":
      return "Vector";
    case "Map":
      return "Map";
    case "Set":
      return "Set";
    case "Array":
      return "Array";
    case "JsValue":
      return "JsValue";
    default:
      return undefined;
  }
}

/**
 * A refused call's arguments as the program wrote them, with the first one also
 * rendered as a **dot-call receiver** (Modules §10, #742).
 *
 * The two differ, and have to: a qualified spelling takes each argument
 * unchanged inside its parentheses, while a dot form puts the first one in front
 * of a `.` where the grammar reads it as far as it can. `-7` written there
 * changes the program — `-7.div(2)` parses as `-(7.div(2))` and answers −3 where
 * `Integral.div(-7, 2)` answers −4 — so the two routes one message offers would
 * not be the same operation. The receiver carries whatever parentheses that
 * costs; the argument list never does.
 */
/**
 * One seat a qualified spelling `Name.member` can be written at, as Modules
 * §5.1 rule 1's report reads it — **of the three this pass owns**.
 *
 * They differ in exactly two things — which namespace the bare spelling would
 * be read in, and whether a call's own arguments are available to quote — so
 * the report takes them as data rather than as three callers of three shapes.
 *
 * §5.1 names a fourth, the constraint seats Constraints §8 sends here, and they
 * are **not** here: a binder's obligation and an `honor` head are the checker's
 * to resolve, and it draws the same report from `#unboundAliasRefusal`, off the
 * `ImportRepairs` this pass shares with it and the drop-fix writer both passes
 * call. A `kind: "constraint"` in this union would be a seat nothing can
 * construct — a branch reading as though it meant something, which is the shape
 * a reader trusts and no test can falsify.
 */
interface AliasSeat {
  readonly kind: "term" | "type" | "pattern";
  /** The qualifier: the name before the dot, and what the report speaks about. */
  readonly qualifier: Parsed.Name;
  /** The name after the dot, and what a dropped qualifier would leave behind. */
  readonly bare: string;
  readonly bareSpan: Source.Span;
  /** Term and pattern seats: the scope the bare spelling would be read in. */
  readonly scope?: Scope;
  /** Term seat: the call this access is the callee of, for the repair's words. */
  readonly call?: Parsed.CallExpr;
}

interface WrittenArguments {
  /** Each argument's source text, for the qualified spellings' argument lists. */
  readonly texts: readonly string[];
  /**
   * The first argument as a receiver, parenthesised where the dot would misread
   * it — or `undefined` where **no dot form exists to offer**: a structural
   * value has no companion module to dispatch to (Method Syntax §5), so a tuple,
   * `()`, or a record literal takes the qualified route alone.
   */
  readonly receiver: string | undefined;
  /**
   * Whether the receiver is a **written vector literal**. Paired with a route's
   * `structural`, it is the one shape where a dot-callable member still has no
   * dot: `hash([1, 2])` names the qualified route alone, while `length([1, 2])`
   * keeps `([1, 2]).length()` (Modules §5.5).
   */
  readonly vectorLiteral: boolean;
}

/**
 * Whether an expression can stand in front of a `.` **as written**, or has to be
 * parenthesised first.
 *
 * Three can because the dot cannot reach into their text: a plain name, a field
 * or module access (a dot chain already), and a call. Two more can because their
 * text is **already fully parenthesised** by the grammar that wrote it — a group
 * and an ascription — and a second pair would only double what is there. A tuple
 * and `()` are parenthesised too and are deliberately *not* here: they are not
 * dot receivers at all (`structuralReceiver` below), so the question never
 * reaches this predicate for them.
 *
 * Everything else is parenthesised, which is always legal (a parenthesised
 * receiver dispatches exactly as a bare one does — probed at every literal
 * class) and is only ever noise where it is unnecessary: the message may be
 * wordier than a human would write, never wrong. That asymmetry is the whole
 * reason the test is a small allowlist rather than a list of the shapes that
 * need help — a shape nobody thought of gets parentheses and stays correct.
 */
/** The first name of `a.b.c`, for a path of plain names; `undefined` for anything else. */
function pathRoot(expression: Parsed.Expr): Parsed.Name | undefined {
  if (expression.kind === "Name") return expression.name;
  return expression.kind === "Access" ? pathRoot(expression.receiver) : undefined;
}

function dispatchesAsWritten(expression: Parsed.Expr): boolean {
  return expression.kind === "Name" || expression.kind === "Access" ||
    expression.kind === "Call" || expression.kind === "Group" ||
    expression.kind === "Ascription";
}

/**
 * Whether an expression is a **structural value written out** — a tuple, `()`,
 * or a record literal — and so has no dot form to be offered (Modules §5.5's
 * rider; Method Syntax §5).
 *
 * Dot dispatch reads the receiver's type and looks for the operation in that
 * type's home module. A structural type has none: there is no module addressable
 * under "tuple", and `(1, 2).hash()` cannot resolve however it is spelled. The
 * refusal names the qualified route alone rather than offering a form that
 * cannot work.
 *
 * Read through a group, so a writer's own parentheses do not hide the shape.
 * Read off the *written* expression and nothing else: a **name** of structural
 * type stays offered, because resolution has no types and a rule that guessed
 * would be wrong in the other direction — the qualified route beside it is
 * correct either way.
 */
function structuralReceiver(expression: Parsed.Expr): boolean {
  const inner = expression.kind === "Group" ? expression.expression : expression;
  return inner.kind === "Tuple" || inner.kind === "Unit" || inner.kind === "Record";
}

/**
 * Whether an expression is a **written vector literal** — the receiver half of
 * the structural-member narrowing (Modules §5.5).
 *
 * A `Vector` is not a structural *value* the way a tuple is: it has a companion
 * module, and `([1, 2]).length()` and `([1, 2]).toSeq()` both compile. What it
 * does not have is a place in Method Syntax §4.2's honored table for `Eq`, `Ord`
 * and `Hash`, whose instances at it are automatic (Constraints §4.5) — so those
 * members alone have no dot at a vector. The narrowing is therefore by *name*
 * rather than by receiver: it asks whether any route this name has is one of
 * those members, and drops the dot form for the whole message when one is.
 *
 * Read through a group for `structuralReceiver`'s reason, and off the *written*
 * expression only: a name bound to a vector keeps its dot form, since resolution
 * has no types to know it by.
 */
function vectorLiteralReceiver(expression: Parsed.Expr): boolean {
  const inner = expression.kind === "Group" ? expression.expression : expression;
  return inner.kind === "Vector";
}

/** `Home.name(…)` — one route's qualified spelling, carrying the call's arguments. */
function qualifiedSpelling(
  name: string,
  home: string,
  written: readonly string[] | undefined,
): string {
  return written === undefined
    ? `\`${home}.${name}\``
    : `\`${home}.${name}(${written.join(", ")})\``;
}

/**
 * Modules §10's refusal of a bare reference to a prelude name outside the bare
 * set — **one message shape across all three channels**, differing only in the
 * routes it lists (§5.5's last-but-one bullet).
 *
 * The routes are spelled **in the program's own words**: at a call, with the
 * call's own arguments, so `map(things, f)` draws `things.map(f)`,
 * `Seq.map(things, f)`, `Stream.map(things, f)`; at a reference that is not a
 * call, the qualified names alone. The message invents no identifier the program
 * does not contain — a rewrite naming an argument the reader cannot see is not a
 * rewrite, and the declared parameter names are the callee's words, not theirs.
 *
 * The dot comes first where the function is dot-callable, because it is the
 * everyday surface the design leans on; then **every** visible exporter's
 * qualified spelling, in prelude order, with no elision — a reader deciding
 * between `Seq` and `Stream` needs both spellings in front of them, and the one
 * the dot would have chosen is not knowable here.
 *
 * **No import route is ever named** (ruling 5). The accidental per-name opt-in is
 * not a designed door, and #750 holds the design of one.
 */
function refusedBarePreludeMessage(
  name: string,
  routes: readonly PreludeRoute[],
  written: WrittenArguments | undefined,
): string {
  const spellings: string[] = [];
  // The structural narrowing is a property of the **name at this receiver**, not
  // of one route: `routes.find` picking some *other* qualifying route would put
  // the broken dot form back the moment a second prelude constraint spelled a
  // structurally-instanced member's name. So it gates the whole dot form.
  const noDotAtVector = written !== undefined && written.vectorLiteral &&
    routes.some((route) => route.structural === true);
  const dotted = written === undefined || written.receiver === undefined ||
      noDotAtVector
    ? undefined
    : routes.find((route) =>
      route.dotCallable === true && route.arity === written.texts.length
    );
  if (dotted !== undefined) {
    const rest = written!.texts.slice(1);
    spellings.push(`\`${written!.receiver!}.${name}(${rest.join(", ")})\``);
  }
  for (const route of routes) {
    spellings.push(qualifiedSpelling(name, route.home, written?.texts));
  }
  return `no bare \`${name}\`; write ` +
    (spellings.length === 1 ? spellings[0]! : conjoin(spellings, "or"));
}

/**
 * Modules §10's row for a bare constructor in an **expression** that neither
 * scope nor rule 3's fallback reaches, but that a visible alias's module
 * exports (#763): `Circle(1.0)` under `import Shape`.
 *
 * The same sentence shape as the prelude refusal above and for the same
 * reason — one bare name, the routes it has, in the program's own words
 * (§5.5's #742 rule). The routes here are qualified spellings only: expression
 * position has no constructor door (§9.13), a constructor has no dot form, and
 * the message names no import — the import the reader would need is already
 * written, which is how the compiler knows the constructor at all.
 */
function bareConstructorMessage(
  name: string,
  qualifications: readonly string[],
  written: WrittenArguments | undefined,
): string {
  const spellings = qualifications.map((qualified) =>
    written === undefined
      ? `\`${qualified}\``
      : `\`${qualified}(${written.texts.join(", ")})\``
  );
  return `no bare \`${name}\`; write ` +
    (spellings.length === 1 ? spellings[0]! : conjoin(spellings, "or"));
}

/** Two spans in the order a reader meets them, so a diagnostic can point in source order. */
function orderedBySource(a: Source.Span, b: Source.Span): readonly [Source.Span, Source.Span] {
  return a.start.offset <= b.start.offset ? [a, b] : [b, a];
}

/**
 * Opens a lambda body with the bindings its pattern parameters destructure
 * through, so everything downstream sees the shape a hand-written destructuring
 * `let` would have produced — the binders having already been classified in the
 * head, where they belong.
 */
function openedWith(
  bindings: readonly Resolved.LetPatternItem[],
  body: Resolved.Expr,
): Resolved.Expr {
  if (bindings.length === 0) return body;
  const items: readonly Resolved.Item[] = body.kind === "Block"
    ? [...bindings, ...body.items]
    : [...bindings, { kind: "ExprItem", expression: body, span: body.span }];
  return { kind: "Block", items, span: body.span };
}

/** One prelude module made implicitly available, with the specifier this module imports it by. */
export interface PreludeImport {
  readonly interface: ModuleInterface;
  readonly specifier: string;
  /** The prelude module's full name — `Hex.Option` (Packages §2.3). */
  readonly name: string;
}

/**
 * One module this module imports, keyed by the **name it wrote** (Modules
 * §2.3): `Geometry`, `Render.Geometry`, `Hex.Option`. The resolution of that
 * spelling against the program's package set is the project's (Packages §3),
 * so a name with no entry here was refused there and binds no alias (§5.2).
 */
export interface ModuleImport {
  readonly interface: ModuleInterface;
  /**
   * The **specifier the emitter writes** for this edge — computed from the two
   * modules' full names and their package directories (Modules §11.2, Packages
   * §6), never from any path the source wrote, because the source wrote none.
   */
  readonly specifier: string;
  /** The imported module's full name, for the diagnostics that name it. */
  readonly name: string;
}

export interface ResolveOptions {
  readonly imports?: ReadonlyMap<string, ModuleImport>;
  /** Program modules already compiled, for the pattern expected-type door. */
  readonly patternHomes?: readonly ModuleImport[];
  /**
   * How `import <written>` would resolve for this module, asked at a refusal
   * rather than at an import (Modules §5.1 rule 1's repair clause; Packages §3).
   *
   * A function, because the question is about a spelling the module never wrote:
   * `imports` holds what it did write, and the whole program's module set —
   * which only `compileProject` has — is what says whether `import Rat` would
   * answer, be contested, or reach nothing. A caller that supplies none gets the
   * report without its repair clause, which is the same answer the third case
   * gives and is always true.
   */
  readonly importRepair?: (written: string) => ImportRepair | undefined;
  /**
   * The module's applied-edit writer, **shared with the checker** so the four
   * seats of Modules §5.1 rule 1 offer one import line between them (§5.1's
   * "one edit per module, however many seats draw the report"). A caller that
   * supplies none — every pass-level `resolve` in a unit test — gets a writer
   * of this module's own, which is the same edits with no one to share them
   * with.
   */
  readonly repairs?: ImportRepairs;
  readonly symbolBase?: number;
  readonly unionBase?: number;
  readonly recordBase?: number;
  readonly externTypeBase?: number;
  /** Identities reserved by an earlier data-only check of this source. */
  readonly dataIds?: {
    readonly symbols: ReadonlyMap<number, Resolved.SymbolId>;
    readonly unions: ReadonlyMap<number, Resolved.UnionId>;
    readonly records: ReadonlyMap<number, Resolved.RecordId>;
    readonly externTypes: ReadonlyMap<number, Resolved.ExternTypeId>;
  };
  /**
   * The prelude modules, implicitly in scope in every non-prelude module. Their
   * names are seeded into a shadowable fallback scope (local declarations win),
   * and a used-names-only import is synthesized per prelude module that a module
   * references, so emission stays free of unused prelude imports.
   */
  readonly prelude?: readonly PreludeImport[];
  /**
   * Whether this module is a privileged runtime module. Only runtime modules may
   * name the hidden `Node` trie intrinsic (`Node.empty/get/set/copy`); in user
   * code `Node` resolves as an ordinary — and therefore unknown — name, so the
   * intrinsic stays unimportable and invisible. See the persistent-collections
   * design note §5.2.
   */
  readonly runtime?: boolean;
  /**
   * Whether this module is compiled as **standard-library source**, the privilege
   * the intrinsic door is gated on (`spec/intrinsics.md` §5.2). Every member of
   * the package `Hex` holds it (#927): the prelude set, the injected runtime
   * modules, and the library members reached by import. A host may explicitly
   * grant a supplied source the registered member's seat when compiling the
   * standard library itself; names and paths never infer that grant.
   *
   * The privilege attaches to *how the module is compiled*, never to its text, and
   * unlike `runtime` it puts no name into scope: the door is a declaration form,
   * so there is nothing for unprivileged source to leak (§5.3). All an
   * unprivileged module can even type is the reserved specifier, which fails
   * closed with a named rewrite.
   */
  readonly privileged?: boolean;
  /**
   * Whether this module may declare the core constraints the prelude declares
   * (`NON_REDECLARABLE_CONSTRAINTS`) rather than having them refused as twins: a
   * prelude or runtime member's privilege, which follows membership as
   * `privileged` does. A library member of `Hex` holds the door without it
   * (#927): opening the door to every member opened nothing else.
   */
  readonly declaresCoreConstraints?: boolean;
  /**
   * The primitive this module is the fixed prelude companion of, when it is one
   * (`Resolved.Module.companionPrimitive` — #344). Settled by the caller from
   * registered membership and never from the module's text, because a primitive has
   * no declaration for text to point at.
   */
  readonly companionPrimitive?: Resolved.PrimitiveName;
  /**
   * This module's project-root-normalized path — the same string
   * `compileProject` keys its module map on.
   *
   * Two things are built from it and nothing else is: `Resolved.Module.path`,
   * and the `declaringPath` stamped on every union and record *this* module
   * declares. Both exist for Collections Part 5 §3.3's diagnostic, which names
   * the file a missing `Iterable` instance belongs in; the path is normalized
   * against the project root precisely so an importing module inherits it by
   * plain copy and relativizes once, at the message, against its own path.
   *
   * Like `privileged` and `companionPrimitive`, it is settled by the caller and
   * never by the module's text — a file does not know where it lives.
   */
  readonly path?: string;
  /**
   * This module's source text, for the one diagnostic that quotes the program
   * back to itself: Modules §10's refusal of a bare prelude name, whose routes
   * are spelled **with the call's own arguments** (§5.5 — "the message invents
   * no identifier the program does not contain"). Nothing else reads it, and a
   * caller that omits it gets the non-call form of that message, which names
   * qualified spellings alone and is always well-formed. The `assert(c,
   * message)` refusal reads it too, for its rewrite, which a caller that omits
   * it goes without (Exceptions §8.7).
   */
  readonly text?: string;
  /**
   * This module's **brand identity** (`spec/exceptions.md` §7.1, #488): the
   * string every exception declared here carries as `$hex`, and the literal its
   * `.d.ts` face publishes.
   *
   * A module's identity in Hexagon is its **declared name** (Modules §1, #829),
   * so the spelling is the module's full name (Packages §2.3): `Client.Errors`
   * for a project module of that name, `Acme.Parser` under a manifest `name`,
   * `Hex.Seq` for a standard-library module — wherever in the project its file
   * happens to sit, since no path reaches this. Only `compileProject` knows the
   * package a module belongs to, so only it can spell this; like `path` and
   * `privileged`, it is settled by the caller and never by the module's text.
   *
   * Absent for a pass-level harness that compiles a module with no project
   * around it, which brands `""` — one module, no second identity to be
   * distinguished from.
   */
  readonly identity?: string;
  /**
   * The **resolving package's** name (Packages §3.1), where it declared one —
   * this module's own package, which is `Hex` for a standard-library module and
   * the project's manifest `name` for a project module.
   *
   * One thing reads it: the import lines the repair family prints
   * (`displayModuleName`). Packages §3.3 refuses a package qualifying its own
   * module, so `import Acme.Lib` inside `Acme` is a line the language rejects —
   * a repair has to elide the segment §3.2 already elides, and only the caller
   * knows which segment that is.
   *
   * Absent for an unnamed project and for a pass-level harness alike, which is
   * the same answer in both: nothing to elide.
   */
  readonly packageName?: string;
  /**
   * Where an assertion's report says this module's file is (Exceptions §8.7):
   * its path from its package's directory, under its package's name where the
   * package is not the project, or the name a host gives a source with no
   * file. Settled by the caller, as `path` is. Absent for a pass-level harness,
   * whose reports name the file's own path.
   */
  readonly place?: string;
}

export function resolve(
  module: Parsed.Module,
  options: ResolveOptions = {},
): Resolved.Module {
  const diagnostics = new Diagnostics.Bag();
  for (const diagnostic of module.diagnostics) diagnostics.add(diagnostic);

  return new Resolver(diagnostics, options).resolve(module);
}

/**
 * What kind of binding an `extern` block's declarations produce.
 *
 * A foreign one is `extern` — the value came from outside and the compiler knows
 * nothing about it beyond the declaration it was asked to believe. An intrinsic
 * one is `fun`, because that is what `spec/intrinsics.md` §3.1 makes it: "After
 * the declaration, the binding is an **ordinary module-level binding**: same
 * typing, visibility, collision, and occlusion rules as any other." §8.1 spends
 * that immediately — Method Syntax §4.2's companion operation set is built from
 * ordinary function bindings, and an exported intrinsic declaration has to be in
 * it for `source.memoize()` to dispatch the way every sibling combinator does.
 */
function externBindingKind(specifier: string): "fun" | "extern" {
  return isIntrinsicScheme(specifier) ? "fun" : "extern";
}

/**
 * A dictionary's preferred spelling: Dictionary Sharing §5's family
 * `__<Constraint>_<Subject>`, sitting directly under Lexer §3.2's reserved `__`
 * prefix like every other generated name (#425).
 *
 * Read `__Eq_Rat` as "honor `Eq<Rat>`". The flattening is not injective —
 * underscores are legal in constraint and type-constructor names — which is one
 * of the two reasons `nameDictionaries` exists.
 */
export function dictionaryName(constraint: string, subject: string): string {
  return `__${constraint}_${subject}`;
}

/**
 * A member seat's preferred spelling: the dictionary family's name with the
 * member appended (`spec/constraints.md` §6.1 — a generated family keyed
 * (constraint, subject, member), which is what `__Show_Int_show` reads as).
 *
 * `dictionary` is the instance's *preferred* spelling, never a suffixed local:
 * seats and dictionaries are one rank assigned in one pass, so a seat that read
 * a neighbour's already-resolved local would depend on the order the pass
 * happened to visit them in.
 */
export function memberSeatName(dictionary: string, member: string): string {
  return `${dictionary}_${member}`;
}

/**
 * Dictionary Sharing §5's naming and collision rules, applied once per module
 * over every dictionary that will hold a module-level seat (#425).
 *
 * Two things are decided here, and nothing else is:
 *
 * - **Imported names are unaliased by default.** A consumer binds an imported
 *   dictionary under the exporter's interface name, read from the resolved
 *   interface, whenever that spelling is uncontested. The unconditional
 *   per-file alias prefix this replaced meant a re-export chain grew a prefix
 *   per hop; re-binding the interface name at each hop is what stops the
 *   compounding.
 * - **A contested spelling suffixes every contestant.** When more than one
 *   dictionary wants one spelling, all of them take `_1`-upward suffixes and
 *   none keeps the bare name — so a bare dictionary name certifies that its
 *   spelling is uncontested in the module it appears in. Suffixes are assigned
 *   in the canonical order §5 fixes: declared instances in declaration order,
 *   each followed by its **member seats** in member declaration order
 *   (Constraints §6.1, #444), then hoisted bindings in emission order, then
 *   imports in specifier order, with the prelude channel last. Same module,
 *   same names, every compile.
 *
 *   A seat is a declared contestant in every sense, §8's export clause
 *   included: it keeps the bare spelling at the interface unless another
 *   declared name of the module contests it, so a consumer routing a concrete
 *   member call reads an uncontested name and predicts nothing.
 *
 *   The **hoisted** rank is not assigned here, and cannot be (#449): a hoisted
 *   binding exists only because some use site demanded its ground evidence
 *   tree, and those trees are the checker's output — they do not exist when
 *   this runs. The emitter mints those names against the seats decided here,
 *   through Lexer §3.2's probe, so a hoisted binding steps aside rather than
 *   pushing a declared instance off its spelling. That is narrower than §5's
 *   "none keeps the bare name" whenever a hoisted binding is one of the
 *   contestants; `dictionary-sharing.test.ts` pins what happens instead.
 *
 * Two arrivals of the *same* dictionary are not a contest: the same identity
 * reaching a module by two routes (a diamond of re-exports, or an import beside
 * a direct one) is one dictionary and takes one seat, under one name. Emission
 * binds it once — see the emitter's import rendering.
 *
 * §8's export rule is decided here too, because it is the same assignment read
 * from the other side, and it turns on **declared**, not on exported: the
 * plumbing sweep re-exports every imported dictionary in transit, so "exported"
 * would name almost everything and decide nothing. A declared instance keeps the
 * bare spelling at the interface unless another *declared* instance of the same
 * module contests it — nothing arriving from outside can rename a module's own
 * instance out from under its consumers. A transit copy is the other side of
 * that: it carries its §5 suffix at the interface whenever a declared instance
 * or another transit copy contests the spelling, and re-binds its incoming
 * interface name when the only contest is with an internal name.
 */
export function nameDictionaries(
  items: readonly Resolved.Item[],
  preludeInstances: readonly Resolved.PreludeInstance[],
): {
  readonly items: readonly Resolved.Item[];
  readonly preludeInstances: readonly Resolved.PreludeInstance[];
} {
  interface Seat {
    readonly preferred: string;
    /** Declared here, rather than arriving through an import. */
    readonly declared: boolean;
    local: string;
  }
  const byIdentity = new Map<string, Seat>();
  const groups = new Map<string, Seat[]>();
  const seat = (preferred: string, declared: boolean): Seat => {
    const entry: Seat = { preferred, declared, local: preferred };
    const group = groups.get(preferred);
    if (group === undefined) groups.set(preferred, [entry]);
    else group.push(entry);
    return entry;
  };
  const importedSeat = (identity: string, preferred: string): Seat => {
    const existing = byIdentity.get(identity);
    if (existing !== undefined) return existing;
    const entry = seat(preferred, false);
    byIdentity.set(identity, entry);
    return entry;
  };

  const declaredSeats = new Map<Resolved.HonorItem, Seat>();
  const memberSeats = new Map<Resolved.HonorItem, Seat[]>();
  for (const item of items) {
    if (item.kind !== "Honor") continue;
    declaredSeats.set(item, seat(item.dictionary, true));
    // §5's canonical order: "member seats with their instance in member
    // declaration order". With their instance, so a member seat is a declared
    // contestant seated immediately behind the record it fills — not a rank of
    // its own after every dictionary.
    memberSeats.set(
      item,
      item.memberSeats.map(({ seat: preferred }) => seat(preferred, true)),
    );
  }
  const importedSeats = new Map<Resolved.InstanceImport | Resolved.PreludeInstance, Seat>();
  for (const item of items) {
    if (item.kind !== "Import") continue;
    for (const instance of item.instances) {
      importedSeats.set(
        instance,
        importedSeat(instance.identity, instance.importedDictionary),
      );
    }
  }
  for (const instance of preludeInstances) {
    importedSeats.set(
      instance,
      importedSeat(instance.identity, instance.importedDictionary),
    );
  }

  // Nothing contested, nothing to rewrite — the overwhelmingly common shape.
  if ([...groups.values()].every((group) => group.length === 1)) {
    return { items, preludeInstances };
  }

  const taken = new Set(groups.keys());
  for (const group of groups.values()) {
    if (group.length === 1) continue;
    let suffix = 1;
    for (const entry of group) {
      let candidate = `${entry.preferred}_${suffix}`;
      // A suffixed spelling can itself be some other dictionary's preferred one
      // (`__Eq_Rat_1` is what `honor Eq_Rat_1<...>` would want). Keep probing —
      // §5's rule is "rename everything renameable", and the numbering stays
      // deterministic because the candidate order is.
      while (taken.has(candidate)) candidate = `${entry.preferred}_${++suffix}`;
      taken.add(candidate);
      entry.local = candidate;
      suffix += 1;
    }
  }

  /** §8: the spelling this module's *interface* publishes for a declared seat. */
  const exportedName = (entry: Seat): string => {
    const group = groups.get(entry.preferred) ?? [];
    return group.filter(({ declared }) => declared).length > 1
      ? entry.local
      : entry.preferred;
  };

  return {
    items: items.map((item): Resolved.Item => {
      if (item.kind === "Honor") {
        const entry = declaredSeats.get(item)!;
        const exported = exportedName(entry);
        const seats = memberSeats.get(item) ?? [];
        return {
          ...item,
          dictionary: entry.local,
          ...(exported === entry.local ? {} : { exportedDictionary: exported }),
          memberSeats: item.memberSeats.map(({ member }, index) => {
            const assigned = seats[index]!;
            const exportedSeat = exportedName(assigned);
            return {
              member,
              seat: assigned.local,
              ...(exportedSeat === assigned.local ? {} : { exportedSeat }),
            };
          }),
        };
      }
      if (item.kind !== "Import") return item;
      return {
        ...item,
        instances: item.instances.map((instance) => ({
          ...instance,
          localDictionary: importedSeats.get(instance)!.local,
        })),
      };
    }),
    preludeInstances: preludeInstances.map((instance) => ({
      ...instance,
      localDictionary: importedSeats.get(instance)!.local,
    })),
  };
}

/**
 * One interface per resolved module, for the life of that module's tree.
 *
 * A module's interface is a pure function of its resolved tree, and
 * `compileProject` asks for it once **per edge**: every module of a program sees
 * every prelude module, so a 45-member standard library was rebuilt 45 times for
 * each module compiled after it. The answer is the same every time, so the memo
 * is the whole fix — and it is a `WeakMap` rather than a field on the tree
 * because a `Resolved.Module` is a pass's output rather than a place to keep
 * derived state, and because the entry has to go when the tree does.
 *
 * Consumers must treat the answer as **shared**: it is handed to every importer
 * of the module, and inside the cached standard-library prefix it outlives the
 * compile that built it.
 */
const moduleInterfaces = new WeakMap<Resolved.Module, ModuleInterface>();

export function moduleInterface(module: Resolved.Module): ModuleInterface {
  const memoized = moduleInterfaces.get(module);
  if (memoized !== undefined) return memoized;
  const computed = computeModuleInterface(module);
  moduleInterfaces.set(module, computed);
  return computed;
}

function computeModuleInterface(module: Resolved.Module): ModuleInterface {
  const symbols = new Map(module.symbols.map((symbol) => [symbol.id, symbol]));
  const terms = new Map<string, Resolved.Symbol>();
  const patterns = new Map<string, Resolved.PatternReference>();
  const unions = new Map<string, Resolved.Union>();
  const records = new Map<string, Resolved.RecordDeclaration>();
  const exceptions = new Map<string, Resolved.ExceptionItem>();
  const aliases = new Map<string, Resolved.TypeAliasItem>();
  const externTypes = new Map<string, Resolved.ExternTypeDeclaration>();
  const discoveredInstances: InstanceInterface[] = module.items.flatMap((item): InstanceInterface[] => {
    if (item.kind === "Honor") {
      return [{
        identity: `${Number(module.fileId)}:${item.dictionary}`,
        constraint: item.constraint,
        constraintIdentity: item.constraintIdentity,
        typeParameters: item.typeParameters,
        subject: item.subject,
        impliedTypes: item.impliedTypes,
        // §8: the interface publishes the bare spelling even when a local
        // collision suffixed the binding behind it. Only a *declared*-versus-
        // declared contest pushes a suffix this far — an import or a hoisted
        // binding never outranks the module's own instance for its interface
        // name — and then `exportedDictionary` is the suffixed name itself.
        dictionary: item.exportedDictionary ?? item.dictionary,
        // The declaring module's own answer, at the one seat that holds it: a
        // `derives` clause and a `= derive` body both land here as `derived`,
        // and neither is visible to any consumer (#644).
        derived: item.derived,
        ...(module.companionPrimitive === "String" &&
            item.constraintIdentity === preRegisteredConstraintIdentity("Iterable") &&
            item.subject.kind === "Primitive" && item.subject.name === "String"
          ? { canonicalStringIterable: true as const }
          : {}),
        // §8's export clause read from the other side, seat by seat: the bare
        // spelling unless a declared-versus-declared contest pushed a suffix
        // this far. `declaringPath` is this module's, because this is the arm
        // where the instance is declared.
        memberSeats: item.memberSeats.map(({ member, seat, exportedSeat }) => ({
          member,
          seat: exportedSeat ?? seat,
        })),
        ...(module.path === undefined ? {} : { declaringPath: module.path }),
        span: item.span,
      }];
    }
    if (item.kind !== "Import") return [];
    return item.instances.map((instance) => ({
      identity: instance.identity,
      constraint: instance.constraint,
      constraintIdentity: instance.constraintIdentity,
      typeParameters: instance.typeParameters,
      subject: instance.subject,
      impliedTypes: instance.impliedTypes,
      dictionary: instance.localDictionary,
      // Untouched in transit: the seats belong to the declaring module and are
      // reached there, never through the hop that carried the dictionary, and
      // `derived` is the declaring module's word in the same way.
      derived: instance.derived,
      ...(instance.canonicalStringIterable === true
        ? { canonicalStringIterable: true as const }
        : {}),
      memberSeats: instance.memberSeats,
      ...(instance.declaringPath === undefined
        ? {}
        : { declaringPath: instance.declaringPath }),
      span: instance.span,
    }));
  });
  const instances = [...new Map(
    discoveredInstances.map((instance) => [instance.identity, instance]),
  ).values()];
  const constraints = new Map<string, Resolved.ConstraintItem>();
  const constraintMembers = new Map<string, Resolved.Symbol>();
  // Local declarations first, then what this module's own imports reached. Both
  // halves are metadata; only the exported local ones become nameable above.
  const visible = new Map<string, Resolved.ConstraintItem>();
  for (const item of module.items) {
    if (item.kind !== "ConstraintDeclaration") continue;
    visible.set(item.identity, item);
    if (!item.exported) continue;
    constraints.set(item.name, item);
    for (const member of item.members) {
      const symbol = symbols.get(member.binding.symbol);
      if (symbol !== undefined) constraintMembers.set(member.binding.name, symbol);
    }
  }
  for (const declaration of module.visibleConstraints) {
    if (!visible.has(declaration.identity)) visible.set(declaration.identity, declaration);
  }
  for (const item of module.items) {
    if (item.kind === "ExternBlock") {
      for (const declaration of item.declarations) {
        if (!declaration.exported) continue;
        if (declaration.kind === "ExternType") externTypes.set(declaration.localName, declaration);
        else {
          const symbol = symbols.get(declaration.binding.symbol);
          if (symbol !== undefined) terms.set(declaration.localName, symbol);
        }
      }
      continue;
    }
    if (!('exported' in item) || item.exported !== true) continue;
    if (item.kind === "Let" || item.kind === "Fun") {
      const symbol = symbols.get(item.binding.symbol);
      if (symbol !== undefined) terms.set(item.binding.name, symbol);
    } else if (item.kind === "TypeAlias") {
      aliases.set(item.name, item);
    } else if (item.kind === "Union") {
      const union = module.unions.find(({ id }) => id === item.union);
      if (union !== undefined) unions.set(item.name, union);
      for (const constructor of item.opaque ? [] : item.constructors) {
        const symbol = symbols.get(constructor.binding.symbol);
        if (symbol !== undefined) terms.set(constructor.binding.name, symbol);
      }
      // Foreign Enums §2.3: `export extern enum` exports the local nominal type,
      // every local constructor, **and the generated conversion bindings** —
      // §5.2's `fromJsT`/`toJsT`, which are ordinary terms and cross as ordinary
      // terms. A private declaration exports neither, like any private `let`.
      for (const binding of item.conversions === undefined ? [] : [item.conversions.fromJs, item.conversions.toJs]) {
        const symbol = symbols.get(binding.symbol);
        if (symbol !== undefined) terms.set(binding.name, symbol);
      }
    } else if (item.kind === "RecordDeclaration") {
      const record = module.records.find(({ id }) => id === item.record);
      const symbol = symbols.get(item.constructor.symbol);
      if (record !== undefined) records.set(item.name, record);
      if (!item.opaque && symbol !== undefined) terms.set(item.name, symbol);
    } else if (item.kind === "Exception") {
      const symbol = symbols.get(item.binding.symbol);
      if (symbol !== undefined) terms.set(item.binding.name, symbol);
      exceptions.set(item.binding.name, item);
    }
  }
  // Modules §5.3's generalisation law, read off the declaration form: a
  // `widens` binding is a member's wider face and shares its visibility rule
  // (Constraints §4.7, #546). Before the form existed this was a spelling
  // coincidence the interface had to guess at.
  const widensBindings = new Set(
    module.items.flatMap((item) =>
      item.kind === "Let" && item.widens !== undefined ? [item.binding.name] : []
    ),
  );
  let fraction: Resolved.PatternReference | undefined;
  for (const item of module.items) {
    if (item.kind !== "PatternDeclaration" || item.fraction !== true) continue;
    fraction = {
      identity: item.identity,
      declaredName: item.name,
      emitted: patternExportName(item.name),
      view: item.view.binding.symbol,
      ...(item.build === undefined ? {} : { build: item.build.binding.symbol }),
      componentNames: item.head?.components.map(({ name }) => name) ?? [],
      declaringModule: module.path ?? "",
      ...(module.path === undefined ? {} : { declaringPath: module.path }),
      exported: true,
      declarationSpan: item.span,
    };
  }
  for (const item of module.items) {
    if (item.kind !== "PatternDeclaration" || !item.exported) continue;
    patterns.set(item.name, {
      identity: item.identity,
      declaredName: item.name,
      emitted: patternExportName(item.name),
      view: item.view.binding.symbol,
      ...(item.build === undefined ? {} : { build: item.build.binding.symbol }),
      componentNames: item.head?.components.map(({ name }) => name) ?? [],
      declaringModule: module.path ?? "",
      ...(module.path === undefined ? {} : { declaringPath: module.path }),
      exported: true,
      declarationSpan: item.span,
    });
  }
  return {
    module,
    terms,
    patterns,
    unions,
    records,
    exceptions,
    aliases,
    externTypes,
    instances,
    constraints,
    constraintMembers,
    visibleConstraints: [...visible.values()],
    widensBindings,
    ...(fraction === undefined ? {} : { fraction }),
  };
}

/**
 * What a module's internal export spellings are computed from, for
 * `Resolved.ImportItem.internalNames` — see its documentation for why an
 * importer is given the inputs rather than the names.
 *
 * All three clauses are the emitter's own-module enumerations on the far side, item
 * kind for item kind: `constraints` is what `moduleInterface` fills from this
 * module's `export constraint` items and nothing else, and the term walk reads
 * the declaration's own items rather than the interface's `terms` map, because
 * that map also holds constructors and exception names — which mint no internal
 * spelling and, being uppercase-start, can contest none either. Counting them
 * on one side only is the way the two sides would drift.
 *
 * Exported for the one import the resolver does not write: Method Syntax §8.2's
 * added companion import (#585), which emission mints for a dot call that
 * reached a module no import item here names. It has to read the exporter's
 * spellings by the same rule as every written import, and that rule is this
 * function rather than a description of it.
 */
export function internalNameInputs(
  imported: ModuleInterface | undefined,
): Resolved.InternalNameInputs {
  if (imported === undefined) return { fixed: [], members: [], terms: [] };
  const fixed = imported.module.items.flatMap((item) =>
    item.kind === "PatternDeclaration" ? [patternExportName(item.name)] : []
  );
  const members = [...imported.constraints.values()].flatMap((declaration) =>
    declaration.members.map(({ binding, defaultValue }) => ({
      name: binding.name,
      defaulted: defaultValue !== undefined,
    }))
  );
  const terms = imported.module.items.flatMap((item) => {
    if (item.kind === "ExternBlock") {
      return item.declarations.flatMap((declaration) =>
        declaration.exported && declaration.kind !== "ExternType"
          ? [declaration.localName]
          : []
      );
    }
    // A literal `extern enum`'s conversions are exported *terms* with
    // non-uppercase spellings (Foreign Enums §5.2), so they contest an internal
    // export name exactly as a `let` does and belong on this list for the same
    // reason. Its constructors do not: they are uppercase-start, like every
    // other union's.
    if (item.kind === "Union" && item.exported && item.conversions !== undefined) {
      return [item.conversions.fromJs.name, item.conversions.toJs.name];
    }
    return (item.kind === "Let" || item.kind === "Fun") && item.exported
      ? [item.binding.name]
      : [];
  });
  return { fixed, members, terms };
}

/**
 * The exported terms whose value form admits Algorithm N editions, for
 * `Resolved.ImportItem.specializableTerms` — see its documentation for why the
 * fact travels instead of being predicted from the scheme.
 *
 * The predicate is `isSpecializable` in the emitter's `specializations.ts`,
 * item kind for item kind, and the two must stay in step: an over-report is a
 * call to an edition the exporter never wrote, an under-report is only a missed
 * optimization. A foreign row mints no edition and is absent for that reason —
 * `extern` declarations carry no Hexagon body to specialize.
 */
function specializableTerms(
  imported: ModuleInterface | undefined,
): readonly string[] {
  if (imported === undefined) return [];
  return imported.module.items.flatMap((item) =>
    (item.kind === "Fun" || (item.kind === "Let" && item.value.kind === "Lambda")) &&
      item.exported
      ? [item.binding.name]
      : []
  );
}

class Scope {
  readonly #bindings = new Map<string, Resolved.SymbolId>();
  /**
   * Every binding in the order it was made, kept alongside the lookup map for
   * `Resolved.Module.scopes`. The map cannot serve: it holds only the *winner*
   * for each name, and it has no record of where a binding became visible.
   */
  readonly recorded: Resolved.ScopeBinding[] = [];
  /**
   * The source this scope governs. Assigned after construction only for the
   * prelude layer, which exists before there is a module to measure.
   */
  region: Source.Span | undefined;

  constructor(readonly parent?: Scope, region?: Source.Span, readonly body = false) {
    this.region = region;
  }

  /**
   * @param visibleFrom Where the name comes into scope, for a binder that does
   * not scope over its whole region. Sequential `let` and `var` are the only
   * ones; everything else is declared before the region's body is walked.
   */
  define(name: string, symbol: Resolved.SymbolId, visibleFrom?: number): void {
    this.#bindings.set(name, symbol);
    this.recorded.push({
      name,
      symbol,
      visibleFrom: visibleFrom ?? this.region?.start.offset ?? 0,
    });
  }

  /**
   * Every binding of this scope a lookup has landed on. Any lookup counts, a
   * claim's rebinding check as much as a use, so a symbol absent here is one
   * nothing read (the unused-repeat edit of `#reportBoundTwice` relies on it).
   */
  readonly used = new Set<Resolved.SymbolId>();

  lookupLocal(name: string): Resolved.SymbolId | undefined {
    const own = this.#bindings.get(name);
    if (own !== undefined) this.used.add(own);
    return own;
  }

  lookup(name: string): Resolved.SymbolId | undefined {
    // A loop up the enclosing scopes, rather than a frame for each.
    for (let scope: Scope | undefined = this; scope !== undefined; scope = scope.parent) {
      const own = scope.lookupLocal(name);
      if (own !== undefined) return own;
    }
    return undefined;
  }

  /**
   * The scope `lookup` would answer from, or `undefined` if nothing binds the
   * name. What the symbol alone cannot tell a caller: a prelude term and an
   * explicit import of that same term are one `SymbolId`, so "did this reference
   * land on the prelude layer?" is a question about the *layer* that held it.
   */
  lookupOwner(name: string): Scope | undefined {
    for (let scope: Scope | undefined = this; scope !== undefined; scope = scope.parent) {
      if (scope.#bindings.has(name)) return scope;
    }
    return undefined;
  }
}

class Resolver {
  readonly #symbols = new Map<Resolved.SymbolId, Resolved.Symbol>();
  readonly #importedSymbols = new Map<Resolved.SymbolId, Resolved.Symbol>();
  /** The honor-block member currently being resolved (Constraints §4.6). */
  readonly #honorMembers: Parsed.Name[] = [];
  readonly #unions: Resolved.Union[] = [];
  readonly #records: Resolved.RecordDeclaration[] = [];
  readonly #externTypes: Resolved.ExternTypeDeclaration[] = [];
  /** Pattern declarations are top-down; imports contribute module-wide. */
  readonly #ownPatterns = new Map<string, Resolved.PatternReference>();
  readonly #importedPatterns = new Map<string, Resolved.PatternCandidate[]>();
  readonly #doorPatterns = new Map<string, Resolved.PatternCandidate[]>();
  /**
   * The fraction `//` builds and takes apart (Operators §6.4): the prelude
   * `Rat`'s private pattern and its `create`, reached by identity through the
   * prelude members seated before this module. Absent in a prelude module
   * seated before `Rat`, in `Rat.hex` itself, and in a compile with no prelude.
   */
  #fraction: { readonly candidate: Resolved.PatternCandidate; readonly create: Resolved.Symbol } | undefined;
  readonly #patternHomes: readonly ModuleImport[];
  readonly #laterPatterns = new Map<string, { readonly name: Parsed.Name; readonly span: Source.Span }>();
  readonly #unionNames = new Map<string, Resolved.UnionId>();
  readonly #unionArities = new Map<string, number>();
  readonly #recordNames = new Map<string, Resolved.RecordId>();
  /** Record identities the prelude supplies, by name, immune to local occlusion. */
  readonly #preludeRecords = new Map<string, Resolved.RecordId>();
  /** Union identities the prelude supplies, by name, immune to local occlusion. */
  readonly #preludeUnions = new Map<string, Resolved.UnionId>();
  readonly #recordArities = new Map<string, number>();
  readonly #externTypeNames = new Map<string, Resolved.ExternTypeId>();
  /**
   * The arity of each **parameterized** extern type this module declares (#927,
   * `spec/intrinsics.md` §3.3). Only an intrinsic `type` row can have one; a
   * name absent here is monomorphic, which is every foreign extern type.
   */
  readonly #externTypeArities = new Map<string, number>();
  /**
   * *(#927.)* Door rows whose declared arity §11's type-key arity row already
   * refused, by local name. A use of one takes its arguments as written and
   * draws nothing further: the declaration was the typo, and one typo is one
   * report.
   */
  readonly #arityRefusedExternTypes = new Set<string>();
  readonly #typeAliases = new Map<string, Parsed.TypeAliasItem | Resolved.TypeAliasItem>();
  /**
   * The **written** alias declarations of this module, kept beside
   * `#typeAliases` because that map is overwritten with the resolved item as
   * each alias is resolved (§4.2's expansion), and a resolved annotation names
   * declarations rather than the module alias the author reached them through.
   *
   * That qualifier is the one thing `#typeHomeModule` needs, so it is kept
   * where nothing overwrites it.
   */
  readonly #writtenTypeAliases = new Map<string, Parsed.TypeAliasItem>();
  readonly #unionDeclarations = new WeakMap<Parsed.UnionItem, Resolved.UnionId>();
  readonly #recordDeclarations = new WeakMap<Parsed.RecordItem, Resolved.RecordId>();
  readonly #externTypeDeclarations = new WeakMap<Parsed.ExternTypeDeclaration, Resolved.ExternTypeId>();
  readonly #resolvingAliases: string[] = [];
  readonly #imports: ReadonlyMap<string, ModuleImport>;
  readonly #dataIds: ResolveOptions["dataIds"];
  readonly #runtime: boolean;
  readonly #privileged: boolean;
  readonly #declaresCoreConstraints: boolean;
  readonly #companionPrimitive: Resolved.PrimitiveName | undefined;
  /** This module's own path; see `ResolveOptions.path`. */
  readonly #path: string | undefined;
  /** `ResolveOptions.place`. */
  readonly #place: string | undefined;
  /** This module's brand identity; see `ResolveOptions.identity`. */
  readonly #identity: string;
  /**
   * This module's **declared name** (Modules §2.1) — `Runtime.Regex` — filled at
   * `resolve`'s entry from the header the parser read.
   *
   * Read by one check: §3.3's declarer list, which names the modules permitted
   * to declare a given intrinsic type key by declared name. A path would not do
   * — the language reads none (Modules §9.2), and a project file standing in for
   * a runtime member sits at the member's basename and declares the member's
   * name, which is exactly the fact this compares.
   */
  #declaredModuleName = "";
  /** This module's source text; see `ResolveOptions.text`. */
  readonly #text: string | undefined;
  /** The resolving package's name; see `ResolveOptions.packageName`. */
  readonly #packageName: string | undefined;
  /**
   * The call whose callee is being resolved, when that callee is a bare name.
   *
   * Modules §5.5 spells a refused prelude name's routes with **the call's own
   * arguments**, and the refusal is raised where the name fails to resolve — one
   * frame below the call. Rather than thread a context parameter through every
   * expression form, the `Call` case parks its own node here for exactly the
   * length of its callee's resolution, and the refusal reads it by identity: a
   * name that is not this call's callee (an argument, say) finds nothing and
   * takes the non-call form.
   */
  #calleeOf: Parsed.CallExpr | undefined;
  /**
   * The expression standing as the right operand of a `|>`, while it is being
   * resolved — the one call shape whose written arguments are not the call's
   * own (see `#writtenArguments`). Parked by the `Binary` case exactly as
   * `#calleeOf` is by the `Call` case, and compared by identity.
   */
  #pipeStage: Parsed.Expr | undefined;
  readonly #preludeScope = new Scope();
  /** Every scope opened, in the order they were opened — see `Module.scopes`. */
  readonly #openScopes: Scope[] = [];
  /**
   * Where a *sequential* pattern binder comes into scope: the end of the `let`
   * that introduced it. Held here rather than threaded through
   * `#resolvePattern`, which recurses a dozen ways and would carry the value
   * unchanged down every one of them; only the one caller that classifies its
   * binders as sequential ever sets it.
   */
  #sequentialVisibleFrom: number | undefined;
  #moduleScope: Scope | undefined;
  readonly #preludeTerms = new Map<Resolved.SymbolId, Resolved.Symbol>();
  readonly #preludeTypeNames = new Set<string>();
  readonly #preludeSpecifierBySymbol = new Map<Resolved.SymbolId, string>();
  readonly #preludeInterfaceBySpecifier = new Map<string, ModuleInterface>();
  /**
   * Each visible prelude module's **full name**, by the specifier this module
   * imports it under — what the synthesized import stamps as its `moduleName`,
   * so that every `Resolved.ImportItem` names a module and no reader of one has
   * to read a specifier back into a name.
   */
  readonly #preludeNameBySpecifier = new Map<string, string>();
  /**
   * File ids of the prelude modules visible here — how an *explicit* import is
   * recognized as naming one (#263). By module identity rather than by
   * specifier: the same module is `./Option` from the root and `../Option` from
   * a subdirectory, and a predicate reading the text would answer differently
   * for one module.
   */
  readonly #preludeFileIds = new Set<number>();
  /**
   * The prelude's importable type inventory (FFI Part 7 §2.4), accumulated in
   * `#seedPrelude` and published as `Module.preludeTypeImports`.
   *
   * Mutable only in `explicitLocal`, which is settled later: an explicit import
   * of the same identity takes over the entry's emission, and whether one exists
   * is not known until the import items have been resolved.
   */
  readonly #preludeTypeImports: {
    -readonly [K in keyof Resolved.PreludeTypeImport]: Resolved.PreludeTypeImport[K];
  }[] = [];
  readonly #usedPreludeSymbols = new Set<Resolved.SymbolId>();
  /**
   * The edit that would drop a binder, by the offset of its name, for each
   * binder outside an or-pattern: `_` in its place (`x = _` for a punned
   * field), or the whole ` as x` clause for an `as` binder (Pattern Matching
   * §12's duplicate-binder row).
   */
  readonly #binderDrops = new Map<number, Diagnostics.Edit>();
  /** An `as` binder's clause deletion, if it has one, set before it resolves. */
  readonly #asDrops = new Map<number, Diagnostics.Edit | undefined>();
  readonly #punnedBinders = new Set<number>();
  readonly #undroppableBinders = new Set<number>();
  /**
   * Duplicate reports whose repeat could be dropped, settled once the module
   * has resolved: the edit is offered only if nothing read the binding the
   * name resolved to in the scope the pattern binds into.
   */
  readonly #unusedRepeats: {
    readonly report: Diagnostics.Diagnostic;
    readonly scope: Scope;
    readonly symbol: Resolved.SymbolId;
    readonly edit: Diagnostics.Edit;
  }[] = [];
  /**
   * Every prelude term of a given name, in prelude order — *not* only the one
   * `#preludeScope` holds. Two prelude members may export the same bare name
   * (`length`, `prepend`, `empty` are `Seq.hex`'s and `Vector.hex`'s alike, per
   * Collections Part 1 §3.1's naming doctrine), and the scope keeps the last,
   * which is the answer to the *bare* spelling and to nothing else.
   * `#noteCompanionCandidate` needs them all: dot call is type-directed
   * (Method Syntax §1), so a `Seq` receiver reaches `Seq.hex`'s `length` however
   * many later members occlude the bare name.
   */
  readonly #preludeTermsByName = new Map<string, Resolved.SymbolId[]>();
  /**
   * The qualified home of every prelude term of a given name, in prelude order —
   * the module names `#preludeModuleAliases` binds, which are what a rewrite of a
   * bare reference has to be spelled with.
   *
   * Two or more homes is a **collision**, and a bare reference to a collided name
   * is refused: neither member owns the spelling, so the reference is an error
   * that names every home (the F#/ML answer — `List.map` and `Seq.map` coexist
   * and the use site qualifies). The alternative the scope gives for free, last
   * member wins, silently changes what a bare `empty` means in every program
   * already written the moment a member joins the prelude.
   *
   * Keyed by *visible* homes, not by the prelude list: this map is filled from
   * the members seeded into this resolver, and a prelude member is seeded only
   * the members before it (Modules §5.5). So `empty` is ambiguous in a consumer,
   * which sees `Seq.hex` and `Vector.hex` both, and ordinary inside `Result.hex`,
   * which sees only the first.
   */
  readonly #preludeHomesByName = new Map<string, string[]>();
  /**
   * Every prelude term name **outside the bare set** (Modules §5.5, #742), with
   * the routes its refusal names — in prelude order, one entry per visible
   * exporter.
   *
   * The bare layer holds eighteen names; every other prelude export reaches a
   * consumer by the dot or the qualified spelling, and a bare reference to one
   * is not an unknown name but a name whose routes the reader has to be told
   * (§10's three rows). Recording the routes at seeding time is the only place
   * the facts are all present at once: the exporter's basename is the alias
   * `#preludeModuleAliases` was keyed by, the parameter names are the
   * declaration's, and the visible prefix is what decides which exporters count.
   *
   * Keyed by *visible* homes for the same reason `#preludeHomesByName` is: a
   * prelude module sees only its predecessors, so inside `Result.hex` a name
   * `Vector.hex` also exports has one route here, not two.
   */
  readonly #qualifiedOnlyPreludeNames = new Map<string, PreludeRoute[]>();
  readonly #moduleAliases = new Map<string, ModuleInterface>();
  /**
   * The specifier each alias was imported from, as the module wrote it.
   *
   * Only a diagnostic reads this: the named-import repair a bare alias in type
   * position gets offered has to be a line the user can type, and the exporter's
   * own path is not that line — the route from here is what the import already
   * spells.
   */
  readonly #moduleAliasModules = new Map<string, ModuleImport>();
  /**
   * The import aliases whose item the walk has not reached yet, each
   * mapped to the alias's own name node.
   *
   * Modules §3 splits the alias: `Lib.Point` in an annotation is a type-position
   * mention and order-free, while `Lib.area(x)` and `Lib.Circle(r)` are locals
   * this line binds in the term namespace (§3.3) and read top-down. So the alias
   * is registered in `#moduleAliases` before any item is walked — that is what
   * makes the type half work above the line — and every *term*-position door
   * checks this set first, reporting §7.2's declared-later error with the
   * import's own repair while the entry stands.
   */
  readonly #pendingImportAliases = new Map<string, Parsed.Name>();
  /** What each import item's type half bound; see `#predeclareImports`. */
  readonly #importTypeBindings = new Map<Parsed.Item, ImportTypeBindings>();
  /** Prelude members addressable by name — a fallback layer, so an explicit
   *  import alias of the same name is a module-level binding and wins (§5.4). */
  readonly #preludeModuleAliases = new Map<string, ModuleInterface>();
  /**
   * The names a `constraint` declaration may not take, growing as the module's
   * own declarations are resolved. Seeded from the pre-registered inventory,
   * whose one declaration the compiler holds (§5.1.1) — a module-level twin is
   * refused rather than admitted as a name the wired-in machinery cannot reach.
   *
   * **Not seeded in privileged (standard-library) source.** A privileged
   * declaration of a pre-registered name is not a twin; it is the stdlib
   * *supplying* the declaration the compiler pre-registered by name — the
   * intrinsic-door move applied to a constraint declaration (the
   * constraint-members-are-values note §6 step 2, #335). `#constraintIdentity`'s
   * pre-registration-wins rule then lands the declaration on the compiler-global
   * `hex:` identity, so the wired-in machinery and the source declaration are
   * one constraint by construction, exactly as `stdlib/Integral.hex`'s already
   * is. The privilege carries the same trust model as the rest of `privileged`:
   * it attaches to how the module is compiled, and the embedded-source drift
   * guard pins what that source says.
   */
  readonly #constraintNames = new Set<string>();
  /**
   * The constraint names this module's own `constraint` declarations take,
   * collected before any item is resolved.
   *
   * Read by `#constraintIdentity` so that a module which both declares `C` and
   * imports one keeps its own declaration's identity for its own text. That the
   * pair is also a reported collision is beside the point: the identity has to
   * be a function of the name either way, and answering it from source order
   * would make the erroneous program's two halves disagree about which `C` they
   * meant.
   */
  readonly #declaredConstraintNames = new Set<string>();
  /** Imported constraints by `Alias.Name`, for the §3.1 binder position. */
  readonly #qualifiedConstraints = new Map<string, Resolved.ConstraintItem>();
  /**
   * Constraints the **companion fallback** answers with, by the bare name they
   * answer for (Modules §5.1 rule 2, #531).
   *
   * An entry here binds nothing, so it is consulted last everywhere and
   * enters no collision set.
   * `#registerCompanionConstraints` fills it only for names the constraint
   * namespace left unclaimed.
   */
  readonly #companionConstraints = new Map<string, Resolved.ConstraintItem>();
  /** Every constraint declaration the import graph reaches, by identity. */
  readonly #visibleConstraints = new Map<string, Resolved.ConstraintItem>();
  /**
   * Every exception declaration the prelude layer and this module's imports
   * bring, by constructor symbol — `Module.visibleExceptions`. This module's own
   * are its items and are deliberately absent.
   */
  readonly #visibleExceptions = new Map<Resolved.SymbolId, Resolved.ExceptionItem>();
  readonly #impliedTypeOwners = new Map<string, Set<string>>();
  readonly #pending: { readonly name: Parsed.Name; readonly kind: "let" | "var"; readonly door?: true }[] = [];
  /** Each `extern class` member's class, by local type name (FFI Part 5 §8). */
  readonly #classMemberOwners = new Map<Resolved.SymbolId, string>();
  readonly #predeclaredBindings = new WeakMap<Parsed.FunItem | Parsed.ExternFunDeclaration | Parsed.ExternLetDeclaration, Resolved.Binding>();
  readonly #blockDeclarations: BlockDeclarations[] = [];
  readonly #currentFunctions: Resolved.SymbolId[] = [];
  readonly #varOwners = new Map<Resolved.SymbolId, number>();
  readonly #diagnostics: Diagnostics.Bag;
  /** This module's file id, held for identity minting; set by `resolve`. */
  #fileId = 0;
  /**
   * The same id, unbranded rather than numbered: a `TypeQualifier` records which
   * module *wrote* the qualifier, and only that module may read it back (FFI
   * Part 7 §2.4). Held beside `#fileId` because that one is a `number` for the
   * identity arithmetic and this one has to be the branded id it is compared to.
   */
  #moduleFileId = 0 as unknown as Source.FileId;
  /**
   * Where an `import` line this module's refusals write would go, and the line
   * each refused spelling has already been given (Modules §5.1's placement rule
   * and its one-edit-per-module obligation, `support/import-placement.ts`).
   *
   * **Shared with the checker**, which draws the same report at the constraint
   * seats Constraints §8 sends to §5.1 (`ImportRepairs`): one module, one cache,
   * so a reader who wrote `Scale.Scale` in a binder and `Scale.create` in the
   * body below it is offered one import line and not two.
   *
   * Built from the parsed tree at the top of `resolve` where the caller supplied
   * none, because the refusal that needs it is raised deep in an expression
   * walk: the applied edit belongs to the **module containing the use**, and in
   * a file holding several modules (§2.2) that is this one and not the file's
   * first.
   */
  #repairs: ImportRepairs | undefined;
  #lambdaDepth = 0;
  /** Written-hole identities; see `Resolved.HoleTypeAnnotation.id`. */
  #nextHole = 0;
  #nextSymbol: number;
  #nextUnion: number;
  #nextRecord: number;
  #nextExternType: number;
  readonly #importRepair: ((written: string) => ImportRepair | undefined) | undefined;
  /**
   * This module's **own default alias** — its declared name's last segment
   * (Modules §3.1): `Point` in `module Point`, `Geometry` in `module
   * Render.Geometry`.
   *
   * Read at rule 1's first test, ahead of every other branch: no alias binds a
   * module's own name inside it, so `Point.make(...)` written in `module Point`
   * is not an unknown alias to be repaired by importing anything — it is the
   * module qualifying through itself, and the repair is the qualifier dropped
   * (§5.1 rule 1, §3.1).
   */
  #ownDefaultAlias: string | undefined;
  /**
   * The type names **this module declares** — not the type namespace, which
   * also holds imported and prelude types.
   *
   * Rule 1's type branch takes the self-qualification carve where the type's
   * home is the reporting module, because the repair it would otherwise name
   * is an import of the module into itself (§5.1 rule 1; §8.1's one-node
   * cycle). And rule 2 reads it for its order (#1075): the companion fallback
   * answers after these and before the prelude's types, which share their
   * tables.
   */
  readonly #ownTypeNames = new Set<string>();

  constructor(diagnostics: Diagnostics.Bag, options: ResolveOptions) {
    this.#diagnostics = diagnostics;
    this.#imports = options.imports ?? new Map();
    this.#dataIds = options.dataIds;
    this.#importRepair = options.importRepair;
    this.#repairs = options.repairs;
    this.#runtime = options.runtime ?? false;
    this.#privileged = options.privileged ?? false;
    this.#declaresCoreConstraints = options.declaresCoreConstraints ?? false;
    this.#companionPrimitive = options.companionPrimitive;
    this.#path = options.path;
    this.#place = options.place;
    this.#identity = options.identity ?? "";
    this.#text = options.text;
    this.#packageName = options.packageName;
    this.#nextSymbol = options.symbolBase ?? 0;
    this.#nextUnion = options.unionBase ?? 0;
    this.#nextRecord = options.recordBase ?? 0;
    this.#nextExternType = options.externTypeBase ?? 0;
    this.#patternHomes = options.patternHomes ?? [];
    for (const home of options.patternHomes ?? []) {
      for (const [name, reference] of home.interface.patterns) {
        const candidates = this.#doorPatterns.get(name) ?? [];
        if (!candidates.some(({ identity }) => identity === reference.identity)) {
          candidates.push({
            ...reference,
            emitted: `${displayModuleName(home.name).split(".").at(-1) ?? home.name}.${reference.emitted}`,
            declaringModule: home.name,
            source: "door",
            homePatternNames: [...home.interface.patterns.keys()],
          });
          this.#doorPatterns.set(name, candidates);
        }
        for (const symbol of [reference.view, reference.build]) {
          if (symbol === undefined) continue;
          const importedSymbol = home.interface.module.symbols.find(({ id }) => id === symbol);
          if (importedSymbol !== undefined) this.#importedSymbols.set(symbol, importedSymbol);
        }
      }
    }
    if (!this.#declaresCoreConstraints) {
      for (const name of NON_REDECLARABLE_CONSTRAINTS) this.#constraintNames.add(name);
    }
    for (const preludeImport of options.prelude ?? []) {
      const fraction = preludeImport.interface.fraction;
      const create = preludeImport.interface.terms.get("create");
      if (fraction !== undefined && create !== undefined) {
        this.#fraction = {
          candidate: {
            ...fraction,
            declaringModule: preludeImport.name,
            // A namespace candidate, so the pattern unifies its subject with
            // `Rat` whatever the expected type; its `emitted` has no alias, so
            // emission reaches the module by path, as a door does.
            source: "import",
          },
          create,
        };
        for (const symbol of [fraction.view, fraction.build]) {
          if (symbol === undefined) continue;
          const found = preludeImport.interface.module.symbols.find(({ id }) => id === symbol);
          if (found !== undefined) this.#importedSymbols.set(symbol, found);
        }
      }
      this.#preludeFileIds.add(Number(preludeImport.interface.module.fileId));
      this.#preludeNameBySpecifier.set(preludeImport.specifier, preludeImport.name);
      this.#seedPrelude(preludeImport.interface, preludeImport.specifier, preludeImport.name);
    }
  }

  /**
   * The identity a constraint *name* denotes here (`spec/constraints.md`
   * §5.1.1).
   *
   * Pre-registration wins over a module's own declaration, and that order is
   * load-bearing rather than defensive. It applies to exactly the two names a
   * module may still redeclare (`Iterable`, `Integral` — see
   * `NON_REDECLARABLE_CONSTRAINTS`), and a pre-registered constraint is
   * compiler-global: every module means the same declaration by the name,
   * without importing anything. A source declaration of one is *supplying* that
   * declaration's members, not minting a rival, so it must land on the same
   * identity — otherwise `stdlib/Integral.hex`'s constraint and the `Integral`
   * an importing module demands would be two different constraints.
   *
   * An **imported** constraint keeps the identity its declaring module minted
   * (§6.5's "an exported constraint crosses as a reference to its
   * declaration"), which is the whole point: the importer must not mint one of
   * its own, or the instances the home module already holds would answer a
   * different constraint. This module's own declarations still win over an
   * import of the same name — see `#declaredConstraintNames`.
   *
   * A name that is none of the three names nothing; it is minted file-scoped
   * anyway, which keeps the checker's unknown-constraint report the only
   * diagnostic for that program rather than adding a second, keying one.
   */
  #constraintIdentity(name: string): string {
    const qualified = this.#qualifiedConstraints.get(name);
    if (qualified !== undefined) return qualified.identity;
    if (isPreRegisteredConstraint(name)) return preRegisteredConstraintIdentity(name);
    if (this.#declaredConstraintNames.has(name)) {
      return declaredConstraintIdentity(this.#fileId, name);
    }
    // The companion fallback comes last of the readings and before the mint
    // (§5.1 rule 2): it answers only for names every table above left unclaimed,
    // and it answers with the *declaring* module's identity, exactly as an
    // import does — the fallback resolves to that declaration, not to a rival.
    return this.#companionConstraints.get(name)?.identity ??
      declaredConstraintIdentity(this.#fileId, name);
  }

  /** The declaration a constraint name denotes here, if this module can see it. */
  #namedConstraint(name: string): Resolved.ConstraintItem | undefined {
    return this.#qualifiedConstraints.get(name) ??
      this.#companionConstraints.get(name);
  }

  /**
   * A module addressable by name: an explicit import alias first, then the
   * prelude layer. Modules §6.4 requires every prelude name to have a qualified
   * home; §5.4 makes an explicit alias a module-level binding, so it wins.
   */
  #namedModule(name: string): ModuleInterface | undefined {
    return this.#moduleAliases.get(name) ?? this.#preludeModuleAliases.get(name);
  }

  /**
   * Modules §5.1 rule 3's **companion fallback, term half** (#763): a bare
   * `Name` the term namespace has nothing for resolves to the **constructor**
   * `Name` exported by a visible module alias `Name` — a record's, a union's,
   * or an exception's (#1078), which carries the same symbol kind — in an
   * expression, a pattern, and a catch arm alike, rule 2 one namespace over.
   *
   * It **answers, never binds**: nothing enters the term namespace, so a
   * same-spelled declaration or binding wins outright with no collision and no
   * refusal, and every call site sits *after* the ordinary lookup. What it
   * answers with is exactly what `Name.Name` would have resolved to — the
   * qualified path's own read, `terms` only — so opacity, arity and emission
   * are identical for both spellings, and an opaque record's constructor stays
   * out of reach abroad exactly as its qualified spelling is.
   *
   * **What the emitted spelling is for, since #770 landed.** A union
   * construction erases into its object literal at every seat, home and abroad
   * — Unions §6.4 — so an *applied* `Tag(7)` emits `{ tag: "Tag", n: 7 }` and
   * names the constructor nowhere; §13(k)'s golden is that literal. The route
   * that still needs a name is the other one Modules §11.2 describes: a
   * constructor **referenced as a value** (`let mk = Tag` → `Tag.Tag`), and a
   * **record** constructor's applied seat, which erases to its argument and so
   * names nothing either. The spelling below is therefore read at reference
   * sites only — which is why it must still be right.
   *
   * The answer carries **the spelling a reference to it emits**, which is the
   * alias's own qualified local (`Tag.Tag`) and not the bare word the source
   * wrote. The two are the same identifier in the emitted module — the alias's
   * namespace binding — so a bare `Tag` rendered bare would read the module
   * object and hand on something that is not the constructor; rendered through
   * the alias it is the ordinary qualified access the same program's `Tag.Tag`
   * emits. This is §11.2's "emitted-name collisions are the emitter's ordinary
   * renaming problem", answered at the one seat that can see both names are
   * one. A **prelude** companion answers through its own local first, exactly
   * as the qualified route does.
   *
   * `undefined` means declined; the caller proceeds to whatever answered before
   * the fallback existed.
   */
  #companionConstructor(
    name: string,
  ): { readonly symbol: Resolved.SymbolId; readonly local: string } | undefined {
    // Term position reads top-down (Functions §7.2): above the import line the
    // alias is bound but not reached, and the caller reports the declared-later
    // error rather than resolving through it.
    if (this.#pendingImportAliases.has(name)) return undefined;
    const symbol = this.#namedModule(name)?.terms.get(name);
    if (
      symbol === undefined ||
      (symbol.kind !== "constructor" && symbol.kind !== "record-constructor")
    ) {
      return undefined;
    }
    this.#importedSymbols.set(symbol.id, symbol);
    return {
      symbol: symbol.id,
      local: this.#reachPreludeTerm(symbol.id) ?? `${name}.${name}`,
    };
  }

  /**
   * The import whose alias **occludes the prelude's same-spelled type and
   * constructor** (Modules §5.1 rules 2 and 3, #1075), or `undefined`: its
   * module exports a type — or a record, union, or exception constructor —
   * spelled like the alias itself.
   *
   * The occlusion keys on the **type**, so an opaque type's unreachable
   * constructor still occludes, and a transparent union with no constructor of
   * its spelling does too; either way the prelude's constructor is not reached,
   * and the module's own reading reports. An **exception** of the spelling
   * occludes as well (#1078): the fallback reaches it, as a constructor, so
   * letting the prelude answer first would let a prelude exception added later
   * capture a spelling that already resolved to the program's own.
   *
   * A **pending** alias counts: the occlusion is module-wide, and a reference
   * above the line reads as if the prelude did not bind the name (§5.4).
   *
   * An import of a **prelude module** occludes nothing (#1075 review, James's
   * ruling): what it exports of the spelling *is* the prelude's own
   * declaration (`import Hex.JsError`), so there is no second meaning to keep
   * out and no later capture to guard against, and reserving the spelling
   * would only break a use above the line that resolved before the import
   * was written. Keyed on the module rather than the symbol, which agrees
   * because no prelude module exports a spelling whose bare prelude binding
   * belongs to another member; a symbol-keyed test would hold that by
   * construction.
   */
  #occludingImport(name: string): ModuleInterface | undefined {
    const module = this.#moduleAliases.get(name);
    if (module === undefined) return undefined;
    if (this.#preludeFileIds.has(Number(module.module.fileId))) return undefined;
    const term = module.terms.get(name);
    return module.unions.has(name) || module.records.has(name) ||
        module.aliases.has(name) || module.externTypes.has(name) ||
        term?.kind === "constructor" || term?.kind === "record-constructor"
      ? module
      : undefined;
  }

  /**
   * Modules §5.1 rule 3's report for an occluding import whose type is
   * **transparent but has no constructor of its spelling** (#1075): bare
   * `JsError(e)` under `import JsError` whose module exports `union JsError =
   * Wrap(Int) | Other`. The prelude's `JsError` is occluded, so the reader is
   * owed the type's own constructors, qualified — §10's row for a constructor
   * not spelled like its alias, read from the other side. The spellings carry
   * no arguments: the call's own were written for a constructor that does not
   * exist, and would be wrong for most of the ones that do.
   *
   * Declines where there is nothing to name (a type alias, an extern type), and
   * above the import line, where the reference is §3's to report.
   *
   * Answers whether it reported.
   */
  #reportOccludedConstruction(name: Parsed.Name): boolean {
    if (this.#pendingImportAliases.has(name.text)) return false;
    const union = this.#occludingImport(name.text)?.unions.get(name.text);
    if (union === undefined || union.opaque || union.constructors.length === 0) return false;
    this.#diagnostics.add({
      severity: "error",
      message: bareConstructorMessage(
        name.text,
        union.constructors.map(({ binding }) => `${name.text}.${binding.name}`),
        undefined,
      ),
      primary: name.span,
    });
    return true;
  }

  /**
   * Modules §10's **opaque-construction row** at rule 3's own seat: a bare
   * `Point({x = 1.0})` under `import Point` whose `Point` is
   * opaque at home.
   *
   * The alias is bound and rule 2 reaches the *type* through it; only the
   * constructor is private (§4.2). So the two false answers are both available
   * and both wrong — `unknown name` denies a binding that exists, and "modules
   * are not values" describes rule 4's seat rather than this one — and the row
   * that is right already exists, worded for exactly this fact and naming the
   * one route out.
   *
   * The specifier is the one **this module wrote**, never the exporter's own
   * path: it is the line the reader is looking at, and the row's `./point` is
   * that line's.
   *
   * The seat is reachable **only where the alias is spelled like the opaque
   * type itself** — `import Point` over an `opaque record
   * Point`, or `import Tag` over an `opaque union Tag = …` whatever its
   * constructors are called, the occlusion keying on the type (#1075).
   * An alias spelled like some *other* constructor of an opaque union
   * (`import Handles as FileHandle` over `opaque union Handle =
   * FileHandle(…)`) reaches nothing at all: that module exports only the type
   * `Handle`, nothing spelled `FileHandle` crosses, and there is no type's
   * home the row could name without inventing one. The plain unknown-name
   * report is the truth there.
   *
   * Answers whether it reported.
   */
  #reportOpaqueConstruction(name: Parsed.Name): boolean {
    const module = this.#moduleAliases.get(name.text);
    const home = this.#moduleAliasModules.get(name.text);
    if (module === undefined || home === undefined) return false;
    // An opaque union spelled like the alias counts whatever its constructors
    // are called: rule 3's occlusion keys on the type (#1075).
    const opaque = this.#opaqueConstructorHome(module, name.text) ??
      (module.unions.get(name.text)?.opaque === true
        ? { noun: "union" as const, name: name.text }
        : undefined);
    if (opaque === undefined || opaque.name !== name.text) return false;
    this.#diagnostics.add({
      severity: "error",
      // Modules §10: the row names the **module**, never a path — a module's
      // identity is its declared name (§1) and a file is a container.
      message: `\`${opaque.name}\` is opaque outside module \`${home.name}\`; ` +
        "use its exported functions",
      primary: name.span,
    });
    return true;
  }

  /**
   * Modules §3's reading law at rule 3's own seat: a bare constructor reference
   * *above* the import whose alias would have answered it.
   *
   * `#companionConstructor` declines there — term position reads top-down
   * (Functions §7.2) — and without this the reference decayed to `unknown
   * name`, which is false about a spelling that resolves one line down and
   * names no repair. The report is `#reportUnreachedAlias`'s, one spelling
   * over: the same sentence, the same label, and the same fixit, because §3
   * says the two seats read alike.
   *
   * Gated on the exporter really exporting a **constructor** of the spelling,
   * for the reason `#reportUnreachedAlias` gates on what the line binds: moving
   * an import that would still not answer is a repair that fixes nothing, and
   * the reference falls through to whatever reports it today. Or a **type** of
   * the spelling where the prelude answers the spelling too (#1075): the import
   * is then §5.4's occluder of the prelude's same-spelled constructor, and a
   * reference above an occluder draws the declared-later error with the
   * import's fixit whatever the line below it reports — the same sentence the
   * qualified spelling above the line draws. Where the prelude has nothing of
   * the spelling nothing is occluded, and the gate's first reason stands.
   *
   * Answers whether it reported.
   */
  #reportUnreachedCompanion(name: Parsed.Name): boolean {
    const pending = this.#pendingImportAliases.get(name.text);
    if (pending === undefined) return false;
    const symbol = this.#moduleAliases.get(name.text)?.terms.get(name.text);
    if (
      (symbol === undefined ||
        (symbol.kind !== "constructor" && symbol.kind !== "record-constructor")) &&
      !(this.#occludingImport(name.text) !== undefined && this.#preludeAnswers(name.text))
    ) {
      return false;
    }
    this.#diagnostics.add({
      severity: "error",
      message: `\`${name.text}\` is declared later in this block; ` +
        "declarations are read top-down — move the import above this use",
      primary: name.span,
      labels: [{ span: pending.span, message: "declared here" }],
    });
    return true;
  }

  /**
   * Whether the prelude has anything for a bare term spelling — a binding in
   * its layer, or the qualified-only route §5.5's refusal would name.
   */
  #preludeAnswers(name: string): boolean {
    return this.#preludeScope.lookupLocal(name) !== undefined ||
      (this.#qualifiedOnlyPreludeNames.get(name)?.length ?? 0) > 0;
  }

  /**
   * The qualified spellings this module can write for a constructor spelling —
   * Modules §10's row for a bare constructor the alias's own name does not
   * reach (`Circle(1.0)` under `import Shape`), and the
   * closed-door refusal's rewrite in a pattern (Pattern Matching §12).
   *
   * Every visible alias is asked, so "exactly one" and "several" are answered
   * by the same walk. A **pending** alias is skipped: its line is below the
   * use, and the repair there is to move the import, not to qualify.
   */
  #constructorQualifications(name: string): readonly string[] {
    const spellings: string[] = [];
    for (const [alias, module] of this.#moduleAliases) {
      if (this.#pendingImportAliases.has(alias)) continue;
      const symbol = module.terms.get(name);
      if (
        symbol !== undefined &&
        (symbol.kind === "constructor" || symbol.kind === "record-constructor")
      ) {
        spellings.push(`${alias}.${name}`);
      }
    }
    return spellings;
  }

  /**
   * The **term**-position half of a qualifier: `Lib.area(x)` in an expression,
   * `Lib.Circle(r)` in a pattern. `Lib.name` is a local this import line binds
   * (Modules §3.3), so it is read top-down like every other term-namespace name
   * an import binds — and above the line it draws §7.2's declared-later error
   * with the import's own repair, not the alias's unknown-module report.
   *
   * The whole qualified spelling is the name in the message, because it is the
   * name the line binds: the alias by itself is not a term.
   *
   * **Only what the line binds**, exactly as for a named import: §3 scopes the
   * top-down error to the names the import brings, so a field the exporter does
   * not offer is no later declaration and "move the import above this use" would
   * be a repair that fixes nothing — moving it only trades this message for the
   * does-not-export one. So the exporter's surface is consulted first, the way
   * `#importTermNames` consults it, and an unoffered field falls through to the
   * read below, which reports what the moved line would have reported.
   *
   * Answers whether it reported, so the caller can stop.
   */
  #reportUnreachedAlias(
    qualifier: Parsed.Name,
    field: Parsed.Name,
    position: "term" | "constructor",
  ): boolean {
    const pending = this.#pendingImportAliases.get(qualifier.text);
    if (pending === undefined) return false;
    // The two maps are written together in `#predeclareImports` and only the
    // pending one is ever emptied, so a pending alias has its exporter here. The
    // fall-through is the safe half of the pair either way: it hands the
    // spelling to the read below, which reports against the same interface.
    const exporter = this.#moduleAliases.get(qualifier.text);
    if (exporter === undefined) return false;
    if (!this.#aliasOffers(exporter, field, position)) return false;
    const spelling = `${qualifier.text}.${field.text}`;
    this.#diagnostics.add({
      severity: "error",
      message: `\`${spelling}\` is declared later in this block; ` +
        "declarations are read top-down — move the import above this use",
      primary: { fileId: qualifier.span.fileId, start: qualifier.span.start, end: field.span.end },
      labels: [{ span: pending.span, message: "declared here" }],
    });
    return true;
  }

  /**
   * Whether `alias.field` names something the namespace import binds — the same
   * what-*binds* question `#importTermNames` answers for a named import, asked
   * of the alias's qualified spellings.
   *
   * The surfaces are the ones the reads below this line consult, and in two
   * shapes because two reads exist. Term position takes Modules §3.3/§5.3 whole:
   * the exporter's terms, the members of constraints it declares, and the
   * members of instances it honors at a type of its own. A **constructor**
   * pattern reads `terms` alone — §5.4 puts pattern and value position in one
   * scope, but a constraint member is not a constructor, so the member surfaces
   * answer nothing there.
   *
   * A superset of what those reads resolve, never a subset. A `false` here sends
   * the spelling on to be read *above* its import, so a surface missed here is a
   * hole in §3's top-down half. Hence the honored arm asks whether a candidate
   * exists rather than whether one wins — an ambiguity refusal is a binding as
   * far as this question goes.
   *
   * The superset is a *loosening* of each surface's own test, never a widening
   * of which surfaces exist. Over-claiming is cheap only where the spelling has
   * a binding either way: claim a name no surface offers and the message is back
   * to promising a repair that fixes nothing, which is the whole point of asking.
   */
  #aliasOffers(
    iface: ModuleInterface,
    field: Parsed.Name,
    position: "term" | "constructor",
  ): boolean {
    if (iface.terms.has(field.text)) return true;
    if (position === "constructor") return false;
    if (iface.constraintMembers.has(field.text)) return true;
    return this.#honoredMemberCandidates(iface, field.text).length > 0;
  }

  /**
   * The registered name of the prelude member `iface` is, or `undefined` for
   * every other module — a project's own `module Seq` included, since the seat
   * is compilation fact, not text. Compared by `fileId`, because the same file
   * reached two ways yields two interfaces (an explicit `import Hex.Seq as S`
   * is still the seated file).
   */
  #preludeMemberName(iface: ModuleInterface): string | undefined {
    for (const [name, member] of this.#preludeModuleAliases) {
      if (member.module.fileId === iface.module.fileId) return name;
    }
    return undefined;
  }

  /**
   * Makes a prelude term reachable from emitted code, returning the name to
   * spell it by, or `undefined` if the symbol is not a prelude term.
   *
   * A prelude member has no namespace object to dot into — unlike an explicit
   * an import, nothing declares one. So the reference compiles to a plain
   * name backed by the same synthesized used-names-only import the bare spelling
   * uses, and the symbol has to join that set or the emitted module references
   * nothing.
   *
   * The *local* the import binds it under is decided later, in `#preludeImport`,
   * because choosing it here would mean guessing which names the module will go
   * on to bind (PR #91 finding F1). The reference carries the term's own name;
   * emission substitutes the import's local.
   */
  #reachPreludeTerm(symbol: Resolved.SymbolId): string | undefined {
    const term = this.#preludeTerms.get(symbol);
    if (term === undefined) return undefined;
    this.#usedPreludeSymbols.add(symbol);
    return term.name;
  }

  /**
   * Marks a prelude term that *companion dispatch* might reach through this
   * field name. `source.map(f)` names no module, and whether it is a dispatch or
   * a call of a function-valued field depends on the receiver's **type** — which
   * the checker decides, long after the synthesized prelude import is built. So
   * the candidate is registered here, from the one syntactic form dispatch can
   * take. It is conservative in one direction only: at worst a spare candidate,
   * never a missing one.
   *
   * The failure this prevents is the silent kind (defect log entries 8 and 10):
   * the module compiles clean and its emitted JavaScript calls a name it never
   * imported. `Seq.hex` is the first prelude module to export dispatchable
   * lowercase operations, so nothing exercised this before.
   *
   * **Every prelude term of the name, not the one the bare spelling resolves
   * to.** Dispatch consults the receiver's type, so an occluded member is as
   * reachable as the occluding one; registering only `#preludeScope`'s winner
   * made the over-approximation an *under*-approximation the moment two members
   * shared a name, and produced exactly the failure above — a `Seq` receiver's
   * `length` emitted as a bare name that `Vector.hex`'s import had bound.
   *
   * What a spare candidate costs is bounded at one entry in the resolved tree
   * (#263). Registration is *availability* only: emission renders the
   * synthesized import from the names the elaborated Core references, so a
   * candidate no dispatch turned out to need is never imported, never drags the
   * prelude module into the emitted graph, and never reaches this module's
   * public ESM surface. The over-approximation used to pay all three.
   */
  #noteCompanionCandidate(field: string): void {
    for (const symbol of this.#preludeTermsByName.get(field) ?? []) {
      this.#reachPreludeTerm(symbol);
    }
  }

  /**
   * Whether `receiver.field(…)` is a *compiler companion* call — one the `Access`
   * case below turns into a `CollectionOperation`. Those never reach a prelude
   * term: the operation is the compiler's own, resolved by name against a fixed
   * per-collection inventory, so no dispatch candidate exists to register.
   *
   * The conservatism in `#noteCompanionCandidate` is deliberate and stays; this
   * only removes the one case that is decidable *here*, syntactically, with no
   * help from the checker. The emitted output no longer depends on it — since
   * #263 an unreferenced candidate is filtered out at emission — so what it
   * still buys is in the resolved tree: no spare entry in the used-prelude set,
   * and no spare claim on a module-level name, which is what would otherwise
   * push `#preludeImport` into renaming a local it never needed to rename. The
   * collection cores and `Seq.hex` share vocabulary on purpose (`isEmpty`,
   * `empty` — Collections Part 1 §3.1's naming doctrine), so `Set.isEmpty(s)`
   * is an ordinary spelling and not a rarity.
   *
   * The guards mirror the `Access` case below, and must keep mirroring it: a
   * receiver that some declaration claims is *not* the compiler companion, and a
   * candidate must still be registered for it. `Node` carries the field
   * inventory too, because its `Access` case does — outside those four names
   * `Node.x(…)` is an ordinary access, and suppressing there would be a claim
   * this predicate has no right to make.
   */
  #routesToCollectionCore(receiver: Parsed.Expr, field: string, scope: Scope): boolean {
    if (receiver.kind !== "Name") return false;
    const name = receiver.name.text;
    if (scope.lookup(name) !== undefined) return false;
    if (this.#namedModule(name) !== undefined) return false;
    // `Node` alone since #373 retired `Set`'s guard entry, as #370 retired
    // `Map`'s (`spec/intrinsics.md` §9.2's Map/Set milestones). Each entry went
    // because the schedule says so: `stdlib/Map.hex` and `stdlib/Set.hex` are
    // prelude members now, so `#namedModule` above already declines every `Map.`
    // and `Set.` receiver, and leaving either name here would be a claim about a
    // route that no longer exists.
    return this.#runtime && name === "Node" &&
      ["empty", "get", "set", "copy"].includes(field);
  }

  /**
   * Makes one prelude module's nominals implicitly available. Terms go into a
   * fallback scope so a local declaration of the same name shadows the prelude;
   * type identities are registered so annotations resolve and the checker sees
   * them. The specifier is recorded per term so the synthesized import points at
   * the module the name actually came from.
   *
   * Types are recorded twice, and the second record is the one FFI Part 7 §2.4
   * reads: `#preludeTypeNames` and friends are keyed by *name*, which occlusion
   * can move (§5.4), while a face carries an identity. The inventory below is
   * keyed by identity and ordered — the members arrive in normative prelude
   * order, and each member's slice is unions, then records, then extern types.
   */
  #seedPrelude(prelude: ModuleInterface, specifier: string, fullName: string): void {
    this.#preludeInterfaceBySpecifier.set(specifier, prelude);
    const seedTypeName = (name: string): void => {
      this.#preludeTypeNames.add(name);
    };
    const inventory = (
      name: string,
      identity: Pick<Resolved.PreludeTypeImport, "union" | "record" | "externType">,
    ): void => {
      this.#preludeTypeImports.push({ ...identity, name, specifier });
    };
    // Modules §6.4: the occlusion rule's "the prelude version stays reachable
    // qualified" only works if the member can be *named*. Registering it under
    // its own basename gives every prelude name the qualified home §6.4 requires,
    // the same way an explicit import alias would. An explicit alias of
    // the same name is a module-level binding and wins, per §5.4.
    // The alias is the **name's** last segment (Modules §3.1) — read off the
    // full name the caller carries, never off the specifier: a specifier is a
    // path, and reading a module's name out of one is the drift #829 removed
    // (§2.1, §9.2). `Hex.Option` binds `Option`, as an explicit
    // `import Hex.Option` would.
    const moduleName = displayModuleName(fullName).split(".").at(-1) ?? "";
    if (moduleName !== "") this.#preludeModuleAliases.set(moduleName, prelude);
    // **Modules §5.5's channel rules, as three lookups (#742).** Nothing in the
    // term namespace is seeded bare by default; the sets below are what a name
    // has to be in to reach a consumer's bare scope.
    //
    // Every other registration in the terms loop a refused name keeps, and that
    // is what makes its qualified spelling work: `#preludeTermsByName` is the
    // dot-call channel, and `#preludeTerms`/`#importedSymbols` are what let
    // `#qualifiedConstructor` — the same `Geo.Circle(r)` door a user union uses,
    // in expressions and in patterns alike — resolve and synthesize its import.
    // Runtime representations are untouched: an `Ordering` is still the
    // string-tagged object every union is (Unions §6.1, #771). Which channel a
    // constructor is reached through decides a spelling, never a shape.
    const openConstructors = new Set<string>();
    const qualifiedOnlyConstructors = new Set<string>();
    for (const [name, union] of prelude.unions) {
      for (const constructor of union.constructors) {
        (OPEN_PRELUDE_UNIONS.has(name) ? openConstructors : qualifiedOnlyConstructors)
          .add(constructor.binding.name);
      }
    }
    // A nominal record's constructor is a term of the same name (Modules §4.2),
    // and it is a constructor for this rule like any other: `JsConversionError`
    // is spelled `JsValue.JsConversionError`, in a pattern as in an expression.
    for (const name of prelude.records.keys()) qualifiedOnlyConstructors.add(name);
    // The **exception category** (ruling 3): every prelude exception constructor
    // is bare, with no list and no ruling owed by a future one. The `…Error`
    // suffix is the category's own qualifier.
    const exceptionConstructors = new Set(prelude.exceptions.keys());
    const pervasive = (name: string): boolean =>
      PERVASIVE_PRELUDE_TERMS.has(`${moduleName}.${name}`);
    // Declared parameter names, per exported term, for the refusal's rewrites
    // (§10). Read off the declaration rather than the symbol, which carries no
    // signature — and off `module.items` rather than the interface, which is the
    // only place a door declaration's parameters survive.
    const parametersByName = new Map<string, readonly Resolved.Parameter[]>();
    for (const item of prelude.module.items) {
      if (item.kind === "Fun") parametersByName.set(item.binding.name, item.value.parameters);
      else if (item.kind === "Let" && item.value.kind === "Lambda") {
        parametersByName.set(item.binding.name, item.value.parameters);
      } else if (item.kind === "ExternBlock") {
        for (const declaration of item.declarations) {
          if (declaration.kind === "ExternFun") {
            parametersByName.set(declaration.binding.name, declaration.parameters);
          }
        }
      }
    }
    /**
     * Records the route a refused bare reference to `name` is rewritten through
     * (§10's three rows), appending to the routes earlier members contributed so
     * the enumeration comes out in prelude order.
     */
    const route = (name: string, channel: PreludeRoute["channel"], subject?: string): void => {
      const parameters = channel === "constructor" ? undefined : parametersByName.get(name);
      const first = parameters?.[0]?.annotation;
      this.#qualifiedOnlyPreludeNames.set(name, [
        ...this.#qualifiedOnlyPreludeNames.get(name) ?? [],
        {
          home: moduleName === "" ? specifier : moduleName,
          channel,
          ...(parameters === undefined ? {} : { arity: parameters.length }),
          ...(channel === "member" && structuralMembers.has(name)
            ? { structural: true as const }
            : {}),
          ...(first !== undefined &&
              (subject === undefined
                ? annotationCompanion(first) === moduleName
                : first.kind === "TypeVariable" && first.name === subject)
            ? { dotCallable: true as const }
            : {}),
        },
      ]);
    };
    for (const [name, symbol] of prelude.terms) {
      // A **`widens` binding** is qualifiable, not a bare export (Constraints
      // §4.7, Modules §5.3): it inherits the visibility rule of the member it widens,
      // so it takes no bare-scope binding and counts for nothing in §5.5's
      // collision arithmetic — bare `pow` still has exactly one exporter,
      // `Pow.hex`'s member, however many companions widen their `pow`. Every
      // other registration below it keeps, because those are the routes it does
      // own: `#preludeTermsByName` is the *dot-call* channel and nothing else
      // (`#noteCompanionCandidate`), and the last three are what let the
      // qualified spelling resolve and its import be synthesized.
      //
      // §5.5's channels decide the rest. An **open union's** constructor and an
      // **exception** constructor are bare; a **pervasive term** is bare; every
      // other export takes a route instead of a binding, and a `widens` binding
      // takes neither — it is not an exporter at all, so naming it as a route
      // would offer `Float.pow` where §10's member row says the declaring
      // module.
      const constructor = openConstructors.has(name) || qualifiedOnlyConstructors.has(name);
      const bare = openConstructors.has(name) || exceptionConstructors.has(name) ||
        (!constructor && pervasive(name));
      if (prelude.widensBindings.has(name)) {
        // nothing: neither a bare binding nor a route.
      } else if (!bare) {
        route(name, constructor ? "constructor" : "function");
      } else {
        this.#preludeScope.define(name, symbol.id);
        // The home a refused bare reference is rewritten to. `moduleName` is the
        // same string `#preludeModuleAliases` was keyed by just above, so the
        // diagnostic's suggestion is a spelling that resolves rather than a guess
        // at one; the specifier stands in only if a member has no basename to be
        // named by, which no registered injected member produces.
        this.#preludeHomesByName.set(name, [
          ...this.#preludeHomesByName.get(name) ?? [],
          moduleName === "" ? specifier : moduleName,
        ]);
      }
      this.#preludeTermsByName.set(name, [
        ...this.#preludeTermsByName.get(name) ?? [],
        symbol.id,
      ]);
      this.#preludeTerms.set(symbol.id, symbol);
      this.#preludeSpecifierBySymbol.set(symbol.id, specifier);
      // Registered eagerly so `#symbol` resolves prelude references during body
      // resolution; unused entries never reach emission (the import lists only
      // the terms actually referenced) and are excluded from id-base progression.
      this.#importedSymbols.set(symbol.id, symbol);
    }
    // A constraint member is an export of its declaring module (#335), so the
    // members seed exactly as the terms above do — same fallback scope, same
    // collision arithmetic, same synthesized-import channel — under §5.5's
    // member rule, which admits `Show.show` and nothing else (#742). Every other
    // member takes a route: the dot where it is subject-first, the declaring
    // module always.
    //
    // `constraintMembers` holds only the members of constraints this module
    // *declares* (see `ModuleInterface`), never the member bindings of an
    // `honor` block, which is the boundary the note's §5 item 8 requires: bare
    // `show` in a consumer has exactly one exporter, `Show.hex` — an honoring
    // module's member is reached only qualified or by the dot, inside that
    // module as outside it: honoring binds no bare name (Constraints §4.6).
    const subjects = new Map<string, string>();
    /** Members of a structurally-instanced constraint, by spelling (see `PreludeRoute`). */
    const structuralMembers = new Set<string>();
    // The bare member is the one its *declaration's identity* names (§5.5), so
    // the seat is collected here, off the declarations this module exports,
    // rather than tested against the member's spelling below.
    const pervasiveMembers = new Set<string>();
    for (const declaration of prelude.constraints.values()) {
      if (PERVASIVE_PRELUDE_MEMBERS.get(declaration.identity) !== undefined) {
        pervasiveMembers.add(PERVASIVE_PRELUDE_MEMBERS.get(declaration.identity)!);
      }
      for (const member of declaration.members) {
        subjects.set(member.binding.name, declaration.subject);
        if (STRUCTURAL_CONSTRAINT_IDENTITIES.has(declaration.identity)) {
          structuralMembers.add(member.binding.name);
        }
        if (!parametersByName.has(member.binding.name)) {
          parametersByName.set(member.binding.name, member.parameters);
        }
      }
    }
    for (const [name, symbol] of prelude.constraintMembers) {
      if (pervasiveMembers.has(name)) {
        this.#preludeScope.define(name, symbol.id);
        this.#preludeHomesByName.set(name, [
          ...this.#preludeHomesByName.get(name) ?? [],
          moduleName === "" ? specifier : moduleName,
        ]);
      } else {
        route(name, "member", subjects.get(name));
      }
      this.#preludeTermsByName.set(name, [
        ...this.#preludeTermsByName.get(name) ?? [],
        symbol.id,
      ]);
      this.#preludeTerms.set(symbol.id, symbol);
      this.#preludeSpecifierBySymbol.set(symbol.id, specifier);
      this.#importedSymbols.set(symbol.id, symbol);
    }
    // The declarations themselves ride the metadata channel, so the checker
    // validates an `honor` against the source declaration rather than its
    // wired-in fallback table. Metadata only, never scope — a consumer's binder
    // `<a: Show>` still resolves through pre-registration, and nothing here
    // makes a prelude constraint importable severally.
    for (const declaration of prelude.visibleConstraints) {
      if (!this.#visibleConstraints.has(declaration.identity)) {
        this.#visibleConstraints.set(declaration.identity, declaration);
      }
    }
    // The exception declarations behind the constructor names just seeded — the
    // `visibleConstraints` channel one line up, for the other declaration form
    // whose *terms* cross while its shape stays behind (#469). A prelude
    // exception is reachable in a catch arm bare, and — §6.4's qualified home
    // being what `moduleName` above registered — as `Map.KeyFault` too; the
    // checker needs the declaration to answer for either spelling.
    for (const declaration of prelude.exceptions.values()) {
      this.#visibleExceptions.set(declaration.binding.symbol, declaration);
    }
    for (const [name, union] of prelude.unions) {
      seedTypeName(name);
      // Kept separately from `#unionNames` for the reason given below for
      // records: a local declaration may occlude the name (§5.4), and the
      // compiler's own producers must still reach the prelude's `Bool`.
      this.#preludeUnions.set(name, union.id);
      this.#unionNames.set(name, union.id);
      this.#unionArities.set(name, union.parameters.length);
      inventory(name, { union: union.id });
      if (!this.#unions.some(({ id }) => id === union.id)) {
        this.#unions.push({ ...union, representationVisible: false });
      }
    }
    for (const [name, record] of prelude.records) {
      seedTypeName(name);
      // Kept separately from `#recordNames`, which a local declaration may
      // occlude (§5.4). The compiler's own producers must reach the *prelude's*
      // `Seq`, not whatever record a module happens to name `Seq`, so they need
      // an identity that occlusion cannot move.
      this.#preludeRecords.set(name, record.id);
      this.#recordNames.set(name, record.id);
      this.#recordArities.set(name, record.parameters.length);
      inventory(name, { record: record.id });
      if (!this.#records.some(({ id }) => id === record.id)) {
        this.#records.push({ ...record, representationVisible: false });
      }
    }
    // Aliases are seeded but never inventoried: a face carries an alias's
    // expansion rather than its name (§2.4, Modules §11.4), so no `.d.ts` can
    // reference one and an entry could only ever produce a dead import.
    for (const [name, alias] of prelude.aliases) {
      seedTypeName(name);
      this.#typeAliases.set(name, { ...alias, name });
    }
    for (const [name, externType] of prelude.externTypes) {
      seedTypeName(name);
      this.#externTypeNames.set(name, externType.externType);
      inventory(name, { externType: externType.externType });
      if (!this.#externTypes.some(({ externType: id }) => id === externType.externType)) {
        this.#externTypes.push({ ...externType, localName: name });
      }
    }
  }

  resolve(module: Parsed.Module): Resolved.Module {
    this.#fileId = Number(module.fileId);
    this.#moduleFileId = module.fileId;
    // The caller's where it has one (`compileProject`, which hands the same one
    // to the checker); this module's own otherwise, which is what a pass-level
    // `resolve` in a unit test gets.
    this.#repairs ??= new ImportRepairs(module, this.#text, this.#path);
    this.#predeclareTypes(module.items);
    // Implied type names have owner-relative identity, but failed uses outside
    // an owner still receive the knowing v1 diagnostic even before declaration.
    // See Collections Part 2 §6–§7.3.
    for (const item of module.items) {
      if (item.kind !== "ConstraintDeclaration") continue;
      this.#declaredConstraintNames.add(item.name.text);
      for (const impliedType of item.impliedTypes) {
        const owners = this.#impliedTypeOwners.get(impliedType.name.text) ?? new Set();
        owners.add(item.name.text);
        this.#impliedTypeOwners.set(impliedType.name.text, owners);
      }
    }
    // After both, and before any item: an import's type-namespace half is
    // order-insensitive (Modules §3), and the names it must lose a collision to
    // are the module's own — the declarations above and the constraint names
    // just collected.
    this.#ownDefaultAlias = module.name.text.split(".").at(-1);
    this.#predeclareImports(module.items);
    // The prelude layer was seeded before there was a module to measure, so it
    // is given its region now. It governs the whole file — that is what
    // "implicitly in scope everywhere" means — and it is registered first, so
    // that a module-level binding of the same name, recorded later, is the one
    // an inner-wins reader takes.
    this.#declaredModuleName = module.name.text;
    this.#preludeScope.region = module.span;
    this.#openScopes.push(this.#preludeScope);
    const scope = this.#openScope(this.#preludeScope, module.span, true);
    // The one scope whose parent is the prelude layer, and so the only one where
    // Modules §5.4 permits occlusion. Held rather than inferred: "module level"
    // is scope identity, not nesting depth — a block body of a module-level
    // `let` runs at lambda depth 0 but is an inner layer, where the ban is
    // absolute.
    this.#moduleScope = scope;
    this.#predeclareExternTerms(module.items, scope);
    for (const item of module.items) {
      if (item.kind === "PatternDeclaration" || item.kind === "PatternAlias") {
        if (!this.#laterPatterns.has(item.name.text)) {
          this.#laterPatterns.set(item.name.text, { name: item.name, span: item.span });
        }
      }
    }
    const walked = this.#resolveItems(module.items, scope);
    this.#claimHonoredMembers(walked, scope);
    // After the claim and before everything downstream: the members a `widens`
    // declaration supplies are derived here, so member seats, emission, and the
    // checker all meet a block whose manifest is complete (Constraints §4.7).
    const resolvedItems = this.#supplyWidenedMembers(walked);
    // After resolution, never before: the synthesized import's local names have
    // to dodge every name the emitted module binds, and that set is only closed
    // once every declaration has been through `#declare` (PR #91 finding F1).
    const preludeChannel = this.#preludeInstanceChannel(module.span);
    // Every body has resolved, so a duplicate whose binding nothing read can
    // now be offered the edit that drops its repeat.
    for (const { report, scope: bound, symbol, edit } of this.#unusedRepeats) {
      if (bound.used.has(symbol)) continue;
      const what = edit.replacement === "" ? "remove the `as` clause" : "write `_` for the repeat";
      for (let index = this.#diagnostics.count - 1; index >= 0; index -= 1) {
        if (this.#diagnostics.tagAt(index) !== report) continue;
        this.#diagnostics.replace(index, {
          ...this.#diagnostics.at(index)!,
          fixes: [{ message: `perhaps ${what}`, edits: [edit], suggestion: true }],
        });
        break;
      }
    }
    // Dictionary Sharing §5's naming pass, last of all: it needs every declared
    // instance and every imported one in one place, and both channels are only
    // complete here.
    const { items, preludeInstances } = nameDictionaries(
      this.#assignMemberSeats([
        ...this.#preludeImport(module.span, resolvedItems),
        ...resolvedItems,
      ]),
      preludeChannel,
    );

    return {
      kind: "Module",
      fileId: module.fileId,
      ...(module.name.declared ? { header: module.name.span } : {}),
      items,
      symbols: [...this.#importedSymbols.values(), ...this.#symbols.values()],
      scopes: this.#openScopes.map((open) => ({
        // Every registered scope has been given a region; the module's own span
        // is the only sensible answer if one somehow was not, and is wide rather
        // than wrong.
        span: open.region ?? module.span,
        bindings: open.recorded,
        body: open.body,
      })),
      // Explicit aliases first, so a reader taking the first entry for a name
      // gets the one that wins: an `import Vector` is a module-level
      // binding and outranks the prelude companion of the same name (§5.4).
      moduleAliases: [...this.#moduleAliases, ...this.#preludeModuleAliases]
        .map(([alias, reached]) => ({
          alias,
          members: [...reached.terms].map(([name, symbol]) => ({ name, symbol: symbol.id })),
          ...(reached.module.path === undefined ? {} : { path: reached.module.path }),
        })),
      patternNamespaceNames: [...new Set([
        ...this.#ownPatterns.keys(),
        ...this.#importedPatterns.keys(),
        ...this.#laterPatterns.keys(),
      ])],
      patternHomes: this.#patternHomes.flatMap((home) => {
        const path = home.interface.module.path;
        return path === undefined ? [] : [{
          path,
          module: home.name,
          patterns: [...home.interface.patterns.values()],
          ...(home.interface.fraction === undefined ? {} : { fraction: home.interface.fraction }),
        }];
      }),
      unions: this.#unions,
      records: this.#records,
      preludeRecords: this.#preludeRecords,
      preludeUnions: this.#preludeUnions,
      preludeInstances,
      // Read after resolution, never during: `explicitLocal` records that a
      // source-written import took an entry over (§2.4), and the import items
      // are only all resolved by now.
      preludeTypeImports: this.#preludeTypeImports.map((entry) => ({ ...entry })),
      visibleConstraints: [...this.#visibleConstraints.values()],
      visibleExceptions: [...this.#visibleExceptions.values()],
      typeSpellings: this.#typeSpellingChannel(),
      nominalSpellings: this.#nominalSpellingChannel(),
      externTypes: this.#externTypes,
      comments: module.comments,
      docs: module.docs,
      ...(this.#companionPrimitive === undefined
        ? {}
        : { companionPrimitive: this.#companionPrimitive }),
      ...(this.#path === undefined ? {} : { path: this.#path }),
      span: module.span,
      diagnostics: this.#diagnostics.toArray(),
      readAsWritten: module.readAsWritten,
    };
  }

  /**
   * Opens a scope and registers it for `Module.scopes`.
   *
   * `region` is the source the scope actually governs, which is not always the
   * span of the construct that opened it — see the `For` case, where the
   * iterable is resolved outside the scope its own pattern binds into.
   */
  #openScope(parent: Scope, region: Source.Span, body = false): Scope {
    const scope = new Scope(parent, region, body);
    this.#openScopes.push(scope);
    return scope;
  }

  /**
   * Whether a block with this specifier **is** the intrinsic door here — the
   * gate's answer (§5), computed without reporting.
   *
   * `#checkExternSpecifier` is the reporting form and must stay the only one
   * that speaks, so that a refused block draws exactly one diagnostic. This is
   * for the pre-passes, which run before it and need the same answer: a door
   * `type` row's identity is keyed on its inventory key (§4.1), and that keying
   * may not be reached from an unprivileged block the gate is about to refuse.
   */
  #isDoorBlock(specifier: string): boolean {
    return this.#privileged && specifier === INTRINSIC_SPECIFIER;
  }

  /**
   * Drops the prelude's seed of one type name from the name-keyed tables, for
   * a module declaration of the same spelling that occludes it (§5.4). The
   * declaration's own entries are written after this.
   */
  #forgetPreludeType(name: string): void {
    this.#typeAliases.delete(name);
    this.#externTypeNames.delete(name);
    this.#unionNames.delete(name);
    this.#unionArities.delete(name);
    this.#recordNames.delete(name);
    this.#recordArities.delete(name);
  }

  /** Registers module type identities before resolving any declaration body. */
  #predeclareTypes(items: readonly Parsed.Item[]): void {
    const claimed = new Map<string, Source.Span>();
    /**
     * Each **inventory key** a door `type` row in this module has claimed, and
     * the row that claimed it (§4.1). One key is one compiler type, so a second
     * row for it here is a duplicate declaration however it spells its local
     * name — which is exactly the case the local-name map above cannot see.
     */
    const doorKeys = new Map<string, { readonly span: Source.Span; readonly local: string }>();
    const declarations: (
      | Parsed.TypeAliasItem
      | Parsed.UnionItem
      | Parsed.RecordItem
      | Parsed.ExternTypeDeclaration
    )[] = [];
    /** The door rows among them, for the key-identity pass below. */
    const doorRows = new Set<Parsed.ExternTypeDeclaration>();
    for (const item of items) {
      if (item.kind === "TypeAlias" || item.kind === "Union" || item.kind === "RecordDeclaration") {
        declarations.push(item);
      } else if (item.kind === "ExternBlock") {
        const door = this.#isDoorBlock(item.specifier);
        for (const declaration of item.declarations) {
          if (declaration.kind !== "ExternType") continue;
          declarations.push(declaration);
          if (door) doorRows.add(declaration);
        }
      }
    }
    for (const item of declarations) {
      const itemName = item.kind === "ExternType" ? item.localName : item.name;
      const previous = claimed.get(itemName.text);
      if (previous !== undefined) {
        this.#diagnostics.add({
          severity: "error",
          message: `type \`${itemName.text}\` is already declared`,
          primary: itemName.span,
          labels: [{ span: previous, message: "first declaration is here" }],
        });
        continue;
      }
      claimed.set(itemName.text, itemName.span);
      this.#ownTypeNames.add(itemName.text);
      // Modules §5.4: the declaration occludes the prelude's type of its
      // spelling **whatever either's form**. The prelude was seeded into these
      // same name-keyed tables, and they are read one form at a time (aliases,
      // extern types, unions, records), so without this a `record Option` of
      // the module's own lost to the prelude's `union Option` for being read
      // second (#1075). The identities the compiler's own producers need stay
      // in `#preludeUnions`/`#preludeRecords`, which occlusion does not move.
      if (this.#preludeTypeNames.has(itemName.text)) this.#forgetPreludeType(itemName.text);
      if (item.kind === "TypeAlias") {
        this.#typeAliases.set(item.name.text, item);
        this.#writtenTypeAliases.set(item.name.text, item);
      } else if (item.kind === "Union") {
        const id = this.#dataIds?.unions.get(item.name.span.start.offset) ??
          Resolved.unionId(this.#nextUnion++);
        this.#unionDeclarations.set(item, id);
        this.#unionNames.set(item.name.text, id);
        this.#unionArities.set(item.name.text, item.parameters.length);
      } else if (item.kind === "RecordDeclaration") {
        const id = this.#dataIds?.records.get(item.name.span.start.offset) ??
          Resolved.recordId(this.#nextRecord++);
        this.#recordDeclarations.set(item, id);
        this.#recordNames.set(item.name.text, id);
        this.#recordArities.set(item.name.text, item.parameters.length);
      } else {
        // *(#927.)* A **door** row's identity is the inventory key's, not this
        // declaration's: one type key is one compiler type across every module
        // its entry names (§3.3, §4.1). An ordinary foreign extern type keeps
        // the per-declaration mint, where two rows against the same foreign name
        // in the same specifier really are two distinct nominal types (FFI Part
        // 4 §5) — the opposite rule, stated in the opposite part, and the
        // reason the two allocators stay apart.
        const key = doorRows.has(item)
          ? (item.foreignName ?? item.localName).text
          : undefined;
        const reserved = key === undefined ? undefined : intrinsicTypeId(key);
        if (key !== undefined && reserved !== undefined) {
          const first = doorKeys.get(key);
          if (first !== undefined) {
            this.#diagnostics.add({
              severity: "error",
              message: `intrinsic type \`${key}\` is already declared in this module ` +
                `as \`${first.local}\`; one key is one compiler type`,
              primary: item.localName.span,
              labels: [{ span: first.span, message: "first declaration is here" }],
            });
            // The duplicate's own spelling still names the key's one type, so
            // a later use of it resolves rather than drawing a second report
            // about a name the author did write.
            this.#externTypeNames.set(item.localName.text, Resolved.externTypeId(reserved));
            if (item.parameters !== undefined && item.parameters.length > 0) {
              this.#externTypeArities.set(item.localName.text, item.parameters.length);
            }
            const duplicateEntry = INTRINSIC_INVENTORY.get(key);
            if (
              duplicateEntry?.grade === "type" &&
              (item.parameters?.length ?? 0) !== duplicateEntry.arity
            ) {
              this.#arityRefusedExternTypes.add(item.localName.text);
            }
            continue;
          }
          doorKeys.set(key, { span: item.localName.span, local: item.localName.text });
        }
        const id = reserved === undefined
          ? this.#dataIds?.externTypes.get(item.localName.span.start.offset) ??
            Resolved.externTypeId(this.#nextExternType++)
          : Resolved.externTypeId(reserved);
        this.#externTypeDeclarations.set(item, id);
        this.#externTypeNames.set(item.localName.text, id);
        // A door row whose declared arity the inventory refuses (§11's type-key
        // arity row, reported at the block): its uses — before the block as
        // well as after — take their arguments as written, so one typo is one
        // report.
        const inventoryEntry = key === undefined ? undefined : INTRINSIC_INVENTORY.get(key);
        if (
          inventoryEntry?.grade === "type" &&
          (item.parameters?.length ?? 0) !== inventoryEntry.arity
        ) {
          this.#arityRefusedExternTypes.add(item.localName.text);
        }
        // *(#927.)* An intrinsic `type` row's arity, for the annotation walk.
        // A foreign row never records one and stays monomorphic (FFI Part 4
        // §12.4), which is why an absent entry is what the walk reads as "takes
        // no type arguments" rather than as zero.
        if (item.parameters !== undefined && item.parameters.length > 0) {
          this.#externTypeArities.set(item.localName.text, item.parameters.length);
        }
      }
    }
  }

  /**
   * Binds every import item's **type-namespace** half, before any item is walked.
   *
   * Modules §3: an import straddles the reading laws exactly as the declaration
   * it imports does. The types it binds, the constraint names, and the module
   * alias in type position are order-insensitive — a *declaration's* policy
   * (Preamble §7.2) — so they can no more wait for the walk to reach the line
   * than a `record`'s name can wait for its item; `#predeclareTypes` is this
   * pass's twin for the module's own declarations. The **term** half stays at
   * the item, where the top-down law puts it, and so does everything that is
   * neither: the missing-export reports, the emission inventories, the instance
   * channel, the members a constraint brings.
   *
   * Runs after `#predeclareTypes` and after the module's own constraint names
   * are known, so the "already declared or imported" contest reads as it always
   * has — the module's own declarations claim first, imports settle among
   * themselves in source order — and lands on the same line it landed on before.
   */
  #predeclareImports(items: readonly Parsed.Item[]): void {
    for (const item of items) {
      if (item.kind !== "Import") continue;
      const home = this.#imports.get(item.module.text);
      // A refused import binds no alias, whatever refused it (Modules §5.2);
      // the project reported it where the package set is known.
      if (home === undefined) continue;
      const imported = home.interface;
      if (imported !== undefined) {
        for (const [name, reference] of imported.patterns) {
          const candidates = this.#importedPatterns.get(name) ?? [];
          if (!candidates.some(({ identity }) => identity === reference.identity)) {
            candidates.push({
              ...reference,
              emitted: `${item.alias.text}.${reference.emitted}`,
              declaringModule: home.name,
              source: "import",
              homePatternNames: [...imported.patterns.keys()],
            });
          }
          this.#importedPatterns.set(name, candidates);
          for (const symbol of [reference.view, reference.build]) {
            if (symbol === undefined) continue;
            const importedSymbol = imported.module.symbols.find(({ id }) => id === symbol);
            if (importedSymbol !== undefined) this.#importedSymbols.set(symbol, importedSymbol);
          }
        }
      }
      const constraints: Resolved.ConstraintImport[] = [];
      let aliasBound = false;
      if (this.#moduleAliases.has(item.alias.text)) {
        this.#diagnostics.add({
          severity: "error",
          // §3.1: "`as` is its fixit", and §13(f) writes the repair. The alias
          // is a slot rather than a chosen name — nothing here knows what the
          // reader would call this module — so the sentence names the form and
          // carries no applied edit, the same restraint every `<Name>` slot
          // shows (§3.1's derivation).
          message: `module alias \`${item.alias.text}\` is already bound; ` +
            `write \`import ${item.module.text} as <Alias>\``,
          primary: item.alias.span,
        });
      } else {
        aliasBound = true;
        this.#moduleAliases.set(item.alias.text, imported);
        this.#moduleAliasModules.set(item.alias.text, home);
        // Bound but not yet *reached*: the alias's term-position doors
        // (`Lib.area`, `Lib.Circle`) stay shut until the walk passes the item.
        this.#pendingImportAliases.set(item.alias.text, item.alias);
        // §3.1: a constraint qualifies through the alias in a binder
        // (`<a: Geo.C>`), and its members through it as ordinary terms
        // (`Geo.describe(x)`). The alias is the module in both cases — but
        // only the binder is type position, so only it is free of the line.
        for (const declaration of imported.constraints.values()) {
          const local = `${item.alias.text}.${declaration.name}`;
          this.#qualifiedConstraints.set(local, declaration);
          constraints.push({ local, declaration });
        }
      }
      this.#importTypeBindings.set(item, { constraints, aliasBound });
    }
    this.#registerCompanionConstraints(items);
  }

  /**
   * Modules §5.1 rule 2's **companion fallback**, constraint half — "every
   * property above holding one namespace over".
   *
   * A bare `Name` in constraint position that the constraint namespace has
   * nothing for resolves to the constraint `Name` exported by a visible module
   * alias `Name`: a binder's list and an `honor` head alike, wherever the bare
   * spelling is read. There is no compiler-owned constraint analogue of the
   * boundary types to order against — the thirteen pre-registered names are simply
   * always present (Constraints §5.1.1), so the fallback never reaches them.
   *
   * Run **after** every import has predeclared, which is what makes "answers,
   * never binds" mechanical rather than a promise: the bare name is registered
   * only when nothing else in the constraint namespace has claimed it — not the
   * module's own declaration, not pre-registration — so no collision check
   * exists for it to fail and nothing downstream ever sees two meanings for
   * the word.
   *
   * The fallback carries **no members**: the entry is the constraint's *name*
   * and nothing else, exactly as the qualified `Alias.Name` entry beside it is.
   * Members are reached through the alias or by the dot (§3.2, #762).
   */
  #registerCompanionConstraints(items: readonly Parsed.Item[]): void {
    for (const item of items) {
      if (item.kind !== "Import") continue;
      const alias = item.alias.text;
      const bound = this.#importTypeBindings.get(item);
      // A duplicate alias spelling bound nothing, so it reaches nothing either.
      if (bound === undefined || !bound.aliasBound) continue;
      if (
        isPreRegisteredConstraint(alias) ||
        this.#declaredConstraintNames.has(alias) ||
        this.#companionConstraints.has(alias)
      ) {
        continue;
      }
      const declaration = this.#imports.get(item.module.text)?.interface.constraints.get(alias);
      if (declaration === undefined) continue;
      this.#companionConstraints.set(alias, declaration);
      this.#importTypeBindings.set(item, {
        ...bound,
        constraints: [...bound.constraints, { local: alias, declaration }],
      });
    }
  }


  #predeclareExternTerms(items: readonly Parsed.Item[], scope: Scope): void {
    for (const item of items) {
      if (item.kind !== "ExternBlock") continue;
      const kind = externBindingKind(item.specifier);
      for (const declaration of item.declarations) {
        if (declaration.kind === "ExternType") continue;
        const existing = scope.lookupLocal(declaration.localName.text);
        const convention = declaration.kind === "ExternFun" ? declaration.convention : undefined;
        if (existing !== undefined) {
          // FFI Part 5 §4.2: a getter and setter are two ordinary bindings, so a
          // shared name is the ordinary collision — with the one rewrite §11
          // names, which is always the setter's alias.
          const other = this.#symbol(existing).receiver?.convention;
          const ownerClass = declaration.kind === "ExternFun" ? declaration.owner : undefined;
          const otherClass = this.#classMemberOwners.get(existing);
          if (
            declaration.kind === "ExternFun" && ownerClass !== undefined &&
            otherClass !== undefined && otherClass !== ownerClass.localName.text
          ) {
            // §8: members are flat module-level bindings, so two classes of one
            // module sharing a member name collide like any two bindings — and
            // the fix is one of the two §11 names.
            this.#reportClassMemberCollision(declaration.localName, existing, declaration);
          } else if (
            (convention === "set" && other === "get") ||
            (convention === "get" && other === "set")
          ) {
            // The rewrite names the *setter's* property, whichever row came first.
            const setter = convention === "set"
              ? declaration.foreignName?.text ?? declaration.localName.text
              : this.#symbol(existing).receiver!.foreignName;
            this.#reportAccessorCollision(declaration.localName, existing, setter);
          } else {
            this.#reportRebinding(declaration.localName, existing);
          }
        }
        const binding = this.#declare(declaration.localName, kind);
        if (declaration.kind === "ExternFun") {
          this.#symbols.set(binding.symbol, { ...this.#symbol(binding.symbol), externFun: true });
        }
        if (declaration.kind === "ExternFun" && declaration.owner !== undefined) {
          this.#classMemberOwners.set(binding.symbol, declaration.owner.localName.text);
        }
        if (convention !== undefined && declaration.kind === "ExternFun") {
          const owner = declaration.owner;
          const reachesClass = convention === "new" || declaration.static === true;
          this.#symbols.set(binding.symbol, {
            ...this.#symbol(binding.symbol),
            receiver: {
              convention,
              foreignName: declaration.foreignName?.text ?? "",
              ...(declaration.static === true ? { static: true as const } : {}),
              ...(owner === undefined || !reachesClass ? {} : {
                foreignClass: {
                  type: owner.localName.text,
                  foreign: owner.foreignName?.text ?? owner.localName.text,
                  ...(this.#path === undefined ? {} : { path: this.#path }),
                },
              }),
            },
          });
        }
        if (item.specifier === INTRINSIC_SPECIFIER && declaration.kind === "ExternFun") {
          this.#symbols.set(binding.symbol, {
            ...this.#symbol(binding.symbol),
            intrinsic: declaration.foreignName?.text ?? declaration.localName.text,
          });
        }
        this.#predeclaredBindings.set(declaration, binding);
        if (existing === undefined) scope.define(declaration.localName.text, binding.symbol);
      }
    }
  }

  /**
   * The gate (`spec/intrinsics.md` §5). Returns whether this block is the
   * intrinsic door — which it is only when the specifier names it *and* the
   * module may use it. In unprivileged source the block never resolves, so no
   * user program can reach the inventory (§5.3), and reporting exactly one error
   * per block keeps the diagnostic about the thing the author actually typed.
   */
  #checkExternSpecifier(
    specifier: string,
    span: Source.Span,
    form: "block" | "import",
  ): boolean {
    if (!isIntrinsicScheme(specifier)) return false;
    if (!this.#privileged) {
      // The rewrite names the form the author was already writing. Pointing an
      // effect import at an `extern from` block would be telling them to rewrite
      // the wrong half of what they typed.
      this.#diagnostics.add({
        severity: "error",
        message: "the `hex:` specifier scheme is reserved to standard-library source; " +
          (form === "block"
            ? "to bind your own JavaScript implementation, use an ordinary `extern from` " +
              "block naming your module"
            : "to run your own JavaScript module for its effects, use an ordinary " +
              "`extern import` naming your module"),
        primary: span,
      });
      return false;
    }
    if (specifier !== INTRINSIC_SPECIFIER) {
      this.#diagnostics.add({
        severity: "error",
        message: `\`${specifier}\` is not a reserved boundary; ` +
          `\`${INTRINSIC_SPECIFIER}\` is the scheme's only member`,
        primary: span,
      });
      return false;
    }
    return true;
  }

  /**
   * Verification replaces trust (§4.2). At a foreign boundary the declaration is
   * believed; here the compiler is the implementer, so key existence, grade and
   * arity are checked at the declaration site, and a type key's declarer list
   * besides (§3.3). Types are deliberately *not* checked against a compiler-side
   * table — the annotation is normative, and a lowering that diverges from it is
   * a compiler conformance defect, never a user diagnostic.
   */
  #verifyIntrinsicKey(declaration: Parsed.ExternDeclaration): void {
    // A `default` declaration has no foreign name to be the key, and the form
    // was already refused (§3.3). Verifying the local name as a key on top of
    // that would report the author's one mistake twice, the second time as a
    // claim about a key they never wrote.
    if (declaration.default) return;
    const name = declaration.foreignName ?? declaration.localName;
    // *(#927.)* The row's own keyword says which half of the key space it is
    // reaching into, and that is what the unknown-key suggestion and the
    // wrong-grade refusal are both stated against.
    const grade: IntrinsicGrade =
      declaration.kind === "ExternType" ? "type" : "operation";
    const entry = INTRINSIC_INVENTORY.get(name.text);
    if (entry === undefined) {
      // The Rewrite Rule wants a named rewrite in every hard error. A near
      // neighbour is the best one — it is almost always the key the author meant.
      // With nothing close, the inventory itself is the rewrite: it is flat and
      // compiler-global, so listing it is exhaustive rather than a guess, which
      // is the one thing a suggestion here must not be. Both are scoped to the
      // row's grade (§4.2): a key at the other grade is not a spelling this row
      // could take, it is a different kind of thing.
      const nearest = nearestIntrinsicKey(name.text, grade);
      this.#diagnostics.add({
        severity: "error",
        message: `the compiler provides no intrinsic \`${name.text}\`; ` +
          (nearest === undefined
            ? `the keys it provides are ${intrinsicKeys(grade)
              .map((key) => `\`${key}\``).join(", ")}`
            : `the nearest provided key is \`${nearest}\``),
        primary: name.span,
      });
      return;
    }
    if (entry.grade !== grade) {
      // §11's wrong-grade row. The rewrite is the row's *keyword*: the key
      // exists and names exactly one thing, so there is nothing to correct in
      // the spelling and everything to correct in the form.
      this.#diagnostics.add({
        severity: "error",
        message: entry.grade === "type"
          ? `\`${name.text}\` is an intrinsic type, not an operation; ` +
            "declare it with `type`"
          : `\`${name.text}\` is an intrinsic operation, not a type; ` +
            "declare it with `fun`",
        primary: name.span,
      });
      return;
    }
    if (entry.grade === "type") {
      if (declaration.kind !== "ExternType") return;
      // §3.3's declarer list, the half of the confinement bar a declaration site
      // can answer. The rewrite is the sealed row — the one lawful way a value
      // over confined storage reaches another module. A public key's type is
      // its declarer's own and is reached through it like any other (#1071).
      if (!entry.declarers.includes(this.#declaredModuleName)) {
        const declarers = entry.declarers.map((module) => `\`Hex.${module}\``).join(" and ");
        this.#diagnostics.add({
          severity: "error",
          message: entry.reach === "public"
            ? `\`${name.text}\` may be declared only in ${declarers}; ` +
              `the type is reached from there, as \`${entry.kind}\``
            : `\`${name.text}\` may be declared only in ${declarers}` +
              "; a value over it reaches other modules through a sealed row, " +
              "never through the type",
          primary: name.span,
        });
      }
      const declared = declaration.parameters?.length ?? 0;
      if (declared !== entry.arity) {
        this.#diagnostics.add({
          severity: "error",
          message: `intrinsic type \`${name.text}\` takes ${entry.arity} ` +
            `type ${entry.arity === 1 ? "parameter" : "parameters"}, but this ` +
            `declaration has ${declared}`,
          primary: declaration.span,
        });
      }
      return;
    }
    if (declaration.kind !== "ExternFun") return;
    if (declaration.parameters.length !== entry.arity) {
      this.#diagnostics.add({
        severity: "error",
        message: `intrinsic \`${name.text}\` takes ${entry.arity} ` +
          `${entry.arity === 1 ? "parameter" : "parameters"}, but this declaration has ` +
          `${declaration.parameters.length}`,
        primary: declaration.span,
      });
    }
  }

  #resolveItems(
    items: readonly Parsed.Item[],
    scope: Scope,
  ): readonly Resolved.Item[] {
    // Everything the block declares, so a reference that finds nothing in scope
    // can be told it is reading a declaration that has not happened yet
    // (Functions §7.2/§10) instead of being told the name is unknown. Entries
    // leave as the walk passes their declaration, so what remains is exactly
    // what is still *later* than the reference being resolved.
    const frame: BlockDeclarations = {
      later: new Map(),
      funSymbols: new Set(),
      reserved: new Set(),
    };
    const declare = (later: LaterDeclaration): void => {
      if (!frame.later.has(later.name.text)) frame.later.set(later.name.text, later);
    };
    // Modules §5.4's reservation, claimed by the forms that may take a prelude
    // name over: the four sequential binders (Statements §5.1's exemption), a
    // constraint's members, which bind at module level the way a `let` does, an
    // import's locals, which §5.4 lists beside them, and — since #466 — a
    // declaration's **constructor names**, a union's, a record's, or an
    // exception's. A name one of the module's *own* layers already binds is a
    // rule-1 collision rather than an occlusion, and reserves nothing — the
    // lookup below is what tells the two apart, and it runs before any item of
    // this block is walked, so the block's own later declarations cannot answer
    // it.
    const reserve = (name: string): void => {
      if (scope.lookupOwner(name) === this.#preludeScope) frame.reserved.add(name);
    };
    for (const item of items) {
      if (item.kind === "Fun" || item.kind === "Let" || item.kind === "Var") {
        declare({ name: item.name, fun: item.kind === "Fun" });
        reserve(item.name.text);
      } else if (item.kind === "LetPattern") {
        for (const name of Parsed.patternNames(item.pattern)) {
          declare({ name, fun: false });
          reserve(name.text);
        }
      } else if (item.kind === "Import") {
        // Modules §3 (#762): an import binds a module and nothing smaller, so
        // it puts no *bare* name in this frame at all — nothing to declare,
        // and nothing to reserve against the prelude layer. Its module alias
        // is the whole of what it binds: order-insensitive in type and
        // constraint position (`#predeclareImports` binds it before any item
        // is walked) and top-down in term position, where
        // `#pendingImportAliases` carries it. §5.4 still names the import
        // among the prelude's occluders — an alias may occlude a prelude
        // module's alias — and that contest is the alias namespace's, run at
        // predeclaration and not in this frame.
        //
        // The one bare spelling it *does* take from the prelude (#1075): where
        // its module exports a type, or a record, union, or exception
        // constructor, of the alias's own spelling, the prelude's same-spelled
        // constructor is occluded with it (§5.1 rule 3), module-wide like every
        // occlusion. It binds nothing — rule 3's fallback answers below the
        // line, and above it the reference reads the prelude as if it did not
        // bind the name.
        if (this.#occludingImport(item.alias.text) !== undefined) reserve(item.alias.text);
      } else {
        // The term names a type-namespace declaration binds. Their references
        // read top-down like any other term reference (§7.2); the declarations
        // themselves, and every type-position mention of them, stay order-free.
        //
        // Every one of them reserves (#466). Constructor names joined the
        // occlusion grant with the constraint members that were already here, so
        // the reservation follows them — and it is what carries the grant into
        // **pattern** position, which §5.4 reads as one scope with value
        // position: `#resolvePattern` consults `#lookupTerm` like every other
        // reference, so a bare constructor pattern above the declaration draws
        // §7.2's declared-later error rather than the prelude's constructor.
        for (const { name, owner } of termNamesBound(item)) {
          declare({ name, fun: false, owner });
          reserve(name.text);
        }
      }
    }
    this.#blockDeclarations.push(frame);
    const resolved: Resolved.Item[] = [];
    for (let index = 0; index < items.length; index += 1) {
      const item = items[index];
      if (item === undefined) continue;
      // *(#700.)* A `fun` **block** is one group (Functions §7.3): every member
      // is bound before the first body is walked, so the bodies see each other
      // in both directions. Adjacency is no longer load-bearing — two blocks
      // written back to back are two heads, and a fused `fun` is the one-member
      // block — so the boundary is the head's identity and nothing else.
      if (item.kind === "Fun" && !this.#predeclaredBindings.has(item)) {
        for (let scan = index; scan < items.length; scan += 1) {
          const member = items[scan];
          if (member?.kind !== "Fun") break;
          // A fused `fun` carries no head, so it is a group of one; a member of
          // *another* block carries another head, and stops this one.
          if (
            scan !== index &&
            (item.block === undefined || member.block?.id !== item.block.id)
          ) {
            break;
          }
          // Rule 1, layered by Modules §5.4 exactly as the `Let` case below:
          // a module-level `fun` may occlude a prelude name, so the lookup
          // stops at the module's own layer there; in a block it walks out
          // through every layer the module wrote — the ban is absolute over
          // those (#456; the conformance defect log carries the record) — and
          // past the prelude, which `#lookupTerm` has already reserved for this
          // `fun`, so the shadow is granted rather than reported.
          const existing = scope === this.#moduleScope
            ? scope.lookupLocal(member.name.text)
            : this.#lookupTerm(member.name.text, scope);
          const pendingHit = this.#reportPendingRebinding(member.name, existing, scope);
          if (!pendingHit && existing !== undefined) {
            this.#reportRebinding(member.name, existing);
          }
          const binding = this.#declare(member.name, "fun");
          this.#predeclaredBindings.set(member, binding);
          frame.funSymbols.add(binding.symbol);
          frame.later.delete(member.name.text);
          if (existing === undefined || pendingHit) {
            scope.define(member.name.text, binding.symbol, item.span.start.offset);
          }
        }
      }
      const resolvedItem = this.#resolveItem(item, scope);
      resolved.push(
        resolvedItem,
        ...this.#derivedHonors(
          resolvedItem,
          item.kind === "Union" || item.kind === "RecordDeclaration"
            ? item.derives.map(({ span }) => span)
            : [],
        ),
      );
      if (item.kind === "Fun" || item.kind === "Let" || item.kind === "Var") {
        frame.later.delete(item.name.text);
      } else if (item.kind === "LetPattern") {
        for (const name of Parsed.patternNames(item.pattern)) frame.later.delete(name.text);
      } else if (item.kind === "Import") {
        // The alias's **term** half arrives here, and only here: `Lib.area`
        // and `Lib.Circle` are locals this line binds (Modules §3.1), so they
        // read top-down while `Lib.Point` in an annotation does not. The alias
        // itself was registered before the walk, for the type half's sake, so
        // the term door is gated on this set instead of on registration.
        //
        // An import puts no *bare* name in scope (§3, #762), so there is
        // nothing for the block frame's `later` set to forget: the alias is
        // the whole of what the line binds, and `#pendingImportAliases`
        // carries its top-down half.
        this.#pendingImportAliases.delete(item.alias.text);
      } else {
        for (const { name } of termNamesBound(item)) frame.later.delete(name.text);
      }
    }
    this.#blockDeclarations.pop();
    return resolved;
  }


  /** Expands declaration-header derivation sugar into ordinary instance items. */
  #derivedHonors(
    item: Resolved.Item,
    entries: readonly Source.Span[],
  ): readonly Resolved.HonorItem[] {
    if (item.kind !== "Union" && item.kind !== "RecordDeclaration") return [];
    const requiredParameters = new Set(
      (item.kind === "Union"
        ? item.constructors.flatMap((constructor) => constructor.slots)
        : item.fields
      ).flatMap(({ annotation }) => annotationTypeVariables(annotation)),
    );
    const subject: Resolved.TypeAnnotation = item.kind === "Union"
      ? {
          kind: "Union",
          union: item.union,
          name: item.name,
          arguments: item.parameters.map((name) => ({
            kind: "TypeVariable",
            name,
            span: item.span,
          })),
          span: item.span,
        }
      : {
          kind: "RecordDeclaration",
          record: item.record,
          name: item.name,
          arguments: item.parameters.map((name) => ({
            kind: "TypeVariable",
            name,
            span: item.span,
          })),
          span: item.span,
        };
    return item.derives.map((constraint, index) => ({
      kind: "Honor",
      constraint,
      constraintIdentity: this.#constraintIdentity(constraint),
      typeParameters: item.parameters.map((name) => ({
        name,
        constraints: requiredParameters.has(name) ? [constraint] : [],
        ...(requiredParameters.has(name)
          ? { constraintIdentities: [this.#constraintIdentity(constraint)] }
          : {}),
        span: item.span,
      })),
      subject,
      derived: true,
      // The constraint's *declared* name, exactly as the `honor` arm spells it
      // (#727): `derives (H)` under `import { Hash as H }` is the pre-registered
      // `Hash` reached by an importer's word, and the dictionary it emits is
      // `__Hash_P` — the same binding the canonical spelling of the same program
      // emits, since a spelling is not a property of a constraint at a border.
      dictionary: dictionaryName(
        this.#namedConstraint(constraint)?.name ?? constraint,
        item.name,
      ),
      memberSeats: [],
      impliedTypes: [],
      members: [],
      ...(entries[index] === undefined ? {} : { derivesEntry: entries[index] }),
      span: item.span,
    }));
  }

  #resolveItem(item: Parsed.Item, scope: Scope): Resolved.Item {
    switch (item.kind) {
      case "PatternAlias": {
        this.#laterPatterns.delete(item.name.text);
        if (item.exported) {
          this.#diagnostics.add({
            severity: "error",
            message: "an exported pattern alias is a re-export; pattern re-exports are deferred",
            primary: item.span,
          });
        }
        const targetModule = item.target.qualifier === undefined
          ? undefined
          : this.#moduleAliases.get(item.target.qualifier.text);
        const target = targetModule?.patterns.get(item.target.name.text);
        if (item.target.qualifier === undefined) {
          this.#diagnostics.add({
            severity: "error",
            message: `\`${item.target.name.text}\` is already in scope; an alias renames a pattern of another module`,
            primary: item.target.span,
          });
        } else if (target === undefined) {
          this.#diagnostics.add({
            severity: "error",
            message: `module \`${item.target.qualifier.text}\` exports no pattern \`${item.target.name.text}\``,
            primary: item.target.span,
          });
        }
        const aliased = target === undefined ? undefined : {
          ...target,
          emitted: `${item.target.qualifier!.text}.${target.emitted}`,
          source: "alias" as const,
        };
        if (this.#ownPatterns.has(item.name.text)) {
          this.#diagnostics.add({
            severity: "error",
            message: `pattern \`${item.name.text}\` is already declared`,
            primary: item.name.span,
          });
        } else if (aliased !== undefined) {
          this.#ownPatterns.set(item.name.text, aliased);
        }
        return {
          kind: "PatternAlias",
          exported: item.exported,
          name: item.name.text,
          ...(aliased === undefined ? {} : { target: aliased }),
          span: item.span,
        };
      }
      case "PatternDeclaration": {
        this.#laterPatterns.delete(item.name.text);
        const typeParameterNames = new Set(item.head?.typeParameters?.map(({ name }) => name.text));
        const head = item.head === undefined ? undefined : {
          typeParameters: (item.head.typeParameters ?? []).map((parameter) => ({
            name: parameter.name.text,
            constraints: parameter.constraints.map(({ text }) => text),
            constraintQualifiers: parameter.constraints.map(({ qualification }) => qualification),
            constraintIdentities: parameter.constraints.map(({ text }) => this.#constraintIdentity(text)),
            span: parameter.span,
          })),
          components: item.head.components.map((component) => ({
            name: component.name.text,
            annotation: this.#resolveTypeAnnotation(component.annotation, typeParameterNames),
            span: component.span,
          })),
          result: this.#resolveTypeAnnotation(item.head.result, typeParameterNames),
          span: item.head.span,
        };
        const viewSyntax = item.members.find(({ kind }) => kind === "PatternView");
        const buildSyntax = item.members.find(({ kind }) => kind === "PatternBuild");
        const viewBinding = this.#declare(viewSyntax?.name ?? item.name, "fun");
        const buildBinding = buildSyntax === undefined
          ? undefined
          : this.#declare(buildSyntax.name, "fun");
        const identity = `${this.#identity}:${item.name.text}:${item.span.start.offset}`;
        const reference: Resolved.PatternReference = {
          identity,
          declaredName: item.name.text,
          emitted: patternExportName(item.name.text),
          view: viewBinding.symbol,
          ...(buildBinding === undefined ? {} : { build: buildBinding.symbol }),
          componentNames: head?.components.map(({ name }) => name) ?? [],
          declaringModule: this.#identity,
          ...(this.#path === undefined ? {} : { declaringPath: this.#path }),
          exported: item.exported,
          declarationSpan: item.span,
        };
        if (this.#ownPatterns.has(item.name.text)) {
          this.#diagnostics.add({
            severity: "error",
            message: `pattern \`${item.name.text}\` is already declared`,
            primary: item.name.span,
          });
        } else {
          // The declaration's line opens its name, so its member bodies can
          // use the suffix recursively even though the member values follow.
          this.#ownPatterns.set(item.name.text, reference);
        }
        const resolveMember = (
          member: Parsed.PatternDeclarationMember,
          binding: Resolved.Binding,
        ): Resolved.PatternMember => {
          let value: Resolved.Expr;
          if (member.value !== undefined) {
            value = this.#resolveLambda(member.value, scope);
          } else if (member.delegate?.qualifier === undefined) {
            value = this.#resolveName({
              kind: "Name",
              name: member.delegate?.name ?? member.name,
              span: member.delegate?.span ?? member.span,
            }, scope);
          } else {
            value = this.#resolveExpr({
              kind: "Access",
              receiver: {
                kind: "Name",
                name: member.delegate.qualifier,
                span: member.delegate.qualifier.span,
              },
              field: member.delegate.name,
              span: member.delegate.span,
            }, scope);
          }
          return {
            binding,
            value,
            delegated: member.delegate !== undefined,
            span: member.span,
          };
        };
        for (const member of item.members) {
          if ((member.kind === "PatternView" && member !== viewSyntax) ||
            (member.kind === "PatternBuild" && member !== buildSyntax)) {
            this.#diagnostics.add({
              severity: "error",
              message: `a pattern declares \`${member.kind === "PatternView" ? "view" : "build"}\` at most once`,
              primary: member.span,
            });
          }
        }
        const view = viewSyntax === undefined
          ? {
              binding: viewBinding,
              value: { kind: "ErrorExpr" as const, span: item.span },
              delegated: false,
              span: item.span,
            }
          : resolveMember(viewSyntax, viewBinding);
        const build = buildSyntax === undefined ? undefined : resolveMember(buildSyntax, buildBinding!);
        if (viewSyntax === undefined) {
          this.#diagnostics.add({
            severity: "error",
            message: "a pattern declares `view`",
            primary: item.span,
          });
        }
        const declaration: Resolved.PatternDeclarationItem = {
          kind: "PatternDeclaration",
          exported: item.exported,
          identity,
          name: item.name.text,
          ...(head === undefined ? {} : { head }),
          view,
          ...(build === undefined ? {} : { build }),
          // The pattern `//` reaches by identity (Operators §6.4): the
          // prelude `Rat`'s private `fraction`, which no spelling names.
          ...(this.#identity === "Hex.Rat" && item.name.text === "fraction" && !item.exported
            ? { fraction: true as const }
            : {}),
          span: item.span,
        };
        return declaration;
      }
      case "Import": {
        // The name's resolution against the program's package set is the
        // project's (Packages §3), which reports every way it can fail —
        // unknown module, a contest between packages, a package's own name.
        // A name with no entry here was refused there and binds nothing.
        const home = this.#imports.get(item.module.text);
        const importedModule = home?.interface;
        /**
         * What this line put in the constraint namespace; see
         * `ConstraintImport`. A constraint *name* is type-namespace, so the
         * binding itself happened before the walk (`#predeclareImports`) and
         * this is a read of what it decided — including which entries lost a
         * collision and bound nothing.
         */
        const typeHalf = this.#importTypeBindings.get(item);
        const boundConstraints: readonly Resolved.ConstraintImport[] =
          typeHalf?.constraints ?? [];
        // Metadata before names, and for every import form including the effect
        // one: what a module can *see* of the constraint graph is a property of
        // the graph, not of what this line chose to bind (Modules §6.5). The
        // declarations that only arrive here are the ones no import could name —
        // a private middle link in a base chain; see `Module.visibleConstraints`.
        for (const declaration of importedModule?.visibleConstraints ?? []) {
          if (!this.#visibleConstraints.has(declaration.identity)) {
            this.#visibleConstraints.set(declaration.identity, declaration);
          }
        }
        // The imported module's exception declarations, on the same terms and
        // for every import form (#469). Metadata, not a binding: whether this
        // line puts `Boom` in bare scope, reaches it as `Lib.Boom`, or neither,
        // is decided by the halves below — this only lets the checker recognise
        // the constructor symbol whichever spelling arrives.
        for (const declaration of importedModule?.exceptions.values() ?? []) {
          this.#visibleExceptions.set(declaration.binding.symbol, declaration);
        }
        // The alias and its qualified constraints bound before the walk; what is
        // left here is the emission inventory, which is a table this module
        // publishes rather than a name anything resolves through — so it is
        // gathered where every other item gathers its own, in source order.
        if (typeHalf?.aliasBound === true && importedModule !== undefined) {
          this.#includeNominals(importedModule, item.alias.text);
          for (const symbol of importedModule.terms.values()) {
            this.#importedSymbols.set(symbol.id, symbol);
          }
          for (const symbol of importedModule.constraintMembers.values()) {
            this.#importedSymbols.set(symbol.id, symbol);
          }
        }
        const namespaceAlias = item.alias.text;
        // An explicit import of a *prelude* module carries no instance evidence
        // (#263), for the reason `#preludeImport` carries none (#153): the
        // prelude's instances ride `Module.preludeInstances`, which every module
        // gets whether or not it imports anything. Carrying them here as well
        // would put a second copy of the same identity into this module's
        // interface, which consumers would then predict imports of and
        // intermediates re-export — the transit #153 cut for the synthesized
        // channel, cut here for the explicit one.
        //
        // Only prelude modules. An ordinary module's `honor` is reachable from a
        // consumer three hops away *only* through the intermediates, so instance
        // evidence on a non-prelude import is load-bearing and untouched.
        const preludeSource = importedModule !== undefined &&
          this.#preludeFileIds.has(Number(importedModule.module.fileId));
        return {
          kind: "Import",
          specifier: home?.specifier ?? "",
          moduleName: home?.name ?? "",
          synthesized: false,
          form: {
            kind: "Namespace",
            alias: namespaceAlias,
            names: [
              ...[...(importedModule?.terms.entries() ?? [])].map(
                ([name, symbol]) => ({ name, symbol, member: false }),
              ),
              // §3.1: `Geo.describe(x)` is an ordinary term reference,
              // reached through the alias like any other export.
              ...[...(importedModule?.constraintMembers.entries() ?? [])].map(
                ([name, symbol]) => ({ name, symbol, member: true }),
              ),
            ].map(({ name, symbol, member }) => ({
              imported: name,
              local: `${namespaceAlias}.${name}`,
              symbol: symbol.id,
              ...(member ? { constraintMember: true } : {}),
              span: item.span,
            })),
          },
          instances: (preludeSource ? [] : importedModule?.instances ?? []).map((instance) => ({
            identity: instance.identity,
            constraint: instance.constraint,
            constraintIdentity: instance.constraintIdentity,
            typeParameters: instance.typeParameters,
            subject: instance.subject,
            impliedTypes: instance.impliedTypes,
            importedDictionary: instance.dictionary,
            // The exporter's interface name, unaliased. `nameDictionaries`
            // suffixes it later if this module contests the spelling (§5).
            localDictionary: instance.dictionary,
            derived: instance.derived,
            ...(instance.canonicalStringIterable === true
              ? { canonicalStringIterable: true as const }
              : {}),
            memberSeats: instance.memberSeats,
            ...this.#seatOrigin(instance.declaringPath),
            span: item.span,
          })),
          constraints: boundConstraints,
          internalNames: internalNameInputs(importedModule),
          specializableTerms: specializableTerms(importedModule),
          span: item.span,
        };
      }
      case "ExternImport":
        // The reservation is a property of the scheme, not of one block form, so
        // it fails closed here too. In privileged source the specifier is legal
        // but the form is not: §8.3 emits no import because there is no foreign
        // module, and an effect import of the door would emit one that resolves
        // to nothing.
        if (this.#checkExternSpecifier(item.specifier, item.span, "import")) {
          this.#diagnostics.add({
            severity: "error",
            message: "the intrinsic door has no foreign module to import; " +
              "declare the operations you need in an `extern from " +
              `${JSON.stringify(INTRINSIC_SPECIFIER)}\` block`,
            primary: item.span,
          });
        }
        return item;
      case "ExternBlock": {
        const intrinsic = this.#checkExternSpecifier(item.specifier, item.span, "block");
        const declarations = item.declarations.map((declaration): Resolved.ExternDeclaration => {
          // *(#927.)* A `type` row is keyed and verified like every other row:
          // §3.3 put it in the same flat space, so the grade check is what tells
          // the two apart rather than the walk skipping one of them.
          if (intrinsic) this.#verifyIntrinsicKey(declaration);
          if (declaration.kind === "ExternType") {
            const resolved: Resolved.ExternTypeDeclaration = {
              kind: "ExternType",
              exported: declaration.exported,
              default: false,
              ...(declaration.foreignName === undefined ? {} : { foreignName: declaration.foreignName.text }),
              localName: declaration.localName.text,
              ...(declaration.foreignClass === undefined ? {} : { foreignClass: declaration.foreignClass }),
              ...(declaration.parameters === undefined || declaration.parameters.length === 0
                ? {}
                : { parameters: declaration.parameters }),
              // Only a door-declared type is confined (§3.3): a foreign extern
              // `type` is an ordinary nominal that may be exported like any
              // other, and the two are told apart by the block they came from.
              // A door row is confined unless its key's reach is public
              // (#1071), so a row whose key is unknown fails closed.
              ...(intrinsic && publicTypeKind(Number(this.#externTypeDeclarations.get(declaration))) === undefined
                ? { confined: true as const }
                : {}),
              externType: this.#externTypeDeclarations.get(declaration) ?? Resolved.externTypeId(this.#nextExternType++),
              ...(this.#path === undefined ? {} : { declaringPath: this.#path }),
              span: declaration.span,
            };
            this.#externTypes.push(resolved);
            return resolved;
          }
          const binding = this.#predeclaredBindings.get(declaration) ??
            this.#declare(declaration.localName, externBindingKind(item.specifier));
          if (declaration.kind === "ExternFun") {
            this.#symbols.set(binding.symbol, { ...this.#symbol(binding.symbol), externFun: true });
          }
          const common = {
            exported: declaration.exported,
            default: declaration.default,
            ...(declaration.foreignName === undefined ? {} : { foreignName: declaration.foreignName.text }),
            localName: declaration.localName.text,
            binding,
            span: declaration.span,
          };
          if (declaration.kind === "ExternLet") {
            const annotation = this.#resolveTypeAnnotation(declaration.annotation);
            // FFI Part 6 §2.4: an extern `let` whose declared type is a
            // function type is a hard error. The parser refuses the written-out
            // arrow; an alias reaches here, where it has been expanded (#988).
            if (annotation.kind === "Function" && declaration.annotation.kind !== "Function") {
              const { start, end } = declaration.annotation.span;
              const written = this.#text?.slice(start.offset, end.offset);
              this.#diagnostics.add({
                severity: "error",
                message: "extern callable declarations use `fun`; " +
                  (written === undefined ? "this binding's type" : `\`${written}\``) +
                  " is a function type, so the binding is callable — write " +
                  `\`fun ${declaration.localName.text}(…)\` with that type's parameters, arrow and result`,
                primary: declaration.annotation.span,
              });
            }
            return { kind: "ExternLet", ...common, annotation };
          }
          const parameters = declaration.parameters.map((parameter) => ({
            ...this.#declare(parameter.name, "parameter"),
            ...(parameter.annotation === undefined
              ? {}
              : { annotation: this.#resolveTypeAnnotation(parameter.annotation) }),
          }));
          return {
            kind: "ExternFun",
            ...common,
            ...(declaration.convention === undefined ? {} : { convention: declaration.convention }),
            ...(declaration.static === true ? { static: true as const } : {}),
            ...(declaration.owner === undefined ? {} : (() => {
              const ownerClass = this.#externTypeDeclarations.get(declaration.owner);
              return ownerClass === undefined ? {} : { ownerClass };
            })()),
            // #370: an intrinsic row's constraint brackets ride the §3.4 grant.
            // The parser records them only inside the reserved boundary, so
            // nothing here has to re-derive the gate's answer.
            ...(declaration.typeParameters === undefined
              ? {}
              : {
                typeParameters: declaration.typeParameters.map((parameter) => ({
                  name: parameter.name.text,
                  constraints: parameter.constraints.map(({ text }) => text),
                  constraintQualifiers: parameter.constraints.map(
                    ({ qualification }) => qualification,
                  ),
                  span: parameter.span,
                })),
              }),
            parameters,
            // The row's outer arrow, carried through with the span it was
            // written at so §4.4's refusal and its fixit can stand on it (#869).
            ...(declaration.effect === undefined ? {} : { effect: declaration.effect }),
            ...(declaration.arrowSpan === undefined ? {} : { arrowSpan: declaration.arrowSpan }),
            returnAnnotation: this.#resolveTypeAnnotation(declaration.returnAnnotation),
          };
        });
        return {
          kind: "ExternBlock",
          specifier: item.specifier,
          intrinsic,
          declarations,
          span: item.span,
        };
      }
      case "ConstraintDeclaration": {
        if (this.#constraintNames.has(item.name.text)) {
          this.#diagnostics.add({
            severity: "error",
            message: isPreRegisteredConstraint(item.name.text)
              ? `constraint \`${item.name.text}\` is pre-registered and cannot be redeclared`
              : `constraint \`${item.name.text}\` is already declared`,
            primary: item.name.span,
          });
        }
        this.#constraintNames.add(item.name.text);
        const typeParameters = new Set([item.subject.text]);
        const impliedTypes = new Set(item.impliedTypes.map(({ name }) => name.text));
        const impliedContext = { owner: item.name.text, names: impliedTypes };
        const memberBindings = item.members.map((member) => {
          // A constraint member binds at module level, so §5.4's occlusion rule
          // applies to it exactly as it does to `let` and `fun` (defect 9): it
          // may occlude a prelude name and may not collide with a sibling in its
          // own layer. Same scope-identity test, same reason — a depth test
          // would license shadowing in inner layers (PR #89 finding F1).
          const existing = scope === this.#moduleScope
            ? scope.lookupLocal(member.name.text)
            : scope.lookup(member.name.text);
          if (existing !== undefined) this.#reportRebinding(member.name, existing);
          const binding = this.#declare(member.name, "constraint-member");
          if (existing === undefined) scope.define(member.name.text, binding.symbol);
          return binding;
        });
        const members = item.members.map((member, index) => {
          const binding = memberBindings[index]!;
          const parameters = member.parameters.map((parameter) => ({
            ...this.#declare(parameter.name, "parameter"),
            ...(parameter.annotation === undefined
              ? {}
              : { annotation: this.#resolveTypeAnnotation(parameter.annotation, typeParameters, impliedContext) }),
          }));
          return {
            binding,
            parameters,
            returnAnnotation: this.#resolveTypeAnnotation(member.returnAnnotation, typeParameters, impliedContext),
            // The contract's outer arrow travels verbatim (#867): what the
            // header wrote is the bound the seat compares against, and the
            // arrow's own span is where §4.4 stands its refusal.
            ...(member.effect === undefined ? {} : { effect: member.effect }),
            ...(member.arrowSpan === undefined ? {} : { arrowSpan: member.arrowSpan }),
            ...(member.defaultValue === undefined
              ? {}
              : { defaultValue: this.#resolveLambda(member.defaultValue, scope, impliedContext) }),
            span: member.span,
          };
        });
        const declaration: Resolved.ConstraintItem = {
          kind: "ConstraintDeclaration",
          exported: item.exported,
          name: item.name.text,
          identity: this.#constraintIdentity(item.name.text),
          subject: item.subject.text,
          baseConstraints: item.baseConstraints.map(({ text }) => text),
          // Resolved here, where the names were written: an importer reading
          // `baseConstraints` alone could only guess (§6.5).
          baseConstraintIdentities: item.baseConstraints.map(({ text }) =>
            this.#constraintIdentity(text)
          ),
          // The declaring file, stamped here and carried onward untouched — the
          // orphan rule's "the module that declares `C`" (Constraints §5.3), and
          // what Modules §7.6's missing-instance report names
          // (`Resolved.ConstraintItem.declaringPath`).
          ...(this.#path === undefined ? {} : { declaringPath: this.#path }),
          impliedTypes: item.impliedTypes.map(({ name, span }) => ({
            name: name.text,
            span,
          })),
          members,
          span: item.span,
        };
        this.#visibleConstraints.set(declaration.identity, declaration);
        return declaration;
      }
      case "Honor": {
        const typeParameterNames = new Set(item.typeParameters.map(({ name }) => name.text));
        const subject = this.#resolveTypeAnnotation(item.subject, typeParameterNames);
        const declaration = this.#impliedTypeOwners;
        // An imported constraint's implied types come from its declaration —
        // the local owner table only knows this module's own (§6.5: the implied
        // type members do not travel separately, they *are* the declaration).
        const imported = this.#namedConstraint(item.constraint.text);
        const names = imported !== undefined
          ? new Set(imported.impliedTypes.map(({ name }) => name))
          : new Set(
              [...declaration.entries()]
                .filter(([, owners]) => owners.has(item.constraint.text))
                .map(([name]) => name),
            );
        const impliedContext = { owner: item.constraint.text, names };
        return {
          kind: "Honor",
          constraint: item.constraint.text,
          ...(item.constraint.qualification === undefined
            ? {}
            : { constraintQualifier: item.constraint.qualification }),
          constraintIdentity: this.#constraintIdentity(item.constraint.text),
          typeParameters: item.typeParameters.map((parameter) => ({
            name: parameter.name.text,
            constraints: parameter.constraints.map(({ text }) => text),
            constraintQualifiers: parameter.constraints.map(
              ({ qualification }) => qualification,
            ),
            // Resolved here, where the head was written: a consumer of this
            // instance has no spelling for the constraint of its own (#762).
            constraintIdentities: parameter.constraints.map(({ text }) =>
              this.#constraintIdentity(text)
            ),
            span: parameter.span,
          })),
          subject,
          derived: item.derived,
          // The constraint's *declared* name, never the importer's spelling: an
          // alias or an `Alias.Name` qualification is this module's word for
          // someone else's declaration, and the second is not even a legal
          // JavaScript identifier.
          dictionary: dictionaryName(
            this.#namedConstraint(item.constraint.text)?.name ?? item.constraint.text,
            annotationHeadName(subject),
          ),
          // Filled by `#assignMemberSeats`, which runs once every declaration is
          // resolved and the constraint behind this head is in view.
          memberSeats: [],
          impliedTypes: item.impliedTypes.map((impliedType) => ({
            name: impliedType.name.text,
            annotation: this.#resolveTypeAnnotation(
              impliedType.annotation,
              typeParameterNames,
            ),
            span: impliedType.span,
          })),
          members: item.members.map((member) => {
            // An accounting line (`pow = widened`) supplies no body to resolve:
            // the member is *derived* from the module's `widens` declaration,
            // which may stand below this block, so `#supplyWidenedMembers`
            // synthesizes the lambda once every item is resolved. The
            // placeholder holds the line's name and span until then.
            if (member.value === undefined) {
              return {
                name: member.name.text,
                value: {
                  kind: "Lambda" as const,
                  parameters: [],
                  body: { kind: "ErrorExpr" as const, span: member.span },
                  span: member.span,
                },
                derived: true as const,
                span: member.span,
              };
            }
            // Constraints §4.6: a member's own name is pending in its body, and
            // the pending clause reserves it against rebinding — a sequential
            // binder there may not claim it (Statements §9.3). The stack is what
            // tells a binder which name that is. A bare use of the spelling is
            // not this stack's business: it reads as it reads anywhere in the
            // module, because honoring binds no bare name.
            this.#honorMembers.push(member.name);
            const value = this.#resolveLambda(member.value, scope, impliedContext);
            this.#honorMembers.pop();
            return { name: member.name.text, value, span: member.span };
          }),
          ...(item.group === undefined ? {} : { group: item.group }),
          span: item.span,
        };
      }
      case "Let": {
        // Modules §5.4 is layered: a binder in the *module's own scope* may
        // occlude a prelude name (the local one wins unqualified, the prelude's
        // stays reachable qualified), and a binder in an inner layer may shadow
        // the same one layer in — but neither may reuse a name the module's own
        // layers bind. `lookupLocal` stops at this module's layer; `#lookupTerm`
        // walks out through them all and stops short of the prelude wherever
        // this scope has reserved the name (§5.4's reservation).
        //
        // The test is scope *identity*, not nesting depth: the block body of a
        // module-level `let` runs at lambda depth 0 yet is an inner layer, so a
        // depth test would quietly license shadowing a *module* name there
        // (PR #89 finding F1) — which stays an error, prelude grant or not.
        const existing = scope === this.#moduleScope
          ? scope.lookupLocal(item.name.text)
          : this.#lookupTerm(item.name.text, scope);
        const pendingHit = this.#reportPendingRebinding(item.name, existing, scope);
        if (!pendingHit && existing !== undefined) {
          // The *parsed* field, not the resolved head below: whether the repair
          // can name a spelling is decided by the declaration form alone, and
          // stays decided even when the head itself failed to resolve.
          this.#reportRebinding(item.name, existing, item.widens !== undefined);
        }

        const widens = item.widens === undefined
          ? undefined
          : this.#resolveWidensHead(item.widens);

        const binding = this.#declare(item.name, "let", widens !== undefined);
        this.#pending.push({ name: item.name, kind: "let", ...(item.widens === undefined ? {} : { door: true as const }) });
        const value = this.#resolveExpr(Parsed.unwrapBindingValue(item.value), scope);
        this.#pending.pop();
        if (value.kind === "Lambda") this.#markDefinition(binding.symbol);

        // Preserve the first valid meaning after an error instead of allowing
        // a rejected rebinding to change how subsequent names resolve.
        // Visible from the end of its own item: a sequential binder scopes over
        // the rest of its block (Statements §5.1), not over its own value.
        // A pending-name collision defines despite the error: the meaning it
        // displaces is the definition in progress, which later references could
        // only hit as a second, misleading self-reference diagnostic.
        if (existing === undefined || pendingHit) {
          scope.define(item.name.text, binding.symbol, item.span.end.offset);
        }

        return {
          kind: "Let",
          exported: item.exported,
          binding,
          ...(item.annotation === undefined
            ? {}
            : { annotation: this.#resolveTypeAnnotation(item.annotation) }),
          ...(item.typeParameters === undefined
            ? {}
            : {
                typeParameters: item.typeParameters.map((parameter) => ({
                  name: parameter.name.text,
                  constraints: parameter.constraints.map(({ text }) => text),
                  constraintQualifiers: parameter.constraints.map(
                    ({ qualification }) => qualification,
                  ),
                  span: parameter.span,
                })),
              }),
          ...(widens === undefined ? {} : { widens }),
          value,
          span: item.span,
        };
      }
      case "TypeAlias": {
        const parameters = new Set(item.parameters.map(({ text }) => text));
        this.#refuseUnboundTypeVariables("type", item, [item.annotation]);
        this.#refuseNamedAliasTails(item);
        const used = parsedAnnotationTypeVariables(item.annotation);
        // A parameter written as a named tail is used, wrongly: the tail's own
        // refusal names both repairs (#1406).
        const tailNames = new Set(parsedNamedTails(item.annotation).map(({ text }) => text));
        for (const parameter of item.parameters) {
          if (!used.has(parameter.text) && !tailNames.has(parameter.text)) {
            this.#diagnostics.add({
              severity: "error",
              message: `type parameter \`${parameter.text}\` is not used by alias \`${item.name.text}\``,
              primary: parameter.span,
            });
          }
        }
        // Effects §2.2.1 / Declarations Preamble §5.1.1: an alias body has no
        // enclosing signature, so `>->` there denotes nothing. The check has to
        // stand *here*, before `#instantiateResolvedAlias` inlines the body
        // into a use site: inlined into a signature that happens to have an
        // inlet, the arrow would silently link — and transparency means one
        // alias would then name two colours across two mentions, which is not a
        // type. Refusing at the declaration is what keeps the alias one type.
        const orphaned = this.#refuseLinkedArrows(item.annotation);
        this.#resolvingAliases.push(item.name.text);
        const resolvedBody = this.#resolveTypeAnnotation(item.annotation, parameters);
        this.#resolvingAliases.pop();
        // Recovery: a refused following arrow becomes its constant in the
        // stored body (Effects §4.4), so the alias inlines as that constant at
        // every use site. Without this
        // the linked arrow would reach a use site whose signature happens to
        // have an inlet, link there, and make every call through the alias
        // follow what it is handed — a cascade of consequences from one
        // already-reported defect.
        // The constant is marked as §4.4's recovery, so the checker suppresses
        // what it goes on to feed as it does at every other refused `>->` —
        // an unmarked `->!` would demand `!` of every call through the alias
        // (#888).
        const annotation = orphaned ? constantifyLinkedArrows(resolvedBody) : resolvedBody;
        const resolvedAlias: Resolved.TypeAliasItem = {
          kind: "TypeAlias",
          exported: item.exported,
          name: item.name.text,
          parameters: item.parameters.map(({ text }) => text),
          annotation,
          span: item.span,
        };
        this.#typeAliases.set(item.name.text, resolvedAlias);
        return resolvedAlias;
      }
      case "Var": {
        // No module-level arm: `var` is confined to function bodies (§6), so the
        // only layer it can be granted is the prelude, and `#lookupTerm` is what
        // grants it.
        const existing = this.#lookupTerm(item.name.text, scope);
        const pendingHit = this.#reportPendingRebinding(item.name, existing, scope);
        if (!pendingHit && existing !== undefined) {
          this.#reportRebinding(item.name, existing);
        }
        if (this.#lambdaDepth === 0) {
          this.#diagnostics.add({
            severity: "error",
            message: "`var` is only allowed inside a function",
            primary: item.name.span,
          });
        }
        const binding = this.#declare(item.name, "var");
        this.#varOwners.set(binding.symbol, this.#lambdaDepth);
        this.#pending.push({ name: item.name, kind: "var" });
        const value = this.#resolveExpr(Parsed.unwrapBindingValue(item.value), scope);
        this.#pending.pop();
        if (existing === undefined || pendingHit) {
          scope.define(item.name.text, binding.symbol, item.span.end.offset);
        }
        return {
          kind: "Var",
          binding,
          ...(item.annotation === undefined
            ? {}
            : { annotation: this.#resolveTypeAnnotation(item.annotation) }),
          value,
          span: item.span,
        };
      }
      case "LetPattern": {
        const names = Parsed.patternNames(item.pattern);
        this.#pending.push(
          ...names.map((name) => ({ name, kind: "let" as const })),
        );
        const value = this.#resolveExpr(Parsed.unwrapBindingValue(item.value), scope);
        this.#pending.splice(this.#pending.length - names.length, names.length);
        const seen = new Map<string, Resolved.Binding>();
        this.#sequentialVisibleFrom = item.span.end.offset;
        const pattern = this.#resolvePattern(item.pattern, scope, seen, "sequential");
        this.#sequentialVisibleFrom = undefined;
        return {
          kind: "LetPattern",
          exported: false,
          pattern,
          ...(item.annotation === undefined
            ? {}
            : { annotation: this.#resolveTypeAnnotation(item.annotation) }),
          value,
          span: item.span,
        };
      }
      case "Union": {
        this.#refuseUnboundTypeVariables(
          "union",
          item,
          item.constructors.flatMap((constructor) => constructor.slots.map((slot) => slot.annotation)),
        );
        const union = this.#unionDeclarations.get(item) ?? Resolved.unionId(this.#nextUnion++);
        const typeParameters = new Set(item.parameters.map(({ text }) => text));
        const seenConstructors = new Set<string>();
        const constructors = item.constructors.map((constructor) => {
          // §5.4's grant, extended to constructor names by #466: a prelude
          // constructor of this spelling is *occluded*, not collided with, so
          // `#lookupTerm` — which the frame's reservation has already made blind
          // to the prelude here — answers `undefined` and the declaration
          // claims. Unions the module declares or imports still fight: their
          // bindings are in the module's own layer, which no reservation
          // touches, so `existing` is defined and the hard error stands
          // (Unions §2).
          const existing = this.#lookupTerm(constructor.name.text, scope);
          if (seenConstructors.has(constructor.name.text)) {
            this.#diagnostics.add({
              severity: "error",
              message: `duplicate constructor \`${constructor.name.text}\``,
              primary: constructor.span,
            });
          } else if (existing !== undefined) {
            this.#reportRebinding(constructor.name, existing);
          }
          seenConstructors.add(constructor.name.text);
          const binding = this.#declare(constructor.name, "constructor");
          if (existing === undefined) {
            scope.define(constructor.name.text, binding.symbol);
          }
          return {
            binding,
            slots: constructor.slots.map((slot, index) => ({
              field: slot.name?.text ?? `item${index + 1}`,
              annotation: this.#resolveTypeAnnotation(slot.annotation, typeParameters),
              span: slot.span,
            })),
            ...(constructor.literal === undefined ? {} : { literal: constructor.literal }),
            ...(constructor.foreignName === undefined
              ? {}
              : { foreignName: constructor.foreignName.text }),
            span: constructor.span,
          };
        });
        const externEnum = item.externEnum === true ? { externEnum: true as const } : {};
        // Foreign Enums §2.1: the block's specifier and the enum object's
        // export name, carried on the declaration because the block itself is
        // no longer above it — the parser hoisted the row here (see
        // `#parseForeignEnum`), and this is all that is left of where it stood.
        const foreign = item.foreign === undefined
          ? {}
          : {
            foreign: {
              specifier: item.foreign.specifier,
              name: item.foreign.name.text,
            },
          };
        const conversions = item.externEnum === true
          ? this.#enumConversions(item, union, scope)
          : undefined;
        const declaration: Resolved.Union = {
          id: union,
          name: item.name.text,
          parameters: item.parameters.map(({ text }) => text),
          declaredParameters: item.declaredParameters,
          derives: item.derives.map(({ text }) => text),
          opaque: item.opaque,
          representationVisible: true,
          // Stamped here and nowhere else: this is the *declaring* site, and
          // every other registration of this object — explicit import, prelude
          // seeding, `#includeNominals` — is a spread copy that carries the
          // path onward untouched (`Resolved.Union.declaringPath`).
          ...(this.#path === undefined ? {} : { declaringPath: this.#path }),
          span: item.name.span,
          constructors,
          ...externEnum,
          ...foreign,
          ...(conversions === undefined ? {} : { conversions }),
        };
        this.#unions.push(declaration);
        return {
          kind: "Union",
          exported: item.exported,
          opaque: item.opaque,
          union,
          name: item.name.text,
          parameters: item.parameters.map(({ text }) => text),
          declaredParameters: item.declaredParameters,
          derives: item.derives.map(({ text }) => text),
          constructors,
          ...externEnum,
          ...foreign,
          ...(conversions === undefined ? {} : { conversions }),
          span: item.span,
        };
      }
      case "RecordDeclaration": {
        this.#refuseUnboundTypeVariables("record", item, item.fields.map((field) => field.annotation));
        const record = this.#recordDeclarations.get(item) ?? Resolved.recordId(this.#nextRecord++);
        // A record's name is its constructor in the term namespace (Products §5.1; Modules §3.1), so
        // it occludes exactly as a union's constructors do; see the union arm.
        const existing = this.#lookupTerm(item.name.text, scope);
        if (existing !== undefined) this.#reportRebinding(item.name, existing);
        const constructor = this.#declare(item.name, "record-constructor");
        if (existing === undefined) scope.define(item.name.text, constructor.symbol);
        const typeParameters = new Set(item.parameters.map(({ text }) => text));
        const fields = item.fields.map((field) => ({
          name: field.name.text,
          annotation: this.#resolveTypeAnnotation(field.annotation, typeParameters),
          span: field.span,
        }));
        const declaration: Resolved.RecordDeclaration = {
          id: record,
          name: item.name.text,
          parameters: item.parameters.map(({ text }) => text),
          declaredParameters: item.declaredParameters,
          derives: item.derives.map(({ text }) => text),
          opaque: item.opaque,
          representationVisible: true,
          // The declaring site; see the union arm above.
          ...(this.#path === undefined ? {} : { declaringPath: this.#path }),
          constructor,
          fields,
          span: item.span,
        };
        this.#records.push(declaration);
        return {
          kind: "RecordDeclaration",
          exported: item.exported,
          opaque: item.opaque,
          record,
          name: item.name.text,
          parameters: declaration.parameters,
          declaredParameters: item.declaredParameters,
          derives: declaration.derives,
          constructor,
          fields,
          span: item.span,
        };
      }
      case "Exception": {
        // An exception's name is a constructor too, and occludes on the same
        // terms; see the union arm.
        const existing = this.#lookupTerm(item.name.text, scope);
        if (existing !== undefined) this.#reportRebinding(item.name, existing);
        const binding = this.#declare(item.name, "constructor");
        if (existing === undefined) scope.define(item.name.text, binding.symbol);
        return {
          kind: "Exception",
          exported: item.exported,
          fault: item.fault,
          binding,
          slots: item.slots.map((slot, index) => ({
            field: slot.name?.text ?? `item${index + 1}`,
            annotation: this.#resolveTypeAnnotation(slot.annotation),
            span: slot.span,
          })),
          // Exceptions §7.1's brand, stamped where the declaration is made:
          // whichever module later names this constructor in a catch arm tests
          // *this* string, so it cannot be re-derived at the reading end.
          owner: this.#identity,
          span: item.span,
        };
      }
      case "Fun": {
        const binding = this.#predeclaredBindings.get(item) ?? this.#declare(item.name, "fun");
        this.#currentFunctions.push(binding.symbol);
        const value = this.#resolveLambda(item.value, scope);
        this.#currentFunctions.pop();
        this.#markDefinition(binding.symbol);

        return {
          kind: "Fun",
          exported: item.exported,
          binding,
          value,
          // The head travels with every member (#700): the checker groups on
          // its identity, scopes its binder variables over the block, and the
          // §4.1.1 advice names the head's spelling.
          ...(item.block === undefined
            ? {}
            : {
                block: {
                  id: item.block.id,
                  ...(item.block.typeParameters === undefined
                    ? {}
                    : {
                        typeParameters: item.block.typeParameters.map((parameter) => ({
                          name: parameter.name.text,
                          constraints: parameter.constraints.map(({ text }) => text),
                          constraintQualifiers: parameter.constraints.map(
                            ({ qualification }) => qualification,
                          ),
                          span: parameter.span,
                        })),
                      }),
                  span: item.block.span,
                },
              }),
          span: item.span,
        };
      }
      case "ExprItem":
        return {
          kind: "ExprItem",
          expression: this.#resolveExpr(item.expression, scope),
          span: item.span,
        };
      case "ErrorItem":
        return item;
    }
  }

  /**
   * A block of `pattern [when g] => body` arms. One arm form serves `match`,
   * `try`'s `catch`, and the match catch clause (Pattern Matching §6.1–§6.2),
   * so one resolver does: each arm opens its own scope and its binders are head
   * binders (Statements §5).
   */
  #resolveArms(
    arms: readonly Parsed.MatchArm[],
    scope: Scope,
  ): readonly Resolved.MatchArm[] {
    return arms.map((arm) => {
      const armScope = this.#openScope(scope, arm.span);
      const pattern = this.#resolvePattern(arm.pattern, armScope, new Map(), "head");
      return {
        pattern,
        ...(arm.fault === undefined ? {} : { fault: arm.fault }),
        ...(arm.guard === undefined
          ? {}
          : { guard: this.#resolveExpr(arm.guard, armScope) }),
        body: this.#resolveExpr(arm.body, armScope),
        span: arm.span,
      };
    });
  }

  /**
   * A dot nothing follows yet (`q.`; the parser reported the missing name).
   *
   * A path the module-alias reading claims — one whose first name is an
   * imported or prelude module (`Vector.`, `Regex.Syntax.`), first even where
   * a term has the same spelling (#829), or an upper-case name no term answers
   * — is a qualifier, which completion reads from the text, so it stays the
   * recovery node it always was, and nothing more is reported. Any other receiver is a value: it is resolved as one, and the dot
   * is kept for the checker to judge (Method Syntax §8.4).
   */
  #resolveUnfinishedAccess(expression: Parsed.AccessExpr, scope: Scope): Resolved.Expr {
    const root = pathRoot(expression.receiver);
    if (
      root !== undefined &&
      (this.#namedModule(root.text) !== undefined ||
        (root.startClass === "upper" && this.#lookupTerm(root.text, scope) === undefined))
    ) {
      return { kind: "ErrorExpr", span: expression.receiver.span };
    }
    return {
      kind: "Access",
      receiver: this.#resolveExpr(expression.receiver, scope),
      field: { text: "", startClass: expression.field.startClass, span: expression.field.span },
      span: expression.span,
      unfinished: true,
    };
  }

  #resolveExpr(expression: Parsed.Expr, scope: Scope): Resolved.Expr {
    switch (expression.kind) {
      case "Name":
        return this.#resolveName(expression, scope);
      case "Unit":
      case "Integer":
      case "BigInt":
      case "Dec":
      case "Float":
      case "ErrorExpr":
        return expression;
      case "String":
        return {
          ...expression,
          parts: expression.parts.map((part) =>
            part.kind === "Text"
              ? part
              : {
                  ...part,
                  expression: this.#resolveExpr(part.expression, scope),
                },
          ),
        };
      case "Tuple":
      case "Vector":
        return {
          ...expression,
          elements: expression.elements.map((element) =>
            this.#resolveExpr(element, scope),
          ),
        };
      case "PatternConstruction": {
        if (expression.fraction === true) return this.#resolveFraction(expression, scope);
        const own = this.#ownPatterns.get(expression.name.text);
        const namespaceCandidates: readonly Resolved.PatternCandidate[] = own !== undefined
          ? [{ ...own, source: own.emitted.includes(".") ? "alias" : "own" }]
          : this.#importedPatterns.get(expression.name.text) ?? [];
        // Expression position has no door, but an imported declaration's
        // nominal home is still a contestant. Carry the drawer only when the
        // namespace already answered; the checker reads declaration subjects.
        const candidates: readonly Resolved.PatternCandidate[] = own !== undefined
          ? namespaceCandidates
          : [
              ...namespaceCandidates,
              ...(this.#doorPatterns.get(expression.name.text) ?? []).filter((door) =>
                !namespaceCandidates.some(({ identity }) => identity === door.identity)
              ),
            ];
        const later = this.#laterPatterns.get(expression.name.text);
        if (own === undefined && later !== undefined) {
          this.#diagnostics.add({
            severity: "error",
            message: `pattern \`${expression.name.text}\` is declared later; move its declaration above this use`,
            primary: expression.name.span,
            labels: [{ span: later.span, message: "declared here" }],
          });
        } else if (namespaceCandidates.length === 0 && contextualPatternSpacingMessage(expression.name.text) !== undefined) {
          this.#diagnostics.add({
            severity: "error",
            message: contextualPatternSpacingMessage(expression.name.text)!,
            primary: expression.name.span,
          });
        }
        return {
          kind: "PatternConstruction",
          components: expression.components.map((component) => this.#resolveExpr(component, scope)),
          name: expression.name.text,
          candidates: later === undefined ? candidates : [],
          ...(expression.mark === undefined ? {} : { mark: expression.mark }),
          ...(expression.markSpan === undefined ? {} : { markSpan: expression.markSpan }),
          ...(expression.reading === undefined ? {} : { reading: expression.reading }),
          ...(expression.markInError === undefined ? {} : { markInError: expression.markInError }),
          nameSpan: expression.name.span,
          span: expression.span,
        };
      }
      case "Record":
        return {
          kind: "Record",
          ...(expression.spread === undefined
            ? {}
            : { spread: this.#resolveExpr(expression.spread, scope) }),
          fields: expression.fields.map((field) => ({
            name: { text: field.name.text, startClass: field.name.startClass, span: field.name.span },
            punned: field.punned,
            value: this.#resolveExpr(field.value, scope),
            span: field.span,
          })),
          span: expression.span,
        };
      case "Group":
        return {
          ...expression,
          expression: this.#resolveExpr(expression.expression, scope),
        };
      case "Ascription":
        // The ordinary annotation path, deliberately: type names get their
        // identities (so the occurrence index reaches them) and holes get
        // resolver-assigned ids through the same mint, so an alias applied at a
        // hole shares seed and id exactly as it does in a binding annotation
        // (Ascription §9.2).
        return {
          kind: "Ascription",
          expression: this.#resolveExpr(expression.expression, scope),
          annotation: this.#resolveTypeAnnotation(expression.annotation),
          span: expression.span,
        };
      case "Block": {
        const blockScope = this.#openScope(scope, expression.span, true);
        return {
          ...expression,
          items: this.#resolveItems(expression.items, blockScope),
        };
      }
      case "Lambda":
        return this.#resolveLambda(expression, scope);
      case "Attempt":
      case "Assume":
        return this.#resolveBodyForm(expression, scope);
      case "Assert":
        return this.#resolveAssert(expression, scope);
      case "If":
        return {
          kind: "If" as const,
          condition: this.#resolveExpr(expression.condition, scope),
          consequence: this.#resolveExpr(expression.consequence, scope),
          alternative: this.#resolveExpr(expression.alternative, scope),
          ...(expression.elseless ? { elseless: true } : {}),
          span: expression.span,
        };
      case "While":
        return {
          kind: "While",
          condition: this.#resolveExpr(expression.condition, scope),
          body: this.#resolveExpr(expression.body, scope) as Resolved.BlockExpr,
          span: expression.span,
        };
      case "For": {
        // The body, not the whole `for`: the iterable is resolved in the
        // *outer* scope, so a region spanning the construct would claim the
        // loop's binder is in scope inside the thing being iterated over.
        const loopScope = this.#openScope(scope, expression.body.span, true);
        const pattern = this.#resolvePattern(
          expression.pattern,
          loopScope,
          new Map(),
          "head",
        );
        return {
          kind: "For",
          pattern,
          iterable: this.#resolveExpr(expression.iterable, scope),
          body: this.#resolveExpr(expression.body, loopScope) as Resolved.BlockExpr,
          span: expression.span,
        };
      }
      case "Match": {
        const { catchArms, ...head } = expression;
        return {
          ...head,
          scrutinee: this.#resolveExpr(expression.scrutinee, scope),
          arms: this.#resolveArms(expression.arms, scope),
          // The match catch clause's arms (Exceptions §5.4) resolve exactly as
          // `try`'s do — one grammar, one arm form, one resolver.
          ...(catchArms === undefined
            ? {}
            : { catchArms: this.#resolveArms(catchArms, scope) }),
        };
      }
      case "Try":
        return {
          kind: "Try",
          body: this.#resolveExpr(expression.body, scope),
          arms: this.#resolveArms(expression.arms, scope),
          span: expression.span,
        };
      case "Call":
        if (
          expression.callee.kind === "Name" &&
          expression.callee.name.text === "hash" &&
          scope.lookup("hash") === undefined &&
          // `hash` is `Hash.hex`'s member, and since #742 the member channel
          // seeds nothing bare — so the scope lookup alone no longer says the
          // spelling is free. Without this second question the inversion would
          // hand bare `hash(x)` the compiler's own intrinsic form and re-open by
          // accident exactly the spelling ruling 4 closed.
          !this.#qualifiedOnlyPreludeNames.has("hash")
        ) {
          if (expression.arguments.length !== 1) {
            this.#diagnostics.add({
              severity: "error",
              message: `\`hash\` expects exactly one value, got ${expression.arguments.length}`,
              primary: expression.span,
            });
          }
          return {
            kind: "Hash",
            value: expression.arguments[0] === undefined
              ? { kind: "ErrorExpr", span: expression.span }
              : this.#resolveExpr(expression.arguments[0], scope),
            span: expression.span,
          };
        }
        if (
          expression.callee.kind === "Name" &&
          expression.callee.name.text === "throw" &&
          scope.lookup("throw") === undefined
        ) {
          if (expression.arguments.length !== 1) {
            this.#diagnostics.add({
              severity: "error",
              message: `\`throw\` expects exactly one exception, got ${expression.arguments.length}`,
              primary: expression.span,
            });
          }
          const argument = expression.arguments[0];
          return {
            kind: "Throw",
            exception: argument === undefined
              ? { kind: "ErrorExpr", span: expression.span }
              : this.#resolveExpr(argument, scope),
            callee: expression.callee.span,
            ...(expression.arguments.length === 1 ? {} : { misapplied: true as const }),
            ...(expression.mark === undefined ? {} : { mark: expression.mark }),
            ...(expression.markSpan === undefined ? {} : { markSpan: expression.markSpan }),
            ...(expression.reading === undefined ? {} : { reading: expression.reading }),
            ...(expression.markInError === undefined ? {} : { markInError: expression.markInError }),
            span: expression.span,
          };
        }
        const refusedConsole = this.#refusedHostConsoleLog(expression, scope);
        if (refusedConsole !== undefined) {
          return {
            ...expression,
            callee: {
              ...refusedConsole,
              // The receiver is minted rather than resolved: resolving the name
              // would report the unknown `console` the refusal has already
              // spoken for, and this recovery owes one sentence.
              receiver: { kind: "ErrorExpr", span: refusedConsole.receiver.span },
              field: {
                text: refusedConsole.field.text,
                startClass: refusedConsole.field.startClass,
                span: refusedConsole.field.span,
              },
            },
            arguments: expression.arguments.map((argument) =>
              this.#resolveExpr(argument, scope),
            ),
          };
        }
        if (
          expression.callee.kind === "Access" &&
          !(expression.callee.receiver.kind === "Name" &&
            this.#namedModule(expression.callee.receiver.name.text) !== undefined) &&
          !this.#routesToCollectionCore(
            expression.callee.receiver,
            expression.callee.field.text,
            scope,
          )
        ) {
          this.#noteCompanionCandidate(expression.callee.field.text);
        }
        // The callee resolves inside this frame so that a refused bare prelude
        // name can spell its routes with the arguments written here (§5.5).
        // Restored rather than cleared: an argument may itself be a call.
        const outerCall = this.#calleeOf;
        this.#calleeOf = expression;
        const resolvedCallee = this.#resolveExpr(expression.callee, scope);
        this.#calleeOf = outerCall;
        return {
          ...expression,
          callee: resolvedCallee,
          arguments: expression.arguments.map((argument) =>
            this.#resolveExpr(argument, scope),
          ),
        };
      case "Access":
        if (expression.unfinished === true) return this.#resolveUnfinishedAccess(expression, scope);
        if (expression.receiver.kind === "Name") {
          // Term position, so the top-down half of §3 applies before any read:
          // an alias whose import the walk has not reached binds `Lib.area` no
          // more than a `let` below binds its name.
          if (this.#reportUnreachedAlias(expression.receiver.name, expression.field, "term")) {
            return { kind: "ErrorExpr", span: expression.span };
          }
          // The guard below asks whether a *declaration* claims the qualifier,
          // and a prelude module is one: `#namedModule` covers the explicit
          // import alias and the implicit prelude home alike (Modules
          // §6.4). Testing `#moduleAliases` alone would let the compiler's own
          // machinery outrank a prelude member, which is exactly the resolution
          // order Modules §5.5 forbids — and it is what kept `Seq.map` bound to
          // the intrinsic family after `Seq.hex` joined the set.
          //
          // One guard, not three: `Vector`'s, `Map`'s and `Set`'s went at their
          // self-declaration milestones (#370, #373), and `Node` is what the
          // family has left (`spec/intrinsics.md` §3.3, §9.2; #223). It is
          // `#runtime`-gated, so no user program can reach it at all.
          if (
            this.#runtime &&
            expression.receiver.name.text === "Node" &&
            ["empty", "get", "set", "copy"].includes(expression.field.text) &&
            scope.lookup("Node") === undefined &&
            this.#namedModule("Node") === undefined
          ) {
            return {
              kind: "CollectionOperation",
              collection: "Node",
              operation: expression.field.text,
              span: expression.span,
            };
          }
          // No primitive door here, and no transitional companion spelling
          // either: both died with the last companion (`spec/intrinsics.md`
          // §9.2, #344). Every primitive has a real module now, so `Float.mod`
          // and `Int.show` are the ordinary reads below — the module's exported
          // terms, then Modules §5.3's honored members.
          const importedModule = this.#namedModule(expression.receiver.name.text);
          if (importedModule !== undefined) {
            // §3.3/§5.3, in order: the module's exported terms, then the members
            // of constraints it **declares** — the polymorphic read, which is
            // why a declaring module that also honors answers with the
            // declaration — then the members of instances it honors at a type of
            // its own. Read after `terms`, never merged into it: a member is not
            // an independently importable name (§3.1).
            const symbol = importedModule.terms.get(expression.field.text) ??
              importedModule.constraintMembers.get(expression.field.text);
            if (symbol === undefined) {
              const honored = this.#honoredMemberAccess(
                importedModule,
                expression.receiver.name.text,
                expression.field,
              );
              if (honored !== undefined) return honored;
              const pattern = importedModule.patterns.get(expression.field.text);
              this.#diagnostics.add({
                severity: "error",
                message: pattern !== undefined
                  ? `module \`${expression.receiver.name.text}\` exports no term \`${expression.field.text}\`; ` +
                    `\`${expression.field.text}\` is a pattern, written ` +
                    `\`(${pattern.componentNames.join(", ")})${expression.field.text}\``
                  : curatedCompanionMiss(
                  this.#preludeMemberName(importedModule),
                  expression.field.text,
                ) ??
                  `module \`${expression.receiver.name.text}\` does not export \`${expression.field.text}\``,
                primary: expression.field.span,
              });
              return { kind: "ErrorExpr", span: expression.span };
            }
            this.#importedSymbols.set(symbol.id, symbol);
            const preludeLocal = this.#reachPreludeTerm(symbol.id);
            if (preludeLocal !== undefined) {
              return { kind: "Name", symbol: symbol.id, text: preludeLocal, span: expression.span };
            }
            return {
              kind: "Name",
              symbol: symbol.id,
              text: `${expression.receiver.name.text}.${expression.field.text}`,
              span: expression.span,
            };
          }
          // No module alias answered, so rule 1 gets its turn before the
          // receiver decays to an unknown name (#577, respelled by #829's
          // Ruling A). The three tests run in `#unboundModuleAlias`' order —
          // the module's own alias, then the type branch, then the plain
          // report.
          //
          // **Rule 1's first two tests are asked ahead of the term namespace**,
          // which the #577 v1 carve read second (#829: "`Name.` resolves in the
          // module-alias namespace **first**"). A record declares a type *and*
          // a constructor of one spelling, so `Point.make(…)` inside `module
          // Geometry` — §13(o)'s own specimen for the own-home row — has a term
          // to resolve and never reached the row written for it: the reader was
          // handed `type mismatch: expected (…) -> Point, found {make: a, …}`,
          // a sentence about the compiler's recovery rather than about the
          // mistake. Where **neither** test answers, the v1 carve stands: a
          // spelling that resolves as a term and names no type is somebody
          // else's, and "declared later" is the truer sentence where it
          // applies, so both are asked first.
          const seat: AliasSeat = {
            kind: "term",
            qualifier: expression.receiver.name,
            bare: expression.field.text,
            bareSpan: expression.field.span,
            scope,
            ...(this.#calleeOf?.callee === expression ? { call: this.#calleeOf } : {}),
          };
          if (
            expression.receiver.name.startClass === "upper" &&
            this.#findLaterDeclaration(expression.receiver.name.text) === undefined &&
            (this.#ownAliasOrType(expression.receiver.name.text) ||
              this.#lookupTerm(expression.receiver.name.text, scope) === undefined)
          ) {
            if (this.#unboundModuleAlias(seat)) {
              return { kind: "ErrorExpr", span: expression.span };
            }
          }
        }
        return {
          ...expression,
          receiver: this.#resolveExpr(expression.receiver, scope),
          field: {
            text: expression.field.text,
            startClass: expression.field.startClass,
            span: expression.field.span,
          },
        };
      case "Index":
        return {
          ...expression,
          receiver: this.#resolveExpr(expression.receiver, scope),
          index: this.#resolveExpr(expression.index, scope),
        };
      case "Unary":
        return {
          ...expression,
          operand: this.#resolveExpr(expression.operand, scope),
        };
      case "Binary": {
        // A pipe stage is the call it rewrites to (Operators §8), so a `throw`
        // stage is the `throw` call, its argument read as one (Exceptions §3).
        if (
          expression.operator === "Pipe" &&
          expression.right.kind === "Name" &&
          expression.right.name.text === "throw" &&
          scope.lookup("throw") === undefined
        ) {
          return {
            kind: "Throw",
            exception: this.#resolveExpr(expression.left, scope),
            callee: expression.right.span,
            ...(expression.mark === undefined ? {} : { mark: expression.mark }),
            ...(expression.markSpan === undefined ? {} : { markSpan: expression.markSpan }),
            ...(expression.reading === undefined ? {} : { reading: expression.reading }),
            ...(expression.markInError === undefined ? {} : { markInError: expression.markInError }),
            span: expression.span,
          };
        }
        const left = this.#resolveExpr(expression.left, scope);
        // The right operand of a pipe is a *stage*, and a refused prelude name
        // in its callee seat must not be described as an ordinary call (§5.5's
        // "the program's own words" has no words for the receiver here).
        const outerStage = this.#pipeStage;
        if (expression.operator === "Pipe") this.#pipeStage = expression.right;
        const right = this.#resolveExpr(expression.right, scope);
        this.#pipeStage = outerStage;
        return { ...expression, left, right };
      }
      case "Comparison":
        return {
          ...expression,
          operands: expression.operands.map((operand) =>
            this.#resolveExpr(operand, scope),
          ),
        };
      case "Assignment":
        if (expression.target.kind !== "Name") {
          this.#diagnostics.add({
            severity: "error",
            message: "assignment targets a bare name; records and tuples are immutable",
            primary: expression.target.span,
          });
        }
        return {
          ...expression,
          target: this.#resolveExpr(expression.target, scope),
          value: this.#resolveExpr(expression.value, scope),
        };
    }
  }

  /**
   * Pattern Matching §2.5 / §12's **term-spelling** refusal: `Float.nan`,
   * `Helper.zero`, `-Float.infinity` written where a pattern belongs.
   *
   * The parser refused the form; this selects the sentence, once names resolve,
   * and it is **one report**:
   *
   * - a qualifier bound to no module alias is Modules §5.1 rule 1's report
   *   before any of these, as it is at every other seat;
   * - a name the module exports nothing for takes the report the spelling draws
   *   in expression position, "module `Rat` does not export `zilch`" — a rewrite
   *   is never offered for a value that does not exist;
   * - a segment that names a term takes the value sentence, with the guard as its
   *   rewrite and the written spelling, sign included.
   *
   * A declared pattern's qualified spelling takes Pattern Declarations §7's own
   * sentence — that branch arrives with #834, and nothing here special-cases it.
   * The `-` rides the value sentence and is dropped by the other two, which name
   * no value.
   */
  #termSpellingPattern(pattern: Parsed.TermSpellingPattern): Resolved.Pattern {
    const { qualifier, name, negated } = pattern;
    const spelling = `${negated ? "-" : ""}${qualifier.text}.${name.text}`;
    const broken = (): Resolved.Pattern => ({ kind: "Error", span: pattern.span });
    if (this.#reportUnreachedAlias(qualifier, name, "term")) return broken();
    const module = this.#namedModule(qualifier.text);
    if (module === undefined) {
      this.#unboundModuleAlias({
        kind: "pattern",
        qualifier,
        bare: name.text,
        bareSpan: name.span,
        ...(this.#moduleScope === undefined ? {} : { scope: this.#moduleScope }),
      });
      return broken();
    }
    // The surface a **term** is read off in expression position, not the
    // constructor pattern's narrower `terms` (§5.4 puts pattern and value
    // position in one scope, and §5.3's honored-member read answers calls): the
    // sentence selected here turns on whether the spelling names a value at all,
    // so it has to ask the question expression position asks. `Rat.fromInt` is
    // the case that separates the two — an honored `Num` member, which `terms`
    // alone does not hold.
    if (!this.#aliasOffers(module, name, "term")) {
      this.#diagnostics.add({
        severity: "error",
        message: `module \`${qualifier.text}\` does not export \`${name.text}\``,
        primary: name.span,
      });
      return broken();
    }
    // The value sentence is the checker's, not because the name needs it but
    // because its **guard** does: §2.5 offers the guard only where it is valid at
    // the position, which is two facts about a type this pass cannot see. The
    // spelling and its sign travel on the error pattern, with the term's symbol
    // where the module's term surface holds one.
    const symbol = module.terms.get(name.text);
    return {
      kind: "Error",
      termSpelling: {
        spelling,
        negated,
        ...(symbol === undefined ? {} : { symbol: symbol.id }),
      },
      span: pattern.span,
    };
  }

  /**
   * The constructor `Alias.Ctor` names, for a **pattern** — Modules §3.3's
   * qualified form, which Unions §2 delegates to and Modules §5.4 requires in
   * pattern position as well as value position.
   *
   * `#namedModule` is the same door value position uses (the `Access` arm), so
   * an explicit import alias and a prelude module's own name (§6.4's
   * guaranteed home) answer alike, and neither consults the bare-name layer —
   * which is the point: an occluded prelude constructor is unreachable bare and
   * must stay reachable here.
   *
   * Answers `undefined` having reported, so the caller has nothing to add.
   */
  #qualifiedConstructor(
    qualifier: Parsed.Name,
    name: Parsed.Name,
  ): Resolved.SymbolId | undefined {
    // Pattern position is term position (§5.4 reads the two as one scope), so
    // the alias's top-down half governs here exactly as in the `Access` arm.
    if (this.#reportUnreachedAlias(qualifier, name, "constructor")) return undefined;
    const module = this.#namedModule(qualifier.text);
    if (module === undefined) {
      // §5.1 rule 1, in pattern position: the same report the term, type and
      // constraint seats draw, with the same repair (#829's Ruling A).
      this.#unboundModuleAlias({
        kind: "pattern",
        qualifier,
        bare: name.text,
        bareSpan: name.span,
        ...(this.#moduleScope === undefined ? {} : { scope: this.#moduleScope }),
      });
      return undefined;
    }
    // `terms` only. A constraint member is not a constructor, and Modules §5.3's
    // honored-member read answers calls, not patterns.
    const symbol = module.terms.get(name.text);
    if (symbol === undefined) {
      // **Opacity intercepts** (Pattern Matching §2.4, §12; Modules §4.2).
      // An opaque type exports its name and no constructor, so `terms` has
      // nothing — and "does not export" would describe the mechanism while
      // saying nothing about the rule. The opaque family's own sentence, at the
      // type's own noun, is what the door reports for the bare head; the
      // written head reads the same way, which is what makes the two spellings
      // one refusal.
      const opaque = this.#opaqueConstructorHome(module, name.text);
      if (opaque === undefined) {
        this.#diagnostics.add({
          severity: "error",
          message: `module \`${qualifier.text}\` does not export \`${name.text}\``,
          primary: name.span,
        });
      }
      // The checker owns an opaque refusal because it has both the expected
      // nominal identity and the exported pattern faces needed to name the
      // legal destructuring doors. Resolution deliberately leaves the
      // constructor unresolved here so that ordinary closed-door checking runs.
      return undefined;
    }
    // The same kind test the bare arm makes, so one spelling cannot match what
    // the other refuses. `record-constructor` joins it at #591: Pattern
    // Matching §2.2 grants the constructor pattern to nominal `record`
    // constructors as well as union ones, and Modules §4.2 makes that
    // eliminator name-carried — so it qualifies through a module alias by
    // §3.3's ordinary door, exactly as a union constructor does.
    if (symbol.kind !== "constructor" && symbol.kind !== "record-constructor") {
      this.#diagnostics.add({
        severity: "error",
        message: `\`${qualifier.text}.${name.text}\` is not a constructor`,
        primary: { fileId: qualifier.span.fileId, start: qualifier.span.start, end: name.span.end },
      });
      return undefined;
    }
    // Registered so `#symbol` can answer for it, exactly as the `Access` arm
    // does in value position. Deliberately *not* `#reachPreludeTerm`: a
    // constructor matched in a pattern compiles to its string tag and needs no
    // import (see `#preludeImport`).
    this.#importedSymbols.set(symbol.id, symbol);
    return symbol.id;
  }

  /**
   * The **opaque** declaration in `module` whose constructor set holds `name`,
   * with the noun its refusal is spelled at (Pattern Matching §2.4, §12).
   *
   * Read from the exporter's own declarations rather than from `terms`, which
   * is where an opaque type is *absent* by construction: the whole point of
   * the reading is to tell "this module exports no such name" from "this name
   * is private here, and here is why".
   */
  #opaqueConstructorHome(
    module: ModuleInterface,
    name: string,
  ): { readonly noun: "record" | "union"; readonly name: string } | undefined {
    const record = module.records.get(name);
    if (record?.opaque === true) return { noun: "record", name: record.name };
    for (const union of module.unions.values()) {
      if (
        union.opaque &&
        union.constructors.some(({ binding }) => binding.name === name)
      ) {
        return { noun: "union", name: union.name };
      }
    }
    return undefined;
  }

  #resolvePattern(
    pattern: Parsed.Pattern,
    scope: Scope,
    seen: Map<string, Resolved.Binding>,
    binderClass: BinderClass,
    sharedBindings?: ReadonlyMap<string, Resolved.Binding>,
  ): Resolved.Pattern {
    if (
      pattern.kind === "Wildcard" ||
      pattern.kind === "Unit" ||
      pattern.kind === "Integer" ||
      pattern.kind === "Dec" ||
      pattern.kind === "Float" ||
      pattern.kind === "String"
    ) return pattern;
    if (pattern.kind === "Error") return pattern;
    if (pattern.kind === "Declared" && pattern.fraction === true) {
      const components = pattern.components.map((component) =>
        this.#resolvePattern(component, scope, seen, binderClass, sharedBindings)
      );
      if (this.#fraction === undefined) {
        this.#reportFractionUnseated(pattern.name.span);
        return { kind: "Error", span: pattern.span } as Resolved.Pattern;
      }
      return {
        kind: "Declared",
        components,
        name: "//",
        candidates: [this.#fraction.candidate],
        fraction: true,
        nameSpan: pattern.name.span,
        span: pattern.span,
      };
    }
    if (pattern.kind === "Declared") {
      const own = this.#ownPatterns.get(pattern.name.text);
      const namespaceCandidates: readonly Resolved.PatternCandidate[] = own !== undefined
        ? [{ ...own, source: own.emitted.includes(".") ? "alias" : "own" }]
        : this.#importedPatterns.get(pattern.name.text) ?? [];
      const candidates: readonly Resolved.PatternCandidate[] = own !== undefined
        ? namespaceCandidates
        : [
            ...namespaceCandidates,
            ...(this.#doorPatterns.get(pattern.name.text) ?? []).filter((door) =>
              !namespaceCandidates.some(({ identity }) => identity === door.identity)
            ),
          ];
      const later = this.#laterPatterns.get(pattern.name.text);
      if (own === undefined && later !== undefined) {
        this.#diagnostics.add({
          severity: "error",
          message: `pattern \`${pattern.name.text}\` is declared later; move its declaration above this use`,
          primary: pattern.name.span,
          labels: [{ span: later.span, message: "declared here" }],
        });
      }
      if (later === undefined && candidates.length === 0) {
        const message = contextualPatternSpacingMessage(pattern.name.text);
        if (message !== undefined) {
          this.#diagnostics.add({
            severity: "error",
            message,
            primary: pattern.name.span,
            supersedes: pattern.span,
          });
        }
      }
      return {
        kind: "Declared",
        components: pattern.components.map((component) =>
          this.#resolvePattern(component, scope, seen, binderClass, sharedBindings)
        ),
        name: pattern.name.text,
        candidates: later === undefined ? candidates : [],
        ...(later === undefined && namespaceCandidates.length === 0 ? { open: true as const } : {}),
        nameSpan: pattern.name.span,
        span: pattern.span,
      };
    }
    if (pattern.kind === "TermSpelling") return this.#termSpellingPattern(pattern);
    if (pattern.kind === "Or") {
      const namesByAlternative = pattern.alternatives.map((alternative) =>
        Parsed.patternNames(alternative)
      );
      const expected = new Set(namesByAlternative[0]?.map(({ text }) => text));
      for (const names of namesByAlternative.slice(1)) {
        const actual = new Set(names.map(({ text }) => text));
        for (const name of new Set([...expected, ...actual])) {
          if (expected.has(name) !== actual.has(name)) {
            this.#diagnostics.add({
              severity: "error",
              message: `\`${name}\` must be bound in every alternative of an or-pattern`,
              primary: pattern.span,
            });
          }
        }
      }

      const sourceNames = new Map<string, Parsed.Name>();
      // Each name's first occurrence in source, which the duplicate report
      // marks: `patternNames` lists a vector's rest after its elements.
      const earliest = new Map<string, Source.Span>();
      for (const name of namesByAlternative.flat()) {
        if (!sourceNames.has(name.text)) sourceNames.set(name.text, name);
        const known = earliest.get(name.text);
        if (known === undefined || name.span.start.offset < known.start.offset) {
          earliest.set(name.text, name.span);
        }
      }
      // The or-pattern binds each of its names once in the pattern around it, so
      // each name meets that pattern's duplicate check here, as a lone binder
      // would at the tail below: `(x, (A(x) | B(x)))`, `(A(x) | B(x)) as x` and
      // two sibling or-patterns are one name bound twice. The check comes before
      // the inherited-name skip, because a name an enclosing or-pattern shares
      // can still be bound twice within this alternative of it. A repeat is
      // settled by this report alone, never claimed again, but the alternatives
      // still get a binding so the rest of the pattern and the body resolve.
      // Each alternative then checks against a fresh map of its own: `A(x) |
      // B(x)` binds `x` once, in two universes (§2.1).
      const shared = new Map(sharedBindings);
      for (const [text, name] of sourceNames) {
        const duplicate = seen.get(text);
        if (duplicate !== undefined) {
          this.#reportBoundTwice(text, duplicate, earliest.get(text)!, scope);
          seen.set(text, { ...duplicate, span: orderedBySource(duplicate.span, earliest.get(text)!)[0] });
          if (!shared.has(text)) shared.set(text, this.#declare(name, declaredKind(binderClass)));
          continue;
        }
        if (!shared.has(text)) {
          const claimed = this.#claimBinder(name, scope, binderClass);
          const binding = this.#declare(name, declaredKind(binderClass));
          shared.set(text, binding);
          if (claimed) {
            scope.define(
              text,
              binding.symbol,
              binderClass === "sequential" ? this.#sequentialVisibleFrom : undefined,
            );
          }
        }
        // Recorded at this or-pattern's first occurrence, so a repeat's label
        // points into it rather than at an enclosing shared binding's spelling.
        seen.set(text, { ...shared.get(text)!, span: earliest.get(text)! });
      }
      return {
        kind: "Or",
        alternatives: pattern.alternatives.map((alternative) =>
          this.#resolvePattern(alternative, scope, new Map(), binderClass, shared)
        ),
        span: pattern.span,
      };
    }
    if (pattern.kind === "As") {
      const between = this.#text?.slice(pattern.pattern.span.end.offset, pattern.name.span.start.offset);
      // Only a clause whose text is exactly ` as x` is deleted; without the
      // source, or with a parenthesis in between, the binder is offered nothing.
      this.#asDrops.set(
        pattern.name.span.start.offset,
        between !== undefined && /^\s+as\s+$/u.test(between)
          ? { span: { ...pattern.name.span, start: pattern.pattern.span.end }, replacement: "" }
          : undefined,
      );
      const nested = this.#resolvePattern(
        pattern.pattern,
        scope,
        seen,
        binderClass,
        sharedBindings,
      );
      const binder = this.#resolvePattern(
        { kind: "Binding", name: pattern.name, span: pattern.name.span },
        scope,
        seen,
        binderClass,
        sharedBindings,
      );
      return {
        kind: "As",
        pattern: nested,
        binding: (binder as Resolved.BindingPattern).binding,
        span: pattern.span,
      };
    }
    if (pattern.kind === "Typed") {
      // Pattern Matching §2.9: the type is an ascription's, resolved on the
      // ordinary annotation path, so its names reach the occurrence index and
      // its variables are the enclosing declaration's, which the checker's
      // annotation scope reads (§2.9 "Type variables are the declaration's").
      return {
        kind: "Typed",
        pattern: this.#resolvePattern(pattern.pattern, scope, seen, binderClass, sharedBindings),
        annotation: this.#resolveTypeAnnotation(pattern.annotation),
        span: pattern.span,
      };
    }
    if (pattern.kind === "Constructor") {
      if (pattern.qualifier !== undefined) {
        // Modules §3.3's qualified constructor, in pattern position. It reads
        // the module directly and never the bare-name layer, so it is exactly
        // the escape hatch §5.4's constructor occlusion leans on: a module whose
        // own `union` took `Less` over still matches an `Ordering` by
        // `Prelude.Less`.
        const qualified = this.#qualifiedConstructor(pattern.qualifier, pattern.name);
        if (qualified === undefined) {
          const module = this.#namedModule(pattern.qualifier.text);
          const opaque = module === undefined
            ? undefined
            : this.#opaqueConstructorHome(module, pattern.name.text);
          if (opaque === undefined) return { kind: "Wildcard", span: pattern.span };
          return {
            kind: "Constructor",
            open: true,
            qualifications: [`${pattern.qualifier.text}.${pattern.name.text}`],
            text: pattern.name.text,
            tag: pattern.name.text,
            nameSpan: pattern.name.span,
            arguments: pattern.arguments.map((argument) =>
              this.#resolvePattern(argument, scope, seen, binderClass, sharedBindings)
            ),
            span: pattern.span,
          };
        }
        return {
          kind: "Constructor",
          symbol: qualified,
          text: pattern.name.text,
          tag: this.#symbol(qualified).name,
          // The constructor half only: a rename or a go-to-definition lands on
          // the name, the qualifier being the module's.
          nameSpan: pattern.name.span,
          arguments: pattern.arguments.map((argument) =>
            this.#resolvePattern(argument, scope, seen, binderClass, sharedBindings),
          ),
          span: pattern.span,
        };
      }
      // §5.4 reads pattern position and value position as **one scope**, so the
      // bare spelling goes through the same reserved lookup a value reference
      // does (#466). Below an occluding declaration that lands on the module's
      // own constructor; above it the prelude is invisible and
      // `#findLaterDeclaration` supplies §7.2's declared-later error in its
      // pattern wording — the shape a user-written union already draws there.
      //
      // Both constructor kinds answer here (#591). A nominal record's
      // eliminator is its constructor pattern (Pattern Matching §2.2, Modules
      // §4.2), and it is *name-carried*: the name has to be in scope by
      // ordinary lexical scoping or import, which is exactly what this lookup
      // asks and nothing more — the representation's own reach (§4.2, #587)
      // never puts a name here.
      const bound = this.#lookupTerm(pattern.name.text, scope);
      const kind = bound === undefined ? undefined : this.#symbol(bound).kind;
      const scoped = bound !== undefined &&
          (kind === "constructor" || kind === "record-constructor")
        ? bound
        : undefined;
      const later = bound === undefined
        ? this.#findLaterDeclaration(pattern.name.text)
        : undefined;
      // Modules §5.1 rule 3 (#763): the fallback answers here exactly as it
      // answers in an expression — §5.4 reads pattern and value position as one
      // scope — and it answers *after* scope and *before* the door, which is
      // the order Pattern Matching §2.2 states.
      // A pattern compiles to a tag test and needs no import, so the fallback's
      // emitted spelling is not read here — only the symbol it answers with.
      const symbol = scoped ?? (bound === undefined && later === undefined
        ? this.#companionConstructor(pattern.name.text)?.symbol
        : undefined);
      const arguments_ = (): readonly Resolved.Pattern[] =>
        pattern.arguments.map((argument) =>
          this.#resolvePattern(argument, scope, seen, binderClass, sharedBindings),
        );
      if (symbol === undefined) {
        if (bound !== undefined || later !== undefined) {
          this.#diagnostics.add(
            later === undefined
              ? {
                  severity: "error",
                  message: `unknown constructor \`${pattern.name.text}\``,
                  primary: pattern.name.span,
                }
              : {
                  severity: "error",
                  message: `\`${pattern.name.text}\` is declared later in this block; ` +
                    "declarations are read top-down — move " +
                    `${later.move ?? `the ${later.owner ?? "declaration"}'s declaration`} ` +
                    "above this use",
                  primary: pattern.name.span,
                  labels: [{ span: later.name.span, message: "declared here" }],
                },
          );
          return { kind: "Wildcard", span: pattern.span };
        }
        // **The door** (Pattern Matching §2.2, #763). Scope has nothing for the
        // spelling, so the head is left open and the checker resolves it
        // against the expected type — the scrutinee's at the top of a pattern,
        // the instantiated slot type beneath — which the resolver cannot see.
        // Nothing is refused here: a spelling no expected type holds is the
        // checker's closed-door report (§12), and §5.5's qualified-only prelude
        // constructors are exactly what the door reaches (`Less` bare over an
        // `Ordering`), so the bare-prelude refusal does not fire in pattern
        // position at all.
        //
        // The qualified spellings this module could write travel with the node,
        // because they are a property of *this* module's scope while the
        // checker's own spelling tables are keyed by symbol — which a head
        // nothing resolved has none of.
        const qualifications = this.#constructorQualifications(pattern.name.text);
        return {
          kind: "Constructor",
          open: true,
          text: pattern.name.text,
          tag: pattern.name.text,
          nameSpan: pattern.name.span,
          ...(qualifications.length === 0 ? {} : { qualifications }),
          arguments: arguments_(),
          span: pattern.span,
        };
      }
      return {
        kind: "Constructor",
        symbol,
        text: pattern.name.text,
        // The declaration's name, never the one written here: a constructor
        // reached through rule 3's fallback under an alias whose module
        // declared it otherwise would put a spelling in front of the reader
        // that no constructed value carries (#468).
        tag: this.#symbol(symbol).name,
        nameSpan: pattern.name.span,
        arguments: arguments_(),
        span: pattern.span,
      };
    }
    if (pattern.kind === "Tuple") {
      return {
        ...pattern,
        elements: pattern.elements.map((element) =>
          this.#resolvePattern(element, scope, seen, binderClass, sharedBindings),
        ),
      };
    }
    if (pattern.kind === "Vector") {
      const resolvedRest = pattern.rest === undefined
        ? undefined
        : {
            index: pattern.rest.index,
            span: pattern.rest.span,
            ...(pattern.rest.pattern === undefined
              ? {}
              : { pattern: this.#resolvePattern(pattern.rest.pattern, scope, seen, binderClass, sharedBindings) }),
          };
      return {
        kind: "Vector",
        elements: pattern.elements.map((element) =>
          this.#resolvePattern(element, scope, seen, binderClass, sharedBindings)
        ),
        ...(resolvedRest === undefined ? {} : { rest: resolvedRest }),
        span: pattern.span,
      };
    }
    if (pattern.kind === "Record") {
      const fieldNames = pattern.fields.map((field) => field.name.text);
      for (const field of pattern.fields) {
        if (fieldNames.indexOf(field.name.text) !== fieldNames.lastIndexOf(field.name.text)) {
          // A repeated field is its own refusal, and no edit to a binder
          // under it can lift that, so none is offered.
          for (const name of Parsed.patternNames(field.pattern)) {
            this.#undroppableBinders.add(name.span.start.offset);
          }
        } else if (
          field.pattern.kind === "Binding" &&
          field.pattern.name.span.start.offset === field.name.span.start.offset
        ) {
          this.#punnedBinders.add(field.name.span.start.offset);
        }
      }
      return {
        kind: "Record",
        fields: pattern.fields.map((field) => ({
          name: field.name.text,
          nameSpan: field.name.span,
          pattern: this.#resolvePattern(
            field.pattern,
            scope,
            seen,
            binderClass,
            sharedBindings,
          ),
          span: field.span,
        })),
        span: pattern.span,
      };
    }

    // Binding twice within one pattern is simultaneous duplication, not
    // shadowing (§5.1 rule 3): it is an error in every class, and it settles the
    // name before the class ever gets a say. An or-pattern's alternatives share
    // one binding per name (`sharedBindings`), already claimed above.
    const at = pattern.name.span.start.offset;
    const drop = this.#asDrops.has(at) ? this.#asDrops.get(at) : {
      span: pattern.name.span,
      replacement: this.#punnedBinders.has(at) ? `${pattern.name.text} = _` : "_",
    };
    if (sharedBindings === undefined && drop !== undefined && !this.#undroppableBinders.has(at)) {
      this.#binderDrops.set(at, drop);
    }
    const duplicate = seen.get(pattern.name.text);
    if (duplicate !== undefined) {
      this.#reportBoundTwice(pattern.name.text, duplicate, pattern.name.span, scope);
    }
    const claimed = duplicate === undefined && sharedBindings === undefined &&
      this.#claimBinder(pattern.name, scope, binderClass);

    const binding = sharedBindings?.get(pattern.name.text) ??
      this.#declare(pattern.name, declaredKind(binderClass));
    // Recorded at the earlier of this occurrence and the one it repeats, so a
    // third occurrence is labelled at the first and every repeat gets its own
    // caret. A repeat keeps the binding it repeats, the one the body reads, so
    // a third occurrence's edit asks about that binding's uses. A binding
    // shared by an or-pattern's alternatives carries its declaring
    // occurrence's span, so the occurrence's own is written here.
    seen.set(
      pattern.name.text,
      duplicate === undefined
        ? { ...binding, span: pattern.name.span }
        : { ...duplicate, span: orderedBySource(duplicate.span, pattern.name.span)[0] },
    );
    if (claimed) {
      scope.define(
        pattern.name.text,
        binding.symbol,
        binderClass === "sequential" ? this.#sequentialVisibleFrom : undefined,
      );
    }
    return { kind: "Binding", binding, span: pattern.span };
  }

  /**
   * Reports one name bound twice in one pattern (Pattern Matching §2.1, §12).
   * The pair is ordered by source position, not by which occurrence resolved
   * second: a vector's rest resolves before its elements, so in `[x, ...x]` the
   * rest is the one met first. The caret marks the later occurrence and the
   * label the earlier, as "duplicate parameter" does.
   */
  #reportBoundTwice(text: string, met: Resolved.Binding, repeat: Source.Span, scope: Scope): void {
    const [first, second] = orderedBySource(met.span, repeat);
    const report: Diagnostics.Diagnostic = {
      severity: "error",
      message: `\`${text}\` is bound twice in this pattern; rename one occurrence`,
      primary: second,
      labels: [{ span: first, message: "first binding is here" }],
    };
    // The report is its own tag, so the edit can be added in place later.
    this.#diagnostics.add(report, report);
    // Only the later occurrence is ever dropped, and only outside an
    // or-pattern, whose alternatives must keep binding the same names (§2.6).
    // The body reads `met`'s binding, the one claimed first.
    const edit = this.#binderDrops.get(second.start.offset);
    if (edit !== undefined) this.#unusedRepeats.push({ report, scope, symbol: met.symbol, edit });
  }

  /**
   * Settles one pattern binder against the names already in scope, per its
   * Statements §5 class, and reports the conflict if it has one. Answers whether
   * the binder may go on to own its name in `scope`; a rejected binder leaves the
   * existing meaning in place, so the names after it still resolve to what they
   * did before the error.
   */
  #claimBinder(name: Parsed.Name, scope: Scope, binderClass: BinderClass): boolean {
    // Rule 2: a head binder may shadow anything, and it owns its scope outright.
    if (binderClass === "head") return true;

    // A pattern parameter is a head binder too, but it shares the lambda's scope
    // with the parameters beside it, so a name already bound *there* is a second
    // parameter of that name — duplication (rule 3), not shadowing. Everything
    // further out it may shadow, exactly as a plain parameter does.
    if (binderClass === "parameter") {
      const sibling = scope.lookupLocal(name.text);
      if (sibling === undefined) return true;
      // Order the pair by source position, not by which one resolved second.
      // Every plain parameter binds before any pattern parameter is resolved, so
      // a pattern binder is always the later claimant even when it was written
      // first — reporting in claim order would label the *second* `p` of
      // `f({p}, p)` as the first one. Two plain parameters have never had that
      // problem, and this keeps the whole family reading the same way: the
      // primary marks the repeat, the label marks what it repeats.
      const [first, second] = orderedBySource(this.#symbol(sibling).bindingSpan, name.span);
      this.#diagnostics.add({
        severity: "error",
        message: `duplicate parameter \`${name.text}\``,
        primary: second,
        labels: [{ span: first, message: "first parameter is here" }],
      });
      return false;
    }

    // Rule 1, layered by Modules §5.4: a binder in the module's own scope may
    // occlude a prelude name on the same scope-identity test `let`, `fun`, and
    // constraint members use; in an inner layer it may shadow the prelude and
    // nothing else, which is `#lookupTerm`'s reservation — every layer the
    // module wrote stays under the full ban, so the lookup still walks out
    // through all of them. Every name a `let` pattern binds arrives here, so the
    // grant reaches `let {show, hash} = record` by construction.
    const existing = scope === this.#moduleScope
      ? scope.lookupLocal(name.text)
      : this.#lookupTerm(name.text, scope);
    // A pending-name collision is reported but still claims: there is no
    // meaning worth preserving over it, and defining the refused binder keeps
    // later references from cascading into a self-reference diagnostic.
    if (this.#reportPendingRebinding(name, existing, scope)) return true;
    if (existing === undefined) return true;
    this.#reportRebinding(name, existing);
    return false;
  }

  /**
   * Refuses a bare reference that landed on the prelude layer for a name two or
   * more visible members export, reporting every qualified home.
   *
   * The test is on the *layer the name resolved in*, not on the symbol: a
   * prelude term and an explicit import of it are one `SymbolId`, and an
   * explicit import is a module-level binding (Modules §5.4). So is a local
   * declaration of the name. Both occlude the prelude layer whole, collided or
   * not, and both are rewrites this diagnostic does not need to name — the
   * reference in front of the reader is bare, and the local, obvious fix for a
   * bare reference is to qualify it.
   *
   * The refusal reaches the bare spelling and nothing else. `Seq.empty` never
   * comes through here (the `Access` case resolves a qualifier against
   * `#namedModule`), and neither does `values.length()`: dispatch is
   * type-directed (Method Syntax §1) and reads `#preludeTermsByName`, which holds
   * every member's term precisely so an occluded one stays reachable. Dot call is
   * the mitigation this ruling leans on, so it must not be collateral.
   */
  /**
   * Refuses a bare reference to a prelude name **outside the bare set**, naming
   * the routes that do reach it (Modules §5.5, §10's three rows; #742).
   *
   * The name resolved to nothing, because §5.5 seeds nothing in the term
   * namespace by default — so without this the reader would get `unknown name
   * \`map\`` for an operation the prelude exports four times over, or the bare
   * `unknown constructor \`Null\`` the boundary unions used to draw. One message
   * shape serves all three channels; only the routes differ.
   *
   * Answers whether it reported, so the caller can poison the expression the way
   * an unknown name does — one diagnostic for the program, not a cascade.
   *
   * Read only where the ordinary lookup has already failed *and* no later
   * declaration explains it. A module that declares the spelling owns it, above
   * the declaration as below (§5.4's reservation), and the declared-later error
   * is the truer sentence there.
   */
  #refusedBarePrelude(name: Parsed.Name): boolean {
    const routes = this.#qualifiedOnlyPreludeNames.get(name.text);
    if (routes === undefined || routes.length === 0) return false;
    this.#diagnostics.add({
      severity: "error",
      message: refusedBarePreludeMessage(name.text, routes, this.#writtenArguments(name)),
      primary: name.span,
    });
    return true;
  }

  /**
   * The source text of each argument of the call this name is the callee of, or
   * `undefined` where it is not a callee — Modules §5.5's "the program's own
   * words".
   *
   * Read from the module's text by span, because that is the only rendering that
   * cannot invent a spelling: a pretty-printer over the parsed argument would
   * normalize whitespace, quoting and parentheses, and a rewrite the reader
   * cannot find in their own line is worse than no rewrite. Answers `undefined`
   * when the caller supplied no text (a bare `resolve` in a test), which degrades
   * to the non-call form rather than to a wrong one.
   */
  #writtenArguments(name: Parsed.Name): WrittenArguments | undefined {
    const call = this.#calleeOf;
    const text = this.#text;
    if (
      call === undefined || text === undefined ||
      call.callee.kind !== "Name" || call.callee.name !== name
    ) {
      return undefined;
    }
    // A **pipe stage** is not a call the message can rebuild. `xs |> map(f)`
    // writes `map(f)`, whose one written argument is the *transform*, not the
    // receiver — rendering it as a call turned `map(f)` into `f.map()`, which
    // names the wrong value in the wrong seat. The stage's real first argument
    // is the pipe's left operand, which is not this node's to read, so the
    // message drops to the non-call shape: the routes, named, with no arguments
    // — which is what a bare stage (`xs |> length`) already draws.
    if (this.#pipeStage === call) return undefined;
    const texts = call.arguments.map((argument) =>
      text.slice(argument.span.start.offset, argument.span.end.offset)
    );
    // An argument spanning lines would put a newline inside a diagnostic, and a
    // rewrite the reader has to reflow is not one. The routes are still named.
    if (texts.some((argument) => argument.includes("\n"))) return undefined;
    const first = call.arguments[0];
    return {
      texts,
      receiver: first === undefined || structuralReceiver(first)
        ? undefined
        : dispatchesAsWritten(first)
        ? texts[0]
        : `(${texts[0]})`,
      vectorLiteral: first !== undefined && vectorLiteralReceiver(first),
    };
  }

  #refusedAmbiguousPrelude(name: Parsed.Name, scope: Scope): boolean {
    if (scope.lookupOwner(name.text) !== this.#preludeScope) return false;
    const homes = this.#preludeHomesByName.get(name.text) ?? [];
    if (homes.length < 2) return false;
    this.#diagnostics.add({
      severity: "error",
      message: `the prelude name \`${name.text}\` is ambiguous: exported by ` +
        `${conjoin(homes.map((home) => `\`${home}\``), "and")}; write ` +
        `${conjoin(homes.map((home) => `\`${home}.${name.text}\``), "or")}`,
      primary: name.span,
    });
    return true;
  }

  /**
   * The signpost standing where the host console operation used to be (#417),
   * answering with the refused callee so its caller can rebuild the call.
   *
   * `console.log(...)` is not an operation of this language: there is no ambient
   * `console`, and the debugging probe a writer reaching for it wants is
   * `Debug.log` (Effects §6.2). The shape check that once admitted the form is
   * kept only to say so, because the sentences it decays to — an unknown name,
   * and a member access on it — name neither the mistake nor the replacement.
   *
   * Saying so is the whole of the difference. The caller keeps the *shape* the
   * ordinary recovery would have built, resolved arguments and all, so
   * `console.log(x, nmae)` reports the typo exactly as `console.warn(x, nmae)`
   * does and the editor's queries still reach into the argument list. Arguments
   * are resolved and retained, never resolved and dropped: a dropped reference
   * would leave its prelude term in the used set with nothing referring to it.
   *
   * A `console` in scope takes the call back: the receiver is that binding, the
   * access means whatever the binding means, and no report is owed.
   *
   * The rewrite is offered for a single argument and no other arity. This pass
   * sees no types, and `log` takes one rendered `String` — so one argument is
   * the shape a mechanical rewrite can produce honestly, and a wrongly-typed one
   * meets `log`'s parameter at the checker, which is a better place to arrive
   * than nowhere. Several arguments or none have no such rewrite: the
   * interpolation is the writer's move.
   */
  #refusedHostConsoleLog(
    expression: Parsed.CallExpr,
    scope: Scope,
  ): Parsed.AccessExpr | undefined {
    const callee = expression.callee;
    if (
      callee.kind !== "Access" ||
      callee.receiver.kind !== "Name" ||
      callee.receiver.name.text !== "console" ||
      callee.field.text !== "log" ||
      scope.lookup("console") !== undefined
    ) {
      return undefined;
    }
    this.#diagnostics.add({
      severity: "error",
      message: "`console.log` is not a Hexagon operation; the debugging probe " +
        "is `Debug.log`",
      primary: callee.span,
      ...(expression.arguments.length === 1
        ? {
          fixes: [{
            message: "write `Debug.log`",
            edits: [{ span: callee.span, replacement: "Debug.log" }],
          }],
        }
        : {}),
    });
    return callee;
  }

  /**
   * Modules §5.1 rule 1, at **every seat the alias reaches** — term, type,
   * constraint, and pattern (#829, James's Ruling A).
   *
   * `Name.` resolves in the module-alias namespace first, and where nothing
   * there answers the reader is owed the same sentence wherever they wrote it.
   * Before this the type seat drew ``unknown module alias `Geometry` `` and the
   * term seat drew ``unknown name `Geometry` `` — true of the term namespace,
   * and silent about the module the writer meant, which is the whole content of
   * the mistake. One rule, one report, three tests in this order:
   *
   * 1. **The module's own default alias.** A module does not qualify through
   *    itself (§3.1), so this is tested ahead of everything below: `Point.make`
   *    inside `module Point` must not draw the type-not-module report — the
   *    companion idiom puts a same-spelled type in scope in exactly that module
   *    — and must never offer `import Point`, which §8.1 refuses as the
   *    one-node cycle. The repair is the qualifier dropped.
   * 2. **A type of the spelling in scope**, whose home is another module: the
   *    type-not-module branch (`#typeIsNotAModule`), which names the home and
   *    carries the import. A type this module declares **itself** keeps that
   *    branch's own fact — "`Point` is a type, not a module" — and takes test
   *    1's repair and condition rather than an import of the module into
   *    itself. §10 writes the two rows separately for exactly that: the reader
   *    wrote a type's name, and the sentence that says so is the one they can
   *    act on.
   * 3. **Otherwise** the plain report, whose repair clause is settled by asking
   *    where `import Name` would resolve.
   *
   * Answers `true` having reported, so every caller has nothing to add.
   */
  #unboundModuleAlias(seat: AliasSeat): boolean {
    const name = seat.qualifier.text;
    if (seat.qualifier.startClass !== "upper") return false;
    if (name === this.#ownDefaultAlias) {
      this.#reportSelfQualification(seat, "a module does not qualify through itself");
      return true;
    }
    if (this.#typeIsNotAModule(seat)) return true;
    this.#reportUnboundAlias(seat);
    return true;
  }

  /**
   * Rule 1's first test: "a module does not qualify through itself; write
   * `make(1.0, 0.0)`".
   *
   * The repair is **carried only where the bare spelling means what the
   * qualified one meant** — where it resolves, at this use and in this seat's
   * namespace, to the module's own binding, with no head binder eclipsing it
   * (Statements §5). Where a parameter, a match binder or a loop variable holds
   * the spelling the sentence stands alone: dropping the qualifier there would
   * silently name the binder, and a repair that changes what a program means is
   * worse than no repair. It never drops to a prelude name either, for the same
   * reason one namespace up.
   *
   * **The fact is the caller's, the repair is this seat's.** §10 spends two
   * rows on the pair on purpose: the module's own default alias says "a module
   * does not qualify through itself", and a *type* of the reporting module's
   * own keeps the type branch's own fact — "`Point` is a type, not a module" —
   * because that is what the reader wrote and what the module holds. Only the
   * repair and its condition are shared, so only they live here (§5.1 rule 1:
   * "The type branch below takes the same repair under the same condition, and
   * keeps its own fact").
   */
  #reportSelfQualification(seat: AliasSeat, fact: string): void {
    // A keyword-named binding's bare spelling is the keyword (Lexer §4.4), so no
    // rewrite drops to it; the sentence names the one route, in §10's words.
    if (hardKeywordSpellings.has(seat.bare) && this.#bareNamesOwnBinding(seat)) {
      this.#diagnostics.add({
        severity: "error",
        message: `${fact}; \`${seat.bare}\` is reserved; a declaration named \`${seat.bare}\` ` +
          "is reached only through a dot, from an importer or on its home type",
        primary: seat.qualifier.span,
      });
      return;
    }
    const rewrite = this.#selfQualifiedRewrite(seat);
    this.#diagnostics.add({
      severity: "error",
      message: rewrite === undefined ? fact : `${fact}; write \`${rewrite}\``,
      primary: seat.qualifier.span,
      ...(rewrite === undefined ? {} : {
        fixes: [dropQualifierFix({
          fileId: seat.qualifier.span.fileId,
          start: seat.qualifier.span.start,
          end: seat.bareSpan.start,
        })],
      }),
    });
  }

  /**
   * The use with its qualifier dropped, as the message quotes it — or
   * `undefined` where the bare spelling does not name the module's own binding
   * at this use, which is the seat's whole test.
   *
   * A call carries **its own written arguments** (§5.5's "the message invents
   * no identifier the program does not contain"), read from the module's text
   * by span so that nothing is normalized into a line the reader cannot find.
   */
  #selfQualifiedRewrite(seat: AliasSeat): string | undefined {
    if (!this.#bareNamesOwnBinding(seat)) return undefined;
    const call = seat.call;
    const text = this.#text;
    if (call === undefined || text === undefined) return seat.bare;
    const written = call.arguments.map((argument) =>
      text.slice(argument.span.start.offset, argument.span.end.offset)
    );
    // An argument spanning lines would put a newline inside a diagnostic, and a
    // rewrite the reader has to reflow is not one.
    if (written.some((argument) => argument.includes("\n"))) return seat.bare;
    return `${seat.bare}(${written.join(", ")})`;
  }

  /** Whether the bare spelling, read at this use, names this module's own binding. */
  #bareNamesOwnBinding(seat: AliasSeat): boolean {
    if (seat.kind === "type") return this.#ownTypeNames.has(seat.bare);
    const own = this.#moduleScope?.lookupLocal(seat.bare);
    if (own === undefined) return false;
    // The head binder test, and the prelude one with it: `lookup` answers with
    // whatever is nearest at this use, so it differs from the module's own
    // binding exactly where something eclipses it.
    return seat.scope !== undefined && seat.scope.lookup(seat.bare) === own;
  }

  /**
   * Rule 1's plain report: ``no module alias `Rat`; `import Rat` ``.
   *
   * The repair clause is settled by §2.3's own tests, in order — where `import
   * Rat` would resolve (the resolving package's own module first, then the one
   * visible package bearing the name) the import is named and the applied edit
   * carried; where it would be contested every full spelling is named and no
   * edit is offered, because the compiler cannot choose; where it would resolve
   * to nothing the same report stands without its repair clause, no module
   * invented.
   */
  #reportUnboundAlias(seat: AliasSeat): void {
    const spelling = seat.qualifier.text;
    const repair = this.#importRepair?.(spelling);
    const stem = `no module alias \`${spelling}\``;
    if (repair === undefined) {
      this.#diagnostics.add({ severity: "error", message: stem, primary: seat.qualifier.span });
      return;
    }
    if (repair.kind === "Contested") {
      // Packages §3.3: two visible packages provide the name, and a report that
      // picked one would be the rank the spec refuses to make.
      this.#diagnostics.add({
        severity: "error",
        message: `${stem}; ${
          conjoin(repair.fullNames.map((name) => `\`import ${name}\``), "or")
        }`,
        primary: seat.qualifier.span,
      });
      return;
    }
    const line = moduleImportLine(repair.fullName, spelling, this.#packageName);
    const insert =
      this.#repairs?.headRewrites(spelling, seat.qualifier.span.start.offset) === true
        ? undefined
        : this.#importInsertion(line, seat.qualifier.span, spelling);
    this.#diagnostics.add({
      severity: "error",
      message: `${stem}; \`${line}\``,
      primary: seat.qualifier.span,
      ...(insert === undefined ? {} : { fixes: [insert] }),
    });
  }

  /**
   * Modules §5.1 rule 1's own sentence, at the one seat that owes it (#577).
   *
   * `Name.` resolves in the module-alias namespace first; where nothing there
   * answers and the *type* namespace holds the spelling, the refusal says which
   * namespace the name actually lives in and names the two routes that reach
   * what the writer wanted. Without it the receiver decays to a bare
   * `unknown name` — true of the term namespace, and silent about the type
   * standing one namespace over, which is the whole content of the mistake.
   *
   * **A type of the spelling is enough**, whether or not a term of it also
   * resolves. The #577 ruling's v1 scope read the term namespace first, and a
   * record — which declares a type *and* a constructor of one spelling — never
   * reached this branch at all: `Point.make(…)` in §13(o)'s own specimen decayed
   * to a field access on the constructor and the writer was handed `type
   * mismatch: expected (…) -> Point, found {make: a, …}`, a sentence about the
   * recovery and not about the mistake. What survives of the carve is the case
   * rule 1 says nothing about — a term of the spelling naming no type, whose
   * `.field` is an ordinary access and whose inverted mismatch is #642's — and
   * that test lives at the call site, which is where the term namespace is.
   *
   * The order refusal is read ahead of both, for the reason it is read first in
   * `#resolveName`: "declared later" is the truer sentence where it applies, and
   * this one would be a false classification of a name that resolves fine one
   * line down.
   *
   * `#typeNamespaceHolds` says what "a type of the spelling" reads.
   */
  #typeIsNotAModule(seat: AliasSeat): boolean {
    const name = seat.qualifier.text;
    if (!this.#typeNamespaceHolds(name)) return false;
    // Modules §5.1/§10, as #829 respelled them: "*the type's home named*". The
    // checker knows the home wherever the type reached this module through a
    // module alias, which is the shape the row is written for.
    const home = this.#typeHomeModule(name);
    // §5.1 rule 1's carve, where the type's home is **this** module: the repair
    // the branch below would name is `import Geometry` written inside `module
    // Geometry`, which §8.1 refuses as the one-node cycle. So the branch keeps
    // its **own fact** — the reader wrote a type's name and the module holds
    // one — and takes the own-alias row's repair and condition instead of an
    // import (§10's two rows, written separately for exactly this distinction).
    //
    // Both halves are asked, and the second is not redundant: a `type Shape =
    // S.Shape` is *declared* here and homed abroad — the alias is this module's
    // own declaration, and the type it names is somebody else's — so the row
    // below still names `S`'s module, which is the one an import would reach.
    if (home === undefined && this.#ownTypeNames.has(name)) {
      this.#reportSelfQualification(seat, `\`${name}\` is a type, not a module`);
      return true;
    }
    // §5.1's applied-edit obligation, at the tier that owes it (#829, James's
    // ruling on this PR's N1): where the home **is** reached the compiler wrote
    // the line into the message, so it writes it into an edit too, and the
    // workspace tier — which exists to answer *which module* — adds nothing.
    // Where no home is reached the message names none either, and the offer
    // stays the workspace's: only an inventory can say what exports the
    // spelling (§10's repair-family row).
    const line = home === undefined
      ? undefined
      : moduleImportLine(home, name, this.#packageName);
    const insert = line === undefined
      ? undefined
      : this.#importInsertion(line, seat.qualifier.span, name);
    this.#diagnostics.add({
      severity: "error",
      message: line === undefined
        ? `\`${name}\` is a type, not a module; import its home module ` +
          "to qualify through it"
        : `\`${name}\` is a type, not a module; \`${line}\` and qualify through it`,
      primary: seat.qualifier.span,
      importModuleRepair: { name, namespace: "type", ...(insert === undefined ? {} : { applied: true }) },
      ...(insert === undefined ? {} : { fixes: [insert] }),
    });
    return true;
  }

  /**
   * Whether the **type namespace** holds `name`, read through the same four
   * maps every annotation reads (`#resolveTypeAnnotation`) — so an imported
   * type, a prelude type, an alias and an extern type all count. The message's
   * repair is the same for each, and "a type exists" is exactly what rule 1's
   * second test conditions on.
   *
   * Rule 1's own "uppercase immediately followed by `.`" is asked separately
   * rather than inferred from those maps: a `type foo` in an `extern` block is
   * refused for its lowercase alias and still registered, and a second sentence
   * classifying it would be a report about the compiler's recovery rather than
   * the source.
   */
  #typeNamespaceHolds(name: string): boolean {
    return this.#unionNames.has(name) || this.#recordNames.has(name) ||
      this.#typeAliases.has(name) || this.#externTypeNames.has(name);
  }

  /**
   * Whether rule 1's **first two tests** answer for `name` — the reporting
   * module's own default alias, or a type of the spelling in scope.
   *
   * The term seat asks it before consulting the term namespace, because a
   * record's declaration puts a type and a constructor of one spelling in play
   * and rule 1 reads the module-alias namespace first at both (§5.1 rule 1;
   * §13(o)'s `Point.make(…)` inside `module Geometry`).
   */
  #ownAliasOrType(name: string): boolean {
    return name === this.#ownDefaultAlias || this.#typeNamespaceHolds(name);
  }

  /**
   * `Module.typeSpellings`: rule 1's type branch, written down for the pass
   * that reports the **constraint** seats.
   *
   * The three questions are the three this file already asks at its own seats —
   * `#typeNamespaceHolds`, `#ownTypeNames`, `#typeHomeModule` — so the channel
   * is those three read once each per spelling rather than a second reading of
   * the four maps. The checker cannot ask them itself: they are this pass's,
   * and this pass has returned by the time a binder's obligation is checked.
   *
   * Built at the end and equal to what any seat saw during resolution: the four
   * maps are complete before a body is walked (`#predeclareTypes` runs first,
   * and the import and prelude layers are seeded before it), so no seat can
   * have been reported against a smaller namespace than this one.
   */
  #typeSpellingChannel(): ReadonlyMap<string, Resolved.TypeSpelling> {
    const spellings = new Map<string, Resolved.TypeSpelling>();
    const names = [
      ...this.#unionNames.keys(),
      ...this.#recordNames.keys(),
      ...this.#typeAliases.keys(),
      ...this.#externTypeNames.keys(),
    ];
    for (const name of names) {
      if (spellings.has(name)) continue;
      const home = this.#typeHomeModule(name);
      spellings.set(name, {
        own: this.#ownTypeNames.has(name),
        ...(home === undefined ? {} : { home }),
      });
    }
    return spellings;
  }

  /**
   * `Module.nominalSpellings`: the barest spelling of each nominal type that
   * resolves to it here, read off the tables `#resolveTypeAnnotation` reads,
   * in its order — so a spelling offered is one the next compile resolves to
   * the same declaration.
   *
   * Bare first: a bare name answers with the module's own declaration, else
   * with the companion fallback's (§5.1 rule 2), else with the prelude's
   * (§5.4). Then qualified, through the first module alias of each spelling —
   * an import's before the prelude companion of the same name, which it
   * shadows — so a prelude type a local declaration occludes is still reached
   * as `Dec.Dec`. Built at the end, when every table is complete.
   */
  #nominalSpellingChannel(): Resolved.NominalSpellings {
    const claimed = new Set<string>();
    const records = new Map<Resolved.RecordId, string>();
    const unions = new Map<Resolved.UnionId, string>();
    const names = new Set([
      ...this.#unionNames.keys(),
      ...this.#recordNames.keys(),
      ...this.#typeAliases.keys(),
      ...this.#externTypeNames.keys(),
      ...this.#moduleAliases.keys(),
    ]);
    for (const name of names) {
      const answer = this.#bareTypeAnswer(name);
      if (answer === undefined) continue;
      claimed.add(name);
      if (answer.record !== undefined && !records.has(answer.record)) records.set(answer.record, name);
      if (answer.union !== undefined && !unions.has(answer.union)) unions.set(answer.union, name);
    }
    for (const alias of new Set([...this.#moduleAliases.keys(), ...this.#preludeModuleAliases.keys()])) {
      const reached = this.#namedModule(alias)!;
      for (const [name, record] of reached.records) {
        if (!records.has(record.id)) records.set(record.id, `${alias}.${name}`);
      }
      for (const [name, union] of reached.unions) {
        if (!unions.has(union.id)) unions.set(union.id, `${alias}.${name}`);
      }
    }
    return { claimed, records, unions };
  }

  /**
   * What a bare, unapplied type spelling answers with here, in
   * `#resolveTypeAnnotation`'s order — the module's own layer, the companion
   * fallback, then the tables the prelude shares — or `undefined` where no
   * declaration answers it, and a compiler-owned name, if it is one, keeps it.
   * An empty answer is a declaration with no nominal of its own: an alias or an
   * extern type, which takes the spelling and gives no record or union one.
   */
  #bareTypeAnswer(
    name: string,
  ): { readonly record?: Resolved.RecordId; readonly union?: Resolved.UnionId } | undefined {
    // An implied type of the module's own constraint skips the companion
    // fallback, as the module's own layer; outside its constraint it is
    // refused only once the tables and the compiler's own names have declined.
    if (!this.#ownTypeNames.has(name) && !this.#impliedTypeOwners.has(name)) {
      const aliased = this.#moduleAliases.get(name);
      const union = aliased?.unions.get(name);
      if (union !== undefined) return { union: union.id };
      const record = aliased?.records.get(name);
      if (record !== undefined) return { record: record.id };
      if (aliased?.aliases.has(name) === true || aliased?.externTypes.has(name) === true) return {};
    }
    if (this.#typeAliases.has(name) || this.#externTypeNames.has(name)) return {};
    const union = this.#unionNames.get(name);
    if (union !== undefined) return { union };
    const record = this.#recordNames.get(name);
    if (record !== undefined) return { record };
    return undefined;
  }

  /**
   * The applied edit one repair-family refusal carries — `ImportRepairs.fix`,
   * which is where the placement and the one-edit-per-module cache live, shared
   * with the checker so the constraint seats draw the identical edit.
   */
  #importInsertion(
    line: string,
    use: Source.Span,
    spelling: string,
  ): Diagnostics.Fix | undefined {
    return this.#repairs?.fix(spelling, line, use.start.offset);
  }

  /**
   * The **home module** of a type reached bare here, by full name, or
   * `undefined` where this module declares it itself.
   *
   * The one shape that carries a home across the border since #829: a type
   * alias whose expansion is qualified through a module alias — `type Meters =
   * P.Meters` — where the qualifier names an import this module wrote, and the
   * import that would let `Meters.zero` resolve is that same module realiased.
   * Everything else a bare type spelling can be is this module's own
   * declaration, or the prelude's under a module alias that already resolves.
   *
   * Read off the **written** annotation, which is where a qualifier survives:
   * a resolved annotation names declarations, not the alias the author reached
   * them through, and that alias is exactly what the repair has to spell.
   */
  #typeHomeModule(name: string): string | undefined {
    const annotation = this.#writtenTypeAliases.get(name)?.annotation;
    const qualifier =
      annotation?.kind === "NamedType" || annotation?.kind === "AppliedType"
        ? annotation.qualifier?.text
        : undefined;
    return qualifier === undefined ? undefined : this.#moduleAliasModules.get(qualifier)?.name;
  }

  /**
   * `top // bottom` (Operators §6.4): the prelude `Rat`'s `create` applied to
   * the two sides, named by identity and never by spelling, so a module that
   * declares a `Rat` of its own still writes the prelude's fraction. The node
   * stays a construction, marked, for the checker's reports; `fractionCreate`
   * is the function it calls, imported as any prelude companion's call is.
   */
  #resolveFraction(expression: Parsed.PatternConstructionExpr, scope: Scope): Resolved.Expr {
    const components = expression.components.map((component) => this.#resolveExpr(component, scope));
    if (this.#fraction === undefined) {
      this.#reportFractionUnseated(expression.name.span);
      return { kind: "ErrorExpr", span: expression.span };
    }
    const create = this.#fraction.create;
    if (this.#preludeTerms.has(create.id)) this.#usedPreludeSymbols.add(create.id);
    return {
      kind: "PatternConstruction",
      components,
      name: "//",
      candidates: [this.#fraction.candidate],
      fraction: true,
      fractionCreate: create.id,
      nameSpan: expression.name.span,
      span: expression.span,
    };
  }

  /**
   * `//` written where the prelude's `Rat` is not seated (Operators §6.4): a
   * prelude module seated before it, `Rat.hex`, or a compile with no prelude.
   */
  #reportFractionUnseated(span: Source.Span): void {
    this.#diagnostics.add({
      severity: "error",
      message: "`//` writes the prelude's `Rat`, which is not seated here; build the fraction with `create`",
      primary: span,
    });
  }

  /**
   * Exceptions §8.2, §8.3: a body form is the `try` it is, its catch-all over
   * the body. `attempt body` is `try Ok(body) catch e => Err(e)`, and `assume
   * body` is `try body catch e => throw(AssumptionFault(e))`. The words it
   * adds are the prelude's, whatever this module calls them, and span nothing
   * a hover or a rename can land on.
   */
  #resolveBodyForm(expression: Parsed.BodyFormExpr, scope: Scope): Resolved.Expr {
    const keyword = expression.keyword;
    const unwritten = { ...keyword, end: keyword.start };
    const caught: Parsed.Name = { text: "__caught", startClass: "non-upper", span: unwritten };
    const resolved = this.#resolveExpr({
      kind: "Try",
      body: expression.body,
      arms: [{
        pattern: { kind: "Binding", name: caught, span: unwritten },
        body: { kind: "Name", name: caught, span: unwritten },
        span: unwritten,
      }],
      span: expression.span,
    }, scope);
    if (resolved.kind !== "Try") return resolved;
    const arm = resolved.arms[0]!;
    const prelude = (name: string): Resolved.Expr => {
      const symbol = this.#preludeScope.lookupLocal(name) ?? scope.lookup(name);
      if (symbol === undefined) return { kind: "ErrorExpr", span: unwritten };
      if (this.#preludeTerms.has(symbol)) this.#usedPreludeSymbols.add(symbol);
      return { kind: "Name", symbol, text: name, span: unwritten };
    };
    const attempt = expression.kind === "Attempt";
    // The calls the form adds stand for the whole form, so a type the form's
    // value does not fit is reported there.
    const whole = expression.span;
    return {
      ...resolved,
      body: attempt
        ? { kind: "Call", callee: prelude("Ok"), arguments: [resolved.body], span: whole }
        : resolved.body,
      arms: [{
        ...arm,
        body: attempt
          ? { kind: "Call", callee: prelude("Err"), arguments: [arm.body], span: whole }
          : {
            kind: "Throw",
            exception: { kind: "Call", callee: prelude("AssumptionFault"), arguments: [arm.body], span: whole },
            callee: unwritten,
            span: whole,
          },
      }],
      form: attempt ? "attempt" : "assume",
      keyword,
    };
  }

  /**
   * Exceptions §8.7: `assert c` is `if c then () else throw(AssertionFault(report))`,
   * the fault the prelude's whatever this module calls it, and the report the
   * condition's text, `, at `, and the keyword's place, counted from 1. The
   * words the form adds span nothing a hover or a rename can land on.
   *
   * A condition that is wholly a tuple, `assert(c, message)`, is refused at
   * the tuple in place of the type mismatch it would meet, with the rewrite
   * that keeps its first element.
   */
  #resolveAssert(expression: Parsed.AssertExpr, scope: Scope): Resolved.Expr {
    const keyword = expression.keyword;
    const unwritten = { ...keyword, end: keyword.start };
    // The whole condition: through parentheses, and a block that holds it alone.
    let written = expression.condition;
    for (;;) {
      if (written.kind === "Group") written = written.expression;
      else if (written.kind === "Block" && written.items.length === 1 && written.items[0]!.kind === "ExprItem") {
        written = written.items[0]!.expression;
      } else break;
    }
    if (written.kind !== "Tuple") written = expression.condition;
    let condition: Resolved.Expr;
    if (written.kind === "Tuple" && written.elements.length > 1) {
      const kept = this.#text?.slice(written.elements[0]!.span.start.offset, written.elements[0]!.span.end.offset);
      this.#diagnostics.add({
        severity: "error",
        message: "`assert` takes a condition and no message; a failure shows the condition's text and place",
        primary: written.span,
        ...(kept === undefined ? {} : {
          fixes: [{
            message: `keep the condition: \`assert ${kept}\``,
            edits: [{ span: { ...expression.condition.span, start: keyword.end }, replacement: ` ${kept}` }],
          }],
        }),
      });
      // The elements are still resolved, so the names in them are read.
      for (const element of written.elements) this.#resolveExpr(element, scope);
      condition = { kind: "ErrorExpr", span: written.span };
    } else {
      condition = this.#resolveExpr(written, scope);
    }
    const symbol = this.#preludeScope.lookupLocal("AssertionFault") ?? scope.lookup("AssertionFault");
    if (symbol !== undefined && this.#preludeTerms.has(symbol)) this.#usedPreludeSymbols.add(symbol);
    const fault: Resolved.Expr = symbol === undefined
      ? { kind: "ErrorExpr", span: unwritten }
      : { kind: "Name", symbol, text: "AssertionFault", span: unwritten };
    const { line, column } = keyword.start;
    const report = `${expression.text}, at ${this.#place ?? this.#path ?? ""}:${line + 1}:${column + 1}`;
    // The branches the form adds stand for the whole form, so a type the
    // form's `Unit` does not fit is reported there.
    const whole = expression.span;
    return {
      kind: "If",
      condition,
      consequence: { kind: "Unit", span: whole },
      alternative: {
        kind: "Throw",
        exception: {
          kind: "Call",
          callee: fault,
          arguments: [{ kind: "String", parts: [{ kind: "Text", value: report, span: unwritten }], span: unwritten }],
          span: whole,
        },
        callee: unwritten,
        span: whole,
      },
      span: whole,
    };
  }

  #resolveName(expression: Parsed.NameExpr, scope: Scope): Resolved.Expr {
    // `throw` named as a value, without its argument list (Exceptions §3): it
    // has no argument to read, so it is the function that throws what it is
    // handed, of a kind the text does not show, `(Exn) ->^ a`.
    // It is read as the function its written face would be, `(thrown) =>
    // throw^(thrown)` ascribed `(Exn) ->^ _`, so a use meets it as a value
    // whose type the text writes, never as a lambda an annotation lands on.
    if (expression.name.text === "throw" && scope.lookup("throw") === undefined) {
      const span = expression.span;
      const unwritten = { ...span, end: span.start };
      const thrown: Parsed.Name = { text: "__thrown", startClass: "non-upper", span: unwritten };
      return this.#resolveExpr({
        kind: "Ascription",
        expression: {
          kind: "Lambda",
          parameters: [{ name: thrown, span: unwritten }],
          body: {
            kind: "Call",
            callee: expression,
            arguments: [{ kind: "Name", name: thrown, span: unwritten }],
            mark: "caret",
            markSpan: span,
            span,
          },
          span,
        },
        // Written by no one, so it spans nothing a hover or a rename can land on.
        annotation: {
          kind: "Function",
          parameters: [{ kind: "NamedType", name: { text: "Exn", startClass: "upper", span: unwritten }, span: unwritten }],
          result: { kind: "Hole", constraints: [], span: unwritten },
          effect: "caret",
          span: unwritten,
        },
        span,
      }, scope);
    }
    const symbol = this.#lookupTerm(expression.name.text, scope);
    if (symbol !== undefined) {
      // Before anything is made of the symbol: a refused reference names no
      // term, so it must not join the used-prelude set the synthesized import is
      // built from, and `ErrorExpr` poisons the checker's view of it the way an
      // unknown name does — one diagnostic for the program, not a cascade.
      if (this.#refusedAmbiguousPrelude(expression.name, scope)) {
        return { kind: "ErrorExpr", span: expression.span };
      }
      const owner = this.#varOwners.get(symbol);
      if (owner !== undefined && owner < this.#lambdaDepth) {
        this.#diagnostics.add({
          severity: "error",
          message: `\`${expression.name.text}\` is a \`var\` and cannot be used inside a lambda; copy it to a \`let\` first`,
          primary: expression.span,
          labels: [{ span: this.#symbol(symbol).bindingSpan, message: "mutable binding declared here" }],
        });
      }
      if (this.#preludeTerms.has(symbol)) this.#usedPreludeSymbols.add(symbol);
      return {
        kind: "Name",
        symbol,
        text: expression.name.text,
        span: expression.span,
      };
    }

    const pending = this.#findPending(expression.name.text);
    if (pending !== undefined) {
      this.#diagnostics.add({
        severity: "error",
        // Constraints §8's row: a door is read at its own line, and its body
        // reaches its own binding no more than a member reaches its own name
        // (§4.8); `fun` is no door's spelling, so the advice is the function.
        message: pending.door === true
          ? "a `widens` door cannot call itself — let a function recurse by itself, and call it from the door"
          : pending.kind === "let"
          ? `\`${expression.name.text}\` is not in scope in its own \`let\` definition; \`let\` is non-recursive — use \`fun\``
          : `\`${expression.name.text}\` is not in scope in its own \`var\` definition; initialize it from an earlier binding`,
        primary: expression.span,
        labels: [{ span: pending.name.span, message: "binding declared here" }],
      });
      return { kind: "ErrorExpr", span: expression.span };
    }

    const later = this.#findLaterDeclaration(expression.name.text);
    // Modules §5.1 rule 3 (#763): the term namespace had nothing, so the
    // companion fallback gets its turn — before the refusals, and after every
    // reading that could have answered.
    if (later === undefined) {
      const companion = this.#companionConstructor(expression.name.text);
      if (companion !== undefined) {
        return {
          kind: "Name",
          symbol: companion.symbol,
          // Written bare, emitted through the alias: see
          // `#companionConstructor`. In the emitted module the bare spelling
          // *is* the namespace binding, and every diagnostic still quotes the
          // word the reader wrote.
          text: expression.name.text,
          ...(companion.local === expression.name.text
            ? {}
            : { emitted: companion.local }),
          span: expression.span,
        };
      }
    }
    // Rule 3 declining on **opacity** (§5.1 rule 3, #768's rider). The fallback
    // reads the module's *exported* constructor, so an opaque type's is out of
    // reach abroad exactly as its qualified spelling is — and it declines with
    // the same report the qualified spelling draws, §10's opaque-construction
    // row. `unknown name` was false twice over: the alias is bound, and it
    // names the type's home, so the reader is owed the rule rather than the
    // mechanism that noticed it.
    if (later === undefined && this.#reportOpaqueConstruction(expression.name)) {
      return { kind: "ErrorExpr", span: expression.span };
    }
    // Rule 3 above its own import line. The fallback declined because the alias
    // is bound but not *reached* (`#companionConstructor`'s guard), and this is
    // the caller that guard names: Modules §3 makes a term-position use above
    // its import "the declared-later error with the import-shaped fixit, `move
    // the import above this use`, exactly as a use of any term binding above
    // its declaration", and the qualified route already reads that way.
    if (later === undefined && this.#reportUnreachedCompanion(expression.name)) {
      return { kind: "ErrorExpr", span: expression.span };
    }
    // Rule 3's occlusion keys on the type (#1075): an import exporting a type
    // of its alias's spelling has taken the spelling from the prelude, so a
    // transparent union with no constructor of that spelling names its own
    // constructors, and §5.5's refusal below — which would name the prelude's —
    // does not run.
    const occluded = later === undefined &&
      this.#occludingImport(expression.name.text) !== undefined;
    if (occluded && this.#reportOccludedConstruction(expression.name)) {
      return { kind: "ErrorExpr", span: expression.span };
    }
    // §5.5's refusal is read *after* the declared-later one and before the
    // unknown name: a module that declares the spelling lower down means its
    // own, and §5.4's reservation has already made the prelude invisible there.
    if (later === undefined && !occluded && this.#refusedBarePrelude(expression.name)) {
      return { kind: "ErrorExpr", span: expression.span };
    }
    // Modules §10's row: a constructor a visible alias's module exports but
    // whose spelling the alias itself does not carry — `Circle(1.0)` under
    // `import Shape`. Expression position has no door (§9.13),
    // so the qualified spelling is the whole repair, written in the program's
    // own words: one exporter names it, several name each, none falls through
    // to the plain unknown-name report.
    const qualifications = later === undefined
      ? this.#constructorQualifications(expression.name.text)
      : [];
    if (qualifications.length > 0) {
      this.#diagnostics.add({
        severity: "error",
        message: bareConstructorMessage(
          expression.name.text,
          qualifications,
          this.#writtenArguments(expression.name),
        ),
        primary: expression.span,
      });
      return { kind: "ErrorExpr", span: expression.span };
    }
    this.#diagnostics.add(
      later === undefined
        ? {
            severity: "error",
            message: `unknown name \`${expression.name.text}\``,
            primary: expression.span,
          }
        : {
            severity: "error",
            message: `\`${expression.name.text}\` is declared later in this block; ` +
              (later.split
                ? "only members of one `fun` block recurse together; wrap both " +
                  "definitions as its members"
                : "declarations are read top-down — move " +
                  `${later.move ?? "its declaration"} above this use`),
            primary: expression.span,
            labels: [{ span: later.name.span, message: "declared here" }],
          },
    );

    return { kind: "ErrorExpr", span: expression.span };
  }

  /**
   * The declaration of `name` further down an enclosing block, if there is one.
   *
   * *(#700.)* `split` marks the case §7.3 owns rather than §7.2: both sides are
   * `fun`s of the same enclosing block, so they are two `fun` **blocks** and the
   * repair is the mechanical wrap — adjacency is no longer load-bearing, and
   * moving a declaration between them can no longer change what they mean.
   */
  #findLaterDeclaration(
    name: string,
  ): (LaterDeclaration & { readonly split: boolean }) | undefined {
    for (let index = this.#blockDeclarations.length - 1; index >= 0; index -= 1) {
      const frame = this.#blockDeclarations[index];
      const declaration = frame?.later.get(name);
      if (frame === undefined || declaration === undefined) continue;
      return {
        ...declaration,
        split: declaration.fun &&
          this.#currentFunctions.some((symbol) => frame.funSymbols.has(symbol)),
      };
    }
    return undefined;
  }

  #resolveLambda(
    expression: Parsed.LambdaExpr,
    scope: Scope,
    impliedContext?: { readonly owner: string; readonly names: ReadonlySet<string> },
  ): Resolved.LambdaExpr {
    this.#lambdaDepth += 1;
    const lambdaScope = this.#openScope(scope, expression.span);
    const parameters = expression.parameters.map((parameter) => {
      const existing = lambdaScope.lookupLocal(parameter.name.text);
      const binding = this.#declare(parameter.name, "parameter");

      if (existing === undefined) {
        lambdaScope.define(parameter.name.text, binding.symbol);
      } else {
        const previous = this.#symbol(existing);
        this.#diagnostics.add({
          severity: "error",
          message: `duplicate parameter \`${parameter.name.text}\``,
          primary: parameter.name.span,
          labels: [
            { span: previous.bindingSpan, message: "first parameter is here" },
          ],
        });
      }

      const annotation = parameter.annotation === undefined
        ? undefined
        : this.#resolveTypeAnnotation(parameter.annotation, new Set(), impliedContext);
      return {
        ...binding,
        ...(annotation === undefined ? {} : { annotation }),
      };
    });

    // A pattern parameter's binders are head binders whichever spelling
    // introduced them (Pattern Matching §6.5), so they bind here — in the
    // lambda's own scope, beside the plain parameters and under the same rules —
    // rather than in the body, where the surrounding `let`'s sequential class
    // would be the only one on offer (Statements §5.2's pre-desugar warning).
    // The equivalent `let` still opens the body, and is checked, typed, and
    // emitted as a written one: only the classification happens up here.
    const destructurings = (expression.destructurings ?? []).map(
      (destructuring): Resolved.LetPatternItem => {
        const value = this.#resolveExpr(
          { kind: "Name", name: destructuring.name, span: destructuring.span },
          lambdaScope,
        );
        return {
          kind: "LetPattern",
          exported: false,
          pattern: this.#resolvePattern(
            destructuring.pattern,
            lambdaScope,
            new Map(),
            "parameter",
          ),
          value,
          // The seat, carried for one diagnostic's sake (Pattern Matching §6.5):
          // downstream this is a `let` in every other respect.
          parameter: true,
          span: destructuring.span,
        };
      },
    );

    const resolved: Resolved.LambdaExpr = {
      kind: "Lambda",
      parameters,
      ...(expression.typeParameters === undefined
        ? {}
        : {
            typeParameters: expression.typeParameters.map((parameter) => ({
              name: parameter.name.text,
              constraints: parameter.constraints.map(({ text }) => text),
              constraintQualifiers: parameter.constraints.map(
                ({ qualification }) => qualification,
              ),
              span: parameter.span,
            })),
          }),
      ...(expression.returnAnnotation === undefined
        ? {}
        : { returnAnnotation: this.#resolveTypeAnnotation(expression.returnAnnotation, new Set(), impliedContext) }),
      body: openedWith(destructurings, this.#resolveExpr(expression.body, lambdaScope)),
      span: expression.span,
    };
    this.#lambdaDepth -= 1;
    return resolved;
  }

  #resolveTypeAnnotation(
    annotation: Parsed.TypeAnnotation,
    typeParameters = new Set<string>(),
    impliedContext?: { readonly owner: string; readonly names: ReadonlySet<string> },
    substitutions: ReadonlyMap<string, Resolved.TypeAnnotation> = new Map(),
  ): Resolved.TypeAnnotation {
    if (annotation.kind === "Function") {
      return {
        kind: "Function",
        parameters: annotation.parameters.map((parameter) =>
          this.#resolveTypeAnnotation(parameter, typeParameters, impliedContext, substitutions)
        ),
        result: this.#resolveTypeAnnotation(
          annotation.result,
          typeParameters,
          impliedContext,
          substitutions,
        ),
        ...(annotation.effect === undefined ? {} : { effect: annotation.effect }),
        ...(annotation.arrowSpan === undefined ? {} : { arrowSpan: annotation.arrowSpan }),
        span: annotation.span,
      };
    }
    if (annotation.kind === "Tuple") {
      return {
        kind: "Tuple",
        elements: annotation.elements.map((element) =>
          this.#resolveTypeAnnotation(element, typeParameters, impliedContext, substitutions),
        ),
        span: annotation.span,
      };
    }
    if (annotation.kind === "Record") {
      return {
        kind: "Record",
        fields: annotation.fields.map((field) => ({
          name: field.name.text,
          annotation: this.#resolveTypeAnnotation(field.annotation, typeParameters, impliedContext, substitutions),
          span: field.span,
        })),
        open: annotation.open,
        // Inside an alias body a named tail is refused (#1406) and read as the
        // bare `...` its rewrite writes: kept, it would join the using
        // signature's tail of that name, a cascade of the one refusal.
        ...(annotation.tail === undefined || this.#resolvingAliases.length > 0
          ? {}
          : { tail: annotation.tail.text }),
        span: annotation.span,
      };
    }
    if (annotation.kind === "Hole") {
      // Minted per *written* `_`, which is the only place a hole enters the
      // resolved tree: every later copy is made by substitution, which spreads
      // the node and so carries this id — and its seeded constraints — with it.
      return {
        kind: "Hole",
        id: this.#nextHole++,
        constraints: annotation.constraints.map(({ text }) => text),
        constraintQualifiers: annotation.constraints.map(
          ({ qualification }) => qualification,
        ),
        span: annotation.span,
      };
    }
    if (annotation.kind === "TypeVariable") {
      const replacement = substitutions.get(annotation.name.text);
      if (replacement !== undefined) return withTypeSpan(markWrittenRows(replacement), annotation.span);
      return {
        kind: "TypeVariable",
        name: annotation.name.text,
        span: annotation.span,
      };
    }
    const name = annotation.kind === "AppliedType"
      ? annotation.constructor.text
      : annotation.name.text;
    if (annotation.qualifier !== undefined) {
      const imported = this.#namedModule(annotation.qualifier.text);
      if (imported === undefined) {
        // §5.1 rule 1, in type position — the seat §13(o)'s golden is written
        // at, and since #829's Ruling A the same report the other three draw.
        this.#unboundModuleAlias({
          kind: "type",
          qualifier: annotation.qualifier,
          bare: name,
          bareSpan: annotation.kind === "AppliedType"
            ? annotation.constructor.span
            : annotation.name.span,
        });
        return { kind: "ErrorType", span: annotation.span };
      }
      const arguments_ = annotation.kind === "AppliedType"
        ? annotation.arguments.map((argument) => this.#resolveTypeAnnotation(argument, typeParameters, impliedContext, substitutions))
        : [];
      // FFI Part 7 §2.4 rung 3 reads the *occurrence*, so the alias this seat
      // was written through rides the resolved node from here (`TypeQualifier`).
      // Only a **source-written** import alias qualifies: `#namedModule` also
      // answers for a prelude companion (§6.4's qualified home), which carries no
      // import line at all and whose identity reaches rung 4 instead.
      const qualifier = this.#qualifierOf(annotation.qualifier.text, name);
      const union = imported.unions.get(name);
      if (union !== undefined) {
        return this.#resolvedNominalType(
          "union", union, name, arguments_, annotation.span, qualifier,
        );
      }
      const record = imported.records.get(name);
      if (record !== undefined) {
        return this.#resolvedNominalType(
          "record", record, name, arguments_, annotation.span, qualifier,
        );
      }
      const alias = imported.aliases.get(name);
      // A type alias has no identity of its own — a face carries its expansion
      // (FFI Part 7 §1) — so the qualifier stops here rather than being pushed
      // onto the nominals the expansion mentions. Those carry whatever their
      // *writer* wrote, which is the whole of the travelling-spelling rule.
      if (alias !== undefined) return this.#instantiateResolvedAlias(alias, arguments_, annotation.span);
      const externType = imported.externTypes.get(name);
      if (externType !== undefined) {
        const kind = this.#publicKindType(
          externType.externType, name, arguments_, annotation.span, qualifier,
        );
        if (kind !== undefined) return kind;
        if (arguments_.length > 0) {
          this.#diagnostics.add({
            severity: "error",
            message: `extern type \`${name}\` is monomorphic and takes no type arguments`,
            primary: annotation.span,
          });
        }
        return {
          kind: "ExternType",
          externType: externType.externType,
          name: `${annotation.qualifier.text}.${name}`,
          // A confined type is never exported (§3.3), and a public one answered
          // above as its kind, so an extern type reached here is a foreign one
          // and monomorphic.
          arguments: [],
          ...(qualifier === undefined ? {} : { qualifier }),
          span: annotation.span,
        };
      }
      this.#diagnostics.add({
        severity: "error",
        message: `module \`${annotation.qualifier.text}\` does not export type \`${name}\``,
        primary: annotation.span,
      });
      return { kind: "ErrorType", span: annotation.span };
    }
    if (impliedContext?.names.has(name)) {
      if (annotation.kind === "AppliedType") {
        this.#diagnostics.add({
          severity: "error",
          message: `\`${name}\` is an implied type of \`${impliedContext.owner}\` and cannot be applied in v1`,
          primary: annotation.span,
        });
        return { kind: "ErrorType", span: annotation.span };
      }
      return {
        kind: "ImpliedType",
        constraint: impliedContext.owner,
        name,
        span: annotation.span,
      };
    }
    // Modules §5.1 rule 2's **companion fallback** (#531), at its seat since
    // #1075: directly after the module's **own** type namespace, and ahead of
    // everything else a bare spelling can reach — the prelude's types (seeded
    // into the tables below, beside the module's own), the compiler-owned
    // kinds and primitives, and the boundary types last of all. So a bare
    // `Name` means what `Name.x` means, and a type the prelude adds later
    // cannot capture a program's same-named import (§5.4). An implied type of
    // one of the module's own constraints is the module's own layer too, and
    // keeps its refusal below.
    if (!this.#ownTypeNames.has(name) && !this.#impliedTypeOwners.has(name)) {
      const companion = this.#companionType(
        name, annotation, typeParameters, impliedContext, substitutions,
      );
      if (companion !== undefined) return companion;
    }
    const alias = this.#typeAliases.get(name);
    if (alias !== undefined) {
      const arguments_ = annotation.kind === "AppliedType"
        ? annotation.arguments.map((argument) => this.#resolveTypeAnnotation(argument, typeParameters, impliedContext, substitutions))
        : [];
      return isResolvedTypeAlias(alias)
        ? this.#instantiateResolvedAlias(alias, arguments_, annotation.span)
        : this.#resolveAlias(name, arguments_, annotation.span, typeParameters, substitutions);
    }
    const externType = this.#externTypeNames.get(name);
    if (externType !== undefined && publicTypeKind(Number(externType)) !== undefined) {
      const arguments_ = annotation.kind === "AppliedType"
        ? annotation.arguments.map((argument) =>
          this.#resolveTypeAnnotation(argument, typeParameters, impliedContext, substitutions)
        )
        : [];
      return this.#publicKindType(externType, name, arguments_, annotation.span)!;
    }
    if (externType !== undefined) {
      // *(#927.)* A **parameterized** intrinsic `type` row takes its arguments
      // like any other nominal; a foreign extern type has no arity entry and
      // keeps FFI Part 4 §12.4's monomorphism refusal.
      const externArity = this.#externTypeArities.get(name);
      if (this.#arityRefusedExternTypes.has(name)) {
        const written = annotation.kind === "AppliedType"
          ? annotation.arguments.map((argument) =>
            this.#resolveTypeAnnotation(argument, typeParameters, impliedContext, substitutions)
          )
          : [];
        return { kind: "ExternType", externType, name, arguments: written, span: annotation.span };
      }
      if (externArity === undefined) {
        if (annotation.kind === "AppliedType") {
          this.#diagnostics.add({
            severity: "error",
            message: `extern type \`${name}\` is monomorphic and takes no type arguments`,
            primary: annotation.span,
          });
        }
        return { kind: "ExternType", externType, name, arguments: [], span: annotation.span };
      }
      const externArguments = annotation.kind === "AppliedType"
        ? annotation.arguments.map((argument) =>
          this.#resolveTypeAnnotation(argument, typeParameters, impliedContext, substitutions)
        )
        : [];
      if (externArguments.length !== externArity) {
        this.#diagnostics.add({
          severity: "error",
          message: `type \`${name}\` expects ${externArity} argument${externArity === 1 ? "" : "s"}, but ${externArguments.length} were provided`,
          primary: annotation.span,
        });
      }
      return {
        kind: "ExternType",
        externType,
        name,
        arguments: externArguments,
        span: annotation.span,
      };
    }
    const union = this.#unionNames.get(name);
    if (union !== undefined) {
      const arguments_ = annotation.kind === "AppliedType"
        ? annotation.arguments.map((argument) =>
          this.#resolveTypeAnnotation(argument, typeParameters, impliedContext, substitutions)
        )
        : [];
      const expected = this.#unionArities.get(name) ?? 0;
      if (arguments_.length !== expected) {
        this.#diagnostics.add({
          severity: "error",
          message: `type \`${name}\` expects ${expected} argument${expected === 1 ? "" : "s"}, but ${arguments_.length} were provided`,
          primary: annotation.span,
        });
      }
      return {
        kind: "Union",
        union,
        name,
        arguments: arguments_,
        span: annotation.span,
      };
    }
    // Declarations outrank the compiler's own type machinery (Modules §5.5): the
    // record table is consulted here, alongside the alias/extern/union tables
    // above, so the intrinsic branch below is reached only when no declaration
    // claims the name. Records were once tested *after* the intrinsics while
    // unions were tested before them; that asymmetry was the resolution-order
    // defect (defect log entry 6), not a rule.
    const declaredRecord = this.#recordNames.get(name);
    if (declaredRecord !== undefined) {
      const arguments_ = annotation.kind === "AppliedType"
        ? annotation.arguments.map((argument) =>
          this.#resolveTypeAnnotation(argument, typeParameters, impliedContext, substitutions)
        )
        : [];
      const expected = this.#recordArities.get(name) ?? 0;
      if (arguments_.length !== expected) {
        this.#diagnostics.add({
          severity: "error",
          message: `type \`${name}\` expects ${expected} argument${expected === 1 ? "" : "s"}, but ${arguments_.length} were provided`,
          primary: annotation.span,
        });
      }
      return { kind: "RecordDeclaration", record: declaredRecord, name, arguments: arguments_, span: annotation.span };
    }
    if (annotation.kind === "AppliedType") {
      // Everything from here down is the compiler's own: rule 2's companion
      // fallback has already had its turn (above the tables), so a module
      // imported under any of these spellings and exporting a same-spelled type
      // means the user's type, and §5.5 gives the compiler no claim that
      // outranks one.
      if (this.#runtime && name === "Node") {
        // `Node(a)` is spellable only inside a runtime module; elsewhere it falls
        // through to the unknown-generic-type path, keeping the intrinsic hidden.
        if (annotation.arguments.length !== 1) {
          this.#diagnostics.add({
            severity: "error",
            message: `type \`Node\` expects 1 argument, but ${annotation.arguments.length} were provided`,
            primary: annotation.span,
          });
        }
        const element = annotation.arguments[0] === undefined
          ? { kind: "ErrorType" as const, span: annotation.span }
          : this.#resolveTypeAnnotation(annotation.arguments[0], typeParameters, impliedContext, substitutions);
        return { kind: "Node", element, span: annotation.span };
      }
      // `Seq` is gone from this list: it is a prelude *declaration* now (Loops
      // §6.6), reached through the record table above — and so are `Vector`,
      // `Map`, and `Set` (#1071), whose companions declare them by public door
      // rows the prelude seeds like any declared type, and the captured
      // `Array`, `JsMap`, and `JsSet` (#1076) the same way. The names left are
      // the boundary types that no `.hex` module declares (Modules §5.5).
      if (name === "Nullable") {
        if (annotation.arguments.length !== 1) {
          this.#diagnostics.add({
            severity: "error",
            message: `type \`${name}\` expects 1 argument, but ${annotation.arguments.length} were provided`,
            primary: annotation.span,
          });
        }
        const argument = annotation.arguments[0] === undefined
          ? { kind: "ErrorType" as const, span: annotation.span }
          : this.#resolveTypeAnnotation(annotation.arguments[0], typeParameters, impliedContext, substitutions);
        // Written as spelled. The nullish-absorption collapse (FFI Part 11 §8;
        // Part 2 §2.1) is the checker's one seat — `Checker#prune` — because
        // the equation has to hold of a type however it arrives, and an
        // annotation is only one of the ways.
        return { kind: "Nullable", value: argument, span: annotation.span };
      }
      // `JsValue` takes no parameters (FFI Part 11 §2), so an applied spelling
      // gets the boundary family's arity diagnostic rather than the
      // unknown-generic-type refusal, and resolves to the type anyway — the
      // author plainly meant it.
      if (name === "JsValue") {
        this.#diagnostics.add({
          severity: "error",
          message: `type \`JsValue\` expects 0 arguments, but ${annotation.arguments.length} were provided`,
          primary: annotation.span,
        });
        return { kind: "JsValue", span: annotation.span };
      }
      this.#diagnostics.add({
        severity: "error",
        message: `unknown generic type \`${name}\``,
        primary: annotation.span,
      });
      return { kind: "ErrorType", span: annotation.span };
    }
    if (isPrimitiveName(annotation.name.text)) {
      return {
        kind: "Primitive",
        name: annotation.name.text,
        span: annotation.span,
      };
    }

    const owners = this.#impliedTypeOwners.get(name);
    if (owners !== undefined) {
      const ownerNames = [...owners].sort();
      const ownership = ownerNames.length === 1
        ? `of \`${ownerNames[0]}\``
        : `declared by ${ownerNames.map((owner) => `\`${owner}\``).join(" and ")}`;
      this.#diagnostics.add({
        severity: "error",
        message: `\`${name}\` is an implied type ${ownership} and cannot appear in type expressions`,
        primary: annotation.span,
      });
      return { kind: "ErrorType", span: annotation.span };
    }
    // `JsValue` (FFI Part 11 §2) is a compiler-owned boundary type and the only
    // nullary one, so it answers exactly where `Array` and `Nullable` do in the
    // applied path: **last**, after every declaration and after rule 2's
    // companion fallback (Modules §5.1 rule 2, §5.5). The compiler holds no
    // resolution claim that outranks a user's own `JsValue`.
    if (name === "JsValue") return { kind: "JsValue", span: annotation.span };
    // The fallback declined above — the alias exports no type of its own
    // spelling — so the refusal stands, naming the repairs the exported inventory actually
    // offers (Modules §10's row).
    const aliased = this.#moduleAliases.get(name);
    if (aliased !== undefined) {
      this.#diagnostics.add({
        severity: "error",
        message: this.#aliasIsNotATypeMessage(name, aliased),
        primary: annotation.span,
      });
      return { kind: "ErrorType", span: annotation.span };
    }
    // The parser's own placeholder stands down *(#867)*: a header whose result
    // type could not be parsed was reported at the arrow seat, and "unknown
    // type `Invalid`" would blame a spelling no writer wrote.
    if (annotation.kind === "NamedType" && annotation.synthesized === true) {
      return { kind: "ErrorType", span: annotation.span };
    }
    this.#diagnostics.add({
      severity: "error",
      message: `unknown type \`${name}\``,
      primary: annotation.span,
    });
    return { kind: "ErrorType", span: annotation.span };
  }

  /**
   * The two conversion bindings a literal `extern enum` introduces beside itself
   * (Foreign Enums §5.2): `fromJsT : JsValue -> Option(T)` and
   * `toJsT : T -> JsValue`.
   *
   * They are declared here exactly as a module-level `let` is — the same
   * `#declare`, the same `scope.define`, the same `#reportRebinding` on a
   * contest — because that is what they are. §5.2 refuses a silent suffix, and
   * this is how the refusal is got: the second declaration of the spelling finds
   * the first through the ordinary lookup and reports it, whichever of the two
   * origins was written and whichever was generated.
   *
   * The signatures are built rather than parsed, because no source text writes
   * them. `Option` is reached through the prelude's own identity, not through
   * whatever a module may have named `Option` (Modules §5.5); a compilation with
   * no prelude at all has no `Option` to name and generates nothing, which is
   * exactly the compilation that could not have used the bindings either.
   */
  #enumConversions(
    item: Parsed.UnionItem,
    union: Resolved.UnionId,
    scope: Scope,
  ): Resolved.EnumConversions | undefined {
    const option = this.#preludeUnions.get("Option");
    if (option === undefined) return undefined;
    const span = item.name.span;
    const subject: Resolved.TypeAnnotation = {
      kind: "Union",
      union,
      name: item.name.text,
      arguments: [],
      span,
    };
    const jsValue: Resolved.TypeAnnotation = { kind: "JsValue", span };
    const [fromJsName, toJsName] = enumConversionNames(item.name);
    const declare = (name: Parsed.Name): Resolved.Binding => {
      const existing = scope === this.#moduleScope
        ? scope.lookupLocal(name.text)
        : this.#lookupTerm(name.text, scope);
      if (existing !== undefined) {
        this.#reportRebinding(name, existing, false, item.name.text);
      }
      // `generated`: the binding has no spelling of its own, so it must not
      // claim a *definition* at the type name's span it borrows
      // (`Resolved.Symbol.generated`), and it carries the declaration it was
      // derived from so a report or a refusal can name that declaration.
      const binding = this.#declare(name, "let", false, item.name.text);
      if (existing === undefined) {
        scope.define(name.text, binding.symbol, item.span.end.offset);
      }
      return binding;
    };
    return {
      fromJs: declare(fromJsName),
      toJs: declare(toJsName),
      fromJsAnnotation: {
        kind: "Function",
        parameters: [jsValue],
        result: {
          kind: "Union",
          union: option,
          name: "Option",
          arguments: [subject],
          span,
        },
        span,
      },
      toJsAnnotation: {
        kind: "Function",
        parameters: [subject],
        result: jsValue,
        span,
      },
    };
  }

  #declare(
    name: Parsed.Name,
    kind: Resolved.SymbolKind,
    widens = false,
    generated?: string,
  ): Resolved.Binding {
    const symbol = this.#dataIds?.symbols.get(name.span.start.offset) ??
      Resolved.symbolId(this.#nextSymbol++);
    this.#symbols.set(symbol, {
      id: symbol,
      name: name.text,
      kind,
      bindingSpan: name.span,
      ...(widens ? { widens: true as const } : {}),
      ...(generated === undefined ? {} : { generated }),
    });
    return { symbol, name: name.text, span: name.span };
  }

  /**
   * A use of an alias the item pass has not reached yet: its body read here,
   * in place. The body names what it names where the alias is written, the
   * module's types: an implied type's name means the implied type only inside
   * its constraint and that constraint's honors (Collections Part 2 §6), and
   * an alias's body is in neither. So the alias is the same type at every
   * mention (Declarations Preamble §5.1.1), above that constraint or below it
   * (§7.2; #1505). Its arguments, written at the use, keep the use's reading.
   */
  #resolveAlias(
    name: string,
    arguments_: readonly Resolved.TypeAnnotation[],
    span: Source.Span,
    outerParameters = new Set<string>(),
    outerSubstitutions: ReadonlyMap<string, Resolved.TypeAnnotation> = new Map(),
  ): Resolved.TypeAnnotation {
    const alias = this.#typeAliases.get(name);
    if (alias === undefined || isResolvedTypeAlias(alias)) return { kind: "ErrorType", span };
    if (this.#resolvingAliases.includes(name)) {
      const cycle = [...this.#resolvingAliases.slice(this.#resolvingAliases.indexOf(name)), name];
      this.#diagnostics.add({
        severity: "error",
        message: `recursive type alias cycle: ${cycle.map((part) => `\`${part}\``).join(" -> ")}`,
        primary: span,
      });
      return { kind: "ErrorType", span };
    }
    if (arguments_.length !== alias.parameters.length) {
      this.#diagnostics.add({
        severity: "error",
        message: `type alias \`${name}\` expects ${alias.parameters.length} argument${alias.parameters.length === 1 ? "" : "s"}, but ${arguments_.length} were provided`,
        primary: span,
      });
    }
    const replacements = new Map(outerSubstitutions);
    alias.parameters.forEach((parameter, index) => {
      replacements.set(parameter.text, arguments_[index] ?? { kind: "ErrorType", span });
    });
    this.#resolvingAliases.push(name);
    const result = this.#resolveTypeAnnotation(
      alias.annotation,
      new Set([...outerParameters, ...alias.parameters.map(({ text }) => text)]),
      undefined,
      replacements,
    );
    this.#resolvingAliases.pop();
    return markOpenRowsThroughAlias(withTypeSpan(result, span), name);
  }

  /**
   * Effects §4.4's report, for every `>->` written in an alias body.
   *
   * Every occurrence is reported, not just the first: they are independent
   * mistakes and a writer fixing one arrow should not have to recompile to
   * discover the next.
   */
  #refuseLinkedArrows(annotation: Parsed.TypeAnnotation): boolean {
    let found = false;
    const walk = (node: unknown): void => {
      if (node === null || typeof node !== "object") return;
      if (Array.isArray(node)) {
        for (const child of node) walk(child);
        return;
      }
      const record = node as {
        kind?: unknown;
        effect?: unknown;
        arrowSpan?: Source.Span;
      };
      if (record.kind === "Function" && typeof record.effect === "string" && isFollowing(record.effect)) {
        found = true;
        const arrowSpan = record.arrowSpan;
        if (arrowSpan !== undefined) {
          // The arrow reads as its constant (Effects §4.4): each colour it
          // passes through or names after its second `>`.
          const marks = constantMarks(record.effect);
          const fix = markedArrow(marks.world, marks.fail);
          this.#diagnostics.add({
            severity: "error",
            message:
              `\`${writtenArrowText(record.effect)}\` means only as effectful as what it is handed, and nothing is ` +
              `handed here — an alias is a type fragment, not a signature; write \`${fix}\` for a function that ` +
              `${marks.world ? "is impure" : "is pure"} and ${marks.fail ? "may fail" : "cannot fail"}, or \`->\` ` +
              "for one that is pure and cannot fail",
            primary: arrowSpan,
            fixes: [{
              message: `write \`${fix}\``,
              edits: [{ span: arrowSpan, replacement: fix }],
            }],
          });
        }
      }
      for (const [key, child] of Object.entries(record)) {
        if (key === "span" || key === "arrowSpan") continue;
        walk(child);
      }
    };
    walk(annotation);
    return found;
  }

  /**
   * A declaration's parameters are the only type variables scoped over its
   * right-hand side (Declarations Preamble §3, #1288). A variable the head does
   * not bind is free at every use, so the declaration would say "any type" and
   * be believed: `union V = V((b) -> Int)` hands an `Int` function a `String`.
   *
   * Read from the text as written, before any alias is inlined: an alias's own
   * body is the alias's report, and a variable written as an alias's argument
   * (`V(F(b))`) is this declaration's.
   */
  #refuseUnboundTypeVariables(
    form: "type" | "record" | "union",
    item: Parsed.TypeAliasItem | Parsed.UnionItem | Parsed.RecordItem,
    annotations: readonly Parsed.TypeAnnotation[],
  ): void {
    const bound = new Set(item.parameters.map(({ text }) => text));
    const unbound = new Map<string, Source.Span>();
    for (const annotation of annotations) {
      for (const variable of parsedAnnotationTypeVariableNodes(annotation)) {
        if (!bound.has(variable.name.text) && !unbound.has(variable.name.text)) {
          unbound.set(variable.name.text, variable.span);
        }
      }
    }
    if (unbound.size === 0) return;
    // One rewrite for the whole head, the written claims kept, so applying any
    // report's edit reaches legal code and a host applying them all applies one.
    const added = [...unbound.keys()];
    const written = item.kind === "TypeAlias"
      ? item.parameters.map(({ text }) => text)
      : item.declaredParameters.map(({ name, claim }) =>
        `${claim === "co" ? "+" : claim === "contra" ? "-" : ""}${name}`);
    const head = `${form} ${item.name.text}(${[...written, ...added].join(", ")})`;
    const after = (item.parameters.at(-1) ?? item.name).span;
    // An alias with an unused parameter is refused for that too, and adding to
    // its head cannot reach legal code; the two reports stand without an edit.
    // A parameter written only as a named tail is not reported unused (#1406).
    const used = item.kind === "TypeAlias"
      ? new Set([
        ...parsedAnnotationTypeVariables(item.annotation),
        ...parsedNamedTails(item.annotation).map(({ text }) => text),
      ])
      : undefined;
    const fixes = used !== undefined && item.parameters.some(({ text }) => !used.has(text)) ? undefined : [{
      message: `write \`${head}\``,
      edits: [{
        span: { fileId: after.fileId, start: after.end, end: after.end },
        replacement: item.parameters.length === 0 ? `(${added.join(", ")})` : `, ${added.join(", ")}`,
      }],
    }];
    for (const [name, span] of unbound) {
      this.#diagnostics.add({
        severity: "error",
        message: `type variable \`${name}\` is not a parameter of \`${item.name.text}\`; ` +
          `a \`${form}\` declaration binds every type variable it names: write \`${head}\``,
        primary: span,
        ...(fixes === undefined ? {} : { fixes }),
      });
    }
  }

  /**
   * An alias's row tail is fresh at each use (Products §4), so it cannot be
   * named (#1406). A name would be no parameter of the alias (Declarations
   * Preamble §3), and inlined it would join whatever tail of that name the
   * using signature has, tying rows the author never related.
   */
  #refuseNamedAliasTails(item: Parsed.TypeAliasItem): void {
    const parameters = new Set(item.parameters.map(({ text }) => text));
    const variables = parsedAnnotationTypeVariables(item.annotation);
    for (const tail of parsedNamedTails(item.annotation)) {
      // Written as a parameter the body uses nowhere else, the name has two
      // repairs, and deleting it here alone would leave the parameter unused:
      // no edit is offered. A parameter the body also uses as a type keeps.
      const parameter = parameters.has(tail.text) && !variables.has(tail.text);
      this.#diagnostics.add({
        severity: "error",
        message: `a \`type\` alias's row tail is fresh at each use, so it cannot be named; ` +
          `write \`...\` for \`...${tail.text}\`` +
          (parameter ? `, and remove the parameter \`${tail.text}\`` : ""),
        primary: tail.span,
        ...(parameter ? {} : { fixes: [{ message: "write `...`", edits: [{ span: tail.span, replacement: "" }] }] }),
      });
    }
  }

  #instantiateResolvedAlias(
    alias: Resolved.TypeAliasItem,
    arguments_: readonly Resolved.TypeAnnotation[],
    span: Source.Span,
  ): Resolved.TypeAnnotation {
    if (arguments_.length !== alias.parameters.length) {
      this.#diagnostics.add({
        severity: "error",
        message: `type alias \`${alias.name}\` expects ${alias.parameters.length} argument${alias.parameters.length === 1 ? "" : "s"}, but ${arguments_.length} were provided`,
        primary: span,
      });
    }
    const replacements = new Map(alias.parameters.map((parameter, index) => [
      parameter,
      arguments_[index] ?? { kind: "ErrorType" as const, span },
    ]));
    return markOpenRowsThroughAlias(
      substituteResolvedType(alias.annotation, replacements, span),
      alias.name,
    );
  }

  #resolvedNominalType(
    kind: "union" | "record",
    declaration: Resolved.Union | Resolved.RecordDeclaration,
    name: string,
    arguments_: readonly Resolved.TypeAnnotation[],
    span: Source.Span,
    qualifier?: Resolved.TypeQualifier,
  ): Resolved.TypeAnnotation {
    const expected = declaration.parameters.length;
    if (arguments_.length !== expected) {
      this.#diagnostics.add({
        severity: "error",
        message: `type \`${name}\` expects ${expected} argument${expected === 1 ? "" : "s"}, but ${arguments_.length} were provided`,
        primary: span,
      });
    }
    const written = qualifier === undefined ? {} : { qualifier };
    return kind === "union"
      ? { kind: "Union", union: (declaration as Resolved.Union).id, name, arguments: arguments_, ...written, span }
      : { kind: "RecordDeclaration", record: (declaration as Resolved.RecordDeclaration).id, name, arguments: arguments_, ...written, span };
  }

  /**
   * FFI Part 7 §2.4 rung 3's record of one qualified occurrence, or `undefined`
   * where the qualifier is not a source-written namespace import's.
   *
   * A qualifier is a reference to a **binding**, not a name for the type, which
   * is why it carries the module whose scope holds that binding beside the local
   * it is bound under — a reference to a binding means nothing where the binding
   * is not. Nothing downstream re-derives it: a pass that rewrites types has no
   * reason to preserve a spelling, so an occurrence's has to be carried
   * deliberately, and this is where it is minted.
   *
   * The `#moduleAliases` test is **defence in depth, not a live filter**: a
   * prelude companion's qualified home (`Prelude.Ordering`, §6.4) is the only
   * other thing `#namedModule` answers for, and the emitter declines it a second
   * time on its own — its alias set is built from this module's `import` items,
   * which a companion has none of. The test states the rule where the rule is
   * about resolution, so the qualifier that travels is never one no import line
   * could serve.
   */
  #qualifierOf(alias: string, member: string): Resolved.TypeQualifier | undefined {
    if (!this.#moduleAliases.has(alias)) return undefined;
    return { module: this.#moduleFileId, alias, member };
  }

  /**
   * *(#1071.)* A **public** door row's spelling, resolved: the built-in kind its
   * key names (`spec/intrinsics.md` §3.3). The kind is the key's one identity —
   * the language's own `Vector`, `Map`, or `Set`, which a vector literal is
   * typed at in every module whatever is in scope there, and since #1076 the
   * captured `Array`, `JsMap`, and `JsSet` — so the row binds its name to it
   * and mints nothing beside it. Every route a declared type is
   * reached by comes here: the declaring module's own spelling, the prelude's
   * seed of it, a qualified `Vector.Vector(Int)`, and the companion fallback.
   *
   * `undefined` for any other identity, a confined row's included.
   */
  #publicKindType(
    externType: Resolved.ExternTypeId,
    name: string,
    arguments_: readonly Resolved.TypeAnnotation[],
    span: Source.Span,
    qualifier?: Resolved.TypeQualifier,
  ): Resolved.TypeAnnotation | undefined {
    const kind = publicTypeKind(Number(externType));
    if (kind === undefined) return undefined;
    const arity = publicTypeKey(kind).entry.arity;
    if (arguments_.length !== arity) {
      this.#diagnostics.add({
        severity: "error",
        message: `type \`${name}\` expects ${arity} argument${arity === 1 ? "" : "s"}, ` +
          `but ${arguments_.length} were provided`,
        primary: span,
      });
    }
    const at = (index: number): Resolved.TypeAnnotation =>
      arguments_[index] ?? { kind: "ErrorType", span };
    // FFI Part 7 §2.4 rung 3: an occurrence written through a source import
    // alias carries it, as a nominal's does.
    const written = qualifier === undefined ? {} : { qualifier };
    if (kind === "Range") return { kind, ...written, span };
    // *(#1076.)* The captured foreign collections carry no qualifier: their
    // faces are pinned to TypeScript's own read-only types (FFI Part 7 §2.3),
    // so there is no declaration file for a qualifier to route an import to.
    if (kind === "JsMap") return { kind, key: at(0), value: at(1), span };
    if (kind === "Array" || kind === "JsSet") return { kind, element: at(0), span };
    return kind === "Map"
      ? { kind: "Map", key: at(0), value: at(1), ...written, span }
      : { kind, element: at(0), ...written, span };
  }

  /**
   * Modules §5.1 rule 2's **companion fallback**, type half.
   *
   * A bare `Name` in type position that the module's own type namespace has
   * nothing for resolves to the type `Name` exported by a visible module alias
   * `Name` — the whole of §5.3's companion idiom in one reading, and the reason
   * the blessed consumer example compiles at all (#531).
   *
   * It **answers, never binds**: nothing enters the type namespace, so a
   * same-spelled declaration of the module's own wins outright with no
   * collision and no diagnostic. It **outranks the prelude** (#1075): its one
   * call site sits after the module's own declarations and before every table
   * the prelude's types were seeded into, so the order is §5.4's occlusion read
   * one namespace over. The answer is exactly what `Name.Name` would have
   * resolved to — literally the qualified path's own machinery — which is what
   * makes the arity report, the opacity rule, and emission identical for both
   * spellings.
   *
   * `undefined` means "declined": the caller proceeds to the prelude's types,
   * then the compiler's own, then the refusal.
   */
  #companionType(
    name: string,
    annotation: Parsed.TypeAnnotation & { readonly kind: "NamedType" | "AppliedType" },
    typeParameters: Set<string>,
    impliedContext: { readonly owner: string; readonly names: ReadonlySet<string> } | undefined,
    substitutions: ReadonlyMap<string, Resolved.TypeAnnotation>,
  ): Resolved.TypeAnnotation | undefined {
    // An **import** alias only. A prelude companion's qualified home (§6.4) is
    // not an import, and the prelude's types are the next layer down, answered
    // by the tables the caller reaches when this declines.
    const aliased = this.#moduleAliases.get(name);
    if (aliased === undefined) return undefined;
    const union = aliased.unions.get(name);
    const record = aliased.records.get(name);
    const alias = aliased.aliases.get(name);
    const externType = aliased.externTypes.get(name);
    if (
      union === undefined && record === undefined &&
      alias === undefined && externType === undefined
    ) {
      return undefined;
    }
    // Arguments are resolved only once the fallback has committed: a declining
    // fallback must leave no diagnostic behind, and the branch that answers
    // instead will resolve them itself.
    const arguments_ = annotation.kind === "AppliedType"
      ? annotation.arguments.map((argument) =>
        this.#resolveTypeAnnotation(argument, typeParameters, impliedContext, substitutions)
      )
      : [];
    if (union !== undefined) {
      return this.#resolvedNominalType("union", union, name, arguments_, annotation.span);
    }
    if (record !== undefined) {
      return this.#resolvedNominalType("record", record, name, arguments_, annotation.span);
    }
    if (alias !== undefined) {
      return this.#instantiateResolvedAlias(alias, arguments_, annotation.span);
    }
    const kind = this.#publicKindType(externType!.externType, name, arguments_, annotation.span);
    if (kind !== undefined) return kind;
    if (arguments_.length > 0) {
      this.#diagnostics.add({
        severity: "error",
        message: `extern type \`${name}\` is monomorphic and takes no type arguments`,
        primary: annotation.span,
      });
    }
    return {
      kind: "ExternType",
      externType: externType!.externType,
      name,
      arguments: [],
      span: annotation.span,
    };
  }

  /**
   * Modules §10's row for an alias standing where a type belongs, once the
   * companion fallback has declined it.
   *
   * The **exported inventory drives which repairs are named**. One exported
   * type is the case the row is written for — the alias is one rename away from
   * resolving, so all three working spellings are offered, realias included.
   * With none, or with several (where "the type it exports" would be a false
   * singular and no one realias is the answer), the general form stands.
   */
  #aliasIsNotATypeMessage(name: string, aliased: ModuleInterface): string {
    const exported = [
      ...aliased.unions.keys(),
      ...aliased.records.keys(),
      ...aliased.aliases.keys(),
      ...aliased.externTypes.keys(),
    ];
    const only = exported.length === 1 ? exported[0]! : undefined;
    const home = this.#moduleAliasModules.get(name);
    if (only === undefined || home === undefined) {
      return `\`${name}\` is a module alias, not a type; the types it exports are reached ` +
        `through it, as \`${name}.Name\``;
    }
    return `\`${name}\` is a module alias, not a type; write \`${name}.${only}\` for the type it ` +
      `exports, name it bare with \`type ${only} = ${name}.${only}\`, ` +
      `or realias as \`${moduleImportLine(home.name, only, this.#packageName)}\``;
  }

  #includeNominals(imported: ModuleInterface, qualifier?: string): void {
    for (const union of imported.unions.values()) {
      if (!this.#unions.some(({ id }) => id === union.id)) this.#unions.push({ ...union, representationVisible: false });
    }
    for (const record of imported.records.values()) {
      if (!this.#records.some(({ id }) => id === record.id)) this.#records.push({ ...record, representationVisible: false });
    }
    for (const externType of imported.externTypes.values()) {
      if (!this.#externTypes.some(({ externType: id }) => id === externType.externType)) {
        this.#externTypes.push({
          ...externType,
          localName: qualifier === undefined
            ? externType.localName
            : `${qualifier}.${externType.localName}`,
        });
      }
    }
  }

  /**
   * Synthesized imports for the prelude terms this module actually references —
   * one per prelude module, carrying exactly the used names and no more.
   * Constructors matched in patterns compile to their string tags and need no
   * import, so only value references (tracked in `#resolveName`) contribute here.
   */
  /**
   * Every identifier the emitted module already binds at its top level.
   *
   * Deliberately **not** a list of binder forms. The first version of this dodge
   * enumerated `let`/`fun`/`var` and silently missed named imports, extern
   * declarations, let-patterns, and constraint members — the same mistake as
   * defect 11, where a rule stated over "module-level binders" was fixed at the
   * two forms that happened to be in front of me. Two structural sources close
   * the set instead:
   *
   * 1. **every symbol this module declared.** `#declare` is the single funnel
   *    for all of them, so no binder form — present or future — can escape it.
   *    It is broader than "top level" (parameters and body locals are in there
   *    too), and being broader is the safe direction: a spare distinguished
   *    local costs nothing, a missed one is a `SyntaxError` at load.
   * 2. **every local an import introduces**, which are bindings this module owns
   *    without declaring.
   */
  #emittedTopLevelNames(resolvedItems: readonly Resolved.Item[]): Set<string> {
    const names = new Set<string>();
    for (const symbol of this.#symbols.values()) names.add(symbol.name);
    for (const item of resolvedItems) {
      if (item.kind !== "Import") continue;
      if (item.form.kind === "Namespace") names.add(item.form.alias);
      for (const name of item.form.names) names.add(name.local);
    }
    return names;
  }

  #preludeImport(
    span: Source.Span,
    resolvedItems: readonly Resolved.Item[],
  ): readonly Resolved.Item[] {
    const taken = this.#emittedTopLevelNames(resolvedItems);
    const namesBySpecifier = new Map<string, Resolved.ImportName[]>();
    for (const symbol of this.#usedPreludeSymbols) {
      const term = this.#preludeTerms.get(symbol);
      const specifier = this.#preludeSpecifierBySymbol.get(symbol);
      if (term === undefined || specifier === undefined) continue;
      const names = namesBySpecifier.get(specifier) ?? [];
      // Reaching `Result.tally` from a module that itself binds `tally` is
      // exactly what §6.4 exists for, so importing it *as* `tally` would collide
      // with the binding it is there to see past — and a redeclared identifier
      // is a `SyntaxError` at load, after a clean compile.
      //
      // The dodging local is a generated name like any other, so it probes the
      // way they all do since #425: the preferred spelling first, then
      // underscored numeric suffixes from 1 — `__prelude_map`, then
      // `__prelude_map_1`. The digits used to be glued straight on.
      let local = term.name;
      for (let attempt = 0; taken.has(local); attempt += 1) {
        local = `__prelude_${term.name}${attempt === 0 ? "" : `_${attempt}`}`;
      }
      taken.add(local);
      names.push({ imported: term.name, local, symbol, span });
      namesBySpecifier.set(specifier, names);
    }
    return [...namesBySpecifier].map(([specifier, names]) => ({
      kind: "Import" as const,
      specifier,
      moduleName: this.#preludeNameBySpecifier.get(specifier) ?? "",
      form: { kind: "Named" as const, names },
      // Deliberately empty (#153). This import exists because a *term* was
      // referenced, and instance availability must not depend on that: the
      // prelude's instances ride `Module.preludeInstances` instead, which every
      // module gets whether or not it names a prelude term. Carrying them here
      // as well would put a second copy of the same identity into this module's
      // interface, which consumers would then predict imports of and
      // intermediates re-export — the transit chain #153 exists to cut.
      instances: [],
      // Empty for the same reason: the prelude's constraints are the
      // pre-registered ones, in scope by name in every module with no import.
      constraints: [],
      // Not empty for that reason: these describe the exporting module's own
      // output, and a prelude module names its exports like any other.
      internalNames: internalNameInputs(
        this.#preludeInterfaceBySpecifier.get(specifier),
      ),
      specializableTerms: specializableTerms(
        this.#preludeInterfaceBySpecifier.get(specifier),
      ),
      synthesized: true,
      span,
    }));
  }

  /**
   * The prelude-owned instances visible here, in normative prelude order (#153).
   *
   * Every visible prelude module's interface instances, which is both what it
   * declares and what it carries. Availability, not emission: nothing here is an
   * import, and an entry only becomes one if the emitter finds the elaborated
   * Core actually referencing its dictionary.
   *
   * Called after resolution so `#preludeUnions` is fully seeded — the `Bool`
   * filter below reads it.
   */
  #preludeInstanceChannel(span: Source.Span): readonly Resolved.PreludeInstance[] {
    // The pinned `Bool`'s four constraints are satisfied structurally at every
    // use site (#147 — see the checker's `#resolveRequirement`), so its
    // dictionaries are never referenced and must never be offered: seeding them
    // would put an instance in the checker's universe that competes with the
    // structural answer, and emitting them would import four dead dictionaries
    // into every module that so much as names `Bool` in a signature.
    //
    // What this filter changes, stated exactly, because it is narrower than it
    // looks. Removing it changes no emission and no accepted program: the
    // structural answer wins before instance selection in every reachable case,
    // including a generic dictionary-passing call site (`fun eq<a: Eq>(x, y) =
    // x == y` applied to `Bool`), and the emitter's referenced-only gate then
    // drops what is never selected. Its one observable effect is on programs
    // that already fail: an orphan `honor Eq<Bool>` reports *only* the orphan
    // error, where without the filter it would also report `duplicate instance
    // of Eq<Bool>`.
    //
    // That is an asymmetry against `Ordering` and `Option`, whose orphan honors
    // do report the collision (`prelude-instance-availability.test.ts` pins it),
    // and it is the chosen side. A `Bool` requirement is answered by the pin,
    // not by an instance — so a universe holding no `Bool` instance is the
    // truthful description of this compiler, and reporting a collision against
    // an instance that never participates in selection would not be.
    const boolUnion = this.#preludeUnions.get("Bool");
    const channel: Resolved.PreludeInstance[] = [];
    const seen = new Set<string>();
    for (const [specifier, iface] of this.#preludeInterfaceBySpecifier) {
      for (const instance of iface.instances) {
        if (
          boolUnion !== undefined &&
          instance.subject.kind === "Union" &&
          instance.subject.union === boolUnion
        ) continue;
        // A prelude module's interface carries what it imported as well as what
        // it declared, so the same identity can arrive from two members. The
        // checker deduplicates by identity anyway; collapsing here keeps the
        // emitter's candidate set a set, so one dictionary cannot be imported
        // twice under two local names.
        if (seen.has(instance.identity)) continue;
        seen.add(instance.identity);
        channel.push({
          identity: instance.identity,
          constraint: instance.constraint,
          constraintIdentity: instance.constraintIdentity,
          typeParameters: instance.typeParameters,
          subject: instance.subject,
          impliedTypes: instance.impliedTypes,
          importedDictionary: instance.dictionary,
          // Unaliased, as in the explicit channel; `nameDictionaries` decides.
          localDictionary: instance.dictionary,
          derived: instance.derived,
          ...(instance.canonicalStringIterable === true
            ? { canonicalStringIterable: true as const }
            : {}),
          memberSeats: instance.memberSeats,
          // `specifier` above names the prelude member this instance was
          // *found* in, which the deduplication above may have settled on
          // ahead of the module that declares it; the seats are reached at the
          // declaration, so they take their own route (#444).
          ...this.#seatOrigin(instance.declaringPath),
          specifier,
          span,
        });
      }
    }
    return channel;
  }

  /**
   * What a term name means here, with Modules §5.4's reservation applied: in a
   * scope that declares the name over the prelude's binding of it, the prelude's
   * is invisible throughout, so this answers `undefined` above the declaration
   * and the ordinary top-down machinery takes over — Functions §7.2's
   * declared-later error, or §7.3's legal mutual reference inside a `fun`
   * block, which never reaches here because the block binds first. That is
   * the whole of "resolves as if the prelude did not bind the name", and it is
   * why one identifier cannot carry two meanings in one scope: without it a use
   * above the binder silently kept the prelude's.
   *
   * The one seam left open is the shadowing binder's **own RHS**. A `let`'s or
   * `var`'s own name is *pending* there — absent for reference, not yet bound
   * (Statements §5.1) — and the prelude's binding is exactly what it should
   * reach, since that is what makes the wrapping idiom work at either level:
   * `let show = (v) => "«" ++ show(v) ++ "»"` wraps the prelude's `show` once.
   *
   * Every scope on the stack is consulted, not just the innermost: a module-wide
   * occlusion reserves the name inside every function of the module too.
   */
  #lookupTerm(name: string, scope: Scope): Resolved.SymbolId | undefined {
    const symbol = scope.lookup(name);
    if (symbol === undefined || scope.lookupOwner(name) !== this.#preludeScope) return symbol;
    if (this.#findPending(name) !== undefined) return symbol;
    return this.#blockDeclarations.some((frame) => frame.reserved.has(name))
      ? undefined
      : symbol;
  }

  #findPending(
    name: string,
  ): { readonly name: Parsed.Name; readonly kind: "let" | "var"; readonly door?: true } | undefined {
    for (let index = this.#pending.length - 1; index >= 0; index -= 1) {
      const pending = this.#pending[index];
      if (pending?.name.text === name) return pending;
    }
    return undefined;
  }

  /**
   * Statements §5.1's pending clause: a name whose definition is in progress
   * counts as in scope for rule 1, so a sequential binder anywhere in the
   * pending binding's RHS may not claim it. Pending names come from `let`/`var`
   * LHSes (`#pending`) and from the honor-block member being resolved
   * (`#honorMembers` — a member is a `let` header, Constraints §4.6). Head
   * binders never reach this check (rule 2 extends over pending names).
   *
   * `existing` is what the ordinary in-scope lookup found, and it arbitrates
   * which collision the claimant actually has. The pending spelling being
   * *bound* does not by itself hand the collision to rule 1, because both
   * definition-in-progress forms occlude what the lookup can land on: a
   * member's spelling resolves to the constraint's own export (the
   * `constraint-member` symbol — prelude, imported, or same-module), and a
   * module-level `let`'s spelling can resolve to the prelude name the binding
   * occludes (Modules §5.4). In both shapes the nearest meaning is the
   * definition in progress, and this diagnostic — whose line N the author can
   * see — outranks rule 1's, whose "previous binding" would be a line in a
   * prelude file the author never opened. Anything else the lookup finds is a
   * genuine eclipse — a head binder shadowing the pending spelling, or an
   * ordinary binding an already-reported outer collision left standing — and
   * rule 1 owns it: the caller falls through to `#reportRebinding`.
   *
   * Answers whether it reported. On a hit the caller must still define the
   * refused binder — there is no meaning worth preserving over it, and defining
   * keeps later references resolving to what the source obviously intended
   * instead of cascading into the Functions §6 self-reference diagnostic
   * (or, in the occluded-prelude shape, into a
   * phantom type error against the prelude's own type).
   */
  #reportPendingRebinding(
    name: Parsed.Name,
    existing: Resolved.SymbolId | undefined,
    scope: Scope,
  ): boolean {
    if (
      existing !== undefined &&
      this.#symbol(existing).kind !== "constraint-member" &&
      scope.lookupOwner(name.text) !== this.#preludeScope
    ) {
      return false;
    }
    const pending = this.#findPending(name.text);
    const member = this.#honorMembers.at(-1);
    const collision = pending !== undefined
      ? { span: pending.name.span, form: `the enclosing \`${pending.kind}\`` }
      : member?.text === name.text
      ? { span: member.span, form: "the enclosing member definition" }
      : undefined;
    if (collision === undefined) return false;
    this.#diagnostics.add({
      severity: "error",
      message: `\`${name.text}\` is already being defined by ${collision.form} ` +
        `(line ${collision.span.start.line + 1}); Hexagon does not allow ` +
        "rebinding — choose a different name",
      primary: name.span,
      labels: [{ span: collision.span, message: "definition in progress" }],
    });
    return true;
  }


  /**
   * The instances `alias.field` could be reading, before any of the choosing:
   * every instance the module honors at a type it declares whose constraint has
   * a member of the name.
   *
   * Split out because two callers ask different questions of the same set —
   * `#honoredMemberAccess` below picks one or refuses an ambiguity, while
   * `#aliasOffers` only asks whether the surface has the name at all — and a
   * second derivation of "what §5.3 offers here" is exactly the drift that would
   * let one arm claim a binding the other cannot produce.
   */
  #honoredMemberCandidates(
    iface: ModuleInterface,
    field: string,
  ): readonly {
    readonly instance: InstanceInterface;
    readonly member: Resolved.ConstraintMember;
  }[] {
    // "A type it declares" — read for a **fixed prelude companion** as *the
    // primitive it companions* (Modules §5.3 as amended by #344; Constraints
    // §5.3 makes the companion the primitive's home module). `BigInt.gcd`
    // denotes `Integral<BigInt>`'s member exactly as `Rat.add` denotes
    // `Num<Rat>`'s, and the conversions ride the same read. The fact comes from
    // the module's compilation, not its text, so a user module honoring at a
    // primitive it does not companion is unaffected — as is the several-own-types
    // ambiguity refusal below, which a companion honoring at one type never meets.
    const declares = (subject: Resolved.TypeAnnotation): boolean =>
      (subject.kind === "RecordDeclaration" &&
        [...iface.records.values()].some(({ id }) => id === subject.record)) ||
      (subject.kind === "Union" &&
        [...iface.unions.values()].some(({ id }) => id === subject.union)) ||
      (subject.kind === "Primitive" &&
        subject.name === iface.module.companionPrimitive) ||
      // A public door row declares its kind in the companion that writes it
      // (#1071), so `Range.toSeq(r)` reads `stdlib/Range.hex`'s own
      // `honor Iterable<Range>` (#1073).
      (isPublicTypeKind(subject.kind) &&
        [...iface.externTypes.values()].some(({ externType }) =>
          publicTypeKind(Number(externType)) === subject.kind
        ));
    return iface.instances.flatMap((instance) => {
      if (!declares(instance.subject)) return [];
      const declaration = iface.visibleConstraints.find(
        (item) => item.identity === instance.constraintIdentity,
      );
      const member = declaration?.members.find(
        ({ binding }) => binding.name === field,
      );
      if (member === undefined) return [];
      return [{ instance, member }];
    });
  }

  /**
   * The aliases this module holds for the module that declares the constraint
   * `identity` and exports it — the spellings through which its members are
   * qualified here. A prelude alias a module alias of the same name shadows is
   * no spelling of the prelude module (Modules §5.4).
   */
  #declaringAliases(identity: string): readonly string[] {
    const declares = (iface: ModuleInterface): boolean =>
      [...iface.constraints.values()].some((declaration) => declaration.identity === identity);
    return [
      ...[...this.#moduleAliases].filter(([, iface]) => declares(iface)).map(([alias]) => alias),
      ...[...this.#preludeModuleAliases]
        .filter(([alias, iface]) => !this.#moduleAliases.has(alias) && declares(iface))
        .map(([alias]) => alias),
    ];
  }

  /**
   * Consequence 4 of the members-as-values ruling, as Modules §5.3 graduates it:
   * **qualified access reaches an honoring module's members.**
   *
   * `Rat.add(r1, r2)` denotes `Num<Rat>`'s member; `Bool.show(flag)` denotes
   * derived `Show<Bool>`'s. The governing principle is uniform access — a
   * consumer's `M.f(…)` survives `f` migrating between a plain module function
   * and a constraint member, in either direction, with no call site changing —
   * which is why this read comes *after* `terms` and after the module's own
   * declared members, and never merges with either.
   *
   * Only instances at a type the module **declares**: an instance merely passing
   * through its import graph is not its member to offer. A module honoring one
   * constraint at several of its own types makes the spelling ambiguous and
   * takes §5.5's refusal posture, naming each honored type and the routes that
   * are not ambiguous.
   */
  #honoredMemberAccess(
    iface: ModuleInterface,
    alias: string,
    field: Parsed.Name,
  ): Resolved.Expr | undefined {
    const candidates = this.#honoredMemberCandidates(iface, field.text);
    if (candidates.length === 0) return undefined;
    if (candidates.length > 1) {
      const types = candidates.map(({ instance }) => `\`${annotationHeadName(instance.subject)}\``);
      // Every spelling offered is one the next compile accepts (Method Syntax
      // §6's discipline): the bare spelling only where it resolves here to the
      // member (`show`, the one member the prelude seeds — Modules §5.5), and
      // the declaring module's spelling only through an alias this module
      // holds for it.
      const { instance, member } = candidates[0]!;
      const routes = [
        "the dot call on a value of the type you mean",
        ...(this.#moduleScope?.lookup(field.text) === member.binding.symbol
          ? [`\`${field.text}(…)\``]
          : []),
        ...this.#declaringAliases(instance.constraintIdentity)
          .slice(0, 1)
          .map((declaring) => `\`${declaring}.${field.text}(…)\``),
      ];
      this.#diagnostics.add({
        severity: "error",
        message: `\`${alias}.${field.text}\` is ambiguous: \`${alias}\` honors a ` +
          `constraint with a member \`${field.text}\` at ${types.join(" and ")}; ` +
          `write ${routes.length === 1 ? routes[0] : `${routes.slice(0, -1).join(", ")}, or ${routes.at(-1)}`}`,
        primary: field.span,
      });
      return { kind: "ErrorExpr", span: field.span };
    }
    const { instance, member } = candidates[0]!;
    const symbol = iface.module.symbols.find(({ id }) => id === member.binding.symbol);
    if (symbol === undefined) return undefined;
    this.#importedSymbols.set(symbol.id, symbol);
    // The member is the *declaring* module's binding, so the spelling this
    // module emits has to be one it can reach: the prelude local for a prelude
    // constraint, and otherwise **the alias's own qualified local** — which is
    // exactly the line the author already wrote, and the only spelling #762
    // leaves for a name smaller than a module (Modules §3, §5.3's uniform
    // access principle). The honored-member read is the whole reason `Rat.add`
    // and a user companion's `Box.size` mean the same thing, so declining here
    // for want of a named import would narrow the principle to the prelude.
    const local = this.#reachPreludeTerm(symbol.id) ?? `${alias}.${symbol.name}`;
    return {
      kind: "Name",
      symbol: symbol.id,
      text: local,
      instanceSubject: {
        annotation: instance.subject,
        typeParameters: instance.typeParameters,
      },
      span: field.span,
    };
  }

  /**
   * Consequence 3 of the constraint-members-are-values note (#335): **an
   * honored member's spelling is claimed in the honoring module's term space.**
   *
   * A member definition is a module-level binding. Hexagon has no overloading,
   * so a module that honors `Show<Box>` and also binds an ordinary `show` has
   * bound one name twice, and that is the rebinding error the language already
   * owns — no new rule, only a new pair of things that collide. The defect it
   * retires was writable and silent: a module could export `show(box) =
   * "export"` *while* honoring `Show<Box>` with `show(box) = "member"`, compile
   * clean, and split the spellings (a dot call and an in-module bare use took
   * the export; interpolation took the member).
   *
   * Three boundaries, each load-bearing:
   *
   * - **Members from distinct honor blocks coexist.** One module honoring two
   *   constraints that share a member name is legal and stays legal (note
   *   consequence 5), disambiguated by evidence, by qualification, or by
   *   Modules §5.5 where a bare use is genuinely ambiguous. That falls out of
   *   the claim being read against *bindings*: an honor block binds nothing in
   *   the module scope, so no claim can meet another claim.
   * - **A declaring module's own declaration is not an honor.** `Show.hex`
   *   binds `show` as a `constraint-member` of its declaration; a module that
   *   both declares and honors holds the spelling twice on purpose (note §5
   *   item 4), so a `constraint-member` binding is never the collision.
   * - **The claim covers every member of the constraint**, not the ones the
   *   block writes: a defaulted member the instance inherits is bound just as
   *   much as an overridden one, and a `derives` clause is honoring too.
   * - **An exported binding is refused in the checker, not here** (§4.6, #546).
   *   The claim is unconditional and no export is exempt, so the verdict is
   *   never in doubt; what the *message* needs is a signature, because an
   *   export that would have passed the door check earns the mechanical rewrite
   *   into the `widens` form (§4.7) — and signatures are not a question this
   *   pass can ask. So every exported module-level binding of a member's
   *   spelling passes here and `#refuseExportedMemberSpellings` refuses it
   *   there. Private bindings keep the whole refusal here, having no rewrite to
   *   be offered.
   * - **A `widens` declaration is not an ordinary binding** and is not the
   *   claim's business at all (§4.7): it is the spelling's one lawful bearer,
   *   its name derived from the member it names rather than written.
   *
   * Run once, after every item is resolved, which is what makes the claim
   * order-free — a `let` before the block and a `let` after it are the same
   * collision, and both are reported at the ordinary binding, the one line in
   * the module that owns the name, saying how the instance holds the spelling
   * (`honoredMemberClaim`, Constraints §8). Only the module layer: an
   * inner-layer binder is refused by §5.4's absolute ban long before it could
   * reach here.
   */
  #claimHonoredMembers(items: readonly Resolved.Item[], scope: Scope): void {
    const exportedNames = new Set(
      items.flatMap((item) =>
        (item.kind === "Let" || item.kind === "Fun") && item.exported
          ? [item.binding.name]
          : []
      ),
    );
    // A `widens` binding wears the spelling lawfully (§4.7), and it is
    // `exported` besides, so it is out of the claim twice over. Named
    // explicitly all the same, because the two reasons are different and only
    // one of them is about visibility.
    for (const item of items) {
      if (item.kind === "Let" && item.widens !== undefined) {
        exportedNames.add(item.binding.name);
      }
    }
    // One report per binding (§4.6): where several instances claim its
    // spelling, the first in source order is the one named.
    const reported = new Set<string>();
    for (const item of honorsInSourceOrder(items)) {
      const instance = `${item.constraint}<${annotationHeadName(item.subject)}>`;
      for (const member of this.#honoredMemberNames(item)) {
        if (exportedNames.has(member) || reported.has(member)) continue;
        const existing = scope.lookupLocal(member);
        if (existing === undefined) continue;
        const previous = this.#symbol(existing);
        if (previous.kind === "constraint-member") continue;
        const claim = honoredMemberClaim(
          item,
          member,
          instance,
          this.#memberDefaulted(item, member),
          "Hexagon does not allow rebinding — choose a different name",
        );
        reported.add(member);
        this.#diagnostics.add({
          severity: "error",
          message: claim.message,
          primary: previous.bindingSpan,
          labels: [{ span: claim.cited, message: claim.label }],
        });
      }
    }
  }

  /**
   * Whether the constraint an `honor` answers declares a default body for
   * `member` — what tells a derived instance's inherited member from one the
   * derivation supplies (Constraints §4.5, §8). With no declaration in view
   * (the pass-level harnesses' prelude-less compile) nothing is known to be
   * defaulted, and the report says the instance binds the member.
   */
  #memberDefaulted(item: Resolved.HonorItem, member: string): boolean {
    const declaration = this.#visibleConstraints.get(item.constraintIdentity) ??
      this.#namedConstraint(item.constraint);
    return declaration?.members.some(({ binding, defaultValue }) =>
      binding.name === member && defaultValue !== undefined
    ) ?? false;
  }

  /**
   * Constraints §4.7's supply route, run once every item is resolved: the
   * members a `widens` declaration supplies are **derived** here, and every
   * refusal the pairing owes is reported here (#546).
   *
   * The derivation is the section's own sentence made mechanical — "the member
   * **is** the declaration's restriction, the door precomposed with the very
   * §5.1 conversions the signature check certified at each narrowed seat". The
   * synthesized body is the door called at the member's own seats; the
   * conversions are then the ordinary business of the seats that check that
   * call, which is what makes "one body, restricted mechanically" true of the
   * implementation and not only of the prose. Nothing about the pairing can be
   * asked before this point: `honor` may precede or follow the declaration it
   * accounts for (Declarations Preamble §7.2), so both halves have to be in
   * hand at once.
   */
  #supplyWidenedMembers(
    items: readonly Resolved.Item[],
  ): readonly Resolved.Item[] {
    const declarations = new Map<string, Resolved.LetItem>();
    const key = (identity: string, member: string): string => `${identity} ${member}`;
    let accounted = false;
    for (const item of items) {
      if (item.kind === "Honor") {
        accounted ||= item.members.some(({ derived }) => derived === true);
        continue;
      }
      if (item.kind !== "Let" || item.widens === undefined) continue;
      for (const target of item.widens) {
        declarations.set(key(target.constraintIdentity, target.member), item);
      }
    }
    // The overwhelming majority of modules hold neither half of a lawful pair,
    // and there is nothing this pass could say about one that holds neither.
    if (declarations.size === 0 && !accounted) return items;
    const honored = new Map<string, Resolved.HonorItem>();
    for (const item of items) {
      if (item.kind === "Honor") honored.set(item.constraintIdentity, item);
    }
    for (const item of items) {
      if (item.kind !== "Let" || item.widens === undefined) continue;
      this.#checkWidensHead(item, items, honored);
    }
    return items.map((item) => {
      if (item.kind !== "Honor") return item;
      // Asked of every block, accounting line or not: one with none still owes
      // one wherever a `widens` declaration supplies one of its members, since
      // absence keeps its exact current meanings only because the line is
      // required (§4.7).
      this.#reportMissingAccounting(item, declarations, key);
      if (!item.members.some(({ derived }) => derived === true)) return item;
      return {
        ...item,
        members: item.members.map((member) => {
          if (member.derived !== true) return member;
          const declaration = declarations.get(key(item.constraintIdentity, member.name));
          if (declaration === undefined) {
            this.#diagnostics.add({
              severity: "error",
              message:
                `\`${member.name} = widened\` accounts for a \`widens ` +
                `${item.constraint}.${member.name}\` declaration this module ` +
                "does not contain",
              primary: member.span,
            });
          }
          // On a refusal the member still takes the shape the block promised —
          // the right arity, an unresolvable body — so the one fault is
          // reported once and no arity or missing-member cascade follows it.
          return { ...member, value: this.#deriveMember(item, member, declaration) };
        }),
      };
    });
  }

  /**
   * The two head-level questions a `widens` declaration answers only once every
   * item is in hand: is each named member honored here, and are *all* the
   * same-spelled ones named (Constraints §4.7)?
   *
   * The all-or-none corner is a principle, not a convenience: a door widening
   * one of two same-spelled members would leave the other standing as a rival
   * binding of the same spelling — manufacturing exactly the rivalry the law
   * exists to exclude — so door-one-of-two is not expressible.
   */
  #checkWidensHead(
    item: Resolved.LetItem,
    items: readonly Resolved.Item[],
    honored: ReadonlyMap<string, Resolved.HonorItem>,
  ): void {
    const targets = item.widens ?? [];
    for (const target of targets) {
      if (honored.has(target.constraintIdentity)) continue;
      this.#diagnostics.add({
        severity: "error",
        message:
          `\`${target.module}.${target.member}\` is not a member this module ` +
          "honors at its own type",
        primary: target.span,
      });
    }
    // All-or-none has nothing to say about a head that did not resolve. A
    // declaration whose every path was refused lists no members at all, so the
    // loop below would find each honored one "not listed" and report the wrong
    // fault — "list it" is not the repair for a module alias that does not
    // exist. The unresolved head's own error leads instead, and the cascade
    // dies with it.
    if (targets.length === 0) return;
    const listed = new Set(targets.map(({ constraintIdentity }) => constraintIdentity));
    for (const honor of items) {
      if (honor.kind !== "Honor") continue;
      if (listed.has(honor.constraintIdentity)) continue;
      if (!this.#honoredMemberNames(honor).includes(item.binding.name)) continue;
      this.#diagnostics.add({
        severity: "error",
        message:
          `this module also honors \`${honor.constraint}\`, whose ` +
          `\`${item.binding.name}\` this declaration does not list — list it, or ` +
          "the binding cannot take this spelling",
        primary: targets[0]?.span ?? item.span,
        labels: [{ span: honor.span, message: "also honored here" }],
      });
      return;
    }
  }

  /**
   * The two ways a block and a `widens` declaration can fail to meet: a member
   * this module widens that the block never accounts for, and a member the
   * block *writes* beside the declaration — which is two implementations, the
   * rival §4.6 exists to exclude (§4.7).
   */
  #reportMissingAccounting(
    item: Resolved.HonorItem,
    declarations: ReadonlyMap<string, Resolved.LetItem>,
    key: (identity: string, member: string) => string,
  ): void {
    for (const name of this.#honoredMemberNames(item)) {
      const declaration = declarations.get(key(item.constraintIdentity, name));
      if (declaration === undefined) continue;
      const written = item.members.find(
        (member) => member.name === name && member.derived !== true,
      );
      if (written !== undefined) {
        this.#diagnostics.add({
          severity: "error",
          message:
            `\`${name}\` is supplied by this module's \`widens\` declaration ` +
            `(line ${declaration.span.start.line + 1}); a member written beside ` +
            "it would be a second implementation — account for it with " +
            `\`${name} = widened\``,
          primary: written.span,
          labels: [{ span: declaration.span, message: "the operation's one body" }],
        });
        continue;
      }
      if (item.members.some((member) => member.name === name)) continue;
      this.#diagnostics.add({
        severity: "error",
        message:
          `this instance does not account for \`${name}\`, which this module's ` +
          `\`widens\` declaration supplies (line ${declaration.span.start.line + 1}) ` +
          `— write \`${name} = widened\` in the block`,
        primary: item.span,
      });
    }
  }

  /**
   * One derived member: the door, called at the member's own seats.
   *
   * Nothing here decides a conversion. The call's arguments arrive with the
   * *member's* parameter types and land in the *door's* seats, so Numeric
   * Literals §5.1's exact conversions are inserted by the same seat check that
   * inserts them anywhere else — the very ones the signature check certified.
   * That is the whole of "derived, not written": the behavioural law holds
   * because one body is restricted mechanically and agrees with itself.
   */
  #deriveMember(
    item: Resolved.HonorItem,
    member: Resolved.HonorMember,
    declaration: Resolved.LetItem | undefined,
  ): Resolved.LambdaExpr {
    const constraint = this.#visibleConstraints.get(item.constraintIdentity) ??
      this.#namedConstraint(item.constraint);
    const required = constraint?.members.find(({ binding }) => binding.name === member.name);
    const span = member.span;
    const parameters = (required?.parameters ?? []).map((parameter, index) =>
      this.#declare(
        {
          text: parameter.name === "" ? `argument${index}` : parameter.name,
          startClass: "non-upper",
          span,
        },
        "parameter",
      )
    );
    if (declaration === undefined) {
      return {
        kind: "Lambda",
        parameters,
        body: { kind: "ErrorExpr", span },
        span,
      };
    }
    return {
      kind: "Lambda",
      parameters,
      body: {
        kind: "Call",
        callee: {
          kind: "Name",
          symbol: declaration.binding.symbol,
          text: declaration.binding.name,
          span,
        },
        arguments: parameters.map((parameter) => ({
          kind: "Name" as const,
          symbol: parameter.symbol,
          text: parameter.name,
          span,
        })),
        span,
      },
      span,
    };
  }

  /**
   * A `widens` head's member paths, resolved (Constraints §4.7, #546).
   *
   * The qualification is **module-alias qualification, the only kind there is**
   * (§2.2), and that is exactly what makes the reach doctrine self-enforce: the
   * constraint's own declaring module cannot qualify through itself, and a
   * named constraint import binds no alias, so at both boundaries the head has
   * no spelling at all and the law is never consulted (§4.6, Modules §3.1).
   *
   * A path naming no member is refused here, in the ordinary
   * unknown-qualified-name words. A path whose *qualifier* names nothing is the
   * not-yet-imported author's front door (#577, Constraints §8's row): the
   * refusal carries the route, because "unknown module" alone leaves a writer
   * who has read §5.3 with no next move, and the next move is one import line.
   * Whether the module *honors* the constraint at
   * its own type cannot be asked yet — an `honor` block may stand below this
   * line — so `#checkWidensDeclarations` asks it once every item is resolved.
   */
  #resolveWidensHead(
    targets: readonly Parsed.WidensTarget[],
  ): readonly Resolved.WidensTarget[] {
    return targets.flatMap((target): Resolved.WidensTarget[] => {
      const iface = this.#namedModule(target.module.text);
      if (iface === undefined) {
        this.#diagnostics.add({
          severity: "error",
          message: `unknown module \`${target.module.text}\`; a \`widens\` head ` +
            "names its member through a module alias; import the member's home " +
            `module under the alias \`${target.module.text}\``,
          primary: target.module.span,
          importModuleRepair: { name: target.module.text, namespace: "constraint" },
        });
        return [];
      }
      const owner = [...iface.constraints.values()].find((declaration) =>
        declaration.members.some(({ binding }) => binding.name === target.member.text)
      );
      if (owner === undefined) {
        this.#diagnostics.add({
          severity: "error",
          message:
            `\`${target.module.text}.${target.member.text}\` is not a constraint ` +
            `member; a \`widens\` head names one`,
          primary: target.span,
        });
        return [];
      }
      return [{
        module: target.module.text,
        constraint: owner.name,
        constraintIdentity: owner.identity,
        member: target.member.text,
        span: target.span,
      }];
    });
  }

  /**
   * The member names an `honor` binds: the constraint's declaration, wherever
   * it is visible from — this module's own, an imported one, or a prelude one
   * riding the visible-constraints metadata channel.
   *
   * The fallback is for a compile with no prelude at all (the pass-level unit
   * harnesses), where a pre-registered name still means the compiler's
   * constraint but no declaration is in view. See
   * `PRE_REGISTERED_CONSTRAINT_MEMBERS` for why answering from a table there is
   * better than answering from the honor block's own member list, which would
   * silently let an inherited default's spelling escape the claim.
   */
  #honoredMemberNames(item: Resolved.HonorItem): readonly string[] {
    const declaration = this.#visibleConstraints.get(item.constraintIdentity) ??
      this.#namedConstraint(item.constraint);
    if (declaration !== undefined) {
      return declaration.members.map(({ binding }) => binding.name);
    }
    return PRE_REGISTERED_CONSTRAINT_MEMBERS[item.constraint] ?? [];
  }

  /**
   * Constraints §6.1's member seats, one per member of every **ground**
   * instance this module declares, under their preferred spellings (#444).
   *
   * Run once, immediately before `nameDictionaries`, because it needs exactly
   * what that pass needs: every declaration resolved, so the constraint behind
   * each `honor` is in view. The member list is the constraint declaration's —
   * `#honoredMemberNames`, the same enumeration §4.6's spelling claim already
   * runs on — which is what makes the seat set the instance's *completed* one:
   * an inherited default has no line in the block to be read off, and a derived
   * instance has no lines at all, yet §2's completed member set holds both and
   * §4.6 qualifies `Int.notEquals` either way.
   *
   * "Ground" is the emitter's own test, spelled the way emission spells it: an
   * instance takes an evidence parameter per (binder, constraint) pair, so an
   * instance with no such pair is a record and every other one is a factory. A
   * factory's members close over its parameters and so cannot hoist (§6.1's
   * parameterized bullet), which is why those instances get no seats here.
   */
  #assignMemberSeats(items: readonly Resolved.Item[]): readonly Resolved.Item[] {
    return items.map((item) => {
      if (item.kind !== "Honor") return item;
      if (item.typeParameters.some(({ constraints }) => constraints.length > 0)) {
        return item;
      }
      const members = this.#honoredMemberNames(item);
      if (members.length === 0) return item;
      return {
        ...item,
        memberSeats: members.map((member) => ({
          member,
          seat: memberSeatName(item.dictionary, member),
        })),
      };
    });
  }

  /**
   * Where an imported instance's member seats are reached from **here**: the
   * declaring module's path, carried on unchanged, plus that path as an import
   * specifier from this module (#444).
   *
   * Both are absent together, and the compilation that has neither is the one
   * that gave no module a path — the pass-level harnesses. Routing a concrete
   * member call across a module boundary then has no specifier to write, so it
   * declines and the call keeps its forwarder, which is the shape those
   * harnesses measured before this existed.
   */
  #seatOrigin(declaringPath: string | undefined): {
    readonly declaringPath?: string;
    readonly seatSpecifier?: string;
  } {
    if (declaringPath === undefined || this.#path === undefined) return {};
    return {
      declaringPath,
      seatSpecifier: relativeSpecifier(this.#path, declaringPath),
    };
  }

  /**
   * Rule 1's refusal, plus the collisions that have a repair to teach.
   *
   * The named-import arm this report once carried is **gone with the form**
   * (#762): a member could arrive in bare scope only through a named
   * constraint import, and no import binds a name smaller than a module, so
   * the would-be-door collision — an exported binding over an arrived member's
   * spelling — has no way to arise and needs no route out. Every collision
   * here is now an ordinary rebinding or a `widens` one.
   *
   * `widens` is read for the rest (Constraints §4.7, #546), and what it changes
   * is which name the repair can point at. **A `widens` declaration has no name
   * to choose**: the binding's spelling is derived from the member it names, so
   * "choose a different name" is advice the author cannot take, and every
   * message this pass gives a `widens` head has to name a different repair —
   * the other binding, the other declaration, or the import that must go.
   */
  #reportRebinding(
    name: Parsed.Name,
    existing: Resolved.SymbolId,
    widens = false,
    /**
     * The declaration this *new* name is generated from, where it is one — a
     * literal `extern enum`'s type name (Foreign Enums §5.2). The mirror case,
     * where the *previous* binding is the generated one, is read off the symbol
     * below rather than passed, because a `let` that collides with a generated
     * name has no way to know it did.
     */
    generatedFrom?: string,
  ): void {
    const previous = this.#symbol(existing);
    const line = previous.bindingSpan.start.line + 1;
    if (widens) {
      // Two declarations of one member necessarily share the derived spelling,
      // which is the rivalry §4.7 exists to exclude — one operation has one
      // written body — and the only repair is that one of them goes. Against an
      // *ordinary* prior binding the claim is untouched (§4.6's boundary): the
      // declaration still cannot unseat it, and the binding is the end that can
      // be renamed.
      this.#diagnostics.add({
        severity: "error",
        message:
          `\`${name.text}\` is already bound (line ${line}); ` +
          (previous.widens === true
            ? "one operation has one written body, and a `widens` declaration's " +
              "name is derived from the member it names — there is no other " +
              "name for either to take, so one of the two declarations must go"
            : "a `widens` declaration's name is derived from the member it " +
              `names and cannot be chosen — rename the binding on line ${line}, ` +
              "or drop this declaration"),
        primary: name.span,
        labels: [{ span: previous.bindingSpan, message: "previous binding" }],
      });
      return;
    }
    // §5.2: "Either generated name colliding with an explicit or generated term
    // binding is a hard compile error **naming both origins**… the binding
    // author must rename the local enum type or the conflicting declaration. No
    // silent suffix is permitted." Both origins are named in one sentence, and
    // which of the two is the generated one decides which way it reads. Below
    // `widens`, whose own derivation rule is the older and more specific one and
    // whose wording this must not displace: nothing calls this with both claims,
    // since the conversions pass `widens` false.
    const generated = generatedFrom ?? previous.generated;
    if (generated !== undefined) {
      this.#diagnostics.add({
        severity: "error",
        message:
          `\`${name.text}\` is already bound (line ${line}); ` +
          `\`extern enum ${generated}\` generates it (Foreign Enums §5.2) — ` +
          "rename the enum type, or the other declaration",
        primary: name.span,
        labels: [{
          span: previous.bindingSpan,
          message: previous.generated === undefined
            ? "previous binding"
            : "generated by this declaration",
        }],
      });
      return;
    }
    this.#diagnostics.add({
      severity: "error",
      message:
        `\`${name.text}\` is already bound (line ${line}); Hexagon does not ` +
        "allow rebinding — choose a different name",
      primary: name.span,
      labels: [{ span: previous.bindingSpan, message: "previous binding" }],
    });
  }

  /**
   * FFI Part 5 §4.2's collision: a `get` and a `set` introducing one term name.
   * The ordinary rebinding report, with the rewrite §11 names — the setter takes
   * the alias, whichever of the two came first.
   */
  #reportAccessorCollision(
    name: Parsed.Name,
    existing: Resolved.SymbolId,
    foreign: string,
  ): void {
    const previous = this.#symbol(existing);
    const line = previous.bindingSpan.start.line + 1;
    this.#diagnostics.add({
      severity: "error",
      message:
        `\`${name.text}\` is already bound (line ${line}); a getter and a setter are ` +
        `two bindings — alias the setter: \`set ${foreign} as set${upperFirst(name.text)}(...)\``,
      primary: name.span,
      labels: [{ span: previous.bindingSpan, message: "previous binding" }],
    });
  }

  /**
   * FFI Part 5 §8's collision: two `extern class` blocks of one module whose
   * members share a name. Ordinary rebinding, with §11's two rewrites.
   */
  #reportClassMemberCollision(
    name: Parsed.Name,
    existing: Resolved.SymbolId,
    declaration: Parsed.ExternFunDeclaration,
  ): void {
    const previous = this.#symbol(existing);
    const line = previous.bindingSpan.start.line + 1;
    const keyword = declaration.convention === "new"
      ? "new"
      : `${declaration.static === true ? "static " : ""}${declaration.convention ?? "method"}`;
    const foreign = declaration.foreignName?.text ?? "";
    const owner = declaration.owner?.localName.text ?? "";
    const alias = `${lowerFirst(owner)}${upperFirst(name.text)}`;
    this.#diagnostics.add({
      severity: "error",
      message:
        `\`${name.text}\` is already bound (line ${line}); members of the classes in one module are ` +
        `one module's bindings — alias one of them (\`${keyword}${foreign === "" ? "" : ` ${foreign}`} as ` +
        `${alias}(...)\`), or declare each class in its own binding module`,
      primary: name.span,
      labels: [{ span: previous.bindingSpan, message: "previous binding" }],
    });
  }

  /** See `Resolved.Symbol.definition` (#988). */
  #markDefinition(id: Resolved.SymbolId): void {
    const symbol = this.#symbols.get(id);
    if (symbol !== undefined) this.#symbols.set(id, { ...symbol, definition: true });
  }

  #symbol(id: Resolved.SymbolId): Resolved.Symbol {
    const symbol = this.#symbols.get(id) ?? this.#importedSymbols.get(id);
    if (symbol === undefined) throw new Error(`unknown internal symbol ${id}`);
    return symbol;
  }
}

export function isPrimitiveName(name: string): name is Resolved.PrimitiveName {
  return ["Nat", "Int", "Float", "String", "BigInt", "Exn", "Unit"].includes(name);
}

function isResolvedTypeAlias(
  alias: Parsed.TypeAliasItem | Resolved.TypeAliasItem,
): alias is Resolved.TypeAliasItem {
  return typeof alias.name === "string";
}

/**
 * The **open unions** of the prelude (Modules §5.5, #742): the three whose
 * constructors are seeded into a consumer's bare term scope, in expressions and
 * in patterns alike.
 *
 * The list inverts the sense of the one it replaces. Until #742 the compiler
 * held the *hidden* unions — `spec/ffi.md` §12's four boundary utilities, whose
 * constructors were qualified-only against a bare-by-default rule. The default
 * is now qualified-only for every prelude union, so §12's four fall out with no
 * entry anywhere and this list carries the exceptions instead: `Bool`,
 * `Option`, `Result` — the Rust carve, six names.
 *
 * `Ordering` is deliberately absent (ruling 2). Its constructors are matched
 * rarely, because `<`, `==` and `>` already carry the comparison vocabulary, so
 * `Ordering.Less` costs little where it is written — and `stdlib/Ordering.hex`
 * exists to be the module that spelling names (Modules §3.3).
 *
 * The designation is the compiler's, because there is no source form for it and
 * there is deliberately none: bare seeding is a fact about *this inventory*, not
 * a property a declaration can claim. A user's own union spelled `Option` is
 * untouched — this list is consulted only while seeding the prelude.
 */
const OPEN_PRELUDE_UNIONS: ReadonlySet<string> = new Set([
  "Bool",
  "Option",
  "Result",
]);

/**
 * The **pervasive term** of the prelude's function channel (Modules §5.5, #742) —
 * the one ordinary binding seeded bare — keyed by the exporting module's basename
 * *and* the name, so that a same-spelled export somewhere else in the prelude
 * never rides in on this entry.
 *
 * `ignore` is here on its own ground: Statements §3.2's discard diagnostic names
 * the bare spelling as its own rewrite, and nobody declares the word. Nothing
 * else is, and the entry is not a precedent.
 */
const PERVASIVE_PRELUDE_TERMS: ReadonlySet<string> = new Set([
  "Prelude.ignore",
]);

/**
 * The **pervasive constraint member** (Modules §5.5, #742), keyed by its
 * declaration's *identity* rather than by any spelling: `show` is bare because
 * `Show.hex`'s declaration is the one seeding it, so a second constraint
 * declaring a member spelled `show` seeds nothing and the collided-name rule
 * never meets a second exporter.
 *
 * It is on the list "only for teachability purposes" (James, ruling 4) — the
 * display idiom the book teaches bare, dot, and qualified in equal measure — and
 * that ground is explicitly not a precedent. Every other member is reached by
 * the dot where it is subject-first, and qualified always.
 */
const PERVASIVE_PRELUDE_MEMBERS: ReadonlyMap<string, string> = new Map([
  [preRegisteredConstraintIdentity("Show"), "show"],
]);

/**
 * The identities of the constraints whose instances at structural types are
 * automatic (`STRUCTURAL_CONSTRAINTS`), for `PreludeRoute.structural`.
 *
 * Derived from the one inventory rather than transcribed, so a constraint
 * joining or leaving the structural set carries this reading with it; and held
 * as identities rather than names, so that only the prelude's own declarations
 * answer to it.
 */
const STRUCTURAL_CONSTRAINT_IDENTITIES: ReadonlySet<string> = new Set(
  STRUCTURAL_CONSTRAINTS.map(preRegisteredConstraintIdentity),
);

/**
 * The operations a prelude companion is asked for and deliberately does not
 * have, with the sentence that says where to go instead, keyed by the prelude
 * member's registered name.
 *
 * A name-not-found hint is cheap, and each row is worth its keep:
 *
 * - `Int.lcm` (Integral §8's diagnostics row): the obvious hand-rolled
 *   `a * b / gcd(a, b)` at `Int` overflows the safe range for ordinary inputs,
 *   silently, which is exactly the mistake the missing member is refusing to
 *   make. The row survived the re-homing (#344) — the spelling now misses as an
 *   ordinary does-not-export at a real module rather than at the wired route —
 *   because the obligation is the row, not the mechanism that carried it.
 * - `Seq.toSeq` (Collections Part 5 §4, #1141): every other collection's
 *   `toSeq` reads through its companion, so the spelling is the one a reader
 *   reaches for by analogy; `Seq`'s row is `Iterable.hex`'s, because `Seq.hex`
 *   seats before the constraint.
 */
const CURATED_COMPANION_MISSES: ReadonlyMap<string, string> = new Map([
  [
    "Int.lcm",
    "`Int` has no `lcm` — its results overflow `Int`'s safe range for ordinary " +
      "inputs; use `BigInt.lcm`",
  ],
  [
    "Seq.toSeq",
    "`Seq` has no `toSeq` — its `Iterable` instance is declared in module " +
      "`Iterable`; use `Iterable.toSeq`, or call `toSeq` by the dot",
  ],
]);

function curatedCompanionMiss(
  member: string | undefined,
  field: string,
): string | undefined {
  return member === undefined
    ? undefined
    : CURATED_COMPANION_MISSES.get(`${member}.${field}`);
}

function annotationHeadName(annotation: Resolved.TypeAnnotation): string {
  switch (annotation.kind) {
    case "Primitive": return annotation.name;
    case "Range": return "Range";
    case "Vector": return "Vector";
    case "Map": return "Map";
    case "Set": return "Set";
    case "Array": return "Array";
    case "JsMap": return "JsMap";
    case "JsSet": return "JsSet";
    case "JsValue": return "JsValue";
    case "Node": return "Node";
    case "Nullable": return "Nullable";
    case "Function": return "Function";
    case "Union": return annotation.name;
    case "RecordDeclaration": return annotation.name;
    case "ExternType": return annotation.name;
    case "Tuple": return "Tuple";
    case "Record": return "Record";
    case "TypeVariable": return annotation.name;
    case "ImpliedType": return annotation.name;
    case "Hole": return "_";
    case "ErrorType": return "Error";
  }
}

function annotationTypeVariables(annotation: Resolved.TypeAnnotation): readonly string[] {
  switch (annotation.kind) {
    case "TypeVariable": return [annotation.name];
    case "Vector": return annotationTypeVariables(annotation.element);
    case "Set": return annotationTypeVariables(annotation.element);
    case "Array": return annotationTypeVariables(annotation.element);
    case "JsSet": return annotationTypeVariables(annotation.element);
    case "Node": return annotationTypeVariables(annotation.element);
    case "Nullable": return annotationTypeVariables(annotation.value);
    case "Map":
    case "JsMap": return [
      ...annotationTypeVariables(annotation.key),
      ...annotationTypeVariables(annotation.value),
    ];
    case "Function": return [
      ...annotation.parameters.flatMap(annotationTypeVariables),
      ...annotationTypeVariables(annotation.result),
    ];
    case "Tuple": return annotation.elements.flatMap(annotationTypeVariables);
    case "Record": return annotation.fields.flatMap((field) =>
      annotationTypeVariables(field.annotation)
    );
    case "Union":
    case "RecordDeclaration":
    // *(#927.)* An intrinsic `type` row's occurrence carries arguments like any
    // other nominal, and a variable written in one is this declaration head's
    // exactly as `Seq(a)`'s is.
    case "ExternType":
      return annotation.arguments.flatMap(annotationTypeVariables);
    case "Primitive":
    case "Range":
    case "JsValue":
    case "ImpliedType":
    // A hole names no variable: it claims no shape and links nothing (closure
    // doc §2.3), so it contributes no name to any declaration head's inventory.
    case "Hole":
    case "ErrorType":
      return [];
  }
}

/**
 * Every named row tail written inside one parsed annotation, in source order.
 * The type-variable walkers below skip tails on purpose: a tail is refused in
 * every declaration that reads them (#1406, Products §4).
 */
function parsedNamedTails(annotation: Parsed.TypeAnnotation): readonly Parsed.Name[] {
  const tails: Parsed.Name[] = [];
  const visit = (type: Parsed.TypeAnnotation): void => {
    if (type.kind === "Tuple") type.elements.forEach(visit);
    else if (type.kind === "Record") {
      type.fields.forEach((field) => visit(field.annotation));
      if (type.tail !== undefined) tails.push(type.tail);
    } else if (type.kind === "AppliedType") type.arguments.forEach(visit);
    else if (type.kind === "Function") {
      type.parameters.forEach(visit);
      visit(type.result);
    }
  };
  visit(annotation);
  return tails;
}

/** Every type variable written inside one parsed annotation, in source order. */
function parsedAnnotationTypeVariableNodes(annotation: Parsed.TypeAnnotation): readonly Parsed.TypeVariable[] {
  const nodes: Parsed.TypeVariable[] = [];
  const visit = (type: Parsed.TypeAnnotation): void => {
    if (type.kind === "TypeVariable") nodes.push(type);
    else if (type.kind === "Tuple") type.elements.forEach(visit);
    else if (type.kind === "Record") type.fields.forEach((field) => visit(field.annotation));
    else if (type.kind === "AppliedType") type.arguments.forEach(visit);
    else if (type.kind === "Function") {
      type.parameters.forEach(visit);
      visit(type.result);
    }
  };
  visit(annotation);
  return nodes;
}

function parsedAnnotationTypeVariables(annotation: Parsed.TypeAnnotation): ReadonlySet<string> {
  const names = new Set<string>();
  const visit = (type: Parsed.TypeAnnotation): void => {
    if (type.kind === "TypeVariable") names.add(type.name.text);
    else if (type.kind === "Tuple") type.elements.forEach(visit);
    else if (type.kind === "Record") type.fields.forEach((field) => visit(field.annotation));
    else if (type.kind === "AppliedType") type.arguments.forEach(visit);
    else if (type.kind === "Function") {
      type.parameters.forEach(visit);
      visit(type.result);
    }
  };
  visit(annotation);
  return names;
}

/**
 * Every **open** row inside one alias expansion, stamped with the alias it came
 * through (`Resolved.RecordTypeAnnotation.throughAlias`, #962).
 *
 * Products §4 refuses `...` inside a nominal declaration "at any depth, and
 * through any alias", and reports "naming the alias when one carried the tail".
 * The expansion is what destroys that name — it inlines the alias body and
 * re-points it at the use site — so the name is recorded here, at the one place
 * that still has it. Nothing else reads it, and nothing downstream treats an
 * alias as a type: a face still carries the expansion (FFI Part 7 §1).
 *
 * The **outermost** expansion wins, by overwriting: `type A = {n: Int, ...}`
 * and `type B = A` reach a field as `B`, which is the name the reader wrote
 * there and the one an edit has to change.
 */
function markOpenRowsThroughAlias(
  type: Resolved.TypeAnnotation,
  alias: string,
): Resolved.TypeAnnotation {
  const mark = (inner: Resolved.TypeAnnotation): Resolved.TypeAnnotation => {
    switch (inner.kind) {
      case "Record":
        return {
          ...inner,
          fields: inner.fields.map((field) => ({ ...field, annotation: mark(field.annotation) })),
          // A row an argument brought is not this alias's: it keeps the
          // alias that wrote it, or none where the reader wrote it (#1648).
          ...(inner.open && inner.writtenSpan === undefined ? { throughAlias: alias } : {}),
        };
      case "Tuple":
        return { ...inner, elements: inner.elements.map(mark) };
      case "Function":
        return { ...inner, parameters: inner.parameters.map(mark), result: mark(inner.result) };
      case "Vector":
      case "Set":
      case "Array":
      case "JsSet":
      case "Node":
        return { ...inner, element: mark(inner.element) };
      case "Nullable":
        return { ...inner, value: mark(inner.value) };
      case "Map":
      case "JsMap":
        return { ...inner, key: mark(inner.key), value: mark(inner.value) };
      case "RecordDeclaration":
      case "Union":
        return { ...inner, arguments: inner.arguments.map(mark) };
      default:
        return inner;
    }
  };
  return mark(type);
}

/**
 * An alias argument's open rows, stamped with where they stand before the
 * substitution re-points them into the alias's body
 * (`Resolved.RecordTypeAnnotation.writtenSpan`, #1648), so the alias carrying
 * them does not claim them (`markOpenRowsThroughAlias`). A row an alias the
 * argument names writes keeps that alias's `throughAlias`. The first stamp
 * wins: it is where the use wrote the argument.
 */
function markWrittenRows(type: Resolved.TypeAnnotation): Resolved.TypeAnnotation {
  const mark = (inner: Resolved.TypeAnnotation): Resolved.TypeAnnotation => {
    switch (inner.kind) {
      case "Record":
        return {
          ...inner,
          fields: inner.fields.map((field) => ({ ...field, annotation: mark(field.annotation) })),
          ...(inner.open && inner.writtenSpan === undefined ? { writtenSpan: inner.span } : {}),
        };
      case "Tuple":
        return { ...inner, elements: inner.elements.map(mark) };
      case "Function":
        return { ...inner, parameters: inner.parameters.map(mark), result: mark(inner.result) };
      case "Vector":
      case "Set":
      case "Array":
      case "JsSet":
      case "Node":
        return { ...inner, element: mark(inner.element) };
      case "Nullable":
        return { ...inner, value: mark(inner.value) };
      case "Map":
      case "JsMap":
        return { ...inner, key: mark(inner.key), value: mark(inner.value) };
      case "RecordDeclaration":
      case "Union":
      case "ExternType":
        return { ...inner, arguments: inner.arguments.map(mark) };
      default:
        return inner;
    }
  };
  return mark(type);
}

function withTypeSpan(type: Resolved.TypeAnnotation, span: Source.Span): Resolved.TypeAnnotation {
  // A substituted type is re-pointed at the position it was substituted *into*,
  // so a diagnostic about an alias body carets the alias body. A hole keeps its
  // own span instead: the `_` the user wrote is the only thing hover can point
  // at, and an alias body has no `_` in it to caret (§5.4 fences one out).
  if (type.kind === "Hole") return type;
  return { ...type, span };
}

function substituteResolvedType(
  type: Resolved.TypeAnnotation,
  replacements: ReadonlyMap<string, Resolved.TypeAnnotation>,
  span = type.span,
): Resolved.TypeAnnotation {
  if (type.kind === "Hole") return type;
  if (type.kind === "TypeVariable") {
    const replacement = replacements.get(type.name);
    return replacement === undefined ? withTypeSpan(type, span) : withTypeSpan(markWrittenRows(replacement), span);
  }
  if (type.kind === "Tuple") return { ...type, elements: type.elements.map((element) => substituteResolvedType(element, replacements)), span };
  if (type.kind === "Record") return {
    ...type,
    fields: type.fields.map((field) => ({ ...field, annotation: substituteResolvedType(field.annotation, replacements) })),
    span,
  };
  if (type.kind === "Vector" || type.kind === "Set" || type.kind === "Array" || type.kind === "JsSet") {
    return { ...type, element: substituteResolvedType(type.element, replacements), span };
  }
  if (type.kind === "Nullable") return { ...type, value: substituteResolvedType(type.value, replacements), span };
  if (type.kind === "Map" || type.kind === "JsMap") return {
    ...type,
    key: substituteResolvedType(type.key, replacements),
    value: substituteResolvedType(type.value, replacements),
    span,
  };
  if (type.kind === "Function") return {
    ...type,
    parameters: type.parameters.map((parameter) =>
      substituteResolvedType(parameter, replacements)
    ),
    result: substituteResolvedType(type.result, replacements),
    span,
  };
  if (type.kind === "Union" || type.kind === "RecordDeclaration") {
    return { ...type, arguments: type.arguments.map((argument) => substituteResolvedType(argument, replacements)), span };
  }
  return { ...type, span };
}

/**
 * A resolved type with every `>->` read as its fixit, `->!` (Effects §4.4).
 *
 * An alias body §5.1.1 has already refused. The arrow denotes nothing, and
 * leaving it `"linked"` would let it acquire a meaning at a use site that hands
 * the signature a callback — so it reads as what the writer is being told to
 * write, exactly as it would with the fix applied: its constant, or, on a
 * callback's own arrow, that callback's colour.
 */
function constantifyLinkedArrows(annotation: Resolved.TypeAnnotation): Resolved.TypeAnnotation {
  const rebuild = (node: unknown): unknown => {
    if (node === null || typeof node !== "object") return node;
    if (Array.isArray(node)) return node.map(rebuild);
    const record = node as Record<string, unknown>;
    const copy: Record<string, unknown> = {};
    for (const [key, child] of Object.entries(record)) {
      copy[key] = key === "span" || key === "arrowSpan" ? child : rebuild(child);
    }
    if (copy.kind === "Function" && typeof copy.effect === "string" && isFollowing(copy.effect)) {
      const marks = constantMarks(copy.effect);
      copy.effect = marks.world ? marks.fail ? "bang" : "tilde" : "caret";
    }
    return copy;
  };
  return rebuild(annotation) as Resolved.TypeAnnotation;
}

/** The three contextual words whose glued spelling is a missing space, not a pattern. */
function contextualPatternSpacingMessage(name: string): string | undefined {
  if (name === "when") {
    return "a guard's `when` stands off the parenthesis; write `(…) when condition`";
  }
  if (name === "as") {
    return "an `as` pattern's `as` stands off the parenthesis; write `(…) as name`";
  }
  if (name === "derives") {
    return "a declaration's `derives` stands off the parenthesis; write `(…) derives (…)`";
  }
  return undefined;
}

/** A name with its first character uppercased, for a rewrite that prefixes it. */
function upperFirst(name: string): string {
  return name.slice(0, 1).toLocaleUpperCase() + name.slice(1);
}

/** A name with its first character lowercased, for a rewrite that prefixes it. */
function lowerFirst(name: string): string {
  return name.slice(0, 1).toLocaleLowerCase() + name.slice(1);
}
