// Approved investor UX items for Home, Wallet, Deposit, Withdraw, Earnings, Activity,
// Support and Notifications (audit 7 Dec 2026: Q1, Q6, Q7, Q13–Q16, Q18, Q21, Q22, L2–L4).
import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import React from 'react';
import { clientRenderer } from './client-renderer.mjs';
import { notificationLink, notificationPath } from '../src/lib/platform/notification-links.ts';

const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'https://investor.example.invalid' });
for (const [key, value] of Object.entries({ window: dom.window, self: dom.window, document: dom.window.document, navigator: dom.window.navigator, HTMLElement: dom.window.HTMLElement, FormData: dom.window.FormData, File: dom.window.File })) Object.defineProperty(globalThis, key, { value, configurable: true });
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const { cleanup, fireEvent, render, waitFor } = await import('@testing-library/react');
afterEach(() => cleanup());

const children = ({ children }) => React.createElement(React.Fragment, null, children);
const ui = {
  InvestorShell: ({ title, subtitle, children }) => React.createElement('div', null, React.createElement('h1', null, title), React.createElement('p', null, subtitle), children),
  Panel: ({ title, children, className }) => React.createElement('section', { className, 'aria-label': title }, title ? React.createElement('h2', null, title) : null, children),
  Modal: ({ title, children }) => React.createElement('section', { role: 'dialog', 'aria-label': title }, children),
  DataState: ({ error, empty, children }) => error ? React.createElement('p', { role: 'alert' }, error.message) : empty ? React.createElement('p', null, children) : null,
  Initials: ({ name }) => React.createElement('span', null, name), Tag: children, Provenance: () => null,
  CopyButton: ({ value }) => React.createElement('button', { 'data-copy': value }, 'Copy address'),
};
const wallet = `0x${'1'.repeat(40)}`;
const user = { id: 'synthetic-investor', wallet, name: 'Synthetic QA' };
const origin = 'https://app.reidentity.example';
const resource = (data, extra = {}) => ({ data, error: undefined, isLoading: false, mutate: async () => {}, ...extra });
const networkRow = (network, status, usdt, decimals, native, symbol) => ({ chainId: { 'bsc-testnet': 97, sepolia: 11155111, 'tron-nile': 3448148188 }[network], network, name: network, address: network === 'tron-nile' ? 'TSyntheticTron' : wallet, explorerUrl: `https://explorer.example/${network}`, status, native: { symbol, decimals: symbol === 'TRX' ? 6 : 18, balanceAtomic: native }, usdt: { address: '0xusdt', decimals, balanceAtomic: usdt } });
const walletData = (tronUsdt = '3500000', tronNative = '5000000') => ({ wallet, tronWallet: 'TSyntheticTron', readAt: '2026-12-07T00:00:00Z', usdtTotalAtomic: '5500000', usdtTotalDecimals: 6, complete: true, networks: [
  networkRow('bsc-testnet', 'ok', '2000000000000000000', 18, '1000000000000000000', 'BNB'),
  networkRow('sepolia', 'ok', '0', 6, '0', 'ETH'),
  networkRow('tron-nile', 'ok', tronUsdt, 6, tronNative, 'TRX'),
], comingSoon: [] });
const portfolio = { wallet, tronWallet: 'TSyntheticTron', items: [{ projectId: 'p1', title: 'Synthetic Project', totalShares: '3', chains: [
  { chainId: 97, network: 'bsc-testnet', contract: '0xc', shares: '2', claimableAtomic: '1500000000000000000', claimedAtomic: '0', usdtDecimals: 18 },
  { chainId: 3448148188, network: 'tron-nile', contract: 'Tc', shares: '1', claimableAtomic: '0', claimedAtomic: '250000', usdtDecimals: 6 },
] }] };
const row = (id, type, status, extra = {}) => ({ id, type, status, source: 'app', chainId: 97, network: 'bsc-testnet', projectId: 'p1', projectTitle: 'Synthetic Project', quantity: null, asset: null, amountAtomic: null, decimals: null, symbol: null, txHash: null, explorerUrl: null, at: '2026-12-07T08:00:00Z', ...extra });

function walletModule(resources, { search = '', feed = [], nextCursor = null } = {}) {
  const platform = { usePlatform: () => ({ user, live: true, approvalOrigin: origin }), useResource: path => (typeof resources[path] === 'function' ? resources[path]() : resource(resources[path])) };
  const mod = clientRenderer({
    './PlatformProvider': platform, '../PlatformProvider': platform,
    './InvestorUI': ui, '../InvestorUI': ui,
    './MultichainProduct': { MultichainReview: () => null },
    '@/lib/platform/client': { api: async () => ({ items: [], nextCursor: null }) },
    'next/image': props => React.createElement('img', { alt: props.alt }),
    'next/navigation': { useSearchParams: () => new URLSearchParams(search) },
    'swr/infinite': () => ({ data: [{ items: feed, nextCursor }], error: undefined, isLoading: false, isValidating: false, size: 1, setSize: async () => {}, mutate: async () => {} }),
  }).load('src/components/invest/MultichainWallet.tsx');
  return mod;
}
const hrefOf = (view, name) => view.getByRole('link', { name }).getAttribute('href');

// ---------- Q1, Q7, Q16: Deposit ----------
test('Deposit names every option as a test network and warns that real exchange funds will not arrive (Q1)', () => {
  const mod = walletModule({ 'multichain/wallet': walletData() }, { search: 'network=tron-nile' });
  const view = render(React.createElement(mod.MultichainDeposit));
  assert.ok(view.getByRole('heading', { name: 'Deposit', level: 1 }));
  assert.ok(view.getByText('2. Which test network are you sending on?'));
  for (const label of ['BNB Smart Chain testnet', 'Ethereum Sepolia (testnet)', 'TRON Nile (testnet)']) assert.ok(view.getByRole('radio', { name: new RegExp(`^${label.replace(/[()]/g, '\\$&')}`) }));
  assert.equal(view.getAllByText(/Test network: send test USDT only/).length, 3);
  assert.equal(view.queryByText(/exchange or app send on|supported by most exchanges|Lowest fees/), null);
  assert.match(view.getByText(/Money sent on another network can be lost/).textContent, /Real funds sent from an exchange will not arrive here\./);
  fireEvent.click(view.getByRole('radio', { name: /^Fee coin/ }));
  assert.equal(view.getAllByText(/Test network: send test (TRX|BNB|ETH) only/).length, 3);
});

test('Deposit recommends a configured fee-coin amount for the chosen network (Q7)', () => {
  const mod = walletModule({ 'multichain/wallet': walletData() }, { search: 'network=tron-nile&asset=fee' });
  const view = render(React.createElement(mod.MultichainDeposit));
  assert.ok(view.getByText('Send about 100 TRX. That usually covers about 3 purchases; fees vary.'));
  fireEvent.click(view.getByRole('radio', { name: /^BNB Smart Chain testnet/ }));
  assert.ok(view.getByText('Send about 0.01 BNB. That usually covers about 10 purchases; fees vary.'));
  fireEvent.click(view.getByRole('radio', { name: /^Ethereum Sepolia/ }));
  assert.ok(view.getByText('Send about 0.05 ETH. That usually covers about 5 purchases; fees vary.'));
  fireEvent.click(view.getByRole('radio', { name: /^USDT/ }));
  assert.match(view.getByText(/You’ll also need a little ETH/).textContent, /send about 0\.05 ETH/);
});

test('Deposit confirms an arrival against the balance seen when the page opened, with a next step (Q16)', () => {
  const resources = { 'multichain/wallet': walletData() };
  const mod = walletModule(resources, { search: 'network=tron-nile' });
  const view = render(React.createElement(mod.MultichainDeposit));
  assert.ok(view.getByText('We’ll show it here when it arrives.'));
  assert.equal(view.queryByRole('link', { name: 'Buy shares' }), null);
  resources['multichain/wallet'] = walletData('13500000');
  view.rerender(React.createElement(mod.MultichainDeposit));
  assert.ok(view.getByText('Received +10 USDT on TRON. Next: choose a project'));
  assert.equal(hrefOf(view, 'Buy shares'), '/invest/explore');
});

// ---------- L3, Q14, Q15: Wallet ----------
test('Wallet restores Quick actions with Withdraw and a Coming soon Sell shares link (L3)', () => {
  const mod = walletModule({ 'multichain/wallet': walletData(), 'multichain/portfolio': portfolio });
  const view = render(React.createElement(mod.MultichainWallet));
  const panel = view.getByRole('region', { name: 'Quick actions' });
  const links = [...panel.querySelectorAll('a')].map(a => [a.textContent, a.getAttribute('href')]);
  assert.deepEqual(links, [['↓Deposit funds', '/invest/deposit'], ['+Buy shares', '/invest/explore'], ['$Claim 1.5 USDT', '/invest/earnings'], ['↑Withdraw', '/invest/withdraw'], ['⇄Sell shares Coming soon', '/invest/marketplace']]);
  assert.match(view.getByText(/are shown on each network/).textContent, /Fee coins \(TRX \/ BNB \/ ETH\)/);
  assert.equal(view.getAllByRole('heading', { level: 3 }).map(h => h.textContent).join('|'), 'BNB Smart Chain|Ethereum|TRON');
});

test('Wallet shows one combined error when balances and shares both fail (Q14)', () => {
  const failed = message => () => resource(undefined, { error: new Error(message) });
  const mod = walletModule({ 'multichain/wallet': failed('Balances failed'), 'multichain/portfolio': failed('Shares failed') });
  const view = render(React.createElement(mod.MultichainWallet));
  assert.equal(view.getAllByRole('alert').length, 1);
});

test('wallet screens show per-screen loading copy instead of developer wording (Q14)', () => {
  const loading = () => resource(undefined, { isLoading: true });
  const mod = walletModule({ 'multichain/wallet': loading, 'multichain/portfolio': loading });
  const view = render(React.createElement(mod.MultichainWallet));
  assert.ok(view.getByText('Loading your balances…'));
  view.unmount();
  const earnings = render(React.createElement(mod.MultichainEarnings));
  assert.ok(earnings.getByText('Loading your earnings…'));
  assert.equal(earnings.queryByText(/verified data/), null);
});

// ---------- Q18: Withdraw ----------
test('Withdraw explains the three steps, offers resale and sends from each card in reID (Q18)', () => {
  const mod = walletModule({ 'multichain/wallet': walletData() });
  const view = render(React.createElement(mod.MultichainWithdraw));
  const steps = [...view.container.querySelectorAll('ol li')].map(li => li.textContent);
  assert.deepEqual(steps, ['Open reID and pick the network.', 'Enter the address and amount. Keep a little fee coin (TRX / BNB / ETH) for the network fee.', 'Approve in reID, then check the transfer with Explorer below.']);
  assert.equal(hrefOf(view, 'Resale marketplace'), '/invest/marketplace');
  assert.ok(view.getByText(/Want to sell shares instead\?/));
  const send = view.getAllByRole('link', { name: 'Send in reID ↗' });
  assert.equal(send.length, 3);
  assert.ok(send.every(link => link.getAttribute('href') === origin));
  assert.equal(view.queryByRole('link', { name: 'Deposit' }), null);
});

// ---------- L4: My earnings on phones ----------
test('My earnings rows carry labels for the phone card layout; the desktop table is unchanged (L4)', () => {
  const mod = walletModule({ 'multichain/portfolio': portfolio });
  const view = render(React.createElement(mod.MultichainEarnings));
  const table = view.container.querySelector('table');
  assert.equal(table.className, 'iv-mcw-table iv-mcw-earnings');
  assert.deepEqual([...table.querySelectorAll('thead th')].map(th => th.textContent), ['Network', 'Shares', 'Claimable', 'Claimed so far', '']);
  assert.deepEqual([...table.querySelectorAll('tbody tr:first-child td')].map(td => td.dataset.label ?? null), ['Network', 'Shares', 'Claimable', 'Claimed so far', null]);
  const css = readFileSync(new URL('../src/components/invest/MultichainWallet.css', import.meta.url), 'utf8');
  const phone = css.slice(css.lastIndexOf('@media (max-width:767px)'));
  assert.match(phone, /\.iv-mcw-earnings thead \{ display:none; \}/);
  assert.match(phone, /\.iv-mcw-earnings td::before \{ content:attr\(data-label\)/);
  assert.match(phone, /\.iv-mcw-earnings td:last-child \.iv-button \{ width:100%; min-height:44px; \}/);
  assert.doesNotMatch(css.slice(0, css.lastIndexOf('@media (max-width:767px)')), /iv-mcw-earnings/);
  assert.equal(view.queryByText(/INFRA/), null);
});

// ---------- L2, Q6, Q14, Q15: Home ----------
test('Home shows four KPIs with Pending, the holdings section and one More projects line (L2, Q6, Q15)', () => {
  const mod = walletModule({ 'multichain/wallet': walletData(), 'multichain/portfolio': portfolio, 'multichain/activity': { wallet, items: [row('app:a', 'BUY', 'pending'), row('app:b', 'CLAIM', 'pending', { txHash: '0xabc' }), row('app:c', 'BUY', 'confirmed')], nextCursor: null, comingSoon: [] } });
  const view = render(React.createElement(mod.MultichainHome));
  assert.ok(view.getByText('Your balance, shares and earnings at a glance'));
  const kpis = [...view.container.querySelectorAll('.iv-mcw-kpi')];
  assert.deepEqual(kpis.map(card => card.querySelector('.iv-eyebrow').textContent), ['Wallet balance', 'Available to claim', 'Shares held', 'Pending']);
  assert.equal(kpis[3].getAttribute('href'), '/invest/activity');
  assert.equal(kpis[3].querySelector('strong').textContent, '2');
  assert.equal(kpis[3].querySelector('small').textContent, 'Purchases and claims waiting');
  assert.equal(kpis[1].querySelector('small').textContent, 'On 1 network – open My earnings');
  // The four KPI cards sit on the Figma 4-column .iv-kpis grid (2 x 2 at 1023px and below).
  assert.match(kpis[0].parentElement.className, /\biv-kpis\b/);
  // The approved Figma Home holdings markup and card classes (7:844).
  const panel = view.container.querySelector('.iv-holdings.iv-home-holdings');
  assert.equal(panel.querySelector('.iv-panel-toolbar h2').textContent, 'Your holdings');
  const holding = panel.querySelector('.iv-holding-card.iv-home-holding-card');
  assert.equal(holding.querySelector('h3').textContent, 'Synthetic Project');
  assert.equal(holding.querySelector('.iv-home-claim-amount').textContent, '1.5 USDT');
  assert.deepEqual([...holding.querySelectorAll('dt')].map(dt => dt.textContent), ['Shares', 'To claim', 'Claimed']);
  assert.deepEqual([...holding.querySelectorAll('dd')].map(dd => dd.textContent), ['3', '1.5 USDT', '0.25 USDT']);
  assert.equal(holding.querySelector('a.iv-primary').textContent, 'Manage');
  assert.equal(holding.querySelector('a.iv-primary').getAttribute('href'), '/invest/products/p1');
  assert.equal(view.getAllByText('More projects coming soon').length, 1);
});

test('a new investor gets a three-step start instead of an empty activity list (Q6)', () => {
  const mod = walletModule({ 'multichain/wallet': walletData(), 'multichain/portfolio': { wallet, tronWallet: null, items: [] }, 'multichain/activity': { wallet, items: [], nextCursor: null, comingSoon: [] } });
  const view = render(React.createElement(mod.MultichainHome));
  const start = view.getByText(/Get started:/);
  assert.equal(start.textContent, 'Get started: 1. Deposit USDT and a little fee coin (TRX / BNB / ETH) → 2. Choose a project → 3. Buy shares');
  assert.deepEqual([...start.querySelectorAll('a')].map(a => a.getAttribute('href')), ['/invest/deposit', '/invest/explore']);
  assert.equal(view.queryByText('No activity yet.'), null);
  const notes = [...view.container.querySelectorAll('.iv-mcw-kpi small')].map(n => n.textContent);
  assert.equal(notes[1], 'Nothing to claim yet');
  assert.equal(notes[3], 'Nothing waiting');
});

test('Home KPI notes say Loading… or Couldn’t load with Retry instead of a bare dash (Q14)', () => {
  let retried = 0;
  const mod = walletModule({
    'multichain/wallet': () => resource(undefined, { isLoading: true }),
    'multichain/portfolio': () => resource(undefined, { error: new Error('Shares failed'), mutate: async () => { retried++; } }),
    'multichain/activity': { wallet, items: [], nextCursor: null, comingSoon: [] },
  });
  const view = render(React.createElement(mod.MultichainHome));
  const notes = [...view.container.querySelectorAll('.iv-mcw-kpi small')].map(n => n.textContent);
  assert.deepEqual(notes.slice(0, 3), ['Loading…', 'Couldn’t load – Retry', 'Couldn’t load – Retry']);
  fireEvent.click(view.getAllByRole('button', { name: 'Retry' })[0]);
  assert.equal(retried, 1);
});

// ---------- Q13, Q21: Activity ----------
test('Activity rows explain pending and failed states and name the explorer link (Q13)', () => {
  const feed = [
    row('app:wait', 'BUY', 'pending'),
    row('app:conf', 'BUY', 'pending', { txHash: '0x1', network: 'tron-nile' }),
    row('app:notsent', 'BUY', 'failed'),
    row('app:chainfail', 'CLAIM', 'failed', { txHash: '0x2', explorerUrl: 'https://explorer.example/tx/0x2' }),
    row('app:allow', 'APPROVE_USDT', 'confirmed', { amountAtomic: '25000000', decimals: 6, symbol: 'USDT', asset: 'USDT' }),
  ];
  const mod = walletModule({}, { feed });
  const view = render(React.createElement(mod.MultichainActivity));
  assert.match(view.getByText(/Waiting for your approval in reID\./).textContent, /Open reID ↗/);
  assert.equal(hrefOf(view, 'Open reID ↗'), `${origin}/tx-approve`);
  assert.ok(view.getByText('Confirming on TRON, usually a few minutes.'));
  assert.ok(view.getByText('Not sent. Nothing left your wallet.'));
  assert.match(view.getByText(/Failed on the network\. The fee may have been used\./).textContent, /Support/);
  assert.equal(hrefOf(view, 'Support'), '/invest/support');
  assert.equal(view.getAllByText('USDT spending approved (purchase step 1)').length, 2);
  assert.ok(view.getByText('Limit: 25 USDT'));
  assert.ok(view.getByRole('link', { name: 'View on block explorer ↗' }));
  assert.equal(view.queryByText('Allowed USDT'), null);
  assert.equal(view.queryByText(/INFRA/), null);
});

test('Activity opened from a notification highlights that transaction, or says it is still being processed (Q21)', () => {
  const feed = [row('app:first', 'BUY', 'confirmed'), row('app:target', 'BUY', 'pending', { txHash: '0x1' })];
  const scrolled = [];
  const original = window.HTMLElement.prototype.scrollIntoView;
  window.HTMLElement.prototype.scrollIntoView = function () { scrolled.push(this.textContent); };
  try {
    const mod = walletModule({}, { feed });
    const view = render(React.createElement(mod.MultichainActivity, { intent: 'target' }));
    const current = view.container.querySelectorAll('[aria-current="true"]');
    assert.equal(current.length, 1);
    assert.match(current[0].className, /iv-you-row/);
    assert.match(current[0].textContent, /Confirming on BNB Smart Chain/);
    assert.equal(scrolled.length, 1);
    view.unmount();
    const missing = render(React.createElement(mod.MultichainActivity, { intent: 'unknown' }));
    assert.ok(missing.getByText(/This transaction is still being processed/));
    assert.equal(missing.container.querySelectorAll('[aria-current="true"]').length, 0);
    missing.unmount();
    // With more pages to load, an older transaction may simply be further down: never call it still processing.
    const paged = walletModule({}, { feed, nextCursor: 'page-2' });
    const older = render(React.createElement(paged.MultichainActivity, { intent: 'older' }));
    assert.ok(older.getByText('This transaction is further down. Load more to find it.'));
    assert.equal(older.queryByText(/still being processed/), null);
  } finally { window.HTMLElement.prototype.scrollIntoView = original; }
});

test('the Activity page passes only a safe intent id to the screen', () => {
  const page = readFileSync(new URL('../src/app/invest/(authenticated)/activity/page.tsx', import.meta.url), 'utf8');
  assert.match(page, /\/\^\[a-zA-Z0-9_-\]\{1,100\}\$\/\.test\(intent\)/);
  assert.match(page, /intent=\{selected\}/);
});

// ---------- Q21: notification routing ----------
test('notifications route by destination with matching link labels, and unknown kinds stay safe (Q21)', () => {
  const cases = [
    // Older INFRA /transactions links never appear in the multichain Activity list, so they ask it to find nothing.
    [['/transactions/abc'], '/invest/activity', 'View activity'],
    [['/invest/activity', 'intent:abc123:CONFIRMED'], '/invest/activity?intent=abc123', 'View transaction'],
    [['/support/t1'], '/invest/support?ticket=t1', 'Open ticket'],
    [['/projects/p1'], '/invest/products/p1', 'View project'],
    // Backend referral notices (feat/referral-notices): exact event keys, href /invest/referrals.
    [['/invest/referrals', 'referral:choice:c1'], '/invest/referrals', 'Choose payout'],
    [['/invest/activity', 'referral:choice:c1'], '/invest/referrals', 'Choose payout'],
    [['/invest/referrals', 'referral:cash-paid:k1'], '/invest/referrals', 'View referrals'],
    [['/invest/referrals', 'referral:cash-rejected:k1'], '/invest/referrals', 'View referrals'],
    [['/invest/activity', 'referral:cash-rejected:k1'], '/invest/referrals', 'View referrals'],
    // Unknown referral-like keys still follow only a known href, never a guess.
    [['/invest/activity', 'referral:other:k1'], '/invest/activity', 'View activity'],
    [['/invest/referrals', 'referral:other:k1'], '/invest/referrals', 'View referrals'],
    [['/invest/activity', 'commission:c1'], '/invest/activity', 'View activity'],
    [['/referrals'], '/invest/referrals', 'View referrals'],
    [['/invest/activity'], '/invest/activity', 'View activity'],
    [['https://attacker.invalid/phish', 'something:new'], '/invest/activity', 'View activity'],
    [['javascript:alert(1)'], '/invest/activity', 'View activity'],
    [['/transactions/../../x'], '/invest/activity', 'View activity'],
    [['/invest/activity', 'intent:bad id:CONFIRMED'], '/invest/activity', 'View activity'],
  ];
  for (const [[href, key], path, label] of cases) {
    assert.deepEqual(notificationLink(href, key), { path, label }, `${href} ${key}`);
    assert.equal(notificationPath(href, key), path);
  }
  assert.deepEqual(notificationLink('/invest/activity', null), { path: '/invest/activity', label: 'View activity' });
});

test('the notifications page labels each link by its destination (Q21)', () => {
  const items = [
    { id: 'n1', userId: user.id, eventKey: 'intent:i1:CONFIRMED', title: 'Purchase confirmed', body: 'b', href: '/invest/activity', readAt: null, createdAt: '2026-12-07T08:00:00Z' },
    { id: 'n2', userId: user.id, eventKey: 'support:t1', title: 'Support replied', body: 'b', href: '/support/t1', readAt: null, createdAt: '2026-12-07T08:00:00Z' },
    { id: 'n3', userId: user.id, eventKey: 'referral:choice:c1', title: 'Choose shares or cash', body: 'b', href: '/invest/referrals', readAt: null, createdAt: '2026-12-07T08:00:00Z' },
    { id: 'n4', userId: user.id, eventKey: 'future:kind', title: 'Something new', body: 'b', href: '/somewhere/else', readAt: null, createdAt: '2026-12-07T08:00:00Z' },
  ];
  const { InvestorNotifications } = clientRenderer({
    './PlatformProvider': { usePlatform: () => ({ user, notify() {} }), useResource: path => resource(path.startsWith('notifications') ? { items, nextCursor: null } : path === 'notification-preferences' ? { transactionUpdates: true, supportUpdates: true } : { deliveryEnabled: false }) },
    './InvestorUI': ui,
    '@/lib/platform/client': { api: async () => ({}) },
  }).load('src/components/invest/ActivitySupport.tsx');
  const view = render(React.createElement(InvestorNotifications));
  const links = [...view.container.querySelectorAll('a.iv-text-link')].map(a => [a.textContent, a.getAttribute('href')]);
  assert.deepEqual(links, [['View transaction →', '/invest/activity?intent=i1'], ['Open ticket →', '/invest/support?ticket=t1'], ['Choose payout →', '/invest/referrals'], ['View activity →', '/invest/activity']]);
  assert.equal(view.queryByText(/Open relevant activity/), null);
});

test('referral notices follow the existing transaction preference, labelled as such when referrals are on (Q21)', () => {
  for (const [portal, label] of [[true, 'Transaction and referral updates'], [false, 'Transaction updates']]) {
    const { InvestorNotifications } = clientRenderer({
      './PlatformProvider': { usePlatform: () => ({ user, portal, notify() {} }), useResource: path => resource(path.startsWith('notifications') ? { items: [], nextCursor: null } : path === 'notification-preferences' ? { transactionUpdates: true, supportUpdates: true } : { deliveryEnabled: false }) },
      './InvestorUI': ui,
      '@/lib/platform/client': { api: async () => ({}) },
    }).load('src/components/invest/ActivitySupport.tsx');
    const view = render(React.createElement(InvestorNotifications));
    assert.ok(view.getByRole('checkbox', { name: label }));
    view.unmount();
  }
});

test('the header notification popover routes through the same helper with the event key (Q21)', () => {
  const source = readFileSync(new URL('../src/components/invest/InvestorUI.tsx', import.meta.url), 'utf8');
  assert.match(source, /import \{ notificationPath \} from "@\/lib\/platform\/notification-links";/);
  assert.match(source, /notificationPath\(n\.href, n\.eventKey\)/);
});

// ---------- Q15, Q16, Q22: Support ----------
function supportView(transport = async () => ({ id: 'saved-message' })) {
  const calls = [];
  const tickets = [{ id: 'alpha', subject: 'Case alpha', status: 'IN_PROGRESS', updatedAt: '2026-12-01T00:00:00Z', messages: [] }, { id: 'beta', subject: 'Case beta', status: 'RESOLVED', updatedAt: '2026-12-01T00:00:00Z', messages: [] }];
  const { InvestorSupport } = clientRenderer({
    './PlatformProvider': { usePlatform: () => ({ user, live: true, notify() {}, approvalOrigin: origin }), useResource: path => resource(path === 'support' ? { items: tickets, nextCursor: null } : tickets.find(t => path === `support/${t.id}`)) },
    '@/lib/platform/client': { api: (endpoint, options) => { if (!options?.method) return Promise.resolve({ items: [], nextCursor: null }); calls.push({ endpoint, options }); return transport(endpoint, options); } },
    './InvestorUI': ui,
  }).load('src/components/invest/ActivitySupport.tsx');
  return { view: render(React.createElement(InvestorSupport)), calls };
}

test('Support shows plain ticket statuses and FAQ answers that link to the right pages (Q15, Q16, Q22)', () => {
  const { view } = supportView();
  assert.ok(view.getAllByText('In progress').length >= 1);
  assert.ok(view.getByText('Resolved'));
  assert.equal(view.queryByText('IN PROGRESS'), null);
  const faq = view.container.querySelector('.iv-popular-answers');
  const hrefs = [...faq.querySelectorAll('a')].map(a => a.getAttribute('href'));
  for (const href of ['/invest/deposit', '/invest/explore', '/invest/activity', origin, '/invest/wallet']) assert.ok(hrefs.includes(href), href);
  const withdraw = [...faq.querySelectorAll('details')].find(d => d.textContent.startsWith('How do I withdraw?'));
  assert.match(withdraw.textContent, /Transfers are not listed in this app: check them in reID, or with the Explorer link/);
  assert.doesNotMatch(faq.textContent, /fractions|network coin\b|the transfer appears/);
});

test('Support can send an image on its own, shows the chosen file with Remove and puts errors above the composer (Q22)', async () => {
  const { view, calls } = supportView(async endpoint => endpoint.endsWith('/messages') ? { id: 'saved-message' } : { id: 'saved-image' });
  const send = () => view.getByRole('button', { name: 'Send' });
  assert.equal(send().disabled, true);
  const file = new File([new Uint8Array([1, 2, 3])], 'synthetic-receipt.png', { type: 'image/png' });
  fireEvent.change(view.getByLabelText('Choose private support image'), { target: { files: [file] } });
  assert.ok(view.getByText(/Image: synthetic-receipt\.png/));
  assert.equal(send().disabled, false);
  fireEvent.click(view.getByRole('button', { name: 'Remove' }));
  assert.equal(view.queryByText(/Image: synthetic-receipt\.png/), null);
  assert.equal(send().disabled, true);
  fireEvent.change(view.getByLabelText('Choose private support image'), { target: { files: [new File([], 'empty.png', { type: 'image/png' })] } });
  const error = view.getByText('Choose an image no larger than 3 MB.');
  const composer = view.getByLabelText('Your reply').closest('form');
  assert.ok(error.compareDocumentPosition(composer) & window.Node.DOCUMENT_POSITION_FOLLOWING, 'error sits above the composer');
  fireEvent.change(view.getByLabelText('Choose private support image'), { target: { files: [file] } });
  fireEvent.submit(composer);
  await waitFor(() => assert.equal(calls.length, 2));
  assert.equal(calls[0].endpoint, 'support/alpha/messages');
  assert.equal(calls[0].options.body.body, 'Image attached');
  assert.equal(calls[1].endpoint, 'support/alpha/messages/saved-message/attachments');
});

test('choosing a ticket on a phone scrolls to the conversation (Q22)', () => {
  const scrolled = [];
  const original = window.HTMLElement.prototype.scrollIntoView, media = window.matchMedia;
  window.HTMLElement.prototype.scrollIntoView = function (options) { scrolled.push([this.className, options]); };
  window.matchMedia = query => ({ matches: query === '(max-width: 767px)' });
  try {
    const { view } = supportView();
    fireEvent.click(view.getByRole('button', { name: /Case beta/ }));
    assert.equal(JSON.stringify(scrolled), JSON.stringify([['iv-conversation', { behavior: 'smooth', block: 'start' }]]));
  } finally { window.HTMLElement.prototype.scrollIntoView = original; window.matchMedia = media; }
});
