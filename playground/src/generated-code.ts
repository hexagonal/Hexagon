import type { GeneratedSection, UnpublishedHandle } from "./protocol";

/** Groups editions by their originating Hexagon declaration for UI navigation. */
export function groupGeneratedSections(
  sections: readonly GeneratedSection[],
): ReadonlyMap<string, readonly GeneratedSection[]> {
  const groups = new Map<string, GeneratedSection[]>();
  for (const section of sections) {
    const existing = groups.get(section.sourceName) ?? [];
    existing.push(section);
    groups.set(section.sourceName, existing);
  }
  return groups;
}

/**
 * One edition as the build report shows it: the JavaScript body this module
 * renders, and the `.d.ts` face rendered from the same plan row. A §8.3 copy is
 * reported the same way, and never has a face.
 *
 * The two sizes are carried side by side and never summed. Zero-Cost
 * Fundamental Exports §10 accepts the editions on the condition that "the
 * emitted JS size and `.d.ts` size attributable to generated specializations
 * and to §8.3's copies" are available, and the two artefacts grow differently —
 * a total would hide the very difference the measurement is for.
 */
export interface ReportedEdition {
  readonly section: GeneratedSection;
  /**
   * What this edition's face and its documentation block weigh, or `undefined`
   * where the edition published no face at all.
   *
   * The absent case is ordinary here rather than exceptional: this pane previews
   * private editions, and a private declaration reaches no `.d.ts`. `undefined`
   * rather than `0` because "published nothing" and "published something empty"
   * are different claims, and only the first is true.
   */
  readonly declarationBytes: number | undefined;
}

/** Every edition one source declaration minted, with both artefacts' totals. */
export interface ReportedExport {
  readonly sourceName: string;
  readonly editions: readonly ReportedEdition[];
  readonly javaScriptBytes: number;
  /** The faces that were published, summed; `0` where none were. */
  readonly declarationBytes: number;
  /** How many of these editions published no face — all of them, or none. */
  readonly facesMissing: number;
}

/**
 * What the generated-sections panel has to show, independent of the tab gate the
 * host applies on top of it.
 *
 * `hasContent` is the whole point of the type. §3.4's list has to reach the
 * author in the case where nothing was generated — §16(h)'s `heaviest`, where
 * the module publishes no entry point and therefore no edition either — which is
 * exactly when a panel keyed on the edition list alone would not render.
 */
export interface GeneratedSectionsPanel {
  readonly exports: readonly ReportedExport[];
  readonly zeroEntryPointNote: string | undefined;
  /** FFI Part 9 §3's report: one line per instance that publishes no handle. */
  readonly unpublishedHandleNote: string | undefined;
  readonly hasContent: boolean;
}

export function generatedSectionsPanel(
  javaScriptSections: readonly GeneratedSection[],
  declarationSections: readonly GeneratedSection[],
  zeroEntryPointExports: readonly string[],
  unpublishedHandles: readonly UnpublishedHandle[] = [],
): GeneratedSectionsPanel {
  const exports = reportGeneratedEditions(javaScriptSections, declarationSections);
  const zeroEntryPointNote = formatZeroEntryPointExports(zeroEntryPointExports);
  const unpublishedHandleNote = formatUnpublishedHandles(unpublishedHandles);
  return {
    exports,
    zeroEntryPointNote,
    unpublishedHandleNote,
    hasContent: exports.length > 0 || zeroEntryPointNote !== undefined ||
      unpublishedHandleNote !== undefined,
  };
}

/**
 * Pairs the two artefacts' rows for the same edition, grouped by the declaration
 * they were minted from.
 *
 * The JavaScript list leads because it is the containing one — every face has a
 * body and the reverse fails for private editions and for §8.3's copies — and
 * the pairing key is the
 * generated name: both artefacts render from one plan, so a name identifies an
 * edition across them (Algorithm N, §6.1).
 *
 * Nothing pairs by position, and the difference is not merely one of length.
 * The `.d.ts` list omits every private edition wherever it sits, so a private
 * declaration rendered ahead of an exported one displaces every index after it
 * — and a positional pairing then credits the private declaration with the
 * exported one's faces while reporting the exported one as having published
 * none. The two lists measure equal whenever no constrained declaration is
 * private, which is why a length check is no guard at all.
 */
export function reportGeneratedEditions(
  javaScriptSections: readonly GeneratedSection[],
  declarationSections: readonly GeneratedSection[],
): readonly ReportedExport[] {
  const faces = new Map(
    declarationSections.map((section) => [section.generatedName, section.bytes]),
  );
  return [...groupGeneratedSections(javaScriptSections)].map(([sourceName, sections]) => {
    const editions = sections.map((section) => ({
      section,
      declarationBytes: faces.get(section.generatedName),
    }));
    return {
      sourceName,
      editions,
      // Summed from `bytes` on both sides. An offset span would be the same
      // number only for text that is entirely ASCII, and a doc comment is where
      // it would stop being.
      javaScriptBytes: editions.reduce((total, { section }) => total + section.bytes, 0),
      declarationBytes: editions.reduce(
        (total, { declarationBytes }) => total + (declarationBytes ?? 0),
        0,
      ),
      facesMissing: editions.filter(({ declarationBytes }) => declarationBytes === undefined)
        .length,
    };
  });
}

/**
 * `plusInt · Int · 148 B JS · 96 B .d.ts` — one edition, both artefacts — or
 * `__max_StringInt · String, Int · copy · 210 B JS · no .d.ts face` for a copy,
 * which is named as one because it is there only because a call uses it.
 */
export function formatEditionLabel({ section, declarationBytes }: ReportedEdition): string {
  return [
    section.generatedName,
    section.typeArguments.join(", "),
    ...(section.kind === "Copy" ? ["copy"] : []),
    `${section.bytes} B JS`,
    declarationBytes === undefined ? "no .d.ts face" : `${declarationBytes} B .d.ts`,
  ].join(" · ");
}

/**
 * `plus (4, 592 B JS · 384 B .d.ts)` — one declaration's editions, totalled —
 * or `max (2 copies, 420 B JS · no .d.ts faces)`. A declaration has editions or
 * copies and never both: copies are made only of an export with two or more
 * constrained variables, which has no editions (§3.2, §8.3).
 */
export function formatExportLabel(entry: ReportedExport): string {
  const count = entry.editions.length;
  const copies = entry.editions.every(({ section }) => section.kind === "Copy");
  return `${entry.sourceName} (${copies ? `${count} ${count === 1 ? "copy" : "copies"}` : count}, ` +
    `${entry.javaScriptBytes} B JS · ${formatDeclarationTotal(entry)})`;
}

function formatDeclarationTotal(entry: ReportedExport): string {
  if (entry.facesMissing === 0) return `${entry.declarationBytes} B .d.ts`;
  // Every edition of one declaration publishes a face or none of them does — the
  // two artefacts plan from the same rows and differ only over whether private
  // declarations are planned at all. The mixed wording is written anyway rather
  // than asserted away, because a total that quietly omitted some editions would
  // be the one reading a §10 measurement must not have.
  if (entry.facesMissing === entry.editions.length) {
    return entry.editions.length === 1 ? "no .d.ts face" : "no .d.ts faces";
  }
  return `${entry.declarationBytes} B .d.ts, ${entry.facesMissing} without a face`;
}

/**
 * §3.4's list in one line, or nothing where every export publishes an entry
 * point.
 *
 * The absence is stated the way the spec's own visibility obligation states it —
 * the export "currently has no JavaScript entry points" — because that is the
 * fact an author targeting JS consumers came to inspect. It is not a warning:
 * the export is legal, and it remains a working Hexagon export that another
 * module imports, honors the constraint for, and calls (§3.4, §16(h)).
 */
export function formatZeroEntryPointExports(
  exports: readonly string[],
): string | undefined {
  if (exports.length === 0) return undefined;
  return `No JavaScript entry points: ${exports.join(", ")}`;
}

/**
 * FFI Part 9 §3's report in plain words, one line per instance: the handle it
 * would have published, the instance, and why it publishes none — or nothing
 * where every instance that qualifies published its handle.
 *
 * Like §3.4's list it is a statement about the emitted surface, not a
 * warning: the instance is lawful and works for Hexagon code.
 */
export function formatUnpublishedHandles(
  handles: readonly UnpublishedHandle[],
): string | undefined {
  if (handles.length === 0) return undefined;
  const why = (handle: UnpublishedHandle): string => {
    const others = (handle.with ?? []).join(" and ");
    switch (handle.reason) {
      case "withheld":
        // The cause may be a base the instance's constraint extends, and the
        // line says which: the instance's own constraint's members may be fine.
        return handle.cause === undefined || handle.instance.startsWith(`${handle.cause}<`)
          ? "its constraint's members use Seq/Array/JsMap/JsSet, which cannot be published yet"
          : `its base constraint ${handle.cause}'s members use Seq/Array/JsMap/JsSet, which cannot be published yet`;
      case "tie":
        return `shares its name with ${others}`;
      case "base":
        if (handle.builtIn === true) {
          return `its base instance ${others} is built by the compiler here, not held as a public handle`;
        }
        return `its base instance ${others}${handle.module === undefined ? "" : ` in ${handle.module}`} has no public handle`;
    }
  };
  return handles
    .map((handle) =>
      `${handle.inModule === undefined ? "" : `${handle.inModule}: `}` +
      `No public handle ${handle.name} for ${handle.instance}: ${why(handle)}`
    )
    .join("\n");
}

/** Renders one non-semantic view over the compiler's complete JavaScript artefact. */
export function renderGeneratedCodeView(
  javascript: string,
  sections: readonly GeneratedSection[],
  view: string,
): string {
  if (view === "complete" || sections.length === 0) return javascript;
  if (view.startsWith("specialization:")) {
    const name = view.slice("specialization:".length);
    const section = sections.find(({ generatedName }) => generatedName === name);
    if (section !== undefined) {
      const heading =
        `// ${section.generatedName} — ${section.sourceName}<${section.typeArguments.join(", ")}> · ${section.bytes} B\n`;
      return heading + javascript.slice(section.startOffset, section.endOffset) + "\n";
    }
  }

  let sourceShaped = javascript;
  const groups = [...groupGeneratedSections(sections)].map(
    ([sourceName, editions]) => ({
      sourceName,
      editions,
      startOffset: Math.min(...editions.map(({ startOffset }) => startOffset)),
      endOffset: Math.max(...editions.map(({ endOffset }) => endOffset)),
      bytes: editions.reduce((total, edition) => total + edition.bytes, 0),
    }),
  ).sort((left, right) => right.startOffset - left.startOffset);
  for (const group of groups) {
    const summary =
      `// ${group.sourceName} — ${group.editions.length} generated specializations hidden (${group.bytes} B)`;
    sourceShaped =
      sourceShaped.slice(0, group.startOffset) + summary +
      sourceShaped.slice(group.endOffset);
  }
  for (const section of sections) {
    sourceShaped = sourceShaped.replace(
      new RegExp(`^export \\{ ${escapeRegularExpression(section.generatedName)} \\};\\n?`, "mu"),
      "",
    );
  }
  sourceShaped = sourceShaped.replace(INTERNAL_CONSTRAINED_EXPORT, "");
  return sourceShaped;
}

/**
 * The Hexagon-to-Hexagon export of a constrained binding — the trailing-evidence
 * edition, which no `.d.ts` face admits and no reader of the source-shaped view
 * wrote.
 *
 * Keyed on the **alias**, because the local no longer predicts it: since #430
 * the alias is the binding's own name under Lexer §3.2's reserved prefix
 * (`export { plus as __plus };`), and either side may carry a collision suffix
 * independently. What separates this family from the other aliased exports is
 * the character after the prefix. Hexagon terms are non-uppercase-start, so a
 * `__`-alias that continues in lower case is one of these; the dictionary
 * exports beside it are `__<Constraint>_<Type>` and continue in upper case
 * (Dictionary Sharing §5). A specialization or a boundary wrapper aliases to an
 * ordinary source name and carries no prefix at all.
 */
const INTERNAL_CONSTRAINED_EXPORT =
  /^export \{ [$_\p{ID_Start}][\p{ID_Continue}$\u200c\u200d]* as __(?![\p{Lu}\p{Lt}])[$_\p{ID_Start}][\p{ID_Continue}$\u200c\u200d]* \};\n?/gmu;

function escapeRegularExpression(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
}

/**
 * What the `.d.ts` pane holds: the shipped file, or a note in its place — the
 * Playground's own words, never shown as file text.
 */
export type DeclarationFileView =
  | { readonly kind: "file"; readonly text: string }
  | { readonly kind: "note"; readonly text: string };

/** The `.d.ts` pane's note for a module that exports nothing. */
export const EXPORTS_NOTHING_NOTE = "This module exports nothing, so its `.d.ts` is empty.";

/**
 * The `.d.ts` pane's note for a module that exports, but whose exports publish
 * no TypeScript declaration — a constraint that publishes no dictionary
 * interface (one declaring an implied type, FFI Part 9 §2), or an export of
 * Zero-Cost Fundamental Exports §3.4 — so its file is the bare module marker.
 */
export const EXPORTS_UNDECLARED_NOTE =
  "This module's exports have no TypeScript declarations, so its `.d.ts` is empty.";

/**
 * The whole `.d.ts` the emitter writes when nothing else made the file a
 * module. The compiler exports no constant or flag for it, so this is the
 * emitter's text, compared exactly.
 */
const BARE_DECLARATION_FILE = "export {};\n";

/**
 * The `.d.ts` pane's content: the module's shipped declaration file, unless
 * that file is empty in effect. A module that exports nothing ships
 * `export {};` alone; so does a module whose exports publish no declaration.
 * Either way the pane says why in a note, which is the Playground's words and
 * not the file's. A file that declares anything is always shown.
 */
export function declarationFileView(
  declarationFile: string,
  exportsNothing: boolean,
): DeclarationFileView {
  if (exportsNothing) return { kind: "note", text: EXPORTS_NOTHING_NOTE };
  if (declarationFile === BARE_DECLARATION_FILE) {
    return { kind: "note", text: EXPORTS_UNDECLARED_NOTE };
  }
  return { kind: "file", text: declarationFile };
}
