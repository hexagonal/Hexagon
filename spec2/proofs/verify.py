"""Build all proof modules from source and audit their declarations and index."""
import json
import os
import re
import subprocess
import tempfile
from graphlib import TopologicalSorter
from pathlib import Path

ROOT = Path(__file__).resolve().parent
PIN = (ROOT / 'lean-toolchain').read_text().strip()


def inventory():
    modules = {'.'.join(p.relative_to(ROOT).with_suffix('').parts): p
               for p in sorted(ROOT.rglob('*.lean'))}
    graph = TopologicalSorter()
    for name, source in modules.items():
        imports = re.findall(r'^import ([\w.]+)$', source.read_text(), re.M)
        graph.add(name, *(m for m in imports if m in modules))
    return {name: modules[name] for name in graph.static_order()}


def claims(modules):
    references = []
    for row in (ROOT / 'README.md').read_text().splitlines():
        if not row.startswith('|') or row.startswith(('| Module |', '| --- |')):
            continue
        link, sentence, names, scope = (s.strip() for s in row.strip('|').split('|'))
        match = re.fullmatch(r'\[[^]]+\]\(([\w/]+\.lean)\)', link)
        if not match:
            raise SystemExit(f'Broken proof link: {link}')
        path = match.group(1)
        module = path.removesuffix('.lean').replace('/', '.')
        if module not in modules or not scope or not names or not sentence:
            raise SystemExit(f'Incomplete proof index entry: {row}')
        chapter = {'Values': 'values', 'Foundations': 'foundations',
                   'Fundamental': 'fundamental-types', 'Products': 'products',
                   'Tuples': 'tuples', 'Records': 'records',
                   'Sums': 'sums', 'Patterns': 'patterns',
                   'Matching': 'pattern-matching', 'Exceptions': 'exceptions',
                   'Functions': 'functions', 'Calls': 'calls',
                   'Callbacks': 'callbacks', 'Methods': 'methods',
                   'Constraints': 'constraints', 'Instances': 'instances',
                   'Implied': 'implied-types', 'Effects': 'effects',
                   'Contracts': 'effect-contracts', 'EffectInference': 'effect-inference'}[path.split('/')[0]]
        # Resolve links in quotations relative to the chapter directory.
        quoted = sentence.replace('](../', '](')
        if quoted not in (ROOT.parent / (chapter + '.md')).read_text():
            raise SystemExit(f'Review changed wording in {chapter}: {sentence}')
        for name in names.split():
            references.append((module, name.strip('`')))
    if not references:
        raise SystemExit('No indexed theorems')
    covered = {m for m, _ in references}
    for m in reversed(modules):
        if m in covered:
            covered.update(re.findall(r'^import ([\w.]+)$', modules[m].read_text(), re.M))
    if missing := set(modules) - covered:
        raise SystemExit(f'Unindexed modules: {sorted(missing)}')
    return references


def audit(modules, references):
    imports = ''.join(f'import {m}\n' for m in modules)
    pairs = ', '.join(f'({json.dumps(m)}, {json.dumps(n)})' for m, n in references)
    return imports + 'import Lean\nopen Lean\nrun_cmd do\n' + (
        f'  let modules : List String := {json.dumps(list(modules))}\n'
        f'  let claims : List (String × String) := [{pairs}]\n'
    ) + """
  let env ← getEnv
  let mut count : Nat := 0
  for m in modules do
    let some idx := env.getModuleIdx? m.toName | throwError "Missing module {m}"
    for name in env.header.moduleData[idx.toNat]!.constNames do
      match env.find? name with
      | some (.axiomInfo _) => throwError "Local axiom {name}"
      | some (.thmInfo _) =>
        for a in (← collectAxioms name) do
          unless [`propext, `Classical.choice, `Quot.sound].contains a do
            throwError "Unexpected axiom {a} in {name}"
        count := count + 1
      | _ => pure ()
  for (m, n) in claims do
    let some idx := env.getModuleIdx? m.toName | throwError "Unknown module {m}"
    unless env.header.moduleData[idx.toNat]!.constNames.contains n.toName do
      throwError "Missing declaration {n} in {m}"
    let some (.thmInfo _) := env.find? n.toName | throwError "Expected theorem {n}"
  logInfo m!"Audited {count} theorem declarations and {claims.length} index references"
"""


def main():
    modules = inventory()
    references = claims(modules)
    with tempfile.TemporaryDirectory() as tmp:
        env = dict(os.environ, LEAN_PATH=tmp, TMPDIR=tmp, ELAN_TOOLCHAIN=PIN)
        def lean(*args):
            subprocess.run(['lean', *args], cwd=tmp, env=env, check=True)
        lean('--version')
        for name, source in modules.items():
            path = source.relative_to(ROOT)
            target = Path(tmp) / path
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(source.read_bytes())
            print(name, flush=True)
            lean('-DwarningAsError=true', '-o', path.with_suffix('.olean'), path)
        (Path(tmp) / 'Audit.lean').write_text(audit(modules, references))
        lean('-DwarningAsError=true', 'Audit.lean')


if __name__ == '__main__':
    main()
