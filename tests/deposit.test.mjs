// Deposit: what to add, which test network, and the address to send to.
// Approved items kept from the old screen: Q1, Q2, Q7, Q16, L5.
import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import React from 'react';
import { clientRenderer } from './client-renderer.mjs';

const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'https://investor.example.invalid/invest/deposit' });
for (const [key, value] of Object.entries({ window: dom.window, self: dom.window, document: dom.window.document, navigator: dom.window.navigator, HTMLElement: dom.window.HTMLElement })) Object.defineProperty(globalThis, key, { value, configurable: true });
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const { act, cleanup, fireEvent, render } = await import('@testing-library/react');
afterEach(() => { cleanup(); delete dom.window.navigator.clipboard; delete dom.window.HTMLElement.prototype.scrollIntoView; });

// ---------- What the platform answers ----------
const evm = '0x1a2B3c4D5e6F7a8B9c0D1e2F3a4B5c6D7e8F9a0B', tron = 'TSyntheticAddressForTestsOnly12345';
const loaded = (data, extra = {}) => ({ data, error: undefined, isLoading: false, mutate: async () => {}, ...extra });
const loading = loaded(undefined, { isLoading: true });
/** The platform does not answer for a moment. */
const failure = Object.assign(new Error('Synthetic failure.'), { status: 503, transient: true });
/** An answer that counts how often it is asked for again. */
const counted = answer => { const it = { ...answer, retries: 0, mutate: async () => { it.retries++; } }; return it; };

const NETWORKS = { 'bsc-testnet': [97, 'BNB', 18, 18], sepolia: [11155111, 'ETH', 18, 6], 'tron-nile': [3448148188, 'TRX', 6, 6] };
/** One network. An amount of null means that the network could not be read. */
const network = (key, usdt, coin) => {
  const [chainId, symbol, decimals, usdtDecimals] = NETWORKS[key];
  return { chainId, network: key, name: key, address: key === 'tron-nile' ? tron : evm, explorerUrl: `https://explorer.example/${key}`, status: usdt === null ? 'unavailable' : 'ok', native: { symbol, decimals, balanceAtomic: coin }, usdt: { address: '0xusdt', decimals: usdtDecimals, balanceAtomic: usdt } };
};
const walletOf = (...networks) => ({ wallet: evm, tronWallet: tron, readAt: '2026-12-07T00:00:00Z', usdtTotalAtomic: '5500000', usdtTotalDecimals: 6, complete: networks.every(n => n.status === 'ok'), networks, comingSoon: [] });
/** 2 USDT and 1 BNB, nothing on Ethereum, 3.5 USDT and 5 TRX. Tests replace the amounts they are about. */
const wallet = ({ bnb = ['2000000000000000000', '1000000000000000000'], eth = ['0', '0'], trx = ['3500000', '5000000'] } = {}) => walletOf(network('bsc-testnet', ...bnb), network('sepolia', ...eth), network('tron-nile', ...trx));

const link = ({ href, children, ...rest }) => { delete rest.prefetch; return React.createElement('a', { href, ...rest }, children); };
const picture = text => `data:image/png;base64,${Buffer.from(text).toString('base64')}`;
/** What the platform, the router and the maker of the codes answer in the test that runs now, and what they were asked. */
let now;
// The page with its real steps, drawings and states.
const { InvestorDeposit } = clientRenderer({
  './PlatformProvider': { usePlatform: () => ({ live: now.live, approvalOrigin: 'https://app.reidentity.example' }), useResource: (path, every) => { now.asked.push([path, every]); return now.live ? now.wallet : loaded(undefined); } },
  '../ActionFeedback': { useActionFeedback: () => ({ notify: (message, options) => now.said.push([message, options?.kind]) }) },
  'next/navigation': { useSearchParams: () => new URLSearchParams(now.search) },
  'next/link': link,
  qrcode: { toDataURL: (text, options) => { now.codes.push([text, options]); return now.code(text); } },
}).load('src/components/invest/Deposit.tsx');
async function open(search = '', { wallet: answer = loaded(wallet()), live = true, code = async text => picture(text), pages = 1 } = {}) {
  dom.window.history.replaceState(null, '', `/invest/deposit${search}`);
  now = { search, wallet: answer, live, code, asked: [], said: [], codes: [] };
  const page = () => React.createElement(React.Fragment, null, ...Array.from({ length: pages }, () => React.createElement(InvestorDeposit)));
  let view;
  await act(async () => { view = render(page()); });
  /** The page again after the link or the platform's answer has changed. */
  const show = next => act(async () => { Object.assign(now, next); view.rerender(page()); });
  return { view, show, asked: now.asked, said: now.said, codes: now.codes, answer: next => show({ wallet: loaded(next) }) };
}
const press = element => act(async () => { fireEvent.click(element); });
const radio = (view, name) => view.getByRole('radio', { name });
const heading = view => view.container.querySelector('[data-step="3"]');
const step = (view, n) => view.container.querySelector(`[data-step="${n}"]`).parentElement;
const shown = view => view.container.querySelector('[data-deposit-wallet]')?.textContent ?? null;
const image = view => { const found = view.queryByRole('img', { name: /^QR code/ }); return found && { src: found.src, alt: found.alt }; };
const status = view => view.container.querySelector('.iv-dep__live [role="status"]').textContent;
const alerts = view => view.queryAllByRole('alert').map(e => e.textContent);
const rows = view => [...step(view, 2).querySelectorAll('label')].map(label => label.textContent.replace(/\s+/g, ' '));
const money = view => [...view.getByRole('heading', { name: 'Your money' }).closest('section').querySelectorAll('li')].map(row => [...row.children].map(cell => cell.textContent));
const chosen = view => [heading(view).textContent, radio(view, /^Fee coin/).checked];
/** Something the page must not show. Comparing an element with null would print the whole document when it fails. */
const absent = (found, why) => assert.ok(!found, why ?? found?.textContent);
const FAILED = 'We couldn’t load this right now. Your money stays in your reID wallet.';
const WAITING = 'We’ll show it here when it arrives.';
const UNKNOWN = 'Your address for this network isn’t available right now.';
const TRON = 'Send USDT (TRC-20) to your address on TRON Nile (testnet)';
const BNB = 'Send USDT (BEP-20) to your address on BNB Smart Chain testnet';
const ETHEREUM = 'Send USDT (ERC-20) to your address on Ethereum Sepolia (testnet)';

// ---------- The three steps ----------
test('Deposit asks what and which test network, then names both next to the address', async () => {
  const { view, asked } = await open();
  assert.deepEqual(view.getAllByRole('heading').map(h => `${h.tagName} ${h.textContent}`), ['H1 Deposit', 'H2 What are you adding?', 'H2 Which test network are you sending on?', `H2 ${TRON}`, 'H2 Your money']);
  assert.ok(view.getByText('Deposit USDT to your reID wallet to buy shares'));
  assert.ok(view.getByText('Test network · BNB · Ethereum · TRON'));
  assert.ok(asked.length && asked.every(([path, every]) => path === 'multichain/wallet' && every === 30000), 'the balances are read again every half minute');
  assert.equal(shown(view), tron);
  assert.equal(status(view), WAITING);
  assert.ok(view.getByText('You have 3.50 USDT and 5 TRX on TRON. This updates every 30 seconds.'));
  assert.deepEqual(alerts(view), []);
});

test('every option is named as a test network, and real funds from an exchange are ruled out (Q1)', async () => {
  const { view } = await open('?network=tron-nile');
  for (const name of ['BNB Smart Chain testnet', 'Ethereum Sepolia (testnet)', 'TRON Nile (testnet)']) assert.ok(rows(view).some(row => row.startsWith(`${name} `)), name);
  assert.equal(view.getAllByText('Test network: send test USDT only').length, 3);
  assert.doesNotMatch(view.container.textContent, /exchange or app send on|supported by most exchanges|Lowest fees/);
  assert.ok(view.getByText('Send on TRON Nile (testnet) only. Money sent on another network can be lost. Real funds sent from an exchange will not arrive here.'));
  await press(radio(view, /^Fee coin/));
  assert.deepEqual(view.getAllByText(/^Test network: send test/).map(e => e.textContent), ['TRX', 'BNB', 'ETH'].map(coin => `Test network: send test ${coin} only`));
});

test('the networks come in one order, each with what to send and what is already there; INFRA cannot be chosen yet', async () => {
  const { view } = await open();
  assert.deepEqual(rows(view), [
    'TRON Nile (testnet) USDT (TRC-20) You have 3.50 USDT Test network: send test USDT only',
    'BNB Smart Chain testnet USDT (BEP-20) You have 2 USDT Test network: send test USDT only',
    'Ethereum Sepolia (testnet) USDT (ERC-20) You have 0 USDT Test network: send test USDT only',
    'INFRA reAED and USDT Coming soon',
  ]);
  assert.equal(radio(view, /^INFRA/).disabled, true);
  await press(radio(view, /^INFRA/));
  assert.deepEqual([radio(view, /^INFRA/).checked, heading(view).textContent], [false, TRON]);
  await press(radio(view, /^Fee coin/));
  assert.deepEqual(rows(view).slice(0, 3), [
    'TRON Nile (testnet) TRX You have 5 TRX Test network: send test TRX only',
    'BNB Smart Chain testnet BNB You have 1 BNB Test network: send test BNB only',
    'Ethereum Sepolia (testnet) ETH You have 0 ETH Test network: send test ETH only',
  ]);
  assert.ok(view.getByText('A small amount pays the network fee for each purchase.'));
  await press(radio(view, 'USDT'));
  assert.ok(view.getByText('Digital dollars. You buy shares with these.'));
});

test('a link chooses the network and the coin; without a usable one the page starts with USDT on TRON', async () => {
  for (const [search, expected, fee] of [
    ['?network=tron-nile', TRON, false], ['?network=bsc-testnet', BNB, false], ['?network=sepolia', ETHEREUM, false],
    ['?network=sepolia&asset=fee', 'Send ETH to your address on Ethereum Sepolia (testnet)', true], ['?asset=fee', 'Send TRX to your address on TRON Nile (testnet)', true],
    ['', TRON, false], ['?network=infra', TRON, false], ['?network=mainnet&asset=usdt', TRON, false],
  ]) {
    const { view } = await open(search);
    assert.deepEqual(chosen(view), [expected, fee], search);
    assert.equal([...step(view, 2).querySelectorAll('input')].filter(input => input.checked).length, 1);
    cleanup();
  }
});

test('a choice changes the name, the address, the code and the warning together, and is announced once', async () => {
  const { view } = await open('?network=tron-nile');
  assert.deepEqual([heading(view).getAttribute('aria-live'), heading(view).getAttribute('aria-atomic')], ['polite', 'true']);
  for (const [name, title, address, short, place] of [[/^BNB Smart Chain/, BNB, evm, 'BNB Smart Chain', 'BNB Smart Chain testnet'], [/^Ethereum/, ETHEREUM, evm, 'Ethereum', 'Ethereum Sepolia (testnet)'], [/^TRON/, TRON, tron, 'TRON', 'TRON Nile (testnet)']]) {
    await press(radio(view, name));
    assert.deepEqual([heading(view).textContent, shown(view), radio(view, name).checked], [title, address, true]);
    assert.deepEqual([image(view).alt, image(view).src], [`QR code for your ${short} address`, picture(address)]);
    assert.ok(view.getByText(new RegExp(`^Send on ${place.replace(/[()]/g, '\\$&')} only\\.`)));
    assert.ok(view.getByText(new RegExp(`on ${short}\\. This updates every 30 seconds\\.$`)));
  }
  await press(radio(view, /^Fee coin/));
  assert.equal(heading(view).textContent, 'Send TRX to your address on TRON Nile (testnet)');
  assert.equal(shown(view), tron, 'the same address takes both');
});

test('a choice is kept in the address bar without a new entry in the history', async () => {
  const { view, show } = await open('?network=sepolia'), entries = dom.window.history.length;
  await press(radio(view, /^BNB Smart Chain/));
  assert.equal(dom.window.location.pathname + dom.window.location.search, '/invest/deposit?network=bsc-testnet');
  await press(radio(view, /^Fee coin/));
  assert.equal(dom.window.location.search, '?network=bsc-testnet&asset=fee');
  await show({ search: dom.window.location.search });
  assert.deepEqual(chosen(view), ['Send BNB to your address on BNB Smart Chain testnet', true], 'the router reports the new address a moment later');
  await press(radio(view, 'USDT'));
  assert.deepEqual([dom.window.location.search, dom.window.history.length, heading(view).textContent], ['?network=bsc-testnet', entries, BNB]);
});

test('a new link wins over what was chosen here before, because the page stays alive in the background', async () => {
  const { view, show } = await open('?network=sepolia');
  await press(radio(view, /^TRON/));
  await press(radio(view, /^Fee coin/));
  assert.deepEqual(chosen(view), ['Send TRX to your address on TRON Nile (testnet)', true]);
  await show({ search: '?network=bsc-testnet' });
  assert.deepEqual(chosen(view), [BNB, false]);
  await show({ search: '?network=sepolia&asset=fee' });
  assert.deepEqual(chosen(view), ['Send ETH to your address on Ethereum Sepolia (testnet)', true]);
});

// ---------- The address ----------
test('the address is complete, set in groups of four, and copied whole by the button and by hand', async () => {
  const copied = [];
  Object.defineProperty(dom.window.navigator, 'clipboard', { configurable: true, value: { writeText: async text => { copied.push(text); } } });
  // BNB Smart Chain and Ethereum usually share one address. Here every network has its own, so none can stand for another unnoticed.
  const own = { 'bsc-testnet': evm, sepolia: `0x${'9'.repeat(36)}E1d0`, 'tron-nile': tron };
  const answer = loaded(walletOf(...Object.keys(own).map(key => ({ ...network(key, '0', '0'), address: own[key] }))));
  for (const [key, address] of Object.entries(own)) {
    const { view, said } = await open(`?network=${key}`, { wallet: answer }), code = view.container.querySelector('[data-deposit-wallet]');
    assert.equal(code.textContent, address, 'the text has no spaces');
    assert.equal(image(view).src, picture(address), 'the code holds the same address');
    assert.deepEqual([...code.querySelectorAll('span')].map(group => group.textContent), address.match(/.{1,4}/g));
    const button = view.getByRole('button', { name: 'Copy address' });
    await press(button);
    assert.deepEqual([copied.at(-1), button.textContent, said], [address, 'Copied ✓', [['Address copied to clipboard.', 'success']]]);
    const given = {};
    assert.equal(fireEvent.copy(code, { clipboardData: { setData: (type, text) => { given[type] = text; } } }), false);
    assert.deepEqual(given, { 'text/plain': address });
    cleanup();
  }
});

test('the QR code is made in the browser from the address that is shown, and never shows another network’s', async () => {
  const making = [];
  const { view, codes } = await open('', { code: text => new Promise(resolve => making.push(() => resolve(picture(text)))) });
  assert.deepEqual([image(view), view.getByText('Preparing QR code…').getAttribute('role')], [null, 'status']);
  await act(async () => making[0]());
  assert.equal(image(view).src, picture(tron));
  await press(radio(view, /^Ethereum/));
  assert.deepEqual([image(view), shown(view)], [null, evm], 'no code at all until the new one is ready');
  await press(radio(view, /^TRON/));
  await act(async () => making[1]());
  assert.equal(image(view).src, picture(tron), 'a code that comes too late is not used');
  await press(radio(view, /^BNB Smart Chain/));
  await act(async () => making.at(-1)());
  assert.deepEqual([image(view).src, image(view).alt], [picture(evm), 'QR code for your BNB Smart Chain address']);
  assert.ok(codes.every(([text]) => text === tron || text === evm));
  assert.deepEqual({ ...codes[0][1] }, { scale: 10, margin: 2, errorCorrectionLevel: 'M' });
});

test('when the code cannot be made the page says so, and the address can still be copied', async () => {
  const { view } = await open('', { code: async () => { throw new Error('No code.'); } });
  assert.ok(view.getByText('The QR code could not be made. Copy the address instead.'));
  assert.deepEqual([image(view), shown(view)], [null, tron]);
  absent(view.queryByText('Preparing QR code…'));
  assert.ok(view.getByRole('button', { name: 'Copy address' }));
});

test('while the address is loading nothing can be copied or scanned', async () => {
  const { view, codes, answer } = await open('?network=sepolia', { wallet: loading });
  assert.equal(heading(view).textContent, ETHEREUM);
  assert.deepEqual(view.getAllByRole('status').map(e => e.textContent), ['Loading your address…', 'Loading your balances…']);
  assert.deepEqual([shown(view), image(view), codes.length], [null, null, 0]);
  absent(view.queryByRole('button', { name: 'Copy address' }));
  absent(view.queryByText(UNKNOWN));
  assert.doesNotMatch(view.container.textContent, /You have|—|\b0 /);
  await answer(wallet());
  assert.deepEqual([shown(view), image(view).src, status(view)], [evm, picture(evm), WAITING]);
});

test('an address that is not known is explained and can be asked for again; no code, no warning, no waiting', async () => {
  const failed = counted(loaded(undefined, { error: failure }));
  const { view, answer } = await open('?network=sepolia', { wallet: failed });
  assert.ok(view.getByText(UNKNOWN));
  assert.deepEqual([shown(view), image(view)], [null, null]);
  absent(view.queryByRole('button', { name: 'Copy address' }));
  for (const words of [WAITING, /^Send on/]) absent(view.queryByText(words));
  assert.deepEqual(alerts(view), [`${FAILED}Retry`], 'one message for the whole page');
  assert.ok(view.getByText('This information is unavailable right now.'));
  await press(view.getByRole('button', { name: 'Retry' }));
  assert.equal(failed.retries, 1);
  await answer(wallet());
  assert.deepEqual([shown(view), alerts(view)], [evm, []]);
  absent(view.queryByText(UNKNOWN));
});

test('a network that is missing from the answer has no address here, and the others keep theirs', async () => {
  const answer = counted(loaded(walletOf(network('bsc-testnet', '0', '0'), network('tron-nile', '0', '0'))));
  const { view } = await open('?network=sepolia', { wallet: answer });
  assert.ok(view.getByText(UNKNOWN));
  assert.deepEqual([shown(view), image(view), alerts(view)], [null, null, []]);
  await press(view.getByRole('button', { name: 'Retry' }));
  assert.equal(answer.retries, 1);
  await press(radio(view, /^TRON/));
  assert.equal(shown(view), tron);
  absent(view.queryByText(UNKNOWN));
});

test('without the platform there is no address and nothing to retry', async () => {
  const { view } = await open('', { live: false });
  assert.ok(view.getByText(UNKNOWN));
  assert.ok(view.getByText('This information is unavailable right now.'));
  assert.deepEqual([shown(view), image(view), view.queryAllByRole('button').length], [null, null, 0]);
});

test('a failed refresh leaves the address and its code in place, and the balances become unknown', async () => {
  const { view, show } = await open('?network=bsc-testnet');
  const failed = counted(loaded(wallet(), { error: failure }));
  await show({ wallet: failed });
  assert.deepEqual([shown(view), image(view).src], [evm, picture(evm)]);
  assert.deepEqual([alerts(view), status(view)], [[`${FAILED}Retry`], '']);
  assert.doesNotMatch(view.container.textContent, /You have/);
  assert.deepEqual(money(view), []);
  await press(view.getByRole('button', { name: 'Retry' }));
  assert.equal(failed.retries, 1);
  await show({ wallet: loaded(wallet()) });
  assert.deepEqual([alerts(view), status(view)], [[], WAITING]);
});

// ---------- The fee coin ----------
test('a fee coin comes with a configured amount for its network (Q7)', async () => {
  const { view } = await open('?network=tron-nile&asset=fee');
  assert.ok(view.getByText('Send about 100 TRX. That usually covers about 3 purchases; fees vary.'));
  await press(radio(view, /^BNB Smart Chain/));
  assert.ok(view.getByText('Send about 0.01 BNB. That usually covers about 10 purchases; fees vary.'));
  await press(radio(view, /^Ethereum/));
  assert.ok(view.getByText('Send about 0.05 ETH. That usually covers about 5 purchases; fees vary.'));
  await press(radio(view, 'USDT'));
  absent(view.queryByText(/That usually covers/));
});

test('USDT on a network without its fee coin says so and leads there, with the changed step in view and in focus', async () => {
  const seen = [];
  dom.window.HTMLElement.prototype.scrollIntoView = function scrollIntoView(options) { seen.push([this.dataset.step, { ...options }]); };
  const { view } = await open('?network=sepolia');
  assert.equal(view.getByText(/You’ll also need a little ETH/).textContent, 'You’ll also need a little ETH for the network fee (send about 0.05 ETH). Add ETH');
  await press(view.getByRole('button', { name: 'Add ETH' }));
  assert.deepEqual(chosen(view), ['Send ETH to your address on Ethereum Sepolia (testnet)', true]);
  assert.equal(dom.window.location.search, '?network=sepolia&asset=fee');
  assert.ok(dom.window.document.activeElement === heading(view), 'the step that changed has the focus');
  assert.deepEqual(seen, [['3', { block: 'nearest' }]]);
  absent(view.queryByRole('button', { name: 'Add ETH' }));
  absent(view.queryByText(/You’ll also need/));
});

test('nothing is said about a fee coin that is there, or that is not known', async () => {
  for (const [search, answer] of [['?network=tron-nile', wallet()], ['?network=sepolia', wallet({ eth: [null, null] })]]) {
    const { view } = await open(search, { wallet: loaded(answer) });
    absent(view.queryByText(/You’ll also need/), search);
    cleanup();
  }
});

// ---------- Money that arrives ----------
test('an arrival is counted from the balance seen when the page opened, with a next step (Q16)', async () => {
  const { view, answer } = await open('?network=tron-nile');
  assert.equal(status(view), WAITING);
  absent(view.queryByRole('link', { name: 'Buy shares' }));
  await answer(wallet({ trx: ['13500000', '5000000'] }));
  assert.equal(status(view), 'Received +10 USDT on TRON. Next: choose a projectBuy shares');
  assert.equal(view.getByRole('link', { name: 'Buy shares' }).getAttribute('href'), '/invest/explore');
  absent(view.queryByText(WAITING));
  assert.ok(view.getByText('You have 13.50 USDT and 5 TRX on TRON. This updates every 30 seconds.'));
  await answer(wallet({ trx: ['15000000', '5500000'] }));
  assert.match(status(view), /^Received \+11\.50 USDT on TRON and \+0\.5 TRX on TRON\./, 'a second deposit is added to the first');
});

test('an arrival on any network is shown, whatever is chosen, and small amounts keep every digit', async () => {
  const { view, answer } = await open('?network=sepolia');
  await answer(wallet({ bnb: ['2000000000000000000', '1000000000000000001'], trx: ['13500000', '5000000'] }));
  assert.match(status(view), /^Received \+0\.000000000000000001 BNB on BNB Smart Chain and \+10 USDT on TRON\. Next: choose a project/);
  await press(radio(view, /^TRON/));
  assert.match(status(view), /\+10 USDT on TRON\./, 'choosing a network does not start the count again');
});

test('money that was spent is not an arrival, and what is left of a deposit is not a smaller one', async () => {
  const { view, answer } = await open('?network=tron-nile'), tokens = usdt => wallet({ trx: [usdt, '5000000'] });
  await answer(tokens('13500000'));
  assert.match(status(view), /^Received \+10 USDT on TRON\./);
  await answer(tokens('8500000'));
  assert.equal(status(view), WAITING, '5 of the 10 USDT bought shares');
  await answer(tokens('18500000'));
  assert.match(status(view), /^Received \+10 USDT on TRON\./, 'the next deposit is shown in full');
});

test('a balance that could not be read before is not an arrival', async () => {
  const { view, answer } = await open('?network=sepolia', { wallet: loaded(wallet({ eth: [null, null] })) });
  assert.equal(status(view), 'reID could not read this network right now.');
  await answer(wallet({ eth: ['250000000', '1000000000000000000'] }));
  assert.equal(status(view), WAITING);
  await answer(wallet({ eth: [null, null] }));
  await answer(wallet({ eth: ['260000000', '1000000000000000000'] }));
  assert.match(status(view), /^Received \+10 USDT on Ethereum\./, 'the count goes on after a gap');
});

// ---------- What is there already ----------
test('a network that could not be read keeps its address, and its balances are dashes, never zeros', async () => {
  const { view } = await open('?network=sepolia', { wallet: loaded(wallet({ eth: [null, null] })) });
  assert.deepEqual([shown(view), image(view).src], [evm, picture(evm)]);
  assert.equal(status(view), 'reID could not read this network right now.');
  assert.ok(view.getByText('This updates every 30 seconds.'));
  assert.equal(rows(view)[2], 'Ethereum Sepolia (testnet) USDT (ERC-20) Test network: send test USDT only');
  assert.deepEqual(money(view), [['BNB Smart Chain', 'Up to date', '2 USDT', '1 BNB'], ['Ethereum', 'Unavailable right now', '—', '—'], ['TRON', 'Up to date', '3.50 USDT', '5 TRX']]);
  assert.deepEqual(alerts(view), []);
});

test('Your money lists every network and leads to the wallet', async () => {
  const { view, answer } = await open();
  assert.deepEqual(money(view), [['BNB Smart Chain', 'Up to date', '2 USDT', '1 BNB'], ['Ethereum', 'Up to date', '0 USDT', '0 ETH'], ['TRON', 'Up to date', '3.50 USDT', '5 TRX']]);
  assert.equal(view.getByRole('link', { name: 'Open wallet' }).getAttribute('href'), '/invest/wallet');
  await answer(wallet({ bnb: ['1034500000000000000000', '42000000000000000'], trx: ['123456789012345678', '184200000'] }));
  assert.deepEqual([money(view)[0], money(view)[2]], [['BNB Smart Chain', 'Up to date', '1,034.50 USDT', '0.042 BNB'], ['TRON', 'Up to date', '123,456,789,012.345678 USDT', '184.2 TRX']]);
});

test('every choice has a name, and two pages at once do not disturb each other', async () => {
  const { view } = await open('', { pages: 2 });
  for (const name of ['What are you adding?', 'Which test network are you sending on?']) assert.equal(view.getAllByRole('group', { name }).length, 2, name);
  assert.equal(new Set([...view.container.querySelectorAll('input')].map(input => input.name)).size, 4);
  await press(view.getAllByRole('radio', { name: /^Ethereum/ })[0]);
  assert.deepEqual([...view.container.querySelectorAll('[data-step="3"]')].map(h => h.textContent), [ETHEREUM, TRON]);
  assert.deepEqual(view.getAllByRole('radio', { checked: true }).map(input => input.value), ['USDT', 'sepolia', 'USDT', 'tron-nile']);
});

// ---------- What the files promise ----------
const read = file => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');

test('the page checks the session on every visit', () => {
  const page = read('src/app/invest/(authenticated)/deposit/page.tsx');
  assert.match(page, /import \{ InvestorDeposit \} from "@\/components\/invest\/Deposit";/);
  assert.match(page, /^export const instant = false;$/m);
});

test('the warning keeps its amber colours, and everything is big enough to read (Q2, L5)', () => {
  const css = read('src/styles/invest/deposit.css'), px = (n, unit) => (unit === 'rem' ? n * 16 : Number(n));
  assert.match(read('src/styles/base.css'), /\.note \{ font-size: 0\.9375rem;[^}]*background: #ffe9b8; color: #453000; \}/);
  const note = css.split('\n').filter(line => /\.note\b/.test(line)).join('\n');
  assert.doesNotMatch(note, /(?:color|background|font(?:-size)?|opacity):/, 'the warning is not restyled here');
  const sizes = [...css.matchAll(/font(?:-size)?: (?:[0-9]{3} )?(?:(?:min|clamp)\()?([0-9.]+)(px|rem)/g)].map(([, n, unit]) => px(n, unit));
  assert.ok(sizes.length > 10 && sizes.every(size => size >= 12), String(sizes));
});
