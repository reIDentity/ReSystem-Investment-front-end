// The public pages as a whole: what is read to show them and what never is, which address shows what, how a failure looks,
// what link previews get, how referral links are kept, and what a first visit has to load.
// The pages run with their real server modules. Only the platform's answers and Next's request functions are stand-ins.
import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { AsyncLocalStorage } from 'node:async_hooks';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { Writable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';
import React from 'react';
import { renderToPipeableStream } from 'react-dom/server';
import { clientRenderer } from './client-renderer.mjs';
import { businessOpportunityTarget, CATALOGUE_ANCHOR, parseReferralCode, readReferralCookie, referralCookie, referralFromUrl } from '../src/lib/referral-link.ts';
import { ECOSYSTEM, QUESTIONS, STEPS } from '../src/lib/site-content.ts';

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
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
const ownRead = () => { throw new Error('A public page asked who is visiting'); };
const next = { 'server-only': {}, 'node:buffer': { Buffer }, 'next/cache': { cacheLife() {} }, 'next/server': { connection: async () => {} }, 'next/headers': { cookies: ownRead, headers: ownRead }, 'next/navigation': { notFound: stop(404), permanentRedirect: stop(308) } };
const pages = (clock = {}) => clientRenderer(next, {}, { Date: Today, ...clock }, { process: { env }, Response }).load;
const load = pages();
const Home = load('src/app/page.tsx'), Project = load('src/app/projects/[slug]/page.tsx');
const at = slug => ({ params: Promise.resolve({ slug }) });

/** The page as the server sends it: complete, or only what it can send while the platform has not answered. */
const draw = (page, { early = false } = {}) => new Promise((done, fail) => {
  let html = '';
  const out = new Writable({ write(part, _, ready) { html += part; ready(); } }), send = () => { stream.pipe(out); if (early) { done(new JSDOM(html).window.document); stream.abort(); } };
  if (!early) out.on('finish', () => done(new JSDOM(html).window.document));
  const stream = renderToPipeableStream(page, { progressiveChunkSize: Infinity, [early ? 'onShellReady' : 'onAllReady']: send, onShellError: fail, onError: error => { if (!early) fail(error); } });
});
const text = node => node.textContent.replace(/\s+/g, ' ').trim();
const texts = (node, query) => [...node.querySelectorAll(query)].map(text);
const facts = node => Object.fromEntries([...node.querySelectorAll('dt')].map(term => [text(term), text(term.nextElementSibling)]));
/** Everything a visitor reads, without the worked example: that one counts with example numbers and says so. */
const words = doc => { const copy = doc.body.cloneNode(true); for (const node of copy.querySelectorAll('style, script, .split')) node.remove(); return text(copy); };
const until = async ready => { for (let i = 0; i < 200 && !ready(); i++) await new Promise(setImmediate); assert.ok(ready(), 'still waiting'); };

// ---------- The home page ----------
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

test('DEBUG', async () => {
  platform(published());
  const doc = await draw(Home.default());
  console.log('HEADINGS', [...doc.querySelectorAll('h1,h2,h3,h4')].map(h => `${h.tagName} ${text(h)}${h.closest('dialog') ? ' (dialog)' : ''}`));
  const ids = [...doc.querySelectorAll('[id]')].map(n => n.id); console.log('IDS', ids.length, ids.filter((id, i) => ids.indexOf(id) !== i), ids.slice(0, 60));
  console.log('LINKS', [...new Set([...doc.querySelectorAll('a')].map(a => a.getAttribute('href')))]);
  console.log('ASKED', asked.map(({ at, method, headers, credentials, redirect, cache }) => ({ at, method, headers, credentials, redirect, cache })));
  platform(() => new Error('connect ECONNREFUSED 10.0.0.7'));
  console.log('OUTAGE', words(await draw(Home.default())));
  platform(() => new Promise(() => {}));
  console.log('EARLY', words(await draw(Home.default(), { early: true })));
  platform(published());
  const page = await draw(await Project.default(at('idos-aaaaaaaa1111')));
  console.log('PROJECT', words(page)); console.log('ASKED', asked.map(({ at }) => at));
  const j = [...page.querySelectorAll('[id]')].map(n => n.id); console.log('IDS', j.length, j.filter((id, i) => j.indexOf(id) !== i));
  console.log('HEADINGS', [...page.querySelectorAll('h1,h2,h3,h4')].map(h => `${h.tagName} ${text(h)}${h.closest('dialog') ? ' (dialog)' : ''}`));
});
