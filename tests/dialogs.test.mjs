// What every page uses: dialogs and sheets, short messages, Copy, and the loading, empty and failed states.
// Approved items kept from the old screens: Q11, Q14.
import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import React from 'react';
import { clientRenderer } from './client-renderer.mjs';

const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'https://investor.example.invalid/invest/home' });
for (const [key, value] of Object.entries({ window: dom.window, self: dom.window, document: dom.window.document, navigator: dom.window.navigator, HTMLElement: dom.window.HTMLElement })) Object.defineProperty(globalThis, key, { value, configurable: true });
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const { act, cleanup, fireEvent, render, waitFor, within } = await import('@testing-library/react');
afterEach(() => { cleanup(); document.body.replaceChildren(); delete window.matchMedia; });
// jsdom has no pointer events either: these carry what a finger would.
window.PointerEvent ??= class PointerEvent extends window.MouseEvent { constructor(type, init) { super(type, init); this.pointerId = init?.pointerId ?? 0; } };

// jsdom has no modal dialogs. These two do what a browser does: focus goes to the first thing in the dialog that can
// take it, and back to where it was when the dialog closes. The close event comes a moment later.
const cameFrom = new WeakMap();
Object.assign(dom.window.HTMLDialogElement.prototype, {
  showModal() {
    if (this.open) throw new Error('The dialog is already open.');
    cameFrom.set(this, document.activeElement);
    this.setAttribute('open', '');
    (this.querySelector('a[href],button:not([disabled]),input,select,textarea,[tabindex]') ?? this).focus();
  },
  close() {
    if (!this.open) return;
    this.removeAttribute('open');
    cameFrom.get(this)?.focus?.();
    setTimeout(() => this.dispatchEvent(new window.Event('close')));
  },
});
const later = (ms = 5) => new Promise(resolve => setTimeout(resolve, ms));
/** What the browser does with Escape: ask first, then close unless that was refused. Chromium cannot be refused twice in a row. */
async function escape(dialog, cancelable = true) {
  const cancel = new window.Event('cancel', { cancelable });
  await act(async () => { dialog.dispatchEvent(cancel); if (!cancel.defaultPrevented) dialog.close(); await later(); });
  return cancel.defaultPrevented;
}
/** Time that only passes when a test says so. */
function stopwatch() {
  let now = 0, id = 0; const timers = new Map();
  return {
    timers,
    clock: { setTimeout: (run, delay) => { timers.set(++id, { run, at: now + delay }); return id; }, clearTimeout: key => { timers.delete(key); } },
    advance: async ms => { now += ms; await act(async () => { for (const [key, timer] of [...timers]) if (timer.at <= now) { timers.delete(key); timer.run(); } }); },
  };
}
const frames = { requestAnimationFrame: run => setTimeout(run, 0), cancelAnimationFrame: id => clearTimeout(id) };
const h = React.createElement;
const user = { id: 'synthetic-investor', name: 'Synthetic QA', wallet: `0x${'1'.repeat(40)}`, kycStatus: 'not_requested' };
const link = ({ href, children, ...rest }) => { delete rest.prefetch; return h('a', { href, ...rest }, children); };
const kit = (clock = {}) => clientRenderer({ 'next/link': link }, {}, clock, frames);
const locked = () => document.documentElement.dataset.sheet === '';

// ---------- Dialogs that are open while they are on the page ----------
function modal(props = {}, body = h('p', null, 'body')) {
  const seen = [], { Modal } = kit().load('src/components/invest/Modal.tsx');
  const page = document.createElement('input'); document.body.append(page); page.focus();
  const view = render(h(Modal, { title: 'Buy 4 shares', onClose: () => seen.push('close'), ...props }, body));
  return { view, seen, page, dialog: view.getByRole('dialog', { name: 'Buy 4 shares' }), leave: () => act(async () => { view.unmount(); page.remove(); await later(); }) };
}

test('a dialog is named by its title, takes the focus, keeps the page behind still, and gives both back', async () => {
  const { view, seen, page, dialog, leave } = modal();
  assert.equal(within(dialog).getByRole('heading', { level: 2 }).textContent, 'Buy 4 shares');
  assert.ok(dialog.contains(document.activeElement));
  assert.ok(locked());
  fireEvent.click(view.getByText('body'));
  assert.deepEqual(seen, [], 'a tap inside is not a tap outside');
  fireEvent.click(view.getByRole('button', { name: 'Close dialog' }));
  fireEvent.click(dialog);
  assert.deepEqual(seen, ['close', 'close']);
  view.unmount();
  assert.ok(document.activeElement === page);
  assert.ok(!locked());
  await leave();
});

test('Escape asks the page to close; a close the browser forces is reported once; leaving reports nothing (Q11)', async () => {
  const { seen, dialog, leave } = modal({ guarded: true, onDismissed: () => seen.push('dismissed') });
  assert.equal(await escape(dialog), true, 'the dialog stays until the page has decided');
  assert.equal(dialog.open, true);
  assert.deepEqual(seen, ['close']);
  // Chromium: a repeated Escape with no user activation fires a cancel that cannot be prevented, then closes.
  assert.equal(await escape(dialog, false), false);
  assert.deepEqual(seen, ['close', 'dismissed'], 'the forced cancel is left to the close event');
  dialog.showModal();
  await leave();
  assert.equal(dialog.open, false);
  assert.deepEqual(seen, ['close', 'dismissed'], 'closing on unmount is not reported as dismissed');
  // Without its own answer to that, the page is asked to close as usual.
  const plain = modal();
  await escape(plain.dialog, false);
  assert.deepEqual(plain.seen, ['close']);
  await plain.leave();
});

const pull = async (handle, distance, ms = 0, end = 'pointerUp') => {
  fireEvent.pointerDown(handle, { pointerId: 1, clientY: 100 });
  fireEvent.pointerMove(handle, { pointerId: 1, clientY: 100 + distance });
  if (ms) await later(ms);
  fireEvent[end](handle, { pointerId: 1, clientY: 100 + distance });
};

test('a guarded dialog is not lost by a tap outside or a pull down, only by its own buttons and Escape', async () => {
  const { view, seen, dialog, leave } = modal({ guarded: true });
  fireEvent.click(dialog);
  await pull(view.getByRole('heading').parentElement, 400);
  assert.deepEqual(seen, []);
  fireEvent.click(view.getByRole('button', { name: 'Close dialog' }));
  await escape(dialog);
  assert.deepEqual(seen, ['close', 'close']);
  await leave();
  const open = modal();
  await pull(open.view.getByRole('heading').parentElement, 400);
  assert.deepEqual(open.seen, ['close'], 'any other dialog can be pulled down');
  await open.leave();
});

test('what happens inside a dialog does not close it: a cancelled file choice, or a late event from before', async () => {
  const { view, seen, dialog, leave } = modal({}, h('input', { type: 'file', 'aria-label': 'Attachment' }));
  const cancelled = new window.Event('cancel', { bubbles: true });
  fireEvent(view.getByLabelText('Attachment'), cancelled);
  // React runs effects twice while developing: the close event of the first round arrives when the dialog is open again.
  fireEvent(dialog, new window.Event('close'));
  assert.deepEqual(seen, []);
  await leave();
});

// ---------- Sheets that stay on the page and open and close ----------
function sheet({ clock, wide = false, inside } = {}) {
  if (wide) window.matchMedia = query => ({ matches: /min-width: 900px/.test(query) });
  const runtime = kit(clock), { Sheet } = runtime.load('src/components/blocks/Sheet.tsx');
  let set; const asked = [];
  function Page() {
    const [open, setOpen] = React.useState(false); set = setOpen;
    return h(React.Fragment, null, h('button', { onClick: () => setOpen(true) }, 'Open'), h(Sheet, { open, onClose: () => { asked.push('close'); setOpen(false); }, title: 'Account', footer: h('button', null, 'Sign out') }, inside?.(runtime) ?? h('p', null, 'body')));
  }
  const view = render(h(Page));
  const button = view.getByRole('button', { name: 'Open' }), dialog = view.container.querySelector('dialog');
  return { view, dialog, button, asked, set: open => act(() => set(open)), open: () => { button.focus(); fireEvent.click(button); } };
}

test('a sheet shows its way out before it closes, and can be opened again in between', async () => {
  const time = stopwatch(), { view, dialog, button, asked, open, set } = sheet(time);
  assert.ok(!view.queryByRole('dialog'));
  assert.equal(time.timers.size, 0);
  open();
  assert.ok(view.getByRole('dialog', { name: 'Account' }));
  assert.ok(within(dialog).getByRole('button', { name: 'Sign out' }));
  await waitFor(() => assert.equal(dialog.dataset.open, ''));
  assert.ok(locked());
  fireEvent.click(view.getByRole('button', { name: 'Close' }));
  assert.equal(dialog.dataset.open, undefined);
  assert.equal(dialog.open, true, 'it stays until it has moved away');
  assert.ok(!locked(), 'the page can be scrolled at once');
  await time.advance(200);
  open();
  assert.equal(dialog.dataset.open, '');
  await time.advance(1000);
  assert.equal(dialog.open, true, 'the earlier close is forgotten');
  set(false);
  await time.advance(340);
  assert.equal(dialog.open, false);
  assert.ok(document.activeElement === button);
  assert.deepEqual(asked, ['close']);
});

test('when the browser closes a sheet by itself, the page knows, and the same button opens it again', async () => {
  const time = stopwatch(), { dialog, asked, open } = sheet(time);
  open();
  await escape(dialog, false);
  assert.equal(dialog.open, false);
  assert.deepEqual(asked, ['close']);
  assert.ok(!locked());
  open();
  assert.equal(dialog.open, true);
});

test('on phones a long or a quick pull down closes a sheet, and a short one lets it spring back', async () => {
  const time = stopwatch(), { view, dialog, asked, open, set } = sheet(time);
  open();
  const head = view.getByRole('heading', { name: 'Account' }).parentElement;
  fireEvent.pointerDown(head, { pointerId: 1, clientY: 100 });
  fireEvent.pointerMove(head, { pointerId: 1, clientY: 150 });
  assert.equal(dialog.dataset.drag, '');
  assert.equal(dialog.style.getPropertyValue('--drag'), '50px', 'the sheet follows the finger');
  fireEvent.pointerMove(head, { pointerId: 1, clientY: 60 });
  assert.equal(dialog.style.getPropertyValue('--drag'), '0px', 'but never above its place');
  await later(120);
  fireEvent.pointerUp(head, { pointerId: 1, clientY: 150 });
  assert.deepEqual([asked.length, dialog.dataset.drag, dialog.style.getPropertyValue('--drag')], [0, undefined, '0px']);
  await pull(head, 400, 0, 'pointerCancel');
  assert.equal(asked.length, 0, 'a pull the system takes over is not a decision');
  await pull(view.getByRole('button', { name: 'Close' }), 400);
  assert.equal(asked.length, 0, 'a press on a button is not a pull');
  await pull(head, 60);
  assert.equal(asked.length, 1, 'quick');
  set(true);
  await pull(head, 140, 250);
  assert.equal(asked.length, 2, 'long');
  cleanup();
  const wide = sheet({ ...stopwatch(), wide: true });
  wide.open();
  await pull(wide.view.getByRole('heading', { name: 'Account' }).parentElement, 400);
  assert.equal(wide.asked.length, 0, 'a side panel does not move');
});

test('a dialog inside a sheet closes on its own, and the page stays still until both are gone', async () => {
  let set;
  function Inner({ runtime }) {
    const { Modal } = runtime.load('src/components/invest/Modal.tsx');
    const [open, setOpen] = React.useState(true); set = setOpen;
    return open ? h(Modal, { title: 'Confirm', onClose: () => setOpen(false) }, 'Sure?') : h('p', null, 'Asked');
  }
  const time = stopwatch(), { view, dialog, asked, open } = sheet({ ...time, inside: runtime => h(Inner, { runtime }) });
  open();
  await escape(view.getByRole('dialog', { name: 'Confirm' }));
  assert.ok(view.getByText('Asked'));
  act(() => set(true));
  await escape(view.getByRole('dialog', { name: 'Confirm' }), false);
  assert.ok(view.getByText('Asked'));
  assert.deepEqual(asked, []);
  assert.equal(dialog.open, true);
  assert.ok(locked());
  await escape(dialog);
  await time.advance(340);
  assert.equal(dialog.open, false);
  assert.ok(!locked());
});

test('two locks need two releases, and releasing twice counts once', () => {
  const { lockPage } = kit().load('src/components/blocks/Sheet.tsx');
  const first = lockPage(), second = lockPage();
  first(); first();
  assert.ok(locked());
  second();
  assert.ok(!locked());
});

test('a page that is left closes its sheet, and does not bring it back when the investor returns', async () => {
  const { Sheet } = kit().load('src/components/blocks/Sheet.tsx');
  function Page() { const [open, setOpen] = React.useState(false); return h(React.Fragment, null, h('button', { onClick: () => setOpen(true) }, 'Open'), h(Sheet, { open, onClose: () => setOpen(false), title: 'Filters' }, 'body')); }
  // Next keeps the last pages in the background like this.
  const tree = mode => h(React.Activity, { mode }, h(Page));
  const view = render(tree('visible'));
  fireEvent.click(view.getByRole('button', { name: 'Open' }));
  const dialog = view.getByRole('dialog', { name: 'Filters' });
  await act(async () => { view.rerender(tree('hidden')); await later(); });
  assert.equal(dialog.open, false);
  assert.ok(!locked());
  await act(async () => { view.rerender(tree('visible')); await later(); });
  assert.equal(dialog.open, false);
  assert.ok(!locked());
  fireEvent.click(view.getByRole('button', { name: 'Open' }));
  assert.equal(dialog.open, true);
});

// ---------- Short messages ----------
test('success messages leave after 8 seconds, a new one starts again, errors stay, and a new session starts clean', async () => {
  const { timers, clock, advance } = stopwatch(), runtime = kit(clock);
  const { PlatformProvider, usePlatform } = runtime.load('src/components/invest/PlatformProvider.tsx');
  const { SESSION_EXPIRED_EVENT } = runtime.load('src/lib/platform/client.ts');
  let context;
  function Probe() { context = usePlatform(); return h('p', { 'data-testid': 'notice' }, context.notice); }
  const tree = actor => h(PlatformProvider, { user: actor, live: false, approvalOrigin: 'https://app.reidentity.example' }, h(Probe));
  const view = render(tree(user)), shown = () => view.getByTestId('notice').textContent;
  const notify = (message, options) => act(async () => context.notify(message, options));
  await notify('Deposit history refreshed.', { kind: 'success' });
  assert.equal(timers.size, 1);
  const first = [...timers.values()][0];
  await advance(7999);
  assert.equal(shown(), 'Deposit history refreshed.');
  await notify('Deposit history refreshed.', { kind: 'success' });
  assert.equal(timers.size, 1);
  await act(async () => first.run());
  assert.equal(shown(), 'Deposit history refreshed.', 'the first timer cannot take the second message away');
  await advance(7999);
  assert.equal(shown(), 'Deposit history refreshed.');
  await advance(1);
  assert.equal(shown(), '');
  assert.equal(timers.size, 0);
  await notify('Saved.', { kind: 'success' });
  await notify('Your request may already have reached the platform. Check Activity.');
  assert.equal(timers.size, 0);
  await advance(60000);
  assert.match(shown(), /Check Activity/);
  await notify('');
  assert.equal(shown(), '');
  await notify('Copied.', { kind: 'success' });
  view.rerender(tree({ ...user, id: 'synthetic-second-investor', wallet: `0x${'2'.repeat(40)}` }));
  assert.equal(shown(), '', 'nothing of the first investor is left for the second');
  assert.equal(timers.size, 0);
  await notify('Saved.', { kind: 'success' });
  await act(async () => { window.dispatchEvent(new window.Event(SESSION_EXPIRED_EVENT)); });
  assert.ok(view.getByRole('heading', { name: 'Your session has ended' }));
  assert.ok(!view.queryByRole('button', { name: 'Dismiss notification' }));
  assert.equal(timers.size, 0);
  view.unmount();
  const next = render(tree(user));
  await notify('Copied.', { kind: 'success' });
  assert.equal(timers.size, 1);
  next.unmount();
  assert.equal(timers.size, 0);
});

test('a message appears in the dialog on top, where it can be read and dismissed, and moves on when that closes', async () => {
  const time = stopwatch(), runtime = kit(time.clock);
  const { Modal } = runtime.load('src/components/invest/Modal.tsx'), { Sheet } = runtime.load('src/components/blocks/Sheet.tsx');
  const { ActionFeedbackProvider, useActionFeedback } = runtime.load('src/components/ActionFeedback.tsx');
  let feedback, show;
  function Page() {
    const [state, setState] = React.useState({ sheet: true, modal: true }); show = setState; feedback = useActionFeedback();
    return h(React.Fragment, null, h(Sheet, { open: state.sheet, onClose() {}, title: 'Account' }, 'body'), state.modal ? h(Modal, { title: 'Confirm', onClose() {} }, 'Sure?') : null);
  }
  const view = render(h(ActionFeedbackProvider, null, h(Page)));
  const [account, confirm] = ['Account', 'Confirm'].map(name => view.getByRole('dialog', { name }));
  await act(async () => feedback.notify('That did not work.'));
  assert.ok(confirm.contains(view.getByRole('alert')));
  act(() => show({ sheet: true, modal: false }));
  assert.ok(account.contains(view.getByRole('alert')));
  act(() => show({ sheet: false, modal: false }));
  assert.ok(!account.contains(view.getByRole('alert')), 'a sheet on its way out no longer holds it');
  fireEvent.click(view.getByRole('button', { name: 'Dismiss notification' }));
  assert.ok(!view.queryByRole('alert'));
});

// ---------- Copy ----------
const clipboard = writeText => Object.defineProperty(window.navigator, 'clipboard', { configurable: true, value: { writeText } });

test('Copy says it worked only for the value that was copied, and a refusal says what to do instead', async () => {
  const time = stopwatch(), notices = [], written = []; let release;
  const { CopyButton } = clientRenderer({ '../ActionFeedback': { useActionFeedback: () => ({ notify: (message, options) => notices.push([message, options?.kind ?? 'error', ...(options?.spoken ? ['spoken'] : [])]) }) }, './PlatformProvider': {}, 'next/link': link }, {}, time.clock, frames).load('src/components/invest/InvestorUI.tsx');
  clipboard(async value => { written.push(value); await new Promise(resolve => { release = resolve; }); });
  const view = render(h(CopyButton, { value: user.wallet })), button = view.getByRole('button', { name: 'Copy address' });
  fireEvent.click(button); fireEvent.click(button);
  assert.deepEqual(written, [user.wallet], 'pressing twice copies once');
  assert.deepEqual(notices, []);
  await act(async () => release());
  assert.equal(button.textContent, 'Copied ✓');
  assert.equal(button.getAttribute('aria-live'), 'polite');
  assert.deepEqual(notices, [['Address copied to clipboard.', 'success', 'spoken']], 'the button says "Copied" itself');
  view.rerender(h(CopyButton, { value: `0x${'2'.repeat(40)}` }));
  assert.equal(button.textContent, 'Copy address', 'another address has not been copied');
  view.rerender(h(CopyButton, { value: user.wallet }));
  await time.advance(2500);
  assert.equal(button.textContent, 'Copy address');
  clipboard(async () => { throw new Error('Denied'); });
  await act(async () => { fireEvent.click(button); });
  assert.deepEqual(notices.at(-1), ['Clipboard access is unavailable. Select and copy the address shown.', 'error']);
  assert.equal(button.textContent, 'Copy address');
  // A link names itself, in the button and in both messages.
  view.rerender(h(CopyButton, { value: 'https://investor.example.invalid/r/abc', copiedMessage: 'Link copied.', label: 'link' }, 'Copy link'));
  await act(async () => { fireEvent.click(view.getByRole('button', { name: 'Copy link' })); });
  assert.deepEqual(notices.at(-1), ['Clipboard access is unavailable. Select and copy the link shown.', 'error']);
});

// ---------- Loading, empty, failed ----------
const failure = (message, status, transient = false) => Object.assign(new Error(message), { status, transient });
function state(props, { live = true } = {}) {
  const notices = [];
  const ui = clientRenderer({ '../ActionFeedback': { useActionFeedback: () => ({ notify: message => notices.push(message) }) }, './PlatformProvider': { usePlatform: () => ({ live }) }, 'next/link': link }, {}, {}, frames).load('src/components/invest/InvestorUI.tsx');
  return { view: render(h(ui.DataState, props)), notices, ui };
}

test('a failed load says so in plain words, once, in the page, and Retry stays on it (Q14)', () => {
  let retried = 0;
  const { view, notices } = state({ error: failure('We couldn’t reach reSystem. Check your connection and try again.', 503, true), onRetry: () => { retried++; } });
  assert.equal(view.getByRole('alert').querySelector('p').textContent, 'We couldn’t load this right now. Your money stays in your reID wallet.');
  fireEvent.click(view.getByRole('button', { name: 'Retry' }));
  assert.equal(retried, 1);
  assert.ok(!view.queryByText('Reconnect with reID'));
  assert.deepEqual(notices, [], 'no second message on top of the one in the page');
  cleanup();
  // A Support reference survives the plain wording.
  const referenced = state({ error: failure('reSystem is temporarily unavailable. Please try again shortly. Support reference: 12345678-1234-1234-1234-123456789abc.', 500, true) }).view;
  assert.equal(referenced.getByRole('alert').textContent, 'We couldn’t load this right now. Your money stays in your reID wallet. Support reference: 12345678-1234-1234-1234-123456789abc.');
  cleanup();
  // A specific, known reason is kept.
  const known = state({ error: failure('There are not enough shares left in this phase. Choose a smaller quantity.', 409), onRetry() {} }).view;
  assert.equal(known.getByRole('alert').querySelector('p').textContent, 'There are not enough shares left in this phase. Choose a smaller quantity.');
  assert.ok(!known.queryByText('Reconnect with reID'));
});

test('only an ended session offers "Reconnect with reID" (Q14)', () => {
  const { view } = state({ error: failure('Your session expired. Connect with reID again.', 401) });
  assert.equal(view.getByRole('link', { name: 'Reconnect with reID' }).getAttribute('href'), '/api/auth/reid/start');
  cleanup();
  const plain = state({ error: 'unknown' }).view;
  assert.equal(plain.getByRole('alert').textContent, 'We couldn’t load this right now. Your money stays in your reID wallet.');
  assert.ok(!plain.queryByRole('link'));
  assert.ok(!plain.queryByRole('button'), 'no Retry without something to retry');
});

test('loading, empty and unavailable use plain words, and a page can give its own (Q14)', () => {
  const words = (props, options) => { const { view } = state(props, options); const text = view.container.textContent; cleanup(); return text; };
  assert.equal(state({ loading: true }).view.getByRole('status').textContent, 'Loading…');
  cleanup();
  assert.equal(state({ loading: true, label: 'Loading your balances…' }).view.getByRole('status').textContent, 'Loading your balances…');
  cleanup();
  assert.equal(words({ empty: true }), 'No records yet.');
  assert.equal(words({ empty: true, children: 'No activity yet.' }), 'No activity yet.');
  assert.equal(words({}), '');
  // While the platform is off nothing is loading, empty or broken: it is not available.
  for (const props of [{ loading: true }, { empty: true }, { error: failure('x', 503) }]) assert.equal(words(props, { live: false }), 'This information is unavailable right now.');
  assert.doesNotMatch(readFileSync(new URL('../src/components/invest/InvestorUI.tsx', import.meta.url), 'utf8'), /Loading verified data|platform service|backend is not configured|useFeedbackMessage/);
});

test('an amount that is not known is a dash that says "Unavailable", without a unit', () => {
  const { ui } = state({});
  const figure = props => { const { container } = render(h(ui.Figure, props)); return [container.textContent, container.querySelector('.num').getAttribute('aria-label')]; };
  assert.deepEqual(figure({ value: null, unit: 'USDT' }), ['—', 'Unavailable']);
  assert.deepEqual(figure({ value: '0', unit: 'USDT' }), ['0 USDT', null]);
  assert.deepEqual(figure({ value: '1,534.50', unit: 'USDT' }), ['1,534.50 USDT', null]);
});
