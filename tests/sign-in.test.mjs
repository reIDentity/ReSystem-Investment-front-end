// Signing in with reID: phones go to reID itself, computers show a code for the reID app with the browser as the other way in.
import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import React from 'react';
import { clientRenderer } from './client-renderer.mjs';
import { safeInvestorPath } from '../src/lib/auth/security.ts';
import { proxyConfig, proxyPlatform } from '../src/lib/platform/proxy.ts';
import { deviceRequest, validDeviceSignIn } from '../src/lib/reid/device.ts';
import { reidLinkOrigin } from '../src/lib/reid/links.ts';
import { REID_STEPS } from '../src/lib/site-content.ts';
const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'https://investor.invalid/invest' });
for (const [key, value] of Object.entries({ window: dom.window, self: dom.window, document: dom.window.document, navigator: dom.window.navigator, HTMLElement: dom.window.HTMLElement, FormData: dom.window.FormData, File: dom.window.File })) Object.defineProperty(globalThis, key, { value, configurable: true });
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const { act, cleanup, fireEvent, render, waitFor, within } = await import('@testing-library/react');
const originalFetch = globalThis.fetch;
afterEach(() => { cleanup(); globalThis.fetch = originalFetch; });

// jsdom has no modal dialogs. These two open and close one the way a browser does.
Object.assign(dom.window.HTMLDialogElement.prototype, {
  showModal() { this.setAttribute('open', ''); this.querySelector('button,a[href]')?.focus(); },
  close() { if (!this.open) return; this.removeAttribute('open'); setTimeout(() => this.dispatchEvent(new window.Event('close'))); },
});

const origin = 'https://app.reidentity.net';
const code = (now = Date.now(), change = {}) => ({ status: 'pending', userCode: 'BCDF-GHJK', verificationUrl: `${origin}/connect/device?user_code=BCDF-GHJK`, qrDataUrl: 'data:image/png;base64,AAAA', interval: 5, expiresAt: new Date(now + 60000).toISOString(), ...change });
const link = ({ children, ...props }) => React.createElement('a', props, children);

/** The sign-in page with time and the platform's answers in the hands of the test. */
function screen({ phone = false, connect = true, error, status = 'pending', poll, start, session = { csrfToken: 'synthetic-csrf' } } = {}) {
  let now = Date.now(), nextTimer = 0; const timers = new Map(), calls = [], navigations = [];
  class Clock extends Date { static now() { return now; } }
  const clock = {
    Date: Clock, window: { innerWidth: 1024, matchMedia: () => ({ matches: phone }), location: { assign: value => navigations.push(value) }, addEventListener: (...on) => window.addEventListener(...on), removeEventListener: (...on) => window.removeEventListener(...on) },
    setTimeout(callback, delay) { const id = ++nextTimer; timers.set(id, { callback, due: now + delay }); return id; }, clearTimeout(id) { timers.delete(id); },
  };
  const answers = { poll: poll ?? (() => Response.json(status === 'pending' ? { status: 'pending', interval: 10 } : { status })), start: start ?? (() => Response.json(code(now))) };
  globalThis.fetch = async (path, options) => {
    calls.push({ path: String(path), options });
    if (String(path).endsWith('/auth/session')) return Response.json(session);
    if (String(path).endsWith('/device/poll')) return answers.poll();
    if (options.method === 'DELETE') return Response.json({ status: 'cancelled' });
    return answers.start();
  };
  const { InvestorSignIn } = clientRenderer({ 'next/link': link }, {}, clock).load('src/components/invest/SignIn.tsx');
  const view = render(React.createElement(InvestorSignIn, { error, mobileConnect: connect, linkOrigin: origin, next: '/invest/wallet' }));
  async function advance(ms) { await act(async () => { now += ms; const due = [...timers].filter(([, task]) => task.due <= now); for (const [id, task] of due) { timers.delete(id); task.callback(); } }); }
  // A dialog is on the page before React necessarily runs its polling effect. Waiting for the scheduled moment keeps a
  // busy machine from starting the first timer after the time has moved on.
  async function scheduledIn(ms) { await waitFor(() => assert.equal([...timers.values()].filter(task => task.due === now + ms).length, 1)); }
  const button = () => view.getByRole('button', { name: 'Continue with reID' });
  const submit = () => { const event = new window.Event('submit', { bubbles: true, cancelable: true }); fireEvent(view.container.querySelector('form'), event); return event; };
  const dialog = async () => { submit(); await waitFor(() => assert.ok(view.queryByRole('dialog'))); return view.getByRole('dialog', { name: 'Connect with reID' }); };
  return { view, calls, navigations, answers, advance, scheduledIn, button, submit, dialog };
}

// ---------- The page ----------
test('the sign-in page says what it is for and has one way in, which also works before the page is interactive', () => {
  const { view, button, calls } = screen();
  assert.deepEqual(view.getAllByRole('heading').map(heading => [heading.tagName, heading.textContent]), [['H1', 'Sign in']]);
  assert.ok(view.getByText('Use your reID to see your shares, the revenue allocated to you, and what you can claim.'));
  assert.deepEqual(view.getAllByRole('listitem').map(step => step.textContent), [...REID_STEPS]); assert.match(REID_STEPS[0], /the reID app or your email/); assert.match(REID_STEPS[1], /in the reID app or your browser\.$/);
  assert.ok(view.getByText('No reID yet? Create one in the reID mobile app. Protected by reID. Desert Tech Cloud Services LLC, Dubai.'));
  assert.deepEqual(['reSystem Investment home', 'Back to website'].map(name => view.getByRole('link', { name }).getAttribute('href')), ['/', '/']);
  const form = button().closest('form');
  assert.deepEqual([form.getAttribute('action'), form.getAttribute('method'), form.elements.next.value], ['/api/auth/reid/start', 'get', '/invest/wallet']);
  assert.equal(view.getAllByRole('button').length, 1);
  assert.ok(!view.queryByRole('alert'));
  assert.equal(calls.length, 0, 'nothing is asked before the investor starts');
});

test('someone sent back without a session is told why, in words this site chose', () => {
  const general = 'We couldn’t complete reID sign-in. Please try again.';
  const reasons = {
    not_configured: 'reID sign-in is being configured. Please try again shortly.',
    expired_request: 'This sign-in request has expired. Please connect with reID again.',
    access_denied: 'You cancelled the reID request. You can try again whenever you’re ready.',
    no_wallet: 'Your reID account has no wallet yet. Create one in reID, then try again.',
    wallet_permission: 'Allow wallet access in reID to use your investor account.',
    invalid_profile: 'reID could not provide a valid account. Please try again.',
    sign_in_failed: general,
    // The word is part of the address, so it can be anything.
    'Send your money to me': general, constructor: general, toString: general,
  };
  for (const error of [...Object.keys(reasons), '__proto__']) {
    const { view, button } = screen({ error });
    assert.equal(view.getByRole('alert').querySelector('p').textContent, Object.hasOwn(reasons, error) ? reasons[error] : general, error);
    assert.doesNotMatch(view.container.textContent, /Send your money/);
    assert.equal(button().disabled, false);
    cleanup();
  }
});

test('a signed-in investor goes on to the page they asked for, unless reID reported a problem', async () => {
  const went = [];
  const open = async (user, params) => {
    const { SignIn } = clientRenderer({
      'next/navigation': { redirect: path => { went.push(path); throw new Error('redirected'); } },
      '@/components/invest/Opening': { Opening: () => null }, '@/components/invest/SignIn': { InvestorSignIn: () => null },
      '@/lib/auth/session': { getInvestorUser: async () => user }, '@/lib/auth/security': { safeInvestorPath },
      '@/lib/platform/server': { approvalOrigin: () => origin, platformEnabled: () => true },
    }, { 'src/app/invest/page.tsx': ['SignIn'] }).load('src/app/invest/page.tsx');
    return (await SignIn({ searchParams: Promise.resolve(params) })).props;
  };
  const user = { id: 'synthetic-investor' };
  for (const next of ['/invest/products/p1?tab=shares', 'https://attacker.invalid/', undefined]) await assert.rejects(open(user, { next }), /redirected/);
  assert.deepEqual(went, ['/invest/products/p1?tab=shares', '/invest/home', '/invest/home']);
  const plain = value => JSON.parse(JSON.stringify(value));
  assert.deepEqual(plain(await open(user, { reidError: 'no_wallet' })), { error: 'no_wallet', next: '/invest/home', mobileConnect: true, linkOrigin: origin });
  assert.deepEqual(plain(await open(null, { next: '//attacker.invalid' })), { next: '/invest/home', mobileConnect: true, linkOrigin: origin });
  assert.equal(went.length, 3);
});

// ---------- On a phone ----------
test('a phone goes to reID itself instead of showing a code, and says that it is on its way', () => {
  for (const options of [{ phone: true }, { connect: false }]) {
    const { view, submit, calls } = screen(options);
    assert.equal(submit().defaultPrevented, false, 'the form is sent as it is');
    assert.equal(calls.length, 0);
    const button = view.getByRole('button', { name: 'Connecting to reID…' });
    assert.equal(button.disabled, true);
    assert.equal(button.getAttribute('aria-busy'), 'true');
    cleanup();
  }
});

test('coming back from reID with the Back button gives a button that works again', () => {
  const back = persisted => { const event = new window.Event('pageshow'); Object.defineProperty(event, 'persisted', { value: persisted }); fireEvent(window, event); };
  const { view, submit, button } = screen({ phone: true });
  submit(); back(false);
  assert.equal(view.getByRole('button', { name: 'Connecting to reID…' }).disabled, true, 'the first time a page is shown says nothing about reID');
  back(true);
  assert.equal(button().disabled, false);
  assert.equal(submit().defaultPrevented, false);
});

// ---------- On a computer ----------
test('a computer shows its own code, asks as often as the platform wants, and opens the dashboard after approval', async () => {
  const f = screen();
  assert.equal(f.calls.length, 0);
  const dialog = within(await f.dialog());
  assert.equal(f.calls.length, 2);
  assert.equal(f.calls[1].options.headers['X-CSRF-Token'], 'synthetic-csrf');
  assert.deepEqual([f.calls[1].options.cache, f.calls[1].options.redirect], ['no-store', 'error']);
  assert.equal(dialog.getByRole('img', { name: 'Scan with the reID app scanner to sign in' }).getAttribute('src'), 'data:image/png;base64,AAAA');
  assert.ok(dialog.getByText('BCDF-GHJK')); assert.ok(dialog.getByText('Scan this code with the reID app, or continue in your browser and sign in with your email. Then review and approve access. This page will sign in automatically.'));
  assert.ok(dialog.getByText('Only use the code shown on your own sign-in page. Approve access only when you started this request.'));
  assert.equal(dialog.getByRole('status').textContent, 'Waiting for your approval…');
  const browser = dialog.getByRole('link', { name: 'Continue in your browser' });
  assert.deepEqual([browser.getAttribute('href'), browser.getAttribute('target')], [`${origin}/connect/device?user_code=BCDF-GHJK`, '_blank']);
  assert.match(browser.getAttribute('rel'), /noopener/);
  assert.ok(!dialog.queryByRole('link', { name: /Open reID on this phone/ }));
  await f.scheduledIn(5000);
  await f.advance(4999); assert.equal(f.calls.length, 2);
  await f.advance(1); await waitFor(() => assert.equal(f.calls.length, 3));
  // Reading the answer takes a moment too: see the platform's new ten seconds before moving the time on.
  await f.scheduledIn(10000);
  await f.advance(5000); assert.equal(f.calls.length, 3);
  await f.advance(4999); assert.equal(f.calls.length, 3);
  f.answers.poll = () => Response.json({ status: 'approved' });
  await f.advance(1); await waitFor(() => assert.deepEqual(f.navigations, ['/invest/wallet']));
  assert.equal(f.calls.length, 4);
  assert.match(f.calls.at(-1).path, /\/device\/poll$/);
  assert.equal(dialog.getByRole('status').textContent, 'Connected. Opening your investor dashboard…');
  assert.ok(!dialog.queryByRole('img'));
});

test('closing the code by any way cancels it at the platform and stops asking', async () => {
  const ways = {
    'the button': dialog => { fireEvent.click(within(dialog).getByRole('button', { name: 'Close dialog' })); },
    Escape: dialog => { fireEvent(dialog, new window.Event('cancel', { cancelable: true })); },
    'a tap outside': dialog => { fireEvent.click(dialog); },
  };
  for (const [way, close] of Object.entries(ways)) {
    const f = screen(), dialog = await f.dialog();
    close(dialog);
    await waitFor(() => assert.equal(f.calls.at(-1).options.method, 'DELETE'));
    assert.match(f.calls.at(-1).path, /\/auth\/reid\/device$/);
    assert.equal(f.calls.at(-1).options.headers['X-CSRF-Token'], 'synthetic-csrf');
    assert.ok(!f.view.queryByRole('dialog'), way);
    const count = f.calls.length;
    await f.advance(60000);
    assert.equal(f.calls.length, count, way);
    assert.deepEqual(f.navigations, []);
    assert.equal(f.button().disabled, false, 'the investor can start again');
    cleanup();
  }
});

test('a declined or expired sign-in removes the code, says so, and can never finish later', async () => {
  for (const [status, words, message] of [
    ['denied', 'You declined this sign-in. Close this window to try again.', 'You declined this sign-in. Close this window to try again.'],
    ['expired', 'This sign-in code expired. Close this window and continue with reID again.', 'This sign-in code expired. Connect with reID again.'],
  ]) {
    const f = screen({ status }), dialog = within(await f.dialog());
    await f.scheduledIn(5000); await f.advance(5000);
    await waitFor(() => assert.equal(dialog.getByRole('status').textContent, words));
    assert.equal(dialog.getByRole('alert').querySelector('p').textContent, message);
    assert.ok(!dialog.queryByRole('img'));
    assert.ok(!dialog.queryByRole('link'));
    assert.doesNotMatch(f.view.container.textContent, /BCDF-GHJK/);
    const count = f.calls.length;
    await f.advance(60000);
    assert.equal(f.calls.length, count);
    assert.deepEqual(f.navigations, []);
    cleanup();
  }
});

test('a code whose time is up is taken away without asking again', async () => {
  const f = screen(), dialog = within(await f.dialog());
  f.answers.poll = () => { throw new Error('too late to ask'); };
  await f.scheduledIn(5000);
  await f.advance(60000);
  await waitFor(() => assert.match(dialog.getByRole('status').textContent, /^This sign-in code expired\./));
  assert.ok(!dialog.queryByRole('img'));
  const count = f.calls.length;
  await f.advance(600000);
  assert.equal(f.calls.length, count);
  assert.ok(count <= 3);
});

test('when the platform cannot say how it went, the code stays, the investor knows, and it is asked again later', async () => {
  for (const [answer, message] of [
    [() => Response.json({ message: 'DO_NOT_DISPLAY' }, { status: 503 }), 'We couldn’t connect to reID. Please try again shortly. Checking again shortly.'],
    // An answer that would have the page ask every second is not to be trusted.
    [() => Response.json({ status: 'pending', interval: 1 }), 'Sign-in status could not be verified. Checking again shortly.'],
  ]) {
    const f = screen({ poll: answer }), dialog = within(await f.dialog());
    await f.scheduledIn(5000); await f.advance(5000);
    await waitFor(() => assert.equal(dialog.getByRole('alert').querySelector('p').textContent, message));
    assert.ok(dialog.getByRole('img'));
    assert.equal(dialog.getByRole('status').textContent, 'Waiting for your approval…');
    assert.doesNotMatch(document.body.textContent, /DO_NOT_DISPLAY/);
    await f.scheduledIn(15000);
    f.answers.poll = () => Response.json({ status: 'pending', interval: 5 });
    await f.advance(15000);
    await waitFor(() => assert.ok(!dialog.queryByRole('alert'), 'the message leaves with the problem'));
    assert.deepEqual(f.navigations, []);
    cleanup();
  }
});

test('a code that is not from reID is never shown, and the investor can try again', async () => {
  for (const [options, message] of [
    [{ start: () => Response.json(code(Date.now(), { verificationUrl: 'https://attacker.invalid/connect/device?user_code=BCDF-GHJK' })) }, 'The mobile sign-in code could not be verified. Please try again.'],
    [{ session: {} }, 'Refresh this page before signing in.'],
    [{ start: () => { throw new TypeError('Internal transport detail'); } }, 'We couldn’t reach sign-in. Check your connection and try again.'],
  ]) {
    const f = screen(options);
    f.submit(); f.submit();
    assert.equal(f.view.getByRole('button', { name: 'Connecting to reID…' }).disabled, true);
    await waitFor(() => assert.equal(f.view.getByRole('alert').querySelector('p').textContent, message));
    assert.ok(!f.view.queryByRole('dialog'));
    assert.equal(f.button().disabled, false);
    assert.equal(f.calls.filter(call => call.path.endsWith('/auth/session')).length, 1, 'pressing twice starts once');
    await f.advance(60000);
    assert.ok(f.calls.length <= 2);
    assert.deepEqual(f.navigations, []);
    cleanup();
  }
});

test('an investor who is still signed in goes straight on: no code, and no second sign-in', async () => {
  const user = { id: 'u1', walletAddress: `0x${'a'.repeat(40)}` };
  const f = screen({ session: { authenticated: true, kind: 'investor', csrfToken: 'synthetic-csrf', user } });
  assert.equal(f.submit().defaultPrevented, true); f.submit();
  await waitFor(() => assert.deepEqual(f.navigations, ['/invest/wallet']));
  await waitFor(() => assert.equal(f.view.getByRole('button', { name: 'Opening your dashboard…' }).disabled, true));
  assert.deepEqual(f.calls.map(call => call.path), ['/api/platform/auth/session']);
  assert.ok(!f.view.queryByRole('dialog'));
  cleanup();
  // A session of the staff site, or one without a wallet, does not open the dashboard. It signs in as an investor.
  for (const session of [{ authenticated: true, kind: 'staff', csrfToken: 'synthetic-csrf', user }, { authenticated: true, kind: 'investor', csrfToken: 'synthetic-csrf', user: { id: 'u1', walletAddress: null } }]) {
    const other = screen({ session }); await other.dialog(); assert.deepEqual(other.navigations, []); cleanup();
  }
});

// ---------- What the site lets through ----------
test('a code is accepted only with reID’s own address, the same code in it, and sensible limits', () => {
  const valid = code();
  assert.ok(validDeviceSignIn(valid, origin));
  for (const change of [
    { verificationUrl: 'https://attacker.invalid/connect/device?user_code=BCDF-GHJK' }, { verificationUrl: `${origin}/tx-approve` }, { verificationUrl: `${origin}/connect/device?user_code=BCDF-GHJK&redirect=elsewhere` },
    { verificationUrl: 'https://someone@app.reidentity.net/connect/device?user_code=BCDF-GHJK' }, { verificationUrl: `${origin}/connect/device?user_code=BCDF-GHJK#x` }, { verificationUrl: 'http://app.reidentity.net/connect/device?user_code=BCDF-GHJK' },
    { userCode: 'WRNG-CODE' }, { qrDataUrl: 'https://external.invalid/qr' }, { interval: 0 }, { interval: 301 }, { expiresAt: new Date(0).toISOString() }, { expiresAt: new Date(Date.now() + 7200000).toISOString() }, { status: 'approved' },
  ]) assert.equal(validDeviceSignIn({ ...valid, ...change }, origin), false, JSON.stringify(change));
  assert.equal(reidLinkOrigin('https://app.reidentity.net'), origin);
});

test('a failed request is explained in this site’s words, never with what came back', async () => {
  for (const [status, expected] of [[401, /Refresh this page/], [403, /Refresh this page/], [404, /being updated/], [405, /being updated/], [415, /Refresh this page to update sign-in/], [429, /wait a minute/], [502, /couldn’t connect to reID/], [503, /couldn’t connect to reID/]]) {
    globalThis.fetch = async () => Response.json({ message: 'DO_NOT_DISPLAY' }, { status });
    await assert.rejects(deviceRequest('POST', 'auth/reid/device', 'synthetic'), error => expected.test(error.message) && !error.message.includes('DO_NOT_DISPLAY'), String(status));
  }
  globalThis.fetch = async () => { throw new TypeError('Internal transport detail'); };
  await assert.rejects(deviceRequest('POST', 'auth/reid/device', 'synthetic'), /Check your connection/);
  globalThis.fetch = async () => new Response('<html>Internal proxy detail</html>', { status: 200 });
  await assert.rejects(deviceRequest('POST', 'auth/reid/device', 'synthetic'), /couldn’t verify the sign-in response/);
});

test('the site passes on only the sign-in cookie, and only for its own pages with a CSRF token', async () => {
  const config = proxyConfig({ PLATFORM_API_BASE: 'https://api.invalid/v1', PLATFORM_APP_ORIGIN: 'https://investor.invalid', REID_APP_URL: origin });
  assert.equal(config.approvalOrigin, origin);
  let calls = 0;
  const fetcher = async (_url, options) => { calls++; assert.equal(options.headers.get('Cookie'), 'resystem_reid_device=synthetic'); return Response.json({ status: 'pending', interval: 5 }); };
  const path = ['auth', 'reid', 'device', 'poll'];
  const request = headers => new Request('https://investor.invalid/api/platform/auth/reid/device/poll', { method: 'POST', headers });
  for (const headers of [{ Origin: 'https://attacker.invalid', 'X-CSRF-Token': 'synthetic' }, { Origin: config.origin }]) assert.equal((await proxyPlatform(request(headers), path, config, fetcher)).status, 403);
  const good = await proxyPlatform(request({ Origin: config.origin, 'X-CSRF-Token': 'synthetic', Cookie: 'resystem_reid_device=synthetic; foreign=other' }), path, config, fetcher);
  assert.equal(good.status, 200);
  assert.match(good.headers.get('Cache-Control'), /no-store/);
  assert.equal(calls, 1);
  assert.equal((await proxyPlatform(new Request('https://investor.invalid/api/platform/auth/reid/device/poll'), path, config, fetcher)).status, 404, 'asking is never a plain GET');
});

test('a platform that does not know this sign-in yet gives a message, no code and no further requests', async () => {
  const f = screen(), answer = globalThis.fetch;
  const config = proxyConfig({ PLATFORM_API_BASE: 'https://api.invalid/v1', PLATFORM_APP_ORIGIN: 'https://investor.invalid' });
  globalThis.fetch = async (path, options) => {
    if (String(path).endsWith('/auth/session')) return answer(path, options);
    f.calls.push({ path, options });
    return proxyPlatform(new Request(`https://investor.invalid${path}`, { ...options, headers: { ...options.headers, Origin: config.origin } }), ['auth', 'reid', 'device'], config,
      async () => Response.json({ error: { message: 'Cannot POST /v1/auth/reid/device', detail: 'DO_NOT_DISPLAY' } }, { status: 404 }));
  };
  f.submit();
  await waitFor(() => assert.match(f.view.getByRole('alert').textContent, /sign-in is being updated/));
  assert.ok(!f.view.queryByRole('dialog'));
  assert.equal(f.button().disabled, false);
  assert.doesNotMatch(document.body.textContent, /Cannot POST|DO_NOT_DISPLAY/);
  await f.advance(60000);
  assert.equal(f.calls.length, 2);
  assert.deepEqual(f.navigations, []);
});

test('starting, asking and cancelling reach the platform as the JSON commands it accepts', async () => {
  const f = screen(), backend = globalThis.fetch, received = [];
  const config = proxyConfig({ PLATFORM_API_BASE: 'https://api.invalid/v1', PLATFORM_APP_ORIGIN: 'https://investor.invalid' });
  async function admitted(url, options) {
    const headers = new Headers(options.headers);
    if (options.method !== 'GET' && (headers.get('Content-Type') !== 'application/json' || !options.body?.length)) return Response.json({ error: 'JSON command required' }, { status: 415 });
    if (options.method !== 'GET') {
      assert.deepEqual(JSON.parse(Buffer.from(options.body).toString('utf8')), {});
      assert.equal(headers.get('X-CSRF-Token'), 'synthetic-csrf');
    }
    received.push({ url, method: options.method });
    return backend(url, options);
  }
  // A request without a JSON body is refused, so this check would notice one.
  const bare = await proxyPlatform(new Request(`${config.origin}/api/platform/auth/reid/device`, { method: 'POST', headers: { Origin: config.origin, 'X-CSRF-Token': 'synthetic-csrf' } }), ['auth', 'reid', 'device'], config, admitted);
  assert.equal(bare.status, 415);
  globalThis.fetch = async (path, options) => proxyPlatform(new Request(config.origin + path, { ...options, headers: { ...options.headers, Origin: config.origin } }), String(path).replace('/api/platform/', '').split('/'), config, admitted);
  const dialog = await f.dialog();
  assert.ok(!f.view.queryByRole('alert'));
  await f.scheduledIn(5000);
  await f.advance(5000);
  await waitFor(() => assert.ok(received.some(r => r.method === 'POST' && r.url.endsWith('/device/poll'))));
  fireEvent.click(within(dialog).getByRole('button', { name: 'Close dialog' }));
  await waitFor(() => assert.ok(received.some(r => r.method === 'DELETE' && r.url.endsWith('/device'))));
  assert.ok(!f.view.queryByRole('dialog'));
  assert.deepEqual(f.navigations, []);
});
