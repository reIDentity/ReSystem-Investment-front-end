// Activity: every purchase, claim and transfer by day, with filters, older pages and the entry a notification points at.
// Approved items kept from the old screen: Q13, Q14, Q21.
import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { JSDOM } from 'jsdom';
import React from 'react';
import { clientRenderer } from './client-renderer.mjs';

const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'https://investor.example.invalid/invest/activity' });
for (const [key, value] of Object.entries({ window: dom.window, self: dom.window, document: dom.window.document, navigator: dom.window.navigator, HTMLElement: dom.window.HTMLElement })) Object.defineProperty(globalThis, key, { value, configurable: true });
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const { act, cleanup, fireEvent, render, waitFor, within } = await import('@testing-library/react');
const require = createRequire(import.meta.url);
const { SWRConfig } = require('swr');

const scrolled = [];
window.HTMLElement.prototype.scrollIntoView = function (options) { scrolled.push([this.textContent, options]); };
afterEach(() => { cleanup(); scrolled.length = 0; });

const reid = 'https://app.reidentity.example';
// Noon on a fixed day, so "Today" does not depend on when the tests run.
const noon = new Date(2026, 11, 9, 12, 0).getTime();
class Clock extends Date { constructor(...args) { super(...(args.length ? args : [noon])); } static now() { return noon; } }
const at = (day, hour = 9) => new Date(2026, 11, day, hour, 5).toISOString();
const row = (id, type = 'BUY', status = 'confirmed', extra = {}) => ({ id, type, status, source: 'app', chainId: 97, network: 'bsc-testnet', projectId: 'p1', projectTitle: 'Synthetic Project', quantity: null, asset: null, amountAtomic: null, decimals: null, symbol: null, txHash: null, explorerUrl: null, at: at(9), ...extra });
const page = (items, nextCursor = null) => ({ wallet: `0x${'1'.repeat(40)}`, items, nextCursor, comingSoon: [] });
const link = ({ href, children, ...rest }) => { delete rest.prefetch; return React.createElement('a', { href, ...rest }, children); };

/** The page on real SWR paging. `answers` says what the platform returns for each path it is asked for. */
function activity(answers = {}, { intent, live = true, portal = true, approvalOrigin = reid } = {}) {
  const asked = [];
  const requestResource = async path => { asked.push(path); const answer = typeof answers === 'function' ? answers(path) : answers[path]; if (answer instanceof Error) throw answer; return answer; };
  const client = clientRenderer({
    './PlatformProvider': { usePlatform: () => ({ live, portal, approvalOrigin, requestResource }) },
    'swr/infinite': require('swr/infinite'), 'next/link': link,
  }, {}, { Date: Clock });
  const { InvestorActivity } = client.load('src/components/invest/Activity.tsx');
  const view = render(React.createElement(SWRConfig, { value: { provider: () => new Map(), dedupingInterval: 0, focusThrottleInterval: 0 } }, React.createElement(InvestorActivity, { intent })));
  return { view, asked };
}
/** Coming back to the window asks for the list again, as the page also does every 30 seconds. */
const again = () => act(async () => { window.dispatchEvent(new window.Event('focus')); await new Promise(resolve => setTimeout(resolve, 20)); });
const rows = view => [...view.container.querySelectorAll('.iv-act')];
const names = view => rows(view).map(entry => entry.querySelector('strong').textContent);
const days = view => [...view.container.querySelectorAll('.iv-day')].map(day => [day.querySelector('h2').textContent, day.querySelectorAll('li').length]);
const settled = view => waitFor(() => assert.ok(!view.queryByText('Loading your activity…')));
const highlighted = view => rows(view).filter(entry => entry.getAttribute('aria-current') === 'true');
/** The empty state in words, and whether its drawing is there. Screen readers skip the drawing. */
const nothing = view => [...view.container.querySelectorAll('.iv-none')].map(box => [box.querySelector('strong').textContent, box.querySelector('p').textContent, Boolean(box.querySelector('svg[aria-hidden="true"] g'))]);
const NEW_ACCOUNT = [['No activity yet.', 'Purchases, claims and share transfers will appear here.', true]];
const NO_MATCH = [['Nothing here with these filters.', 'Choose another network or type to see more.', true]];

// ---------- Rows ----------
test('rows explain pending and failed states, and name the explorer link (Q13)', async () => {
  const { view } = activity({ 'multichain/activity': page([
    row('app:wait', 'BUY', 'pending'),
    row('app:conf', 'BUY', 'pending', { txHash: '0x1', network: 'tron-nile' }),
    row('app:notsent', 'BUY', 'failed'),
    row('app:chainfail', 'CLAIM', 'failed', { txHash: '0x2', explorerUrl: 'https://explorer.example/tx/0x2' }),
    row('app:allow', 'APPROVE_USDT', 'confirmed', { amountAtomic: '25000000', decimals: 6, symbol: 'USDT', asset: 'USDT' }),
  ]) });
  await settled(view);
  const [wait, confirming, unsent, broken, allowance] = rows(view).map(entry => within(entry));
  assert.deepEqual(rows(view).map(entry => entry.querySelector('.iv-tag').textContent), ['Pending', 'Pending', 'Failed', 'Failed', 'Confirmed']);
  assert.ok(wait.getByText(/Waiting for your approval in reID\./));
  const approve = wait.getByRole('link', { name: 'Open reID ↗' });
  assert.deepEqual([approve.getAttribute('href'), approve.getAttribute('target'), approve.getAttribute('rel')], [`${reid}/tx-approve`, '_blank', 'noopener noreferrer']);
  assert.ok(confirming.getByText('Confirming on TRON, usually a few minutes.'));
  assert.ok(!confirming.queryByRole('link'));
  assert.ok(unsent.getByText('Not sent. Nothing left your wallet.'));
  assert.ok(broken.getByText(/Failed on the network\. The fee may have been used\./));
  assert.equal(broken.getByRole('link', { name: 'Support' }).getAttribute('href'), '/invest/support');
  const explorer = broken.getByRole('link', { name: 'View on block explorer ↗' });
  assert.deepEqual([explorer.getAttribute('href'), explorer.getAttribute('target'), explorer.getAttribute('rel')], ['https://explorer.example/tx/0x2', '_blank', 'noopener noreferrer']);
  // An allowance is a limit, not a payment.
  assert.ok(allowance.getByText('Limit: 25 USDT'));
  assert.doesNotMatch(view.container.textContent, /Allowed USDT|INFRA|APPROVE_USDT/);
});

test('without a known reID address the row still says what it waits for', async () => {
  const { view } = activity({ 'multichain/activity': page([row('app:wait', 'BUY', 'pending')]) }, { approvalOrigin: '' });
  await settled(view);
  assert.ok(view.getByText('Waiting for your approval in reID.'));
  assert.ok(!view.queryByRole('link', { name: 'Open reID ↗' }));
});

test('every kind of entry has a plain name, and a kind this page does not know never shows its code', async () => {
  const kinds = [['BUY', 'Bought shares'], ['APPROVE_USDT', 'USDT spending approved (purchase step 1)'], ['CLAIM', 'Claimed earnings'], ['COMMISSION', 'Referral reward received'], ['TRANSFER_IN', 'Shares received'], ['TRANSFER_OUT', 'Shares sent'], ['SOMETHING_NEW', 'Account update']];
  const { view } = activity({ 'multichain/activity': page(kinds.map(([type], i) => row(`app:${i}`, type))) });
  await settled(view);
  assert.deepEqual(names(view), kinds.map(([, name]) => name));
  assert.doesNotMatch(view.container.textContent, /SOMETHING_NEW/);
  assert.equal(view.container.querySelectorAll('[data-type="APPROVE_USDT"]').length, 1, 'the longest name gets a line of its own on a phone');
});

test('rows show the project, the network, whole shares and the amount, and leave out what is not known', async () => {
  const { view } = activity({ 'multichain/activity': page([
    row('app:1', 'BUY', 'confirmed', { quantity: '1', amountAtomic: '25000000000000000000', decimals: 18, symbol: 'USDT' }),
    row('app:2', 'COMMISSION', 'confirmed', { quantity: '150', unitsPerBlock: 100, network: 'sepolia' }),
    row('app:3', 'CLAIM', 'confirmed', { amountAtomic: '1234567890', decimals: 6, symbol: 'USDT', network: 'tron-nile' }),
    row('app:4', 'CLAIM', 'confirmed', { amountAtomic: 'not-a-number', decimals: 6, symbol: 'USDT' }),
    row('app:5', 'CLAIM', 'confirmed', { amountAtomic: '5', projectTitle: null, network: 'new-network' }),
  ]) });
  await settled(view);
  assert.deepEqual(rows(view).map(entry => [...entry.querySelectorAll('.iv-act__how span')].map(value => value.textContent)), [['1 share', '25 USDT'], ['1.5 shares'], ['1,234.56789 USDT'], ['—'], []]);
  assert.deepEqual(rows(view).map(entry => entry.querySelector('.iv-act__what p').textContent), ['Synthetic Project · BNB Smart Chain', 'Synthetic Project · Ethereum', 'Synthetic Project · TRON', 'Synthetic Project · BNB Smart Chain', 'Project · new-network']);
});

test('entries stand under their day in the order they came, each with its time', async () => {
  const { view } = activity({ 'multichain/activity': page([row('app:1', 'BUY', 'confirmed', { at: at(9, 11) }), row('app:2'), row('app:3', 'BUY', 'confirmed', { at: at(8) }), row('app:4', 'BUY', 'confirmed', { at: at(2) })]) });
  await settled(view);
  const names = days(view);
  assert.deepEqual(names.slice(0, 2), [['Today', 2], ['Yesterday', 1]]);
  assert.match(names[2][0], /^\d{1,2} Dec 2026$/, 'the same date in every browser language');
  assert.deepEqual([...view.container.querySelectorAll('time')].map(time => time.getAttribute('datetime')), [at(9, 11), at(9), at(8), at(2)]);
  assert.match(view.container.querySelector('time').textContent, /^\D*11\D05/);
  assert.deepEqual(view.getAllByRole('heading').map(h => h.tagName), ['H1', 'H2', 'H2', 'H2']);
});

// ---------- Opened from a notification ----------
test('Activity opened from a notification shows that entry, or says why it is not there yet (Q21)', async () => {
  const items = [row('app:first'), row('app:target', 'BUY', 'pending', { txHash: '0x1' })];
  const { view } = activity({ 'multichain/activity': page(items) }, { intent: 'target' });
  await settled(view);
  assert.equal(highlighted(view).length, 1);
  assert.match(highlighted(view)[0].className, /iv-you-row/);
  assert.match(highlighted(view)[0].textContent, /Confirming on BNB Smart Chain/);
  assert.equal(scrolled.length, 1);
  assert.match(scrolled[0][0], /Confirming on BNB Smart Chain/);
  assert.equal(scrolled[0][1].block, 'center');
  assert.ok(!view.queryByRole('status'));
  cleanup();
  const missing = activity({ 'multichain/activity': page(items) }, { intent: 'unknown' }).view;
  await settled(missing);
  assert.equal(missing.getByRole('status').textContent, 'This transaction is still being processed. It will appear here once it is recorded.');
  assert.equal(highlighted(missing).length, 0);
  cleanup();
  // With more pages to load, an older transaction may simply be further down: never call it still processing.
  const older = activity({ 'multichain/activity': page(items, 'page-2'), 'multichain/activity?cursor=page-2': page([row('app:older', 'BUY', 'confirmed', { at: at(2) })]) }, { intent: 'older' }).view;
  await settled(older);
  assert.equal(older.getByRole('status').textContent, 'This transaction is further down. Load more to find it.');
  assert.doesNotMatch(older.container.textContent, /still being processed/);
  await act(async () => { fireEvent.click(older.getByRole('button', { name: 'Load more' })); });
  await waitFor(() => assert.equal(highlighted(older).length, 1));
  assert.ok(!older.queryByRole('status'));
  cleanup();
  // A list that failed to load says nothing about the transaction.
  const broken = activity({ 'multichain/activity': new Error('Synthetic failure.') }, { intent: 'target' }).view;
  await broken.findByRole('alert');
  assert.doesNotMatch(broken.container.textContent, /This transaction/);
});

test('a new entry does not pull the page back to the one a notification opened', async () => {
  let items = [row('app:target'), row('app:first', 'CLAIM', 'confirmed', { at: at(8) })];
  const { view } = activity(() => page(items), { intent: 'target' });
  await settled(view);
  assert.equal(scrolled.length, 1);
  const entry = highlighted(view)[0];
  items = [row('app:newest', 'TRANSFER_IN', 'confirmed', { at: at(9, 11) }), ...items];
  await again();
  await waitFor(() => assert.deepEqual(names(view), ['Shares received', 'Bought shares', 'Claimed earnings']));
  assert.deepEqual(days(view), [['Today', 2], ['Yesterday', 1]]);
  assert.equal(scrolled.length, 1, 'the investor may have scrolled on since');
  assert.ok(highlighted(view)[0] === entry, 'the row stays the same element');
});

test('days that come back out of order keep every row', async () => {
  const { view } = activity({ 'multichain/activity': page([row('app:1'), row('app:2', 'CLAIM', 'confirmed', { at: at(8) }), row('app:3', 'TRANSFER_IN')]) });
  await settled(view);
  assert.deepEqual(days(view), [['Today', 1], ['Yesterday', 1], ['Today', 1]]);
});

test('the Activity page passes only a safe transaction id to the screen', async () => {
  const { default: Page } = clientRenderer({ '@/components/invest/Activity': { InvestorActivity: () => null } }).load('src/app/invest/(authenticated)/activity/page.tsx');
  const opened = async params => { const { props, key } = await Page({ searchParams: Promise.resolve(params) }); return [props.intent, key]; };
  assert.deepEqual(await opened({ intent: 'abc-123_X' }), ['abc-123_X', 'abc-123_X']);
  for (const intent of [undefined, '', 'a b', '../x', '<b>', 'x'.repeat(101), ['one', 'two']]) assert.deepEqual(await opened({ intent }), [undefined, 'all'], String(intent));
});

// ---------- Filters and pages ----------
test('the filters name every network and kind, and ask the platform for exactly that', async () => {
  const claims = row('app:c', 'CLAIM', 'confirmed', { network: 'sepolia' });
  const { view, asked } = activity({ 'multichain/activity': page([row('app:target')]), 'multichain/activity?network=sepolia': page([claims, row('app:b', 'BUY', 'confirmed', { network: 'sepolia' })]), 'multichain/activity?network=sepolia&type=CLAIM': page([claims]), 'multichain/activity?type=CLAIM': page([]) }, { intent: 'target' });
  await settled(view);
  assert.equal(view.getByRole('heading', { level: 1 }).textContent, 'Activity');
  assert.ok(view.getByText('Purchases, claims and share transfers on BNB Smart Chain, Ethereum and TRON'));
  const network = view.getByRole('combobox', { name: 'Network' }), kind = view.getByRole('combobox', { name: 'Type' });
  assert.deepEqual([...network.options].map(option => [option.value, option.textContent]), [['', 'All networks'], ['bsc-testnet', 'BNB Smart Chain'], ['sepolia', 'Ethereum'], ['tron-nile', 'TRON']]);
  assert.deepEqual([...kind.options].map(option => [option.value, option.textContent]), [['', 'All activity'], ['BUY', 'Bought shares'], ['APPROVE_USDT', 'USDT spending approved (purchase step 1)'], ['CLAIM', 'Claimed earnings'], ['COMMISSION', 'Referral reward received'], ['TRANSFER_IN', 'Shares received'], ['TRANSFER_OUT', 'Shares sent']]);
  assert.equal(highlighted(view).length, 1);
  fireEvent.change(network, { target: { value: 'sepolia' } });
  await waitFor(() => assert.deepEqual(names(view), ['Claimed earnings', 'Bought shares']));
  assert.ok(!view.queryByText(/This transaction/), 'a filtered list says nothing about the entry the notification meant');
  fireEvent.change(kind, { target: { value: 'CLAIM' } });
  await waitFor(() => assert.deepEqual(names(view), ['Claimed earnings']));
  fireEvent.change(network, { target: { value: '' } });
  await view.findByText('Nothing here with these filters.');
  assert.deepEqual([...new Set(asked)], ['multichain/activity', 'multichain/activity?network=sepolia', 'multichain/activity?network=sepolia&type=CLAIM', 'multichain/activity?type=CLAIM']);
});

test('while the portal is off the filter offers no referral rewards: the platform would refuse that word', async () => {
  const { view } = activity({ 'multichain/activity': page([]) }, { portal: false });
  await settled(view);
  assert.deepEqual([...view.getByRole('combobox', { name: 'Type' }).options].map(option => option.value), ['', 'BUY', 'APPROVE_USDT', 'CLAIM', 'TRANSFER_IN', 'TRANSFER_OUT']);
  assert.doesNotMatch(view.container.textContent, /referral/i);
});

test('Load more adds the older page below, with the filters kept, and leaves at the end', async () => {
  let answer;
  const { view, asked } = activity(path => ({
    'multichain/activity?type=BUY': page([row('app:1'), row('app:2', 'BUY', 'confirmed', { at: at(8) })], 'next page'),
    'multichain/activity?type=BUY&cursor=next+page': new Promise(resolve => { answer = () => resolve(page([row('app:3', 'BUY', 'confirmed', { at: at(8, 7) })])); }),
  }[path] ?? page([])));
  await settled(view);
  assert.ok(!view.queryByRole('button', { name: 'Load more' }));
  fireEvent.change(view.getByRole('combobox', { name: 'Type' }), { target: { value: 'BUY' } });
  const more = await view.findByRole('button', { name: 'Load more' });
  await waitFor(() => assert.equal(more.disabled, false));
  await act(async () => { fireEvent.click(more); });
  assert.equal(more.disabled, true, 'one press asks once');
  assert.equal(rows(view).length, 2, 'what is there stays while the next page loads');
  await waitFor(() => assert.equal(typeof answer, 'function'));
  await act(async () => { answer(); });
  await waitFor(() => assert.equal(rows(view).length, 3));
  assert.deepEqual(days(view), [['Today', 1], ['Yesterday', 2]], 'the older page continues the last day');
  assert.ok(!view.queryByRole('button', { name: 'Load more' }));
  assert.ok(asked.includes('multichain/activity?type=BUY&cursor=next+page'));
});

test('a refresh in the background never takes a press on Load more away', async () => {
  // Coming back to the window starts a refresh, and the press that brought the investor back lands right after it.
  let first = 0, refreshed;
  const newest = page([row('app:1')], 'older');
  const { view } = activity(path => {
    if (path.includes('cursor=older')) return page([row('app:2', 'CLAIM', 'confirmed', { at: at(8) })]);
    return ++first === 2 ? new Promise(resolve => { refreshed = () => resolve(newest); }) : newest;
  });
  await settled(view);
  const more = view.getByRole('button', { name: 'Load more' });
  await again();
  assert.equal(typeof refreshed, 'function', 'the refresh is on its way');
  assert.equal(more.disabled, false);
  await act(async () => { fireEvent.click(more); });
  await waitFor(() => assert.deepEqual(names(view), ['Bought shares', 'Claimed earnings']));
  await act(async () => { refreshed(); });
  assert.deepEqual(names(view), ['Bought shares', 'Claimed earnings'], 'the late answer changes nothing');
  assert.ok(!view.queryByRole('button', { name: 'Load more' }));
});

test('when the older page fails, the rows stay, the reason is shown and it can be asked for again', async () => {
  let healthy = false;
  const { view } = activity(path => {
    if (!path.includes('cursor=older')) return page([row('app:1')], 'older');
    return healthy ? page([row('app:2', 'CLAIM', 'confirmed', { at: at(8) })]) : Object.assign(new Error('Synthetic failure.'), { transient: true });
  });
  await settled(view);
  await act(async () => { fireEvent.click(view.getByRole('button', { name: 'Load more' })); });
  await view.findByRole('alert');
  assert.deepEqual(names(view), ['Bought shares']);
  const more = view.getByRole('button', { name: 'Load more' });
  assert.equal(more.disabled, false);
  healthy = true;
  await act(async () => { fireEvent.click(more); });
  await waitFor(() => assert.deepEqual(names(view), ['Bought shares', 'Claimed earnings']));
  assert.ok(!view.queryByRole('alert'));
});

// ---------- Nothing to show ----------
test('an empty account learns what will appear here, and filters that match nothing what to change', async () => {
  const { view } = activity(path => page(path === 'multichain/activity?network=tron-nile' ? [row('app:1')] : []));
  await settled(view);
  assert.deepEqual(nothing(view), NEW_ACCOUNT);
  const network = view.getByRole('combobox', { name: 'Network' }), kind = view.getByRole('combobox', { name: 'Type' });
  for (const [filter, value, shown, what] of [
    [network, 'sepolia', NO_MATCH, 'a network'], [network, 'tron-nile', [], 'a network with an entry'], [kind, 'CLAIM', NO_MATCH, 'a network and a type'],
    [network, '', NO_MATCH, 'a type'], [kind, '', NEW_ACCOUNT, 'no filter any more'],
  ]) {
    fireEvent.change(filter, { target: { value } });
    await settled(view);
    assert.deepEqual(nothing(view), shown, what);
  }
});

test('only a list that was read can be empty: neither picture shows while it loads or after it failed', async () => {
  const failure = () => Object.assign(new Error('Synthetic failure.'), { transient: true });
  let healthy = true;
  const { view } = activity(path => ({ 'multichain/activity?type=BUY': new Promise(() => {}), 'multichain/activity?type=CLAIM': failure() }[path] ?? (healthy ? page([]) : failure())));
  assert.deepEqual([view.getByRole('status').textContent, nothing(view)], ['Loading your activity…', []], 'the first read');
  await settled(view);
  assert.deepEqual(nothing(view), NEW_ACCOUNT);
  const kind = view.getByRole('combobox', { name: 'Type' });
  fireEvent.change(kind, { target: { value: 'BUY' } });
  assert.deepEqual([view.getByRole('status').textContent, nothing(view)], ['Loading your activity…', []], 'the first read with a filter');
  fireEvent.change(kind, { target: { value: 'CLAIM' } });
  await view.findByRole('alert');
  assert.deepEqual(nothing(view), [], 'a first read that failed');
  fireEvent.change(kind, { target: { value: '' } });
  await settled(view);
  assert.deepEqual(nothing(view), NEW_ACCOUNT);
  healthy = false;
  await again();
  assert.ok(view.getByRole('alert'));
  assert.deepEqual(nothing(view), [], 'a list that was empty and cannot be confirmed any more');
  healthy = true;
  await act(async () => { fireEvent.click(view.getByRole('button', { name: 'Retry' })); });
  await waitFor(() => assert.deepEqual(nothing(view), NEW_ACCOUNT));
  assert.ok(!view.queryByRole('alert'));
});

// ---------- States ----------
test('Activity says when it is loading, empty, failed or unavailable (Q14)', async () => {
  const waiting = activity({ 'multichain/activity': new Promise(() => {}) }).view;
  assert.equal(waiting.getByRole('status').textContent, 'Loading your activity…');
  cleanup();
  const empty = activity({ 'multichain/activity': page([]) }).view;
  assert.ok(await empty.findByText('No activity yet.'));
  cleanup();
  let healthy = false;
  const broken = activity(() => (healthy ? page([row('app:1')]) : Object.assign(new Error('The platform is temporarily unavailable. Support reference: ref-1.'), { transient: true }))).view;
  const alert = await broken.findByRole('alert');
  assert.equal(alert.querySelector('p').textContent, 'We couldn’t load this right now. Your money stays in your reID wallet. Support reference: ref-1.');
  assert.ok(!broken.queryByText('No activity yet.'), 'a failure is not an empty list');
  healthy = true;
  await act(async () => { fireEvent.click(within(alert).getByRole('button', { name: 'Retry' })); });
  await waitFor(() => assert.equal(rows(broken).length, 1));
  assert.ok(!broken.queryByRole('alert'));
  cleanup();
  const off = activity({}, { live: false, intent: 'target' });
  assert.ok(off.view.getByText('This information is unavailable right now.'));
  assert.deepEqual(off.asked, []);
  assert.deepEqual(nothing(off.view), []);
  assert.doesNotMatch(off.view.container.textContent, /No activity yet|This transaction/);
});
