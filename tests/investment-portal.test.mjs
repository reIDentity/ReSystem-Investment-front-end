// What stands behind the investment portal: referral codes and their cookie, the proxy, the routes the platform handler
// lets through, the purchase rules, and INVESTMENT_PORTAL_ENABLED on the server. The pages themselves are tested in
// referrals, product-checkout and shell.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { clientRenderer } from './client-renderer.mjs';
import { proxyConfig, proxyPlatform } from '../src/lib/platform/proxy.ts';
import { parseReferralCode, readReferralCookie, referralCookie, referralFromUrl, REF_MAX_AGE } from '../src/lib/referral-link.ts';
import { indicativeYieldLabel, formatShares, lowestQuantity, meetsMinimum, minimumBlocks, purchaseNotice, totalShares, unitsPerBlockOf } from '../src/lib/platform/portal.ts';

const require = createRequire(import.meta.url);

// ---------- Referral link capture ----------
test('referral codes follow the backend rule: 6-16 letters or digits, case-insensitive', () => {
  for (const [raw, expected] of [['abc123', 'ABC123'], [' Ab12Cd34 ', 'AB12CD34'], ['A'.repeat(16), 'A'.repeat(16)], ['abc12', null], ['A'.repeat(17), null], ['abc-123', null], ['', null], [null, null], [42, null], ['ab c123', null]]) assert.equal(parseReferralCode(raw), expected, String(raw));
  assert.equal(referralFromUrl('https://x.example/?ref=abc123&utm=1'), 'ABC123');
  assert.equal(referralFromUrl('https://x.example/?ref=<script>'), null);
  assert.equal(referralFromUrl('not a url'), null);
});

test('the referral cookie is first-party, readable by checkout, Lax, 30 days, and Secure only in production', () => {
  assert.deepEqual(referralCookie('ABC123', true), { name: 'resystem_ref', value: 'ABC123', maxAge: 30 * 86400, path: '/', sameSite: 'lax', secure: true, httpOnly: false });
  assert.equal(referralCookie('ABC123', false).secure, false);
  assert.equal(REF_MAX_AGE, 2592000);
  assert.equal(readReferralCookie('a=1; resystem_ref=abc123; b=2'), 'ABC123');
  assert.equal(readReferralCookie('resystem_ref=bad!'), null);
  assert.equal(readReferralCookie('resystem_ref=%E0%A4%A'), null);
  assert.equal(readReferralCookie(''), null);
});

const plain = value => JSON.parse(JSON.stringify(value));
function loadProxy(env) {
  return clientRenderer({
    'next/server': require('next/server'),
    '@/lib/auth/security': { openSession: async () => null, safeInvestorPath: path => path, SESSION_COOKIE: 'resystem_investor_session' },
  }, {}, {}, { process: { env } }).load('src/proxy.ts');
}

test('the proxy stores a ?ref= code on any page (last link wins) and keeps the investor sign-in gate', async () => {
  const { NextRequest } = require('next/server');
  const env = { NODE_ENV: 'production' };
  const { proxy, config } = loadProxy(env);
  {
    const landing = await proxy(new NextRequest('https://investor.example.invalid/?ref=abc123', { headers: { cookie: 'resystem_ref=OLDCODE1' } }));
    const cookie = landing.headers.get('set-cookie');
    assert.match(cookie, /^resystem_ref=ABC123;/);
    assert.match(cookie, /Max-Age=2592000/);
    assert.match(cookie, /SameSite=lax/i);
    assert.match(cookie, /Path=\//);
    assert.doesNotMatch(cookie, /HttpOnly/i);
    assert.match(cookie, /Secure/);
    env.NODE_ENV = 'development';
    assert.doesNotMatch((await proxy(new NextRequest('http://localhost:3000/?ref=abc123'))).headers.get('set-cookie'), /Secure/);
    assert.equal(landing.headers.get('location'), null);
    assert.equal((await proxy(new NextRequest('https://investor.example.invalid/?ref=x'))).headers.get('set-cookie'), null);
    const gated = await proxy(new NextRequest('https://investor.example.invalid/invest/home?ref=abc123'));
    assert.equal(gated.status, 307);
    assert.match(gated.headers.get('location'), /\/invest\?next=/);
    assert.match(gated.headers.get('set-cookie'), /resystem_ref=ABC123/);
    assert.equal((await proxy(new NextRequest('https://investor.example.invalid/invest'))).headers.get('location'), null);
  }
  assert.equal(config.matcher[0], '/invest/:path*');
  assert.deepEqual(plain(config.matcher[1].has), [{ type: 'query', key: 'ref' }]);
  const source = new RegExp(`^${config.matcher[1].source}$`);
  for (const path of ['/', '/projects/abc', '/business-opportunity']) assert.ok(source.test(path), path);
  for (const path of ['/api/platform/referral', '/_next/static/a.js', '/images/social-share.png', '/invest/home']) assert.ok(!source.test(path), path);
});

// ---------- BFF allowlist ----------
const config = proxyConfig({ PLATFORM_API_BASE: 'http://127.0.0.1:3005/v1', PLATFORM_APP_ORIGIN: 'https://localhost:3002', INVESTMENT_PORTAL_ENABLED: 'true' });
const bff = (path, options = {}) => new Request(`https://localhost:3002/api/platform/${path}`, options);
test('the BFF allows only the investor referral routes, with Origin and CSRF on the choice', async () => {
  const seen = [];
  const fetcher = async (url, init) => { seen.push([url, init.method, init.headers.get('x-csrf-token'), init.body ? new TextDecoder().decode(init.body) : null]); return Response.json({ ok: true }); };
  assert.equal((await proxyPlatform(bff('referral'), ['referral'], config, fetcher)).status, 200);
  assert.equal((await proxyPlatform(bff('referral/commissions?cursor=abc'), ['referral', 'commissions'], config, fetcher)).status, 200);
  const choice = { method: 'POST', headers: { Origin: config.origin, 'X-CSRF-Token': 'csrf', 'Content-Type': 'application/json' }, body: '{"choice":"CASH"}' };
  assert.equal((await proxyPlatform(bff('referral/commissions/c_1/choice', choice), ['referral', 'commissions', 'c_1', 'choice'], config, fetcher)).status, 200);
  assert.deepEqual(seen, [
    ['http://127.0.0.1:3005/v1/referral', 'GET', null, null],
    ['http://127.0.0.1:3005/v1/referral/commissions?cursor=abc', 'GET', null, null],
    ['http://127.0.0.1:3005/v1/referral/commissions/c_1/choice', 'POST', 'csrf', '{"choice":"CASH"}'],
  ]);
  const before = seen.length;
  const noCsrf = { ...choice, headers: { Origin: config.origin, 'Content-Type': 'application/json' } };
  assert.equal((await proxyPlatform(bff('referral/commissions/c_1/choice', noCsrf), ['referral', 'commissions', 'c_1', 'choice'], config, fetcher)).status, 403);
  const foreign = { ...choice, headers: { ...choice.headers, Origin: 'https://attacker.example' } };
  assert.equal((await proxyPlatform(bff('referral/commissions/c_1/choice', foreign), ['referral', 'commissions', 'c_1', 'choice'], config, fetcher)).status, 403);
  for (const [path, method] of [['referral', 'POST'], ['referral/commissions/c_1/choice', 'GET'], ['referral/commissions', 'POST'], ['admin/referral/commissions', 'GET'], ['admin/referral/cash-claims/x/complete', 'POST']]) {
    const init = method === 'GET' ? {} : { method, headers: { Origin: config.origin, 'X-CSRF-Token': 'csrf', 'Content-Type': 'application/json' }, body: '{}' };
    assert.equal((await proxyPlatform(bff(path, init), path.split('/'), config, fetcher)).status, 404, `${method} ${path}`);
  }
  assert.equal(seen.length, before);
});

test('the vendored OpenAPI bundle carries the referral routes, purchase referral code and portal fields', () => {
  const api = JSON.parse(readFileSync(new URL('../artifacts/platform/openapi.json', import.meta.url)));
  for (const path of ['/v1/referral', '/v1/referral/commissions', '/v1/referral/commissions/{id}/choice']) assert.ok(api.paths[path], path);
  const generated = readFileSync(new URL('../src/lib/platform/api.generated.ts', import.meta.url), 'utf8');
  assert.match(generated, /"listingStatus"\?: "LIVE" \| "COMING_SOON"/);
  assert.match(generated, /"minBlocks"\?: number/);
  assert.match(generated, /"requiresHni": boolean/);
  assert.match(generated, /"kycStatus": "approved" \| "pending" \| "rejected" \| "incomplete" \| "not_requested"/);
});

// ---------- Purchase rules and fractional shares ----------
test('formatShares shows 1/100-block units for V5 and leaves V4 whole shares unchanged', () => {
  assert.equal(formatShares('120', 100), '1.2');
  assert.equal(formatShares('5', 100), '0.05');
  assert.equal(formatShares('100', 100), '1');
  assert.equal(formatShares('1200'), '1,200');
  assert.equal(formatShares('1200', 1), '1,200');
  assert.equal(formatShares('12', 7), '12');
  assert.equal(unitsPerBlockOf({ unitsPerBlock: 100 }), 100);
  for (const value of [undefined, null, {}, { unitsPerBlock: '100' }, { unitsPerBlock: 0 }, { unitsPerBlock: 50 }, { unitsPerBlock: 1.5 }]) assert.equal(unitsPerBlockOf(value), 1);
  assert.equal(totalShares([{ totalShares: '3' }, { totalShares: '120', unitsPerBlock: 100 }]), '4.2');
  assert.equal(totalShares([{ totalShares: '3' }, { totalShares: '4' }]), '7');
  assert.equal(totalShares([]), '0');
});

test('the minimum mirrors the backend: at least minBlocks, or exactly the rest when fewer remain', () => {
  assert.equal(minimumBlocks({ minBlocks: 4 }), 4);
  for (const value of [undefined, null, { minBlocks: 0 }, { minBlocks: -2 }, { minBlocks: 1.5 }]) assert.equal(minimumBlocks(value), 1);
  const cases = [[4n, 4, 100n, true], [3n, 4, 100n, false], [10n, 4, 100n, true], [2n, 4, 2n, true], [1n, 4, 2n, false], [3n, 4, 2n, false], [1n, 1, 0n, true], [3n, 4, null, false]];
  for (const [quantity, min, remaining, ok] of cases) assert.equal(meetsMinimum(quantity, min, remaining), ok, `${quantity}/${min}/${remaining}`);
  assert.equal(lowestQuantity(4, 100n), 4n);
  assert.equal(lowestQuantity(4, 2n), 2n);
  assert.equal(lowestQuantity(4, 0n), 4n);
  assert.equal(lowestQuantity(4, null), 4n);
});

test('an expected yearly return reads as a range, one figure or not set', () => {
  const label = (low, high, deploymentMode = 'MULTICHAIN') => indicativeYieldLabel({ deploymentMode, indicativeYieldBps: low, indicativeYieldMaxBps: high });
  assert.equal(label(1000, 3000), '10–30%');
  assert.equal(label(1250, 4050), '12.5–40.5%');
  assert.equal(label(0, 500), '0–5%');
  assert.equal(label(1200, null), '12%');
  assert.equal(label(1200), '12%');
  for (const [low, high] of [[null, null], [undefined, undefined], [null, 3000], [3000, 1000], [-1, 100], [10.5, 100], [1000, 10001], [300001000, undefined]]) assert.equal(label(low, high), null);
  assert.equal(label(1000000, null, 'INFRA'), '10,000%');
  assert.equal(indicativeYieldLabel(null), null);
});

test('eligibility notices follow the backend refusal order', () => {
  assert.equal(purchaseNotice({ listingStatus: 'COMING_SOON', kycStatus: 'pending', requiresHni: true }), 'coming_soon');
  for (const kycStatus of ['pending', 'rejected', 'incomplete', 'not_requested', undefined]) assert.equal(purchaseNotice({ listingStatus: 'LIVE', kycStatus, requiresHni: true }), 'kyc');
  assert.equal(purchaseNotice({ listingStatus: 'LIVE', kycStatus: 'approved', requiresHni: true }), 'hni');
  assert.equal(purchaseNotice({ kycStatus: 'approved', requiresHni: false }), null);
});

// ---------- With the flag off ----------
test('with the flag off the BFF returns 404 for every referral route and never calls the backend', async () => {
  const off = proxyConfig({ PLATFORM_API_BASE: 'http://127.0.0.1:3005/v1', PLATFORM_APP_ORIGIN: 'https://localhost:3002', INVESTMENT_PORTAL_ENABLED: 'false' });
  const seen = [];
  const fetcher = async url => { seen.push(url); return Response.json({ ok: true }); };
  const write = { method: 'POST', headers: { Origin: off.origin, 'X-CSRF-Token': 'csrf', 'Content-Type': 'application/json' }, body: '{"choice":"CASH"}' };
  for (const [path, init] of [['referral', {}], ['referral/commissions', {}], ['referral/commissions?cursor=abc', {}], ['referral/commissions/c_1/choice', write]]) {
    const response = await proxyPlatform(bff(path, init), path.split('?')[0].split('/'), off, fetcher);
    assert.equal(response.status, 404, path);
  }
  assert.deepEqual(seen, []);
  assert.equal((await proxyPlatform(bff('notifications'), ['notifications'], off, fetcher)).status, 200);
  assert.deepEqual(seen, ['http://127.0.0.1:3005/v1/notifications']);
  // A hand-built config without the flag also stays closed.
  const { portal, ...bare } = config;
  assert.equal(portal, true);
  assert.equal((await proxyPlatform(bff('referral'), ['referral'], bare, fetcher)).status, 404);
});

function referralPage(env) {
  const notFound = () => { throw new Error('NEXT_HTTP_ERROR_FALLBACK;404'); };
  let connected = 0;
  const { default: Page } = clientRenderer({
    'next/navigation': { notFound },
    'next/server': { connection: async () => { connected += 1; } },
    '@/components/invest/Referrals': { InvestorReferrals: () => null },
  }, {}, {}, { process: { env } }).load('src/app/invest/(authenticated)/referrals/page.tsx');
  return { Page, connected: () => connected };
}

test('/invest/referrals is the normal not-found page with the flag off and renders with it on', async () => {
  for (const env of [{}, { INVESTMENT_PORTAL_ENABLED: 'false' }]) {
    const page = referralPage(env);
    await assert.rejects(page.Page(), /NEXT_HTTP_ERROR_FALLBACK;404/);
    assert.equal(page.connected(), 1, 'the flag is read at request time');
  }
  const on = referralPage({ INVESTMENT_PORTAL_ENABLED: 'true' });
  const element = await on.Page();
  assert.equal(element.type.name, 'InvestorReferrals');
  assert.equal(on.connected(), 1);
});

test('flag-off notices need their backend field; a session saying KYC is not required or the investor is HNI hides that notice', () => {
  for (const kycStatus of ['not_requested', 'pending', 'incomplete', undefined]) assert.equal(purchaseNotice({ kycStatus, requiresHni: undefined }, false), null, String(kycStatus));
  assert.equal(purchaseNotice({ kycStatus: 'pending', kycRequired: true }, false), 'kyc');
  assert.equal(purchaseNotice({ kycStatus: 'approved', kycRequired: true }, false), null);
  assert.equal(purchaseNotice({ listingStatus: 'COMING_SOON' }, false), 'coming_soon');
  assert.equal(purchaseNotice({ kycStatus: 'not_requested', requiresHni: true }, false), 'hni');
  assert.equal(purchaseNotice({ kycStatus: 'not_requested', requiresHni: true, isHni: true }, false), null);
  // Flag on: unchanged unless the backend says otherwise.
  assert.equal(purchaseNotice({ kycStatus: 'not_requested' }), 'kyc');
  assert.equal(purchaseNotice({ kycStatus: 'not_requested', kycRequired: false }), null);
  assert.equal(purchaseNotice({ kycStatus: 'approved', requiresHni: true, isHni: true }), null);
});
