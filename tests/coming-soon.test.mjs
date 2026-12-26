import test from 'node:test';
import assert from 'node:assert/strict';
import { clientRenderer } from './client-renderer.mjs';
import { COMING_SOON_LABEL, isComingSoon, liveFirst } from '../src/lib/platform/portal.ts';

// Coming soon is what staff listed that way and what is sold on INFRA alone, whether INVESTMENT_PORTAL_ENABLED is on or not.
// What the pages make of it is checked in site-products, explore, product-page and product-checkout.
const live = 'aaaaaaaa-1111-4111-8111-111111111111', soon = 'bbbbbbbb-2222-4222-8222-222222222222', old = 'cccccccc-3333-4333-8333-333333333333';
const project = (id, title, listingStatus) => ({ id, title, description: `${title} description`, status: 'PUBLISHED', deploymentMode: 'MULTICHAIN', maxFractions: '10000', totalValueUsdtAtomic: '250000000000', unitPriceUsdtAtomic: '25000000', unitPriceReaedAtomic: '90000000000000000000', category: 'Finance', media: [], ...(listingStatus ? { listingStatus } : {}) });
const supply = id => ({ projectId: id, maxFractions: '10000', reservedBlocks: '3000', saleable: '7000', sold: '37', pendingReservations: '0', available: '6963', issuedOnChains: '37',
  chains: [{ chainId: 97, network: 'bsc-testnet', name: 'BNB Smart Chain Testnet', status: 'DEPLOYED', contract: `0x${'7'.repeat(40)}`, explorerUrl: 'https://testnet.bscscan.com/address/x', issued: '37', chainCap: null, saleOpen: true }],
  phases: [{ number: 2, name: 'Public sale', status: 'ACTIVE', whitelist: false, blocks: '4000', sold: '37', reserved: '0', available: '3963', priceUsdtMicros: '25000000', startsAt: null, endsAt: null }] });
const now = Date.parse('2026-12-05T12:00:00Z');
const plain = value => JSON.parse(JSON.stringify(value));

test('only an explicit COMING_SOON or INFRA closes a project; LIVE and older backends without the fields stay open', () => {
  for (const value of [{ listingStatus: 'COMING_SOON' }, { listingStatus: 'COMING_SOON', deploymentMode: 'MULTICHAIN' }, { listingStatus: 'LIVE', deploymentMode: 'INFRA' }, { deploymentMode: 'INFRA' }]) assert.equal(isComingSoon(value), true);
  for (const value of [{ listingStatus: 'LIVE' }, { listingStatus: 'LIVE', deploymentMode: 'MULTICHAIN' }, { deploymentMode: null }, {}, { listingStatus: null }, null, undefined]) assert.equal(isComingSoon(value), false);
  const rows = [{ id: 1, listingStatus: 'COMING_SOON' }, { id: 2 }, { id: 3, listingStatus: 'LIVE' }, { id: 4, listingStatus: 'COMING_SOON' }];
  assert.deepEqual(liveFirst(rows, row => row).map(row => row.id), [2, 3, 1, 4]);
  assert.deepEqual(liveFirst(rows.slice(1, 3), row => row).map(row => row.id), [2, 3]);
});

test('landing data shows a Coming soon stage and never counts the project as open, even with supply on sale', () => {
  const { verifiedLandingProject, purchasableBlocks } = clientRenderer().load('src/lib/platform/landing-data.ts');
  const open = verifiedLandingProject(project(live, 'Live', 'LIVE'), supply(live), null, now);
  const legacy = verifiedLandingProject(project(old, 'Old'), supply(old), null, now);
  const closed = verifiedLandingProject(project(soon, 'Soon', 'COMING_SOON'), supply(soon), null, now);
  assert.equal(open.stats.stage, 'Public sale open'); assert.equal(open.stats.sale, 'Open');
  assert.deepEqual(plain(legacy.stats), plain(open.stats));
  assert.equal(closed.stats.stage, COMING_SOON_LABEL); assert.equal(closed.stats.sale, 'Closed');
  assert.equal(closed.chain.totalSupply, open.chain.totalSupply);
  assert.equal(purchasableBlocks(closed), 0n); assert.equal(purchasableBlocks(open), 3963n);
  // Before any supply read, the stage is already known and the sale stays unverified.
  const seed = verifiedLandingProject(project(soon, 'Soon', 'COMING_SOON'), null, null, now);
  assert.equal(seed.stats.stage, COMING_SOON_LABEL); assert.equal(seed.stats.sale, null);
  assert.equal(verifiedLandingProject(project(live, 'Live', 'LIVE'), null, null, now).stats.stage, null);
});

test('the landing order puts Live projects first only where the page chooses the order; a saved order is kept', () => {
  const { verifiedLandingProject } = clientRenderer().load('src/lib/platform/landing-data.ts');
  const { orderedCatalogue } = clientRenderer().load('src/data/products.ts');
  const row = (id, status, extra = {}) => verifiedLandingProject({ ...project(id, id, status), ...extra }, null, null, now);
  const reid = 'f0e5fac9-540a-4efd-b85a-3b877785389d';
  assert.deepEqual(plain(orderedCatalogue([row(soon, 'COMING_SOON'), row(reid, 'COMING_SOON'), row(live, 'LIVE'), row(old)]).map(r => r.project.id)), [live, old, reid, soon]);
  assert.deepEqual(plain(orderedCatalogue([row(soon, 'LIVE'), row(reid), row(live, 'LIVE')]).map(r => r.project.id)), [reid, soon, live]);
  const saved = [row(soon, 'COMING_SOON', { displayOrder: 1 }), row(live, 'LIVE', { displayOrder: 2 })];
  assert.deepEqual(plain(orderedCatalogue(saved).map(r => r.project.id)), [soon, live]);
});
