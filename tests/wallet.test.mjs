// Wallet, Withdraw and the resale marketplace.
// Approved items kept from the old screens: L3, Q1, Q14, Q18.
import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import React from 'react';
import { clientRenderer } from './client-renderer.mjs';

const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'https://investor.example.invalid/invest/wallet' });
for (const [key, value] of Object.entries({ window: dom.window, self: dom.window, document: dom.window.document, navigator: dom.window.navigator, HTMLElement: dom.window.HTMLElement })) Object.defineProperty(globalThis, key, { value, configurable: true });
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const { cleanup, fireEvent, render, waitFor, within } = await import('@testing-library/react');
afterEach(() => { cleanup(); delete dom.window.navigator.clipboard; });

// ---------- What the platform answers ----------
const address = `0x${'1'.repeat(36)}abcd`, tron = 'TSyntheticAddressForTestsOnly12345';
const reid = 'https://app.reidentity.example';
const loaded = (data, extra = {}) => ({ data, error: undefined, isLoading: false, mutate: async () => {}, ...extra });
const loading = loaded(undefined, { isLoading: true });
const failed = (message = 'Synthetic failure.', extra = {}) => loaded(undefined, { error: Object.assign(new Error(message), extra) });
/** An answer that counts how often it is asked for again. */
const counted = answer => { const it = { ...answer, retries: 0, mutate: async () => { it.retries++; } }; return it; };

const COINS = { 'bsc-testnet': [97, 'BNB', 18], sepolia: [11155111, 'ETH', 18], 'tron-nile': [3448148188, 'TRX', 6] };
const network = (key, usdt, decimals, coin = '0', extra = {}) => ({ chainId: COINS[key][0], network: key, name: key, address: key === 'tron-nile' ? tron : address, explorerUrl: `https://explorer.example/${key}`, status: 'ok', native: { symbol: COINS[key][1], decimals: COINS[key][2], balanceAtomic: coin }, usdt: { address: '0xusdt', decimals, balanceAtomic: usdt }, ...extra });
const unread = (key, decimals) => network(key, null, decimals, null, { status: 'unavailable' });
const walletOf = (total, networks, complete = true) => ({ wallet: address, tronWallet: tron, readAt: '2026-12-07T00:00:00Z', usdtTotalAtomic: total, usdtTotalDecimals: 6, complete, networks, comingSoon: [] });
const wallet = walletOf('5500000', [network('bsc-testnet', '2000000000000000000', 18, '42000000000000000'), network('sepolia', '0', 6), network('tron-nile', '3500000', 6, '184200000')]);
const partial = walletOf('5500000', [network('bsc-testnet', '2000000000000000000', 18), unread('sepolia', 6), network('tron-nile', '3500000', 6)], false);
const chain = (key, shares, claimable = '0', usdtDecimals = 6) => ({ chainId: COINS[key]?.[0] ?? 1, network: key, contract: address, shares, claimableAtomic: claimable, claimedAtomic: '0', usdtDecimals });
const holding = (id, title, chains, extra = {}) => ({ projectId: id, title, totalShares: '3', chains, ...extra });
const portfolioOf = (...items) => ({ wallet: address, tronWallet: tron, items });
const portfolio = portfolioOf(holding('p1', 'Synthetic Project', [chain('bsc-testnet', '2', '1500000000000000000', 18), chain('tron-nile', '1')]));

const link = ({ href, children, ...rest }) => { delete rest.prefetch; return React.createElement('a', { href, ...rest }, children); };
/** A page with its real cards, states and drawings. Only the session and the platform's answers are made up. */
function open(name, { wallet: w = loaded(wallet), portfolio: p = loaded(portfolio), live = true } = {}) {
  const answers = { wallet: w, portfolio: p }, asked = new Map(), said = [];
  const Page = clientRenderer({
    './PlatformProvider': { usePlatform: () => ({ live, approvalOrigin: reid }), useResource: (path, every) => { asked.set(path, every); return live ? answers[path.replace('multichain/', '')] : loaded(undefined); } },
    '../ActionFeedback': { useActionFeedback: () => ({ notify: (message, options) => said.push([message, options?.kind]) }) },
    'next/link': link,
  }).load('src/components/invest/Wallet.tsx')[name];
  const view = render(React.createElement(Page));
  return { view, asked, said, answer: next => { Object.assign(answers, next); view.rerender(React.createElement(Page)); } };
}
const section = (view, name) => view.getByRole('heading', { name, level: 2 }).closest('section');
const total = view => section(view, 'USDT across all networks').querySelector('.iv-figure').textContent;
const headings = view => view.getAllByRole('heading').map(h => `${h.tagName} ${h.textContent}`);
const said = (view, role) => view.queryAllByRole(role).map(e => e.textContent);
const links = root => [...root.querySelectorAll('a')].map(a => [a.textContent, a.getAttribute('href')]);
const facts = card => Object.fromEntries([...card.querySelectorAll('dl > div')].map(line => [line.querySelector('dt').textContent, line.querySelector('dd').textContent]));
const cards = view => view.queryAllByRole('article').map(card => [card.querySelector('h3').textContent, card.querySelector('.iv-tag').textContent, card.querySelector('.iv-figure').textContent, facts(card)['Fee coin']]);
const FAILED = 'We couldn’t load this right now. Your money stays in your reID wallet.';
const FEE_COINS = 'Fee coins (TRX / BNB / ETH) are shown on each network and are not converted.';

// ---------- Wallet: the balance ----------
test('Wallet shows the USDT of all networks together, how it was read, and that fee coins are not converted', () => {
  const { view, asked } = open('InvestorWallet');
  assert.deepEqual(headings(view), ['H1 Wallet', 'H2 USDT across all networks', 'H2 Quick actions', 'H2 Balances by network', 'H3 BNB Smart Chain', 'H3 Ethereum', 'H3 TRON', 'H2 Your shares']);
  assert.ok(view.getByText('Your reID wallet on BNB Smart Chain, Ethereum and TRON'));
  assert.ok(view.getByText('Test network · BNB · Ethereum · TRON'));
  assert.equal(total(view), '5.50 USDT');
  assert.equal(view.getByText(/Balances read from reID just now/).textContent, `Balances read from reID just now. ${FEE_COINS}`);
  assert.deepEqual([...asked], [['multichain/wallet', 30000], ['multichain/portfolio', 30000]], 'both are read again every half minute');
  assert.deepEqual([said(view, 'alert'), said(view, 'status')], [[], []]);
  assert.ok(!view.queryByText(/INFRA wallet balances/));
});

test('when a network could not be read the total says that it may be incomplete', () => {
  const { view } = open('InvestorWallet', { wallet: loaded(partial) });
  assert.equal(total(view), '5.50 USDT');
  assert.equal(view.getByText(/are not converted/).textContent, `Some networks could not be read, so this total may be incomplete. ${FEE_COINS}`);
  assert.ok(!view.queryByText(/just now/));
});

test('a total that is not known is a dash, never a zero; an empty wallet that was read is a zero', () => {
  const zero = network('bsc-testnet', '0', 18), none = [unread('bsc-testnet', 18), unread('sepolia', 6), unread('tron-nile', 6)];
  for (const [answer, expected] of [
    [walletOf('0', none, false), '—'], [walletOf('0', [zero, unread('sepolia', 6), unread('tron-nile', 6)], false), '—'],
    [walletOf(null, none, false), '—'], [walletOf('', [zero]), '—'], [walletOf('-5', [zero]), '—'], [walletOf('1.5', [zero]), '—'],
    [walletOf('0', [zero, network('sepolia', '0', 6), network('tron-nile', '0', 6)]), '0 USDT'],
  ]) {
    const { view } = open('InvestorWallet', { wallet: loaded(answer) });
    assert.equal(total(view), expected, JSON.stringify([answer.usdtTotalAtomic, answer.complete]));
    assert.equal(section(view, 'USDT across all networks').querySelector('.num').getAttribute('aria-label'), expected === '—' ? 'Unavailable' : null);
    cleanup();
  }
});

test('large and tiny amounts keep their digits: the total has cents, each network has every digit', () => {
  const { view } = open('InvestorWallet', { wallet: loaded(walletOf('123456789012345678', [network('bsc-testnet', '123456789012345678000000000000', 18, '123456789012345678901234567'), network('sepolia', '1', 6, '1000000000000'), network('tron-nile', '1034500000', 6, '184200000')])) });
  assert.equal(total(view), '123,456,789,012.34 USDT');
  assert.deepEqual(cards(view), [['BNB Smart Chain', 'Live', '123,456,789,012.345678 USDT', '123,456,789.012345 BNB'], ['Ethereum', 'Live', '0.000001 USDT', '0.000001 ETH'], ['TRON', 'Live', '1,034.50 USDT', '184.2 TRX']]);
});

test('USDT is worth the same whatever number of decimals it is counted in, and what is not known stays unknown', () => {
  const { amount, usdtSix } = clientRenderer().load('src/components/invest/networks.ts');
  for (const [value, decimals] of [['150', 2], ['1500000', 6], ['150000000', 8], ['1500000000000000000', 18]]) {
    assert.deepEqual([usdtSix(value, decimals), amount(value, decimals, 'USDT')], [1500000n, '1.50 USDT'], `${decimals} decimals`);
    const { view } = open('InvestorWallet', { wallet: loaded({ ...walletOf(value, [network('sepolia', value, decimals)]), usdtTotalDecimals: decimals }) });
    assert.deepEqual([total(view), cards(view)[0][2]], ['1.50 USDT', '1.50 USDT'], `${decimals} decimals on the page`);
    cleanup();
  }
  assert.equal(usdtSix('1999999999999999999', 18), 1999999n, 'never more than there is');
  for (const unknown of [null, undefined, '', '-5', '1.5', '1e6']) assert.deepEqual([usdtSix(unknown, 6), amount(unknown, 6, 'USDT')], [null, '—'], String(unknown));
});

// ---------- Wallet: what to do ----------
test('Quick actions lead to Deposit, Explore, My earnings, Withdraw and the resale marketplace, which is coming soon (L3)', () => {
  const { view } = open('InvestorWallet'), actions = section(view, 'Quick actions');
  assert.deepEqual(links(actions), [['Deposit funds', '/invest/deposit'], ['Buy shares', '/invest/explore'], ['Claim 1.50 USDT', '/invest/earnings'], ['Withdraw', '/invest/withdraw'], ['Sell shares Coming soon', '/invest/marketplace']]);
  assert.equal(within(actions).getAllByRole('listitem').length, 5);
  assert.equal(actions.querySelectorAll('svg:not([aria-hidden="true"])').length, 0, 'the icons say nothing that the words do not');
});

test('the claim tile names an amount only when there is one, and rounds nothing up', () => {
  const claim = answer => { const { view } = open('InvestorWallet', { portfolio: answer }); const words = section(view, 'Quick actions').querySelector('a[href="/invest/earnings"]').textContent; cleanup(); return words; };
  const earned = (...amounts) => loaded(portfolioOf(holding('p1', 'Synthetic Project', amounts.map((value, i) => chain(Object.keys(COINS)[i], '1', value)))));
  for (const answer of [loading, failed(), loaded(portfolioOf()), earned('0', '0'), earned(null, '0')]) assert.equal(claim(answer), 'Claim earnings');
  assert.equal(claim(loaded(portfolio, { error: new Error('A later read failed') })), 'Claim earnings');
  assert.equal(claim(earned('9130000', '18420000')), 'Claim 27.55 USDT');
  assert.equal(claim(earned(null, '18420000')), 'Claim 18.42 USDT');
  assert.equal(claim(earned('1234567899999')), 'Claim 1,234,567.89 USDT');
  assert.equal(claim(earned('1')), 'Claim 0.000001 USDT');
});

// ---------- Wallet: the networks ----------
test('each network shows its USDT, its fee coin and where to deposit, copy the address and check it', () => {
  const { view } = open('InvestorWallet');
  assert.deepEqual(cards(view), [['BNB Smart Chain', 'Live', '2 USDT', '0.042 BNB'], ['Ethereum', 'Live', '0 USDT', '0 ETH'], ['TRON', 'Live', '3.50 USDT', '184.2 TRX']]);
  assert.ok(view.getByText('Held in your reID wallet'));
  for (const [name, key] of [['BNB Smart Chain', 'bsc-testnet'], ['Ethereum', 'sepolia'], ['TRON', 'tron-nile']]) {
    const card = view.getByRole('article', { name });
    assert.deepEqual(links(card), [['Explorer ↗', `https://explorer.example/${key}`], ['Deposit', `/invest/deposit?network=${key}`]]);
    const explorer = within(card).getByRole('link', { name: 'Explorer ↗' });
    assert.deepEqual([explorer.target, explorer.rel], ['_blank', 'noopener noreferrer']);
    assert.equal(within(card).getByRole('button').textContent, 'Copy address');
    assert.ok(!card.querySelector('.iv-net__why'));
  }
});

test('a network that could not be read says so, shows no amount, and keeps its address', () => {
  const { view } = open('InvestorWallet', { wallet: loaded(partial) });
  assert.deepEqual(cards(view).map(card => card.slice(1)), [['Live', '2 USDT', '0 BNB'], ['Unavailable', '—', '—'], ['Live', '3.50 USDT', '0 TRX']]);
  const card = view.getByRole('article', { name: 'Ethereum' });
  assert.ok(within(card).getByText('reID could not read this network right now. Your Ethereum balance is not included in the total.'));
  assert.equal(card.querySelector('.iv-figure .num').getAttribute('aria-label'), 'Unavailable');
  assert.deepEqual(links(card).map(([words]) => words), ['Explorer ↗', 'Deposit']);
  assert.equal(within(card).getByRole('button').textContent, 'Copy address');
  assert.equal(view.getAllByText(/could not read this network/).length, 1);
});

test('an amount that makes no sense is a dash, and a network without a short name keeps its own', () => {
  const odd = network('sepolia', '-5', 6, '1.5', { network: 'new-net', name: 'New Network', chainId: 5 }), gone = { ...unread('sepolia', 6), network: 'other-net', name: 'Other Network', chainId: 6 };
  const { view } = open('InvestorWallet', { wallet: loaded(walletOf('5500000', [odd, gone], false)) });
  assert.deepEqual(cards(view), [['New Network', 'Live', '—', '—'], ['Other Network', 'Unavailable', '—', '—']]);
  assert.ok(view.getByText('reID could not read this network right now. This balance is not included in the total.'));
});

test('the address is shown short, and copying always gives the whole one', async () => {
  const copied = [];
  Object.defineProperty(dom.window.navigator, 'clipboard', { configurable: true, value: { writeText: async text => { copied.push(text); } } });
  // BNB Smart Chain and Ethereum usually share one address. Here every network has its own, so none can stand for another unnoticed.
  const own = [['bsc-testnet', 'BNB Smart Chain', address], ['sepolia', 'Ethereum', `0x${'2'.repeat(36)}9876`], ['tron-nile', 'TRON', tron]];
  const { view, said: messages } = open('InvestorWallet', { wallet: loaded(walletOf('0', own.map(([key, , whole]) => network(key, '0', 6, '0', { address: whole })))) });
  assert.deepEqual(view.getAllByRole('article').map(card => facts(card).Address), ['0x111111…11abcd', '0x222222…229876', 'TSynthet…y12345']);
  for (const [, name, whole] of own) {
    assert.ok(!view.container.innerHTML.includes(whole));
    const card = view.getByRole('article', { name });
    fireEvent.click(within(card).getByRole('button', { name: 'Copy address' }));
    await waitFor(() => assert.equal(within(card).getByRole('button').textContent, 'Copied ✓'));
    assert.equal(copied.pop(), whole);
    assert.deepEqual(messages.pop(), ['Address copied to clipboard.', 'success']);
    // Selected and copied by hand, as the message below asks for.
    const given = {};
    assert.equal(fireEvent.copy(card.querySelector('code'), { clipboardData: { setData: (type, text) => { given[type] = text; } } }), false, 'the short form is not copied');
    assert.deepEqual(given, { 'text/plain': whole });
  }
  Object.defineProperty(dom.window.navigator, 'clipboard', { configurable: true, value: { writeText: async () => { throw new Error('denied'); } } });
  fireEvent.click(within(view.getByRole('article', { name: 'Ethereum' })).getByRole('button'));
  await waitFor(() => assert.deepEqual(messages.at(-1), ['Clipboard access is unavailable. Select and copy the address shown.', undefined]));
});

// ---------- Wallet: the shares ----------
test('Your shares lists every project and network with its shares and leads to the project', () => {
  const second = holding('p2', 'Second Project', [chain('sepolia', '120'), chain('tron-nile', '100'), chain('bsc-testnet', null), chain('new-net', '123456789012345678')], { unitsPerBlock: 100 });
  const { view } = open('InvestorWallet', { portfolio: loaded(portfolioOf(...portfolio.items, second)) }), shares = section(view, 'Your shares');
  assert.ok(within(shares).getByText('Shares you hold in each project, by network'));
  assert.deepEqual(links(shares), [
    ['Synthetic Project BNB Smart Chain 2 shares', '/invest/products/p1'], ['Synthetic Project TRON 1 share', '/invest/products/p1'],
    ['Second Project Ethereum 1.2 shares', '/invest/products/p2'], ['Second Project TRON 1 share', '/invest/products/p2'],
    ['Second Project BNB Smart Chain —', '/invest/products/p2'], ['Second Project new-net 1,234,567,890,123,456.78 shares', '/invest/products/p2'],
  ]);
  assert.equal(within(shares).getAllByRole('listitem').length, 6);
  assert.equal(within(shares).getAllByLabelText('Unavailable').length, 1);
});

test('shares are counted in the unit of their own network, because the contracts of one project can differ', () => {
  // An older contract counts whole shares, a newer one hundredths of a share. The project itself counts in the finer unit.
  const mixed = holding('p1', 'Mixed Project', [{ ...chain('bsc-testnet', '2'), unitsPerBlock: 1 }, { ...chain('tron-nile', '150'), unitsPerBlock: 100 }], { totalShares: '350', unitsPerBlock: 100 });
  const { view } = open('InvestorWallet', { portfolio: loaded(portfolioOf(mixed)) });
  assert.deepEqual(links(section(view, 'Your shares')).map(([words]) => words), ['Mixed Project BNB Smart Chain 2 shares', 'Mixed Project TRON 1.5 shares']);
});

test('without shares the page says so and leads to the projects, but only once that is known', () => {
  const { view, answer } = open('InvestorWallet', { portfolio: loaded(portfolioOf()) }), nothing = 'You don’t hold any shares yet.';
  assert.ok(within(section(view, 'Your shares')).getByText(nothing));
  assert.deepEqual(links(section(view, 'Your shares')), [['Explore projects', '/invest/explore']]);
  for (const state of [loading, failed(), loaded(portfolioOf(), { error: new Error('A later read failed') })]) { answer({ portfolio: state }); assert.ok(!view.queryByText(nothing)); }
});

// ---------- Wallet: while it loads, and when it fails ----------
test('while balances and shares load each part says so, and no amount is shown (Q14)', () => {
  const { view, answer } = open('InvestorWallet', { wallet: loading, portfolio: loading });
  assert.deepEqual([said(view, 'status'), said(view, 'alert'), total(view)], [['Loading your balances…', 'Loading your shares…'], [], '—']);
  assert.ok(!view.queryByText(/verified data/));
  assert.deepEqual([...view.container.querySelectorAll('.iv-net')].map(place => place.textContent), ['BNB Smart Chain', 'Ethereum', 'TRON'], 'the cards keep their places');
  assert.deepEqual(cards(view), []);
  assert.doesNotMatch(view.container.textContent, /\d/);
  answer({ wallet: loaded(wallet) });
  assert.deepEqual([said(view, 'status'), total(view), cards(view).length], [['Loading your shares…'], '5.50 USDT', 3]);
});

test('when balances and shares both fail there is one message, and its Retry asks for both (Q14)', () => {
  const balances = counted(failed('fetch failed', { transient: true })), shares = counted(failed('fetch failed', { transient: true }));
  const { view, answer } = open('InvestorWallet', { wallet: balances, portfolio: shares });
  assert.deepEqual(said(view, 'alert'), [`${FAILED}Retry`]);
  assert.ok(within(section(view, 'Your shares')).getByText('This information is unavailable right now.'));
  assert.deepEqual([total(view), cards(view), view.container.querySelectorAll('.iv-net').length], ['—', [], 0]);
  fireEvent.click(view.getByRole('button', { name: 'Retry' }));
  assert.deepEqual([balances.retries, shares.retries], [1, 1]);
  // Asking again: the message makes way, and no empty cards flash up in case it fails again.
  answer({ wallet: { ...balances, isLoading: true }, portfolio: { ...shares, isLoading: true } });
  assert.deepEqual([said(view, 'status'), said(view, 'alert'), view.container.querySelectorAll('.iv-net').length], [['Loading your balances…', 'Loading your shares…'], [], 0]);
  answer({ wallet: loaded(wallet), portfolio: loaded(portfolio) });
  assert.deepEqual([said(view, 'status'), said(view, 'alert'), total(view), cards(view).length], [[], [], '5.50 USDT', 3]);
});

test('when only one of them fails the other stays, and the message stands where the gap is', () => {
  const lost = open('InvestorWallet', { wallet: failed('Reading balances is paused.') });
  assert.deepEqual(said(lost.view, 'alert'), ['Reading balances is paused.Retry']);
  assert.ok(section(lost.view, 'USDT across all networks').contains(lost.view.getByRole('alert')));
  assert.equal(total(lost.view), '—');
  assert.ok(!lost.view.queryByRole('heading', { name: 'Balances by network' }));
  assert.equal(links(section(lost.view, 'Your shares')).length, 2);
  assert.ok(lost.view.getByRole('link', { name: 'Claim 1.50 USDT' }));
  cleanup();
  const shares = counted(failed('Reading shares is paused.')), { view } = open('InvestorWallet', { portfolio: shares });
  assert.deepEqual(said(view, 'alert'), ['Reading shares is paused.Retry']);
  assert.ok(section(view, 'Your shares').contains(view.getByRole('alert')));
  assert.deepEqual([total(view), cards(view).length], ['5.50 USDT', 3]);
  fireEvent.click(view.getByRole('button', { name: 'Retry' }));
  assert.equal(shares.retries, 1);
});

test('balances from before a failed read are not shown as current', () => {
  const { view } = open('InvestorWallet', { wallet: loaded(wallet, { error: new Error('A later read failed') }), portfolio: loaded(portfolio, { error: new Error('A later read failed') }) });
  assert.deepEqual([total(view), cards(view), links(section(view, 'Your shares'))], ['—', [], []]);
  assert.equal(view.getAllByRole('alert').length, 1);
});

test('an expired session offers to connect again', () => {
  const { view } = open('InvestorWallet', { wallet: failed('Your session has ended.', { status: 401 }), portfolio: failed('Your session has ended.', { status: 401 }) });
  assert.equal(view.getByRole('link', { name: 'Reconnect with reID' }).getAttribute('href'), '/api/auth/reid/start');
});

test('while the platform is not available nothing is invented', () => {
  for (const name of ['InvestorWallet', 'InvestorWithdraw']) {
    const { view } = open(name, { live: false });
    assert.ok(view.getAllByText('This information is unavailable right now.').length);
    assert.deepEqual([cards(view), view.container.querySelectorAll('.iv-net').length, said(view, 'alert'), said(view, 'status')], [[], 0, [], []]);
    assert.doesNotMatch(view.container.textContent, /\d/);
    cleanup();
  }
});

// ---------- Withdraw ----------
test('Withdraw explains the three steps, opens reID, and offers resale (Q18)', () => {
  const { view, asked } = open('InvestorWithdraw');
  assert.deepEqual(headings(view), ['H1 Withdraw', 'H2 Send from the reID app', 'H2 Balances you can send from reID', 'H3 BNB Smart Chain', 'H3 Ethereum', 'H3 TRON']);
  assert.ok(view.getByText('Send funds from your reID wallet'));
  assert.deepEqual([...view.container.querySelectorAll('ol li')].map(li => li.textContent), ['Open reID and pick the network.', 'Enter the address and amount. Keep a little fee coin (TRX / BNB / ETH) for the network fee.', 'Approve in reID, then check the transfer with Explorer below.']);
  const go = view.getByRole('link', { name: 'Open reID' });
  assert.deepEqual([go.getAttribute('href'), go.target, go.rel], [reid, '_blank', 'noopener noreferrer']);
  assert.equal(view.getByRole('link', { name: 'Resale marketplace' }).getAttribute('href'), '/invest/marketplace');
  assert.equal(view.getByText(/Want to sell shares instead\?/).textContent, 'Want to sell shares instead? Resale marketplace (coming soon)');
  assert.ok(view.container.querySelector('.iv-cover svg').closest('[aria-hidden="true"]'), 'the drawing is only a drawing');
  assert.deepEqual([...asked], [['multichain/wallet', 30000]]);
});

test('each balance on Withdraw is sent from reID, and none leads to Deposit (Q18)', () => {
  const { view } = open('InvestorWithdraw');
  assert.deepEqual(cards(view), [['BNB Smart Chain', 'Live', '2 USDT', '0.042 BNB'], ['Ethereum', 'Live', '0 USDT', '0 ETH'], ['TRON', 'Live', '3.50 USDT', '184.2 TRX']]);
  const send = view.getAllByRole('link', { name: 'Send in reID ↗' });
  assert.deepEqual(send.map(a => [a.getAttribute('href'), a.target, a.rel]), Array(3).fill([reid, '_blank', 'noopener noreferrer']));
  assert.equal(view.getAllByRole('link', { name: 'Explorer ↗' }).length, 3);
  assert.equal(view.getAllByRole('button', { name: 'Copy address' }).length, 3);
  assert.ok(!view.queryByRole('link', { name: 'Deposit' }));
  assert.ok(!view.container.innerHTML.includes(address) && !view.container.innerHTML.includes(tron));
});

test('Withdraw says which network could not be read, and speaks of no total because it shows none', () => {
  const { view } = open('InvestorWithdraw', { wallet: loaded(partial) }), card = view.getByRole('article', { name: 'Ethereum' });
  assert.deepEqual(cards(view)[1], ['Ethereum', 'Unavailable', '—', '—']);
  assert.equal(card.querySelector('.iv-net__why').textContent, 'reID could not read this network right now.');
  assert.doesNotMatch(view.container.textContent, /the total|5\.50/);
});

test('Withdraw keeps its steps while the balances load or fail, and Retry asks for them again (Q14)', () => {
  const lost = counted(failed('fetch failed', { transient: true })), { view, answer } = open('InvestorWithdraw', { wallet: loading });
  const steps = () => view.container.querySelectorAll('ol li').length + view.getAllByRole('link', { name: 'Open reID' }).length;
  assert.deepEqual([said(view, 'status'), said(view, 'alert'), steps(), cards(view), view.container.querySelectorAll('.iv-net').length], [['Loading your balances…'], [], 4, [], 3]);
  answer({ wallet: lost });
  assert.deepEqual([said(view, 'status'), said(view, 'alert'), steps(), view.container.querySelectorAll('.iv-net').length], [[], [`${FAILED}Retry`], 4, 0]);
  fireEvent.click(view.getByRole('button', { name: 'Retry' }));
  assert.equal(lost.retries, 1);
  answer({ wallet: { ...lost, isLoading: true } });
  assert.deepEqual([said(view, 'status'), said(view, 'alert'), view.container.querySelectorAll('.iv-net').length], [['Loading your balances…'], [], 0]);
  answer({ wallet: loaded(wallet) });
  assert.deepEqual([said(view, 'status'), said(view, 'alert'), cards(view).length], [[], [], 3]);
});

// ---------- Marketplace ----------
test('the resale marketplace is announced as coming soon, with two ways on and no promise of a date', () => {
  const { view, asked } = open('InvestorMarketplace'), main = view.getByRole('main');
  assert.deepEqual(headings(view), ['H1 Resale marketplace']);
  assert.ok(view.getByText('Buy and sell shares with other investors'));
  assert.ok(view.getByText('Coming soon'));
  assert.ok(view.getByText('Reselling shares on BNB Smart Chain, Ethereum and TRON is coming soon. Until then, your shares stay in your reID wallet and still earn from new deposits.'));
  assert.deepEqual(links(main), [['My earnings', '/invest/earnings'], ['Explore projects', '/invest/explore']]);
  assert.deepEqual([asked.size, said(view, 'alert'), view.queryAllByRole('button').length], [0, [], 0]);
  assert.doesNotMatch(main.textContent, /\d/);
});

// ---------- What the files promise ----------
const read = file => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');

test('the three pages check the session on every visit', () => {
  for (const [page, name] of [['wallet', 'InvestorWallet'], ['withdraw', 'InvestorWithdraw'], ['marketplace', 'InvestorMarketplace']]) {
    const text = read(`src/app/invest/(authenticated)/${page}/page.tsx`);
    assert.match(text, new RegExp(`import \\{ ${name} \\} from "@/components/invest/Wallet";`));
    assert.match(text, /^export const instant = false;$/m);
  }
});

test('everything on these pages is big enough to read and to tap (L5, L6)', () => {
  const css = read('src/styles/invest/wallet.css'), size = (n, unit) => (unit === 'rem' ? n * 16 : Number(n));
  const sizes = [...css.matchAll(/font(?:-size)?: (?:[0-9]{3} )?(?:(?:min|clamp)\()?([0-9.]+)(px|rem)/g)].map(([, n, unit]) => size(n, unit));
  assert.ok(sizes.length > 20 && sizes.every(px => px >= 12), String(sizes));
  for (const selector of ['.iv-tile', '.iv-net__go > *', '.iv-own a']) {
    const heights = css.split('\n').filter(line => line.trim().startsWith(`${selector} {`)).flatMap(line => [...line.matchAll(/min-height: ([0-9.]+)(px|rem)/g)].map(([, n, unit]) => size(n, unit)));
    assert.ok(heights.length && heights.every(px => px >= 44), `${selector}: ${heights}`);
  }
});
