import { describe, expect, test } from "vitest";

import { linkModule, resolveModulePath, withInlineSourceMap } from "./module-execution";

describe("playground module execution", () => {
  test("resolves emitted JavaScript specifiers back to virtual Hexagon paths", () => {
    expect(resolveModulePath("/main.hex", "./Mगणित.js")).toBe("/Mगणित.hex");
    expect(resolveModulePath("/app/main.hex", "../shared.js")).toBe("/shared.hex");
    expect(resolveModulePath("/main.hex", "node:url")).toBeUndefined();
  });

  test("links namespace, named, and effect imports without touching strings", () => {
    const source =
      'import * as Mगणित from "./Mगणित.js";\n' +
      'import { value } from "./Value.js";\n' +
      'import "./Effect.js";\n' +
      'console.log("./Mगणित.js");\n';
    const linked = linkModule(source, "/main.hex", new Map([
      ["/Mगणित.hex", "blob:math"],
      ["/Value.hex", "blob:value"],
      ["/Effect.hex", "blob:effect"],
    ]));

    expect(linked).toBe(
      'import * as Mगणित from "blob:math";\n' +
      'import { value } from "blob:value";\n' +
      'import "blob:effect";\n' +
      'console.log("./Mगणित.js");\n',
    );
  });

  test("links a node: import to the stand-in filed under its specifier, and leaves others", () => {
    const source =
      'import { writeSync as writeBytes } from "node:fs";\n' +
      'import process from "node:process";\n' +
      'import { join } from "node:path";\n';
    const linked = linkModule(source, "/Hex/Stdio.hex", new Map([
      ["node:fs", "blob:fs"],
      ["node:process", "blob:process"],
    ]));

    expect(linked).toBe(
      'import { writeSync as writeBytes } from "blob:fs";\n' +
      'import process from "blob:process";\n' +
      'import { join } from "node:path";\n',
    );
  });

  test("appends a module's map as a base64 data: URL that decodes to the map, UTF-8 and all", () => {
    const map = '{"version":3,"sources":["hex:///Mगणित.hex"],"sourcesContent":["let π = \'😀\'"]}\n';
    const linked = withInlineSourceMap("const x = 1;\n", map);
    const [code, link] = linked.split("//# sourceMappingURL=");
    expect(code).toBe("const x = 1;\n");
    const prefix = "data:application/json;charset=utf-8;base64,";
    expect(link!.startsWith(prefix)).toBe(true);
    expect(link!.endsWith("\n")).toBe(true);
    const bytes = Uint8Array.from(atob(link!.slice(prefix.length, -1)), (c) => c.charCodeAt(0));
    expect(new TextDecoder().decode(bytes)).toBe(map);
  });

  test("starts the link on a line of its own, and encodes a map longer than one chunk", () => {
    const map = `{"mappings":"${"A".repeat(0x8000 * 2 + 7)}"}`;
    const linked = withInlineSourceMap("f()", map);
    expect(linked.startsWith("f()\n//# sourceMappingURL=data:")).toBe(true);
    expect(atob(linked.slice(linked.indexOf("base64,") + 7, -1))).toBe(map);
  });
});
