import test from 'node:test';
import assert from 'node:assert/strict';
import { forAll, gen } from './helpers/pbt.mjs';
import { scaledSettingValue } from '../src/client/settings-values.mjs';
import { parseBudgetInput } from '../src/task-budget.mjs';
import { workflowTokenTarget } from '../vendor/workflow/src/budget.mjs';

// 40e4ac2d, 5c550297. The UI and both command forms must agree with
// exact rational arithmetic. No rounding a fractional unit into a valid one.
const units = [
  ['token', '', 'tokens', 1], ['tokens', 'k', 'tokens', 1000], ['总token', 'M', 'tokens', 1000000],
  ['时间', '秒', 'timeMs', 1000], ['time', 'm', 'timeMs', 60000], ['时间', '小时', 'timeMs', 3600000], ['轮次', '轮', 'rounds', 1],
];
test('declared decimal budgets equal the integer ratio of digits and scale in all entry points', async () => {
  await forAll(gen.record({ digits: gen.int(1, 10000000), places: gen.int(0, 8), zeroes: gen.nat(8) }),
    ({ digits, places, zeroes }) => {
      const encoded = String(digits).padStart(places + 1, '0'), end = encoded.length - places;
      const input = encoded.slice(0, end) + '.' + encoded.slice(end) + '0'.repeat(zeroes + 1);
      for (const [name, suffix, key, scale] of units) {
        const product = BigInt(digits) * BigInt(scale), divisor = 10n ** BigInt(places);
        const expected = product % divisor ? undefined : Number(product / divisor);
        const parse = () => parseBudgetInput(name + '＝' + input + suffix).limits[key];
        if (expected === undefined) assert.throws(parse);
        else assert.equal(parse(), expected);
        assert.equal(scaledSettingValue(input, scale), expected ?? NaN);
        if (key === 'tokens') assert.equal(workflowTokenTarget([{ source: { kind: 'user' }, content: [{ type: 'text', text: '+' + input + suffix }] }]), expected);
      }
    }, { label: 'exact-budget', runs: 220 });
});

test('near-integers, unsafe values and unsupported command units do not acquire a budget', () => {
  for (const value of ['1.0000000000000000001', '9007199254740991.01', '9007199254740992', '0.0000000000000000001', '1days', '1e3'])
    assert.throws(() => parseBudgetInput('token=' + value));
  assert.equal(parseBudgetInput('token=1.001k 时间=1.001s').limits.tokens, 1001);
  assert.equal(parseBudgetInput('token=1.001k 时间=1.001s').limits.timeMs, 1001);
  assert.equal(parseBudgetInput('token=9007199254.740991m').limits.tokens, Number.MAX_SAFE_INTEGER);
  assert.equal(scaledSettingValue('0.' + '0'.repeat(400) + '1e401', 1000), 1000);
  assert.equal(scaledSettingValue('1' + '0'.repeat(300) + 'e-300', 60), 60);
  assert(Number.isNaN(scaledSettingValue('123'.repeat(10000) + 'x', 1000)));
});
