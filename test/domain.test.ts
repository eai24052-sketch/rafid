import test from 'node:test';
import assert from 'node:assert/strict';
import { anomalies, forecast, state } from '../src/domain.ts';

test('forecast follows a steady rise', () => {
  const next = forecast([1, 2, 3, 4, 5, 6], 2);
  assert.ok(Math.abs(next[0]! - 7) < 0.01 && Math.abs(next[1]! - 8) < 0.01);
});
test('forecast survives short series', () => {
  assert.deepEqual(forecast([], 2), [0, 0]);
  assert.deepEqual(forecast([4], 1), [4]);
});
test('a sudden jump is flagged and calm water is not', () => {
  const calm = Array.from({ length: 30 }, (_, i) => 3 + Math.sin(i) * 0.02);
  assert.deepEqual(anomalies(calm), []);
  calm[20] = 4.2;
  assert.ok(anomalies(calm).includes(20));
});
test('a river heading for its limit is reported before it arrives', () => {
  assert.equal(state(Array.from({ length: 24 }, (_, i) => 3 + i * 0.05), 1, 4.5), 'rising');
  assert.equal(state([3, 3, 3], 1, 4.5), 'normal');
  assert.equal(state([5], 1, 4.5), 'high');
});
