// Referrals: the code to share, who joined, what it earns, and the one choice for each commission.
// Approved items kept from the old screen: one error for both requests, a choice that is made once,
// the reason for a refused cash payment, plain statuses, and no empty lists before verification.
import test, { afterEach, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import React from 'react';
import { clientRenderer } from './client-renderer.mjs';
import { day } from '../src/lib/format.ts';

const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'https://investor.example.invalid/invest/referrals' });
for (const [key, value] of Object.entries({ window: dom.window, self: dom.window, document: dom.window.document, navigator: dom.window.navigator, HTMLElement: dom.window.HTMLElement })) Object.defineProperty(globalThis, key, { value, configurable: true });
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const { act, cleanup, fireEvent, render, waitFor, within } = await import('@testing-library/react');
// jsdom has the dialog element but cannot open it.
const dialogs = dom.window.HTMLDialogElement.prototype;
dialogs.showModal = function () { this.setAttribute('open', ''); };
dialogs.close = function () { if (!this.hasAttribute('open')) return; this.removeAttribute('open'); this.dispatchEvent(new window.Event('close')); };
/** The sections that were brought back into view, by their title. */
let shown = [];
dom.window.HTMLElement.prototype.scrollIntoView = function () { shown.push(this.querySelector('h2')?.textContent); };
beforeEach(() => { shown = []; });
afterEach(() => { cleanup(); delete window.navigator.share; delete window.navigator.clipboard; });

// ---------- What the platform answers ----------
const plain = value => JSON.parse(JSON.stringify(value));
const DAY = 86400000;
// Midday UTC keeps the investor's local date the same in every time zone from UTC-11 to UTC+11.
const at = offsetDays => new Date(Math.floor(Date.now() / DAY) * DAY + offsetDays * DAY + DAY / 2).toISOString();
const commission = (id, extra) => ({ id, orderId: `o-${id}`, projectId: 'p1', projectTitle: 'Portal Project', level: 1, baseUsdtMicros: '100000000', unitPriceUsdtMicros: '25000000', sharesRateBps: 3000, cashRateBps: 1500, sharesValueUsdtMicros: '30000000', cashUsdtMicros: '15000000', choice: null, amountUsdtMicros: null, shareUnits: null, payoutChainId: null, status: 'PENDING_CHOICE', payableAfter: '2026-12-19T12:00:00Z', chosenAt: null, paidAt: null, cancelledAt: null, cashClaimStatus: null, createdAt: '2026-12-05T12:00:00Z', ...extra });
const inCash = { status: 'APPROVED', choice: 'CASH', amountUsdtMicros: '15000000' };
const inShares = { status: 'APPROVED', choice: 'SHARES', amountUsdtMicros: '30000000', shareUnits: '120' };
const person = (name, extra) => ({ name, joinedAt: '2026-12-01T12:00:00Z', referredValueUsdtMicros: '100000000', ...extra });
const people = (n, name) => Array.from({ length: n }, (_, i) => person(`${name} ${i + 1}`));
const LINK = 'https://invest.example/?ref=ABCD2345';
const verified = { referralCode: 'ABCD2345', referralLink: LINK, eligible: true, direct: [], tier2: [] };
const unverified = { referralCode: null, referralLink: null, eligible: false, direct: [], tier2: [] };
const reid = 'https://reid.example.invalid';
const loaded = (data, extra = {}) => ({ data, error: undefined, isLoading: false, mutate: async () => {}, ...extra });
const loading = loaded(undefined, { isLoading: true });
const failed = (message = 'Synthetic failure.', mutate = async () => {}) => loaded(undefined, { error: new Error(message), mutate });
const listOf = (...items) => loaded({ items, nextCursor: null });

const link = ({ href, children, ...rest }) => { delete rest.prefetch; return React.createElement('a', { href, ...rest }, children); };
/** The page with its real rows, dialog and drawings. Only the session and the platform's answers are made up. */
function referrals({ summary = loaded(verified), ledger = listOf(), pages = {}, api = async () => ({}), mocks = {} } = {}) {
  const answers = { referral: summary, 'referral/commissions': ledger, ...pages }, asked = new Set(), calls = [], notices = [];
  const page = clientRenderer({
    './PlatformProvider': { useResource: path => { asked.add(path); return answers[path]; }, usePlatform: () => ({ live: true, approvalOrigin: reid }) },
    '../ActionFeedback': { useActionFeedback: () => ({ notify(message, options) { notices.push([message, options?.kind, ...(options?.spoken ? ['spoken'] : [])]); }, registerDialog: () => () => {} }) },
    '@/lib/platform/client': { api: async (path, options) => { calls.push([path, options]); return api(path, options); } },
    'next/link': link,
    ...mocks,
  }).load('src/components/invest/Referrals.tsx');
  return { view: render(React.createElement(page.InvestorReferrals)), page, asked, calls, notices };
}
const section = (view, name) => view.getByRole('heading', { name, level: 2 }).closest('section');
const rowsOf = view => [...section(view, 'Commissions').querySelectorAll('.iv-commission')];
const part = (row, name) => row.querySelector(`.iv-commission__${name}`)?.textContent ?? null;
const choose = (view, words) => fireEvent.click(view.getByRole('button', { name: new RegExp(`^${words} for `) }));
const confirmIn = dialog => within(dialog).getByRole('button', { name: /^(Take |Saving)/ });
const allowClipboard = () => { const copied = []; Object.defineProperty(window.navigator, 'clipboard', { value: { writeText: async value => { copied.push(value); } }, configurable: true }); return copied; };
const shareSheet = share => Object.defineProperty(window.navigator, 'share', { value: share, configurable: true });

// ---------- The code and the link ----------
test('the page opens with the code, the whole link and what the page is for', () => {
  const { view, asked } = referrals();
  assert.deepEqual(view.getAllByRole('heading', { level: 1 }).map(h => h.textContent), ['Referrals']);
  assert.ok(view.getByText('Test network · BNB · Ethereum · TRON'));
  assert.ok(view.getByText('Share your link and earn when the investors you refer buy shares'));
  assert.equal(view.getByText('Your referral code').nextElementSibling.textContent, 'ABCD2345');
  assert.ok(view.getByText(LINK));
  assert.ok(!view.queryByRole('link', { name: /Open reID to verify/ }));
  assert.ok(!view.queryByRole('alert'));
  // The page before this one reads exactly these two answers ahead.
  assert.deepEqual([...asked], ['referral', 'referral/commissions']);
});

test('the headings run in order: the page, its parts, and the three rules', () => {
  const { view } = referrals();
  assert.deepEqual(view.getAllByRole('heading').map(h => `${h.tagName} ${h.textContent}`), ['H1 Referrals', 'H2 How you earn', 'H3 Direct referrals', 'H3 Second-tier referrals', 'H3 Choose shares or cash for each commission', 'H2 Direct referrals', 'H2 Second tier', 'H2 Commissions']);
});

test('Copy link is the main action, and Share link opens the phone share sheet', async () => {
  const sheet = [], clipboard = allowClipboard();
  shareSheet(async data => { sheet.push(data); });
  const { view, notices } = referrals();
  const buttons = [...view.getByRole('button', { name: 'Copy link' }).parentElement.querySelectorAll('button')];
  assert.deepEqual(buttons.map(button => button.textContent), ['Copy link', 'Share link', 'Copy code']);
  assert.match(buttons[0].className, /iv-refer__main/);
  for (const other of buttons.slice(1)) assert.doesNotMatch(other.className, /iv-refer__main/);
  fireEvent.click(buttons[1]);
  await waitFor(() => assert.equal(sheet.length, 1));
  assert.deepEqual(plain(sheet[0]), { title: 'reSystem', text: 'Join me on reSystem with my referral link.', url: LINK });
  assert.deepEqual([clipboard, notices], [[], []]);
  fireEvent.click(buttons[0]);
  await view.findByRole('button', { name: 'Copied ✓' });
  assert.deepEqual(clipboard, [LINK]);
  assert.deepEqual(notices, [['Referral link copied to clipboard.', 'success', 'spoken']]);
});

test('Share link copies the link where there is no share sheet or it fails, and a cancelled share does nothing', async () => {
  const clipboard = allowClipboard();
  const bare = referrals();
  fireEvent.click(bare.view.getByRole('button', { name: 'Share link' }));
  await bare.view.findByRole('button', { name: 'Copied ✓' });
  assert.deepEqual(clipboard, [LINK]);
  assert.deepEqual(bare.notices, [['Referral link copied to clipboard.', 'success', 'spoken']]);
  cleanup();
  shareSheet(async () => { throw Object.assign(new Error('cancelled'), { name: 'AbortError' }); });
  const cancelled = referrals();
  fireEvent.click(cancelled.view.getByRole('button', { name: 'Share link' }));
  await act(() => new Promise(resolve => setTimeout(resolve, 0)));
  assert.equal(clipboard.length, 1);
  assert.deepEqual(cancelled.notices, []);
  cleanup();
  shareSheet(async () => { throw Object.assign(new Error('not allowed'), { name: 'NotAllowedError' }); });
  const refused = referrals();
  fireEvent.click(refused.view.getByRole('button', { name: 'Share link' }));
  await refused.view.findByRole('button', { name: 'Copied ✓' });
  assert.equal(clipboard.length, 2);
});

test('Copy code copies only the code, and without clipboard access the page says what to do', async () => {
  const clipboard = allowClipboard();
  const { view, notices } = referrals();
  fireEvent.click(view.getByRole('button', { name: 'Copy code' }));
  await view.findByRole('button', { name: 'Copied ✓' });
  assert.deepEqual(clipboard, ['ABCD2345']);
  assert.deepEqual(notices, [['Referral code copied to clipboard.', 'success', 'spoken']]);
  cleanup();
  delete window.navigator.clipboard;
  const without = referrals();
  fireEvent.click(without.view.getByRole('button', { name: 'Copy link' }));
  await waitFor(() => assert.deepEqual(without.notices, [['Clipboard access is unavailable. Select and copy the link shown.', undefined]]));
  assert.ok(without.view.getByRole('button', { name: 'Copy link' }));
});

// ---------- The drawing ----------
const crowdOf = view => view.container.querySelector('.iv-crowd');
const blocks = (view, tone) => crowdOf(view).querySelectorAll(`svg .t-${tone}`).length;
const legend = view => [...crowdOf(view).querySelectorAll('li')].map(line => line.textContent);

test('one block stands for each person who joined: white for direct referrals, dark for the second tier', () => {
  const { view } = referrals({ summary: loaded({ ...verified, direct: people(2, 'Omar'), tier2: people(1, 'Layla') }) });
  assert.deepEqual([blocks(view, 'white'), blocks(view, 'ink')], [2, 1]);
  assert.deepEqual(legend(view), ['2 direct', '1 second tier']);
  assert.equal(crowdOf(view).querySelector('figcaption').textContent, 'Each block is one person who joined. Direct referrals stand in front, the second tier behind them.');
  cleanup();
  // With one group there is no front and back to explain.
  const direct = referrals({ summary: loaded({ ...verified, direct: people(1, 'Omar') }) }).view;
  assert.deepEqual([blocks(direct, 'white'), blocks(direct, 'ink')], [1, 0]);
  assert.deepEqual(legend(direct), ['1 direct']);
  assert.equal(crowdOf(direct).querySelector('figcaption').textContent, 'Each block is one person who joined.');
});

test('direct referrals stand in front of the second tier, and nobody shares a place', () => {
  const drawn = [];
  const Blocks = ({ cells, tone }) => { if (cells?.length > 1) drawn.push({ cells, tone }); return null; };
  referrals({ summary: loaded({ ...verified, direct: people(9, 'Omar'), tier2: people(7, 'Layla') }), mocks: { '../blocks/Blocks': { Blocks } } });
  const [{ cells, tone }] = drawn;
  const depth = colour => cells.filter((_, i) => tone(i) === colour).map(cell => cell[2]);
  assert.deepEqual([depth('white').length, depth('ink').length], [9, 7]);
  assert.ok(Math.min(...depth('white')) > Math.max(...depth('ink')));
  assert.equal(new Set(cells.map(String)).size, 16);
});

test('the drawing stops at 24 of each and says so, while the numbers stay true', () => {
  const { view } = referrals({ summary: loaded({ ...verified, direct: people(1300, 'Omar'), tier2: people(25, 'Layla') }) });
  assert.deepEqual([blocks(view, 'white'), blocks(view, 'ink')], [24, 24]);
  assert.deepEqual(legend(view), ['1,300 direct', '25 second tier']);
  assert.match(crowdOf(view).querySelector('figcaption').textContent, / The drawing stops at 24 of each\.$/);
  cleanup();
  const full = referrals({ summary: loaded({ ...verified, direct: people(24, 'Omar') }) }).view;
  assert.equal(blocks(full, 'white'), 24);
  assert.doesNotMatch(crowdOf(full).textContent, /stops/);
});

test('until somebody joins, the band shows a symbol and claims nobody', () => {
  const { view } = referrals();
  assert.ok(!crowdOf(view));
  assert.ok(view.container.querySelector('.iv-refer__art svg[aria-hidden="true"]'));
  assert.doesNotMatch(view.container.textContent, /Each block is/);
});

// ---------- Before verification ----------
test('before verification the page links to reID, shows no code and hides the empty lists', () => {
  const { view, page } = referrals({ summary: loaded(unverified) });
  assert.ok(view.getByText('Your referral link appears once your identity is verified in reID.'));
  assert.equal(page.NOT_ELIGIBLE, 'Your referral link appears once your identity is verified in reID.');
  const verify = view.getByRole('link', { name: 'Open reID to verify' });
  assert.deepEqual([verify.getAttribute('href'), verify.getAttribute('target'), verify.getAttribute('rel')], [reid, '_blank', 'noopener noreferrer']);
  assert.ok(!view.queryByText('Your referral code'));
  for (const action of ['Copy link', 'Share link', 'Copy code']) assert.ok(!view.queryByRole('button', { name: action }), action);
  assert.deepEqual(view.getAllByRole('heading', { level: 2 }).map(h => h.textContent), ['How you earn']);
  for (const empty of [/No commissions yet/, /No one has joined/, /No second-tier/]) assert.doesNotMatch(view.container.textContent, empty);
});

test('an unverified investor who already has referrals and commissions still sees them', () => {
  const { view } = referrals({ summary: loaded({ ...unverified, direct: [person('Al***e', { joinedAt: null, referredValueUsdtMicros: '0' })] }), ledger: listOf(commission('c1', { ...inCash, status: 'PAID', paidAt: '2026-12-21T12:00:00Z' })) });
  assert.ok(within(section(view, 'Direct referrals')).getByText('Al***e'));
  assert.ok(!view.queryByRole('heading', { name: 'Second tier' }));
  assert.ok(within(section(view, 'Commissions')).getByText('Paid on 21 Dec 2026'));
});

// ---------- How you earn ----------
test('How you earn gives the three rules in full, with usual rates and no promise of a notice', () => {
  const { view, page } = referrals();
  assert.equal(page.REFERRAL_RULES.length, 3);
  const said = [...section(view, 'How you earn').querySelectorAll('li')].map(rule => [...rule.querySelectorAll('h3, p')].map(line => line.textContent).join(' '));
  assert.deepEqual(said, [...page.REFERRAL_RULES].map(rule => rule.replace(/^(.+?)[:.] /, '$1 ')));
  assert.ok(view.getByText((_, element) => element.tagName === 'P' && element.textContent === 'you usually earn 30% of their purchase in shares or 15% in cash.'));
  // Rates and the hold are per project, so the rules say "usually" and promise no notice that is not live yet.
  assert.match(page.REFERRAL_RULES[0], /usually earn 30%.*Each commission shows its own rate\./);
  assert.match(page.REFERRAL_RULES[2], /paid by the reSystem team after the hold\. Its status changes to Paid here when the team has paid it\./);
  assert.ok(page.REFERRAL_RULES[2].endsWith(page.CASH_PAYMENT));
  assert.doesNotMatch(page.REFERRAL_RULES.join(' '), /notified/);
});

// ---------- Who joined ----------
test('the people who joined are listed with their masked name, the day and what they bought', () => {
  const { view } = referrals({ summary: loaded({ ...verified, direct: [person('Al***e')], tier2: [person('Bo***b', { joinedAt: null, referredValueUsdtMicros: '0' })] }) });
  const lines = name => [...section(view, name).querySelectorAll('li')].map(line => [...line.querySelectorAll('b, small')].map(cell => cell.textContent));
  assert.deepEqual(lines('Direct referrals'), [['Al***e', 'Joined 1 Dec 2026', '100 USDT', 'Purchases referred']]);
  assert.deepEqual(lines('Second tier'), [['Bo***b', 'Joined —', '0 USDT', 'Purchases referred']]);
});

test('with nobody and nothing yet, each list says so in one line', () => {
  const { view } = referrals();
  assert.ok(within(section(view, 'Direct referrals')).getByText('No one has joined with your link yet.'));
  assert.ok(within(section(view, 'Second tier')).getByText('No second-tier referrals yet.'));
  assert.ok(within(section(view, 'Commissions')).getByText('No commissions yet.'));
  assert.ok(!view.queryByRole('button', { name: /Older|First page|Show/ }));
});

test('a long list opens on request and closes again at its top', () => {
  const { view } = referrals({ summary: loaded({ ...verified, direct: people(9, 'Omar'), tier2: people(8, 'Layla') }) });
  const direct = section(view, 'Direct referrals'), names = () => direct.querySelectorAll('li').length;
  const all = within(direct).getByRole('button', { name: 'Show all 9' });
  assert.deepEqual([names(), all.getAttribute('aria-expanded')], [6, 'false']);
  assert.ok(document.getElementById(all.getAttribute('aria-controls')) === direct.querySelector('ul'));
  fireEvent.click(all);
  assert.deepEqual([names(), all.textContent, all.getAttribute('aria-expanded'), shown], [9, 'Show fewer', 'true', []]);
  fireEvent.click(all);
  assert.deepEqual([names(), all.textContent, all.getAttribute('aria-expanded'), shown], [6, 'Show all 9', 'false', ['Direct referrals']]);
  // A list that is only a little longer shows everyone at once.
  assert.equal(section(view, 'Second tier').querySelectorAll('li').length, 8);
  assert.ok(!within(section(view, 'Second tier')).queryByRole('button'));
});

// ---------- Commissions ----------
test('each commission shows its date, project, level, purchase, status and payout', () => {
  const { view } = referrals({ ledger: listOf(
    commission('c1', { ...inCash, status: 'PAID', paidAt: '2026-12-21T12:00:00Z' }),
    commission('c2', { ...inShares, level: 2, projectTitle: null }),
    commission('c3', { ...inShares, shareUnits: '100' }),
    commission('c4', { ...inShares, shareUnits: null }),
    commission('c5', { status: 'CANCELLED', baseUsdtMicros: null }),
  ) });
  const rows = rowsOf(view);
  assert.deepEqual(rows.map(row => part(row, 'what')), ['Portal ProjectDirect · 5 Dec 2026', 'ProjectSecond tier · 5 Dec 2026', 'Portal ProjectDirect · 5 Dec 2026', 'Portal ProjectDirect · 5 Dec 2026', 'Portal ProjectDirect · 5 Dec 2026']);
  assert.deepEqual(rows.map(row => part(row, 'base')), ['100 USDTPurchase', '100 USDTPurchase', '100 USDTPurchase', '100 USDTPurchase', '—Purchase']);
  assert.deepEqual(rows.map(row => part(row, 'pays')), ['15 USDT in cashPayout', '1.2 sharesPayout', '1 sharePayout', '30 USDT in sharesPayout', '—Payout']);
  assert.ok(!view.queryByRole('button', { name: /^Take / }));
});

test('both choices say what they are worth, look the same, and are named after their commission', () => {
  const { view } = referrals({ ledger: listOf(commission('c1'), commission('c2', { projectTitle: null, sharesValueUsdtMicros: null, cashUsdtMicros: null })) });
  const [known, unknown] = rowsOf(view);
  assert.ok(within(known).getByRole('list', { name: 'Choose how you are paid' }));
  const [shares, cash] = within(known).getAllByRole('button');
  assert.deepEqual([shares.getAttribute('aria-label'), cash.getAttribute('aria-label')], ['Take 30 USDT in shares for Portal Project commission of 5 Dec 2026', 'Take 15 USDT cash for Portal Project commission of 5 Dec 2026']);
  assert.deepEqual([shares.textContent, cash.textContent], ['Take 30 USDT in shares', 'Take 15 USDT cash']);
  assert.deepEqual([shares.getAttribute('title'), cash.getAttribute('title')], [null, null]);
  assert.equal(shares.className, cash.className);
  assert.ok(within(known).getByText('Shares: 30 USDT worth (30%)'));
  assert.ok(within(known).getByText('Cash: 15 USDT (15%)'));
  assert.equal(part(known, 'pays'), null);
  // An amount that is not known is left out of the button, never shown as 0.
  assert.deepEqual(within(unknown).getAllByRole('button').map(button => [button.textContent, button.getAttribute('aria-label')]), [['Take shares', 'Take shares for project commission of 5 Dec 2026'], ['Take cash', 'Take cash for project commission of 5 Dec 2026']]);
  assert.ok(within(unknown).getByText('Shares: — worth (30%)'));
  cleanup();
  const [cents] = rowsOf(referrals({ ledger: listOf(commission('c1', { baseUsdtMicros: '150500000', sharesValueUsdtMicros: '45150000', cashUsdtMicros: '22500000' })) }).view);
  assert.deepEqual([part(cents, 'base'), ...within(cents).getAllByRole('button').map(button => button.textContent)], ['150.50 USDTPurchase', 'Take 45.15 USDT in shares', 'Take 22.50 USDT cash']);
});

test('a commission that waits for a choice is announced at the top, with the way down to it', async () => {
  const jump = view => view.queryByRole('link', { name: /^Choose shares or cash for your / });
  const { view } = referrals({ ledger: listOf(commission('c1'), commission('c2', inCash)), api: async () => commission('c1', inCash) });
  assert.equal(jump(view).textContent, 'Choose shares or cash for your commission');
  assert.equal(view.container.querySelector(jump(view).getAttribute('href')), section(view, 'Commissions'));
  choose(view, 'Take 15 USDT cash'); await act(async () => { fireEvent.click(confirmIn(view.getByRole('dialog'))); });
  assert.equal(jump(view), null, 'nothing left to choose'); cleanup();
  assert.equal(jump(referrals({ ledger: listOf(commission('c1'), commission('c2')) }).view).textContent, 'Choose shares or cash for your commissions'); cleanup();
  for (const ledger of [listOf(commission('c1', inCash), commission('c2', { status: 'CANCELLED' })), listOf(), loading, failed()]) { assert.equal(jump(referrals({ ledger }).view), null); cleanup(); }
});

test('commission statuses are plain and dates read like "21 Dec 2026"', () => {
  const { view } = referrals({ ledger: listOf(
    commission('pending', { payableAfter: '2026-12-21T12:00:00Z' }),
    commission('held', { ...inShares, payableAfter: at(10) }),
    commission('due', { ...inShares, payableAfter: at(-1) }),
    commission('sent', { ...inCash, cashClaimStatus: 'PROCESSED', payableAfter: at(10) }),
    commission('paid', { ...inCash, status: 'PAID', cashClaimStatus: 'COMPLETED', paidAt: '2027-01-03T12:00:00Z' }),
    commission('undated', { ...inCash, status: 'PAID' }),
    commission('settled', { ...inCash, cashClaimStatus: 'COMPLETED' }),
    commission('gone', { status: 'CANCELLED' }),
  ) });
  assert.deepEqual(rowsOf(view).map(row => part(row, 'status')), ['Choose nowPaid from 21 Dec 2026', `Waiting for hold to endPaid from ${day(at(10))}`, 'Being paid', 'Being paid', 'Paid on 3 Jan 2027', 'Paid', 'Paid', 'Cancelled']);
  for (const old of [/Payable after/, /Cash payment sent/, /Cash paid/, /Choose shares or cash$/, /\d+\/\d+\/\d{4}/]) assert.doesNotMatch(view.container.textContent, old);
});

test('a rejected cash payment shows the backend reason with a Support link, and nothing extra without one', () => {
  const rejected = { ...inCash, cashClaimStatus: 'REJECTED' };
  const { view, page } = referrals({ ledger: listOf(commission('r1', { ...rejected, cashClaimRejectionReason: '  Bank details could not be confirmed  ' }), commission('r2', rejected)) });
  const [withReason, withoutReason] = rowsOf(view);
  assert.deepEqual([part(withReason, 'status'), part(withoutReason, 'status')], ['Cash payment rejected', 'Cash payment rejected']);
  assert.equal(part(withReason, 'why'), 'Reason: Bank details could not be confirmed · Contact Support');
  assert.equal(within(withReason).getByRole('link', { name: 'Contact Support' }).getAttribute('href'), '/invest/support');
  assert.equal(part(withoutReason, 'why'), null);
  assert.ok(!within(withoutReason).queryByRole('link'));
  assert.equal(page.rejectionReason(commission('x', { ...rejected, cashClaimRejectionReason: '   ' })), null);
  assert.equal(page.rejectionReason(commission('x', { ...rejected, cashClaimRejectionReason: 'a'.repeat(900) })).length, 500);
  assert.equal(page.rejectionReason(commission('x', { status: 'CANCELLED', cashClaimStatus: 'REJECTED', cashClaimRejectionReason: 'Order refunded' })), 'Order refunded');
  assert.equal(page.rejectionReason(commission('x', { status: 'APPROVED', cashClaimStatus: 'PENDING', cashClaimRejectionReason: 'stale' })), null);
});

// ---------- Making the choice ----------
test('taking cash asks once, sends one request and locks the row', async () => {
  let answer, read = 0;
  const { view, calls, notices } = referrals({
    ledger: loaded({ items: [commission('c1'), commission('c2', { ...inShares, level: 2 })], nextCursor: null }, { mutate: async () => { read++; } }),
    api: () => new Promise(resolve => { answer = resolve; }),
  });
  choose(view, 'Take 15 USDT cash');
  const dialog = view.getByRole('dialog', { name: 'Take cash' });
  assert.match(dialog.textContent, /You will receive 15 USDT in cash \(15%\) for this commission on Portal Project\..*This choice is final and cannot be changed\./);
  assert.match(dialog.textContent, /paid by the reSystem team after the hold\. Its status changes to Paid here/);
  assert.equal(calls.length, 0);
  const confirm = confirmIn(dialog);
  assert.deepEqual([confirm.textContent, confirm.disabled], ['Take cash', false]);
  // Two clicks before the button can react are still one choice.
  act(() => { confirm.click(); confirm.click(); });
  assert.deepEqual([confirm.textContent, confirm.disabled, confirm.getAttribute('aria-busy')], ['Saving…', true, 'true']);
  await act(async () => answer(commission('c1', { ...inCash, payoutChainId: 97, cashClaimStatus: 'PENDING', payableAfter: at(10) })));
  assert.deepEqual(plain(calls), [['referral/commissions/c1/choice', { method: 'POST', body: { choice: 'CASH' } }]]);
  assert.ok(!view.queryByRole('dialog'));
  assert.deepEqual(notices, [['Saved. This commission will be paid in cash.', 'success']]);
  // The list still says "choose", but the saved choice already locks the row while it is read again.
  assert.deepEqual(rowsOf(view).map(row => part(row, 'pays')), ['15 USDT in cashPayout', '1.2 sharesPayout']);
  assert.match(part(rowsOf(view)[0], 'status'), /^Waiting for hold to end/);
  assert.ok(!view.queryByRole('button', { name: /^Take / }));
  assert.equal(read, 1);
});

test('taking shares says nothing about cash and sends the other choice', async () => {
  const { view, calls, notices } = referrals({ ledger: listOf(commission('c1')), api: async () => commission('c1', inShares) });
  choose(view, 'Take 30 USDT in shares');
  const dialog = view.getByRole('dialog', { name: 'Take shares' });
  assert.match(dialog.textContent, /You will receive 30 USDT in shares \(30%\) for this commission on Portal Project\./);
  assert.match(dialog.textContent, /This choice is final and cannot be changed\./);
  assert.doesNotMatch(dialog.textContent, /reSystem team/);
  fireEvent.click(confirmIn(dialog));
  await waitFor(() => assert.ok(!view.queryByRole('dialog')));
  assert.deepEqual(plain(calls), [['referral/commissions/c1/choice', { method: 'POST', body: { choice: 'SHARES' } }]]);
  assert.deepEqual(notices, [['Saved. This commission will be paid in shares.', 'success']]);
  assert.equal(part(rowsOf(view)[0], 'pays'), '1.2 sharesPayout');
});

test('the dialog draws the rate of the choice as part of the purchase', () => {
  const drawn = [];
  const Holding = ({ total, reserved, shares }) => { drawn.push([total, reserved, shares]); return null; };
  const { view } = referrals({ ledger: listOf(commission('c1', { cashRateBps: 1250 })), mocks: { '../blocks/Holding': { Holding } } });
  choose(view, 'Take 30 USDT in shares');
  assert.deepEqual(drawn, [[100, 0, 30]]);
  assert.equal(view.getByRole('dialog').querySelector('figcaption').textContent, 'One block is 1% of the 100 USDT purchase. Yours are blue.');
  fireEvent.click(view.getByRole('button', { name: 'Close dialog' }));
  choose(view, 'Take 15 USDT cash');
  assert.deepEqual(drawn[1], [100, 0, 12.5]);
});

test('amounts the backend does not know stay a dash in the dialog', () => {
  const { view } = referrals({ ledger: listOf(commission('c1', { projectTitle: null, baseUsdtMicros: null, sharesValueUsdtMicros: null })) });
  choose(view, 'Take shares');
  const dialog = view.getByRole('dialog', { name: 'Take shares' });
  assert.match(dialog.textContent, /You will receive — in shares \(30%\) for this commission\./);
  assert.equal(dialog.querySelector('figcaption').textContent, 'One block is 1% of the purchase. Yours are blue.');
});

test('closing the dialog sends nothing and leaves the choice open', () => {
  const { view, calls, notices } = referrals({ ledger: listOf(commission('c1')) });
  choose(view, 'Take 15 USDT cash');
  fireEvent.click(view.getByRole('button', { name: 'Close dialog' }));
  assert.ok(!view.queryByRole('dialog'));
  assert.deepEqual([calls, notices], [[], []]);
  assert.equal(within(rowsOf(view)[0]).getAllByRole('button').length, 2);
});

test('a refused choice stays open with the backend message, reads the list again and can be retried', async () => {
  let read = 0, refuse = true;
  const { view, calls, notices } = referrals({
    ledger: loaded({ items: [commission('c1')], nextCursor: null }, { mutate: async () => { read++; } }),
    api: async () => { if (refuse) throw new Error('This commission choice is already saved'); return commission('c1', inShares); },
  });
  choose(view, 'Take 30 USDT in shares');
  const dialog = view.getByRole('dialog', { name: 'Take shares' });
  fireEvent.click(confirmIn(dialog));
  assert.equal((await within(dialog).findByRole('alert')).textContent, 'This commission choice is already saved');
  assert.deepEqual([calls.length, read, notices], [1, 1, []]);
  assert.deepEqual([confirmIn(dialog).textContent, confirmIn(dialog).disabled], ['Take shares', false]);
  assert.ok(view.getByText('No one has joined with your link yet.'));
  refuse = false;
  fireEvent.click(confirmIn(dialog));
  await waitFor(() => assert.ok(!view.queryByRole('dialog')));
  assert.equal(calls.length, 2);
  assert.equal(part(rowsOf(view)[0], 'pays'), '1.2 sharesPayout');
});

test('a choice that fails after its dialog was closed is still reported', async () => {
  let fail;
  const { view, notices } = referrals({ ledger: listOf(commission('c1')), api: () => new Promise((_, reject) => { fail = reject; }) });
  choose(view, 'Take 15 USDT cash');
  fireEvent.click(confirmIn(view.getByRole('dialog')));
  fireEvent.click(view.getByRole('button', { name: 'Close dialog' }));
  await act(async () => fail(new Error('The response was interrupted.')));
  assert.deepEqual(notices, [['The response was interrupted.', undefined]]);
  assert.equal(within(rowsOf(view)[0]).getAllByRole('button').length, 2);
});

// ---------- Loading, failures and older pages ----------
test('while the answers load, the page says so and claims nothing', () => {
  const { view } = referrals({ summary: loading, ledger: loading });
  assert.deepEqual(view.getAllByRole('status').map(line => line.textContent), ['Loading your referrals…']);
  assert.ok(view.getByRole('heading', { name: 'Referrals', level: 1 }));
  assert.doesNotMatch(view.container.textContent, /No one has joined|No commissions yet|Each block is|Your referral code|appears once/);
  cleanup();
  // Commissions that arrive first wait for the lists above them, so nothing moves under the investor's finger.
  assert.ok(!referrals({ summary: loading, ledger: listOf(commission('c1')) }).view.queryByRole('heading', { name: 'Commissions' }));
  cleanup();
  const later = referrals({ ledger: loading }).view;
  assert.deepEqual(within(section(later, 'Commissions')).getAllByRole('status').map(line => line.textContent), ['Loading your commissions…']);
  assert.ok(later.getByRole('button', { name: 'Copy link' }));
});

test('when both referral requests fail there is one error, and its Retry reloads both', () => {
  const retried = [];
  const { view } = referrals({ summary: failed('We could not load this right now.', async () => { retried.push('summary'); }), ledger: failed('We could not load this right now.', async () => { retried.push('ledger'); }) });
  assert.equal(view.getAllByRole('alert').length, 1);
  assert.ok(view.getByText('We could not load this right now.'));
  assert.ok(!view.queryByRole('heading', { name: 'Commissions' }));
  fireEvent.click(view.getByRole('button', { name: 'Retry' }));
  assert.deepEqual(retried, ['summary', 'ledger']);
});

test('when one request fails, the other part stays usable and only the failed one is retried', () => {
  const retried = [];
  const noCode = referrals({ summary: failed('No summary.', async () => { retried.push('summary'); }), ledger: listOf(commission('c1')) }).view;
  assert.equal(noCode.getByRole('alert').querySelector('p').textContent, 'No summary.');
  assert.equal(rowsOf(noCode).length, 1);
  assert.ok(!noCode.queryByRole('heading', { name: 'Second tier' }));
  fireEvent.click(noCode.getByRole('button', { name: 'Retry' }));
  assert.deepEqual(retried, ['summary']);
  cleanup();
  const noLedger = referrals({ ledger: failed('No ledger.', async () => { retried.push('ledger'); }) }).view;
  assert.ok(noLedger.getByRole('button', { name: 'Copy link' }));
  const error = within(section(noLedger, 'Commissions')).getByRole('alert');
  assert.equal(error.querySelector('p').textContent, 'No ledger.');
  assert.doesNotMatch(noLedger.container.textContent, /No commissions yet/);
  fireEvent.click(within(error).getByRole('button', { name: 'Retry' }));
  assert.deepEqual(retried, ['summary', 'ledger']);
});

test('an answer that could not be refreshed is not shown next to its error', () => {
  const late = data => loaded(data, { error: new Error('We could not load this right now.') });
  const { view } = referrals({ summary: late({ ...verified, direct: people(2, 'Omar') }), ledger: listOf() });
  for (const old of ['ABCD2345', LINK, 'Omar 1', '2 direct']) assert.ok(!view.queryByText(old), old);
  assert.ok(within(section(view, 'Commissions')).getByText('No commissions yet.'));
  cleanup();
  const { view: ledger } = referrals({ ledger: late({ items: [commission('c1')], nextCursor: 'next' }) });
  assert.equal(rowsOf(ledger).length, 0);
  assert.ok(!ledger.queryByRole('button', { name: /Older|First page/ }));
  assert.equal(ledger.getAllByRole('alert').length, 1);
});

test('older commissions open page by page from the top of the list, and First page leads back', () => {
  const second = 'referral/commissions?cursor=a%2Bb%3D2%26c';
  const { view, asked } = referrals({
    ledger: loaded({ items: [commission('new')], nextCursor: 'a+b=2&c' }),
    pages: { [second]: loaded({ items: [commission('old', { ...inShares, projectTitle: 'Older Project' })], nextCursor: null }) },
  });
  assert.ok(!view.queryByRole('button', { name: 'First page' }));
  fireEvent.click(view.getByRole('button', { name: 'Older commissions →' }));
  assert.ok(asked.has(second));
  assert.deepEqual(rowsOf(view).map(row => part(row, 'what')), ['Older ProjectDirect · 5 Dec 2026']);
  assert.ok(!view.queryByRole('button', { name: 'Older commissions →' }));
  assert.deepEqual(shown, ['Commissions']);
  fireEvent.click(view.getByRole('button', { name: 'First page' }));
  assert.deepEqual(rowsOf(view).map(row => part(row, 'what')), ['Portal ProjectDirect · 5 Dec 2026']);
  assert.ok(!view.queryByRole('button', { name: 'First page' }));
  assert.deepEqual(shown, ['Commissions', 'Commissions']);
});

test('First page also leads back from an older page that is loading, fails or is empty', () => {
  for (const [state, words] of [[loading, /Loading your commissions…/], [failed('No older page.'), /No older page\./], [listOf(), /No commissions yet\./]]) {
    const { view } = referrals({ ledger: loaded({ items: [commission('new')], nextCursor: 'next' }), pages: { 'referral/commissions?cursor=next': state } });
    fireEvent.click(view.getByRole('button', { name: 'Older commissions →' }));
    assert.match(section(view, 'Commissions').textContent, words);
    assert.equal(rowsOf(view).length, 0);
    fireEvent.click(view.getByRole('button', { name: 'First page' }));
    assert.equal(rowsOf(view).length, 1);
    cleanup();
  }
});
