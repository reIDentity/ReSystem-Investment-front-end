import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { clientRenderer } from './client-renderer.mjs';
import { revenueSeries } from './revenue-fixtures.mjs';

const { load } = clientRenderer();
const { loadLanding, verifiedLandingProject, landingPriceUsdtAtomic, purchasableBlocks } = load('src/lib/platform/landing-data.ts');
const { COMING_SOON_LABEL } = load('src/lib/platform/portal.ts');
const id = 'f0e5fac9-540a-4efd-b85a-3b877785389d';
const project = (n = id) => ({ id: n, title: 'reID', description: 'Published project', status: 'PUBLISHED', contractAddress: `0x${'3'.repeat(40)}`, publicationBlock: '100', publicationTxHash: `0x${'4'.repeat(64)}`, maxFractions: '10000', totalValueUsdtAtomic: '10000000', unitPriceUsdtAtomic: '1000', unitPriceReaedAtomic: '3600000000000000' });
const chain = changes => ({ chainId: 15324, source: 'INFRA RPC', headBlock: '7337162', totalSupply: '1000', remainingSupply: '9000', maxFractions: '10000', totalValueUSDT: '10000000', unitPriceUSDT: '1000', saleOpen: true, purchasePaused: false, indicativeYieldBps: 0, yieldEffectiveAt: '0', yieldPeriod: `0x${'0'.repeat(64)}`, ...changes });
function revenue(zero = false) {
  const series = revenueSeries(zero);
  for (const row of series.assets) row.last30DaysAtomic = row.thisMonthAtomic;
  return { series, assets: series.assets.map(a => ({ asset: a.asset, decimals: a.decimals, fundedAtomic: a.thisMonthAtomic, claimedTotalAtomic: '0', reserveAtomic: a.thisMonthAtomic })), history: { status: 'available', items: zero ? [] : [{ tx_hash: `0x${'8'.repeat(64)}`, block_number: '500', args_json: { asset: 1, amount: '105000000' } }] } };
}
const now = Date.parse(revenue().series.asOf);
const row = (p = project(), c = chain(), r = revenue(), at = now) => verifiedLandingProject(p, c, r, at);

test('the published price and the shares that are left say what can be bought, and a closed or unread sale has nothing to buy', () => {
  assert.equal(landingPriceUsdtAtomic(project()), '1000'); assert.equal(purchasableBlocks(row()), 9000n);
  for (const change of [{ purchasePaused: true }, { saleOpen: false }, { totalSupply: '10000', remainingSupply: '0' }, { chainId: 1 }]) assert.equal(purchasableBlocks(row(project(), chain(change))), 0n);
  assert.equal(purchasableBlocks(row(project(), null)), 0n); assert.equal(purchasableBlocks(null), 0n);
  // A product that is coming soon sells nothing, even while its contract would. An older platform says neither and stays open.
  const soon = row({ ...project(), listingStatus: 'COMING_SOON' });
  assert.deepEqual([soon.stats.stage, soon.stats.sale, purchasableBlocks(soon), soon.chain.totalSupply], [COMING_SOON_LABEL, 'Closed', 0n, '1000']);
  assert.equal(purchasableBlocks(row({ ...project(), listingStatus: 'LIVE' })), 9000n);
  assert.deepEqual([row({ ...project(), listingStatus: 'COMING_SOON' }, null)].map(({ stats }) => [stats.stage, stats.sale]), [[COMING_SOON_LABEL, null]]);
});
test('funded, claimed and reserve require two exact asset ledgers and fresh canonical series', () => {
  assert.equal(row().funded.USDT, 105000000n); assert.equal(row().last30.USDT, 105000000n);
  for (const mutate of [r => r.assets.pop(), r => r.assets[1].reserveAtomic = '1', r => r.assets[1].fundedAtomic = '104999999', r => r.series.confirmedBlock = '99', r => r.series.asOf = '2026-10-19T12:01:00Z',
    // An amount in the wrong unit, or one that is no amount at all. Two wrongs can still add up.
    r => r.assets[1].decimals = 18, r => r.assets[1].fundedAtomic = '1e8', r => delete r.assets[1].reserveAtomic, r => { r.assets[1].claimedTotalAtomic = '-1'; r.assets[1].reserveAtomic = '105000001'; },
    // More in one calendar month than was ever paid in.
    r => { const usdt = r.series.assets[1]; usdt.thisMonthAtomic = '110000000'; usdt.monthPerShareScaled = usdt.cumulativePerShareScaled = (110000000n * 10n ** 27n / 1000n).toString(); }]) {
    const r = revenue(); mutate(r); assert.equal(row(project(), chain(), r).funded, null, String(mutate));
  }
  // Early in a month the last 14 days reach back into the month before, and may not exceed everything ever paid in either.
  const november = funded => {
    const r = revenue(), usdt = r.series.assets[1]; r.series.asOf = '2026-11-06T12:00:00Z';
    r.series.days.forEach((day, i) => { day.date = new Date(Date.parse('2026-10-24T00:00:00Z') + i * 86400000).toISOString().slice(0, 10); });
    usdt.thisMonthAtomic = '69000000'; usdt.monthPerShareScaled = (69000000n * 10n ** 27n / 1000n).toString(); r.assets[1].fundedAtomic = r.assets[1].reserveAtomic = funded;
    return row(project(), chain(), r, Date.parse(r.series.asOf)).funded?.USDT ?? null;
  };
  assert.equal(november('105000000'), 105000000n); assert.equal(november('104999999'), null);
  for (const nothing of [null, {}, { assets: [] }, 'unavailable']) { const p = row(project(), chain(), nothing); assert.deepEqual([p.funded, p.claimed, p.reserve, p.last30, p.payments, p.series], [null, null, null, null, null, null]); }
  assert.equal(row(project(), chain(), revenue(), now + 300001).series, null);
  // A fresh block from yesterday must not be labelled today's revenue, not even seconds after midnight.
  const late = revenue(); late.series.asOf = '2026-10-19T23:59:58Z';
  assert.notEqual(row(project(), chain(), late, Date.parse('2026-10-19T23:59:59Z')).series, null);
  assert.equal(row(project(), chain(), late, Date.parse('2026-10-20T00:00:01Z')).series, null);
});
test('a confirmed zero is a genuine zero, and an answer that failed is not one', () => {
  const zero = row(project(), chain(), revenue(true));
  assert.deepEqual([zero.funded.USDT, zero.claimed.USDT, zero.reserve.USDT, zero.last30.USDT, [...zero.payments]], [0n, 0n, 0n, 0n, []]);
  assert.deepEqual(Object.values(zero.series.totals).map(total => total.USDT), [0n, 0n, 0n, 0n, 0n]);
  const unread = row(project(), null, null);
  assert.deepEqual([unread.funded, unread.claimed, unread.reserve, unread.last30, unread.payments, unread.series], [null, null, null, null, null, null]);
});
test('truncated/malformed funding history cannot invent record counts or a fake latest payment', () => {
  assert.equal(row().payments[0].block, '500'); assert.equal(row().payments[0].display, '105 USDT');
  for (const mutate of [r => r.history = null, r => r.history.status = 'unavailable', r => r.history.items = [], r => r.history.items = [null], r => r.history.items[0].args_json.amount = '1', r => r.history.items[0].tx_hash = '0xfake', r => r.history.items[0].block_number = '99', r => r.history.items[0].block_number = '7337162', r => r.history.items[0].args_json.asset = 2]) {
    const r = revenue(); mutate(r); const p = row(project(), chain(), r);
    assert.equal(p.payments, null); assert.equal(p.funded.USDT, 105000000n);
  }
  const r = revenue(); r.series.assets[1].last30DaysAtomic = '104999999'; assert.equal(row(project(), chain(), r).last30, null);
});
test('a deposit keeps the asset and the exact amount its contract reported: 0 is reAED, 1 is USDT and nothing else is guessed', () => {
  const deposits = list => { const r = revenue(); r.assets[0].fundedAtomic = r.assets[0].reserveAtomic = '3600000000000000001'; r.history.items = list.map(([asset, amount], i) => ({ tx_hash: `0x${String(i + 1).repeat(64)}`, block_number: '500', args_json: { asset, amount } })); return row(project(), chain(), r).payments; };
  const paid = [[0, '3600000000000000000'], ['0', '1'], [1, '104999999'], ['1', '1']];
  assert.deepEqual([...deposits(paid)].map(p => p.display), ['3.6 reAED', '0.000000000000000001 reAED', '104.999999 USDT', '0.000001 USDT']);
  assert.deepEqual([...deposits([...paid.slice(0, 2), [1, '104500000'], [1, '500000']])].map(p => p.display).slice(2), ['104.50 USDT', '0.50 USDT'], 'cents in full');
  for (const asset of [null, undefined, true, 2, -1, '01', '1.0', 'usdt', {}, []]) assert.equal(deposits([...paid.slice(0, 3), [asset, '1']]), null, String(asset));
});
test('catalogue reads every page, refuses drafts/duplicates/cursor cycles, isolates project endpoint failures', async () => {
  const keys = [];
  const reader = async path => { keys.push(path); return path === 'projects' ? { items: [project()], nextCursor: null } : path.endsWith('/chain') ? chain() : revenue(); };
  const result = await loadLanding(reader, () => now);
  assert.equal(result.projects.length, 1); assert.equal(result.projects[0].funded.USDT, 105000000n);
  assert.deepEqual(keys.sort(), ['projects', `projects/${id}/chain`, `projects/${id}/revenue`].sort());
  for (const items of [[project(), project()], [{ ...project(), status: 'DRAFT' }], [{ ...project(), publicationTxHash: null }]]) await assert.rejects(loadLanding(async () => ({ items, nextCursor: null })));
  await assert.rejects(loadLanding(async () => ({ items: [project()], nextCursor: id })));
  const failed = await loadLanding(async path => { if (path === 'projects') return { items: [project()], nextCursor: null }; throw Error('Dependency unavailable'); }, () => now);
  assert.equal(failed.projects.length, 1); assert.equal(failed.projects[0].chain, null); assert.equal(failed.projects[0].funded, null);
});
test('public fan-out is bounded to three project workers and never reads personal account resources', async () => {
  const p = Array.from({ length: 8 }, (_, i) => project(`00000000-0000-4000-8000-${String(i).padStart(12, '0')}`));
  let running = 0, peak = 0;
  await loadLanding(async path => {
    if (path === 'projects') return { items: p, nextCursor: null };
    assert.match(path, /^projects\/[0-9a-f-]{36}\/(chain|revenue)$/);
    running++; peak = Math.max(peak, running); await new Promise(resolve => setTimeout(resolve, 2)); running--;
    return path.endsWith('/chain') ? chain() : revenue();
  }, () => now);
  assert.ok(peak <= 6); assert.ok(peak > 2);
});
/** The real public page around one shared snapshot. Only the browser's own refresh is replaced. */
function landingPage(projects) {
  const landing = { projects, fetchedAt: now, loading: false, retry() {} };
  const { load } = clientRenderer({ './LandingData': { useLanding: () => landing } });
  const site = (file, ...names) => names.map(name => load(`src/components/site/${file}.tsx`)[name]);
  const parts = [...site('Chrome', 'Chrome'), ...site('hero/Hero', 'Hero'), ...site('sections/Products', 'Products'), ...site('sections/Ownership', 'Ownership'), ...site('sections/Revenue', 'Revenue'), ...site('sections/Calculator', 'Calculator'), ...site('sections/Closing', 'HowItWorks', 'Questions', 'Account')];
  const [SiteProvider] = site('SiteProvider', 'SiteProvider');
  return renderToStaticMarkup(React.createElement(SiteProvider, null, ...parts.map((Part, i) => React.createElement(Part, { key: i }))));
}

test('all landing modules render production markup from the same public snapshot; no fake feed, quotes or unpublished financial claims', () => {
  const html = landingPage([row()]), text = html.replace(/<[^>]+>/g, '');
  assert.match(text, /0\.001/); assert.match(text, /105\.00/); assert.match(html, /href="https:\/\/uat\.scan\.infraworld\.org\/tx\/0x8{64}"/);
  assert.doesNotMatch(text, /\$2,000|\$353\.06|25 shares just claimed|Pre-Launch Price|Post-Launch Price|0\.50|0\.75|Illustrative example|Twelve products/);
  assert.match(text, /Your part of reID/); assert.match(text, /New shares earn only from future deposits/);
  assert.match(html, /href="\/projects\/reid"/);
  // The only made-up numbers on the page are in the worked example, which says so.
  assert.match(text, /Try it with example numbers\.[\s\S]*You could claim[\s\S]*Example only\. Deposits aren’t scheduled or guaranteed/);
});

test('without a verified read the landing page shows no amount at all, except in the worked example', () => {
  const html = landingPage([verifiedLandingProject(project(), null, null, now)]);
  const example = html.slice(html.indexOf('<div class="split">'), html.indexOf('</section>', html.indexOf('<div class="split">')));
  const text = html.replace(example, '').replace(/<[^>]+>/g, ' ');
  assert.match(example, /Example only\./);
  assert.doesNotMatch(text, /\$\s?\d/); // no revenue, not even a zero
  assert.doesNotMatch(text, /\d[\d,]* shares left|Shares start at|The lowest order open right now/);
  assert.match(html, /aria-label="Unavailable"/);
});

test('an INFRA project says in words whether its sale is open, links every deposit and keeps its published contract', () => {
  const contract = `0x${'3'.repeat(40)}`, link = `https://uat.scan.infraworld.org/address/${contract}`;
  const open = row();
  assert.equal(open.stats.stage, 'Public sale open'); assert.equal(open.payments[0].url, `https://uat.scan.infraworld.org/tx/0x${'8'.repeat(64)}`);
  assert.deepEqual({ ...open.networks[0] }, { chainId: 15324, name: 'INFRA', contract, explorerUrl: link, open: true, funded: 105000000n });
  const paused = row(project(), chain({ purchasePaused: true }));
  assert.equal(paused.stats.stage, 'Sales closed'); assert.equal(paused.networks[0].open, false);
  // A failed read is not a closed sale, and it does not take the published contract away.
  const unread = row(project(), null, null);
  assert.equal(unread.stats.stage, null); assert.equal(unread.networks[0].contract, contract); assert.equal(unread.networks[0].open, false); assert.equal(unread.networks[0].funded, null);
});

test('public transport makes one credential-free snapshot request, rejects redirects/errors and caps streamed response bytes', async () => {
  const transport = clientRenderer().load('src/lib/platform/landing-public.ts');
  const original = globalThis.fetch;
  try {
    globalThis.fetch = async (url, options) => {
      assert.equal(url, '/api/public/catalogue'); assert.equal(options.method, 'GET'); assert.equal(options.credentials, 'omit'); assert.equal(options.redirect, 'error'); assert.equal(options.cache, 'no-store'); assert.ok(options.signal instanceof AbortSignal); assert.deepEqual(Object.keys(options.headers), ['Accept']);
      return Response.json({ items: [], fetchedAt: Date.now() });
    };
    assert.equal((await transport.fetchLanding()).projects.length, 0);
    globalThis.fetch = async () => Response.json({ error: 'private upstream content' }, { status: 500 });
    await assert.rejects(transport.fetchLanding(), /Public project data unavailable/);
    let cancelled = false;
    globalThis.fetch = async () => new Response(new ReadableStream({ start(c) { c.enqueue(new Uint8Array(8 * 1024 * 1024 + 1)); }, cancel() { cancelled = true; } }));
    await assert.rejects(transport.fetchLanding(), /exceeds limit/); assert.equal(cancelled, true);
  } finally { globalThis.fetch = original; }
});

test('a newly published project beyond the first 50 records is discoverable and a broken next page cannot masquerade as a full catalogue', async () => {
  const idAt = i => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`;
  const first = Array.from({ length: 50 }, (_, i) => project(idAt(i)));
  const added = { ...project(idAt(50)), title: 'New publication beyond page one' };
  const paths = [];
  const reader = async path => {
    if (path.includes('/')) throw Error('Independent public detail unavailable');
    paths.push(path);
    return path === 'projects' ? { items: first, nextCursor: idAt(49) } : { items: [added], nextCursor: null };
  };
  const data = await loadLanding(reader, () => now);
  assert.equal(data.projects.length, 51); assert.equal(data.projects[50].project.title, added.title);
  assert.deepEqual(paths, ['projects', `projects?cursor=${idAt(49)}`]);
  await assert.rejects(loadLanding(async path => path === 'projects' ? { items: first, nextCursor: idAt(49) } : { items: [{ ...added, status: 'DRAFT' }], nextCursor: null }));
});

test('a 31-day calendar month can exceed the trailing 30-day total without hiding valid revenue', () => {
  const r = revenue(); r.series.asOf = '2026-10-31T12:00:00Z';
  r.series.days.forEach((day, i) => { day.date = `2026-10-${String(i + 18).padStart(2, '0')}`; });
  const usdt = r.series.assets[1], scale = 10n ** 27n;
  usdt.thisMonthAtomic = '110000000';
  usdt.monthPerShareScaled = usdt.cumulativePerShareScaled = (110000000n * scale / 1000n).toString();
  // Five USDT on 1 October belong to the calendar month but fall outside the trailing 30 days.
  usdt.last30DaysAtomic = '105000000';
  r.assets[1].fundedAtomic = r.assets[1].reserveAtomic = '110000000';
  const verified = row(project(), chain(), r, Date.parse(r.series.asOf));
  assert.equal(verified.last30.USDT, 105000000n); assert.equal(verified.series.totals.month.USDT, 110000000n);
  const bad = structuredClone(r); bad.series.assets[1].last30DaysAtomic = '104999999';
  assert.equal(row(project(), chain(), bad, Date.parse(bad.series.asOf)).last30, null);
});

test('after its supply was expanded a phased project offers its open phase only, at the reviewed price', () => {
  const p = { ...project(), maxFractions: '20001', businessOpportunity: true, reservedBlocks: '6001', currentPhase: 'Pre-launch', phasePriceAtomic: '30000000', phaseRemaining: '2', unitPriceUsdtAtomic: '25000000' };
  const c = chain({ maxFractions: '20001', totalSupply: '2', remainingSupply: '13998' });
  assert.equal(purchasableBlocks(row(p, c)), 2n); assert.equal(landingPriceUsdtAtomic(row(p, c).project), '30000000');
  const unpriced = row({ ...p, phasePriceAtomic: null }, c);
  assert.equal(purchasableBlocks(unpriced), 0n); assert.equal(landingPriceUsdtAtomic(unpriced.project), null); // the first price of the project is not a price of its phase
});

test('a project category from the API wins, with the built-in list as fallback', () => {
  const { projectCategory } = clientRenderer().load('src/data/products.ts');
  const row = (p) => ({ project: { ...project(), ...p }, chain: null, series: null, stats: {} });
  assert.equal(projectCategory(row({ id: 'a0000000-0000-4000-8000-000000000000', category: 'Real-world assets' })), 'Real-world assets');
  assert.equal(projectCategory(row({ category: null })), 'Identity');
  assert.equal(projectCategory(row({ category: 'Nope' })), 'Identity');
  assert.equal(projectCategory(row({ category: 'Infrastructure' })), 'Infrastructure');
  assert.equal(projectCategory(row({ id: 'a0000000-0000-4000-8000-000000000000' })), null);
});

test('multichain projects read USDT revenue from every network, link each payment to its explorer and hide stale reads', () => {
  const at = Date.parse('2026-11-20T12:00:00Z');
  const mc = { ...project(), deploymentMode: 'MULTICHAIN', contractAddress: null, publicationBlock: null, publicationTxHash: null };
  const supply = { projectId: id, maxFractions: '10000', reservedBlocks: '3000', saleable: '7000', sold: '100', pendingReservations: '0', available: '6900', issuedOnChains: '100', chains: [{ chainId: 97, network: 'bsc-testnet', name: 'BSC', status: 'DEPLOYED', contract: '0x' + '1'.repeat(40), explorerUrl: 'https://b', issued: '100', chainCap: '7000', saleOpen: false }], phases: [] };
  const days = Array.from({ length: 30 }, (_, i) => ({ date: new Date(Date.parse('2026-10-22T00:00:00Z') + i * 86400000).toISOString().slice(0, 10), usdtMicros: i === 29 ? '3000000' : i === 27 ? '5000000' : '0' }));
  const revenue = (changes = {}) => ({ projectId: id, fresh: true, complete: true, readAt: '2026-11-20T11:59:00Z',
    totals: { fundedUsdtMicros: '8000000', claimedUsdtMicros: '1000000', unclaimedUsdtMicros: '7000000', last30DaysUsdtMicros: '8000000', todayUsdtMicros: '3000000', monthUsdtMicros: '8000000' },
    chains: [], days, paymentsTruncated: false,
    payments: [
      { chainId: 3448148188, network: 'tron-nile', name: 'TRON Nile', txHash: '0x' + '2'.repeat(64), explorerUrl: 'https://nile.tronscan.org/#/transaction/' + '2'.repeat(64), block: '20', at: '2026-11-20T08:00:00Z', usdtMicros: '3000000' },
      { chainId: 97, network: 'bsc-testnet', name: 'BSC', txHash: '0x' + '1'.repeat(64), explorerUrl: 'https://testnet.bscscan.com/tx/0x' + '1'.repeat(64), block: '900000', at: '2026-11-18T08:00:00Z', usdtMicros: '5000000' },
    ], ...changes });
  const live = verifiedLandingProject(mc, supply, revenue(), at);
  assert.equal(live.funded.USDT, 8000000n); assert.equal(live.claimed.USDT, 1000000n); assert.equal(live.reserve.USDT, 7000000n); assert.equal(live.last30.USDT, 8000000n);
  assert.equal(live.series.days.length, 14); assert.equal(live.series.totals.today.USDT, 3000000n); assert.equal(live.series.totals.cumulativePerShare.USDT, 80000n);
  assert.deepEqual(live.payments.map(p => [p.network, p.amount, new URL(p.url).host]), [['TRON Nile', '3000000', 'nile.tronscan.org'], ['BSC', '5000000', 'testnet.bscscan.com']]);
  for (const bad of [revenue({ fresh: false }), revenue({ complete: false }), revenue({ readAt: '2026-11-20T11:00:00Z' }), revenue({ projectId: '00000000-0000-4000-8000-000000000000' }), revenue({ days: days.slice(1) }), null]) {
    const r = verifiedLandingProject(mc, supply, bad, at);
    assert.equal(r.funded, null); assert.equal(r.payments, null); assert.equal(r.chain.totalSupply, '100');
  }
  assert.equal(verifiedLandingProject(mc, supply, revenue({ paymentsTruncated: true }), at).payments, null);
  assert.equal(verifiedLandingProject(mc, supply, revenue({ payments: revenue().payments.slice(1) }), at).payments, null);
});
