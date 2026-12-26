// The public pages as a whole: what is read to show them and what never is, which address shows what, how a failure looks,
// what link previews get, how referral links are kept, and what a first visit has to load.
// The pages run with their real server modules. Only the platform's answers and Next's request functions are stand-ins.
import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { AsyncLocalStorage } from 'node:async_hooks';
import { readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { Writable } from 'node:stream';
import { JSDOM } from 'jsdom';
import React from 'react';
import { renderToPipeableStream } from 'react-dom/server';
import { clientRenderer } from './client-renderer.mjs';
import { CATALOGUE_ANCHOR, parseReferralCode, readReferralCookie, REF_COOKIE } from '../src/lib/referral-link.ts';
import { QUESTIONS, STEPS } from '../src/lib/site-content.ts';

const require = createRequire(import.meta.url);
const originalFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = originalFetch; });

// ---------- The platform's public answers ----------
const now = Date.parse('2026-12-25T12:00:00Z');
class Today extends Date { constructor(...at) { super(...(at.length ? at : [now])); } static now() { return now; } }
const A = 'aaaaaaaa-1111-4111-8111-111111111111', B = 'bbbbbbbb-2222-4222-8222-222222222222';
const HOME_OF_A = '/projects/idos-aaaaaaaa1111';
const record = (id, title, extra = {}) => ({ id, title, description: `${title} description`, status: 'PUBLISHED', deploymentMode: 'MULTICHAIN', maxFractions: '10000', totalValueUsdtAtomic: '250000000000', unitPriceUsdtAtomic: '25000000', unitPriceReaedAtomic: '90000000000000000000', category: 'Finance', media: [], ...extra });
const supply = id => ({
  projectId: id, maxFractions: '10000', reservedBlocks: '8000', saleable: '2000', sold: '8', pendingReservations: '0', available: '1992', issuedOnChains: '8',
  chains: [{ chainId: 97, network: 'bsc', name: 'BNB Smart Chain Testnet', status: 'DEPLOYED', contract: `0x${'7'.repeat(40)}`, explorerUrl: 'https://explorer.example/address', issued: '8', chainCap: null, saleOpen: true }],
  phases: [{ number: 2, name: 'Seed', status: 'ACTIVE', whitelist: false, requiresHni: false, blocks: '2000', sold: '8', reserved: '0', available: '1992', priceUsdtMicros: '25000000', startsAt: null, endsAt: null }],
});
const revenue = id => ({
  projectId: id, fresh: true, complete: true, readAt: '2026-12-25T11:59:00Z', paymentsTruncated: false, chains: [{ chainId: 97, fundedUsdtMicros: '8000000' }],
  totals: { fundedUsdtMicros: '8000000', claimedUsdtMicros: '4000000', unclaimedUsdtMicros: '4000000', last30DaysUsdtMicros: '8000000', todayUsdtMicros: '8000000', monthUsdtMicros: '8000000' },
  days: Array.from({ length: 30 }, (_, i) => ({ date: new Date(Date.parse('2026-11-26T00:00:00Z') + i * 86400000).toISOString().slice(0, 10), usdtMicros: i === 29 ? '8000000' : '0' })),
  payments: [{ chainId: 97, network: 'bsc', name: 'BNB Smart Chain Testnet', txHash: `0x${'1'.repeat(64)}`, explorerUrl: 'https://explorer.example/tx', block: '9', at: '2026-12-25T08:00:00Z', usdtMicros: '8000000' }],
});
const list = (...items) => ({ items, nextCursor: null });
/** Two published products with an open sale, by the address below the platform's /v1/. */
const published = (extra = {}) => ({
  projects: list(record(A, 'IDOS'), record(B, 'INFRA Global')),
  ...Object.fromEntries([[A, 'IDOS'], [B, 'INFRA Global']].flatMap(([id, title]) => [[`projects/${id}`, record(id, title)], [`projects/${id}/supply`, supply(id)], [`projects/${id}/multichain/revenue`, revenue(id)]])), ...extra,
});
const API = 'https://api.example.invalid/v1/', env = { PLATFORM_API_BASE: API.slice(0, -1), PLATFORM_APP_ORIGIN: 'https://investor.example.invalid' };
/** Answers by address, or a function for all of them. Whatever is not listed does not exist. Every request is written down. */
let asked = [];
function platform(answers) {
  asked = [];
  globalThis.fetch = async (url, options) => {
    const at = String(url).replace(API, ''); asked.push({ at, ...options });
    const answer = await (typeof answers === 'function' ? answers(at) : answers[at]);
    if (answer instanceof Error) throw answer;
    return answer === undefined ? new Response('{}', { status: 404 }) : answer instanceof Response ? answer : Response.json(answer);
  };
}

// ---------- The pages ----------
/** Next stops a page with an error of its own. This one carries the status, so a test can tell it from a failure. */
const stop = status => location => { throw Object.assign(new Error(`HTTP ${status}`), { status, location }); };
let visitors = 0;
const ownRead = () => { visitors++; throw new Error('A public page asked who is visiting'); };
const next = { 'server-only': {}, 'node:buffer': { Buffer }, 'next/cache': { cacheLife() {} }, 'next/server': { connection: async () => {} }, 'next/headers': { cookies: ownRead, headers: ownRead }, 'next/navigation': { notFound: stop(404), permanentRedirect: stop(308) } };
const pages = (clock = {}, modules = next) => clientRenderer(modules, {}, { Date: Today, ...clock }, { process: { env }, Response }).load;
const load = pages();
const Home = load('src/app/page.tsx'), Project = load('src/app/projects/[slug]/page.tsx'), Missing = load('src/app/not-found.tsx'), Failed = load('src/app/projects/[slug]/error.tsx');
const at = slug => ({ params: Promise.resolve({ slug }) });
const el = React.createElement, tick = () => new Promise(setImmediate);

/** The page as the server sends it: complete, or only what it can send while the platform has not answered. */
const draw = (page, { early = false } = {}) => new Promise((done, fail) => {
  let html = '';
  const out = new Writable({ write(part, _, ready) { html += part; ready(); } }), show = () => done(new JSDOM(html).window.document);
  const stream = renderToPipeableStream(el('html', null, el('body', null, page)), {
    progressiveChunkSize: Infinity, onShellError: fail, onError(error) { if (!early) fail(error); },
    onShellReady() { if (early) { stream.pipe(out); setImmediate(() => { show(); stream.abort(); }); } },
    onAllReady() { if (!early) stream.pipe(out.on('finish', show)); },
  });
});
const text = node => node.textContent.replace(/\s+/g, ' ').trim();
const facts = node => Object.fromEntries([...node.querySelectorAll('dt')].map(term => [text(term), text(term.nextElementSibling)]));
/** Everything a visitor reads, without the worked example: that one counts with example numbers and says so. */
const words = doc => { const copy = doc.body.cloneNode(true); for (const node of copy.querySelectorAll('style, script, .split')) node.remove(); return text(copy); };
const FIGURE = /\$\s?\d|\d[\d,.]* (USDT|shares?)\b/;
const names = doc => [...doc.querySelectorAll('#explore article h3')].map(text);

// ---------- What is read, and what happens when it cannot be read ----------
test('the home page arrives with every product, its confirmed figures and its own address', async () => {
  platform(published());
  const doc = await draw(Home.default()), cards = [...doc.querySelectorAll('#explore article')];
  assert.deepEqual(cards.map(card => [text(card.querySelector('h3')), text(card.querySelector('header p')), card.querySelector('a').getAttribute('href'), facts(card)]), [
    ['IDOS', 'IDOS description', HOME_OF_A, { 'One share': '25 USDT', 'On sale': '1,992 shares' }],
    ['INFRA Global', 'INFRA Global description', '/projects/infra-global-bbbbbbbb2222', { 'One share': '25 USDT', 'On sale': '1,992 shares' }],
  ]);
  assert.equal(text(doc.querySelector('.revenue__figure')), '$16.00'); assert.match(text(doc.querySelector('#calculate')), /Invest 100 USDT/);
  assert.equal(text(doc.querySelector('.foot small')), '© 2026 Resystem.org');
});

test('a public page reads published data only, and neither asks nor tells who is visiting', async () => {
  const figures = [A, B].flatMap(id => [`projects/${id}/supply`, `projects/${id}/multichain/revenue`]);
  for (const [page, reads] of [[() => Home.default(), ['projects', ...figures]], [() => Project.default(at('idos-aaaaaaaa1111')), ['projects', `projects/${A}`, ...figures]]]) {
    platform(published()); visitors = 0; await draw(await page());
    assert.deepEqual([...new Set(asked.map(request => request.at))].sort(), reads.sort()); assert.equal(visitors, 0);
    for (const { method, headers, credentials, redirect, cache } of asked) assert.deepEqual({ method, headers: { ...headers }, credentials, redirect, cache }, { method: undefined, headers: { Accept: 'application/json', Origin: env.PLATFORM_APP_ORIGIN }, credentials: 'omit', redirect: 'error', cache: 'no-store' });
  }
});

test('before the platform answers the page is already there, without a product or a figure', async () => {
  platform(() => new Promise(() => {}));
  const doc = await draw(Home.default(), { early: true }), all = words(doc);
  for (const sentence of ['Own a piece of what’s next.', 'Loading published products…', ...STEPS.map(step => step.title), ...QUESTIONS.map(({ q }) => q), 'Desert Tech Cloud Services LLC']) assert.ok(all.includes(sentence), sentence);
  assert.doesNotMatch(all, FIGURE); assert.deepEqual(names(doc), []);
});

test('an outage still brings the page, without a figure and without the details of the failure', async () => {
  for (const failure of [() => new Error('connect ECONNREFUSED 10.0.0.7'), () => new Response('operator note', { status: 503 }), () => ({ items: 'broken' })]) {
    platform(failure);
    const all = words(await draw(Home.default()));
    assert.match(all, /Own a piece of what’s next\..*Loading published products….*Sign in with reID/); assert.doesNotMatch(all, FIGURE); assert.doesNotMatch(all, /ECONNREFUSED|10\.0\.0\.7|operator note|50[23]/);
  }
});

test('a slow platform cannot hold the page back: names come without figures, and if need be the page without both', async () => {
  /** Lets the waiting time pass by hand, as soon as nothing more happens without waiting. */
  const visit = async answers => {
    const timers = new Map(); let key = 0, passed = 0, doc; platform(answers);
    draw(pages({ setTimeout(run, ms, ...rest) { timers.set(++key, { ms, run: () => run(...rest) }); return key; }, clearTimeout: id => timers.delete(id) })('src/app/page.tsx').default()).then(page => { doc = page; });
    while (!doc) { for (let i = 0; i < 40 && !doc; i++) await tick(); const [id, timer] = [...timers][0] ?? []; if (!doc) { assert.ok(timer, 'The page waits for something that never comes'); timers.delete(id); passed += timer.ms; timer.run(); } }
    return { doc, passed };
  };
  const { projects } = published(), figures = await visit(at => (at === 'projects' ? projects : new Promise(() => {})));
  assert.deepEqual(names(figures.doc), ['IDOS', 'INFRA Global']); assert.doesNotMatch(words(figures.doc), FIGURE); assert.ok(figures.passed <= 3000, `${figures.passed} ms`);
  const nothing = await visit(() => new Promise(() => {}));
  assert.deepEqual(names(nothing.doc), []); assert.match(words(nothing.doc), /Loading published products…/); assert.ok(nothing.passed <= 4000, `${nothing.passed} ms`);
});

// ---------- The address of a product ----------
test('a product has one address: every other one leads there for good, and what is not published is not found', async () => {
  platform(published());
  const doc = await draw(await Project.default(at('idos-aaaaaaaa1111'))), canonical = `https://shares.resystem.org${HOME_OF_A}`;
  assert.equal(text(doc.querySelector('h1')), 'IDOS'); assert.match(words(doc), /25 USDT.*1,992 shares.*Invest in IDOS/);
  assert.equal(Project.instant, false); // the whole answer waits for the address, so a redirect is a real 308
  for (const slug of [A, A.toUpperCase(), 'IDOS-AAAAAAAA1111', 'its-old-name-aaaaaaaa1111', `idos-${A.replaceAll('-', '')}`]) {
    await assert.rejects(Project.default(at(slug)), { status: 308, location: HOME_OF_A }, slug);
    const meta = await Project.generateMetadata(at(slug)); assert.equal(meta.alternates.canonical, canonical); assert.equal(meta.openGraph.url, canonical);
  }
  for (const slug of ['cccccccc-3333-4333-8333-333333333333', 'idos-cccccccc3333']) for (const read of [Project.default, Project.generateMetadata]) await assert.rejects(read(at(slug)), { status: 404 }, slug);
  // What cannot be an address of ours is turned away without asking the platform.
  asked = []; for (const slug of ['idos', '../../wallet', '..%2Fwallet', 'idos aaaaaaaa1111', '', `${'x'.repeat(140)}-aaaaaaaa1111`]) await assert.rejects(Project.default(at(slug)), { status: 404 }, slug);
  assert.deepEqual(asked, []);
  platform({ ...published(), [`projects/${A}`]: record(A, 'IDOS', { status: 'DRAFT' }) }); await assert.rejects(Project.default(at(A)), { status: 404 }); // withdrawn just now
});

test('a product that could not be read is a failure, not a missing page, and its page can be read again', async () => {
  for (const [status, answer] of [[503, () => new Response('operator note', { status: 503 })], [502, () => new Error('connect ECONNREFUSED 10.0.0.7')]]) {
    platform(at => (at === 'projects' ? published().projects : answer()));
    for (const read of [Project.default, Project.generateMetadata]) await assert.rejects(read(at('idos-aaaaaaaa1111')), error => error.status === status && !/ECONNREFUSED|10\.0|operator note/.test(error.message));
  }
  // Next's own error boundary draws the page, with the function that reads the project again on the server.
  const { ErrorBoundaryHandler } = require('next/dist/client/components/error-boundary'); let again = 0;
  const boundary = Object.assign(new ErrorBoundaryHandler({ pathname: HOME_OF_A, errorComponent: Failed.default }), { retry() { again++; }, reset() { throw new Error('This only draws the failure once more'); } });
  boundary.state = { ...boundary.state, error: { thrownValue: new Error('operator note') } };
  const shown = boundary.render(), doc = await draw(shown); assert.equal(text(doc.querySelector('main div')), 'Project information is temporarily unavailablePlease try again shortly.Try againAll products');
  Failed.default(shown.props.children.at(-1).props).props.children.find(child => child.type === 'button').props.onClick(); assert.equal(again, 1);
});

test('every public page has one main heading, no id twice, and no link that leads nowhere', async () => {
  platform(published());
  const home = await draw(Home.default()), missing = await draw(el(Missing.default));
  const all = { home, product: await draw(await Project.default(at('idos-aaaaaaaa1111'))), missing, failed: await draw(el(Failed.default)) };
  for (const [name, doc] of Object.entries(all)) {
    assert.equal(doc.querySelectorAll('h1').length, 1, name); assert.equal(doc.querySelectorAll('main').length, 1, name);
    const ids = [...doc.querySelectorAll('[id]')].map(node => node.id); assert.equal(new Set(ids).size, ids.length, `${name}: ${ids}`);
    for (const link of doc.querySelectorAll('a')) {
      const href = link.getAttribute('href'), [page, anchor] = href.split('#'); assert.ok(text(link) || link.getAttribute('aria-label'), `${name}: a link without a name to ${href}`);
      if (anchor) assert.ok((page === '/' ? home : doc).getElementById(anchor), `${name}: ${href}`); else assert.match(href, /^\/$|^\/invest$|^\/projects\/|^https:\/\//, name);
      if (link.target === '_blank') assert.match(link.rel, /noopener/, href);
    }
  }
  assert.equal(text(missing.querySelector('main div')), 'This page isn’t here.The product may have been renamed or closed. Everything open to investors is on the home page.Explore opportunities');
  assert.equal(Missing.metadata.title, 'Page not found — reSystem Investment');
});

// ---------- Links from outside ----------
globalThis.AsyncLocalStorage = AsyncLocalStorage; // Next's test functions expect it, as in its own server
const { NextRequest } = require('next/server'), { unstable_doesMiddlewareMatch: matches, unstable_getResponseFromNextConfig: configured, getRewrittenUrl } = require('next/experimental/testing/server');
const SITE = 'https://shares.resystem.org', plain = value => JSON.parse(JSON.stringify(value));
const { proxy, config } = clientRenderer({ 'next/server': require('next/server'), '@/lib/auth/security': {} }, {}, {}, { process: { env: { NODE_ENV: 'production' } } }).load('src/proxy.ts');

test('a referral link is kept for 30 days wherever it opens, and the visitor still gets that page', async () => {
  const visit = address => proxy(new NextRequest(`${SITE}${address}`, { headers: { cookie: `${REF_COOKIE}=EARLIER1` } })), runs = url => matches({ config: plain(config), url });
  for (const address of ['/?ref=abc123', `${HOME_OF_A}?utm_source=x&ref=abc123&shares=2`, '/not-a-page?ref=abc123']) {
    assert.ok(runs(address), address); const answer = await visit(address);
    assert.equal(answer.headers.get('x-middleware-next'), '1'); assert.equal(answer.headers.get('location'), null); // the page and the rest of its address stay as they are
    const { name, value, path, maxAge, secure, sameSite, httpOnly } = answer.cookies.get(REF_COOKIE);
    assert.deepEqual([name, value, path, maxAge, secure, sameSite, httpOnly], [REF_COOKIE, 'ABC123', '/', 30 * 86400, true, 'lax', false]); // the newest link wins, and checkout can read it
    assert.equal(readReferralCookie(answer.headers.get('set-cookie').split(';')[0]), 'ABC123');
  }
  for (const code of ['', 'abc', 'a'.repeat(17), 'abc-123', '<script>', 'https://evil.example']) { assert.equal(parseReferralCode(code), null, code); assert.equal((await visit(`/?ref=${encodeURIComponent(code)}`)).headers.get('set-cookie'), null, code); }
  // Without a code no public page waits for the proxy, and files and data never do.
  for (const address of ['/', HOME_OF_A, '/?utm_source=x', '/api/public/catalogue?ref=abc123', '/_next/static/a.js?ref=abc123', '/images/social-share.png?ref=abc123']) assert.ok(!runs(address), address);
});

test('the shared business-opportunity link opens the products and keeps nothing but a valid code', async () => {
  const { GET } = clientRenderer({}, {}, {}, { Response }).load('src/app/business-opportunity/route.ts'); platform(published());
  const target = async query => { const answer = await GET(new Request(`${SITE}/business-opportunity${query}`)); assert.equal(answer.status, 307); assert.equal(answer.headers.get('cache-control'), 'no-store'); return answer.headers.get('location'); };
  assert.equal(await target('?ref=abc123&utm_source=x'), `${SITE}/?ref=ABC123${CATALOGUE_ANCHOR}`);
  for (const query of ['', '?ref=..%2F', '?ref=https://evil.example', '?next=//evil.example']) assert.equal(await target(query), `${SITE}/${CATALOGUE_ANCHOR}`, query);
  assert.equal((await draw(Home.default())).querySelector(CATALOGUE_ANCHOR).querySelectorAll('article').length, 2);
});

test('an old address with the full project number goes to the redirect route before a page is drawn', async () => {
  const { default: nextConfig } = await import('../next.config.ts'), open = path => configured({ url: `${SITE}${path}`, nextConfig });
  for (const id of [A, A.toUpperCase()]) assert.equal(getRewrittenUrl(await open(`/projects/${id}?ref=abc123`)), `${SITE}/api/public/project-redirect/${id}?ref=abc123`);
  for (const path of ['/', HOME_OF_A, `/projects/${A}/more`]) { const answer = await open(path); assert.equal(getRewrittenUrl(answer), null, path); assert.equal(answer.headers.get('x-frame-options'), 'DENY'); }
});

// ---------- What a first visit has to load ----------
test('the 3D engine comes later and only on the home page, and no public page loads the dashboard', () => {
  /** The imports a page runs at once, as written. One that it only asks for later is not among them. */
  const loads = (file, more = {}) => { const seen = new Set(); pages({}, new Proxy({ ...next, ...more }, { getOwnPropertyDescriptor(modules, name) { seen.add(name); return Reflect.getOwnPropertyDescriptor(modules, name); } }))(file); return [...seen]; };
  const home = loads('src/app/page.tsx'), product = loads('src/app/projects/[slug]/page.tsx'), layout = loads('src/app/layout.tsx', { 'next/font/local': { __esModule: true, default: () => ({}) } });
  assert.ok(home.some(name => name.endsWith('hero/Hero'))); assert.ok(!product.some(name => /hero/.test(name)));
  for (const names of [home, product, layout]) {
    const packages = names.filter(name => !/^@?\.{0,2}\//.test(name)); assert.deepEqual(packages.filter(name => !['next/cache', 'next/font/local', 'next/headers', 'next/link', 'next/navigation', 'next/server', 'node:buffer', 'react', 'react-dom', 'react/jsx-runtime', 'server-only', 'swr'].includes(name)), []);
    assert.deepEqual(names.filter(name => /invest\/(?!ReidDeviceSignIn$)|PlatformProvider/.test(name)), []); // signing in is the only part both sides share
  }
  assert.deepEqual(layout.filter(name => name.endsWith('.css')), ['./fonts/fallbacks.css', '../styles/base.css', '../styles/chrome.css', '../styles/hero.css', '../styles/sections.css']);
  const source = new URL('../src/', import.meta.url), using = name => readdirSync(source, { recursive: true }).filter(file => /(?<!\.d)\.tsx?$/.test(file) && name.test(readFileSync(new URL(file, source), 'utf8')));
  assert.deepEqual(using(/["']three["'/]/), ['components/site/hero/engine.ts']); assert.deepEqual(using(/["'][^"'\s]*\/engine["']/), ['components/site/hero/Hero.tsx']);
});
