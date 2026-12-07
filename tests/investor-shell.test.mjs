import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import React from 'react';
import { clientRenderer } from './client-renderer.mjs';
import { KYC_NOTICE } from '../src/lib/platform/portal.ts';

// Shared investor shell (approved audit items Q1, Q3, Q14, Q15, Q17, Q24, Q2, L5, L6).
const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'https://investor.example.invalid' });
for (const [key, value] of Object.entries({ window: dom.window, self: dom.window, document: dom.window.document, navigator: dom.window.navigator, HTMLElement: dom.window.HTMLElement })) Object.defineProperty(globalThis, key, { value, configurable: true });
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const { act, cleanup, fireEvent, render, waitFor } = await import('@testing-library/react');
const originalFetch = globalThis.fetch;
afterEach(() => { cleanup(); globalThis.fetch = originalFetch; });

const wallet = '0x' + '1'.repeat(40);
const reid = 'https://app.reidentity.example';
// next/link without its prefetch prop, so the DOM gets only real anchor attributes.
const link = ({ href, children, ...rest }) => { delete rest.prefetch; return React.createElement('a', { href, ...rest }, children); };

function shell({ page = 'home', portal = true, live = true, kycStatus = 'not_requested', session = null, notifications = { data: { items: [], nextCursor: null } }, api = async () => ({}) } = {}) {
  const notices = [];
  const ui = clientRenderer({
    './PlatformProvider': {
      usePlatform: () => ({ user: { id: 'u1', name: 'Synthetic QA', wallet, kycStatus }, live, portal, session, approvalOrigin: reid, prefetch() {}, notify: (message, options) => notices.push({ message, kind: options?.kind ?? 'error' }) }),
      useResource: () => ({ mutate: async () => {}, ...notifications }),
    },
    '../ActionFeedback': { useActionFeedback: () => ({ notify: (message, options) => notices.push({ message, kind: options?.kind ?? 'error' }), registerDialog: () => () => {}, available: true }) },
    'next/image': props => React.createElement('img', { alt: props.alt }),
    'next/navigation': { usePathname: () => `/invest/${page}`, useRouter: () => ({ replace() {}, refresh() {} }) },
    'next/link': link,
    '@/components/Logo': { Logo: () => null },
    '@/lib/platform/client': { api },
  }).load('src/components/invest/InvestorUI.tsx');
  const view = render(React.createElement(ui.InvestorShell, { title: 'Home', subtitle: 'x', page }, React.createElement('p', null, 'page body')));
  return { view, notices, ui };
}
const openAccount = view => fireEvent.click(view.getByRole('button', { name: 'Account menu for Synthetic QA' }));

test('Q1/Q15: the header says the networks are test networks and never shows "INFRA coming soon"', () => {
  const { view } = shell();
  const pill = view.container.querySelector('.iv-network');
  assert.equal(pill.textContent, 'Test network · BNB · Ethereum · TRON');
  assert.match(pill.getAttribute('title'), /^Test networks: BNB Smart Chain testnet, Ethereum Sepolia and TRON Nile\. Send test USDT only\.$/);
  openAccount(view);
  assert.ok(view.container.querySelector('.iv-popover').textContent.includes('Test network · BNB · Ethereum · TRON'));
  assert.doesNotMatch(view.container.innerHTML, /INFRA|coming soon|testnets/i);
  assert.doesNotMatch(readFileSync(new URL('../src/components/invest/InvestorUI.tsx', import.meta.url), 'utf8'), /INFRA/);
});

test('Q3: the account menu uses plain verification labels', () => {
  const cases = [
    [{ kycStatus: 'approved' }, 'Verified'],
    [{ kycStatus: 'pending' }, 'Verification in progress'],
    [{ kycStatus: 'rejected' }, 'Verification declined – contact Support'],
    [{ kycStatus: 'not_requested' }, 'Not verified – verify in reID to buy'],
    [{ kycStatus: 'incomplete' }, 'Not verified – verify in reID to buy'],
    // The live session status wins over the sign-in snapshot.
    [{ kycStatus: 'not_requested', session: { user: { kycStatus: 'approved' } } }, 'Verified'],
    // When the backend says KYC is not required, or the portal is off with today's backend, nothing asks to verify.
    [{ kycStatus: 'not_requested', session: { user: { kycStatus: 'not_requested', kycRequired: false } } }, 'Not verified'],
    [{ kycStatus: 'not_requested', portal: false }, 'Not verified'],
    [{ kycStatus: 'pending', portal: false, session: { user: { kycStatus: 'pending', kycRequired: true } } }, 'Verification in progress'],
  ];
  for (const [options, label] of cases) {
    const { view } = shell(options);
    openAccount(view);
    const menu = view.container.querySelector('.iv-popover');
    assert.ok([...menu.querySelectorAll('p')].some(p => p.textContent === label), `${JSON.stringify(options)} → ${label}`);
    assert.doesNotMatch(menu.textContent, /Verification: |not_requested|incomplete/);
    cleanup();
  }
});

test('Q3: Home shows the existing KYC notice in the existing banner style only while verification is needed', () => {
  const { view } = shell();
  const banner = [...view.container.querySelectorAll('.iv-service-banner')];
  assert.equal(banner.length, 1);
  assert.ok(banner[0].textContent.startsWith(KYC_NOTICE));
  const verify = banner[0].querySelector('a');
  assert.equal(verify.textContent, 'Verify in reID ↗');
  assert.equal(verify.getAttribute('href'), reid);
  assert.equal(verify.getAttribute('target'), '_blank');
  assert.match(verify.getAttribute('rel'), /noopener/);
  cleanup();
  for (const options of [{ page: 'wallet' }, { kycStatus: 'approved' }, { portal: false }, { session: { user: { kycStatus: 'pending', kycRequired: false } } }]) {
    const other = shell(options).view;
    assert.equal(other.container.querySelector('.iv-service-banner'), null, JSON.stringify(options));
    cleanup();
  }
});

test('Q14: the unavailable banner is plain, and the KYC notice never stacks on it', () => {
  const { view } = shell({ live: false });
  const banners = [...view.container.querySelectorAll('.iv-service-banner')];
  assert.deepEqual(banners.map(b => b.textContent), ['Investing is temporarily unavailable. Contact Support if this continues.']);
  assert.doesNotMatch(view.container.textContent, /backend|not configured|Read-only/);
});

test('Q24: the bell and account button announce what they are; the unread dot is announced', () => {
  const items = [{ id: 'n1', title: 'Purchase confirmed', body: 'Your shares are in your wallet.', href: '/transactions/t1', readAt: null }, { id: 'n2', title: 'Ticket answered', body: 'Support replied.', href: '/support/s1', readAt: null }, { id: 'n3', title: 'Old', body: 'Read.', href: '/projects/p1', readAt: '2026-12-01T00:00:00.000Z' }];
  const { view } = shell({ notifications: { data: { items, nextCursor: null } } });
  assert.ok(view.getByRole('button', { name: 'Notifications, 2 unread' }));
  assert.ok(view.getByRole('button', { name: 'Account menu for Synthetic QA' }));
  cleanup();
  assert.ok(shell().view.getByRole('button', { name: 'Notifications' }));
});

test('Q24: opening a popover moves focus into it and Escape returns it to the button', async () => {
  const { view } = shell();
  const account = view.getByRole('button', { name: 'Account menu for Synthetic QA' });
  account.focus(); fireEvent.click(account);
  await waitFor(() => assert.equal(document.activeElement?.textContent, 'Resale marketplace'));
  assert.ok(view.container.querySelector('.iv-popover').contains(document.activeElement));
  fireEvent.keyDown(document, { key: 'Escape' });
  assert.equal(document.activeElement, account);
  const bell = view.getByRole('button', { name: 'Notifications' });
  fireEvent.click(bell);
  await waitFor(() => assert.equal(document.activeElement?.textContent, 'View all notifications →'));
  fireEvent.keyDown(document, { key: 'Escape' });
  assert.equal(document.activeElement, bell);
});

test('Q24: Mark read shows no toast; only a failure is reported', async () => {
  const calls = [];
  const items = [{ id: 'n1', title: 'Purchase confirmed', body: 'Done.', href: '/transactions/t1', readAt: null }];
  const { view, notices } = shell({ notifications: { data: { items, nextCursor: null }, mutate: async () => {} }, api: async (path, options) => { calls.push([path, options?.method]); return { items: [] }; } });
  fireEvent.click(view.getByRole('button', { name: 'Notifications, 1 unread' }));
  await act(async () => { fireEvent.click(view.getByRole('button', { name: 'Mark read' })); });
  assert.deepEqual(calls[0], ['notifications/n1/read', 'PATCH']);
  assert.deepEqual(notices, []);
  cleanup();
  const failing = shell({ notifications: { data: { items, nextCursor: null } }, api: async () => { throw new Error('offline'); } });
  fireEvent.click(failing.view.getByRole('button', { name: 'Notifications, 1 unread' }));
  await act(async () => { fireEvent.click(failing.view.getByRole('button', { name: 'Mark read' })); });
  assert.deepEqual(failing.notices, [{ message: 'Could not mark the notification as read.', kind: 'error' }]);
});

test('Q14: a notifications load failure is plain and offers Retry', async () => {
  let retried = 0;
  const { view } = shell({ notifications: { data: undefined, error: new Error('x'), mutate: async () => { retried += 1; } } });
  fireEvent.click(view.getByRole('button', { name: 'Notifications' }));
  assert.ok(view.getByText('We couldn’t load your notifications right now.'));
  fireEvent.click(view.getByRole('button', { name: 'Retry' }));
  assert.equal(retried, 1);
  cleanup();
  const offline = shell({ live: false, notifications: { data: undefined } }).view;
  fireEvent.click(offline.getByRole('button', { name: 'Notifications' }));
  assert.ok(offline.getByText('Notifications are unavailable right now.'));
  assert.doesNotMatch(offline.container.textContent, /not configured|Platform service/);
});

test('Q17: on a phone the tab strip scrolls so the current tab is visible', () => {
  const proto = window.HTMLElement.prototype;
  const saved = { scrollWidth: Object.getOwnPropertyDescriptor(proto, 'scrollWidth'), clientWidth: Object.getOwnPropertyDescriptor(proto, 'clientWidth'), rect: proto.getBoundingClientRect };
  try {
    Object.defineProperty(proto, 'scrollWidth', { configurable: true, get() { return this.tagName === 'NAV' ? 700 : 0; } });
    Object.defineProperty(proto, 'clientWidth', { configurable: true, get() { return this.tagName === 'NAV' ? 300 : 0; } });
    proto.getBoundingClientRect = function () {
      if (this.tagName === 'NAV') return { left: 10, right: 310, width: 300 };
      const index = [...this.parentElement.children].indexOf(this);
      return { left: 10 + index * 100 - (this.parentElement.scrollLeft || 0), right: 10 + index * 100 + 90 - (this.parentElement.scrollLeft || 0), width: 90 };
    };
    const support = shell({ page: 'support' }).view;
    const nav = support.getByRole('navigation', { name: 'Investor navigation' });
    // Support is the seventh tab (left 610): centred in the 300px strip.
    assert.equal(nav.scrollLeft, 600 - (300 - 90) / 2);
    cleanup();
    // A tab already in view does not move the strip.
    const home = shell({ page: 'home' }).view;
    assert.equal(home.getByRole('navigation', { name: 'Investor navigation' }).scrollLeft, 0);
  } finally {
    for (const key of ['scrollWidth', 'clientWidth']) if (saved[key]) Object.defineProperty(proto, key, saved[key]); else delete proto[key];
    proto.getBoundingClientRect = saved.rect;
  }
});

function dataState(props, { live = true } = {}) {
  const notices = [];
  const { DataState } = clientRenderer({
    './PlatformProvider': { usePlatform: () => ({ live }), useResource: () => ({}) },
    '../ActionFeedback': { useActionFeedback: () => ({ notify: message => notices.push(message), registerDialog: () => () => {}, available: true }) },
    'next/image': () => null, 'next/navigation': { usePathname: () => '/invest/home', useRouter: () => ({}) },
    'next/link': link, '@/components/Logo': { Logo: () => null }, '@/lib/platform/client': { api: async () => ({}) },
  }).load('src/components/invest/InvestorUI.tsx');
  return { view: render(React.createElement(DataState, props)), notices };
}
const failure = (message, status, transient = false) => Object.assign(new Error(message), { status, transient });

test('Q14: load failures are plain, shown once on the page, and offer Retry without leaving the page', () => {
  let retried = 0;
  const { view, notices } = dataState({ error: failure('We couldn’t reach reSystem. Check your connection and try again.', 503, true), onRetry: () => { retried += 1; } });
  const alert = view.getByRole('alert');
  assert.equal(alert.querySelector('p').textContent, 'We couldn’t load this right now. Your money stays in your reID wallet.');
  fireEvent.click(view.getByRole('button', { name: 'Retry' }));
  assert.equal(retried, 1);
  assert.equal(view.queryByText('Reconnect with reID'), null);
  assert.deepEqual(notices, [], 'no toast duplicates the inline error');
  cleanup();
  // A Support reference survives the plain wording.
  const referenced = dataState({ error: failure('reSystem is temporarily unavailable. Please try again shortly. Support reference: 12345678-1234-1234-1234-123456789abc.', 500, true) }).view;
  assert.equal(referenced.getByRole('alert').textContent, 'We couldn’t load this right now. Your money stays in your reID wallet. Support reference: 12345678-1234-1234-1234-123456789abc.');
  cleanup();
  // A specific, known reason is kept.
  const known = dataState({ error: failure('There are not enough shares left in this phase. Choose a smaller quantity.', 409), onRetry() {} }).view;
  assert.equal(known.getByRole('alert').querySelector('p').textContent, 'There are not enough shares left in this phase. Choose a smaller quantity.');
  assert.equal(known.queryByText('Reconnect with reID'), null);
});

test('Q14: "Reconnect with reID" appears only when the session has actually expired', () => {
  const { view } = dataState({ error: failure('Your session expired. Connect with reID again.', 401) });
  assert.equal(view.getByRole('link', { name: 'Reconnect with reID' }).getAttribute('href'), '/api/auth/reid/start');
  cleanup();
  const plain = dataState({ error: 'unknown' }).view;
  assert.equal(plain.getByRole('alert').textContent, 'We couldn’t load this right now. Your money stays in your reID wallet.');
  assert.equal(plain.queryByRole('link'), null);
});

test('Q14: loading and unavailable states use plain words, per screen when given', () => {
  assert.equal(dataState({ loading: true }).view.getByRole('status').textContent, 'Loading…');
  cleanup();
  assert.equal(dataState({ loading: true, label: 'Loading your balances…' }).view.getByRole('status').textContent, 'Loading your balances…');
  cleanup();
  assert.equal(dataState({ loading: true, publicView: true }).view.getByRole('status').textContent, 'Loading…');
  cleanup();
  assert.equal(dataState({ error: failure('x', 503, true), publicView: true }).view.getByRole('alert').textContent, 'We couldn’t load this right now. Please try again.');
  cleanup();
  const offline = dataState({ loading: true }, { live: false }).view;
  assert.equal(offline.container.textContent, 'This information is unavailable right now.');
  const source = readFileSync(new URL('../src/components/invest/InvestorUI.tsx', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /Loading verified data|platform service|backend is not configured|useFeedbackMessage/);
});

// ---------- Q11: the dialog follows a close the browser forces ----------
test('Q11: a cancel the browser allows goes to onClose; a forced close reaches onDismissed once; unmounting reports nothing', () => {
  const proto = window.HTMLDialogElement.prototype;
  const saved = { showModal: proto.showModal, close: proto.close };
  proto.showModal = function () { this.setAttribute('open', ''); };
  proto.close = function () { if (!this.hasAttribute('open')) return; this.removeAttribute('open'); this.dispatchEvent(new window.Event('close')); };
  try {
    const { ui } = shell();
    cleanup();
    const seen = [];
    const view = render(React.createElement(ui.Modal, { title: 'Buy 4 shares', guarded: true, onClose: () => seen.push('close'), onDismissed: () => seen.push('dismissed') }, React.createElement('p', null, 'body')));
    const dialog = view.container.querySelector('dialog');
    assert.equal(dialog.hasAttribute('open'), true);
    const allowed = new window.Event('cancel', { cancelable: true });
    dialog.dispatchEvent(allowed);
    assert.equal(allowed.defaultPrevented, true);
    assert.deepEqual(seen, ['close']);
    // Chromium: a repeated Escape with no user activation fires a cancel that cannot be prevented, then closes.
    dialog.dispatchEvent(new window.Event('cancel', { cancelable: false }));
    assert.deepEqual(seen, ['close'], 'the forced cancel is left to the close event');
    dialog.close();
    assert.deepEqual(seen, ['close', 'dismissed']);
    dialog.setAttribute('open', '');
    view.unmount();
    assert.deepEqual(seen, ['close', 'dismissed'], 'closing on unmount is not reported as dismissed');
  } finally { Object.assign(proto, saved); }
});
