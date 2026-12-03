/** Whole-project orchestration for Hexagon's acyclic relative module graph. */

import * as Diagnostics from "./support/diagnostics.js";
import { INTRINSIC_TYPE_ID_BASE, REPRESENTATION_RECORD_KEYS } from "./intrinsics.js";
import { ImportRepairs } from "./support/import-placement.js";
import { joinPath, relativePath, relativeSpecifier } from "./support/paths.js";
import { type MappedSource, pathUrl, sourceMapLink, sourceMapText } from "./emission/source-map.js";
import * as Source from "./support/source.js";
import type * as Parsed from "./syntax/parsed/index.js";
import type * as Resolved from "./syntax/resolved/index.js";
import type * as Typed from "./syntax/typed/index.js";
import type * as Core from "./syntax/core/index.js";
import type * as Emitted from "./emission/index.js";
import { lex } from "./passes/lexer/lexer.js";
import { applyLayout } from "./passes/layout/layout.js";
import { lawfulModuleName, parseFile } from "./passes/parser/parser.js";
import {
  bringersOf,
  displayModuleName,
  firstSegmentPackage,
  fullModuleName,
  moduleImportLine,
  moduleLayoutPath,
  resolveModuleName,
  STANDARD_LIBRARY,
  visiblePackages,
  wholeProgramFirstSegmentMessage,
  type FirstSegmentContext,
  type ImportRepair,
  type ModuleIndex,
  type ModuleResolution,
  type ProgramModule,
  type ProgramPackage,
} from "./packages.js";
import { internalNameInputs, moduleInterface, resolve } from "./passes/resolver/resolver.js";
import {
  check,
  homeCompanionOperations,
  type ProgramInstanceProvider,
  type ProgramOperation,
  writtenBindings,
  type WrittenView,
} from "./passes/checker/checker.js";
import { elaborate } from "./passes/elaborator/elaborator.js";
import {
  emitDeclarations,
  emitJavaScript,
  emittedModuleSpecifier,
  constraintHomeKey,
  type DictionaryHandlePlan,
  type DictionaryHandleTable,
  type NominalHome,
  nominalHomeKey,
  planDictionaryHandles,
  recordDictionaryHandles,
  runtimeDeclarationsText,
  runtimeGlobalsText,
  RUNTIME_DECLARATIONS_STEM,
  RUNTIME_WIRINGS,
} from "./passes/emitter/emitter.js";
import {
  fundamentalInstancesOf,
  fundamentalSeatsOf,
  planFundamentalSpecializations,
  preludeBoolUnion,
  type FundamentalInstances,
  type FundamentalType,
  type SpecializationPlan,
} from "./passes/emitter/specializations.js";
import type { ModuleImport, PreludeImport } from "./passes/resolver/resolver.js";
import type { RuntimeLocations } from "./passes/emitter/emitter.js";
import {
  LIBRARY_MODULES,
  PRELUDE_DATA_SEATS,
  PRELUDE_MODULES,
  PRIMITIVE_COMPANION_MODULES,
} from "./prelude.js";
import { RUNTIME_MODULES } from "./runtime-modules.js";
import { linkRegexBuilder, refusedLiteral, type RegexBuilder, type RegexGroup } from "./regex-literals.js";
import { deepFreeze } from "./support/deep-freeze.js";
import { isStackOverflow, NESTED_TOO_DEEPLY } from "./support/stack-overflow.js";

/**
 * The runtime members with no seat of their own (`RuntimeModule.precedes`
 * absent), which are ordered with the library members by their imports.
 */
const UNSEATED_RUNTIME_MODULES: ReadonlySet<string> = new Set(
  RUNTIME_MODULES.filter(({ precedes }) => precedes === undefined).map(({ name }) => name),
);

export interface CompiledModule {
  readonly source: Source.File;
  /**
   * The module's **full name** (Packages §2.3) — its identity (Modules §1).
   * `Main`, `Render.Geometry`, `Hex.Option`.
   */
  readonly name: string;
  /**
   * Where this module's emitted files go, relative to the output root, as a
   * `.hex` path: the full name laid out as a path (Packages §6). The compiler's
   * internal address for the module, and what every emitted specifier is
   * computed from. Not a source path — a source file's name and place appear
   * nowhere in the output.
   */
  readonly path: string;
  readonly parsed: Parsed.Module;
  readonly resolved: Resolved.Module;
  readonly typed: Typed.Module;
  readonly core: Core.Module;
  readonly javascript: Emitted.JavaScript;
  /**
   * The map of `javascript` (`source-maps.md` §1), whose file a host writes as
   * `Name.js.map` beside `Name.js`. The last line of `javascript.text` links to
   * it by that name (§3).
   */
  readonly sourceMap: Emitted.SourceMap;
  readonly declarations: Emitted.Declarations;
  /**
   * Where this module's emission found each runtime module, so a host that
   * re-emits it (the Playground, for the JavaScript pane's private editions) gets
   * the same answer rather than the same-directory default.
   *
   * Carried rather than recomputed because only `compileProject` knows where
   * the runtime modules were injected, and a host that guessed would emit a
   * runtime module with no export list, or a consumer importing a path that
   * does not exist — both of which compile clean and fail at load.
   */
  readonly runtimes: RuntimeLocations;
  /**
   * The specifier this module spells the program's runtime module by (FFI Part 7
   * §1.2), source-form — carried for `runtimes`' reason exactly: only
   * `compileProject` knows the source common root and the stem §8.3's probe
   * settled there, and a host that re-emits the module (the Playground) would
   * otherwise write an import of a path that is not there.
   */
  readonly runtimeGlobalsSpecifier: string;
  /**
   * The prelude members this module sees as data only (Modules §11), carried
   * for `runtimes`' reason: a host that re-emits the module without them would
   * write a JavaScript import the data-only edge never makes — for the
   * prelude's early members, an import cycle through `Option.js`.
   */
  readonly dataOnlyHomes: ReadonlySet<string>;
  /**
   * The §8.3 copies of this module's exports that other modules' calls demand
   * (Zero-Cost Fundamental Exports), as `emitJavaScript`'s `copyDemand` takes
   * them; empty where none does. Carried for `runtimes`' reason: a host that
   * re-emits this module without them writes none of those copies, and every
   * importer that calls one then fails at load. It is what this compile's own
   * emissions demanded, so a host that re-emits the importers with other
   * options also adds the `JavaScript.copyDemands` its re-emissions report.
   */
  readonly copyDemand: ReadonlyMap<string, readonly (readonly FundamentalType[])[]>;
  /**
   * Which of this module's instances publish a public handle (FFI Part 9 §3),
   * carried for `runtimes`' reason: the plan reads other modules' answers, so
   * a host that re-emits this module (the Playground) passes it back rather
   * than emitting a JavaScript pane without the handles that ship.
   */
  readonly dictionaryHandles: DictionaryHandlePlan;
}

/** One explicitly selected source file and the modules it contributes. */
export interface CompiledRoot {
  readonly fileId: Source.FileId;
  readonly sourcePath: string;
  readonly modules: readonly Pick<CompiledModule, "name" | "path">[];
}

/** A module as emission leaves it, before `compileProject` writes its map. */
type EmittedModule = Omit<CompiledModule, "sourceMap">;

/**
 * One module through elaboration, before emission — `CompiledModule` minus the
 * two emitted artefacts and the data-only edges and copy demand their emission
 * read. See `checked` in `compileProject` for why the compile has a seam here at
 * all.
 */
type CheckedModule = Omit<
  CompiledModule,
  "javascript" | "sourceMap" | "declarations" | "dataOnlyHomes" | "copyDemand" | "dictionaryHandles"
>;

/**
 * The declaration surface needed to recognize providers without traversing an
 * unactivated implementation body. Headers and declaration order stay intact
 * so identities and signatures are the resolver's own; executable expressions
 * are replaced by recovery nodes that introduce no references.
 */
function recognitionProjection(module: Parsed.Module): Parsed.Module {
  const emptyBody = (value: Parsed.LambdaExpr): Parsed.LambdaExpr => ({
    ...value,
    body: { kind: "ErrorExpr", span: value.body.span },
  });
  const items = module.items.flatMap((item): Parsed.Item[] => {
    switch (item.kind) {
      case "Fun":
        return [{ ...item, value: emptyBody(item.value) }];
      case "Let":
      case "Var":
        return [{
          ...item,
          value: item.value.kind === "Lambda"
            ? emptyBody(item.value)
            : { kind: "ErrorExpr", span: item.value.span },
        }];
      case "ConstraintDeclaration":
        return [{
          ...item,
          members: item.members.map((member) => ({
            ...member,
            ...(member.defaultValue === undefined
              ? {}
              : { defaultValue: emptyBody(member.defaultValue) }),
          })),
        }];
      case "Honor":
        return [{
          ...item,
          members: item.members.map((member) => ({
            ...member,
            ...(member.value === undefined ? {} : { value: emptyBody(member.value) }),
          })),
        }];
      case "PatternDeclaration":
        return [{
          ...item,
          members: item.members.map((member) => ({
            ...member,
            ...(member.value === undefined ? {} : { value: emptyBody(member.value) }),
          })),
        }];
      case "ExprItem":
      case "LetPattern":
      case "ErrorItem":
        return [];
      default:
        return [item];
    }
  });
  return { ...module, items };
}

export interface CompiledProject {
  readonly modules: readonly CompiledModule[];
  /**
   * The checked tree of **every** module this compile checked, emitted or not.
   *
   * `modules` is the emitted closure, so a prelude companion nothing reached —
   * `Vector.hex` in a program that has not used a `Vector` yet — is absent
   * from it, while its members are still offered after `Vector.` and its types
   * still shown. An editor documenting those needs the declaring module's doc
   * blocks, and this is where they are. Nothing else reads it.
   */
  readonly typedModules: readonly Typed.Module[];
  /** Explicit roots, in request order; empty for the legacy whole-project request. */
  readonly roots: readonly CompiledRoot[];
  /**
   * The program's runtime declaration module (FFI Part 1 §8.3), or `undefined`
   * when no generated `.d.ts` mentions a `Hex.*` face.
   *
   * This is the first emission artefact belonging to no source file, which is
   * why it sits beside `modules` rather than inside one: the compiled project
   * was strictly per-module until §8.3 needed a program-scoped seat, and
   * obligation 3 is what grows it. The compile stays filesystem-free — the
   * artefact carries its intended path for a host to write it to. No host in
   * this repo does; see `Emitted.RuntimeDeclarations` for what that means.
   */
  readonly runtimeDeclarations: Emitted.RuntimeDeclarations | undefined;
  /**
   * The program's runtime module (FFI Part 7 §1.2), or `undefined` when no
   * module of it binds a runtime-vocabulary spelling or reads the runtime
   * record (FFI Part 11 §1).
   *
   * The seat beside `runtimeDeclarations`, sharing its stem and its program
   * scope, and independent of it: a program can owe either, both, or neither.
   * Unlike its type-only sibling this artefact is **executable** — a host that
   * materializes only source-derived modules loses every program importing it
   * at its first import, so an execution set must carry it like a prelude
   * module.
   */
  readonly runtimeGlobals: Emitted.RuntimeGlobals | undefined;
  /**
   * Algorithm S's candidate rows for the pre-registered constraints, read off
   * this program's prelude (#679, `fundamentalInstancesOf`).
   *
   * Carried out for the reason `CompiledModule.runtimes` is: a host that
   * re-emits a module — the Playground, for its JavaScript pane's private
   * editions — has to
   * plan the same editions the shipped emission planned, and only the compile
   * that ran the prelude can say which those are.
   */
  readonly fundamentalInstances: FundamentalInstances;
  /**
   * Each prelude module's seat view of those rows (`fundamentalSeatsOf`), which
   * a prelude module's own editions and every import of them are planned from.
   * Carried out for the same re-emitting host.
   */
  readonly fundamentalSeats: ReadonlyMap<string, FundamentalInstances>;
  readonly diagnostics: readonly Diagnostics.Diagnostic[];
  /**
   * *(`regex.md` §5, §8.)* The capturing groups of a pattern, read by the
   * program's own `Regex.Syntax`, the parser `compile` runs; `undefined` for a
   * pattern it refuses. Present where the program hands `compile` a literal,
   * for an editor to answer about the groups in it.
   */
  readonly regexGroups?: (pattern: string) => readonly RegexGroup[] | undefined;
  /**
   * *(`source-maps.md` §1.)* The map of `javascript`, an emission of `module`
   * that a host made again itself, as the Playground does to show previews:
   * `module.sourceMap` maps `module.javascript` only. Its sources are named as
   * this project names them.
   */
  readonly sourceMapOf: (module: CompiledModule, javascript: Emitted.JavaScript) => Emitted.SourceMap;
}

/**
 * What a host may tell the compiler about a project.
 *
 * Four are the *language's* — what a manifest says (Packages §2.1, §2.5) and
 * the closure a host resolved from it (§4.1). The fifth is a host trust
 * decision: which supplied declarations replace members of the compiler's
 * embedded standard library. Source text, path, and manifest metadata never
 * infer that trust (#843).
 *
 * File identity is **not** among them. A host numbers its own files from zero
 * and the members of `Hex` this compile weaves in take theirs from a reserved
 * range above every such number (`PRELUDE_ID_BASE`), so the two allocators
 * cannot meet and neither has to know about the other.
 */
export interface ProjectOptions {
  /**
   * Root-project source files whose declared modules seed compilation. Omission
   * preserves whole-project compilation. An explicit list must be non-empty.
   */
  readonly roots?: readonly Source.FileId[];
  /**
   * The project's manifest `name` (Packages §2.5), where it has one. A project
   * that is never published needs none: its own modules are addressed by their
   * declared names alone, and it never qualifies them by its own name.
   */
  readonly packageName?: string;
  /**
   * The Hexagon packages the project's manifest lists (Packages §2.1). A listed
   * name contributes to the **package set** — which Modules §2.2's first-segment
   * rule reads — whether or not `packages` below carries its source: a name the
   * host could not resolve is refused by the host's own report, and the module
   * rules read the set the manifests name.
   */
  readonly dependencies?: readonly string[];
  /**
   * The package names the **project's** own lookup answers with (Packages
   * §4.1's sense of *installed*): a superset of `dependencies`, and what
   * Modules §2.3's not-a-dependency report reads. Empty where a host runs no
   * lookup, which withholds that report and nothing else.
   */
  readonly installed?: ReadonlySet<string>;
  /**
   * The dependency closure, each package with its own `.hex` sources (Packages
   * §4.1, §5.1). The host assembles it — `validatePackageSet` over the edges its
   * lookup answered — and the compiler compiles the graph whole, across
   * packages, exactly as it compiles a project's own modules.
   *
   * Each package's files are seated under **that package's** name, so a
   * dependency's `module Geometry` is `Acme.Geometry` (§2.3) and emits under
   * `Acme/` (§6); its imports resolve against **its** visible set (§3.1), which
   * is why the record travels beside the files rather than a name alone.
   */
  readonly packages?: readonly ProjectPackage[];
  /**
   * Declared module identities whose supplied root-project sources the host
   * trusts to replace the compiler's embedded `Hex` members.
   *
   * A requested name must be in the embedded inventory and have exactly one
   * matching supplied declaration. The replacement inherits that registered
   * member's existing prelude, runtime, or library role; this option creates no
   * role or privilege of its own. Hosts should leave it absent for ordinary
   * projects. Its sole current customer is the standard library compiling its
   * own sources.
   */
  readonly trustedStandardLibraryModules?: ReadonlySet<string>;
  /**
   * The project's directory, the one its manifest stands in or the one the host
   * compiles as the project (Packages §2.2, §2.5), spelled as the files' paths
   * are. An assertion's report names its file's path from here (Exceptions
   * §8.7). Absent where a host supplies sources with no files, whose paths are
   * then the names the reports give them.
   */
  readonly directory?: string;
  /**
   * The directory the host writes the emitted files under, spelled as
   * `directory` is: from the same root, with no `.` or `..` segment. A module's source map names a file of the project by its
   * path from the map's own directory (`source-maps.md` §1), and this is what
   * that path is counted from. Where either is absent, the map names the
   * project's files as it names every other source, by `hex:///` and the name
   * an assertion's report gives them, and carries their text.
   */
  readonly outputDirectory?: string;
}

/**
 * Every registered member of the compiler's embedded standard library.
 *
 * A host compiling the standard library's own sources uses these identities
 * for `trustedStandardLibraryModules`; keeping the inventory here means a host
 * can grant the registered set without maintaining a second list that drifts.
 */
export const STANDARD_LIBRARY_MODULE_NAMES: readonly string[] = Object.freeze([
  ...PRELUDE_MODULES,
  ...RUNTIME_MODULES,
  ...LIBRARY_MODULES,
].map(({ name }) => name));

/** One package of the closure, as a host hands it in. */
export interface ProjectPackage {
  readonly record: ProgramPackage;
  readonly files: readonly Source.File[];
  /** The package's directory, as `ProjectOptions.directory` is the project's. */
  readonly directory?: string;
}

/** One module of the program, as `compileProject` addresses it. */
interface Unit {
  readonly source: Source.File;
  readonly parsed: Parsed.Module;
  readonly packageName: string | undefined;
  readonly declaredName: string;
  readonly fullName: string;
  /** The canonical layout path — this module's address (Packages §6). */
  readonly path: string;
  readonly injected: "prelude" | "runtime" | "library" | undefined;
  /** Seat in the injected order, for §5.5's visible-prefix slice. */
  readonly seat: number | undefined;
}

/**
 * The checked and emitted standard library, kept between compiles for the life
 * of the process — the compiler's **one piece of process state**. (One thing
 * rides on it: the resolver's `moduleInterface` memo is keyed by a resolved
 * tree, so a cached seat's interface outlives the compile that built it too.)
 *
 * Every program is compiled with all of `Hex` (#829), and nothing about those
 * members depends on the program: prelude and runtime modules have fixed
 * visibility seats, while ordinary library members follow their explicit
 * import dependencies. Their identities — symbols,
 * unions, records, extern types, and the files they are read from — are minted
 * in a reserved range above anything a project can spend, so a project's own
 * ids and spans are what a compile with no standard library would have given
 * it. Re-parsing and re-checking them for every compile was therefore the same
 * work producing the same answer, and most of what a compile cost.
 *
 * The memo is here rather than in something a host passes because it is not a
 * decision a host has to make: it changes no answer, so nothing about it
 * belongs in `ProjectOptions`. `compileProject` stays **observably pure** —
 * same inputs, same diagnostics, same emitted text byte for byte — and that is
 * a claim with a test rather than an argument: `standard-library-cache.test.ts`
 * deep-freezes every cached structure, `Map` and `Set` mutators included, and
 * compiles a corpus of programs against the frozen prefix.
 *
 * ## One chain, never a set of alternatives
 *
 * Seat *i* is reusable while the injected list's **file and text** at every
 * seat 0..*i* are the ones the entry was built from. That is exactly what a
 * trusted replacement (#969) changes, and it changes it where the language
 * already says: the replacement re-seats its own member and everything after
 * it. A host alternating between two trusted sets rebuilds the tail each time,
 * which is the accepted price of a single chain — there is no second cached
 * world to get out of step with the first.
 *
 * ## Clean seats only
 *
 * A seat that produced a diagnostic is not kept, and neither is anything after
 * it. Diagnostics are *mutated* after a compile — `validatePatternFixes` prunes
 * the fixes it could not prove — so a shared one is precisely the sharing this
 * memo must not do. The shipped standard library compiles clean, which is what
 * makes the rule free; a pin says so, because on the day that stops being true
 * the cache would otherwise turn itself off in silence.
 */
interface StandardLibrarySeat {
  /**
   * What this seat was built from. The **text** is the seat's content and the
   * file is its identity: a trusted replacement whose text matched the embedded
   * member's would still carry every span into the host's own file, so both are
   * compared. The layout **address** goes with them, and it is the whole of what
   * a project's package name changes for an injected module: a project named
   * `Hex` elides that segment (Packages §6), so the same source text lands at a
   * different address and every specifier and `declaringPath` in its tree
   * differs. Keyed by the address rather than by the name, one chain serves
   * every project a process compiles — which matters because a language server
   * opens an `AnalysisSession` per project directory, and a multi-root
   * workspace whose projects are differently named would otherwise discard the
   * whole chain on every switch between them.
   */
  readonly fileId: number;
  readonly sourcePath: string;
  readonly text: string;
  readonly path: string;
  /**
   * Everything through elaboration, minus the one field that is not a fact
   * about this module: `runtimeGlobalsSpecifier` is spelled against the stem
   * §8.3's probe settled for *the program*, so it is recomputed per compile.
   */
  readonly checked: Omit<CheckedModule, "runtimeGlobalsSpecifier">;
  /** The four injected id allocators as they stood after this seat. */
  readonly bases: InjectedIdBases;
  /**
   * This seat's emission, by the runtime declaration stem — the one input to an
   * injected module's emission that the program decides (FFI Part 1 §8.3).
   * Everything else emission is handed here is prelude-derived: `runtimes` are
   * the injected modules' own addresses, `nominalHomes` can only be asked about
   * a nominal this module can name, and `fundamentalInstances` is read off the
   * prelude — which is why an entry's emission is reused only when the *whole*
   * injected prefix was, that table being a fact about all of it.
   *
   * Bounded at `EMISSION_STEMS`, oldest first: a stem is a fact about the
   * program, so this map would otherwise grow once per distinct stem a process
   * ever compiles, for every seat, and an emitted member is not small. Two is
   * the realistic maximum — a host that compiles a project owning a root
   * `Hex.hex` alongside ones that do not alternates `hex` and `hex1` — and a
   * third stem costs the recomputation the cache was never promising to avoid.
   */
  readonly emission: Map<string, EmittedSeat>;
  /**
   * This seat's handle plan (FFI Part 9 §3). A function of the module and the
   * seats before it, so a compile that reuses the prefix reuses it too rather
   * than planning the standard library again on every keystroke.
   */
  readonly handles: DictionaryHandlePlan;
}

/**
 * How many runtime-declaration stems one seat keeps emissions for; see
 * `StandardLibrarySeat.emission`.
 */
const EMISSION_STEMS = 2;

interface EmittedSeat {
  readonly javascript: Emitted.JavaScript;
  readonly declarations: Emitted.Declarations;
}

/** The reserved-range allocators, carried across compiles with their seat. */
interface InjectedIdBases {
  readonly symbol: number;
  readonly union: number;
  readonly record: number;
  readonly externType: number;
}

/** The chain, keyed seat by seat; see `StandardLibrarySeat`. */
let cachedSeats: readonly StandardLibrarySeat[] = [];
/**
 * Each data-seat member's source text as the chain was built against it
 * (Modules §5.5). Its union is checked ahead of every seat, so the identities
 * the whole chain is numbered from are a function of this text.
 */
let cachedDataSeatTexts: ReadonlyMap<string, string> = new Map();
/** Whether cached structures are frozen on the way in — the pin's hook. */
let freezingCachedSeats = false;

const statistics = {
  compiles: 0,
  seatsChecked: 0,
  seatsReused: 0,
  seatsParsed: 0,
  seatsEmitted: 0,
  emissionsReused: 0,
};

/** What `standardLibraryCacheStatistics` answers. */
export interface StandardLibraryCacheStatistics {
  /**
   * Host-requested compiles that had an injected list to look the chain up
   * with. `validatePatternFixes` compiles again from inside one of these, and
   * those re-entries are not counted: how many of them a refusal's fixes need
   * is a fact about the fixes, not about what the host asked for.
   */
  readonly compiles: number;
  /**
   * Seats resolved, checked and elaborated.
   *
   * This counter and the four below it are over **passes across the injected
   * list**, which is a denominator `compiles` deliberately does not share: the
   * `validatePatternFixes` re-entries that field excludes are counted here,
   * because what these answer is how much work the chain saved, and a
   * re-entry's work is work.
   */
  readonly seatsChecked: number;
  /** Seats taken from the chain instead. */
  readonly seatsReused: number;
  /** Embedded members lexed and parsed; one whose tree the chain holds is not. */
  readonly seatsParsed: number;
  readonly seatsEmitted: number;
  readonly emissionsReused: number;
  /** How many seats the chain holds now. */
  readonly seats: number;
}

/**
 * The cache's counters, for the tests alone (`architecture/testing.md` §11).
 *
 * "The standard library is checked once per process" is a **count**, not a
 * duration: §8 forbids wall-clock thresholds in correctness tests, and a
 * counter says the thing the timing was standing in for.
 */
export function standardLibraryCacheStatistics(): StandardLibraryCacheStatistics {
  return { ...statistics, seats: cachedSeats.length };
}

/**
 * Empties the chain, for the tests alone.
 *
 * `freezeEntries` makes every structure the cache keeps — trees, interfaces,
 * emitted artefacts, `Map` and `Set` contents — refuse mutation, which is how
 * the purity claim above is pinned rather than asserted. It is off in every
 * shipped configuration: freezing the standard library on each chain build
 * costs more than the chain saves, and the pin only needs it once.
 */
export function resetStandardLibraryCache(
  options: { readonly freezeEntries?: boolean } = {},
): void {
  cachedSeats = [];
  cachedDataSeatTexts = new Map();
  freezingCachedSeats = options.freezeEntries === true;
  statistics.compiles = 0;
  statistics.seatsChecked = 0;
  statistics.seatsReused = 0;
  statistics.seatsParsed = 0;
  statistics.seatsEmitted = 0;
  statistics.emissionsReused = 0;
}

/** The leading seats this compile may take as they stand. */
function reusableStandardLibrary(injected: readonly Unit[]): readonly StandardLibrarySeat[] {
  let count = 0;
  while (count < cachedSeats.length && count < injected.length) {
    const unit = injected[count]!;
    if (
      !standardLibrarySeatHolds(
        cachedSeats[count]!,
        Number(unit.source.id),
        unit.source.path,
        unit.source.text,
        unit.path,
      )
    ) break;
    count += 1;
  }
  // A data seat's union (Modules §5.5) is checked ahead of every seat. The
  // identities it spends are the base every seat's own start from, so a member
  // whose text changed invalidates the whole chain; and the seats between the
  // data seat and the member's own read the union's declaration, so a member
  // supplied from another file invalidates them too.
  for (const { name, before } of PRELUDE_DATA_SEATS) {
    const full = injected.findIndex(({ declaredName }) => declaredName === name);
    const early = injected.findIndex(({ declaredName }) => declaredName === before);
    if (full < 0 || early < 0 || count === 0) continue;
    const unit = injected[full]!;
    if (cachedDataSeatTexts.get(name) !== unit.source.text) {
      count = 0;
      continue;
    }
    if (count <= early || count > full) continue;
    const cached = cachedSeats[full];
    if (
      cached === undefined ||
      !standardLibrarySeatHolds(
        cached,
        Number(unit.source.id),
        unit.source.path,
        unit.source.text,
        unit.path,
      )
    ) count = early;
  }
  return cachedSeats.slice(0, count);
}

/**
 * Whether a seat was built from exactly this file at exactly this address —
 * `StandardLibrarySeat`'s key, with one writer.
 *
 * Read from the four fields rather than from a `Unit`, because `gatherModules`
 * asks it before it has built either the `Source.File` or the tree.
 */
function standardLibrarySeatHolds(
  seat: StandardLibrarySeat,
  fileId: number,
  sourcePath: string,
  text: string,
  path: string,
): boolean {
  return fileId === seat.fileId && sourcePath === seat.sourcePath && text === seat.text &&
    path === seat.path;
}

/**
 * The file and tree the chain already holds for an embedded member at this
 * seat, when it is the same file at the same address.
 *
 * Parsing is a function of the file alone, so this is read per seat rather than
 * along the reusable prefix: a member after a rebuilt one is re-checked, but it
 * is not re-lexed and re-parsed. Only the **embedded** members are asked —
 * a trusted replacement's file is one of the project's own, parsed for the
 * project's sake whatever the chain says.
 */
function cachedInjectedMember(
  index: number,
  fileId: number,
  sourcePath: string,
  text: string,
  path: string,
): { readonly source: Source.File; readonly parsed: Parsed.Module } | undefined {
  // Parsing depends on the source, not on its place in the dependency order.
  // An edited trusted library import can move an embedded member to another
  // cache seat without requiring its source to be parsed again.
  const seat = cachedSeats[index] !== undefined &&
      standardLibrarySeatHolds(cachedSeats[index]!, fileId, sourcePath, text, path)
    ? cachedSeats[index]
    : cachedSeats.find((candidate) =>
      standardLibrarySeatHolds(candidate, fileId, sourcePath, text, path)
    );
  if (seat === undefined) {
    return undefined;
  }
  return { source: seat.checked.source, parsed: seat.checked.parsed };
}

/**
 * Replaces the chain with this compile's injected prefix, stopping at the first
 * seat that reported anything.
 *
 * Reused seats are carried over rather than rebuilt, so a seat's tree is the
 * one object for as long as its text is — which is what the frozen-prefix pin
 * is freezing, and what keeps the `moduleInterface` memo alive across compiles.
 */
function rememberStandardLibrary(
  injected: readonly Unit[],
  compiled: ReadonlyMap<string, EmittedModule>,
  bases: readonly (InjectedIdBases | undefined)[],
  runtimeBasename: string,
  reused: readonly StandardLibrarySeat[],
  copied: ReadonlySet<string>,
): void {
  const seats: StandardLibrarySeat[] = [];
  for (const unit of injected) {
    const index = unit.seat!;
    const module = compiled.get(unit.path);
    const basis = bases[index];
    if (module === undefined || basis === undefined) break;
    if (
      module.typed.diagnostics.length > 0 || module.javascript.diagnostics.length > 0 ||
      module.declarations.diagnostics.length > 0
    ) break;
    const seat = reused[index] ?? newStandardLibrarySeat(unit, module, basis);
    // An emission carrying §8.3 copies is this program's, not the seat's: the
    // copies are the ones its calls demanded. The seat keeps whatever
    // copy-free emission it already had, and is re-emitted for any program
    // that demands copies of it. An emission holding a `compile` literal is
    // never kept either: each compile builds it afresh (`regex.md` §8).
    if (!copied.has(unit.path) && module.javascript.regexLiterals.length === 0) {
      seat.emission.set(
        runtimeBasename,
        keep({ javascript: module.javascript, declarations: module.declarations }),
      );
    }
    // Oldest first, `Map` iteration order being insertion order. Which one goes
    // is not the caveat worth stating — an LRU of two over three keys misses
    // exactly as often — the **bound** is: a host rotating three distinct stems
    // finds no seat's emission for the stem it asks for, and re-emits the whole
    // injected list on every compile.
    while (seat.emission.size > EMISSION_STEMS) {
      seat.emission.delete(seat.emission.keys().next().value!);
    }
    seats.push(seat);
  }
  cachedSeats = seats;
  cachedDataSeatTexts = new Map(PRELUDE_DATA_SEATS.flatMap(({ name }) => {
    const member = injected.find(({ declaredName }) => declaredName === name);
    return member === undefined ? [] : [[name, member.source.text] as const];
  }));
}

/** A compiled injected module read back as the seat the chain keeps of it. */
function newStandardLibrarySeat(
  unit: Unit,
  module: EmittedModule,
  bases: InjectedIdBases,
): StandardLibrarySeat {
  // The interface is what consumers are actually handed, and the
  // `moduleInterface` memo makes it one object for every compile that reuses
  // this seat — so it is sealed here, with the tree it reads below.
  keep(moduleInterface(module.resolved));
  return {
    fileId: Number(unit.source.id),
    sourcePath: unit.source.path,
    text: unit.source.text,
    path: unit.path,
    checked: keep({
      source: module.source,
      name: module.name,
      path: module.path,
      parsed: module.parsed,
      resolved: module.resolved,
      typed: module.typed,
      core: module.core,
      runtimes: module.runtimes,
    }),
    bases,
    emission: new Map<string, EmittedSeat>(),
    handles: keep(module.dictionaryHandles),
  };
}

/** The one door everything the cache keeps goes through; see `freezeEntries`. */
function keep<T>(value: T): T {
  return freezingCachedSeats ? deepFreeze(value) : value;
}

/**
 * FFI Part 7 §2.4 rung 5's table, filled from one module's own items.
 *
 * Read from the module's **items**, never from `resolved.unions` and its
 * siblings: those carry the imported copies too, so every module that named a
 * type would claim to be its home.
 *
 * One writer, because a seat taken from the cache has to fill the program's
 * tables exactly as checking it would have. Two copies of this walk is how the
 * two routes come to disagree.
 */
function recordNominalHomes(
  resolved: Resolved.Module,
  path: string,
  nominalHomes: Map<string, NominalHome>,
): void {
  for (const item of resolved.items) {
    if (item.kind === "Union" && item.exported) {
      nominalHomes.set(nominalHomeKey("union", Number(item.union)), { name: item.name, path });
    } else if (item.kind === "RecordDeclaration" && item.exported) {
      nominalHomes.set(nominalHomeKey("record", Number(item.record)), { name: item.name, path });
    } else if (item.kind === "ExternBlock") {
      for (const declaration of item.declarations) {
        if (declaration.kind !== "ExternType" || !declaration.exported) continue;
        nominalHomes.set(
          nominalHomeKey("externType", Number(declaration.externType)),
          { name: declaration.localName, path },
        );
      }
    } else if (
      item.kind === "ConstraintDeclaration" && item.exported && item.impliedTypes.length === 0
    ) {
      // FFI Part 9 §7.1: an extending constraint's interface names its base's
      // `Base.Dictionary<a>`, imported from the base's home by identity. The
      // bases ride along, so an importer can tell whether this constraint's
      // own interface was published (`publishedIdentities`).
      nominalHomes.set(constraintHomeKey(item.identity), {
        name: item.name,
        path,
        bases: item.baseConstraintIdentities,
      });
    }
  }
}

/**
 * Method Syntax §4.2's companion operations this module contributes (#585).
 *
 * The schemes are the module's published ones, taken beside the symbols rather
 * than left for a consumer to look up: the operations that need the table most
 * are the ones no consumer imported, so no consumer holds their schemes either.
 *
 * `recordNominalHomes`' sibling, and one writer for the same reason.
 */
function recordCompanionOperations(
  resolved: Resolved.Module,
  typed: Typed.Module,
  path: string,
  programOperations: Map<string, Map<string, ProgramOperation>>,
): void {
  const ownOperations = homeCompanionOperations(resolved);
  // Computed once, and only where there is something to name: §8.2's added
  // import is written from the exporter's own spellings, and this is the
  // enumeration every written import already travels with.
  if (ownOperations.size === 0) return;
  const publishedSchemes = new Map(typed.symbols.map(({ id, scheme }) => [id, scheme]));
  const ownInternalNames = internalNameInputs(moduleInterface(resolved));
  for (const [subject, operations] of ownOperations) {
    let seats = programOperations.get(subject);
    if (seats === undefined) {
      seats = new Map();
      programOperations.set(subject, seats);
    }
    for (const [name, symbol] of operations) {
      const scheme = publishedSchemes.get(symbol.id);
      if (scheme === undefined) continue;
      seats.set(name, { symbol, scheme, path, internalNames: ownInternalNames });
    }
  }
}

/** Indexes resolved operation ownership before any full body is checked. */
function recordCompanionOperationProviders(
  resolved: Resolved.Module,
  path: string,
  programOperations: Map<string, Map<string, ProgramOperation>>,
): void {
  const ownInternalNames = internalNameInputs(moduleInterface(resolved));
  for (const [subject, operations] of homeCompanionOperations(resolved)) {
    const seats = programOperations.get(subject) ?? new Map<string, ProgramOperation>();
    programOperations.set(subject, seats);
    for (const [name, symbol] of operations) {
      seats.set(name, { symbol, path, internalNames: ownInternalNames });
    }
  }
}

/** Resolved instance heads, without dictionaries or evidence activation. */
function homeInstanceProviders(
  resolved: Resolved.Module,
  path: string,
): readonly ProgramInstanceProvider[] {
  return moduleInterface(resolved).instances.flatMap((instance) =>
    instance.declaringPath === path
      ? [{
        identity: instance.identity,
        constraint: instance.constraint,
        constraintIdentity: instance.constraintIdentity,
        typeParameters: instance.typeParameters,
        subject: instance.subject,
        path,
        span: instance.span,
      }]
      : []
  );
}

/**
 * Compiles every supplied file in dependency-first order without filesystem access.
 *
 * A program nested so deeply that a pass runs out of stack is answered with
 * one report and no module (`support/stack-overflow.ts`, #1318): the compiler
 * never throws on a program, whatever the host's stack.
 */
export function compileProject(
  files: readonly Source.File[],
  options: ProjectOptions = {},
): CompiledProject {
  const progress: CompileProgress = {};
  try {
    return compileProjectWith(files, options, progress);
  } catch (error) {
    if (!isStackOverflow(error)) throw error;
    return nestedTooDeeply(files, options, progress);
  }
}

/**
 * The host's file a compile was working on, and the module in it once the
 * file is parsed, kept for the report a stack overflow becomes.
 */
interface CompileProgress {
  file?: Source.File;
  module?: Parsed.Module | undefined;
}

/**
 * What a compile that ran out of stack answers: no module, and one report at
 * the header of the module it was working on (`module Name`). While a file is
 * parsed, that is the file's first header; where the compile was working on
 * none of the host's files (a member of `Hex`, or between files), its first
 * file's.
 */
function nestedTooDeeply(
  files: readonly Source.File[],
  options: ProjectOptions,
  progress: CompileProgress,
): CompiledProject {
  const working = progress.file !== undefined && Number(progress.file.id) < PRELUDE_ID_BASE;
  const file = working ? progress.file : files[0];
  const module = working ? progress.module : undefined;
  let primary: Source.Span = {
    fileId: file?.id ?? Source.fileId(0),
    start: { offset: 0, line: 0, column: 0 },
    end: { offset: 0, line: 0, column: 0 },
  };
  if (module !== undefined) {
    primary = file!.span(module.span.start.offset, module.name.span.end.offset);
  } else if (file !== undefined) {
    // The first header, read off the text: the file may not have parsed.
    const header = /module\s+[^\s;]+/u.exec(file.text);
    if (header !== null) primary = file.span(header.index, header.index + header[0].length);
  }
  return {
    modules: [],
    typedModules: [],
    roots: [...new Set((options.roots ?? []).map(Number))].flatMap((id) => {
      const root = files.find((each) => Number(each.id) === id);
      return root === undefined ? [] : [{ fileId: root.id, sourcePath: normalizePath(root.path), modules: [] }];
    }),
    runtimeDeclarations: undefined,
    runtimeGlobals: undefined,
    fundamentalInstances: new Set(),
    fundamentalSeats: new Map(),
    diagnostics: [{ severity: "error", message: NESTED_TOO_DEEPLY, primary }],
    // A project that emitted no module has no source to name.
    sourceMapOf: (module) => ({
      kind: "SourceMap",
      text: sourceMapText(module.path.slice(module.path.lastIndexOf("/") + 1, -".hex".length) + ".js", [], () => undefined),
    }),
  };
}

function compileProjectWith(
  files: readonly Source.File[],
  options: ProjectOptions,
  progress: CompileProgress,
): CompiledProject {
  const diagnostics = new Diagnostics.Bag();
  const projectPackage: ProgramPackage = {
    name: options.packageName,
    dependencies: options.dependencies ?? [],
    installed: options.installed ?? new Set(),
  };
  const normalize = (file: Source.File): Source.File =>
    file.path === normalizePath(file.path)
      ? file
      : new Source.File(file.id, normalizePath(file.path), file.text);
  const sourceFiles = files.map(normalize);
  const dependencyPackages = (options.packages ?? []).map(({ record, files: given }) => ({
    record,
    files: given.map(normalize),
  }));
  const directories = new Map<string | undefined, string | undefined>([
    ...(options.packages ?? []).map(({ record, directory }) => [record.name, directory] as const),
    [options.packageName, options.directory],
  ]);
  /**
   * Where an assertion's report says a module's file is (Exceptions §8.7): its
   * path from its package's directory, never from the machine's own, under its
   * package's name where that package is not the project — the standard
   * library's under `Hex/`, as its emitted modules are laid out (Packages §6).
   */
  const placeOf = (unit: Unit): string => {
    if (unit.injected !== undefined) {
      return `${STANDARD_LIBRARY}/${unit.declaredName.replaceAll(".", "/")}.hex`;
    }
    const directory = directories.get(unit.packageName);
    const path = unit.source.path;
    const within = directory === undefined
      ? undefined
      : directory.endsWith("/") ? directory : `${directory}/`;
    const relative = within !== undefined && path.startsWith(within)
      ? path.slice(within.length)
      : path.replace(/^\/+/u, "");
    return unit.packageName === options.packageName ? relative : `${unit.packageName}/${relative}`;
  };
  const requestedRootIds = options.roots === undefined
    ? undefined
    : [...new Set(options.roots.map(Number))];
  if (requestedRootIds?.length === 0) {
    throw new RangeError("`ProjectOptions.roots` must contain at least one source file identity");
  }
  const sourceIds = new Set(sourceFiles.map(({ id }) => Number(id)));
  for (const id of requestedRootIds ?? []) {
    if (sourceIds.has(id)) continue;
    throw new RangeError(
      `\`ProjectOptions.roots\` contains unknown root file identity ${id}; ` +
        "roots must identify files in compileProject's first argument",
    );
  }
  // The reserved range is the compiler's, and a host that spent from it would
  // put one of its files on an injected module's number — one file to
  // everything downstream, the later silently shadowing the earlier. That is
  // host misuse rather than a program error, so it is refused the way
  // `Source.fileId` refuses a negative one, and not as a diagnostic about a
  // program that may be perfectly good.
  for (const file of [...sourceFiles, ...dependencyPackages.flatMap(({ files: own }) => own)]) {
    if (Number(file.id) < PRELUDE_ID_BASE) continue;
    throw new RangeError(
      `\`${file.path}\` was handed the file identity ${Number(file.id)}; a host's ` +
        `file identities must be below ${PRELUDE_ID_BASE}, which is where the ` +
        "members of `Hex` this compile weaves in take theirs",
    );
  }
  /**
   * Every package a module can resolve in, by name (Packages §3.1). `Hex` sees
   * itself and nothing else — its prelude visibility is Modules §5.5's
   * ordered prefix, applied where the module is compiled — and a package the
   * host named but did not describe answers with the empty set rather than with
   * the project's, which would let a dependency import what the project lists.
   */
  const packagesByName = new Map<string | undefined, ProgramPackage>([
    [projectPackage.name, projectPackage],
    [STANDARD_LIBRARY, { name: STANDARD_LIBRARY, dependencies: [], installed: new Set() }],
  ]);
  for (const { record } of dependencyPackages) {
    if (record.name === undefined || record.name === projectPackage.name) continue;
    packagesByName.set(record.name, record);
  }
  // One injected list, prelude and runtime members woven together, in the order
  // that makes each see the members before it and only those (Modules §5.5, and
  // `RuntimeModule.precedes` for what the runtime seats decide).
  const injectedModules = weaveInjected(PRELUDE_MODULES, RUNTIME_MODULES, LIBRARY_MODULES);
  const units = gatherModules(
    sourceFiles,
    projectPackage,
    dependencyPackages,
    injectedModules,
    options.trustedStandardLibraryModules ?? new Set(),
    diagnostics,
    progress,
  );
  let injectedUnits = units.filter(({ injected }) => injected !== undefined)
    .sort((left, right) => left.seat! - right.seat!);
  const preludeUnits = injectedUnits.filter(({ injected }) => injected === "prelude");
  const preludePaths = preludeUnits.map(({ path }) => path);
  const preludeSet = new Set(preludePaths);
  const runtimeModuleSet = new Set(
    injectedUnits.filter(({ injected }) => injected === "runtime").map(({ path }) => path),
  );
  /**
   * The rest of the package `Hex` (`LIBRARY_MODULES`) — compiled with the
   * program, emitted only where the program reaches it (Packages §6).
   *
   * Held apart from `preludeSet` because the two facts it decides are opposite
   * ones: a prelude member is in **bare scope** and a library module is not
   * (Modules §5.5's set is closed), while both are alike in the one respect the
   * emission filter reads — a `Hex` module the program never touched writes no
   * file.
   */
  const libraryModuleSet = new Set(
    injectedUnits.filter(({ injected }) => injected === "library").map(({ path }) => path),
  );
  /**
   * Where each wired runtime module was seated, by declared name. A wiring whose
   * module is absent from the project — which is only an empty project — has no
   * entry, and emission falls back to the same-directory default.
   *
   * **Driven by `RUNTIME_WIRINGS`, so the two lists have to agree**: a
   * `RUNTIME_MODULES` member with no wiring row is injected, compiled and
   * emitted, and then silently loses its path here — every importer spelling the
   * same-directory default instead, which is the wrong file from any module
   * below the root. `hex-package.test.ts` holds the two lists together member
   * for member so that absence is a red test rather than a bad specifier.
   */
  const runtimeModulePathsByName = new Map(
    RUNTIME_WIRINGS.flatMap(({ name }) => {
      const unit = injectedUnits.find(({ injected, declaredName }) =>
        injected === "runtime" && declaredName === name
      );
      return unit === undefined ? [] : [[name, unit.path] as const];
    }),
  );
  // The runtime declaration module's stem, settled before any module is emitted
  // because every importer has to spell the same one (FFI Part 1 §8.3).
  const runtimeBasename = runtimeDeclarationsBasename(units);
  const sourcePaths = new Set(
    [...sourceFiles, ...dependencyPackages.flatMap(({ files: given }) => given)]
      .map(({ path }) => path),
  );
  // The index reads every unit — its two rules are about the *set*, and a unit
  // that loses its address still has to draw the duplicate report that says so.
  const index = moduleIndexOf(units, diagnostics, projectPackage, packagesByName);
  const seated = seatOneUnitPerAddress(units);
  const byPath = new Map(seated.map((unit) => [unit.path, unit]));
  const pathByFullName = new Map(seated.map((unit) => [unit.fullName, unit.path]));
  const parsed = new Map(seated.map((unit) => [unit.path, unit.parsed]));
  const sources = new Map(seated.map((unit) => [unit.path, unit.source]));
  // Unknown suffix diagnostics need the program's export-name inventory before
  // dependency-ordered checking has necessarily reached the exporting module.
  // Faces still come only from checked homes; this index carries names and
  // module identities solely for package-valid import suggestions.
  const patternExports = new Map<string, string[]>();
  for (const unit of seated) {
    for (const item of unit.parsed.items) {
      if (item.kind !== "PatternDeclaration" || !item.exported) continue;
      const modules = patternExports.get(item.name.text) ?? [];
      if (!modules.includes(unit.fullName)) modules.push(unit.fullName);
      patternExports.set(item.name.text, modules);
    }
  }

  /**
   * The edges each module's imports name, keyed by the **written spelling** —
   * the key `resolve` reads them back by (Modules §2.3). A written name that
   * resolved to nothing has no entry: it was refused here, where the package
   * set is known, and binds no alias (§5.2).
   */
  const importEdges = new Map<string, Map<string, string>>();
  const importDiagnostics = new Map<string, Diagnostics.Diagnostic[]>();
  const addImportDiagnostic = (path: string, diagnostic: Diagnostics.Diagnostic): void => {
    const own = importDiagnostics.get(path) ?? [];
    own.push(diagnostic);
    importDiagnostics.set(path, own);
  };
  for (const unit of seated) {
    const edges = new Map<string, string>();
    importEdges.set(unit.path, edges);
    for (const item of unit.parsed.items) {
      if (
        (item.kind === "ExternBlock" || item.kind === "ExternImport") &&
        (item.specifier.startsWith("./") || item.specifier.startsWith("../")) &&
        sourcePaths.has(resolveSpecifier(unit.source.path, item.specifier))
      ) {
        addImportDiagnostic(unit.path, {
          severity: "error",
          message: "use `import` for Hexagon modules; `extern from` is for foreign JavaScript",
          primary: item.span,
        });
        continue;
      }
      if (item.kind !== "Import") continue;
      if (edges.has(item.module.text)) continue;
      const resolution = resolveModuleName(item.module.text, packageOf(unit, packagesByName), index);
      if (resolution.kind === "Resolved") {
        edges.set(item.module.text, resolution.module.path);
        continue;
      }
      // A **derived** name is the parser's recovery of a refused head (Modules
      // §3.1): the line already carries its rewrite, and the module the
      // specifier's basename names may well not exist. Reporting it unresolved
      // would answer a question the author never asked.
      if (!item.module.declared) continue;
      addImportDiagnostic(unit.path, {
        severity: "error",
        message: unresolvedModuleMessage(item.module.text, resolution),
        primary: item.span,
        // The repair Packages §7 names is a line in `hexagon.json`, which the
        // compiler does not hold; the marker says which entry, and a host that
        // can write that manifest offers the edit.
        ...(resolution.kind === "NotADependency"
          ? { manifestDependency: { packageName: resolution.packageName } }
          : {}),
      });
    }
  }

  const requestedRoots = requestedRootIds === undefined
    ? []
    : requestedRootIds.map((id) => {
      const source = sourceFiles.find(({ id: candidate }) => Number(candidate) === id)!;
      return {
        fileId: source.id,
        sourcePath: source.path,
        units: seated.filter((unit) =>
          unit.packageName === projectPackage.name && Number(unit.source.id) === id
        ),
      };
    });
  const explicitRootPaths = requestedRoots.flatMap(({ units: own }) => own.map(({ path }) => path));
  const ordered: string[] = [];
  const visiting: string[] = [];
  const visited = new Set<string>();
  let injectedImportCycle = false;
  const visit = (path: string): void => {
    if (visited.has(path)) return;
    const cycleStart = visiting.indexOf(path);
    if (cycleStart >= 0) {
      if (visiting.slice(cycleStart).some((member) => byPath.get(member)?.injected !== undefined)) {
        injectedImportCycle = true;
      }
      const module = byPath.get(path);
      if (module !== undefined) {
        diagnostics.add({
          severity: "error",
          message: `import cycle: ${
            [...visiting.slice(cycleStart), path]
              .map((member) =>
                displayModuleName(byPath.get(member)?.fullName ?? member, module.packageName)
              )
              .join(" -> ")
          }`,
          primary: module.parsed.span,
        });
      }
      return;
    }
    const module = byPath.get(path);
    if (module === undefined) return;
    visiting.push(path);
    for (const target of importEdges.get(path)?.values() ?? []) visit(target);
    visiting.pop();
    visited.add(path);
    ordered.push(path);
  };
  const activationSeeds = requestedRootIds === undefined
    ? seated.map(({ path }) => path)
    : [...injectedUnits.map(({ path }) => path), ...explicitRootPaths];
  for (const path of activationSeeds) visit(path);
  const activePaths = new Set(ordered);

  // Recognition visits the remaining declarations after the activated graph.
  // Its diagnostics are deliberately not surfaced.
  const recognitionOrdered = [...ordered];
  const recognitionVisited = new Set(recognitionOrdered);
  const recognitionVisiting = new Set<string>();
  const visitRecognition = (path: string): void => {
    if (recognitionVisited.has(path) || recognitionVisiting.has(path)) return;
    if (!byPath.has(path)) return;
    recognitionVisiting.add(path);
    for (const target of importEdges.get(path)?.values() ?? []) visitRecognition(target);
    recognitionVisiting.delete(path);
    recognitionVisited.add(path);
    recognitionOrdered.push(path);
  };
  for (const unit of seated) visitRecognition(unit.path);

  // Prelude placement, and each seated runtime member's, is fixed by
  // `weaveInjected`. Ordinary library members have no bare-scope prefix of
  // their own, but an explicit import must be checked before its consumer, and
  // so must a runtime member with no seat (`RuntimeModule.precedes`), which may
  // import a library member (`regex.md` §6.1: the engine imports
  // `Regex.Syntax`). Give them their topological order here, before consulting
  // the cache or assigning visibility seats. The original discovery order
  // determines ties, through the DFS above.
  const injectedByPath = new Map(injectedUnits.map((unit) => [unit.path, unit]));
  const floats = (unit: (typeof injectedUnits)[number]): boolean =>
    unit.injected === "library" ||
    (unit.injected === "runtime" && UNSEATED_RUNTIME_MODULES.has(unit.declaredName));
  const fixedInjected = injectedUnits.filter((unit) => !floats(unit));
  const importOrdered = ordered.flatMap((path) => {
    const unit = injectedByPath.get(path);
    return unit !== undefined && floats(unit) ? [unit] : [];
  });
  // An unseated runtime member also comes before every library member whose
  // door rows lower to it (`RuntimeModule.consumers`): that edge is the
  // emitted JavaScript's alone, so the import order above cannot see it.
  const orderedLibrary = [...importOrdered];
  for (const module of RUNTIME_MODULES) {
    for (const consumer of module.consumers ?? []) {
      const runtimeAt = orderedLibrary.findIndex(({ declaredName }) => declaredName === module.name);
      const consumerAt = orderedLibrary.findIndex(({ declaredName }) => declaredName === consumer);
      if (runtimeAt > consumerAt && consumerAt >= 0) {
        const [runtime] = orderedLibrary.splice(runtimeAt, 1);
        orderedLibrary.splice(consumerAt, 0, runtime!);
      }
    }
  }
  // The move must not put a runtime member ahead of what it imports, which
  // the import order alone guaranteed: a defect in the lists, never the
  // program's, and refused rather than seated wrongly.
  for (const [at, unit] of orderedLibrary.entries()) {
    if (unit.injected !== "runtime") continue;
    for (const target of importEdges.get(unit.path)?.values() ?? []) {
      if (orderedLibrary.findIndex(({ path }) => path === target) > at) {
        throw new Error(`compiler defect: runtime module ${unit.declaredName} is seated before a module it imports`);
      }
    }
  }
  injectedUnits = [...fixedInjected, ...orderedLibrary].map((unit, seat) => ({ ...unit, seat }));
  /** Each injected path's seat, for the "sees only what precedes it" slice. */
  const injectedSeats = new Map(injectedUnits.map(({ path, seat }) => [path, seat!]));
  /** The leading injected seats this compile takes from the cache chain. */
  const reusableSeats = injectedUnits.length === 0 || injectedImportCycle
    ? []
    : reusableStandardLibrary(injectedUnits);
  // An emitted seat depends on the whole injected prefix's fundamental rows.
  const reusableEmission = injectedUnits.length > 0 &&
    reusableSeats.length === injectedUnits.length;
  if (injectedUnits.length > 0 && validatingPatternFixes === 0) statistics.compiles += 1;
  /** Each injected seat's id allocators, for the chain this compile leaves. */
  const seatBases: (InjectedIdBases | undefined)[] = [];
  // Prelude modules compile before their consumers, and their identities live in a
  // reserved high range so consumer ids stay stable whether or not a prelude is present.
  // The runtime modules sit among them on both counts, for the same reasons: a
  // module has to compile behind everything it sees, and a project's own symbol
  // ids must not shift because the compiler injects a trie the project may not
  // even reach.
  const injectedPaths = injectedUnits.map(({ path }) => path);
  for (const path of injectedPaths) {
    const index = ordered.indexOf(path);
    if (index >= 0) ordered.splice(index, 1);
    const recognitionIndex = recognitionOrdered.indexOf(path);
    if (recognitionIndex >= 0) recognitionOrdered.splice(recognitionIndex, 1);
  }
  ordered.unshift(...injectedPaths);
  recognitionOrdered.unshift(...injectedPaths);

  const compiled = new Map<string, EmittedModule>();
  /**
   * Every module through elaboration, before any of them is emitted.
   *
   * The compile is two passes over `ordered` rather than one, so that every
   * candidate table the specialization planner reads is complete before any
   * emission plans from it (#679). The fundamental instances a pre-registered
   * constraint holds are a fact about the **prelude**, not about what the module
   * being planned happens to see. A module outside the prelude plans from the
   * whole prelude's rows. A prelude module plans from its seat view, the rows
   * seated at or before it (Modules §5.5, `fundamentalSeatsOf`), and an
   * importer recomputes its plan (`planImportedSpecializations`) from that same
   * view, looked up by the exporter's name. Answering from what either module
   * imports instead would let an importer emit a call to a name the exporter
   * never published.
   *
   * The seat view is also what lets a prelude module **resolve** what it plans.
   * An edition at a primitive carries `Primitive` evidence that `#emitEvidence`
   * resolves from the emitting module's own channels, so a prelude module that
   * planned an edition at a fundamental whose companion sits after its own seat
   * would report a compiler defect. Planning from the seat rules that out:
   * `Hex.Vector`, seated before `Hex.String`, plans no `String` edition.
   * `conformance/derived-fundamental-candidates.test.ts` asserts the obligation
   * over every module a project emits.
   *
   * Nothing else moved across the boundary. The second pass reads only what the
   * first stored plus tables the first completed, and the one table emission
   * shared with the first pass — `nominalHomes` — is now complete for every
   * module rather than complete-as-far-as-this-one, which is a difference no
   * emission can see: a face can only carry a nominal declared in a module
   * compiled before it, imports being acyclic, so every entry a module could
   * reach was already there.
   */
  const checked = new Map<string, CheckedModule>();
  const resolvedModules = new Map<string, Resolved.Module>();
  interface ResolutionStage {
    readonly resolved: Resolved.Module;
    readonly repairs: ImportRepairs;
    readonly runtimeGlobalsSpecifier: string;
    readonly isInjected: boolean;
    readonly reused?: Omit<CheckedModule, "runtimeGlobalsSpecifier">;
  }
  const resolutionStages = new Map<string, ResolutionStage>();
  // Every nominal the program has resolved, dependencies first. `ordered` is a
  // topological order and imports are acyclic (Modules §8), so a declaration is
  // in here before anything that could name it — and, because a type reference
  // can only follow an import, no cross-module strongly-connected component can
  // form behind the analysis's back. Only the variance analysis reads it; see
  // `Declarations` in `passes/checker/variance.ts` for why one module's own view
  // is the wrong source.
  const programNominals: { unions: Resolved.Union[]; records: Resolved.RecordDeclaration[] } = {
    unions: [],
    records: [],
  };
  // *(#1174.)* Every module-level binding's own written type, gathered beside
  // the nominals: a use of an imported function reads what its declaration
  // wrote (Effects §3.4).
  const programWritten = new Map<Resolved.SymbolId, WrittenView>();
  const representationRecords = new Map<string, Resolved.RecordId>();
  // Method Syntax §4.2's companion operation set for every nominal the program
  // has declared, dependencies first, each contributed by the type's own home
  // module (#585, `homeCompanionOperations`). The section's "the set is
  // import-insensitive… by construction" is this table: a checker reads a
  // receiver's operations from here, so no import of the *call site's* can add
  // one or take one away. Ordering carries the completeness claim — a type
  // nameable in a module had its home module compiled before it, because
  // imports are acyclic and a type reference can only follow one — which is what
  // makes the transitive case work: a nominal reached through a re-export or
  // through an imported function's result arrives with its whole set, having
  // never been imported here at all.
  const programOperations = new Map<string, Map<string, ProgramOperation>>();
  const programInstanceProviders: ProgramInstanceProvider[] = [];
  /**
   * FFI Part 7 §2.4 rung 5's table: every **exported** nominal the program
   * declares, by identity, with the module that declares it.
   *
   * `programOperations`' shape one field narrower, and gathered the same way —
   * from each module's own items as it is compiled, dependencies first — because
   * the question is the same one: which module *owns* this identity, asked from
   * a module that may never have imported it. A declaration file's minted import
   * is the one channel that has to name a module the source never mentioned, so
   * this is the only place the answer can come from.
   *
   * Exported only. A minted `import type { Hidden }` of a name its home module
   * withholds would resolve to nothing; §2.4 fences the shapes that reach a
   * private nominal to #621, and the sink declines there and prints the declared
   * name — the pre-existing behaviour — rather than writing an import that
   * cannot bind.
   */
  const nominalHomes = new Map<string, NominalHome>();
  const checkedData = new Map<string, Map<string, {
    readonly resolved: Resolved.Module;
    readonly typed: Typed.Module;
    readonly core: Core.Module;
    readonly runtimes: RuntimeLocations;
    readonly runtimeGlobalsSpecifier: string;
  }>>();
  const reservedDataIds = new Map<string, {
    symbols: Map<number, Resolved.SymbolId>;
    unions: Map<number, Resolved.UnionId>;
    records: Map<number, Resolved.RecordId>;
    externTypes: Map<number, Resolved.ExternTypeId>;
  }>();
  let symbolBase = 0;
  let unionBase = 0;
  let recordBase = 0;
  let externTypeBase = 0;
  let preludeSymbolBase = PRELUDE_ID_BASE;
  let preludeUnionBase = PRELUDE_ID_BASE;
  let preludeRecordBase = PRELUDE_ID_BASE;
  let preludeExternTypeBase = PRELUDE_ID_BASE;
  const ensureData = (target: string, name: string): {
    readonly resolved: Resolved.Module;
    readonly typed: Typed.Module;
    readonly core: Core.Module;
    readonly runtimes: RuntimeLocations;
    readonly runtimeGlobalsSpecifier: string;
  } | undefined => {
    const existing = checkedData.get(target)?.get(name);
    if (existing !== undefined) return existing;
    const unit = byPath.get(target);
    if (unit === undefined) return undefined;
    // The union alone, derives stripped: derivation is an implementation
    // obligation, checked at the member's full seat with the rest of its body.
    // Or *(#1076)* the public type row alone, its door block narrowed to it:
    // the row binds the name to its key's kind and brings nothing else.
    const projectedItems: Parsed.Item[] = unit.parsed.items.flatMap((item): Parsed.Item[] => {
      if (item.kind === "Union") {
        return item.name.text === name && !item.opaque ? [{ ...item, derives: [] }] : [];
      }
      if (item.kind !== "ExternBlock" || item.specifier !== "hex:intrinsic") return [];
      const rows = item.declarations.filter((declaration) =>
        declaration.kind === "ExternType" && declaration.exported &&
        declaration.localName.text === name
      );
      return rows.length === 0 ? [] : [{ ...item, declarations: rows }];
    });
    if (projectedItems.length === 0) return undefined;
    const projection: Parsed.Module = { ...unit.parsed, items: projectedItems };
    const injected = injectedSeats.has(target);
    // Checked ahead of every prelude module, so against no prelude at all: a
    // data seat's declaration names no other prelude type (`PRELUDE_DATA_SEATS`).
    const dataResolved = resolve(projection, {
      path: target,
      identity: unit.fullName,
      text: unit.source.text,
      symbolBase: injected ? preludeSymbolBase : symbolBase,
      unionBase: injected ? preludeUnionBase : unionBase,
      recordBase: injected ? preludeRecordBase : recordBase,
      externTypeBase: injected ? preludeExternTypeBase : externTypeBase,
      privileged: injected,
      declaresCoreConstraints: injected,
    });
    const dataTyped = check(dataResolved, {
      programNominals,
      programWritten,
      programOperations,
      sourceText: unit.source.text,
      trustedStandardLibrary: injected,
    });
    const core = elaborate(dataTyped, unit.source);
    const dataModule = {
      resolved: dataResolved,
      typed: dataTyped,
      core,
      runtimes: runtimesFor(target, runtimeModulePathsByName),
      runtimeGlobalsSpecifier: relativeSpecifier(target, `/${runtimeBasename}.hex`),
    };
    const byName = checkedData.get(target) ?? new Map();
    byName.set(name, dataModule);
    checkedData.set(target, byName);
    const ids = reservedDataIds.get(target) ?? {
      symbols: new Map(), unions: new Map(), records: new Map(), externTypes: new Map(),
    };
    for (const symbol of dataResolved.symbols) {
      if (Number(symbol.bindingSpan.fileId) !== Number(unit.parsed.fileId)) continue;
      ids.symbols.set(symbol.bindingSpan.start.offset, symbol.id);
    }
    for (const union of dataResolved.unions) {
      if (Number(union.span.fileId) !== Number(unit.parsed.fileId)) continue;
      const head = unit.parsed.items.find((item) =>
        item.kind === "Union" && item.name.text === union.name
      );
      if (head?.kind === "Union") ids.unions.set(head.name.span.start.offset, union.id);
    }
    for (const record of dataResolved.records) {
      if (Number(record.span.fileId) !== Number(unit.parsed.fileId)) continue;
      const head = unit.parsed.items.find((item) =>
        item.kind === "RecordDeclaration" && item.name.text === record.name
      );
      if (head?.kind === "RecordDeclaration") ids.records.set(head.name.span.start.offset, record.id);
    }
    for (const extern of dataResolved.externTypes) {
      if (Number(extern.span.fileId) !== Number(unit.parsed.fileId)) continue;
      const declaration = unit.parsed.items.flatMap((item) =>
        item.kind === "ExternBlock" ? item.declarations : []
      ).find((item) => item.kind === "ExternType" && item.localName.text === extern.localName);
      if (declaration?.kind === "ExternType") {
        ids.externTypes.set(declaration.localName.span.start.offset, extern.externType);
      }
    }
    reservedDataIds.set(target, ids);
    if (injected) {
      preludeSymbolBase = nextId(dataResolved.symbols.map(({ id }) => Number(id)), preludeSymbolBase);
      preludeUnionBase = nextId(dataResolved.unions.map(({ id }) => Number(id)), preludeUnionBase);
      preludeRecordBase = nextId(dataResolved.records.map(({ id }) => Number(id)), preludeRecordBase);
      preludeExternTypeBase = nextId(
        dataResolved.externTypes
          .map(({ externType }) => Number(externType))
          .filter(mintable),
        preludeExternTypeBase,
      );
    } else {
      const local = (id: number): boolean => id < PRELUDE_ID_BASE;
      symbolBase = nextId(dataResolved.symbols.map(({ id }) => Number(id)).filter(local), symbolBase);
      unionBase = nextId(dataResolved.unions.map(({ id }) => Number(id)).filter(local), unionBase);
      recordBase = nextId(dataResolved.records.map(({ id }) => Number(id)).filter(local), recordBase);
      externTypeBase = nextId(
        dataResolved.externTypes.map(({ externType }) => Number(externType)).filter(local),
        externTypeBase,
      );
    }
    programNominals.unions.push(...dataResolved.unions);
    programNominals.records.push(...dataResolved.records);
    recordNominalHomes(dataResolved, target, nominalHomes);
    return dataModule;
  };
  // Modules §5.5: each prelude data seat the inventory states, with the data
  // view the modules between its two seats see in place of the full member.
  const dataSeats = PRELUDE_DATA_SEATS.flatMap(({ name, before }) => {
    const path = preludeUnits.find(({ declaredName }) => declaredName === name)?.path;
    const dataSeat = preludeUnits.find(({ declaredName }) => declaredName === before)?.seat;
    const fullSeat = path === undefined ? undefined : injectedSeats.get(path);
    const data = path === undefined ? undefined : ensureData(path, name);
    // No seat where the member is missing or no longer declares its union: a
    // host's trusted replacement may do either, and the program then reports
    // through the ordinary diagnostics rather than through this inventory.
    return path === undefined || dataSeat === undefined || fullSeat === undefined ||
        data === undefined
      ? []
      : [{ path, dataSeat, fullSeat, data }];
  });
  /** The data seats whose interval holds `seat` — none for a non-injected module. */
  const dataSeatsAt = (seat: number | undefined) =>
    seat === undefined
      ? []
      : dataSeats.filter(({ dataSeat, fullSeat }) => seat >= dataSeat && seat < fullSeat);
  for (const path of recognitionOrdered) {
    const isPrelude = preludeSet.has(path);
    const isRuntimeModule = runtimeModuleSet.has(path);
    // All three injected sets take their identities from the reserved range, so
    // a project's own ids are what a compilation with none of them would have
    // given it. The **library** set is why this is stated as a rule rather than
    // a pair: since #829 every `stdlib/` module is compiled with every program,
    // so leaving one out of the reserved range would push a project's first
    // binding from `0` to whatever the standard library happened to spend —
    // observable wherever emitted identity still follows resolver ids, and a
    // fact about the library rather than about the program. Unsafe source locals
    // are deliberately not such a seat: Lexer §3.2 derives their stable
    // `__<sourceName>` aliases from spelling alone.
    const isInjected = isPrelude || isRuntimeModule || libraryModuleSet.has(path);
    const source = sources.get(path)!;
    progress.file = source;
    progress.module = parsed.get(path);
    const parsedModule = parsed.get(path)!;
    const resolvedInput = activePaths.has(path)
      ? parsedModule
      : recognitionProjection(parsedModule);
    // Consumers see every prelude module; an *injected* module sees the members
    // before its own seat, and only those (Modules §5.5). Ordering the set this
    // way is what makes cycles impossible by construction, and it is why the
    // list order is normative rather than incidental. An injected module never
    // sees itself or anything later, so the first member sees nothing — and a
    // runtime module is bound by the same rule, which is what keeps
    // `VectorTrie.hex` from naming the `Vector` its own emission serves.
    const seat = injectedSeats.get(path);
    // Source-form, like every other specifier emission is handed: the runtime
    // module sits at the **output root** under §8.3's probed stem, and a module
    // a directory down — a dotted name's, or a package's — spells it `../hex`
    // (FFI Part 7 §1.2; Packages §6). Spelled here rather than beside the
    // emission because a seat taken from the chain owes it too, and it is the
    // one field of a checked module the *program* decides.
    const runtimeGlobalsSpecifier = relativeSpecifier(path, `/${runtimeBasename}.hex`);
    const reusedSeat = seat === undefined ? undefined : reusableSeats[seat];
    if (reusedSeat !== undefined) {
      // Everything the seat contributed to the program's shared tables, replayed
      // in the order a fresh compile filled them — the allocators it advanced,
      // the nominals the variance analysis reads, the homes a `.d.ts` mints an
      // import from, and §4.2's companion set.
      preludeSymbolBase = reusedSeat.bases.symbol;
      preludeUnionBase = reusedSeat.bases.union;
      preludeRecordBase = reusedSeat.bases.record;
      preludeExternTypeBase = reusedSeat.bases.externType;
      seatBases[seat!] = reusedSeat.bases;
      resolvedModules.set(path, reusedSeat.checked.resolved);
      resolutionStages.set(path, {
        resolved: reusedSeat.checked.resolved,
        repairs: new ImportRepairs(parsedModule, source.text, path),
        runtimeGlobalsSpecifier,
        isInjected,
        reused: reusedSeat.checked,
      });
      statistics.seatsReused += 1;
      continue;
    }
    if (isInjected) statistics.seatsChecked += 1;
    // Keyed by the **written spelling** (Modules §2.3), carrying the specifier
    // the emitter writes — computed from the two modules' full names and their
    // package directories (§11.2, Packages §6), because the source wrote none.
    const imports = new Map<string, ModuleImport>();
    for (const [written, target] of importEdges.get(path) ?? []) {
      const dependency = resolvedModules.get(target);
      if (dependency === undefined) continue;
      imports.set(written, {
        interface: moduleInterface(dependency),
        specifier: relativeSpecifier(path, target),
        name: byPath.get(target)!.fullName,
      });
    }
    const preludeVisible = seat === undefined
      ? preludePaths
      : preludePaths.filter((preludePath) => injectedSeats.get(preludePath)! < seat);
    const preludeImports: PreludeImport[] = preludeVisible.flatMap((preludePath) => {
      const preludeResolved = resolvedModules.get(preludePath);
      if (preludeResolved === undefined) return [];
      return [{
        interface: moduleInterface(preludeResolved),
        specifier: relativeSpecifier(path, preludePath),
        name: byPath.get(preludePath)!.fullName,
      }];
    });
    for (const { path: home, data } of dataSeatsAt(seat)) {
      preludeImports.push({
        interface: moduleInterface(data.resolved),
        specifier: relativeSpecifier(path, home),
        name: byPath.get(home)!.fullName,
      });
    }
    const patternHomes: ModuleImport[] = [];
    for (const [homePath, home] of resolvedModules) {
      const interface_ = moduleInterface(home);
      if (interface_.patterns.size === 0 && interface_.fraction === undefined) continue;
      patternHomes.push({
        interface: interface_,
        specifier: relativeSpecifier(path, homePath),
        name: byPath.get(homePath)!.fullName,
      });
    }
    const unit = byPath.get(path)!;
    // Modules §5.1's "one edit per module, however many seats draw the report".
    // One writer, handed to **both** passes: the resolver reports rule 1 at the
    // term, type and pattern seats and the checker at the constraint seats, and
    // a module that draws the report at two of them offers one import line.
    const repairs = new ImportRepairs(parsedModule, source.text, path);
    const resolved = resolve(resolvedInput, {
      // This module's **address** — its full name laid out as a path (Packages
      // §6), which is the only source of `Resolved.Module.path` and of the
      // `declaringPath` every nominal declared here is stamped with. Those
      // travel so a diagnostic can name another *module*; the name is what a
      // report prints, and the address is what specifier arithmetic reads.
      path,
      // The same fact read the other way round: what this module *is*, for
      // Exceptions §7.1's brand (#488) — its **full name** (Packages §2.3), so
      // the prelude's `Vector` brands `Hex.Vector` wherever its file sits and
      // the brand is a property of the module rather than of a directory.
      identity: unit.fullName,
      // The package this module *resolves in* (Packages §3.1) — `Hex` for a
      // standard-library module, the manifest `name` for a project module, and
      // absent for an unnamed project's. Only the repair family's import lines
      // read it, and they must: §3.3 refuses a package qualifying its own
      // module, so a line offered inside `Acme` names `Lib`, never `Acme.Lib`.
      ...(unit.packageName === undefined ? {} : { packageName: unit.packageName }),
      // Modules §5.5's refusal and the `assert(c, message)` rewrite (Exceptions
      // §8.7) quote the program back to itself; nothing else reads the text.
      text: source.text,
      place: placeOf(unit),
      imports,
      patternHomes,
      // Modules §5.1 rule 1's repair clause; see `importRepairFor`.
      importRepair: (written: string) =>
        importRepairFor(written, unit, packagesByName, index),
      repairs,
      symbolBase: isInjected ? preludeSymbolBase : symbolBase,
      unionBase: isInjected ? preludeUnionBase : unionBase,
      recordBase: isInjected ? preludeRecordBase : recordBase,
      externTypeBase: isInjected ? preludeExternTypeBase : externTypeBase,
      ...(reservedDataIds.has(path) ? { dataIds: reservedDataIds.get(path)! } : {}),
      // Standard-library privilege — the intrinsic door's gate
      // (`spec/intrinsics.md` §5.2). It follows **membership**, never a path:
      // this module is a member of the injected list, either because the
      // compiler supplied it or because the host explicitly trusted a supplied
      // declaration to replace that registered member.
      //
      // *(#927.)* Every member of the package `Hex` holds it: the prelude, the
      // runtime modules, and the library members reached by import
      // (`Hex.Regex`, `Hex.Regex.Syntax`, …), since the door is how a library
      // member's representation reaches the engine beneath it (§5.2).
      //
      // The privileges stay **separate flags**, not one merged notion:
      // `runtime` puts a name in scope and `privileged` opens a declaration
      // form, and every member but a runtime one holds the second without the
      // first.
      privileged: isInjected,
      declaresCoreConstraints: isPrelude || isRuntimeModule,
      // A primitive's home module is its fixed prelude companion (Constraints
      // §5.3), and nothing in the module's text can say so — a primitive has no
      // declaration. Like the privilege above, the fact follows **membership
      // and the declared name** — never the path the file came in on.
      ...(isPrelude && PRIMITIVE_COMPANION_MODULES.has(unit.declaredName)
        ? {
          companionPrimitive: PRIMITIVE_COMPANION_MODULES.get(
            unit.declaredName,
          )! as Resolved.PrimitiveName,
        }
        : {}),
      // The `Node(a)` privilege is the other one, and a runtime module holds it
      // by being one — which is how `stdlib/Runtime/VectorTrie.hex` compiles in
      // its real role, whether the compiler supplied it or the project did.
      ...(isRuntimeModule ? { runtime: true } : {}),
      ...(preludeImports.length === 0 ? {} : { prelude: preludeImports }),
    });
    if (isInjected) {
      preludeSymbolBase = nextId(resolved.symbols.map(({ id }) => Number(id)), preludeSymbolBase);
      preludeUnionBase = nextId(resolved.unions.map(({ id }) => Number(id)), preludeUnionBase);
      preludeRecordBase = nextId(resolved.records.map(({ id }) => Number(id)), preludeRecordBase);
      preludeExternTypeBase = nextId(
        resolved.externTypes
          .map(({ externType }) => Number(externType))
          .filter(mintable),
        preludeExternTypeBase,
      );
      seatBases[seat!] = {
        symbol: preludeSymbolBase,
        union: preludeUnionBase,
        record: preludeRecordBase,
        externType: preludeExternTypeBase,
      };
    } else {
      // Prelude identities are reserved above PRELUDE_ID_BASE; excluding them keeps
      // each consumer's own id range identical to a prelude-free compilation.
      const local = (id: number): boolean => id < PRELUDE_ID_BASE;
      symbolBase = nextId(resolved.symbols.map(({ id }) => Number(id)).filter(local), symbolBase);
      unionBase = nextId(resolved.unions.map(({ id }) => Number(id)).filter(local), unionBase);
      recordBase = nextId(resolved.records.map(({ id }) => Number(id)).filter(local), recordBase);
      externTypeBase = nextId(
        resolved.externTypes
          .map(({ externType }) => Number(externType))
          .filter(local)
          .filter(mintable),
        externTypeBase,
      );
    }
    resolvedModules.set(path, resolved);
    resolutionStages.set(path, {
      resolved,
      repairs,
      runtimeGlobalsSpecifier,
      isInjected,
    });
  }

  // Provider signatures are a resolved program interface, not an activation
  // side effect of body order. Build their recognition tables only after every
  // full source has resolved, then check bodies in the existing dependency
  // order. Instance heads remain in their separate recognition channel.
  for (const path of recognitionOrdered) {
    const resolved = resolvedModules.get(path);
    if (resolved === undefined) continue;
    programNominals.unions.push(...resolved.unions);
    programNominals.records.push(...resolved.records);
    for (const [symbol, view] of writtenBindings(resolved)) programWritten.set(symbol, view);
    // *(#1071.)* The public type keys' representation records, from the
    // trusted modules the inventory names as their homes and from nowhere
    // else: a program's own `record TrieVector` is not one of them.
    if (resolutionStages.get(path)?.isInjected === true) {
      const declared = byPath.get(path)!.declaredName;
      for (const item of resolved.items) {
        if (item.kind !== "RecordDeclaration") continue;
        const key = `${declared}.${item.name}`;
        if (REPRESENTATION_RECORD_KEYS.has(key)) representationRecords.set(key, item.record);
      }
    }
    recordNominalHomes(resolved, path, nominalHomes);
    recordCompanionOperationProviders(resolved, path, programOperations);
    programInstanceProviders.push(...homeInstanceProviders(resolved, path));
  }

  for (const path of ordered) {
    const stage = resolutionStages.get(path);
    if (stage === undefined) continue;
    const unit = byPath.get(path)!;
    const source = sources.get(path)!;
    progress.file = source;
    progress.module = parsed.get(path);
    const parsedModule = parsed.get(path)!;
    const seat = injectedSeats.get(path);
    if (stage.reused !== undefined) {
      recordCompanionOperations(
        stage.reused.resolved,
        stage.reused.typed,
        path,
        programOperations,
      );
      checked.set(path, { ...stage.reused, runtimeGlobalsSpecifier: stage.runtimeGlobalsSpecifier });
      continue;
    }

    const importedSchemes = new Map<Resolved.SymbolId, Typed.Scheme>();
    for (const target of importEdges.get(path)?.values() ?? []) {
      for (const symbol of checked.get(target)?.typed.symbols ?? []) {
        importedSchemes.set(symbol.id, symbol.scheme);
      }
    }
    const preludeVisible = seat === undefined
      ? preludePaths
      : preludePaths.filter((preludePath) => injectedSeats.get(preludePath)! < seat);
    for (const preludePath of preludeVisible) {
      for (const symbol of checked.get(preludePath)?.typed.symbols ?? []) {
        importedSchemes.set(symbol.id, symbol.scheme);
      }
    }
    for (const { data } of dataSeatsAt(seat)) {
      for (const symbol of data.typed.symbols) {
        importedSchemes.set(symbol.id, symbol.scheme);
      }
    }
    for (const home of checked.values()) {
      const interface_ = moduleInterface(home.resolved);
      const published = new Map(home.typed.symbols.map((symbol) => [symbol.id, symbol.scheme]));
      const references = interface_.fraction === undefined
        ? [...interface_.patterns.values()]
        : [...interface_.patterns.values(), interface_.fraction];
      for (const reference of references) {
        for (const symbol of [reference.view, reference.build]) {
          if (symbol === undefined) continue;
          const scheme = published.get(symbol);
          if (scheme !== undefined) importedSchemes.set(symbol, scheme);
        }
      }
    }

    // Effects §13.3: a call at an instance another module declared follows
    // that instance's own colour, settled when its module was checked. Keyed by
    // the instance's identity, so every module checked so far answers.
    const importedInstanceColours = new Map<string, readonly Typed.InstanceColour[]>();
    for (const home of checked.values()) {
      for (const [key, colours] of home.typed.instanceColours ?? []) importedInstanceColours.set(key, colours);
    }

    // Modules §5.5: modules between a prelude member's data seat and its full
    // seat know the member's data identity, but its full operations and
    // instances stay unavailable providers until its full seat.
    const forbiddenProviderPaths = new Set(dataSeatsAt(seat).map(({ path: home }) => home));
    const typed = check(stage.resolved, {
      importRepair: (written: string) =>
        importRepairFor(written, unit, packagesByName, index),
      repairs: stage.repairs,
      ownDefaultAlias: unit.declaredName.split(".").at(-1)!,
      importedSchemes,
      importedInstanceColours,
      programNominals,
      programWritten,
      representationRecords,
      programOperations,
      programInstanceProviders,
      forbiddenProviderPaths,
      sourceText: source.text,
      patternExports,
      trustedStandardLibrary: stage.isInjected,
      ...(unit.packageName === undefined ? {} : { packageName: unit.packageName }),
    });
    recordCompanionOperations(stage.resolved, typed, path, programOperations);
    const core = elaborate(typed, source);
    checked.set(path, {
      source,
      name: unit.fullName,
      path,
      parsed: parsedModule,
      resolved: stage.resolved,
      typed,
      core,
      runtimes: runtimesFor(path, runtimeModulePathsByName),
      runtimeGlobalsSpecifier: stage.runtimeGlobalsSpecifier,
    });
  }

  // Algorithm S's candidate rows for the pre-registered constraints, read off
  // the prelude now that every prelude module has been checked (#679): the whole
  // table for modules outside the prelude, and each prelude module's seat view
  // of it. An importer recomputes an exporter's plan from the exporter's table,
  // so the two are the same function of the same input.
  //
  // The `Bool` pin comes from a prelude module that *sees* `Bool.hex` rather
  // than from `Bool.hex` itself, which cannot see its own declaration (Modules
  // §5.5). Any of them answers, and they answer the same identity.
  const preludeSeats = preludePaths.flatMap((path) => {
    const module = checked.get(path);
    return module === undefined ? [] : [{ name: module.name, core: module.core }];
  });
  const preludeCores = preludeSeats.map(({ core }) => core);
  const preludeBool = preludeCores.map(preludeBoolUnion).find((id) => id !== undefined);
  const fundamentalInstances = fundamentalInstancesOf(preludeCores, preludeBool);
  // A prelude module plans its editions from its own seat, and an importer of
  // one of its exports from the same seat (`fundamentalSeatsOf`).
  const fundamentalSeats = fundamentalSeatsOf(preludeSeats, preludeBool);

  // Zero-Cost Fundamental Exports §8.3: a module's copies are the ones its
  // importers' calls demand, so every module is emitted after every module that
  // imports it — `ordered` read backwards, importers first — and hands the
  // copies it demands to the modules it imports, which are still to come.
  // `compiled` is filled in `ordered`'s own order below, so nothing downstream
  // sees the order emission ran in.
  const copyDemand = new Map<string, Map<string, Map<string, readonly FundamentalType[]>>>();
  const emittedPaths = new Set<string>();
  const emittedModules = new Map<string, EmittedModule>();
  // Each module's emission options, kept for the second emission of a module
  // whose literal patterns were built (`regex.md` §8).
  const emissionOptions = new Map<string, Parameters<typeof emitJavaScript>[1]>();
  // FFI Part 9 §3, §5: which instances publish a handle. Emission runs
  // importers first, but a handle's base slot may hold another module's
  // instance, so the plans are settled beforehand, dependencies first, each
  // reading the table the modules before it filled.
  //
  // A reused standard-library seat brings its plan with it; any other module's
  // Algorithm S plan is made at most once, shared with both emitters, and only
  // asked for here where a handle survives to be checked against it.
  const handleTable: DictionaryHandleTable = { instances: new Set(), boundary: new Map() };
  const handlePlans = new Map<string, DictionaryHandlePlan>();
  const specializationPlans = new Map<string, SpecializationPlan>();
  const specializationPlanOf = (path: string, module: CheckedModule): SpecializationPlan => {
    let plan = specializationPlans.get(path);
    if (plan === undefined) {
      plan = planFundamentalSpecializations(
        module.core,
        fundamentalSeats.get(module.name) ?? fundamentalInstances,
      );
      specializationPlans.set(path, plan);
    }
    return plan;
  };
  for (const path of ordered) {
    const module = checked.get(path);
    if (module === undefined) continue;
    const seat = injectedSeats.get(path);
    const plan = (seat === undefined ? undefined : reusableSeats[seat]?.handles) ??
      planDictionaryHandles(module.core, {
        homes: nominalHomes,
        table: handleTable,
        specializationNames: () => new Map(
          specializationPlanOf(path, module).specializations.map(({ name, sourceName }) =>
            [name, sourceName] as const
          ),
        ),
      });
    recordDictionaryHandles(handleTable, plan);
    handlePlans.set(path, plan);
  }
  for (const path of [...ordered].reverse()) {
    const module = checked.get(path);
    if (module === undefined) continue;
    const { source, parsed: parsedModule, resolved, typed, core, runtimes } = module;
    progress.file = source;
    progress.module = parsedModule;
    const { runtimeGlobalsSpecifier } = module;
    const seat = injectedSeats.get(path);
    // Modules §11: a prelude member this module sees as data only is no load
    // edge, so its constructors are made here and nothing is imported.
    const dataOnlyHomes = new Set(dataSeatsAt(seat).map(({ path: home }) => home));
    const demanded = copyDemand.get(path);
    const demand = demanded === undefined ? undefined : new Map(
      [...demanded].map(([term, tuples]) => [term, [...tuples.values()]] as const),
    );
    // A seat's cached emission holds only the copies its own calls demand, so a
    // seat another module demands a copy of is emitted afresh, and that
    // emission is not cached (`rememberStandardLibrary`).
    const reusedEmission = reusableEmission && seat !== undefined && demand === undefined
      ? reusableSeats[seat]?.emission.get(runtimeBasename)
      : undefined;
    if (seat !== undefined) {
      if (reusedEmission === undefined) statistics.seatsEmitted += 1;
      else statistics.emissionsReused += 1;
    }
    const dictionaryHandles = handlePlans.get(path)!;
    const specializationPlan = reusedEmission === undefined
      ? specializationPlanOf(path, module)
      : undefined;
    const options = {
      exportInstanceEvidence: true,
      dictionaryHandles,
      ...(specializationPlan === undefined ? {} : { specializationPlan }),
      dataOnlyHomes,
      runtimes,
      runtimeGlobalsSpecifier,
      fundamentalInstances: fundamentalSeats.get(module.name) ?? fundamentalInstances,
      fundamentalSeats,
      ...(demand === undefined ? {} : { copyDemand: demand }),
    };
    if (reusedEmission === undefined) emissionOptions.set(path, options);
    const javascript = reusedEmission?.javascript ?? emitJavaScript(core, options);
    emittedPaths.add(path);
    for (const { specifier, term, types } of javascript.copyDemands) {
      const target = resolveSpecifier(path, specifier);
      // An import edge always points at a module `ordered` put earlier, so its
      // exporter is still to be emitted; one already emitted would leave this
      // module importing a copy nobody wrote.
      if (emittedPaths.has(target)) {
        throw new Error(`compiler defect: ${path} demands a copy of ${term} from ${target}, which was emitted first`);
      }
      const byTerm = copyDemand.get(target) ?? new Map<string, Map<string, readonly FundamentalType[]>>();
      const tuples = byTerm.get(term) ?? new Map<string, readonly FundamentalType[]>();
      tuples.set(types.join(","), types);
      byTerm.set(term, tuples);
      copyDemand.set(target, byTerm);
    }
    const declarations = reusedEmission?.declarations ?? emitDeclarations(core, {
      runtimeSpecifier: emittedModuleSpecifier(
        relativeSpecifier(path, `/${runtimeBasename}.hex`),
      ),
      nominalHomes,
      modulePath: path,
      fundamentalInstances: fundamentalSeats.get(module.name) ?? fundamentalInstances,
      dictionaryHandles,
      ...(specializationPlan === undefined ? {} : { specializationPlan }),
    });
    emittedModules.set(path, {
      source,
      name: module.name,
      path,
      parsed: parsedModule,
      resolved,
      typed,
      core,
      runtimes,
      runtimeGlobalsSpecifier,
      dataOnlyHomes,
      javascript,
      declarations,
      copyDemand: demand ?? new Map(),
      dictionaryHandles,
    });
  }
  const regexBuilder = buildRegexLiterals(emittedModules, emissionOptions, injectedUnits, runtimeBasename, diagnostics);
  // And every demand reached a module this compile emitted: one that did not
  // would leave its importer calling a copy nobody wrote.
  for (const [target, byTerm] of copyDemand) {
    if (!emittedPaths.has(target)) {
      throw new Error(`compiler defect: copies of ${[...byTerm.keys()].join(", ")} demanded from ${target}, which was not emitted`);
    }
  }
  for (const path of ordered) {
    const module = emittedModules.get(path);
    if (module !== undefined) compiled.set(path, module);
  }


  // Surface every module's own diagnostics on the project. `typed` accumulates
  // the lexing, layout, parsing, resolution, and checking stages; emission adds
  // its own. Without this a module that fails to compile reports success and
  // its broken JavaScript is handed back silently.
  // Each emission stage seeds its own bag with the diagnostics it was handed, so
  // `javascript` and `declarations` both re-carry everything `typed` produced and
  // a naive fold reports each one three times. The stages share diagnostic
  // *identity*, so a seen-set collapses the repeats without suppressing genuinely
  // distinct diagnostics that happen to read alike.
  const surfaced = new Set<Diagnostics.Diagnostic>();

  // Two modules of one name in one package (Modules §2.2) share one layout
  // address, so only one of them is compiled — and the other's reports would go
  // down with it, silently. Its **parse** reports belong to the file, which was
  // read whatever the index then decided: §2.1's stage line puts every check
  // that runs where parsing does inside the recovery's reach, and the duplicate
  // rule is one of them. So a file refused for its casing and shadowed by a
  // namesake still draws its casing report (§13(o)'s `a.hex`/`b.hex`), and a
  // duplicate-named file's syntax errors are never swallowed. Nothing later
  // than parsing is surfaced here: the module was never resolved or checked.
  for (const unit of units) {
    if (compiled.get(unit.path)?.parsed === unit.parsed) continue;
    for (const diagnostic of unit.parsed.diagnostics) {
      if (surfaced.has(diagnostic)) continue;
      surfaced.add(diagnostic);
      diagnostics.add(diagnostic);
    }
  }

  // Emit an injected `Hex` module only when something emitted imports it, so a
  // project that never touches its nominals is unchanged by the standard
  // library's existence — and a project that never writes `import Regex` writes
  // no `Hex/Regex.js` (Packages §6). A prelude member is the same: a program
  // that writes no fraction and names no `Rat` writes no `Hex/Rat.js`.
  // Since §5.5 lets prelude modules import each other, this is reachability
  // rather than a single hop: a module imported *only* by another prelude module
  // must still be emitted, or the emitted JavaScript carries an import of a file
  // that was never written — and that failure is silent, because the project
  // compiles clean.
  // `Import` items are not the whole answer since #153: a module that names only
  // a prelude *type* synthesizes no import item at all, yet its emission may
  // still import a dictionary from the prelude module that declares it. Those
  // edges are decided during emission, so they are read back from what emission
  // reported rather than inferred from the tree — the same shape as
  // `Declarations.importsRuntimeTypes`. Missing them is defect 8 exactly: an
  // emitted `import … from "./Hex/Prelude.js"` next to no `Prelude.js`, on a project
  // that reported no diagnostic.
  // A *synthesized* prelude import item is not an edge either, for the same
  // reason and since #263: its names are the resolver's over-approximation of
  // what companion dispatch might reach, and emission filters them to what the
  // body references — so the item can survive resolution with every name
  // dropped, and reading it as an edge would emit a prelude module nothing
  // imports. What emission reported is the answer for both channels.
  const importsOf = (path: string): readonly string[] => {
    const module = compiled.get(path);
    return [
      ...(module?.core.items ?? []).flatMap((item) =>
        item.kind === "Import" && !item.synthesized
          ? [resolveSpecifier(path, item.specifier)]
          : []
      ),
      ...[
        ...(module?.javascript.preludeInstanceImports ?? []),
        ...(module?.javascript.preludeTermImports ?? []),
        // The fundamental editions a known-concrete call site reaches (#440).
        // A fifth channel on the same footing, and the one that can be a
        // module's *only* edge: specializing every call to a prelude term
        // spends the synthesized import's whole name list, so the term channel
        // reports nothing while the emitted file still imports `logString`.
        ...(module?.javascript.specializationImports ?? []),
        // The member seats a concrete constraint-member call reaches (#444).
        // A sixth channel, and the one that can name a module no `Import` item
        // in this file mentions: an instance travels a re-export chain, but its
        // seats are only ever reached at the module that declared it.
        ...(module?.javascript.memberSeatImports ?? []),
        // The companion operations a dot call reached with no import to name
        // them by (#585, Method Syntax §8.2). A seventh channel on the same
        // footing as the sixth, and it can be a module's only edge to the
        // operation's home: §4.2's set is import-insensitive, so a type that
        // arrived through a re-export or a function's result carries its whole
        // companion, whose module nothing in this file mentions.
        ...(module?.javascript.companionOperationImports ?? []),
        // The home of an object-reading `extern enum` whose members this file
        // matches on (Foreign Enums §3). An eighth channel of the same kind, and
        // it can likewise be the only edge: Pattern Matching §2.2's door
        // resolves a constructor head against the expected type, so the match
        // need not have named the enum's module at all.
        ...(module?.javascript.enumMemberImports ?? []),
        // The `.d.ts` channel (#227, FFI Part 7 §2.4) is an edge on the same
        // footing, and the only one with no JavaScript counterpart: a face
        // naming `Option` while touching no `Option` term imports the type and
        // nothing else. Its target must still be emitted, or the declarations
        // import from a file that was never written.
        ...(module?.declarations.preludeTypeImports ?? []),
        // Rung 5's minted lines are edges of the same kind, and they reach
        // modules the source never imported at all (FFI Part 7 §2.4's
        // Reachability, extended by §14.3).
        ...(module?.declarations.mintedTypeImports ?? []),
        // The runtime modules (Collections Part 3 §4, Part 4 §2.1) are the
        // fourth such channel and the one with no `Import` item anywhere in the
        // program to fall back on: a runtime module exports nothing at the
        // Hexagon level, so emission's report is not merely the better answer,
        // it is the only one. A program that touches no `Vector(a)` reports no
        // `VectorTrie.js` and one that touches no `Map(k, v)` reports no
        // `HashTrie.js`.
        ...(module?.javascript.runtimeImports ?? []),
      ].map((specifier) => resolveSpecifier(path, specifier)),
    ];
  };
  const emitted = new Set(
    (requestedRootIds === undefined ? recognitionOrdered : explicitRootPaths).filter((path) =>
      !preludeSet.has(path) && !runtimeModuleSet.has(path) && !libraryModuleSet.has(path)
    ),
  );
  const pending = [...emitted];
  for (let path = pending.pop(); path !== undefined; path = pending.pop()) {
    for (const target of importsOf(path)) {
      if (emitted.has(target)) continue;
      emitted.add(target);
      pending.push(target);
    }
  }

  // Semantic diagnostics belong to the final required output closure. The
  // recognition pass may inspect other declarations, but unrelated bodies do
  // not make a selected-root request fail.
  const semanticPaths = requestedRootIds === undefined ? recognitionOrdered : emitted;
  for (const path of semanticPaths) {
    for (const diagnostic of importDiagnostics.get(path) ?? []) {
      if (surfaced.has(diagnostic)) continue;
      surfaced.add(diagnostic);
      diagnostics.add(diagnostic);
    }
    const module = compiled.get(path);
    if (module === undefined) continue;
    for (const stage of [module.typed, module.javascript, module.declarations]) {
      for (const diagnostic of stage.diagnostics) {
        if (surfaced.has(diagnostic)) continue;
        surfaced.add(diagnostic);
        diagnostics.add(diagnostic);
      }
    }
  }
  for (const names of checkedData.values()) {
    for (const data of new Set(names.values())) {
      for (const stage of [data.resolved, data.typed]) {
        for (const diagnostic of stage.diagnostics) {
          if (surfaced.has(diagnostic)) continue;
          surfaced.add(diagnostic);
          diagnostics.add(diagnostic);
        }
      }
    }
  }

  // Each module's map is written here, at the end, over the text the cache
  // keeps without it: a map names its sources from where this compile writes
  // the files, which the next compile that reuses a module may not share.
  const unitsByFile = new Map(units.map((unit) => [Number(unit.source.id), unit]));
  const mappedSource = (mapDirectory: string) => (fileId: Source.FileId): MappedSource | undefined => {
    const unit = unitsByFile.get(Number(fileId));
    if (unit === undefined) return undefined;
    const place = placeOf(unit);
    const projects = unit.injected === undefined && unit.packageName === options.packageName;
    const within = options.directory === undefined ? undefined : joinPath(options.directory, "");
    // A project file outside the project's directory, or on another root
    // than the map, has no path a map may name, and is named as a file a host
    // supplies.
    const route = projects && within !== undefined && options.outputDirectory !== undefined &&
        unit.source.path.startsWith(within)
      ? relativePath(mapDirectory, unit.source.path)
      : undefined;
    if (route !== undefined) return { name: pathUrl(route) };
    return { name: `hex:///${pathUrl(place)}`, content: unit.source.text };
  };
  const fileOf = (path: string): string => `${path.slice(path.lastIndexOf("/") + 1, -".hex".length)}.js`;
  const sourceMapAt = (path: string, javascript: Emitted.JavaScript): Emitted.SourceMap => ({
    kind: "SourceMap",
    text: sourceMapText(
      fileOf(path),
      javascript.stops,
      mappedSource(joinPath(options.outputDirectory ?? "", path.slice(1, path.lastIndexOf("/") + 1))),
    ),
  });
  const modules = recognitionOrdered.flatMap((path): CompiledModule[] => {
    if (!emitted.has(path)) return [];
    const module = compiled.get(path);
    if (module === undefined) return [];
    const file = fileOf(path);
    const sourceMap = sourceMapAt(path, module.javascript);
    const linked = { ...module.javascript, text: `${module.javascript.text}${sourceMapLink(`${file}.map`)}` };
    // A module the cache froze stays frozen in the copy that carries the link.
    const javascript = Object.isFrozen(module.javascript) ? Object.freeze(linked) : linked;
    return [{ ...module, javascript, sourceMap }];
  });

  // The chain this compile leaves behind, before `validatePatternFixes` can
  // compile again from inside this call.
  if (injectedImportCycle) {
    cachedSeats = [];
    cachedDataSeatTexts = new Map();
  } else if (injectedUnits.length > 0) {
    rememberStandardLibrary(
      injectedUnits,
      compiled,
      seatBases,
      runtimeBasename,
      reusableSeats,
      new Set(copyDemand.keys()),
    );
  }

  const finalDiagnostics = validatingPatternFixes > 0
    ? diagnostics.toArray()
    : validatePatternFixes(diagnostics.toArray(), files, options);
  return {
    modules,
    typedModules: [...checked.values()].map(({ typed }) => typed),
    roots: requestedRoots.map(({ fileId, sourcePath, units: own }) => ({
      fileId,
      sourcePath,
      modules: own.map(({ fullName: name, path }) => ({ name, path })),
    })),
    // Present exactly when some emitted `.d.ts` imports it (FFI Part 1 §8.3
    // obligation 3). A module that was compiled but not emitted writes no file,
    // so its faces are not an importer — which is why this reads the emitted
    // list rather than every module compiled.
    runtimeDeclarations: modules
      .some(({ declarations }) => declarations.importsRuntimeTypes)
      ? {
          kind: "RuntimeDeclarations",
          path: `/${runtimeBasename}.d.ts`,
          text: runtimeDeclarationsText(),
        }
      : undefined,
    // Present exactly when some emitted module imports from it: its reserved
    // captures (FFI Part 7 §1.2), or the runtime record (FFI Part 11 §1).
    // Independent of the declaration module above and decided the same way —
    // over the *emitted* list, because an unemitted module writes no file and so
    // imports nothing — and, unlike it, load-bearing at run time: a host's
    // execution set must carry this one.
    runtimeGlobals: modules
      .some(({ javascript }) => javascript.importsRuntimeModule)
      ? {
          kind: "RuntimeGlobals",
          path: `/${runtimeBasename}.js`,
          text: runtimeGlobalsText(),
        }
      : undefined,
    fundamentalInstances,
    fundamentalSeats,
    sourceMapOf: (module, javascript) => sourceMapAt(module.path, javascript),
    diagnostics: finalDiagnostics,
    ...(regexBuilder === undefined ? {} : { regexGroups: (pattern: string) => regexBuilder.groups(pattern) }),
  };
}

/**
 * The program's own `Hex.Regex`, linked to run literal patterns, kept for the
 * `Hex` sources it was emitted from: a later compile with the same sources has
 * the same `compile`, whatever copies its own calls demanded of those modules.
 */
let regexBuilderCache: { readonly key: readonly string[]; readonly builder: RegexBuilder } | undefined;

/**
 * *(#1468, `regex.md` §8.)* Runs every literal handed to `compile` through the
 * program's own emitted `Hex.Regex`. A literal it refuses is reported at the
 * codepoint its position names; where it refuses none, each module holding a
 * literal is emitted again with the `Regex` it built written in as a constant.
 * A program with a refused literal keeps the once-per-load form, and never runs.
 * Answers the builder it ran them with, or `undefined` for a program with none.
 */
function buildRegexLiterals(
  emittedModules: Map<string, EmittedModule>,
  emissionOptions: ReadonlyMap<string, Parameters<typeof emitJavaScript>[1]>,
  injectedUnits: readonly { readonly source: Source.File }[],
  runtimeBasename: string,
  diagnostics: Diagnostics.Bag,
): RegexBuilder | undefined {
  const holders = [...emittedModules.values()].filter(({ javascript }) => javascript.regexLiterals.length > 0);
  if (holders.length === 0) return undefined;
  const key = injectedUnits.map(({ source }) => source.text);
  let builder = regexBuilderCache !== undefined && regexBuilderCache.key.length === key.length &&
      regexBuilderCache.key.every((text, index) => text === key[index])
    ? regexBuilderCache.builder
    : undefined;
  if (builder === undefined) {
    const pathOf = (name: string): string => {
      const module = [...emittedModules.values()].find((candidate) => candidate.name === name);
      if (module === undefined) {
        throw new Error(`compiler defect: a literal pattern was found, but ${name} was not emitted`);
      }
      return module.path.replace(/\.hex$/u, ".js");
    };
    builder = linkRegexBuilder(
      [
        ...[...emittedModules.values()].map(({ path, javascript }) => ({
          path: path.replace(/\.hex$/u, ".js"),
          text: javascript.text,
        })),
        { path: `/${runtimeBasename}.js`, text: runtimeGlobalsText() },
      ],
      pathOf("Hex.Regex"),
      pathOf("Hex.Runtime.VectorTrie"),
      pathOf("Hex.Regex.Syntax"),
    );
    regexBuilderCache = { key, builder };
  }
  const run = builder.run.bind(builder);
  let refused = false;
  for (const module of holders) {
    for (const site of module.javascript.regexLiterals) {
      const outcome = run(site.pattern);
      if (outcome.kind !== "refused") continue;
      refused = true;
      diagnostics.add(refusedLiteral(module.source, site, outcome.message, outcome.position, outcome.rewrites));
    }
  }
  if (refused) return builder;
  for (const module of holders) {
    const options = emissionOptions.get(module.path);
    if (options === undefined) {
      throw new Error(`compiler defect: ${module.path} holds a literal pattern but was not emitted afresh`);
    }
    const javascript = emitJavaScript(module.core, {
      ...options,
      regexConstant: (pattern, vectorOf, array) => {
        const outcome = run(pattern);
        return outcome.kind === "built" ? outcome.write(vectorOf, array) : undefined;
      },
    });
    // The constants call nothing, so the second emission demands exactly the
    // copies the first did, and the modules that were handed them still match.
    if (JSON.stringify(javascript.copyDemands) !== JSON.stringify(module.javascript.copyDemands)) {
      throw new Error(`compiler defect: building ${module.path}'s literal patterns changed the copies it demands`);
    }
    emittedModules.set(module.path, { ...module, javascript });
  }
  return builder;
}

/** Guards the recursive compile used to prove a pattern collision repair. */
let validatingPatternFixes = 0;

function validatePatternFixes(
  diagnostics: readonly Diagnostics.Diagnostic[],
  files: readonly Source.File[],
  options: ProjectOptions,
): readonly Diagnostics.Diagnostic[] {
  const diagnosticKey = (
    diagnostic: Diagnostics.Diagnostic,
    mapOffset: (fileId: number, offset: number) => number | undefined = (_fileId, offset) => offset,
  ): string | undefined => {
    const fileId = Number(diagnostic.primary.fileId);
    const start = mapOffset(fileId, diagnostic.primary.start.offset);
    const end = mapOffset(fileId, diagnostic.primary.end.offset);
    return start === undefined || end === undefined
      ? undefined
      : `${fileId}:${start}:${end}:${diagnostic.severity}:${diagnostic.message}`;
  };
  const originalCounts = new Map<string, number>();
  for (const diagnostic of diagnostics) {
    const key = diagnosticKey(diagnostic)!;
    originalCounts.set(key, (originalCounts.get(key) ?? 0) + 1);
  }
  const cache = new Map<string, boolean>();
  for (const diagnostic of diagnostics) {
    const proposed = diagnostic.fixes?.filter(({ message }) => message.startsWith("choose `"));
    if (proposed === undefined || proposed.length === 0) continue;
    const valid = proposed.filter((fix) => {
      const key = JSON.stringify(fix.edits.map(({ span, replacement }) => [
        Number(span.fileId), span.start.offset, span.end.offset, replacement,
      ]));
      const cached = cache.get(key);
      if (cached !== undefined) return cached;
      const byFile = new Map<number, Diagnostics.Edit[]>();
      for (const edit of fix.edits) {
        const list = byFile.get(Number(edit.span.fileId)) ?? [];
        list.push(edit);
        byFile.set(Number(edit.span.fileId), list);
      }
      const rewritten = files.map((file) => {
        const edits = byFile.get(Number(file.id));
        if (edits === undefined) return file;
        let text = file.text;
        for (const edit of [...edits].sort((a, b) => b.span.start.offset - a.span.start.offset)) {
          text = text.slice(0, edit.span.start.offset) + edit.replacement + text.slice(edit.span.end.offset);
        }
        return new Source.File(file.id, file.path, text);
      });
      validatingPatternFixes += 1;
      let checked: CompiledProject;
      try {
        checked = compileProject(rewritten, options);
      } finally {
        validatingPatternFixes -= 1;
      }
      const orderedEdits = new Map(
        [...byFile].map(([fileId, edits]) => [
          fileId,
          [...edits].sort((a, b) => a.span.start.offset - b.span.start.offset),
        ]),
      );
      const mapOffset = (fileId: number, offset: number): number | undefined => {
        let delta = 0;
        for (const edit of orderedEdits.get(fileId) ?? []) {
          const newStart = edit.span.start.offset + delta;
          const newEnd = newStart + edit.replacement.length;
          if (offset < newStart) break;
          if (offset < newEnd) return undefined;
          delta += edit.replacement.length - (edit.span.end.offset - edit.span.start.offset);
        }
        return offset - delta;
      };
      const remaining = new Map(originalCounts);
      let preservesExisting = true;
      for (const reported of checked.diagnostics) {
        const key = diagnosticKey(reported, mapOffset);
        const count = key === undefined ? 0 : remaining.get(key) ?? 0;
        if (count === 0) {
          preservesExisting = false;
          break;
        }
        remaining.set(key!, count - 1);
      }
      const accepted = checked.diagnostics.length < diagnostics.length && preservesExisting;
      cache.set(key, accepted);
      return accepted;
    });
    const mutable = diagnostic as { fixes?: readonly Diagnostics.Fix[] };
    if (valid.length === 0) delete mutable.fixes;
    else mutable.fixes = valid;
  }
  return diagnostics;
}

/**
 * The stem the runtime declaration module claims at the **output root**: the
 * first free of `hex`, `hex1`, `hex2`, … (FFI Part 1 §8.3, as respelled by
 * #829).
 *
 * §10's probing discipline, lifted from identifiers to filenames: a user module
 * whose own emission claims `hex.js`/`hex.d.ts` **at that root** keeps its name
 * and the generated file moves. The comparison is case-insensitive because
 * case-colliding filesystems exist, and a program that compiled here and
 * overwrote a file there would be the worst possible way to find that out.
 *
 * The probe reads the **emitted filenames** — a module's declared name, laid
 * out (Packages §6) — never a source path, which appears nowhere in the output.
 * Only a module at the root can collide: a dotted name and a package's modules
 * emit into their own directories. The probe runs over every module, which is a
 * superset of the emitted ones, and the superset is the safe direction:
 * over-claiming only ever moves the generated file, which nothing outside this
 * compile names, while under-claiming would silently overwrite a user's.
 */
function runtimeDeclarationsBasename(units: readonly Unit[]): string {
  const claimed = new Set<string>();
  for (const { path } of units) {
    const directory = path.slice(0, Math.max(0, path.lastIndexOf("/")));
    if (directory !== "") continue;
    claimed.add(path.slice(path.lastIndexOf("/") + 1).replace(/\.hex$/, "").toLowerCase());
  }
  if (!claimed.has(RUNTIME_DECLARATIONS_STEM)) return RUNTIME_DECLARATIONS_STEM;
  for (let suffix = 1; ; suffix += 1) {
    const candidate = `${RUNTIME_DECLARATIONS_STEM}${suffix}`;
    if (!claimed.has(candidate)) return candidate;
  }
}

/**
 * The units that hold their layout address — **one address, one unit** (Packages
 * §6), the first claimant seated and every later one dropped.
 *
 * The address is the compiler's whole identity for a module: `byPath`, the
 * parsed and source maps, the import edges and the emitted specifier are all
 * keyed by it. Building those maps straight off the unit list made the *last*
 * unit at an address win while `moduleIndexOf` registered the **first**, and the
 * two disagreements that follows from are not cosmetic:
 *
 * - Two modules of one name in one package (Modules §2.2) are refused at the
 *   second header, and the one the rule *accepted* was then the one nobody
 *   could reach: an importer writing `Geo.x` against the accepted `/a.hex` was
 *   told "module `Geo` does not export `x`", because `/b.hex` was what compiled.
 * - A refused `module Hex.Option` in a project file lays out at `/Hex/Option.hex`
 *   — the injected prelude module's seat — and, pushed after the injected units,
 *   took it: the whole standard library collapsed behind one report the author
 *   could act on, and the user's file inherited `isPrelude`, and with it the
   *   `privileged` intrinsic door, by colliding with a registered member's
   *   output address. Explicit host provenance is the only replacement route.
 *
 * Seating the first is what `moduleIndexOf` already decided, so the `continue`
 * there now means what it says.
 *
 * **What a dropped unit still says, and what it does not.** Its **parse**
 * reports are surfaced with every other unclaimed unit's, and the rule that
 * refused it — the duplicate name, the first segment — was drawn from the whole
 * unit list before anything was dropped. Nothing *below* parsing runs on it, so
 * a type error in the dropped file is never reported: `/a.hex` and `/b.hex`
 * both `module Geo`, each with one, draw `/a.hex`'s alone. That is coherent
 * rather than a gap. The program is refused by the duplicate report either way,
 * §2.2 places that report at the second header, and checking a unit the
 * compiler declined to seat would report against a module the program does not
 * have.
 */
function seatOneUnitPerAddress(units: readonly Unit[]): readonly Unit[] {
  const claimed = new Set<string>();
  return units.filter(({ path }) => {
    if (claimed.has(path)) return false;
    claimed.add(path);
    return true;
  });
}

/**
 * Modules §5.1 rule 1's repair clause, answered from the program's own module
 * set (#829's Ruling A).
 *
 * A refusal of `Regex.compile` has to say whether `import Regex` would work, and
 * nothing inside a pass can know: a module's `imports` hold what it *wrote*,
 * and this is a question about a line it did not. The resolution is §3's own,
 * run for a spelling rather than for an import head, so a report and an import
 * can never disagree about where a name would land — and the two passes that
 * report rule 1's seats (the resolver's three, the checker's constraint ones)
 * ask the one function.
 */
function importRepairFor(
  written: string,
  unit: Unit,
  packages: ReadonlyMap<string | undefined, ProgramPackage>,
  index: ModuleIndex,
): ImportRepair | undefined {
  const resolution = resolveModuleName(written, packageOf(unit, packages), index);
  if (resolution.kind === "Resolved") {
    return { kind: "Resolved", fullName: resolution.module.fullName };
  }
  if (resolution.kind === "Contested") {
    return { kind: "Contested", fullNames: resolution.providers.map(({ fullName }) => fullName) };
  }
  return undefined;
}

/**
 * The package a unit's imports resolve against (Packages §3.1) — **its own**,
 * with its own `dependencies` and its own `installed` set.
 *
 * Per package, not per program: `Acme`'s `import Util` means `Acme`'s
 * dependency's `Util` (or `Acme`'s own), never the project's, whatever the
 * project names `Util`. A unit whose package the host did not describe falls
 * back to a package that sees itself and `Hex` and nothing else, which is what
 * `Hex`'s own modules get and the only safe answer for a name with no record.
 */
function packageOf(
  unit: Unit,
  packages: ReadonlyMap<string | undefined, ProgramPackage>,
): ProgramPackage {
  return packages.get(unit.packageName)
    ?? { name: unit.packageName, dependencies: [], installed: new Set() };
}

/**
 * Parses every source file into the modules it declares and seats the injected
 * `Hex` modules among them (Modules §2.2; Packages §2.2, §2.4).
 *
 * A project source replaces an embedded member only through the host's explicit
 * `trustedStandardLibraryModules` grant. The grant names the module identity;
 * the source path and basename are immaterial. A name alone is not enough: the
 * compiler also requires exactly one supplied root-project declaration of that
 * name. Missing, ambiguous, and unknown requests are diagnosed and the embedded
 * member remains in place. An ungranted same-named module remains ordinary
 * project source and participates in normal package occlusion (#843).
 *
 * **Only `.hex` sources are modules** (Packages §2.2). A host hands the compiler
 * every file it has, and a `.js` beside them is a foreign target an
 * `extern from "./world.js"` names, not a Hexagon module: parsing it would ask
 * it for a `module` header it can never carry. It stays in the file list, where
 * the extern seats read it, and never becomes a unit. A package whose sources
 * hold no `.hex` file therefore has no modules at all, and injects nothing —
 * the same answer an empty project has always given, asked of the module set
 * rather than of the file list.
 */
function gatherModules(
  sourceFiles: readonly Source.File[],
  project: ProgramPackage,
  packages: readonly ProjectPackage[],
  injectedModules: readonly InjectedModule[],
  trustedStandardLibraryModules: ReadonlySet<string>,
  diagnostics: Diagnostics.Bag,
  progress: CompileProgress,
): readonly Unit[] {
  // Packages §6: the project's own modules lie at the output root under their
  // declared names, its package segment elided — the layout's one asymmetry,
  // and the reason a project that gains a `name` moves no file. One writer,
  // because the injected members' addresses are asked for twice: once to seat
  // them, and once to ask the chain whether it already holds this one.
  const layoutPathOf = (packageName: string | undefined, declaredName: string): string =>
    moduleLayoutPath(fullModuleName(packageName, declaredName), project.name);
  const seat = (
    source: Source.File,
    parsed: Parsed.Module,
    packageName: string | undefined,
    injected: Unit["injected"],
    index: number | undefined,
  ): Unit => {
    const fullName = fullModuleName(packageName, parsed.name.text);
    return {
      source,
      parsed,
      packageName,
      declaredName: parsed.name.text,
      fullName,
      path: layoutPathOf(packageName, parsed.name.text),
      injected,
      seat: index,
    };
  };
  const moduleFiles = sourceFiles.filter(({ path }) => path.endsWith(".hex"));
  /**
   * Each dependency's own `.hex` files, seated under **that package's** name.
   *
   * A dependency's module `Geometry` is `Acme.Geometry` (§2.3) and lies at
   * `/Acme/Geometry.hex` (§6): one address, computed at the seat, from the name
   * the header declared and the package the file came in with. The file's own
   * path is read for nothing — a source path appears nowhere in the output.
   */
  const dependencyModules = packages.flatMap(({ record, files }) =>
    files.filter(({ path }) => path.endsWith(".hex")).map((source) => ({
      source,
      packageName: record.name,
    }))
  );
  const supplied = moduleFiles.flatMap((source) => {
    progress.file = source;
    progress.module = undefined;
    return parseFile(applyLayout(lex(source)), source.path).map((parsed) => ({ source, parsed }));
  });
  const adopted = new Set<Parsed.Module>();
  const units: Unit[] = [];
  // **Two allocators that cannot meet**, rather than one shared with the host.
  // A woven member's identity is its seat in the reserved range, which makes it
  // a fact about the member rather than about the program it was woven into —
  // the same argument `PRELUDE_ID_BASE` already makes for symbols, unions,
  // records and extern types, and what lets a checked seat and its spans be
  // reused by the next compile. Taking the floor from the supplied files
  // instead left a collision whenever a host minted an identity for a file it
  // did not pass — `AnalysisSession.referenceFile` gives a `hexagon.json` one —
  // and the collision was silent: two files, one number, the later shadowing
  // the earlier wherever a span is resolved back to a path.
  const mintFileId = (seat: number): Source.FileId => Source.fileId(PRELUDE_ID_BASE + seat);
  const injectedNames = new Set(injectedModules.map(({ name }) => name));
  const fallbackSpan = supplied[0]?.parsed.name.span ?? sourceFiles[0]?.span(0, 0) ?? {
    fileId: Source.fileId(0),
    start: { offset: 0, line: 0, column: 0 },
    end: { offset: 0, line: 0, column: 0 },
  };
  for (const requested of trustedStandardLibraryModules) {
    if (injectedNames.has(requested)) continue;
    diagnostics.add({
      severity: "error",
      message: `cannot replace unknown standard-library module \`${requested}\``,
      primary: fallbackSpan,
    });
  }
  // A project with no modules injects nothing: its (empty) module list needs no
  // prelude, and the compile stays what a compilation of nothing was. A
  // dependency's sources do not answer for it — a program whose *project* has no
  // module compiles nothing whatever its `node_modules` holds. Invalid trust
  // requests above are still host configuration errors and remain diagnosed.
  if (moduleFiles.length === 0) {
    for (const requested of trustedStandardLibraryModules) {
      if (!injectedNames.has(requested)) continue;
      diagnostics.add({
        severity: "error",
        message: `trusted replacement for standard-library module \`${requested}\` has no supplied declaration`,
        primary: fallbackSpan,
      });
    }
    return [];
  }
  for (const [index, member] of injectedModules.entries()) {
    const candidates = trustedStandardLibraryModules.has(member.name)
      ? supplied.filter(({ parsed }) => !adopted.has(parsed) && parsed.name.text === member.name)
      : [];
    const own = candidates.length === 1 ? candidates[0] : undefined;
    if (trustedStandardLibraryModules.has(member.name) && candidates.length !== 1) {
      const primary = candidates[1]?.parsed.name.span ?? candidates[0]?.parsed.name.span ?? fallbackSpan;
      diagnostics.add({
        severity: "error",
        message: candidates.length === 0
          ? `trusted replacement for standard-library module \`${member.name}\` has no supplied declaration`
          : `trusted replacement for standard-library module \`${member.name}\` is ambiguous; ` +
            `${candidates.length} supplied declarations match`,
        primary,
        ...(candidates.length > 1
          ? {
            labels: [{
              span: candidates[0]!.parsed.name.span,
              message: "another matching declaration is here",
            }],
          }
          : {}),
      });
    }
    if (own !== undefined) {
      adopted.add(own.parsed);
      units.push(seat(own.source, own.parsed, STANDARD_LIBRARY, member.kind, index));
      continue;
    }
    // An embedded member the chain already holds is neither re-read nor
    // re-parsed: its file and tree are the ones the seat was built from, which
    // is also what makes `unit.parsed` and the compiled module's tree the same
    // object again where a reused seat is surfaced.
    const sourcePath = `/${STANDARD_LIBRARY}/${member.name.replaceAll(".", "/")}.hex`;
    const held = cachedInjectedMember(
      index,
      Number(mintFileId(index)),
      sourcePath,
      member.source,
      layoutPathOf(STANDARD_LIBRARY, member.name),
    );
    if (held !== undefined) {
      units.push(seat(held.source, held.parsed, STANDARD_LIBRARY, member.kind, index));
      continue;
    }
    const source = new Source.File(mintFileId(index), sourcePath, member.source);
    const parsed = parseFile(applyLayout(lex(source)), source.path)[0]!;
    statistics.seatsParsed += 1;
    units.push(seat(source, parsed, STANDARD_LIBRARY, member.kind, index));
  }
  for (const { source, parsed } of supplied) {
    if (adopted.has(parsed)) continue;
    units.push(seat(source, parsed, project.name, undefined, undefined));
  }
  // Adoption above is the **project's** alone: a dependency supplying a file
  // called `Option.hex` that declares `module Option` declares `Acme.Option`,
  // an ordinary module of an ordinary package, and never takes a prelude seat.
  // The stdlib-developing-itself route is the root package's, because that is
  // the only package a host compiles as the standard library.
  for (const { source, packageName } of dependencyModules) {
    progress.file = source;
    progress.module = undefined;
    for (const parsed of parseFile(applyLayout(lex(source)), source.path)) {
      units.push(seat(source, parsed, packageName, undefined, undefined));
    }
  }
  return units;
}

/**
 * The program's module index, with the two rules that read the *set* rather
 * than one import: duplicate names within a package (Modules §2.2) and the
 * first-segment rule at **both** its seats (§2.2, Packages §6, §7).
 *
 * The two seats are one rule read against two sets. Where the declaring package
 * *sees* the offending package — a listed dependency, `Hex`, or itself
 * (Packages §3.1) — the report is at the header and its one repair is a rename.
 * Where it does not — a dependency `Bolt` that lists no `Acme` declaring
 * `module Acme.Tools`, in a program that holds both — the report is the
 * whole-program check's, worded over the *project's* own entries, since those
 * are the only ones its reader can act on.
 */
function moduleIndexOf(
  units: readonly Unit[],
  diagnostics: Diagnostics.Bag,
  project: ProgramPackage,
  packages: ReadonlyMap<string | undefined, ProgramPackage>,
): ModuleIndex {
  // Packages §3.1: the project, `Hex`, and the `dependencies` closure — a fact
  // of the package set, fixed before any import is resolved. A listed name the
  // host resolved to no package is in it too: the manifest names it, the host
  // refuses the entry with its own report, and the module rules read the set
  // the manifests name rather than a set discovery happened to fill.
  const packageNames = new Set<string>([STANDARD_LIBRARY, ...project.dependencies]);
  if (project.name !== undefined) packageNames.add(project.name);
  for (const name of packages.keys()) {
    if (name !== undefined) packageNames.add(name);
  }
  const wholeProgram: FirstSegmentContext = {
    directEntries: project.dependencies,
    bringers: bringersOf(project, [...packages.values()]),
  };
  const byFullName = new Map<string, ProgramModule>();
  /** First declaration of each name, per package, folded for the case rule. */
  const declared = new Map<string, Unit>();
  for (const unit of units) {
    const offending = firstSegmentPackage(unit.declaredName, packageNames);
    if (offending !== undefined) {
      const declaring = packages.get(unit.packageName)
        ?? { name: unit.packageName, dependencies: [], installed: new Set<string>() };
      const seen = visiblePackages(declaring).includes(offending);
      diagnostics.add({
        severity: "error",
        // The repair clause is the message's own (Modules §2.2, §10; Packages
        // §7): the header seat's one repair is a rename, and at a name the
        // casing refusal recovered under — `module hex.util` recovering as
        // `Hex.Util` — it is the repair that reaches legal code, the casing
        // rewrite being one repair of two.
        message: seen
          ? `\`${unit.declaredName}\` begins with the name of the package ` +
            `\`${offending}\`; a dotted module's first segment cannot name a package ` +
            "in the program; rename the module"
          : wholeProgramFirstSegmentMessage(
            unit.declaredName,
            // "of the project", never "of package `MyApp`": a named project is
            // still the project, and its repairs are the project's (§2.2).
            unit.packageName === project.name ? undefined : unit.packageName,
            offending,
            offending === project.name,
            wholeProgram,
          ),
        primary: unit.parsed.name.span,
        // The other package's only text is its manifest, so that is where the
        // related location points — and only where the host handed one in.
        ...(seen || packages.get(offending)?.manifest === undefined
          ? {}
          : {
            labels: [{
              span: packages.get(offending)!.manifest!,
              message: `\`${offending}\` is declared here`,
            }],
          }),
      });
      continue;
    }
    // Modules §2.2: two modules of one name in one package, compared
    // case-insensitively on the emitted filesystem's account (§11.1).
    // The separator is written as an escape, never as a literal NUL byte: a
    // source file carrying one is binary to every text tool a reader has.
    const key = `${unit.packageName ?? ""}\u0000${unit.declaredName.toLowerCase()}`;
    const first = declared.get(key);
    if (first !== undefined) {
      diagnostics.add({
        severity: "error",
        message: `module \`${unit.declaredName}\` is declared twice: ` +
          `\`${first.source.path}\` (line ${first.parsed.name.span.start.line + 1}) and ` +
          `\`${unit.source.path}\` (line ${unit.parsed.name.span.start.line + 1})`,
        primary: unit.parsed.name.span,
        fixes: [],
        // The dotted hint is the ordinary repair, and it is unspellable at a
        // name §2.1's casing refusal recovered under its **slot** (`用户`,
        // `_internal.util`): no dotting makes such a name lawful, so the hint
        // there is the repair that does — a rename, lawful and local (§2.2,
        // §10; #838).
        notes: [
          lawfulModuleName(unit.declaredName)
            ? `give one a dotted name, \`module Render.${unit.declaredName}\``
            : "rename the module",
        ],
      });
      continue;
    }
    declared.set(key, unit);
    byFullName.set(unit.fullName, {
      packageName: unit.packageName,
      declaredName: unit.declaredName,
      fullName: unit.fullName,
      // The address the unit was seated at, never laid out a second time
      // (Packages §6): the project's segment is elided at the seat, and an
      // edge that laid the full name out again would point at a file the
      // compile has not got.
      path: unit.path,
    });
  }
  return { byFullName };
}

/**
 * Modules §10's rows for a written name that resolved to nothing.
 *
 * Exported for its tests alone; every arm is reached from `compileProject` now
 * that a host hands in a dependency closure (Packages §9 (a), (c), (d)), and
 * the unit tests below it pin the wording a golden test would only sample.
 */
export function unresolvedModuleMessage(
  written: string,
  resolution: Exclude<ModuleResolution, { kind: "Resolved" }>,
): string {
  switch (resolution.kind) {
    case "Contested": {
      // A package name is code, quoted as every other name a report prints is
      // (Packages §3.3's own row: "`Acme` and `Hex`"); "this project" is prose,
      // the one participant with no name to print (Packages §2.5).
      const packages = resolution.providers.map(({ packageName }) =>
        packageName === undefined ? "this project" : `\`${packageName}\``
      );
      const spellings = resolution.providers.map(({ fullName }) => `\`import ${fullName}\``);
      return `\`${written}\` is provided by ${joinWithAnd(packages)}; write ${
        joinWithOr(spellings)
      }`;
    }
    case "SelfQualified":
      return `no module \`${written}\`; a package's own modules are imported by their ` +
        `declared names: \`import ${resolution.declaredName}\``;
    case "NotADependency":
      return `\`${resolution.packageName}\` is not a dependency of this package; add ` +
        `\`"${resolution.packageName}"\` to \`dependencies\` in \`hexagon.json\``;
    case "Unknown":
      return `no module \`${written}\`` + (resolution.nearMisses.length === 0
        ? ""
        : `; did you mean ${
          joinWithOr(resolution.nearMisses.map((name) => `\`${name}\``))
        }?`);
  }
}

function joinWithAnd(items: readonly string[]): string {
  return items.length <= 1
    ? items.join("")
    : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`;
}

function joinWithOr(items: readonly string[]): string {
  return items.length <= 1
    ? items.join("")
    : `${items.slice(0, -1).join(", ")} or ${items.at(-1)}`;
}

/**
 * The reserved floor for every **injected** identity: the symbols, unions,
 * records and extern types the members of `Hex` declare, and the files they are
 * read from.
 *
 * Above any realistic per-project count, which is what lets the two ranges be
 * compared rather than allocated against each other. A project's own ids are
 * then what a compile with no standard library would have given it, and an
 * injected module's identities and spans are a fact about that module rather
 * than about the program it was woven into — which is what makes a checked seat
 * reusable by the next compile at all (see `StandardLibrarySeat`).
 */
const PRELUDE_ID_BASE = 1_000_000;

/**
 * Whether an extern-type id came from the **per-module mint** rather than from
 * the intrinsic door's reserved band (#927, `intrinsics.ts`).
 *
 * A door-declared type's identity is a function of its inventory key alone, so
 * it is the same number in every module that declares it and in every
 * compilation. Feeding one to `nextId` would push the *mint* past it for no
 * reason — a rebasing over an id nothing rebases.
 */
function mintable(id: number): boolean {
  return id < INTRINSIC_TYPE_ID_BASE;
}

function nextId(ids: readonly number[], fallback: number): number {
  return ids.length === 0 ? fallback : Math.max(fallback, ...ids.map((id) => id + 1));
}

/** One member of the injected `Hex` list, and which of the three kinds it is. */
interface InjectedModule {
  /** The module's declared name (Modules §1) — `Option`, `Runtime.VectorTrie`. */
  readonly name: string;
  readonly source: string;
  readonly kind: "prelude" | "runtime" | "library";
}

/**
 * The package `Hex` as one ordered list: the prelude set with each runtime
 * member at the seat its `precedes` names, then the library members, then the
 * runtime members with no seat of their own.
 *
 * A `precedes` naming no prelude member is a compiler defect and is refused
 * here: it would silently put the module after the prelude, which is the one
 * placement its seat exists to forbid. *(#927.)* A member with **no**
 * `precedes` has no seat of its own — the absence says so, rather than a name
 * that missed — and the compile orders it with the library members by their
 * imports, after any library member it imports (`regex.md` §6.1); its place
 * here, last, is only where that ordering starts from.
 *
 * The library members take their seats after the prelude, and the seat is all
 * they take: they put no name in bare scope (Modules §5.5's set is the
 * prelude's), and their own visibility is the ordinary one — the whole
 * prelude, plus whatever they import. Seating them after the prelude is what
 * makes the second half true with no case of its own.
 */
function weaveInjected(
  prelude: readonly { readonly name: string; readonly source: string }[],
  runtime: readonly {
    readonly name: string;
    readonly source: string;
    /** Absent for an unseated member; see `RuntimeModule.precedes`. */
    readonly precedes?: string;
  }[],
  library: readonly { readonly name: string; readonly source: string }[],
): readonly InjectedModule[] {
  const woven: InjectedModule[] = [];
  for (const module of runtime) {
    if (module.precedes !== undefined && !prelude.some(({ name }) => name === module.precedes)) {
      throw new Error(`compiler defect: runtime module ${module.name} precedes ${module.precedes}, which is no prelude member`);
    }
  }
  for (const member of prelude) {
    for (const module of runtime) {
      if (module.precedes === member.name) {
        woven.push({ name: module.name, source: module.source, kind: "runtime" });
      }
    }
    woven.push({ name: member.name, source: member.source, kind: "prelude" });
  }
  const seated = new Set(woven.map(({ name }) => name));
  for (const member of library) {
    woven.push({ name: member.name, source: member.source, kind: "library" });
  }
  // A runtime member with no seat comes last, after the library members it may
  // import; the compile orders the two together by their imports.
  for (const module of runtime) {
    if (seated.has(module.name)) continue;
    woven.push({ name: module.name, source: module.source, kind: "runtime" });
  }
  return woven;
}

/**
 * Where a module finds each runtime module: it *is* one of them, or the
 * specifier that reaches each from here.
 *
 * A project with no path for a runtime module is one with no sources at all,
 * and its (empty) module list needs no runtime; the name is simply left out
 * and the emitter's same-directory default stands in, so neither side has to
 * hold an extra case.
 */
function runtimesFor(
  path: string,
  pathsByName: ReadonlyMap<string, string>,
): RuntimeLocations {
  return new Map(
    [...pathsByName].map(([name, runtimePath]) => [
      name,
      path === runtimePath
        ? "self" as const
        : { specifier: relativeSpecifier(path, runtimePath) },
    ]),
  );
}


/**
 * The path an **emitted** specifier names, from the module that wrote it.
 *
 * No Hexagon `import` carries a specifier since #829 — a module is named, not
 * pathed (Modules §3) — so this now serves the two places a specifier still
 * exists, and they read against **different trees**.
 *
 * The emitted module graph's specifiers are computed from the modules' names
 * (§11.2), so they are read against the *layout*: `resolveSpecifier(unit.path,
 * …)`. A **foreign** specifier is never computed and never re-based (FFI Part
 * 4 §2.1, #839): it is JavaScript's own, emitted verbatim, and resolves at
 * load from the emitted file's own place — `extern from "./world.js"` in
 * `module Deep.Nested` names `Deep/world.js`, a file Hexagon neither writes
 * nor places. The compiler reads one of these exactly once, for the refusal
 * that catches a specifier naming a Hexagon source, and takes that reading
 * against the *source* tree from the importing file's own directory
 * (`resolveSpecifier(unit.source.path, …)`) — which is the tree the author
 * wrote it in. Nothing else reads it.
 */
export function resolveSpecifier(importer: string, specifier: string): string {
  const directory = importer.slice(0, Math.max(0, importer.lastIndexOf("/")));
  const candidate = normalizePath(`${directory}/${specifier}`);
  return candidate.endsWith(".hex") ? candidate : `${candidate}.hex`;
}

/**
 * The specifier one module would write to import another — `resolveSpecifier`
 * read backwards, and the round trip is the property that matters:
 * `resolveSpecifier(importer, specifierFor(importer, target))` is `target`.
 *
 * Exported for the same reason its inverse is, and needed by the tooling tier
 * that *writes* an import line rather than reading one (Modules §5.1's LSP
 * obligation, #577). Same-directory targets keep the explicit `./`, which is
 * the only spelling the grammar admits for a relative path (§12.1: a bare
 * specifier is a package import, and those are refused), and an ascent is
 * spelled with as many `../` as the paths differ by.
 */
export function specifierFor(importer: string, target: string): string {
  const from = normalizePath(importer).split("/").slice(0, -1);
  const to = normalizePath(target).replace(/\.hex$/u, "").split("/");
  const file = to.pop()!;
  let shared = 0;
  while (shared < from.length && shared < to.length && from[shared] === to[shared]) {
    shared += 1;
  }
  const ascent = from.slice(shared).map(() => "..");
  const descent = to.slice(shared);
  const parts = [...ascent, ...descent, file];
  return ascent.length === 0 ? `./${parts.join("/")}` : parts.join("/");
}

function normalizePath(path: string): string {
  const absolute = path.startsWith("/");
  const parts: string[] = [];
  for (const part of path.replaceAll("\\", "/").split("/")) {
    if (part === "" || part === ".") continue;
    if (part === "..") parts.pop();
    else parts.push(part);
  }
  return `${absolute ? "/" : ""}${parts.join("/")}`;
}
