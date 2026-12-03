/**
 * The launch "Debug Hexagon Program" hands VS Code's JavaScript debugger: Node
 * on the root a build emitted, reading the source maps the build wrote beside
 * each module (`spec/source-maps.md`).
 */

import { join } from "node:path";

/** What a launch needs to know about the build it runs, and the user's setting. */
export interface HexagonLaunch {
  /** The emitted root module to run. */
  readonly entry: string;
  /** The directory the build wrote its modules under. */
  readonly outputDirectory: string;
  /** Where Node runs from: the project's directory. */
  readonly cwd: string;
  /** The setting "Step into library code". */
  readonly stepIntoLibraryCode: boolean;
}

/** The launch's name, as VS Code shows it in its debug toolbar and call stack. */
export const LAUNCH_NAME = "Debug Hexagon Program";

/**
 * A `node` launch configuration for VS Code's JavaScript debugger.
 *
 * Stepping always passes over Node's own code and the runtime module `hex.js`,
 * which has no Hexagon source, and passes over the standard library's modules
 * (`Hex/` in the output) unless the user asks to step into library code
 * (Source Maps §6). The debugger matches these against the emitted files; it
 * does not read a map's `ignoreList`. Code a module inlines from the runtime
 * maps to no stop, and the debugger's smart stepping passes over it.
 */
export function launchConfiguration(launch: HexagonLaunch): {
  readonly type: "node";
  readonly request: "launch";
  readonly name: string;
  readonly program: string;
  readonly cwd: string;
  readonly outFiles: readonly string[];
  readonly skipFiles: readonly string[];
} {
  const library = join(launch.outputDirectory, "Hex", "**");
  return {
    type: "node",
    request: "launch",
    name: LAUNCH_NAME,
    program: launch.entry,
    cwd: launch.cwd,
    outFiles: [join(launch.outputDirectory, "**", "*.js")],
    skipFiles: [
      "<node_internals>/**",
      join(launch.outputDirectory, "hex.js"),
      ...(launch.stepIntoLibraryCode ? [] : [library]),
    ],
  };
}
