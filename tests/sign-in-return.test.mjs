// Signing in on a phone, on the server: the browser goes to reID and comes back through this site. The page the investor
// was on the way to survives that trip, someone who is still signed in is not asked again, and a failure ends on the
// sign-in page. How a computer signs in, and the screens, are tested in sign-in.
import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { clientRenderer } from './client-renderer.mjs';
import { safeInvestorPath } from '../src/lib/auth/security.ts';
import { proxyConfig } from '../src/lib/platform/proxy.ts';
import { finishSignIn, startSignIn } from '../src/lib/platform/sign-in.ts';
const { NextRequest, NextResponse } = createRequire(import.meta.url)('next/server');

const site = 'https://investor.invalid', reid = 'https://app.reidentity.net/connect?client_id=synthetic&state=synthetic';
const env = { PLATFORM_API_BASE: 'https://api.invalid/v1', PLATFORM_APP_ORIGIN: site, REID_APP_URL: 'https://app.reidentity.net' };
const config = proxyConfig(env);
const CHECKOUT = '/invest/products/aaaaaaaa-1111-4111-8111-111111111111?shares=12&network=97#invest';
const investor = { authenticated: true, kind: 'investor', csrfToken: 'synthetic', user: { id: 'u1', walletAddress: `0x${'a'.repeat(40)}` } };
const originalFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = originalFetch; });

/** A browser that keeps cookies the way a phone does, and a backend with one answer for each question. */
function phone({ session = { authenticated: false, kind: null, csrfToken: 'synthetic', user: null }, start = () => sendTo(reid, 'resystem_oauth=attempt; Path=/; HttpOnly; SameSite=Lax'), callback = () => sendTo(`${site}/invest/home`, 'resystem_session=fresh; Path=/; HttpOnly; SameSite=Lax', 'resystem_oauth=; Path=/; Max-Age=0'), cookies = {} } = {}) {
  const jar = new Map(Object.entries(cookies)), asked = [], given = [];
  const backend = async (url, options) => {
    const path = new URL(url).pathname.replace('/v1/', ''); asked.push([path, options.headers.get('Cookie')]);
    return path === 'auth/session' ? (typeof session === 'function' ? session() : Response.json(session)) : path === 'auth/reid/start' ? start() : callback();
  };
  const open = async (run, address) => {
    const answer = await run(new NextRequest(site + address, { headers: { cookie: [...jar].map(([name, value]) => `${name}=${value}`).join('; ') } }), config, backend);
    for (const cookie of answer.headers.getSetCookie()) {
      const [pair] = cookie.split(';'), at = pair.indexOf('='), name = pair.slice(0, at);
      given.push(cookie);
      if (/Max-Age=0(?:;|$)/i.test(cookie)) jar.delete(name); else jar.set(name, pair.slice(at + 1));
    }
    return answer;
  };
  return {
    jar, given, asked: () => asked.map(([path]) => path), seen: () => asked.map(([, cookie]) => cookie),
    signIn: next => open(startSignIn, `/api/auth/reid/start${next === undefined ? '' : `?${new URLSearchParams({ next })}`}`),
    comeBack: (query = 'code=synthetic&state=synthetic') => open(finishSignIn, `/api/auth/reid/callback?${query}`),
  };
}
const sendTo = (location, ...cookies) => { const headers = new Headers({ Location: location }); for (const cookie of cookies) headers.append('Set-Cookie', cookie); return new Response(null, { status: 302, headers }); };
const refused = (status, message) => () => Response.json({ error: { message } }, { status });
const where = answer => answer.headers.get('Location');
const said = answer => { const url = new URL(where(answer)); assert.equal(url.origin + url.pathname, `${site}/invest`); return Object.fromEntries(url.searchParams); };

test('the shares and the network chosen on the public site are still there after signing in on a phone', async () => {
  const p = phone(), out = await p.signIn(CHECKOUT);
  assert.deepEqual([out.status, where(out)], [302, reid]);
  assert.match(out.headers.get('Cache-Control'), /no-store/); assert.equal(out.headers.get('Referrer-Policy'), 'no-referrer');
  const [oauth, kept] = p.given;
  assert.match(oauth, /^resystem_oauth=attempt;.*HttpOnly/, 'the backend’s own cookie comes along');
  assert.match(kept, /^resystem_reid_next=[^;]+; Path=\/api\/auth\/reid; Max-Age=600; HttpOnly; SameSite=Lax; Secure$/);
  const home = await p.comeBack();
  assert.deepEqual([home.status, where(home)], [302, site + CHECKOUT]);
  assert.equal(p.jar.get('resystem_session'), 'fresh');
  assert.deepEqual([...p.jar.keys()], ['resystem_session'], 'nothing of the sign-in is left behind');
  // What this site keeps for itself is not the backend's business.
  assert.deepEqual(p.asked(), ['auth/reid/start', 'auth/reid/callback']); assert.deepEqual(p.seen(), [null, 'resystem_oauth=attempt']);
});

test('only a page of the dashboard can be the way back, and without one it is Home', async () => {
  for (const next of [undefined, '', '/', 'https://attacker.invalid/', '//attacker.invalid', '/invest/../api/platform/auth/logout', '/invest/\\attacker.invalid', `/invest/${'x'.repeat(600)}`]) {
    const p = phone(); await p.signIn(next);
    assert.equal(where(await p.comeBack()), `${site}/invest/home`, String(next));
  }
  // The cookie is checked again on the way back: a browser can send anything.
  for (const value of ['https%3A%2F%2Fattacker.invalid', '%2F%2Fattacker.invalid', '%E0%A4%A', '', '%2Finvest%2F%0D%0ASet-Cookie%3Ax']) assert.equal(where(await phone({ cookies: { resystem_reid_next: value } }).comeBack()), `${site}/invest/home`, value);
});

test('an investor who is still signed in goes straight on, and reID is not asked', async () => {
  const p = phone({ session: () => Response.json(investor, { headers: { 'Set-Cookie': 'resystem_csrf=renewed; Path=/; HttpOnly' } }), cookies: { resystem_session: 'valid' } });
  const out = await p.signIn(CHECKOUT);
  assert.deepEqual([out.status, where(out), await out.text()], [302, site + CHECKOUT, '']);
  assert.deepEqual(p.asked(), ['auth/session']); assert.equal(p.jar.get('resystem_csrf'), 'renewed');
  assert.match(out.headers.get('Cache-Control'), /no-store/);
});

test('a forged address never leads away from this site, whether or not someone is signed in', async () => {
  for (const next of ['@attacker.invalid/', '.attacker.invalid/', ':80@attacker.invalid/', '//attacker.invalid', 'https://attacker.invalid/invest/home', '/invest/../../attacker']) {
    assert.equal(where(await phone({ session: investor, cookies: { resystem_session: 'valid' } }).signIn(next)), `${site}/invest/home`, next);
    assert.equal(said(await phone({ start: refused(503, 'offline') }).signIn(next)).next, '/invest/home', next);
  }
});

test('anyone else is asked by reID: a visitor, an ended session, staff, and a question that got no answer', async () => {
  const cookies = { resystem_session: 'old' };
  for (const [who, setup, questions] of [
    ['a visitor', {}, 1], ['an ended session', { cookies }, 2], ['staff', { cookies, session: { ...investor, kind: 'staff' } }, 2], ['no wallet', { cookies, session: { ...investor, user: { id: 'u1', walletAddress: null } } }, 2],
    ['an outage', { cookies, session: refused(503, 'down') }, 2], ['not JSON', { cookies, session: () => new Response('<html>') }, 2],
  ]) { const p = phone(setup), out = await p.signIn(CHECKOUT); assert.equal(where(out), reid, who); assert.equal(p.asked().length, questions, who); }
  // "Reconnect with reID" names no page. It is there to renew the connection, so a valid session does not stop it.
  const again = phone({ session: investor, cookies }); assert.equal(where(await again.signIn()), reid); assert.deepEqual(again.asked(), ['auth/reid/start']);
});

test('a sign-in that fails ends on the sign-in page, which says why and still knows where to go', async () => {
  const next = CHECKOUT, invalid = refused(400, 'DO_NOT_DISPLAY');
  for (const [query, callback, reason] of [
    ['error=access_denied&state=synthetic', invalid, 'access_denied'], ['error=server_error&state=synthetic', invalid, 'sign_in_failed'],
    ['code=synthetic&state=old', invalid, 'expired_request'], ['code=synthetic&state=synthetic', refused(401, 'DO_NOT_DISPLAY'), 'sign_in_failed'],
    ['code=synthetic&state=synthetic', refused(429, 'DO_NOT_DISPLAY'), 'sign_in_failed'], ['code=synthetic&state=synthetic', () => { throw new Error('DO_NOT_DISPLAY'); }, 'sign_in_failed'],
    ['code=synthetic&state=synthetic', () => sendTo('https://attacker.invalid/'), 'sign_in_failed'],
  ]) {
    const p = phone({ callback }); await p.signIn(next); const out = await p.comeBack(query);
    assert.deepEqual(said(out), { reidError: reason, next }, query);
    assert.deepEqual([out.status, await out.text(), out.headers.get('Content-Type')], [302, '', null]);
    assert.equal(p.jar.has('resystem_reid_next'), false); assert.doesNotMatch(where(out), /DO_NOT_DISPLAY|attacker/);
  }
  // reID could not even be asked.
  for (const start of [refused(503, 'DO_NOT_DISPLAY'), refused(429, 'DO_NOT_DISPLAY'), () => sendTo('https://attacker.invalid/'), () => { throw new Error('offline'); }]) assert.deepEqual(said(await phone({ start }).signIn(next)), { reidError: 'sign_in_failed', next });
});

/** The two addresses themselves, as Next calls them. */
function route(name, { platform = env, answer = () => sendTo(reid) } = {}) {
  globalThis.fetch = async () => answer();
  const { GET } = clientRenderer({
    'next/server': { NextRequest, NextResponse }, 'fpreid-connect-sdk': {}, '@/lib/auth/security': { safeInvestorPath }, '@/lib/reid/config': {},
    '@/lib/platform/server': { platformEnabled: () => true }, '@/lib/platform/proxy': { proxyConfig: () => proxyConfig(platform) }, '@/lib/platform/sign-in': { startSignIn, finishSignIn },
  }, {}, {}, { process: { env: {} }, URL, Response }).load(`src/app/api/auth/reid/${name}/route.ts`);
  return (address, headers = {}) => GET(new NextRequest(address, { headers }));
}

test('a site opened under another address moves to its own before signing in, with the page still in hand', async () => {
  const start = route('start'), query = `?${new URLSearchParams({ next: CHECKOUT })}`;
  const moved = new URL(where(await start(`https://preview.invalid/api/auth/reid/start${query}`, { host: 'preview.invalid' })));
  assert.equal(moved.origin + moved.pathname, `${site}/api/auth/reid/start`); assert.equal(moved.searchParams.get('next'), CHECKOUT);
  assert.equal(where(await start('https://preview.invalid/api/auth/reid/start', { host: 'preview.invalid' })), `${site}/api/auth/reid/start`, '“Reconnect with reID” still names no page');
  assert.equal(new URL(where(await start('https://preview.invalid/api/auth/reid/start?next=https://attacker.invalid', { host: 'preview.invalid' }))).searchParams.get('next'), '/invest/home');
  // Behind a proxy the request names the machine it runs on; the browser's own address counts.
  assert.equal(where(await start(`http://0.0.0.0:3000/api/auth/reid/start${query}`, { host: 'investor.invalid', 'x-forwarded-proto': 'https' })), reid);
});

test('a site whose platform is not set up says so on the sign-in page', async () => {
  for (const name of ['start', 'callback']) assert.equal(where(await route(name, { platform: {} })(`${site}/api/auth/reid/${name}`, { host: 'investor.invalid' })), `${site}/invest?reidError=not_configured`, name);
  assert.equal(where(await route('callback', { answer: () => sendTo(`${site}/invest/home`) })(`${site}/api/auth/reid/callback?code=x&state=y`, { host: 'investor.invalid', cookie: `resystem_reid_next=${encodeURIComponent('/invest/wallet')}` })), `${site}/invest/wallet`);
});
