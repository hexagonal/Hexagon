import { readFile, realpath, stat } from "node:fs/promises";
import { dirname, extname, resolve } from "node:path";
import {
  compileProject,
  Source,
  type ProjectOptions,
  type ProjectPackage,
} from "../../compiler/src/index.js";
import {
  discoverPrograms,
  messageOf,
  normalizePath,
  type FoundFile,
  type Program,
} from "../../host/src/index.js";
import { artifactsOf, emittedRootPaths } from "./artifacts.js";
import { HELP, parseArguments, UsageError, VERSION } from "./arguments.js";
import { renderDiagnostic, renderSeatedProblem } from "./diagnostics.js";
import { canonicalProspectiveOutputPath, OutputError, writeOutput } from "./output.js";

interface CommandContext {
  readonly cwd: string;
  readonly stdout: (text: string) => void;
  readonly stderr: (text: string) => void;
  readonly write?: typeof writeOutput;
  /** Told where a successful build wrote, and its emitted roots: for a host that runs them. */
  readonly built?: (output: BuiltOutput) => void;
}

/**
 * Where a build wrote its output, and the emitted root modules' paths in it,
 * spelled through symbolic links; and the directory of the project it built.
 */
export interface BuiltOutput {
  readonly projectDirectory: string;
  readonly outputDirectory: string;
  readonly entries: readonly string[];
}

class ProjectError extends Error {
  override readonly name = "ProjectError";
}

/** Runs one invocation and returns the process status without exiting its host. */
export async function runCommand(
  arguments_: readonly string[],
  context: CommandContext,
): Promise<number> {
  try {
    const invocation = parseArguments(arguments_);
    if (invocation.kind === "help") {
      context.stdout(HELP);
      return 0;
    }
    if (invocation.kind === "version") {
      context.stdout(`${VERSION}\n`);
      return 0;
    }

    const roots = await validateRoots(invocation.roots, context.cwd);
    const discoveryFailures: string[] = [];
    const programs = await discoverPrograms(
      roots.map((path) => dirname(path)),
      (message) => discoveryFailures.push(message),
    );
    if (discoveryFailures.length > 0) throw new ProjectError(discoveryFailures.join("\n"));
    const program = ownerOf(roots[0]!, programs);
    if (program === undefined) {
      throw new ProjectError(`root is excluded from its project or is not a project source: ${roots[0]}`);
    }
    for (const root of roots.slice(1)) {
      if (ownerOf(root, programs) !== program) {
        throw new ProjectError(`all roots must belong to the same project; ${root} does not belong to ${program.directory}`);
      }
    }

    const manifestText = new Map<string, string>();
    manifestText.set(program.manifestPath, await readableText(program.manifestPath, !program.hasManifest));
    for (const dependency of program.packages) {
      manifestText.set(dependency.manifestPath, dependency.manifestText);
    }
    for (const problem of program.problems) {
      context.stderr(`${renderSeatedProblem(problem, manifestText.get(problem.path))}\n`);
    }
    if (program.problems.some(({ severity }) => severity === "error")) {
      if (invocation.kind === "build") {
        context.stderr("Build failed. Previous output was left unchanged.\n");
      }
      return 1;
    }

    const loaded = await loadProgram(program, roots);
    const outputDirectory = invocation.kind !== "build"
      ? undefined
      : invocation.outputDirectory === undefined
      ? resolve(program.directory, "dist")
      : resolve(context.cwd, invocation.outputDirectory);
    // The output directory through its symbolic links, as discovery spells the
    // sources and as Node names a module it runs.
    const canonicalOutput = outputDirectory === undefined ? undefined : await mapDirectoryOf(outputDirectory);
    const compiled = compileProject(loaded.files, {
      ...optionsOf(program, loaded.packages),
      roots: loaded.rootIds,
      // A source map names a project file by its path from the map's own
      // directory (Source Maps §1), counted in the spelling the sources have.
      ...(canonicalOutput === undefined ? {} : { outputDirectory: normalizePath(canonicalOutput) }),
    });
    for (const diagnostic of compiled.diagnostics) {
      context.stderr(`${renderDiagnostic(diagnostic, loaded.sources)}\n`);
    }
    if (compiled.diagnostics.some(({ severity }) => severity === "error")) {
      if (invocation.kind === "build") {
        context.stderr("Build failed. Previous output was left unchanged.\n");
      }
      return 1;
    }
    if (outputDirectory === undefined) return 0;

    const protectedPaths = [
      ...program.files.map(({ path }) => path),
      program.manifestPath,
      ...program.packages.flatMap((dependency) => [
        dependency.manifestPath,
        ...dependency.files.map(({ path }) => path),
      ]),
    ];
    await (context.write ?? writeOutput)({
      projectDirectory: program.directory,
      outputDirectory,
      artifacts: artifactsOf(compiled),
      roots,
      version: VERSION,
      protectedPaths,
      dependencyDirectories: program.packages.map(({ directory }) => directory),
    });
    const entries = emittedRootPaths(compiled, outputDirectory);
    context.built?.({
      projectDirectory: program.directory,
      outputDirectory: canonicalOutput ?? outputDirectory,
      entries: emittedRootPaths(compiled, canonicalOutput ?? outputDirectory),
    });
    context.stdout(
      entries.length === 0
        ? `Built ${compiled.modules.length} modules in ${outputDirectory}.\n`
        : `Built ${compiled.modules.length} modules. Emitted roots:\n${entries.map((path) => `  ${path}`).join("\n")}\n`,
    );
    return 0;
  } catch (error) {
    if (error instanceof UsageError) {
      context.stderr(`hexc: ${error.message}\nRun 'hexc --help' for usage.\n`);
      return 2;
    }
    if (error instanceof ProjectError || error instanceof OutputError) {
      context.stderr(`hexc: ${error.message}\n`);
      return 1;
    }
    const detail = error instanceof Error ? error.stack ?? error.message : String(error);
    context.stderr(`hexc ${VERSION}: internal compiler error\n${detail}\n`);
    return 3;
  }
}

async function validateRoots(arguments_: readonly string[], cwd: string): Promise<readonly string[]> {
  const roots: string[] = [];
  const seen = new Set<string>();
  for (const argument of arguments_) {
    if (extname(argument).toLowerCase() !== ".hex") {
      throw new UsageError(`root must be a .hex source file: ${argument}`);
    }
    const written = resolve(cwd, argument);
    let details;
    try {
      details = await stat(written);
    } catch (error) {
      throw new ProjectError(`cannot read root ${written}: ${messageOf(error)}`);
    }
    if (!details.isFile()) throw new UsageError(`root is not a file: ${written}`);
    let canonical: string;
    try {
      canonical = normalizePath(await realpath(written));
    } catch (error) {
      throw new ProjectError(`cannot resolve root ${written}: ${messageOf(error)}`);
    }
    if (seen.has(canonical)) continue;
    seen.add(canonical);
    roots.push(canonical);
  }
  return roots;
}

function ownerOf(root: string, programs: readonly Program[]): Program | undefined {
  return programs.find((program) => program.files.some((file) => fileHasIdentity(file, root)));
}

/** Matches the host walk's native filesystem spellings to a canonical CLI root. */
export function fileHasIdentity(file: FoundFile, identity: string): boolean {
  return normalizePath(file.path) === identity || normalizePath(file.realPath) === identity;
}

interface LoadedProgram {
  readonly files: readonly Source.File[];
  readonly packages: readonly ProjectPackage[];
  readonly rootIds: readonly Source.FileId[];
  readonly sources: ReadonlyMap<number, Source.File>;
}

async function loadProgram(program: Program, roots: readonly string[]): Promise<LoadedProgram> {
  let nextId = 0;
  const sources = new Map<number, Source.File>();
  const idsByRealPath = new Map<string, Source.FileId>();
  const load = async (found: FoundFile): Promise<Source.File> => {
    const id = Source.fileId(nextId);
    nextId += 1;
    let text: string;
    try {
      text = await readFile(found.path, "utf8");
    } catch (error) {
      throw new ProjectError(`cannot read source ${found.path}: ${messageOf(error)}`);
    }
    // Discovery reads through native filesystem paths. The compiler and the
    // CLI's canonical root identities use the host's slash-separated spelling,
    // so normalize both names at this boundary (notably on Windows).
    const sourcePath = normalizePath(found.path);
    const source = new Source.File(id, sourcePath, text);
    sources.set(Number(source.id), source);
    idsByRealPath.set(normalizePath(found.realPath), source.id);
    idsByRealPath.set(sourcePath, source.id);
    return source;
  };
  const files = await Promise.all(program.files.map(load));
  const packages: ProjectPackage[] = [];
  for (const dependency of program.packages) {
    packages.push({
      record: dependency.record,
      files: await Promise.all(dependency.files.map(load)),
      // An assertion's report names its file from here (Exceptions §8.7).
      directory: normalizePath(dependency.directory),
    });
  }
  const rootIds = roots.map((path) => idsByRealPath.get(path)).filter((id): id is Source.FileId => id !== undefined);
  if (rootIds.length !== roots.length) {
    throw new ProjectError("one or more roots disappeared or became excluded during discovery");
  }
  return { files, packages, rootIds, sources };
}

/**
 * The output directory as the sources are spelled: through its symbolic links,
 * as discovery resolves the project's. One the write will refuse is left as
 * written, for the write to report.
 */
async function mapDirectoryOf(outputDirectory: string): Promise<string> {
  try {
    return await canonicalProspectiveOutputPath(outputDirectory);
  } catch {
    return outputDirectory;
  }
}

function optionsOf(program: Program, packages: readonly ProjectPackage[]): ProjectOptions {
  return {
    dependencies: program.manifest.dependencies,
    installed: program.installed,
    // An assertion's report names its file from here (Exceptions §8.7).
    directory: normalizePath(program.directory),
    ...(program.manifest.name === undefined ? {} : { packageName: program.manifest.name }),
    ...(packages.length === 0 ? {} : { packages }),
  };
}

async function readableText(path: string, absentIsEmpty: boolean): Promise<string> {
  try {
    return await readFile(path, "utf8");
  } catch (error) {
    if (absentIsEmpty) return "";
    throw new ProjectError(`cannot read manifest ${path}: ${messageOf(error)}`);
  }
}
