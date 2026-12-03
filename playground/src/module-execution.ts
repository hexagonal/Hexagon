/**
 * Rewrites compiler-owned relative ESM imports to already-created Blob URLs.
 * A `node:` import is looked up under its own specifier, which is where the
 * worker files the playground's stand-ins (`host-modules.ts`).
 */
export function linkModule(
  javascript: string,
  importerPath: string,
  moduleUrls: ReadonlyMap<string, string>,
): string {
  return javascript.replace(
    /^(\s*import(?:[^;\n]*?\sfrom)?\s+)(["'])([^"']+)\2;/gmu,
    (statement, prefix: string, _quote: string, specifier: string) => {
      const target = specifier.startsWith("node:")
        ? specifier
        : resolveModulePath(importerPath, specifier);
      const url = target === undefined ? undefined : moduleUrls.get(target);
      return url === undefined ? statement : `${prefix}${JSON.stringify(url)};`;
    },
  );
}

/**
 * `javascript` with its source map written into its last line, as a host with
 * no files writes it (`spec/source-maps.md` §3): a `data:` URL, which a
 * browser's developer tools read for a Blob module as for a file.
 */
export function withInlineSourceMap(javascript: string, sourceMap: string): string {
  const bytes = new TextEncoder().encode(sourceMap);
  let binary = "";
  for (let at = 0; at < bytes.length; at += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
  }
  const separator = javascript === "" || javascript.endsWith("\n") ? "" : "\n";
  return `${javascript}${separator}//# sourceMappingURL=data:application/json;charset=utf-8;base64,${btoa(binary)}\n`;
}

export function resolveModulePath(
  importerPath: string,
  specifier: string,
): string | undefined {
  if (!specifier.startsWith("./") && !specifier.startsWith("../")) return undefined;
  const directory = importerPath.slice(0, Math.max(0, importerPath.lastIndexOf("/")));
  const parts: string[] = [];
  for (const part of `${directory}/${specifier}`.split("/")) {
    if (part === "" || part === ".") continue;
    if (part === "..") parts.pop();
    else parts.push(part);
  }
  const path = `/${parts.join("/")}`;
  return path.endsWith(".js") ? `${path.slice(0, -3)}.hex` : path;
}
