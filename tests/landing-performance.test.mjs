// The shared snapshot behind the public pages: read once on the server, limited in size and checked again in the browser.
import test from 'node:test';
import assert from 'node:assert/strict';
import { clientRenderer } from './client-renderer.mjs';
import { revenueSeries } from './revenue-fixtures.mjs';
const id = 'd306fba1-1194-4791-9c96-73dc1ecac5b1';
const project = () => ({ id, title: 'INFRA Global', description: 'Actual published description', status: 'PUBLISHED', contractAddress: `0x${'3'.repeat(40)}`, publicationBlock: '100', publicationTxHash: `0x${'4'.repeat(64)}`, maxFractions: '10000', totalValueUsdtAtomic: '10000000', unitPriceUsdtAtomic: '1000', unitPriceReaedAtomic: '3600000000000000' });
const chain = () => ({ chainId: 15324, source: 'INFRA RPC', headBlock: '200', totalSupply: '50', remainingSupply: '9950', maxFractions: '10000', totalValueUSDT: '10000000', unitPriceUSDT: '1000', saleOpen: true, purchasePaused: false });
const { decodeLandingSnapshot } = clientRenderer().load('src/lib/platform/landing-public.ts');

test('cached raw facts are validated at current decode time and preserve original snapshot age', () => {
  const series = revenueSeries();
  const at = Date.parse(series.asOf);
  const wire = { items: [{ project: project(), chain: chain(), revenue: { series } }], fetchedAt: at - 1000 };
  const fresh = decodeLandingSnapshot(wire, at);
  assert.equal(fresh.fetchedAt, at - 1000); assert.equal(fresh.projects[0].chain.totalSupply, '50');
  assert.equal(fresh.projects[0].series.totals.month.USDT, 105000000n);
  const staleSeries = { ...wire, items: [{ ...wire.items[0], revenue: { series: { ...series, asOf: new Date(at - 300001).toISOString() } } }] };
  assert.equal(decodeLandingSnapshot(staleSeries, at).projects[0].series, null);
  for (const value of [{ ...wire, fetchedAt: at - 120000 }, { ...wire, fetchedAt: at + 5001 }, { ...wire, items: [...wire.items, ...wire.items] }, { ...wire, items: [{ ...wire.items[0], project: { ...project(), status: 'DRAFT' } }] }, { ...wire, items: [{ ...wire.items[0], project: { ...project(), id: 'not-a-uuid' } }] }, { ...wire, items: [{ ...wire.items[0], project: { ...project(), media: [null] } }] }]) assert.throws(() => decodeLandingSnapshot(value, at));
});

test('shared server snapshot reuses complete catalogue validation and never serializes calculated BigInts', async () => {
  const records = Array.from({ length: 51 }, (_, index) => ({ ...project(), id: `00000000-0000-4000-8000-${String(index).padStart(12, '0')}` }));
  const calls = [];
  let active = 0, peak = 0;
  const { getLandingPublicSnapshot } = clientRenderer({
    'server-only': {}, 'next/cache': { cacheLife() {} }, 'node:buffer': { Buffer },
    './public-project-server': { getPublicCatalogue: async () => records, readPublicApi: async (path, signal) => {
      assert.match(path, /^projects\/[0-9a-f-]{36}\/(chain|revenue)$/); assert.ok(signal instanceof AbortSignal);
      calls.push(path); active++; peak = Math.max(peak, active);
      await Promise.resolve(); active--;
      if (path.endsWith('/revenue')) throw new Error('Independent revenue unavailable');
      return chain();
    } },
  }).load('src/lib/platform/landing-server.ts');
  const snapshot = await getLandingPublicSnapshot();
  assert.equal(snapshot.items.length, 51); assert.equal(calls.length, 102); assert.ok(peak <= 6);
  assert.doesNotThrow(() => JSON.stringify(snapshot));
  assert.equal(snapshot.items[50].project.id, records[50].id);
  assert.equal(snapshot.items[0].revenue, null);
  const verified = decodeLandingSnapshot(snapshot);
  assert.equal(verified.projects[0].chain.totalSupply, '50'); assert.equal(verified.projects[0].funded, null);
});

test('shared server snapshot rejects aggregate response amplification instead of exposing a partial catalogue', async () => {
  const records = Array.from({ length: 4 }, (_, index) => ({ ...project(), id: `00000000-0000-4000-8000-${String(index).padStart(12, '0')}` }));
  const { getLandingPublicSnapshot } = clientRenderer({
    'server-only': {}, 'next/cache': { cacheLife() {} }, 'node:buffer': { Buffer },
    './public-project-server': { getPublicCatalogue: async () => records, readPublicApi: async () => ({ oversized: 'a'.repeat(2 * 1024 * 1024 - 100) }) },
  }).load('src/lib/platform/landing-server.ts');
  await assert.rejects(getLandingPublicSnapshot(), /exceeds limit/);
});
