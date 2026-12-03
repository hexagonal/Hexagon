import { execFile } from "node:child_process";
import { mkdtemp, mkdir, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import { tmpdir } from "node:os";
import { afterEach, describe, expect, test } from "vitest";
import { normalizePath } from "../../host/src/index.js";
import { type BuiltOutput, fileHasIdentity, runCommand } from "./command.js";
import type { writeOutput } from "./output.js";

const temporary: string[] = [];

afterEach(async () => {
  await Promise.all(temporary.splice(0).map((path) => rm(path, { recursive: true, force: true })));
});

async function workspace(files: Readonly<Record<string, string>>): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "hexc-command-"));
  temporary.push(root);
  for (const [relative, text] of Object.entries(files)) {
    const path = join(root, relative);
    await mkdir(join(path, ".."), { recursive: true });
    await writeFile(path, text, "utf8");
  }
  return root;
}

function capture(root: string, write?: typeof writeOutput) {
  let stdout = "";
  let stderr = "";
  return {
    context: {
      cwd: root,
      stdout: (text: string) => { stdout += text; },
      stderr: (text: string) => { stderr += text; },
      ...(write === undefined ? {} : { write }),
    },
    stdout: () => stdout,
    stderr: () => stderr,
  };
}

describe("CLI project integration", () => {
  test("matches a Windows-native discovered path to a canonical root identity", () => {
    expect(fileHasIdentity({
      path: "C:\\work\\project\\Main.hex",
      realPath: "C:\\work\\project\\Main.hex",
    }, "C:/work/project/Main.hex")).toBe(true);
  });

  test("check selects a manifestless root, ignores an unrelated body error, and writes nothing", async () => {
    const root = await workspace({
      "Main.hex": "module Main\n\nexport let answer: Int = 42\n",
      "Draft.hex": "module Draft\n\nlet broken: Int = False\n",
    });
    let writes = 0;
    const io = capture(root, async () => { writes += 1; });
    expect(await runCommand(["check", "Main.hex"], io.context), io.stderr()).toBe(0);
    expect(writes).toBe(0);
    expect(io.stderr()).toBe("");
  });

  test("build hands artifacts and root metadata to the writer and reports the emitted entry", async () => {
    const root = await workspace({
      "hexagon.json": "{}\n",
      "src/Main.hex": "module Main\n\nexport let answer: Int = 42\n",
    });
    let request: Parameters<typeof writeOutput>[0] | undefined;
    let built: BuiltOutput | undefined;
    const io = capture(root, async (given) => { request = given; });
    expect(await runCommand(["build", "src/Main.hex"], { ...io.context, built: (output) => { built = output; } }), io.stderr()).toBe(0);
    const canonicalRoot = normalizePath(await realpath(root));
    // What a host that runs the program (the editor's debug command) is told.
    expect(built).toEqual({
      projectDirectory: canonicalRoot,
      outputDirectory: join(canonicalRoot, "dist"),
      entries: [join(canonicalRoot, "dist/Main.js")],
    });
    expect(request?.projectDirectory).toBe(canonicalRoot);
    expect(request?.outputDirectory).toBe(join(canonicalRoot, "dist"));
    expect([...request!.artifacts.keys()]).toEqual(expect.arrayContaining(["Main.js", "Main.d.ts", "package.json"]));
    expect(request?.roots).toEqual([normalizePath(join(canonicalRoot, "src/Main.hex"))]);
    expect(io.stdout()).toContain(join(canonicalRoot, "dist/Main.js"));
  });

  test("build writes each module's map beside it, naming the project's files from the map's directory", async () => {
    const root = await workspace({
      "hexagon.json": "{}\n",
      "src/Main.hex": "module Main\n\nimport Shapes.Square\n\nexport let sides: Vector(Int) = [Square.side].map((n) => n * 2)\n",
      "src/Shapes/Square.hex": "module Shapes.Square\n\nexport let side: Int = 21\n",
    });
    let request: Parameters<typeof writeOutput>[0] | undefined;
    const io = capture(root, async (given) => { request = given; });
    expect(await runCommand(["build", "src/Main.hex"], io.context), io.stderr()).toBe(0);
    const artifacts = request!.artifacts;
    const map = (path: string) => JSON.parse(artifacts.get(path)!) as { file: string; sources: string[] };
    expect(artifacts.get("Main.js")).toMatch(/\n\/\/# sourceMappingURL=Main\.js\.map\n$/u);
    expect(map("Main.js.map")).toMatchObject({ file: "Main.js", sources: ["../src/Main.hex"] });
    expect(artifacts.get("Shapes/Square.js")).toMatch(/\n\/\/# sourceMappingURL=Square\.js\.map\n$/u);
    expect(map("Shapes/Square.js.map")).toMatchObject({ file: "Square.js", sources: ["../../src/Shapes/Square.hex"] });
    const library = [...artifacts.keys()].filter((path) => path.startsWith("Hex/") && path.endsWith(".js.map"));
    // A module with no stop, one of declarations alone, names no source.
    const named = library.filter((path) => map(path).sources.length > 0);
    expect(named.length).toBeGreaterThan(0);
    for (const path of named) {
      expect(map(path).sources).toEqual([`hex:///${path.slice(0, -".js.map".length)}.hex`]);
    }
    // The runtime module is no Hexagon source, and has no map (Source Maps §1).
    expect(artifacts.has("hex.js.map")).toBe(false);
  });

  test("an output directory named from the working directory is counted from where the sources are", async () => {
    // The temporary directory is reached through a symbolic link on macOS,
    // and discovery resolves the project's: the two spellings must agree.
    const root = await workspace({
      "hexagon.json": "{}\n",
      "src/Main.hex": "module Main\n\nexport let answer: Int = 42\n",
    });
    let request: Parameters<typeof writeOutput>[0] | undefined;
    const io = capture(root, async (given) => { request = given; });
    let built: BuiltOutput | undefined;
    expect(await runCommand(["build", "src/Main.hex", "--out-dir", "build/js"], {
      ...io.context,
      built: (output) => { built = output; },
    }), io.stderr()).toBe(0);
    // And a host that runs the program is told the spelling Node will report.
    const canonicalRoot = await realpath(root);
    expect(built?.outputDirectory).toBe(join(canonicalRoot, "build/js"));
    expect(built?.entries).toEqual([join(canonicalRoot, "build/js/Main.js")]);
    expect(JSON.parse(request!.artifacts.get("Main.js.map")!).sources).toEqual(["../../src/Main.hex"]);
  });

  test("Node reads the written map: a fault's stack names the Hexagon source", async () => {
    const root = await workspace({
      "hexagon.json": "{}\n",
      "src/Main.hex": "module Main\n\nlet fail(n: Int): Int =\n    assert n > 5\n    n\n\nDebug.log(\"${fail(1)}\")\n",
    });
    const io = capture(root);
    expect(await runCommand(["build", "src/Main.hex"], io.context), io.stderr()).toBe(0);
    const written = await readFile(join(root, "dist/Main.js.map"), "utf8");
    expect(JSON.parse(written).sources).toEqual(["../src/Main.hex"]);
    const run = promisify(execFile)(process.execPath, ["--enable-source-maps", join(root, "dist/Main.js")]);
    const failure = await run.then(() => undefined, (error: { stderr: string }) => error.stderr);
    expect(failure).toMatch(/src\/Main\.hex:4:/u);
  }, 30_000);

  test("an excluded explicit root fails before compilation", async () => {
    const root = await workspace({
      "hexagon.json": '{"exclude":["drafts"]}\n',
      "Main.hex": "module Main\n",
      "drafts/Bad.hex": "module Bad\n",
    });
    const io = capture(root);
    expect(await runCommand(["check", "drafts/Bad.hex"], io.context)).toBe(1);
    expect(io.stderr()).toContain("excluded from its project");
  });

  test("a program nested past the compiler's stack is an ordinary error, not an internal one (#1318)", async () => {
    const root = await workspace({
      // One line: the report underlines the header, not all 40,000 brackets.
      "Main.hex": `module Main; let x = ${"(".repeat(20_000)}1${")".repeat(20_000)}\n`,
    });
    const io = capture(root);
    expect(await runCommand(["check", "Main.hex"], io.context)).toBe(1);
    expect(io.stderr()).toContain("the compiler ran out of stack reading this module");
    expect(io.stderr()).not.toContain("internal compiler error");
    expect(io.stderr()).toMatch(/^\s*\| \^{11}$/mu);
  }, 60_000);
});
