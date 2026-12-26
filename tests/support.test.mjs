// Support: the investor's tickets, one conversation at a time with its private images, the form for a new ticket, and the answers.
// Approved items kept from the old screen: Q14, Q15, Q16, Q21, Q22.
import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { JSDOM } from 'jsdom';
import React from 'react';
import { clientRenderer } from './client-renderer.mjs';
import { day, time } from '../src/lib/format.ts';

const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'https://investor.example.invalid/invest/support' });
for (const [key, value] of Object.entries({ window: dom.window, self: dom.window, document: dom.window.document, navigator: dom.window.navigator, HTMLElement: dom.window.HTMLElement, FormData: dom.window.FormData, File: dom.window.File })) Object.defineProperty(globalThis, key, { value, configurable: true });
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const { act, cleanup, fireEvent, render, waitFor, within } = await import('@testing-library/react');
const swr = createRequire(import.meta.url)('swr'), { default: useSWR, SWRConfig } = swr;
const originalFetch = globalThis.fetch;

// jsdom has no modal dialogs. These two do what the page relies on; the close event comes a moment later, as in a browser.
Object.assign(dom.window.HTMLDialogElement.prototype, {
  showModal() { this.setAttribute('open', ''); },
  close() { if (!this.open) return; this.removeAttribute('open'); setTimeout(() => this.dispatchEvent(new window.Event('close'))); },
});
const scrolled = [];
window.HTMLElement.prototype.scrollIntoView = function (options) { scrolled.push([this.className, plain(options)]); };
afterEach(() => { cleanup(); globalThis.fetch = originalFetch; scrolled.length = 0; delete window.matchMedia; });

const h = React.createElement;
const user = { id: 'synthetic-investor', name: 'Synthetic QA', wallet: `0x${'1'.repeat(40)}` };
const reid = 'https://app.reidentity.example';
/** Objects made inside the sandbox have another prototype. Only their contents matter. */
const plain = value => JSON.parse(JSON.stringify(value));
const problem = (message, status = 503) => Object.assign(new Error(message), { status });
const ticket = (id, extra = {}) => ({ id, subject: `Case ${id}`, status: 'OPEN', createdAt: '2026-12-01T08:00:00Z', updatedAt: '2026-12-07T08:00:00Z', messages: [], nextMessageCursor: null, ...extra });
const said = (id, body, { by = user.id, at = '2026-12-07T08:00:00Z' } = {}) => ({ id, authorId: by, body, createdAt: at });
const stored = (id, messageId, extra = {}) => ({ id, ticketId: 'alpha', messageId, filename: `${id}.png`, mimeType: 'image/webp', sizeBytes: 1200, sha256: 'a'.repeat(64), createdAt: '2026-12-07T08:00:00Z', deletedAt: null, ...extra });
const list = (...items) => ({ items, nextCursor: null });
const link = ({ href, children, ...rest }) => { delete rest.prefetch; return h('a', { href, ...rest }, children); };

/**
 * The page on real SWR, with the real notice and the real dialog. `answers` says what the platform returns for each
 * path it is asked for. What the page sends is kept in `sent` and answered by `write`. `repeats` says how each path is read again.
 */
function support(answers = {}, { write = async () => ({ id: 'saved-message' }), live = true, approvalOrigin = reid, initialTicket, api } = {}) {
  const platform = { support: list(ticket('alpha'), ticket('beta')), ...answers };
  const asked = [], sent = [], notices = [], repeats = {};
  const read = api ?? (async (path, options) => {
    if (options?.method) { sent.push({ path, ...options }); return write(path, options); }
    asked.push(path);
    let answer = platform[path] ?? (path.endsWith('/attachments') ? list() : platform.support.items?.find(item => path === `support/${item.id}`));
    if (typeof answer === 'function') answer = await answer();
    if (answer instanceof Error) throw answer;
    if (!answer) throw new Error(`Unexpected read: ${path}`);
    return plain(answer);
  });
  // The page reads the private images with SWR itself.
  const useImages = (key, fetcher, options) => { if (key) repeats[key[1]] = options; return useSWR(key, fetcher, options); };
  const { load } = clientRenderer({
    './PlatformProvider': {
      usePlatform: () => { const { notify } = feedback.useActionFeedback(); return { user, live, approvalOrigin, notify: (message, options) => { notices.push([message, options?.kind ?? 'error']); notify(message, options); } }; },
      useResource: (path, every) => { if (path) repeats[path] = every; return useSWR(live && path ? [user.id, path] : null, () => read(path), { shouldRetryOnError: false }); },
    },
    swr: { ...swr, __esModule: true, default: useImages },
    '@/lib/platform/client': { api: read },
    'next/link': link,
  });
  const feedback = load('src/components/ActionFeedback.tsx');
  const { InvestorSupport } = load('src/components/invest/Support.tsx');
  const config = { provider: () => new Map(), dedupingInterval: 0, focusThrottleInterval: 0 };
  const tree = mode => h(SWRConfig, { value: config }, h(feedback.ActionFeedbackProvider, null, h(React.Activity, { mode }, h(InvestorSupport, { initialTicket }))));
  const view = render(tree('visible'));
  // `page` is what stands on the page itself. The notice hangs next to it.
  return { view, page: within(view.container), platform, asked, sent, notices, repeats, show: mode => view.rerender(tree(mode)) };
}
const field = ({ page }) => page.getByLabelText('Your reply');
const ready = ({ page }) => page.findByLabelText('Your reply');
const type = (s, value) => fireEvent.change(field(s), { target: { value } });
const send = s => fireEvent.submit(field(s).closest('form'));
const choose = (s, name) => fireEvent.click(s.page.getByRole('button', { name }));
const picture = (name = 'receipt.png', kind = 'image/png', size = 3) => new File([new Uint8Array(size)], name, { type: kind });
const attach = (s, file) => fireEvent.change(s.page.getByLabelText('Choose private support image'), { target: { files: [file] } });
const heading = s => s.view.container.querySelector('.iv-talk h2')?.textContent;
const errors = s => [...s.view.container.querySelectorAll('.iv-form-error')].map(entry => entry.firstChild.textContent);
const notice = () => document.querySelector('.action-toast p')?.textContent ?? '';
const words = s => [...s.view.container.querySelectorAll('.iv-line p')].map(entry => entry.textContent);
const subjects = s => [...s.view.container.querySelectorAll('.iv-inbox li strong')].map(entry => entry.textContent);
const NO_IMAGES = 'Private images could not be loaded. Refresh this conversation.';
const settle = () => act(async () => { await new Promise(resolve => setTimeout(resolve, 20)); });
/** Coming back to the window asks for everything again, as the page also does on its own every 15 seconds. */
const again = async () => { await act(async () => { window.dispatchEvent(new window.Event('focus')); }); await settle(); };
const compose = s => { choose(s, 'New ticket'); return within(s.page.getByRole('dialog', { name: 'New ticket' })); };
const fill = (form, subject, body) => { fireEvent.change(form.getByLabelText('Subject'), { target: { value: subject } }); fireEvent.change(form.getByLabelText('How can we help?'), { target: { value: body } }); };

// ---------- The page ----------
test('the page names itself, its tickets, the open conversation and the answers, each under its own heading', async () => {
  const s = support(); await ready(s);
  assert.deepEqual([...s.view.container.querySelectorAll('h1, h2, h3')].map(entry => [entry.tagName, entry.textContent]), [['H1', 'Support'], ['H2', 'Your tickets'], ['H2', 'Case alpha'], ['H2', 'Popular answers']]);
  assert.ok(s.page.getByText('Tickets, answers and help from the reSystem team'));
  assert.equal(s.page.getByRole('button', { name: 'New ticket' }).disabled, false);
  assert.equal(s.view.container.querySelectorAll('main').length, 1);
});

test('ticket rows show the subject, the last message, a plain status and the date, and mark the open one (Q15, Q16, Q22)', async () => {
  const s = support({ support: list(
    ticket('alpha', { status: 'IN_PROGRESS', messages: [said('m1', 'First words'), said('m2', 'Latest words', { by: 'team' })] }),
    ticket('beta', { status: 'RESOLVED' }), ticket('gamma', { status: 'CLOSED' }), ticket('delta'), ticket('later', { status: 'WAITING_FOR_TEAM' }),
  ) });
  await ready(s);
  const rows = [...s.view.container.querySelectorAll('.iv-inbox li button')];
  assert.deepEqual(rows.map(row => [row.querySelector('strong').textContent, row.querySelector('.iv-tag').textContent, row.getAttribute('aria-pressed')]), [
    ['Case alpha', 'In progress', 'true'], ['Case beta', 'Resolved', 'false'], ['Case gamma', 'Closed', 'false'], ['Case delta', 'Open', 'false'],
    // A status this app does not know yet is still readable.
    ['Case later', 'Waiting for team', 'false'],
  ]);
  assert.match(rows[0].textContent, /Latest words/);
  assert.doesNotMatch(rows[0].textContent, /First words/);
  assert.equal(rows[0].querySelector('time').getAttribute('datetime'), '2026-12-07T08:00:00Z');
  assert.doesNotMatch(s.view.container.textContent, /IN PROGRESS|IN_PROGRESS|2026-12-07T/);
});

test('while it loads the page says what it waits for, and shows nothing that is not known', async () => {
  const tickets = Promise.withResolvers(), alpha = Promise.withResolvers();
  const s = support({ support: () => tickets.promise, 'support/alpha': () => alpha.promise });
  assert.deepEqual(s.page.getAllByRole('status').map(entry => entry.textContent), ['Loading your tickets…']);
  assert.ok(!s.page.queryByText('No tickets yet.'));
  await act(async () => tickets.resolve(list(ticket('alpha'))));
  // The list already knows the subject, so the conversation is headed by it from the start.
  assert.equal(heading(s), 'Case alpha');
  assert.deepEqual(s.page.getAllByRole('status').map(entry => entry.textContent), ['Loading this conversation…']);
  assert.ok(!s.page.queryByText('Start the conversation'));
  assert.ok(!s.page.queryByLabelText('Your reply'));
  await act(async () => alpha.resolve(ticket('alpha')));
  await ready(s);
  assert.ok(!s.page.queryByRole('status'));
});

test('without tickets there is a short start, no conversation and no field to write in', async () => {
  const s = support({ support: list() });
  assert.ok(await s.page.findByText('No tickets yet.'));
  assert.ok(s.page.getByText('Start a conversation when you need a hand.'));
  assert.ok(!s.view.container.querySelector('.iv-talk'));
  assert.ok(!s.page.queryByRole('textbox'));
  assert.deepEqual(s.asked, ['support']);
});

test('without a live connection nothing is asked for and no ticket can be started', () => {
  const s = support({}, { live: false, initialTicket: 'alpha' });
  assert.equal(s.page.getByRole('button', { name: 'New ticket' }).disabled, true);
  assert.equal(s.page.getAllByText('This information is unavailable right now.').length, 1);
  assert.ok(!s.page.queryByRole('textbox'));
  assert.deepEqual(s.asked, []);
});

test('longer lists have pages', async () => {
  const s = support({ support: { items: [ticket('alpha')], nextCursor: 'older page' }, 'support?cursor=older%20page': list(ticket('older')), 'support/older': ticket('older') });
  await ready(s);
  assert.ok(!s.page.queryByRole('button', { name: 'First page' }));
  choose(s, 'Next page');
  await waitFor(() => assert.equal(heading(s), 'Case older'));
  assert.ok(!s.page.queryByRole('button', { name: 'Next page' }));
  choose(s, 'First page');
  await waitFor(() => assert.equal(heading(s), 'Case alpha'));
});

test('a later page that cannot be read offers Retry and the way back to the first one', async () => {
  const s = support({ support: { items: [ticket('alpha')], nextCursor: 'older' }, 'support?cursor=older': problem('The list is resting.') });
  await ready(s);
  choose(s, 'Next page'); await settle();
  assert.deepEqual([s.page.getAllByRole('alert').map(entry => entry.firstChild.textContent), subjects(s)], [['The list is resting.'], []]);
  assert.ok(s.page.getByRole('button', { name: 'Retry' }) && !s.page.queryByRole('button', { name: 'Next page' }));
  choose(s, 'First page');
  await waitFor(() => assert.equal(heading(s), 'Case alpha'));
  assert.deepEqual(subjects(s), ['Case alpha']);
});

test('the open conversation and its images are read again every 15 seconds, without a second try after a failure', async () => {
  const s = support(); await ready(s);
  assert.deepEqual([s.repeats['support/alpha'], plain(s.repeats['support/alpha/attachments:all'])], [15000, { refreshInterval: 15000, shouldRetryOnError: false }]);
  assert.deepEqual(Object.keys(s.repeats).sort(), ['support', 'support/alpha', 'support/alpha/attachments:all']);
});

// ---------- Opening a ticket ----------
test('a notification opens its own ticket, also when that ticket is not in the list', async () => {
  const s = support({ 'support/gamma': ticket('gamma', { subject: 'From a notification' }) }, { initialTicket: 'gamma' });
  await ready(s); await settle();
  assert.equal(heading(s), 'From a notification');
  assert.ok(!s.asked.includes('support/alpha'));
  assert.equal(s.view.container.querySelectorAll('[aria-pressed="true"]').length, 0);
});

test('the page file passes on only a safe ticket id', async () => {
  const file = clientRenderer({ '@/components/invest/Support': { InvestorSupport: 'support-page' } }).load('src/app/invest/(authenticated)/support/page.tsx');
  const open = async ticket => { const { props, key } = await file.default({ searchParams: Promise.resolve({ ticket }) }); return [props.initialTicket, key]; };
  assert.deepEqual(await open('cm4_abc-123'), ['cm4_abc-123', 'cm4_abc-123']);
  for (const unsafe of [undefined, '', '../admin', 'a b', 'x'.repeat(101), 'a?before=1', ['alpha', 'beta']]) assert.deepEqual(await open(unsafe), [undefined, 'default'], String(unsafe));
  assert.equal(file.instant, false);
});

test('choosing a ticket on a phone scrolls to the conversation, without movement when that is asked for (Q22)', async () => {
  const s = support(); await ready(s);
  // No media queries, or a wide window: the conversation is next to the list already.
  choose(s, /Case beta/);
  window.matchMedia = () => ({ matches: false });
  choose(s, /Case alpha/);
  assert.deepEqual(scrolled, []);
  window.matchMedia = query => ({ matches: query === '(max-width: 767px)' });
  choose(s, /Case beta/);
  window.matchMedia = () => ({ matches: true });
  choose(s, /Case alpha/);
  assert.deepEqual(scrolled, [['iv-talk', { behavior: 'smooth', block: 'start' }], ['iv-talk', { behavior: 'auto', block: 'start' }]]);
});

test('the keyboard stays where it is when a ticket is chosen and when the page reads again', async () => {
  const s = support(); await ready(s);
  const row = s.page.getByRole('button', { name: /Case beta/ });
  row.focus(); fireEvent.click(row); await ready(s);
  assert.ok(document.activeElement === row, 'on the ticket that was chosen');
  field(s).focus(); type(s, 'Half a sentence');
  await again();
  assert.ok(document.activeElement === field(s), 'in the reply');
});

test('the ticket that gets an image stays open when a newer one takes the first place', async () => {
  const s = support({ support: list(ticket('alpha')) }); await ready(s);
  attach(s, picture());
  s.platform.support = list(ticket('newest'), ticket('alpha'));
  await again();
  assert.deepEqual([subjects(s), heading(s)], [['Case newest', 'Case alpha'], 'Case alpha']);
  assert.ok(s.page.getByText('Image: receipt.png'));
});

test('the ticket that is being answered stays open when a newer one takes the first place', async () => {
  const s = support({ support: list(ticket('alpha')) }); await ready(s);
  type(s, 'Half a sentence');
  s.platform.support = list(ticket('newest'), ticket('alpha'));
  await again();
  assert.ok(s.page.getByRole('button', { name: /Case newest/ }));
  assert.equal(heading(s), 'Case alpha');
  assert.equal(field(s).value, 'Half a sentence');
  // Touching the open ticket again does not cost the draft either.
  choose(s, /Case alpha/);
  assert.equal(field(s).value, 'Half a sentence');
});

// ---------- The conversation ----------
test('messages tell who wrote them and when, oldest first', async () => {
  const s = support({ 'support/alpha': ticket('alpha', { messages: [said('m2', 'Please look in Activity.', { by: 'team', at: '2026-12-07T09:00:00Z' }), said('m1', 'Where is my purchase?')] }) });
  await ready(s);
  assert.deepEqual(words(s), ['Where is my purchase?', 'Please look in Activity.']);
  const [mine, theirs] = s.view.container.querySelectorAll('.iv-line');
  assert.match(mine.textContent, /^You · /);
  assert.match(theirs.textContent, /^reSystem Support · /);
  assert.deepEqual([mine, theirs].map(line => [line.classList.contains('iv-line--mine'), line.querySelector('time').getAttribute('datetime')]), [[true, '2026-12-07T08:00:00Z'], [false, '2026-12-07T09:00:00Z']]);
  assert.equal(mine.querySelector('time').textContent, `${day('2026-12-07T08:00:00Z')}, ${time('2026-12-07T08:00:00Z')}`);
  assert.ok(!s.page.queryByText('Start the conversation'));
});

test('a ticket without messages invites to write the first one', async () => {
  const s = support(); await ready(s);
  assert.ok(s.page.getByText('Start the conversation'));
  assert.ok(s.page.getByText('Send a message below to continue this ticket.'));
});

test('older messages come on request and in order, and a failure leaves what is there', async () => {
  const answer = Promise.withResolvers(), older = 'support/alpha?before=before%20m3';
  const s = support({ 'support/alpha': ticket('alpha', { messages: [said('m3', 'Third', { at: '2026-12-07T10:00:00Z' })], nextMessageCursor: 'before m3' }), [older]: () => answer.promise });
  await ready(s);
  choose(s, 'Load older messages');
  assert.equal(s.page.getByRole('button', { name: 'Loading…' }).disabled, true);
  choose(s, 'Loading…');
  assert.equal(s.asked.filter(path => path === older).length, 1);
  await act(async () => answer.reject(problem('Older messages are resting.')));
  await waitFor(() => assert.deepEqual(errors(s), ['Older messages are resting.']));
  await waitFor(() => assert.equal(notice(), 'Older messages are resting.'));
  assert.deepEqual(words(s), ['Third']);
  s.platform[older] = ticket('alpha', { messages: [said('m1', 'First'), said('m2', 'Second', { at: '2026-12-07T09:00:00Z' })] });
  choose(s, 'Load older messages');
  await waitFor(() => assert.deepEqual(words(s), ['First', 'Second', 'Third']));
  assert.deepEqual(errors(s), []);
  assert.ok(!s.page.queryByRole('button', { name: /older messages/ }));
});

test('older messages that lead back to the same place are not shown twice, and the page says what to do', async () => {
  const s = support({ 'support/alpha': ticket('alpha', { messages: [said('m2', 'Second')], nextMessageCursor: 'm2' }), 'support/alpha?before=m2': ticket('alpha', { messages: [said('m1', 'First')], nextMessageCursor: 'm2' }) });
  await ready(s);
  choose(s, 'Load older messages');
  await waitFor(() => assert.deepEqual(errors(s), ['The history cursor repeated. Refresh the conversation.']));
  assert.deepEqual(words(s), ['Second']);
});

test('a finished ticket can be answered, and says that this opens it again', async () => {
  for (const status of ['RESOLVED', 'CLOSED']) {
    const s = support({ support: list(ticket('alpha', { status })) });
    const answer = await s.page.findByLabelText('Reply to reopen this ticket');
    assert.ok(!s.page.queryByLabelText('Your reply'));
    fireEvent.change(answer, { target: { value: '  One more thing\n' } });
    await act(async () => { fireEvent.submit(answer.closest('form')); });
    assert.deepEqual(s.sent.map(entry => [entry.path, plain(entry.body)]), [['support/alpha/messages', { body: 'One more thing' }]]);
    s.view.unmount();
  }
});

test('every control has a name, and the privacy line belongs to the field', async () => {
  const s = support(); await ready(s);
  assert.equal(document.getElementById(field(s).getAttribute('aria-describedby')).textContent, 'Keep passwords, recovery phrases and private keys out of messages. Images stay private to this ticket.');
  assert.equal(field(s).maxLength, 5000);
  const pick = s.page.getByRole('button', { name: 'Attach private image' });
  assert.deepEqual([pick.type, pick.getAttribute('aria-pressed'), pick.title], ['button', 'false', 'Attach a private PNG, JPEG or WebP image, up to 3 MB']);
  const files = s.page.getByLabelText('Choose private support image');
  assert.deepEqual([files.hidden, files.accept], [true, 'image/png,image/jpeg,image/webp']);
  let opened = 0; files.addEventListener('click', () => { opened++; });
  fireEvent.click(pick);
  assert.equal(opened, 1);
  assert.equal(s.page.getByRole('button', { name: 'Send' }).disabled, true);
  type(s, '   ');
  assert.equal(s.page.getByRole('button', { name: 'Send' }).disabled, true);
});

// ---------- Sending a reply ----------
test('ticket switching erases unsent cross-ticket text, and a late reply cannot erase the new draft or show false success', async () => {
  const answer = Promise.withResolvers();
  const s = support({}, { write: () => answer.promise }); await ready(s);
  type(s, 'Alpha draft'); send(s); send(s);
  assert.equal(s.sent.length, 1);
  assert.deepEqual([field(s).disabled, s.page.getByRole('button', { name: 'Saving…' }).disabled], [true, true]);
  choose(s, /Case beta/);
  await ready(s);
  assert.equal(field(s).value, '');
  type(s, 'Beta private draft');
  s.asked.length = 0;
  s.platform['support/alpha'] = ticket('alpha', { messages: [said('saved-message', 'Alpha draft')] });
  await act(async () => answer.resolve({ id: 'saved-message' }));
  assert.deepEqual([s.sent[0].path, s.sent[0].body.body], ['support/alpha/messages', 'Alpha draft']);
  // The late answer renews its own ticket and the list, and nothing on the ticket that is open now.
  assert.deepEqual([...s.asked].sort(), ['support', 'support/alpha', 'support/alpha/attachments']);
  assert.equal(heading(s), 'Case beta');
  assert.equal(field(s).value, 'Beta private draft');
  assert.deepEqual(words(s), []);
  assert.deepEqual(s.notices, []);
  choose(s, /Case alpha/);
  await waitFor(() => assert.deepEqual(words(s), ['Alpha draft']));
  assert.equal(field(s).value, '');
});

test('a rejected reply never leaks its error into a different ticket', async () => {
  const answer = Promise.withResolvers();
  const s = support({}, { write: () => answer.promise }); await ready(s);
  type(s, 'Alpha draft'); send(s);
  choose(s, /Case beta/); await ready(s);
  await act(async () => answer.reject(new Error('Alpha-only failure')));
  assert.ok(!s.view.queryByText('Alpha-only failure'));
});

test('a saved reply whose ticket cannot be read again says nothing on the ticket that is open now', async () => {
  const answer = Promise.withResolvers();
  const s = support({}, { write: () => answer.promise }); await ready(s);
  type(s, 'Alpha draft'); send(s);
  choose(s, /Case beta/); await ready(s);
  s.platform['support/alpha'] = problem('Synthetic refresh failure'); s.asked.length = 0;
  await act(async () => answer.resolve({ id: 'saved-message' })); await settle();
  assert.ok(s.asked.includes('support/alpha'));
  assert.deepEqual([heading(s), s.notices, errors(s)], ['Case beta', [], []]);
});

test('a reply renews the page of the list it was sent from, also when that page was turned meanwhile', async () => {
  const answer = Promise.withResolvers();
  const s = support({ support: { items: [ticket('alpha')], nextCursor: 'older' }, 'support?cursor=older': list(ticket('older')) }, { write: () => answer.promise });
  await ready(s);
  type(s, 'Synthetic reply'); send(s);
  choose(s, 'Next page');
  await waitFor(() => assert.deepEqual(subjects(s), ['Case older']));
  // The ticket that is being answered stays open next to another page of the list.
  assert.equal(heading(s), 'Case alpha');
  s.asked.length = 0;
  await act(async () => answer.resolve({ id: 'saved-message' })); await settle();
  assert.deepEqual([...s.asked].sort(), ['support', 'support/alpha', 'support/alpha/attachments']);
  assert.deepEqual([subjects(s), s.notices], [['Case older'], [['Your reply was saved.', 'success']]]);
});

test('a refused reply keeps its text, says why above the field, and that message leaves together with the ticket', async () => {
  const s = support({}, { write: async () => { throw new Error('This reply was refused.'); } }); await ready(s);
  type(s, 'Synthetic reply'); send(s);
  await waitFor(() => assert.deepEqual(errors(s), ['This reply was refused.']));
  assert.equal(field(s).value, 'Synthetic reply');
  assert.equal(field(s).disabled, false);
  assert.equal(notice(), 'This reply was refused.');
  assert.ok(s.view.container.querySelector('.iv-form-error').compareDocumentPosition(field(s).closest('form')) & window.Node.DOCUMENT_POSITION_FOLLOWING, 'the error stands above the form');
  choose(s, /Case beta/); await ready(s);
  assert.deepEqual(errors(s), []);
  assert.equal(notice(), '');
});

test('the same words sent again after an unclear answer keep their key, also when another ticket was answered in between', async () => {
  let down = true;
  const s = support({}, { write: async () => { if (down) throw new Error('The response was interrupted.'); return { id: 'saved-message' }; } });
  const reply = async (name, text) => { choose(s, name); await ready(s); type(s, text); await act(async () => send(s)); return s.sent.at(-1).idempotencyKey; };
  await ready(s);
  const first = await reply(/Case alpha/, 'Is this saved?');
  assert.match(first, /^[0-9a-f-]{36}$/);
  await act(async () => send(s));
  assert.equal(s.sent.at(-1).idempotencyKey, first);
  const other = await reply(/Case beta/, 'Is this saved?');
  assert.notEqual(other, first);
  assert.equal(await reply(/Case alpha/, 'Is this saved?'), first);
  assert.notEqual(await reply(/Case alpha/, 'Something else'), first);
  assert.equal(await reply(/Case beta/, 'Is this saved?'), other);
  // Once a reply is known to be saved, the same words are a new message.
  down = false;
  assert.equal(await reply(/Case beta/, 'Is this saved?'), other);
  assert.notEqual(await reply(/Case beta/, 'Is this saved?'), other);
});

test('a reply that is saved after the page was left is not announced, and its text does not come back', async () => {
  const answer = Promise.withResolvers();
  const s = support({}, { write: () => answer.promise }); await ready(s);
  type(s, 'Sent just before leaving'); send(s);
  s.show('hidden');
  await act(async () => answer.resolve({ id: 'saved-message' }));
  s.show('visible'); await settle();
  assert.equal(field(s).value, '');
  assert.equal(s.sent.length, 1);
  assert.deepEqual(s.notices, []);
});

test('a draft survives leaving the page for a while', async () => {
  const s = support(); await ready(s);
  type(s, 'Not finished yet');
  s.show('hidden'); await settle(); s.show('visible'); await settle();
  assert.equal(field(s).value, 'Not finished yet');
});

test('mounted SWR keeps saved replies distinct from failed conversation, ticket-list and attachment refreshes', async () => {
  for (const failedPath of [null, 'support/synthetic-ticket', 'support', 'support/synthetic-ticket/attachments']) {
    const reads = []; let writes = 0;
    const open = { ...ticket('synthetic-ticket', { subject: 'Synthetic conversation' }) };
    globalThis.fetch = async (url, options) => {
      const path = String(url).replace('/api/platform/', '');
      if (path === 'auth/session') return Response.json({ authenticated: true, kind: 'investor', csrfToken: 'synthetic' });
      if (options?.method === 'POST') {
        assert.equal(path, 'support/synthetic-ticket/messages'); writes++;
        const message = said('saved-message', JSON.parse(options.body).body); open.messages = [message];
        return Response.json(message);
      }
      reads.push(path);
      if (writes && path === failedPath) return Response.json({ error: { message: 'Synthetic refresh unavailable' } }, { status: 503 });
      if (path === 'support') return Response.json(list(open));
      if (path === 'support/synthetic-ticket') return Response.json(open);
      if (path === 'support/synthetic-ticket/attachments') return Response.json(list());
      throw new Error(`Unexpected synthetic path: ${path}`);
    };
    const s = support({}, { api: clientRenderer().load('src/lib/platform/client.ts').api });
    await ready(s);
    await waitFor(() => assert.ok(reads.includes('support/synthetic-ticket/attachments')));
    const before = reads.length;
    type(s, 'Synthetic saved reply'); send(s); send(s);
    if (failedPath) await waitFor(() => assert.deepEqual(s.notices.at(-1), ['Your reply was saved, but the conversation could not fully refresh. Refresh to see the latest messages and images; do not send the reply again.', 'error']));
    else { await waitFor(() => assert.deepEqual(words(s), ['Synthetic saved reply'])); assert.deepEqual(s.notices, [['Your reply was saved.', 'success']]); }
    await waitFor(() => assert.ok(s.page.getByRole('button', { name: 'Send' })));
    assert.equal(field(s).value, ''); assert.equal(writes, 1);
    assert.deepEqual(reads.slice(before).sort(), ['support', 'support/synthetic-ticket', 'support/synthetic-ticket/attachments']);
    send(s); assert.equal(writes, 1);
    s.view.unmount();
  }
});

// ---------- Private images ----------
test('private image retry reuses its saved message and exact upload key without duplicating the reply', async () => {
  let uploads = 0;
  const s = support({}, { write: async path => {
    if (path.endsWith('/messages')) return { id: 'saved-alpha-message' };
    if (++uploads === 1) throw new Error('Controlled image upload failure');
    return { id: 'saved-image' };
  } });
  await ready(s);
  const file = picture('synthetic-private.png');
  type(s, 'Image for support'); attach(s, file); send(s);
  await waitFor(() => assert.deepEqual(errors(s), ['Your reply is saved. The private image upload could not be confirmed. Retry Send with the same image to check or finish its upload without sending another reply.']));
  assert.equal(s.sent.length, 2);
  assert.deepEqual([field(s).value, field(s).disabled], ['Image for support', true]);
  assert.ok(!s.notices.some(([, kind]) => kind === 'success'));
  send(s);
  await waitFor(() => assert.equal(s.sent.length, 3));
  await waitFor(() => assert.equal(field(s).value, ''));
  assert.equal(s.sent.filter(entry => entry.path.endsWith('/messages')).length, 1);
  assert.equal(s.sent[1].path, 'support/alpha/messages/saved-alpha-message/attachments');
  assert.equal(s.sent[2].path, s.sent[1].path);
  assert.equal(s.sent[2].idempotencyKey, s.sent[1].idempotencyKey);
  assert.equal(s.sent[2].body.get('file').name, file.name);
  assert.deepEqual([errors(s), s.notices.at(-1)], [[], ['Your reply was saved.', 'success']]);
});

test('another image after a failed upload goes to the same saved message, under a key of its own', async () => {
  const s = support({}, { write: async path => { if (path.endsWith('/messages')) return { id: 'saved-alpha-message' }; throw new Error('Controlled image upload failure'); } });
  await ready(s);
  type(s, 'Image for support'); attach(s, picture('first.png'));
  await act(async () => send(s));
  attach(s, picture('second.png'));
  assert.deepEqual(errors(s), []);
  await act(async () => send(s));
  assert.deepEqual(s.sent.map(entry => entry.path), ['support/alpha/messages', 'support/alpha/messages/saved-alpha-message/attachments', 'support/alpha/messages/saved-alpha-message/attachments']);
  assert.equal(s.sent[2].body.get('file').name, 'second.png');
  assert.notEqual(s.sent[2].idempotencyKey, s.sent[1].idempotencyKey);
  // Without the image the text can be changed again, and unchanged text is still the message that was saved.
  choose(s, 'Remove');
  assert.equal(field(s).disabled, false);
  await act(async () => send(s));
  assert.equal(s.sent[3].path, 'support/alpha/messages');
  assert.equal(s.sent[3].idempotencyKey, s.sent[0].idempotencyKey);
});

test('a reply with an image is finished for its own ticket, also when another one is opened meanwhile', async () => {
  const message = Promise.withResolvers();
  const s = support({}, { write: async path => (path.endsWith('/messages') ? message.promise : { id: 'saved-image' }) }); await ready(s);
  type(s, 'Image for support'); attach(s, picture()); send(s);
  // Nothing about it can be changed while it is on its way.
  assert.deepEqual(['Remove', 'Private image selected: receipt.png', 'Saving…'].map(name => s.page.getByRole('button', { name }).disabled), [true, true, true]);
  choose(s, /Case beta/); await ready(s);
  await act(async () => message.resolve({ id: 'saved-alpha-message' })); await settle();
  assert.deepEqual(s.sent.map(entry => entry.path), ['support/alpha/messages', 'support/alpha/messages/saved-alpha-message/attachments']);
  assert.deepEqual([heading(s), field(s).value, s.notices], ['Case beta', '', []]);
  assert.ok(!s.page.queryByText(/^Image: /));
});

test('an image is not uploaded when the answer does not say which reply was saved', async () => {
  const s = support({}, { write: async () => ({ id: '../someone-else' }) }); await ready(s);
  type(s, 'Image for support'); attach(s, picture());
  await act(async () => send(s));
  assert.deepEqual([s.sent.map(entry => entry.path), errors(s)], [['support/alpha/messages'], ['The saved reply could not be verified. Refresh this conversation before trying again.']]);
  assert.equal(field(s).value, 'Image for support');
});

test('Support can send an image on its own, shows the chosen file with Remove and puts errors above the composer (Q22)', async () => {
  const s = support({}, { write: async path => ({ id: path.endsWith('/messages') ? 'saved-message' : 'saved-image' }) }); await ready(s);
  const button = () => s.page.getByRole('button', { name: 'Send' });
  assert.equal(button().disabled, true);
  attach(s, picture('synthetic-receipt.png'));
  assert.ok(s.page.getByText('Image: synthetic-receipt.png'));
  const chosen = s.page.getByRole('button', { name: 'Private image selected: synthetic-receipt.png' });
  assert.deepEqual([chosen.getAttribute('aria-pressed'), chosen.title], ['true', 'synthetic-receipt.png · private to this ticket']);
  assert.deepEqual([button().disabled, field(s).required], [false, false]);
  choose(s, 'Remove');
  assert.ok(!s.page.queryByText('Image: synthetic-receipt.png'));
  assert.deepEqual([button().disabled, field(s).required], [true, true]);
  attach(s, picture('empty.png', 'image/png', 0));
  assert.deepEqual(errors(s), ['Choose an image no larger than 3 MB.']);
  assert.ok(s.view.container.querySelector('.iv-form-error').compareDocumentPosition(field(s).closest('form')) & window.Node.DOCUMENT_POSITION_FOLLOWING, 'the error stands above the form');
  attach(s, picture('synthetic-receipt.png'));
  assert.deepEqual(errors(s), []);
  send(s);
  await waitFor(() => assert.equal(s.sent.length, 2));
  assert.deepEqual([s.sent[0].path, s.sent[0].body.body], ['support/alpha/messages', 'Image attached']);
  assert.equal(s.sent[1].path, 'support/alpha/messages/saved-message/attachments');
  await waitFor(() => assert.ok(!s.page.queryByText('Image: synthetic-receipt.png')));
});

test('a file of another kind or size is refused before anything is sent, and the image chosen before it stays', async () => {
  const s = support(); await ready(s);
  // The field is emptied after every choice. Otherwise the browser would not report the same file a second time.
  let emptied = 0;
  Object.defineProperty(s.page.getByLabelText('Choose private support image'), 'value', { configurable: true, get: () => '', set: value => { if (value === '') emptied++; } });
  attach(s, picture('kept.webp', 'image/webp'));
  for (const [file, reason] of [[picture('notes.pdf', 'application/pdf'), 'Choose a PNG, JPEG or WebP image. Other file types are not supported.'], [picture('drawing.svg', 'image/svg+xml'), 'Choose a PNG, JPEG or WebP image. Other file types are not supported.'], [picture('large.jpg', 'image/jpeg', 3 * 1024 * 1024 + 1), 'Choose an image no larger than 3 MB.']]) {
    attach(s, file);
    assert.deepEqual(errors(s), [reason]);
    assert.ok(s.page.getByText('Image: kept.webp'));
  }
  // Closing the file window without a choice changes nothing.
  fireEvent.change(s.page.getByLabelText('Choose private support image'), { target: { files: [] } });
  assert.ok(s.page.getByText('Image: kept.webp'));
  assert.deepEqual([s.sent, emptied], [[], 5]);
});

test('private images show with their message, open the way they always did, and give their name when they cannot be shown', async () => {
  const s = support({
    'support/alpha': ticket('alpha', { messages: [said('m1', 'Two pictures'), said('m2', 'No picture', { by: 'team', at: '2026-12-07T09:00:00Z' })] }),
    'support/alpha/attachments': list(stored('receipt', 'm1'), stored('unnamed', 'm1', { filename: null }), stored('gone', 'm1', { deletedAt: '2026-12-08T08:00:00Z' })),
  });
  await ready(s);
  const shown = await s.page.findByRole('img', { name: 'receipt.png' });
  const [mine, theirs] = [...s.view.container.querySelectorAll('.iv-line')].map(line => within(line));
  const opens = shown.closest('a');
  assert.deepEqual([opens.getAttribute('href'), opens.hasAttribute('download'), opens.rel], ['/api/platform/support/alpha/attachments/receipt/content', true, 'nofollow']);
  // The picture comes from the same signed-in address, never from an image service.
  assert.equal(shown.getAttribute('src'), opens.getAttribute('href'));
  assert.ok(mine.getByRole('img', { name: 'Private image.webp' }));
  assert.ok(mine.getByText('Image removed'));
  assert.ok(!s.view.container.innerHTML.includes('attachments/gone'));
  assert.ok(!theirs.queryByRole('link') && !theirs.queryByRole('img'));
  fireEvent.error(shown);
  assert.ok(!s.page.queryByRole('img', { name: 'receipt.png' }));
  assert.equal(s.page.getByRole('link', { name: 'receipt.png' }).getAttribute('href'), '/api/platform/support/alpha/attachments/receipt/content');
});

test('images that cannot be read are reported once with Retry, and the conversation stays usable', async () => {
  const s = support({ 'support/alpha': ticket('alpha', { messages: [said('m1', 'With a picture')] }), 'support/alpha/attachments': problem('Synthetic storage failure') });
  await ready(s);
  await waitFor(() => assert.deepEqual([errors(s), notice()], [[NO_IMAGES], NO_IMAGES]));
  assert.doesNotMatch(document.body.textContent, /Synthetic storage failure/);
  assert.deepEqual(words(s), ['With a picture']);
  type(s, 'Still possible');
  assert.equal(s.page.getByRole('button', { name: 'Send' }).disabled, false);
  s.platform['support/alpha/attachments'] = list(stored('receipt', 'm1'));
  choose(s, 'Retry');
  assert.ok(await s.page.findByRole('img', { name: 'receipt.png' }));
  assert.deepEqual([errors(s), notice(), field(s).value], [[], '', 'Still possible']);
});

test('a list of images that does not belong to this ticket is not shown', async () => {
  const s = support({ 'support/alpha': ticket('alpha', { messages: [said('m1', 'Mine')] }), 'support/alpha/attachments': list(stored('foreign', 'm1', { ticketId: 'beta' })) });
  await ready(s);
  await waitFor(() => assert.deepEqual(errors(s), [NO_IMAGES]));
  assert.ok(!s.view.container.innerHTML.includes('foreign'));
});

test('images from before a failed read are not shown, and the message about them leaves together with the ticket', async () => {
  const s = support({ 'support/alpha': ticket('alpha', { messages: [said('m1', 'With a picture')] }), 'support/alpha/attachments': list(stored('receipt', 'm1')) });
  await ready(s);
  assert.ok(await s.page.findByRole('img', { name: 'receipt.png' }));
  s.platform['support/alpha/attachments'] = problem('Synthetic storage failure');
  await again();
  assert.deepEqual([errors(s), notice(), words(s)], [[NO_IMAGES], NO_IMAGES, ['With a picture']]);
  assert.ok(!s.view.container.innerHTML.includes('receipt'));
  choose(s, /Case beta/); await ready(s);
  assert.deepEqual([errors(s), notice()], [[], '']);
});

// ---------- When reading fails ----------
test('one failure is told once: Retry on the list also reads the conversation again', async () => {
  const s = support({ support: problem('Support is resting.'), 'support/alpha': problem('Support is resting.') }, { initialTicket: 'alpha' });
  await settle();
  assert.deepEqual(s.page.getAllByRole('alert').map(entry => entry.firstChild.textContent), ['Support is resting.']);
  assert.ok(!s.page.queryByText('No tickets yet.'));
  assert.ok(!s.page.queryByRole('textbox'));
  s.platform.support = list(ticket('alpha')); s.platform['support/alpha'] = ticket('alpha'); s.asked.length = 0;
  choose(s, 'Retry');
  await ready(s);
  assert.deepEqual([...s.asked].sort(), ['support', 'support/alpha', 'support/alpha/attachments']);
  assert.ok(s.page.getByRole('button', { name: /Case alpha/ }));
  assert.ok(!s.page.queryByRole('alert'));
});

test('a conversation that cannot be read says so in its place, keeps its subject and offers Retry', async () => {
  const s = support({ 'support/alpha': problem('This conversation is resting.') });
  const alert = await s.page.findByRole('alert');
  assert.ok(alert.closest('.iv-talk'));
  assert.equal(alert.firstChild.textContent, 'This conversation is resting.');
  assert.equal(heading(s), 'Case alpha');
  assert.ok(!s.page.queryByRole('textbox'));
  s.platform['support/alpha'] = ticket('alpha');
  fireEvent.click(within(alert).getByRole('button', { name: 'Retry' }));
  await ready(s);
  assert.ok(!s.page.queryByRole('alert'));
});

test('a conversation that cannot be read again is not shown as current, and the draft is there once it is back', async () => {
  const open = ticket('alpha', { messages: [said('m1', 'Where is my purchase?')], nextMessageCursor: 'older' });
  const s = support({ 'support/alpha': open }); await ready(s);
  type(s, 'Half a sentence');
  s.platform['support/alpha'] = problem('This conversation is resting.'); s.platform['support/alpha/attachments'] = problem('Synthetic storage failure');
  await again();
  // One failure is told once: not for the images as well, and not in a notice.
  assert.deepEqual([errors(s), notice(), words(s)], [['This conversation is resting.'], '', []]);
  assert.ok(!s.page.queryByRole('textbox') && !s.page.queryByText('Start the conversation') && !s.page.queryByRole('button', { name: 'Load older messages' }));
  s.platform['support/alpha'] = open; s.platform['support/alpha/attachments'] = list(); s.asked.length = 0;
  choose(s, 'Retry'); await ready(s);
  assert.deepEqual([...s.asked].sort(), ['support/alpha', 'support/alpha/attachments']);
  assert.deepEqual([field(s).value, words(s), errors(s)], ['Half a sentence', ['Where is my purchase?'], []]);
});

test('an open conversation stays when only the list fails', async () => {
  const s = support({ support: { items: [ticket('alpha'), ticket('beta')], nextCursor: 'older' } }); await ready(s);
  type(s, 'Keep me'); s.platform.support = problem('The list is resting.'); s.platform['support/alpha'] = ticket('alpha');
  await again();
  assert.deepEqual(s.page.getAllByRole('alert').map(entry => entry.firstChild.textContent), ['The list is resting.']);
  assert.deepEqual([heading(s), field(s).value], ['Case alpha', 'Keep me']);
  // A list from before is not shown as the current one.
  assert.deepEqual(subjects(s), []);
  assert.ok(!s.page.queryByRole('button', { name: 'Next page' }));
});

// ---------- A new ticket ----------
test('duplicate new-ticket submission creates only one durable request, and a failure keeps every word', async () => {
  let answer = Promise.withResolvers();
  const s = support({}, { write: () => answer.promise }); await ready(s);
  const form = compose(s);
  assert.equal(form.getByRole('button', { name: 'Create ticket' }).disabled, true);
  fill(form, ' Synthetic request ', ' Synthetic question body ');
  const submit = () => fireEvent.submit(form.getByLabelText('Subject').closest('form'));
  submit(); submit();
  assert.equal(s.sent.length, 1);
  assert.equal(form.getByRole('button', { name: 'Saving…' }).disabled, true);
  await act(async () => answer.reject(new Error('Controlled failure')));
  assert.deepEqual(errors(s), ['Controlled failure']);
  assert.deepEqual([form.getByLabelText('Subject').value, form.getByLabelText('How can we help?').value], [' Synthetic request ', ' Synthetic question body ']);
  answer = Promise.withResolvers(); submit();
  assert.deepEqual(s.sent.map(entry => [entry.path, entry.method, plain(entry.body)]), Array(2).fill(['support', 'POST', { subject: 'Synthetic request', body: 'Synthetic question body' }]));
  assert.equal(s.sent[1].idempotencyKey, s.sent[0].idempotencyKey);
  await act(async () => answer.reject(new Error('Controlled failure')));
  answer = Promise.withResolvers(); fill(form, 'Another request', 'Synthetic question body'); submit();
  assert.notEqual(s.sent[2].idempotencyKey, s.sent[0].idempotencyKey);
  await act(async () => answer.reject(new Error('Controlled failure')));
  answer = Promise.withResolvers(); fill(form, 'Another request', 'Another question body'); submit();
  assert.notEqual(s.sent[3].idempotencyKey, s.sent[2].idempotencyKey);
  await act(async () => answer.reject(new Error('Controlled failure')));
});

test('a new ticket needs a subject and a question, and closing the form keeps what was typed', async () => {
  const s = support(); await ready(s);
  let form = compose(s);
  const button = () => form.getByRole('button', { name: 'Create ticket' });
  for (const [subject, body, allowed] of [['ab', 'Long enough', false], ['Long enough', 'abcd', false], ['   ab   ', '   abcd   ', false], ['abc', 'abcde', true]]) {
    fill(form, subject, body);
    assert.equal(button().disabled, !allowed, `${subject} / ${body}`);
    if (!allowed) fireEvent.submit(form.getByLabelText('Subject').closest('form'));
  }
  assert.deepEqual(s.sent, []);
  assert.deepEqual([form.getByLabelText('Subject').maxLength, form.getByLabelText('How can we help?').maxLength], [200, 5000]);
  assert.ok(form.getByText('Keep passwords, recovery phrases and private keys out of messages.'));
  fireEvent.click(form.getByRole('button', { name: 'Close dialog' }));
  assert.ok(!s.page.queryByRole('dialog'));
  form = compose(s);
  assert.deepEqual([form.getByLabelText('Subject').value, form.getByLabelText('How can we help?').value], ['abc', 'abcde']);
});

test('an old error is gone when the form for a new ticket is opened again', async () => {
  const s = support({}, { write: async () => { throw new Error('Controlled failure'); } }); await ready(s);
  const form = compose(s); fill(form, 'Synthetic request', 'Synthetic question body');
  await act(async () => { fireEvent.submit(form.getByLabelText('Subject').closest('form')); });
  assert.deepEqual(errors(s), ['Controlled failure']);
  fireEvent.click(form.getByRole('button', { name: 'Close dialog' }));
  // The error of the form is not an error of the conversation behind it.
  assert.deepEqual(errors(s), []);
  compose(s);
  assert.deepEqual([errors(s), notice()], [[], '']);
});

test('a link to one ticket, as in an e-mail, opens at its conversation on a phone', async () => {
  const arrive = async (width, options, answers = {}) => {
    window.matchMedia = query => ({ matches: width.includes(query) }); scrolled.length = 0;
    let answer; const s = support({ support: () => new Promise((resolve, reject) => { answer = { resolve, reject }; }), 'support/beta': ticket('beta'), ...answers }, options);
    await settle(); assert.deepEqual(scrolled, [], 'the list above has no height yet');
    return { ...s, answer: how => act(async () => { how(answer); }) };
  };
  const phone = ['(max-width: 767px)'], shown = [['iv-talk', { behavior: 'instant', block: 'start' }]], tickets = list(ticket('alpha'), ticket('beta'));
  const s = await arrive(phone, { initialTicket: 'beta' });
  await s.answer(({ resolve }) => resolve(tickets)); await settle();
  assert.deepEqual(scrolled, shown, 'at once, without a journey past the other tickets');
  // Back from another page, or read again: the page stays where the reader left it.
  s.show('hidden'); await settle(); s.show('visible'); await settle(); assert.deepEqual(scrolled, shown);
  cleanup();
  const failed = await arrive(phone, { initialTicket: 'beta' });
  await failed.answer(({ reject }) => reject(problem('Support is resting.'))); await settle();
  assert.deepEqual(scrolled, shown, 'the conversation is there, also when the list is not');
  cleanup();
  for (const [why, width, options] of [['a wide screen shows both', [], { initialTicket: 'beta' }], ['without a link the page starts at its top', phone, {}]]) {
    const other = await arrive(width, options); await other.answer(({ resolve }) => resolve(tickets)); await settle();
    assert.deepEqual(scrolled, [], why); cleanup();
  }
});

test('a created ticket opens at once, and the form is empty again', async () => {
  const s = support({}, { write: async () => { s.platform.support = list(ticket('alpha'), ticket('beta'), ticket('created', { subject: 'Synthetic request' })); return { id: 'created' }; } }); await ready(s);
  choose(s, /Case beta/); await ready(s);
  const form = compose(s); fill(form, 'Synthetic request', 'Synthetic question body');
  await act(async () => { fireEvent.submit(form.getByLabelText('Subject').closest('form')); });
  await waitFor(() => assert.equal(heading(s), 'Synthetic request'));
  assert.ok(!s.page.queryByRole('dialog'));
  assert.equal(s.page.getByRole('button', { name: /Synthetic request/ }).getAttribute('aria-pressed'), 'true');
  assert.deepEqual(s.notices, [['Support request saved.', 'success']]);
  const next = compose(s);
  assert.deepEqual([next.getByLabelText('Subject').value, next.getByLabelText('How can we help?').value], ['', '']);
  // Once a ticket is known to be saved, the same words are a new ticket.
  fill(next, 'Synthetic request', 'Synthetic question body');
  await act(async () => { fireEvent.submit(next.getByLabelText('Subject').closest('form')); });
  assert.equal(s.sent.length, 2);
  assert.notEqual(s.sent[1].idempotencyKey, s.sent[0].idempotencyKey);
});

test('successful ticket creation remains successful when the follow-up list refresh fails', async () => {
  const s = support({ 'support/created-ticket': ticket('created-ticket') }, { write: async () => { s.platform.support = problem('Synthetic list refresh failed'); return { id: 'created-ticket' }; } }); await ready(s);
  s.platform['support/alpha'] = ticket('alpha');
  const form = compose(s); fill(form, 'Synthetic request', 'Synthetic question body');
  await act(async () => { fireEvent.submit(form.getByLabelText('Subject').closest('form')); });
  await waitFor(() => assert.deepEqual(s.notices, [['Support request saved.', 'success'], ['Your support request was saved, but the ticket list could not refresh. Refresh the page to see it; do not create it again.', 'error']]));
  assert.equal(s.sent.length, 1);
  assert.ok(!s.page.queryByRole('dialog', { name: 'New ticket' }));
  assert.doesNotMatch(document.body.textContent, /Synthetic list refresh failed/);
});

// ---------- Popular answers ----------
test('the answers link to the right pages and promise nothing the app does not do (Q15, Q16, Q22)', async () => {
  const s = support(); await ready(s);
  const faq = s.page.getByRole('heading', { name: 'Popular answers' }).closest('section');
  const answers = Object.fromEntries([...faq.querySelectorAll('details')].map(entry => [entry.querySelector('summary').textContent, { text: entry.querySelector('p').textContent, links: [...entry.querySelectorAll('a')].map(a => [a.textContent, a.getAttribute('href')]) }]));
  assert.deepEqual(Object.keys(answers), ['How do I start investing?', 'Why do I need a fee coin when paying with USDT?', 'How are my earnings calculated?', 'Is there a lock period?', 'How do I withdraw?']);
  assert.deepEqual(answers['How do I start investing?'].links, [['Deposit', '/invest/deposit'], ['Explore', '/invest/explore'], ['Activity', '/invest/activity']]);
  assert.match(answers['How do I start investing?'].text, /A deposit alone does not buy shares\.$/);
  assert.deepEqual(answers['Why do I need a fee coin when paying with USDT?'].links, [['Deposit a fee coin', '/invest/deposit?asset=fee']]);
  assert.deepEqual(answers['How are my earnings calculated?'].links, [['My earnings', '/invest/earnings']]);
  assert.match(answers['Is there a lock period?'].text, /there is no automatic buyback\.$/);
  assert.deepEqual(answers['How do I withdraw?'].links, [['reID', reid], ['Wallet', '/invest/wallet']]);
  assert.match(answers['How do I withdraw?'].text, /Transfers are not listed in this app: check them in reID, or with the Explorer link/);
  assert.doesNotMatch(faq.textContent, /fractions|network coin\b|the transfer appears/);
  const outside = within(faq).getByRole('link', { name: 'reID', hidden: true });
  assert.deepEqual([outside.target, outside.rel], ['_blank', 'noopener noreferrer']);
});

test('without a known reID address the answers name reID without a link', async () => {
  const s = support({}, { approvalOrigin: '' }); await ready(s);
  const faq = s.page.getByRole('heading', { name: 'Popular answers' }).closest('section');
  assert.match(faq.textContent, /Open reID to send USDT/);
  assert.ok(![...faq.querySelectorAll('a')].some(a => a.textContent === 'reID'));
});

// ---------- What the styles promise ----------
test('everything on this page is big enough to read and to tap (L5, L6)', () => {
  const css = readFileSync(new URL('../src/styles/invest/support.css', import.meta.url), 'utf8');
  const size = (n, unit) => (unit === 'rem' ? n * 16 : Number(n));
  const sizes = [...css.matchAll(/font(?:-size)?: (?:[0-9]{3} )?(?:(?:min|clamp)\()?([0-9.]+)(px|rem)/g)].map(([, n, unit]) => size(n, unit));
  assert.ok(sizes.length > 8 && sizes.every(px => px >= 12), String(sizes));
  for (const [selector, property] of [['.iv-write .cell', 'width'], ['.iv-write .cell', 'height'], ['.iv-line__images .iv-text-link', 'min-height'], ['.iv-write .iv-textarea', 'min-height'], ['.iv-ask .iv-textarea', 'min-height']]) {
    const line = css.split('\n').find(rule => rule.startsWith(`${selector} {`));
    const [, n, unit] = line.match(new RegExp(`[ ;]${property}: ([0-9.]+)(px|rem)`));
    assert.ok(size(n, unit) >= 44, `${selector} ${property}: ${n}${unit}`);
  }
});
