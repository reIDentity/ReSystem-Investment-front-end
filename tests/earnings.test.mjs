// My earnings: the totals and their drawing, one row for each project and network, and claiming.
import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import React from 'react';
import { clientRenderer } from './client-renderer.mjs';

const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'https://investor.example.invalid' });
for (const [key, value] of Object.entries({ window: dom.window, self: dom.window, document: dom.window.document, navigator: dom.window.navigator, HTMLElement: dom.window.HTMLElement })) Object.defineProperty(globalThis, key, { value, configurable: true });
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const { act, cleanup, fireEvent, render, waitFor, within } = await import('@testing-library/react');
afterEach(() => cleanup());

class PlatformError extends Error { constructor(message, status, code) { super(message); this.status = status; this.code = code; } }
// The dialog mock keeps the real close paths. "Browser closes dialog" stands in for a close the browser forces, which reaches `onDismissed`.
const Modal = ({ title, children, onClose, guarded, onDismissed }) => React.createElement('section', { role: 'dialog', 'aria-label': title, 'data-guarded': String(Boolean(guarded)) }, React.createElement('button', { type: 'button', 'aria-label': 'Close dialog', onClick: onClose }, '×'), React.createElement('button', { type: 'button', onClick: onDismissed ?? onClose }, 'Browser closes dialog'), children);
const approvalOrigin = 'https://app.reidentity.example';
const wallet = `0x${'1'.repeat(40)}`;

const bnb = (extra = {}) => ({ chainId: 97, network: 'bsc-testnet', contract: '0xc', shares: '2', claimableAtomic: '1500000000000000000', claimedAtomic: '0', usdtDecimals: 18, ...extra });
const tron = (extra = {}) => ({ chainId: 3448148188, network: 'tron-nile', contract: 'Tc', shares: '1', claimableAtomic: '0', claimedAtomic: '250000', usdtDecimals: 6, ...extra });
const holding = (projectId, title, chains, extra = {}) => ({ projectId, title, totalShares: String(chains.reduce((sum, chain) => sum + BigInt(chain.shares), 0n)), chains, ...extra });
const synthetic = [holding('p1', 'Synthetic Project', [bnb(), tron()])];

const chains = { chains: [{ chainId: 97, network: 'bsc-testnet', name: 'BNB Smart Chain Testnet', kind: 'evm', nativeSymbol: 'BNB', nativeDecimals: 18 }] };
const walletWith = native => ({ wallet, tronWallet: null, readAt: '2026-12-07T00:00:00Z', usdtTotalAtomic: '0', usdtTotalDecimals: 6, complete: true, networks: [{ chainId: 97, network: 'bsc-testnet', status: 'ok', usdt: { balanceAtomic: '0', decimals: 18 }, native: { balanceAtomic: native, decimals: 18 } }] });
const waitingInReid = { id: 't1', status: 'AWAITING_APPROVAL', approvalUrl: `${approvalOrigin}/approve/t1` };

/** Fake browser timers, so polling runs on demand. The review starts its timer just after it draws, so `poll` waits for that. */
function timers() {
  const intervals = new Map(); let next = 1;
  return {
    window: { setInterval: fn => { intervals.set(next, fn); return next++; }, clearInterval: id => intervals.delete(id), setTimeout: () => next++, clearTimeout() {} },
    poll: async () => { await waitFor(() => assert.ok(intervals.size, 'the review asks for news')); await act(async () => { for (const fn of [...intervals.values()]) await fn(); }); },
  };
}

/** The real page with the real review. `portfolio` overrides what the portfolio resource returns. */
function earnings(items = synthetic, { portfolio = {}, live = true, native = '1000', api = async () => waitingInReid, clock = {} } = {}) {
  const calls = [], refreshed = [];
  const answer = data => ({ data, error: undefined, isLoading: false, mutate: async () => {} });
  const resources = { chains: answer(chains), 'multichain/wallet': answer(walletWith(native)), 'multichain/portfolio': { ...answer({ wallet, tronWallet: null, items }), mutate: async () => { refreshed.push(1); }, ...portfolio } };
  const { InvestorEarnings } = clientRenderer({
    './PlatformProvider': { usePlatform: () => ({ user: { id: 'u1', name: 'QA', wallet }, live, approvalOrigin }), useResource: path => (path ? resources[path] : answer(undefined)) },
    '../ActionFeedback': { useActionFeedback: () => ({ notify() {} }) },
    './platform/ReidMobile': { ReidApprovalQr: () => null },
    './Modal': { Modal },
    'next/link': ({ href, children, ...rest }) => React.createElement('a', { href, ...rest }, children),
    '@/lib/platform/client': { PlatformError, api: async (path, options = {}) => { calls.push([options.method ?? 'GET', path, options.body]); return api(path, options); } },
  }, {}, clock).load('src/components/invest/Earnings.tsx');
  const view = render(React.createElement(InvestorEarnings));
  return { view, calls, refreshed, band: view.container.querySelector('.iv-hero') };
}
const total = band => band.querySelector('.iv-figure').textContent;
const project = (view, name) => within(view.getByRole('article', { name }));
const rows = article => article.getAllByRole('listitem');
const claimButtons = view => view.queryAllByRole('button', { name: /^Claim/ });
/** The lines of the review: "Network: TRON". */
const facts = dialog => [...dialog.querySelectorAll('dl > div')].map(line => `${line.querySelector('dt').textContent}: ${line.querySelector('dd').textContent}`);
/** Something the page must not show. Comparing an element with null would print the whole document when it fails. */
const absent = (found, why) => assert.ok(!found, why ?? found?.textContent);

// ---------- What is owed ----------
test('totals and rows show claimable and claimed USDT, and only a network with earnings can be claimed', async () => {
  const { view, calls, band } = earnings([holding('p1', 'INFRA Global', [bnb(), tron()])]);
  assert.equal(view.getByRole('heading', { level: 1 }).textContent, 'My earnings');
  assert.ok(within(band).getByText('Available to claim'));
  assert.equal(total(band), '1.50 USDT');
  assert.match(band.textContent, /Claimed so far 0\.25 USDT/);
  const [first, second] = rows(project(view, 'INFRA Global'));
  assert.ok(within(first).getByText('1.50 USDT'));
  assert.ok(within(second).getByText('Claimed 0.25 USDT'));
  // Only a verified zero says why there is nothing to press (Q4).
  assert.ok(within(second).getByText('Nothing to claim yet'));
  absent(within(second).queryByRole('button'));
  const [button, ...others] = claimButtons(view);
  assert.equal(others.length, 0);
  assert.equal(button.disabled, false);
  assert.equal(button.textContent, 'Claim');
  assert.equal(button.getAttribute('aria-label'), 'Claim 1.50 USDT from INFRA Global on BNB Smart Chain');

  fireEvent.click(button);
  assert.equal(calls.length, 0, 'nothing is sent before the review');
  fireEvent.click(view.getByRole('button', { name: 'Send to reID' }));
  await waitFor(() => assert.ok(view.getByText(/Approve in your reID app/)));
  assert.equal(JSON.stringify(calls[0]), JSON.stringify(['POST', 'multichain/transactions', { type: 'CLAIM', projectId: 'p1', chainId: 97 }]));
});

test('every figure in a row says what it is, and a project leads to its own page (L4)', () => {
  const { view } = earnings();
  const article = project(view, 'Synthetic Project');
  assert.equal(article.getByRole('heading', { level: 2 }).textContent, 'Synthetic Project');
  assert.equal(article.getByRole('link', { name: 'Synthetic Project' }).getAttribute('href'), '/invest/products/p1');
  assert.ok(article.getByText('3 shares on 2 networks'));
  const [first, second] = rows(article);
  for (const words of ['BNB Smart Chain', '2 shares', 'Claimed 0 USDT', '1.50 USDT']) assert.ok(within(first).getByText(words), words);
  for (const words of ['TRON', '1 share', 'Claimed 0.25 USDT', 'Nothing to claim yet']) assert.ok(within(second).getByText(words), words);
  assert.doesNotMatch(view.container.textContent, /INFRA/, 'INFRA is never promised here; only a project title may name it');
  // The button is the shared small one, which keeps the 44px that a thumb needs.
  assert.ok(claimButtons(view)[0].classList.contains('btn--small'));
  assert.match(readFileSync(new URL('../src/styles/base.css', import.meta.url), 'utf8'), /\.btn--small \{ min-height: 44px;/);
});

test('a project on several networks shows its own amount; on one network the row already says it', () => {
  const { view } = earnings([holding('p1', 'Two Networks', [bnb(), tron({ claimableAtomic: '2250000' })]), holding('p2', 'One Network', [bnb()])]);
  assert.match(view.getByRole('article', { name: 'Two Networks' }).querySelector('header').textContent, /3\.75 USDT to claim$/);
  assert.equal(view.getByRole('article', { name: 'One Network' }).querySelector('header').textContent, 'One Network2 shares on 1 network');
});

test('parts of a share and very large amounts stay exact', () => {
  const { view, band } = earnings([holding('p1', 'Large Project', [bnb({ shares: '123456789012345678', claimableAtomic: '123456789012345678901234567890', claimedAtomic: '999999999999999999' })], { unitsPerBlock: 100 })]);
  const [row] = rows(project(view, 'Large Project'));
  for (const words of ['1,234,567,890,123,456.78 shares', '123,456,789,012.345678 USDT', 'Claimed 0.999999 USDT']) assert.ok(within(row).getByText(words), words);
  assert.equal(total(band), '123,456,789,012.34 USDT');
});

test('shares are counted in the unit of their own network, because the contracts of one project can differ', () => {
  // An older contract counts whole shares, a newer one hundredths of a share. The project itself counts in the finer unit.
  const { view } = earnings([holding('p1', 'Mixed Project', [bnb({ shares: '2', unitsPerBlock: 1 }), tron({ shares: '150', unitsPerBlock: 100 })], { totalShares: '350', unitsPerBlock: 100 })]);
  const article = project(view, 'Mixed Project');
  assert.ok(article.getByText('3.5 shares on 2 networks'));
  assert.deepEqual(rows(article).map(row => row.querySelector('p .num').textContent), ['2 shares', '1.5 shares']);
});

test('an amount too small for six decimals can be claimed and never reads as zero', () => {
  const { view } = earnings([holding('p1', 'Small Project', [bnb({ claimableAtomic: '5' })])]);
  const [row] = rows(project(view, 'Small Project'));
  assert.ok(within(row).getByText('<0.000001 USDT'));
  assert.equal(view.getByRole('button', { name: 'Claim <0.000001 USDT from Small Project on BNB Smart Chain' }).disabled, false);
  absent(within(row).queryByText('Nothing to claim yet'));
});

test('projects with something to claim come first and the rest keep their order', () => {
  const nothing = { claimableAtomic: '0' };
  const { view } = earnings([holding('a', 'Alpha', [bnb(nothing)]), holding('b', 'Beta', [bnb(nothing), tron({ claimableAtomic: '1' })]), holding('c', 'Gamma', [bnb({ claimableAtomic: null })]), holding('d', 'Delta', [bnb({ claimableAtomic: '7' })])]);
  assert.deepEqual(view.getAllByRole('heading', { level: 2 }).map(h => h.textContent), ['Beta', 'Delta', 'Alpha', 'Gamma']);
});

// ---------- The drawing ----------
test('the drawing splits everything earned into 100 blocks: blue to claim, white already claimed', () => {
  const picture = (claimable, claimed) => {
    const { view, band } = earnings([holding('p1', 'Synthetic Project', [tron({ claimableAtomic: String(claimable), claimedAtomic: String(claimed) })])]);
    const label = view.queryByRole('img')?.getAttribute('aria-label') ?? null, caption = band.querySelector('figcaption')?.textContent ?? null;
    const tones = ['blue', 'white'].filter(tone => band.querySelector(`.blocks .t-${tone}`));
    cleanup();
    return { label, caption, tones };
  };
  const words = (blue, white) => `${blue} of 100 blocks are ready to claim, ${white} are already claimed`;
  assert.deepEqual(picture(27550000, 52250000), { label: words(35, 65), caption: 'Your earnings in 100 blocks. Blue is ready to claim.', tones: ['blue', 'white'] });
  assert.equal(picture(1, 5000000000).label, words(1, 99), 'a little to claim is still drawn');
  assert.deepEqual(picture(5000000000, 1), { label: words(99, 1), caption: 'Your earnings in 100 blocks. Blue is ready to claim.', tones: ['blue', 'white'] }, 'a little that was claimed is still drawn');
  assert.deepEqual(picture(5000000, 0).tones, ['blue']);
  assert.deepEqual(picture(0, 5000000), { label: words(0, 100), caption: 'Your earnings in 100 blocks. All of them are claimed.', tones: ['white'] });
  // Nothing earned yet: a neutral symbol, without a word about amounts and without the blue that means "ready to claim".
  assert.deepEqual(picture(0, 0), { label: null, caption: null, tones: ['white'] });
});

// ---------- Not known, nothing yet, and something went wrong ----------
test('an unknown amount shows a dash and a disabled Claim, and the totals say they may be incomplete', () => {
  const { view, band } = earnings([holding('p1', 'Synthetic Project', [bnb({ claimedAtomic: '250000000000000000' }), tron({ claimableAtomic: null, claimedAtomic: null })])]);
  assert.equal(total(band), '1.50 USDT');
  assert.match(band.textContent, /Claimed so far 0\.25 USDT/);
  assert.ok(view.getByText('Some amounts could not be read right now, so these totals may be incomplete.'));
  const [, unread] = rows(project(view, 'Synthetic Project'));
  const button = within(unread).getByRole('button', { name: 'Claim from Synthetic Project on TRON' });
  assert.equal(button.disabled, true);
  assert.equal(within(unread).getAllByText('—').length, 2, 'what was claimed and what can be claimed');
  assert.equal(within(unread).getAllByText('Unavailable').length, 2, 'the dash is read out as a word');
  absent(within(unread).queryByText('Nothing to claim yet'));
  assert.doesNotMatch(unread.textContent, /0 USDT/);
  absent(view.queryByRole('img'), 'no blocks are drawn from amounts that are not known');
  absent(band.querySelector('figcaption'));
});

test('totals of which nothing could be read are a dash, never zero', () => {
  const { view, band } = earnings([holding('p1', 'Synthetic Project', [bnb({ claimableAtomic: null, claimedAtomic: null }), tron({ claimableAtomic: '0', claimedAtomic: '0' })])]);
  assert.equal(total(band), '—');
  assert.match(band.textContent, /Claimed so far —/);
  assert.match(view.getByRole('article').querySelector('header').textContent, /—Unavailable to claim$/);
});

test('complete totals never carry the incomplete warning', () => {
  absent(earnings().view.queryByText(/may be incomplete/));
});

test('loading has its own words and shows no amounts yet (Q14)', () => {
  const { view, band } = earnings([], { portfolio: { data: undefined, isLoading: true } });
  assert.equal(view.getByRole('status').textContent, 'Loading your earnings…');
  absent(view.queryByText(/verified data/));
  assert.equal(total(band), '—');
  assert.doesNotMatch(view.container.textContent, /0 USDT/);
  absent(band.querySelector('.blocks'));
  absent(view.queryByRole('link', { name: 'Explore projects' }));
});

test('nothing owned: says so and leads to the projects', () => {
  const { view, band } = earnings([]);
  assert.ok(view.getByText('You don’t own any shares yet, so there is nothing to claim.'));
  assert.equal(view.getByRole('link', { name: 'Explore projects' }).getAttribute('href'), '/invest/explore');
  assert.equal(total(band), '0 USDT');
  absent(view.queryByRole('article'));
  absent(view.queryByRole('img'));
});

test('a failed read keeps its reason, offers Retry and shows no amounts, not even earlier ones', () => {
  const { view, band, refreshed } = earnings(synthetic, { portfolio: { error: new Error('Balances failed') } });
  assert.equal(view.getAllByRole('alert').length, 1);
  assert.match(view.getByRole('alert').textContent, /Balances failed/);
  assert.equal(total(band), '—');
  absent(view.queryByRole('article'));
  assert.doesNotMatch(view.container.textContent, /USDT/);
  absent(view.queryByText(/don’t own any shares/));
  fireEvent.click(view.getByRole('button', { name: 'Retry' }));
  assert.equal(refreshed.length, 1);
});

test('without the live platform the page says that this is unavailable', () => {
  const { view, band } = earnings([], { live: false, portfolio: { data: undefined } });
  assert.ok(view.getByText('This information is unavailable right now.'));
  assert.equal(total(band), '—');
  absent(view.queryByText(/don’t own any shares/));
});

// ---------- Claiming ----------
const claimOf = (options, items) => { const page = earnings(items, options); fireEvent.click(claimButtons(page.view)[0]); return page; };
const send = view => fireEvent.click(view.getByRole('button', { name: 'Send to reID' }));

test('the review names the network and the amount, and needs the fee coin before it can be sent', () => {
  const { view } = claimOf({ native: '0' });
  assert.deepEqual(facts(view.getByRole('dialog', { name: 'Claim earnings' })), ['Network: BNB Smart Chain', 'Earnings to claim: 1.50 USDT']);
  assert.ok(view.getByText('Network fee paid separately in BNB.'));
  assert.equal(view.getByRole('button', { name: 'Send to reID' }).disabled, true);
  assert.equal(view.getByRole('link', { name: 'Add BNB' }).getAttribute('href'), '/invest/deposit?network=bsc-testnet&asset=fee');
  cleanup();
  const funded = claimOf({}).view;
  assert.equal(funded.getByRole('button', { name: 'Send to reID' }).disabled, false);
  absent(funded.queryByRole('link', { name: 'Add BNB' }));
});

test('every Claim asks for its own project on its own network, and the totals add up all of them', async () => {
  // Every amount is a different one, so none can stand for another unnoticed.
  const items = [
    holding('p1', 'First Project', [bnb({ claimedAtomic: '1000000000000000000' }), tron({ claimableAtomic: '2250000' })]),
    holding('p2', 'Second Project', [bnb({ claimableAtomic: '4000000000000000000' }), tron({ claimableAtomic: '8500000', claimedAtomic: '500000' })]),
  ];
  for (const [projectId, title, chainId, name, words] of [
    ['p1', 'First Project', 97, 'BNB Smart Chain', '1.50 USDT'], ['p1', 'First Project', 3448148188, 'TRON', '2.25 USDT'],
    ['p2', 'Second Project', 97, 'BNB Smart Chain', '4 USDT'], ['p2', 'Second Project', 3448148188, 'TRON', '8.50 USDT'],
  ]) {
    const { view, calls, band } = earnings(items);
    assert.equal(total(band), '16.25 USDT');
    assert.match(band.textContent, /Claimed so far 1\.75 USDT/);
    fireEvent.click(view.getByRole('button', { name: `Claim ${words} from ${title} on ${name}` }));
    assert.deepEqual(facts(view.getByRole('dialog')), [`Network: ${name}`, `Earnings to claim: ${words}`]);
    send(view);
    await waitFor(() => assert.ok(view.getByText(/Approve in your reID app/)));
    assert.equal(JSON.stringify(calls.filter(([method]) => method === 'POST')), JSON.stringify([['POST', 'multichain/transactions', { type: 'CLAIM', projectId, chainId }]]));
    cleanup();
  }
});

test('closing a claim that waits in reID asks first, and Continue reopens the same request', async () => {
  const { view, calls, refreshed } = claimOf({});
  send(view);
  await waitFor(() => assert.ok(view.getByText(/Approve in your reID app/)));
  assert.equal(view.getByRole('dialog').dataset.guarded, 'true', 'outside clicks and Escape are ignored while waiting');
  fireEvent.click(view.getByRole('button', { name: 'Close dialog' }));
  assert.ok(view.getByText('Your claim is still waiting for approval in reID. You can come back to it from Activity.'));
  fireEvent.click(view.getByRole('button', { name: 'Keep waiting' }));
  assert.ok(view.getByText(/Approve in your reID app/));
  assert.equal(refreshed.length, 0);
  fireEvent.click(view.getByRole('button', { name: 'Close dialog' }));
  fireEvent.click(view.getByRole('button', { name: 'Close' }));
  absent(view.queryByRole('dialog'));
  assert.equal(refreshed.length, 1, 'the amounts are read again after a review closes');
  assert.equal(view.getByRole('status').textContent, 'Claim waiting for approval – Continue');
  const sent = calls.length;
  fireEvent.click(view.getByRole('button', { name: 'Continue' }));
  assert.ok(view.getByText(/Approve in your reID app/));
  assert.equal(calls.length, sent, 'the same request reopens without a new one');
  absent(view.queryByText(/Claim waiting for approval/));
});

test('looking at a second claim does not end the wait for the first', async () => {
  const { view, calls } = claimOf({}, [holding('p1', 'Synthetic Project', [bnb(), tron({ claimableAtomic: '250000' })])]);
  send(view);
  await waitFor(() => assert.ok(view.getByText(/Approve in your reID app/)));
  fireEvent.click(view.getByRole('button', { name: 'Close dialog' }));
  fireEvent.click(view.getByRole('button', { name: 'Close' }));
  fireEvent.click(view.getByRole('button', { name: 'Claim 0.25 USDT from Synthetic Project on TRON' }));
  assert.ok(within(view.getByRole('dialog')).getByText('TRON'));
  fireEvent.click(view.getByRole('button', { name: 'Close dialog' }));
  absent(view.queryByRole('dialog'));
  fireEvent.click(view.getByRole('button', { name: 'Continue' }));
  assert.ok(view.getByText(/Approve in your reID app/));
  assert.equal(calls.filter(([method, path]) => method === 'POST' && path === 'multichain/transactions').length, 1, 'only the first claim was ever sent');
});

test('a claim closed while it is still being sent is not offered as Continue', async () => {
  let release;
  const { view, calls } = claimOf({ api: path => (path === 'multichain/transactions' ? new Promise(resolve => { release = () => resolve(waitingInReid); }) : waitingInReid) });
  send(view);
  await waitFor(() => assert.equal(calls.length, 1));
  assert.equal(view.getByRole('dialog').dataset.guarded, 'true', 'still guarded while the request is in flight');
  fireEvent.click(view.getByRole('button', { name: 'Close dialog' }));
  fireEvent.click(view.getByRole('button', { name: 'Close' }));
  absent(view.queryByRole('dialog'));
  absent(view.queryByRole('button', { name: 'Continue' }));
  await act(async () => { release(); });
});

test('when the browser closes a waiting claim itself, it can still be continued', async () => {
  const { view } = claimOf({});
  send(view);
  await waitFor(() => assert.ok(view.getByText(/Approve in your reID app/)));
  fireEvent.click(view.getByRole('button', { name: 'Browser closes dialog' }));
  absent(view.queryByRole('dialog'));
  fireEvent.click(view.getByRole('button', { name: 'Continue' }));
  assert.ok(view.getByText(/Approve in your reID app/));
});

test('a refused claim keeps the backend reason and leaves nothing waiting', async () => {
  const { view } = claimOf({ api: async () => { throw new PlatformError('You already have a claim waiting on this network.', 409, 'MC_PENDING'); } });
  send(view);
  await waitFor(() => assert.ok(view.getByText(/You already have a claim waiting on this network\./)));
  assert.equal(view.getByRole('link', { name: 'Open Activity' }).getAttribute('href'), '/invest/activity');
  fireEvent.click(view.getByRole('button', { name: 'Close dialog' }));
  absent(view.queryByRole('dialog'));
  absent(view.queryByText(/waiting for approval/));
});

test('a finished claim says so, leads back to the earnings and reads the amounts again', async () => {
  const clock = timers();
  let status = 'AWAITING_APPROVAL';
  const { view, refreshed } = claimOf({ clock, api: async path => (path.startsWith('multichain/transactions/t1') && !path.endsWith('/submit') ? { ...waitingInReid, status } : waitingInReid) });
  send(view);
  await waitFor(() => assert.ok(view.getByText(/Approve in your reID app/)));
  status = 'BROADCAST';
  await clock.poll();
  assert.ok(view.getByText('Processing. This usually takes under a minute.'));
  status = 'INDEXED';
  await clock.poll();
  assert.ok(view.getByText('Your earnings are on their way to your wallet.'));
  assert.equal(view.getByRole('link', { name: 'View my earnings' }).getAttribute('href'), '/invest/earnings');
  assert.equal(view.getByRole('link', { name: 'Activity' }).getAttribute('href'), '/invest/activity');
  fireEvent.click(view.getByRole('button', { name: 'Close' }));
  absent(view.queryByRole('dialog'));
  assert.equal(refreshed.length, 1);
  absent(view.queryByText(/waiting for approval/));
});
