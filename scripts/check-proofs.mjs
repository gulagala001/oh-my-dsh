import { spawnSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import assert from 'node:assert/strict';

// A proof must have satisfiable premises and an unsatisfiable negation.
// Witnesses pin concrete inputs on which a former assumption was false.
const directory = new URL('../test/proofs/', import.meta.url);
const ids = new Set();
let proofs = 0;
for (const file of readdirSync(directory).filter(f => f.endsWith('.smt2')).sort()) {
  const source = readFileSync(new URL(file, directory), 'utf8');
  const goals = source.split(/^; (prove|witness) ([a-z0-9-]+)$/m);
  assert.ok(goals.length > 1, 'No obligations in ' + file);
  const expected = [];
  let input = goals[0];
  for (let i = 1; i < goals.length; i += 3) {
    const kind = goals[i], id = goals[i + 1], body = goals[i + 2];
    assert(!ids.has(id), 'Duplicate obligation ' + id);
    ids.add(id);
    const answers = kind === 'prove' ? ['sat', 'unsat'] : ['sat'];
    if (kind === 'prove') proofs++;
    assert.equal(body.match(/\(check-sat\)/g)?.length, answers.length, id);
    for (const answer of answers) expected.push({ id, answer });
    input += '\n(push)\n' + body + '\n(pop)\n';
  }
  const solver = spawnSync(process.env.Z3_BIN || 'z3', ['-in', '-smt2'], { input, encoding: 'utf8', timeout: 60000 });
  if (solver.error?.code === 'ENOENT') throw Error('Install Z3 or set Z3_BIN to its executable path.');
  if (solver.error) throw solver.error;
  assert.equal(solver.status, 0, solver.stderr || solver.stdout);
  const actual = solver.stdout.trim().split(/\r?\n/);
  assert.equal(actual.length, expected.length, solver.stdout);
  for (const [i, { id, answer }] of expected.entries()) assert.equal(actual[i], answer, file + ' / ' + id);
}
assert(proofs && ids.size > proofs, 'Missing proofs or counterexamples');
console.log(`Z3 checked ${proofs} non-vacuous model proofs and ${ids.size - proofs} concrete counterexamples.`);
