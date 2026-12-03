/**
 * A module's source map, in the format ECMA-426 defines (`source-maps.md` §1),
 * written from the stops its emission recorded (`JavaScript.stops`).
 */

import type { Stop } from "./emitted.js";

/** How a map names one source, and the text it carries for it where a debugger cannot open it. */
export interface MappedSource {
  readonly name: string;
  readonly content?: string;
}

/**
 * The text of the map for the JavaScript file `file`, mapping each stop to its
 * source. `sourceOf` names a stop's file, and a stop in a file it names nothing
 * for is left out of the map.
 */
export function sourceMapText(
  file: string,
  stops: readonly Stop[],
  sourceOf: (fileId: Stop["fileId"]) => MappedSource | undefined,
): string {
  const indexes = new Map<number, number | undefined>();
  const sources: MappedSource[] = [];
  const indexOf = (fileId: Stop["fileId"]): number | undefined => {
    if (indexes.has(Number(fileId))) return indexes.get(Number(fileId));
    const source = sourceOf(fileId);
    const index = source === undefined ? undefined : sources.push(source) - 1;
    indexes.set(Number(fileId), index);
    return index;
  };
  // The format's fields, each relative to the one before it (ECMA-426 §8):
  // the column within its line, and the source, line and column across them.
  const lines: string[][] = [];
  let previousSource = 0;
  let previousLine = 0;
  let previousColumn = 0;
  let line = -1;
  let previousGenerated = 0;
  for (const stop of stops) {
    const source = indexOf(stop.fileId);
    if (source === undefined) continue;
    while (line < stop.generatedLine) {
      lines.push([]);
      line += 1;
      previousGenerated = 0;
    }
    lines[line]!.push(
      vlq(stop.generatedColumn - previousGenerated) +
        vlq(source - previousSource) +
        vlq(stop.sourceLine - previousLine) +
        vlq(stop.sourceColumn - previousColumn),
    );
    previousGenerated = stop.generatedColumn;
    previousSource = source;
    previousLine = stop.sourceLine;
    previousColumn = stop.sourceColumn;
  }
  const map = {
    version: 3,
    file,
    sources: sources.map(({ name }) => name),
    ...(sources.some(({ content }) => content !== undefined)
      ? { sourcesContent: sources.map(({ content }) => content ?? null) }
      : {}),
    names: [],
    mappings: lines.map((segments) => segments.join(",")).join(";"),
  };
  return `${JSON.stringify(map)}\n`;
}

/** The last line of a module with a map: the format's link to the map beside it (`source-maps.md` §3). */
export function sourceMapLink(mapName: string): string {
  return `//# sourceMappingURL=${encodeURIComponent(mapName)}\n`;
}

/**
 * A path as a relative URL: each segment percent-encoded, so a space, `#` or
 * `?` in a directory's name stays part of the path.
 */
export function pathUrl(path: string): string {
  return path.split("/").map(encodeURIComponent).join("/");
}

const BASE64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

/** One number as the format's base64 VLQ: sign in the lowest bit, five bits a digit, low digits first. */
function vlq(value: number): string {
  let rest = value < 0 ? (-value << 1) | 1 : value << 1;
  let text = "";
  do {
    let digit = rest & 31;
    rest >>>= 5;
    if (rest > 0) digit |= 32;
    text += BASE64[digit]!;
  } while (rest > 0);
  return text;
}
