import { describe, expect, test } from "vitest";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { LAUNCH_NAME, launchConfiguration } from "./debug.js";

const manifest = async () => JSON.parse(await readFile(fileURLToPath(
  new URL("../package.json", import.meta.url),
), "utf8")) as {
  contributes: {
    breakpoints: { language: string }[];
    commands: { command: string; title: string }[];
    configuration: { properties: Record<string, { type?: string; default?: unknown }> };
  };
};

describe("Debug Hexagon Program", () => {
  const output = join("/work", "app", "dist");

  test("runs the emitted root under Node, reading the maps beside the build's modules", () => {
    expect(launchConfiguration({
      entry: join(output, "Main.js"),
      outputDirectory: output,
      cwd: join("/work", "app"),
      stepIntoLibraryCode: false,
    })).toMatchObject({
      type: "node",
      request: "launch",
      name: LAUNCH_NAME,
      program: join(output, "Main.js"),
      cwd: join("/work", "app"),
      outFiles: [join(output, "**", "*.js")],
    });
  });

  test("passes over the standard library by default, and Node and the runtime module always", () => {
    const launch = { entry: join(output, "Main.js"), outputDirectory: output, cwd: "/work/app" };
    expect(launchConfiguration({ ...launch, stepIntoLibraryCode: false }).skipFiles).toEqual([
      "<node_internals>/**",
      join(output, "hex.js"),
      join(output, "Hex", "**"),
    ]);
    expect(launchConfiguration({ ...launch, stepIntoLibraryCode: true }).skipFiles).toEqual([
      "<node_internals>/**",
      join(output, "hex.js"),
    ]);
  });

  test("the manifest allows breakpoints in .hex files, offers the command, and starts the setting off", async () => {
    const { contributes } = await manifest();
    expect(contributes.breakpoints).toEqual([{ language: "hexagon" }]);
    expect(contributes.commands).toContainEqual(expect.objectContaining({
      command: "hexagon.debugProgram",
      title: LAUNCH_NAME,
    }));
    expect(contributes.configuration.properties["hexagon.debug.stepIntoLibraryCode"])
      .toMatchObject({ type: "boolean", default: false });
  });
});
