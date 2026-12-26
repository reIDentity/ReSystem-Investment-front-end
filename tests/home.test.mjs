// Home: the balance, what can be claimed, shares, what is pending, holdings and the newest activity.
// Approved items kept from the old screen: L2, Q3, Q6, Q14, Q15.
import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import React from 'react';
import { clientRenderer } from './client-renderer.mjs';
import { KYC_NOTICE } from '../src/lib/platform/portal.ts';

const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'https://investor.example.invalid/invest/home' });
for (const [key, value] of Object.entries({ window: dom.window, self: dom.window, document: dom.window.document, navigator: dom.window.navigator, HTMLElement: dom.window.HTMLElement })) Object.defineProperty(globalThis, key, { value, configurable: true });
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const { cleanup, fireEvent, render, within } = await import('@testing-library/react');
afterEach(() => cleanup());

// ---------- What the platform answers ----------
const address = `0x${'1'.repeat(40)}`;
const user = { id: 'synthetic-investor', wallet: address, name: 'Synthetic QA', kycStatus: 'approved' };
const reid = 'https://app.reidentity.example';
const loaded = (data, extra = {}) => ({ data, error: undefined, isLoading: false, mutate: async () => {}, ...extra });
const loading = loaded(undefined, { isLoading: true });
const failed = (message = 'Synthetic failure.', extra = {}) => loaded(undefined, { error: Object.assign(new Error(message), extra) });

const network = (key, usdt, decimals) => ({ chainId: 1, network: key, name: key, address, explorerUrl: 'https://explorer.example', status: usdt === null ? 'unavailable' : 'ok', native: { symbol: 'X', decimals: 18, balanceAtomic: usdt === null ? null : '0' }, usdt: { address, decimals, balanceAtomic: usdt } });
const walletOf = (bsc, sepolia, tron, total, complete = true) => ({ wallet: address, tronWallet: 'TSyntheticTron', readAt: '2026-12-07T00:00:00Z', usdtTotalAtomic: total, usdtTotalDecimals: 6, complete, networks: [network('bsc-testnet', bsc, 18), network('sepolia', sepolia, 6), network('tron-nile', tron, 6)], comingSoon: [] });
const wallet = walletOf('2000000000000000000', '0', '3500000', '5500000');
const chain = (key, shares, claimable, claimed, usdtDecimals = 6) => ({ chainId: 1, network: key, contract: address, shares, claimableAtomic: claimable, claimedAtomic: claimed, usdtDecimals });
const holding = (id, title, totalShares, chains, extra = {}) => ({ projectId: id, title, totalShares, chains, ...extra });
const portfolioOf = (...items) => ({ wallet: address, tronWallet: 'TSyntheticTron', items });
const synthetic = holding('p1', 'Synthetic Project', '3', [chain('bsc-testnet', '2', '1500000000000000000', '0', 18), chain('tron-nile', '1', '0', '250000')]);
const portfolio = portfolioOf(synthetic);
const row = (id, type, status, extra = {}) => ({ id, type, status, source: 'app', chainId: 97, network: 'bsc-testnet', projectId: 'p1', projectTitle: 'Synthetic Project', quantity: null, asset: null, amountAtomic: null, decimals: null, symbol: null, txHash: null, explorerUrl: null, at: '2026-12-07T08:00:00Z', ...extra });
const activityOf = (...items) => ({ wallet: address, items, nextCursor: null, comingSoon: [] });
const activity = activityOf(row('app:a', 'BUY', 'pending'), row('app:b', 'CLAIM', 'pending', { txHash: '0xabc' }), row('app:c', 'BUY', 'confirmed'));

const link = ({ href, children, ...rest }) => { delete rest.prefetch; return React.createElement('a', { href, ...rest }, children); };
/** Home with the real rows, states and drawings. Only the session and the platform's answers are made up. */
function home({ wallet: w = loaded(wallet), portfolio: p = loaded(portfolio), activity: a = loaded(activity), projects = loaded(undefined), live = true, portal = true, session = null, kycStatus = user.kycStatus, name = user.name } = {}) {
  const answers = { 'multichain/wallet': w, 'multichain/portfolio': p, 'multichain/activity': a, projects }, asked = [];
  const { InvestorHome } = clientRenderer({
    './PlatformProvider': { usePlatform: () => ({ user: { ...user, name, kycStatus }, live, portal, session, approvalOrigin: reid }), useResource: path => { asked.push(path); return live ? answers[path] : loaded(undefined); } },
    'next/link': link,
    'swr/infinite': () => { throw new Error('Home does not page through activity'); },
  }).load('src/components/invest/Home.tsx');
  return { view: render(React.createElement(InvestorHome)), asked };
}
const section = (view, name) => view.getByRole('heading', { name, level: 2 }).closest('section');
/** The summary rows by their title: what they show, what they say below it, and where they lead. */
const figure = (view, title) => {
  const line = within(view.container.querySelector('.iv-kpis')).getByText(title).closest('.iv-kpi');
  return { line, value: line.querySelector('strong').textContent, known: !line.querySelector('strong').hasAttribute('aria-label'), note: line.querySelector('small').textContent, href: line.getAttribute('href') };
};
const facts = card => Object.fromEntries([...card.querySelectorAll('dl > div')].map(line => [line.querySelector('dt').textContent, line.querySelector('dd').textContent]));

// ---------- The balance ----------
test('Home greets the investor, shows the whole wallet balance and offers Deposit and Buy shares', () => {
  const { view, asked } = home();
  assert.deepEqual(view.getAllByRole('heading', { level: 1 }).map(h => h.textContent), ['Welcome back, Synthetic']);
  assert.deepEqual([...new Set(asked)], ['multichain/wallet', 'multichain/portfolio', 'multichain/activity', 'projects']);
  assert.equal(view.container.querySelector('.iv-balance').textContent, 'Wallet balance across all networks');
  const balance = view.getByRole('link', { name: 'Open wallet: 5.50 USDT' });
  assert.equal(balance.getAttribute('href'), '/invest/wallet');
  assert.equal(balance.textContent, '5.50 USDT');
  assert.equal(view.getByRole('link', { name: 'Deposit' }).getAttribute('href'), '/invest/deposit');
  assert.equal(view.getByRole('link', { name: 'Buy shares' }).getAttribute('href'), '/invest/explore');
  assert.ok(view.getByText('Test network · BNB · Ethereum · TRON'));
  assert.ok(!view.queryByRole('alert'));
});

test('the balance is drawn as 100 blocks on the network each part is on', () => {
  const { view } = home(), towers = view.container.querySelector('.iv-towers');
  assert.deepEqual([...towers.querySelectorAll('li')].map(tower => [tower.querySelector('small').textContent, tower.querySelector('b').textContent]), [['BNB Smart Chain', '2'], ['Ethereum', '0'], ['TRON', '3.50']]);
  assert.equal(towers.querySelector('figcaption').textContent, 'Each white block is 1% of your USDT.');
  cleanup();
  // The plinth of 12 dark blocks is not part of the amount.
  const drawn = [];
  const { NetworkTowers } = clientRenderer({ '../blocks/Blocks': { Blocks: ({ cells, tone }) => { drawn.push(cells.filter((_, i) => tone(i) === 'white').length, cells.filter((_, i) => tone(i) === 'ink').length); return null; } } }).load('src/components/invest/NetworkTowers.tsx');
  render(React.createElement(NetworkTowers, { wallet }));
  assert.deepEqual(drawn, [36, 12, 0, 12, 64, 12]);
  cleanup();
  // Nothing to stack: the page keeps its artwork instead of three empty plinths.
  const empty = home({ wallet: loaded(walletOf('0', '0', '0', '0')) }).view;
  assert.ok(empty.getByRole('link', { name: 'Open wallet: 0 USDT' }));
  assert.ok(!empty.container.querySelector('.iv-towers'));
  assert.ok(empty.container.querySelector('.iv-home-hero__art svg[aria-hidden]'));
});

test('a small part of the balance is never drawn as nothing', () => {
  const { blocksOf } = clientRenderer().load('src/components/invest/NetworkTowers.tsx');
  assert.deepEqual([[0n, 100n], [1n, 100000n], [1n, 100n], [336n, 1000n], [500n, 1000n], [1000n, 1000n], [5n, 0n]].map(([part, total]) => blocksOf(part, total)), [0, 1, 1, 34, 50, 100, 0]);
});

test('large figures show cents, whole amounts none, and an amount below one cent is never rounded to nothing', () => {
  const { usdtFigure } = clientRenderer().load('src/components/invest/networks.ts');
  const cases = [[0n, '0'], [1534500000n, '1,534.50'], [1000000000n, '1,000'], [1500000n, '1.50'], [250000n, '0.25'], [18420000n, '18.42'], [10000n, '0.01'], [9999n, '0.009999'], [1n, '0.000001']];
  for (const [micros, text] of cases) assert.equal(usdtFigure(micros), text);
  // Never more than the investor has.
  assert.equal(usdtFigure(1999999n), '1.99');
});

// ---------- The summary ----------
test('the summary shows what can be claimed, shares held and what is pending, and each figure opens its page (L2, Q6)', () => {
  const { view } = home();
  assert.deepEqual([...view.container.querySelectorAll('.iv-kpi .iv-eyebrow')].map(title => title.textContent), ['Available to claim', 'Shares held', 'Pending']);
  const { line, ...claim } = figure(view, 'Available to claim');
  assert.ok(line);
  assert.deepEqual(claim, { value: '1.50 USDT', known: true, note: 'On 1 network – open My earnings', href: '/invest/earnings' });
  const shares = figure(view, 'Shares held'), pending = figure(view, 'Pending');
  assert.deepEqual([shares.value, shares.note, shares.href], ['3', '1 project', '/invest/wallet']);
  assert.deepEqual([pending.value, pending.note, pending.href], ['2', 'Purchases and claims waiting', '/invest/activity']);
});

test('shares of every project and network are added up in whole shares, whatever units a project uses', () => {
  const second = holding('p2', 'Second Project', '3750', [chain('sepolia', '1200', '9130000', '52250000'), chain('tron-nile', '2550', '7', null)], { unitsPerBlock: 100 });
  const { view } = home({ portfolio: loaded(portfolioOf(synthetic, second)) });
  assert.deepEqual([figure(view, 'Shares held').value, figure(view, 'Shares held').note], ['40.5', '2 projects']);
  assert.deepEqual([figure(view, 'Available to claim').value, figure(view, 'Available to claim').note], ['10.63 USDT', 'On 3 networks – open My earnings']);
});

test('while figures load they say so, and a figure that failed offers Retry in place instead of a bare dash (Q14)', () => {
  let retried = 0;
  const { view } = home({ wallet: loading, portfolio: { ...failed('Shares failed.'), mutate: async () => { retried++; } }, activity: loaded(activityOf()) });
  assert.equal(view.container.querySelector('.iv-balance').textContent, 'Wallet balance Loading…');
  assert.equal(view.getByRole('link', { name: 'Open wallet' }).textContent, '—');
  assert.deepEqual(['Available to claim', 'Shares held'].map(title => figure(view, title).note), ['Couldn’t load – Retry', 'Couldn’t load – Retry']);
  assert.deepEqual(['Available to claim', 'Shares held'].map(title => figure(view, title).value), ['—', '—']);
  fireEvent.click(within(figure(view, 'Available to claim').line).getByRole('button', { name: 'Retry' }));
  assert.equal(retried, 1);
  // The reason is given once, with the holdings.
  assert.deepEqual(view.getAllByRole('alert').map(alert => alert.querySelector('p').textContent), ['Shares failed.']);
  fireEvent.click(within(view.getByRole('alert')).getByRole('button', { name: 'Retry' }));
  assert.equal(retried, 2);
  cleanup();
  const waiting = home({ wallet: loading, portfolio: loading, activity: loading }).view;
  for (const title of ['Available to claim', 'Shares held', 'Pending']) assert.deepEqual([figure(waiting, title).value, figure(waiting, title).note, figure(waiting, title).known], ['—', 'Loading…', false], title);
  assert.deepEqual(waiting.getAllByRole('status').map(status => status.textContent), ['Loading your shares…', 'Loading your activity…']);
  assert.ok(!waiting.queryByRole('alert'));
});

test('a balance that failed to load is announced and offers Retry', () => {
  let retried = 0;
  const { view } = home({ wallet: { ...failed(), mutate: async () => { retried++; } } });
  const alert = view.getByRole('alert');
  assert.equal(alert.textContent, 'Wallet balance Couldn’t load – Retry');
  fireEvent.click(within(alert).getByRole('button', { name: 'Retry' }));
  assert.equal(retried, 1);
  assert.equal(view.getByRole('link', { name: 'Open wallet' }).textContent, '—');
  assert.equal(view.container.querySelector('.iv-figure .num').getAttribute('aria-label'), 'Unavailable');
  assert.doesNotMatch(view.container.querySelector('.iv-hero').textContent, /\d/);
});

test('an amount that could not be read is a dash with the reason, never a zero', () => {
  // One network of three is missing: the total is what could be read, and says so.
  const partial = home({ wallet: loaded(walletOf('2000000000000000000', null, '3500000', '5500000', false)) }).view;
  assert.equal(partial.container.querySelector('.iv-balance').textContent, 'Wallet balance Some networks could not be read');
  assert.ok(partial.getByRole('link', { name: 'Open wallet: 5.50 USDT' }));
  const missing = [...partial.container.querySelectorAll('.iv-towers li')][1];
  assert.equal(missing.querySelector('b').textContent, '—');
  assert.ok(within(missing).getByLabelText('Unavailable'));
  cleanup();
  // Nothing could be read, or only empty networks: the platform's total is 0, but that is not the balance.
  for (const answer of [walletOf(null, null, null, '0', false), walletOf('0', null, '0', '0', false)]) {
    const { view } = home({ wallet: loaded(answer) });
    assert.equal(view.container.querySelector('.iv-balance').textContent, 'Wallet balance Some networks could not be read');
    assert.equal(view.getByRole('link', { name: 'Open wallet' }).textContent, '—');
    cleanup();
  }
  const unread = home({ portfolio: loaded(portfolioOf(holding('p1', 'Synthetic Project', '3', [chain('bsc-testnet', '2', null, null), chain('tron-nile', '1', '0', '0')]))) }).view;
  assert.deepEqual([figure(unread, 'Available to claim').value, figure(unread, 'Available to claim').note, figure(unread, 'Available to claim').known], ['—', 'Some networks could not be read', false]);
  assert.deepEqual(facts(section(unread, 'Your holdings').querySelector('article')), { Shares: '3', 'To claim': '—', Claimed: '—' });
  assert.equal(figure(unread, 'Shares held').value, '3', 'the shares themselves are known');
  cleanup();
  const some = home({ portfolio: loaded(portfolioOf(holding('p1', 'Synthetic Project', '3', [chain('bsc-testnet', '2', null, '0'), chain('tron-nile', '1', '9130000', '0')]))) }).view;
  assert.deepEqual([figure(some, 'Available to claim').value, figure(some, 'Available to claim').note], ['9.13 USDT', 'Some networks could not be read']);
  assert.deepEqual(facts(section(some, 'Your holdings').querySelector('article')), { Shares: '3', 'To claim': '9.13 USDTSome networks could not be read', Claimed: '0 USDT' }, 'the card says the same as the total above it');
});

// ---------- Identity verification ----------
test('Home asks for identity verification only while it is needed, with the way into reID (Q3)', () => {
  const notice = view => view.queryByText(KYC_NOTICE);
  const { view } = home({ kycStatus: 'not_requested' });
  assert.equal(notice(view).getAttribute('role'), 'status');
  const verify = view.getByRole('link', { name: 'Verify in reID ↗' });
  assert.deepEqual([verify.getAttribute('href'), verify.getAttribute('target'), verify.getAttribute('rel')], [reid, '_blank', 'noopener noreferrer']);
  cleanup();
  for (const [options, shown] of [
    [{ kycStatus: 'pending' }, true], [{ kycStatus: 'rejected' }, true], [{ kycStatus: 'incomplete' }, true],
    [{ kycStatus: 'approved' }, false],
    // The live session wins over the sign-in snapshot.
    [{ kycStatus: 'not_requested', session: { user: { kycStatus: 'approved' } } }, false],
    [{ kycStatus: 'not_requested', session: { user: { kycStatus: 'not_requested', kycRequired: false } } }, false],
    // Today's backend never asks while the portal is off, and an unavailable platform cannot say.
    [{ kycStatus: 'not_requested', portal: false }, false],
    [{ kycStatus: 'not_requested', portal: false, session: { user: { kycStatus: 'not_requested', kycRequired: true } } }, true],
    [{ kycStatus: 'not_requested', live: false }, false],
  ]) {
    assert.equal(Boolean(notice(home(options).view)), shown, JSON.stringify(options));
    cleanup();
  }
});

// ---------- Holdings ----------
test('each holding shows its shares, what can be claimed and what was claimed, and leads to its project (L2)', () => {
  const second = holding('p2', 'Second Project', '3750', [chain('sepolia', '3750', '0', '52250000')], { unitsPerBlock: 100 });
  const project = { id: 'p2', title: 'Second Project', maxFractions: '10000', reservedBlocks: '2000' };
  const { view } = home({ portfolio: loaded(portfolioOf(synthetic, second)), projects: loaded({ items: [project], nextCursor: null }) });
  const cards = within(section(view, 'Your holdings')).getAllByRole('article');
  assert.deepEqual(cards.map(card => card.querySelector('h3').textContent), ['Synthetic Project', 'Second Project']);
  assert.deepEqual(cards.map(facts), [{ Shares: '3', 'To claim': '1.50 USDT', Claimed: '0.25 USDT' }, { Shares: '37.50.38% of the project', 'To claim': '0 USDT', Claimed: '52.25 USDT' }]);
  assert.deepEqual(cards.map(card => card.querySelector('.iv-tag').textContent), ['To claim', 'Holding']);
  assert.deepEqual(cards.map(card => card.querySelector('.iv-holding__where').textContent), ['BNB Smart Chain · TRON', 'Ethereum']);
  assert.deepEqual([...cards[1].querySelectorAll('a')].map(a => [a.textContent, a.getAttribute('href')]), [['My earnings', '/invest/earnings'], ['Manage', '/invest/products/p2']]);
  // The drawing says in words what it shows. Without the project's size there is nothing to draw to scale.
  assert.ok(within(cards[1]).getByRole('img', { name: '37.5 of 10,000 shares of Second Project' }));
  assert.ok(within(cards[1]).getByText('One block is 1% of the project, or 100 shares. Yours are blue.'));
  assert.ok(!within(cards[0]).queryByRole('img'));
  assert.doesNotMatch(cards[0].textContent, /of the project/);
});

test('a new investor sees where to begin: three steps instead of an empty list, and the way to the projects (Q6)', () => {
  const { view } = home({ wallet: loaded(walletOf('0', '0', '0', '0')), portfolio: loaded(portfolioOf()), activity: loaded(activityOf()) });
  const start = view.getByRole('list', { name: 'Get started' });
  assert.deepEqual([...start.querySelectorAll('li')].map(step => step.textContent), ['Deposit USDT and a little fee coin (TRX / BNB / ETH)', 'Choose a project', 'Buy shares']);
  assert.deepEqual([...start.querySelectorAll('a')].map(a => a.getAttribute('href')), ['/invest/deposit', '/invest/explore']);
  assert.ok(section(view, 'Get started').contains(start));
  assert.ok(!view.queryByText('No activity yet.'));
  assert.ok(!view.queryByRole('link', { name: 'See all activity' }));
  const nothing = within(section(view, 'Your holdings')).getByRole('status');
  assert.match(nothing.textContent, /You don’t hold any shares yet.*Explore projects and build your portfolio at your own pace\./);
  assert.equal(within(nothing).getByRole('link', { name: 'Explore projects' }).getAttribute('href'), '/invest/explore');
  assert.deepEqual(['Available to claim', 'Shares held', 'Pending'].map(title => [figure(view, title).value, figure(view, title).note]), [['0 USDT', 'Nothing to claim yet'], ['0', '0 projects'], ['0', 'Nothing waiting']]);
});

// ---------- Recent activity ----------
test('recent activity shows the five newest rows with their day, and leads to all of them', () => {
  const at = day => new Date(2026, 11, day, 9, 5).toISOString();
  const { view } = home({ activity: loaded(activityOf(...[9, 8, 7, 6, 5, 4].map(day => row(`app:${day}`, 'BUY', 'confirmed', { quantity: String(day), at: at(day) })))) });
  const recent = section(view, 'Recent activity');
  assert.deepEqual([...recent.querySelectorAll('.iv-act__how')].map(how => how.textContent), ['9 shares', '8 shares', '7 shares', '6 shares', '5 shares']);
  const first = recent.querySelector('time');
  assert.equal(first.getAttribute('datetime'), at(9));
  assert.match(first.textContent, /9/);
  assert.match(first.textContent, /Dec/);
  assert.match(first.textContent, /:05/);
  assert.equal(within(recent).getByRole('link', { name: 'See all activity' }).getAttribute('href'), '/invest/activity');
  cleanup();
  let retried = 0;
  const broken = section(home({ activity: { ...failed('Activity failed.'), mutate: async () => { retried++; } } }).view, 'Recent activity');
  assert.equal(within(broken).getByRole('alert').querySelector('p').textContent, 'Activity failed.');
  fireEvent.click(within(broken).getByRole('button', { name: 'Retry' }));
  assert.equal(retried, 1);
});

// ---------- Wording ----------
test('Home announces more projects once and names no other launch (Q15)', () => {
  const { view } = home();
  assert.equal(view.getAllByText('More projects coming soon').length, 1);
  assert.equal(view.getByText('More projects coming soon').parentElement.textContent, 'More projects coming soonINFRA projects will appear here when INFRA launches.');
  assert.equal(view.container.textContent.match(/coming soon/gi).length, 1);
});

test('while the platform is not available Home invents nothing', () => {
  const { view } = home({ live: false, kycStatus: 'not_requested' });
  assert.equal(view.container.querySelector('.iv-balance').textContent, 'Wallet balance Unavailable right now');
  assert.equal(view.getByRole('link', { name: 'Open wallet' }).textContent, '—');
  for (const title of ['Available to claim', 'Shares held', 'Pending']) assert.deepEqual([figure(view, title).value, figure(view, title).known], ['—', false], title);
  assert.equal(view.getAllByText('This information is unavailable right now.').length, 2);
  assert.ok(!view.queryByRole('list', { name: 'Get started' }), 'an unknown list is not an empty one');
  assert.doesNotMatch(view.container.querySelector('.iv-content').textContent, /\d/);
});
