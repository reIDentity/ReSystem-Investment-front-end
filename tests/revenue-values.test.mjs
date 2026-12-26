import test from 'node:test';
import assert from 'node:assert/strict';
import { clientRenderer } from './client-renderer.mjs';
import { revenueSeries } from './revenue-fixtures.mjs';
const { readRevenueSeries } = clientRenderer().load('src/lib/platform/revenue-values.ts');
/** Amounts per share carry 27 more digits. */
const SCALE = 10n ** 27n;

test('canonical UTC revenue and actual accumulator deltas populate exact daily, monthly and per-share values for 14 days', () => {
  const series = readRevenueSeries(revenueSeries()); assert.ok(series);
  assert.deepEqual([series.totals.today, series.totals.month].map(total => ({ ...total })), [{ REAED: 0n, USDT: 14000000n }, { REAED: 0n, USDT: 105000000n }]);
  assert.equal(series.totals.monthPerShare.USDT, 105000n * SCALE);
  assert.equal(series.days.length, 14); assert.equal(series.days[13].date, series.asOf.slice(0, 10));
  assert.deepEqual(Array.from(series.days.slice(-2), day => [day.date, day.revenue.USDT, day.perShare.USDT]), [['2026-10-18', 13000000n, 13000n * SCALE], ['2026-10-19', 14000000n, 14000n * SCALE]]);
});
test('missing, stale or inconsistent canonical series never become a fabricated zero', () => {
  for (const change of [{ status: 'unavailable' }, { chainId: 1 }, { blockHash: null }, { source: 'unverified' }, { timezone: 'local' }, { scale: '1' }, { asOf: 'invalid' }, { days: [] }]) assert.equal(readRevenueSeries({ ...revenueSeries(), ...change }), null);
  for (const mutate of [s => { s.days[0].date = '2026-10-05'; }, s => { s.assets[1].todayAtomic = '1'; }, s => { s.assets[1].monthPerShareScaled = '0'; }, s => { s.days[0].assets[0] = s.days[0].assets[1]; }, s => { s.days[0].assets[1].revenueAtomic = '1e6'; }, s => { s.days[0].assets[1].revenueAtomic = '9'.repeat(83); }]) { const raw = revenueSeries(); mutate(raw); assert.equal(readRevenueSeries(raw), null); }
  assert.equal(readRevenueSeries(undefined), null);
});
test('a verified zero stays a zero, while a huge amount keeps every digit', () => {
  const zero = readRevenueSeries(revenueSeries(true)); assert.ok(zero);
  assert.ok(zero.days.every(day => day.revenue.USDT === 0n && day.revenue.REAED === 0n));
  const raw = revenueSeries(true), huge = '900719925474099312345678';
  raw.days[13].assets[1].revenueAtomic = huge; raw.assets[1].todayAtomic = huge; raw.assets[1].thisMonthAtomic = huge;
  const series = readRevenueSeries(raw); assert.ok(series);
  assert.equal(series.days[13].revenue.USDT, BigInt(huge));
});
