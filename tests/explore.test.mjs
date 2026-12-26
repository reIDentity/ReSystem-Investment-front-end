// Explore: every project that can be bought or is coming soon, the category switch, and the pages of the catalogue.
// Approved items kept from the old screen: Q5 (wording of a project), Q24 (categories of the whole catalogue), L5 (readable text).
import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import React from 'react';
import { clientRenderer } from './client-renderer.mjs';

const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'https://investor.example.invalid/invest/explore' });
for (const [key, value] of Object.entries({ window: dom.window, self: dom.window, document: dom.window.document, navigator: dom.window.navigator, HTMLElement: dom.window.HTMLElement })) Object.defineProperty(globalThis, key, { value, configurable: true });
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const { cleanup, fireEvent, render, waitFor, within } = await import('@testing-library/react');
afterEach(cleanup);

const read = file => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
const link = ({ href, children, ...rest }) => { delete rest.prefetch; return React.createElement('a', { href, ...rest }, children); };
const wallet = `0x${'1'.repeat(40)}`;
const ALL_CATEGORIES = ['All', 'Finance', 'Real-world assets', 'Identity', 'Services', 'Infrastructure'];

/** A published project as the catalogue lists it: 1,000 shares, and no price before its sale has been read. */
const project = (id, title, category = 'Finance', extra = {}) => ({ id, title, category, deploymentMode: 'MULTICHAIN', maxFractions: '1000', description: `${title} project`, location: '', media: [], unitsPerBlock: 100, indicativeYieldBps: 1000, indicativeYieldMaxBps: 3000, ...extra });
const phase = (extra = {}) => ({ number: 1, name: 'Seed', status: 'ACTIVE', whitelist: false, blocks: '600', sold: '250', reserved: '0', available: '350', priceUsdtMicros: '25000000', startsAt: null, endsAt: null, tier: 'SEED', requiresHni: false, ...extra });
/** 100 of the 1,000 shares are reserved and 250 are sold. The open phase has 350 of its 600 shares left. */
const supply = (projectId, { phases = [phase()], saleOpen = true, ...extra } = {}) => ({
  projectId, maxFractions: '1000', reservedBlocks: '100', saleable: '900', sold: '250', pendingReservations: '0', available: '650', issuedOnChains: '25000', unitsPerBlock: 100,
  chains: [{ chainId: 97, network: 'bsc-testnet', name: 'BSC', status: 'DEPLOYED', contract: null, explorerUrl: null, issued: '25000', unitsPerBlock: 100, chainCap: '900', saleOpen }], phases, ...extra,
});
const holding = (projectId, totalShares, unitsPerBlock = 1) => ({ projectId, title: projectId, totalShares, unitsPerBlock, chains: [] });

/** Draws the page. `pages` are the pages of the catalogue in order, and the cursor of page 2 is "c2". */
function explore(pages, { supplies = {}, holdings = [], portfolio = {}, api = async () => { throw new Error('No request expected'); }, live = true } = {}) {
  const asked = [], calls = [], again = [];
  // The artwork leaves out blocks that nothing can see, so the blocks are counted by their colour before they are drawn.
  const Blocks = ({ shape, tone = () => 'white', out = true, slide }) => React.createElement('svg', { 'data-shape': shape, 'data-blue': Array.from({ length: 100 }, (_, i) => tone(i)).filter(colour => colour === 'blue').length, 'data-out': String(Boolean(slide && out)) });
  const answers = path => {
    if (path === null) return {};
    if (path === 'projects') return pages[0];
    if (path === 'multichain/portfolio') return { data: { wallet, tronWallet: null, items: holdings }, ...portfolio };
    const cursor = /^projects\?cursor=c(\d+)$/.exec(path);
    if (cursor) return pages[Number(cursor[1]) - 1];
    const id = /^projects\/([^/]+)\/supply$/.exec(path)?.[1];
    if (id) return id in supplies ? supplies[id] : { data: supply(id) };
    throw new Error(`Unexpected read: ${path}`);
  };
  const { InvestorExplore } = clientRenderer({
    './PlatformProvider': {
      usePlatform: () => ({ live }),
      useResource(path, refresh) {
        if (path !== null) asked.push([path, refresh]);
        const answer = answers(path);
        return { data: undefined, error: undefined, isLoading: false, ...('items' in (answer ?? {}) ? { data: answer } : answer), mutate: async () => { again.push(path); } };
      },
    },
    '../ActionFeedback': { useActionFeedback: () => ({ notify() {}, registerDialog: () => () => {}, available: true }) },
    '@/components/blocks/Blocks': { Blocks },
    '../blocks/Blocks': { Blocks },
    'next/link': link,
    '@/lib/platform/client': { api: async path => { calls.push(path); return api(path); } },
  }).load('src/components/invest/Explore.tsx');
  return { view: render(React.createElement(InvestorExplore)), asked, calls, again };
}
const one = (items, options) => explore([{ items, nextCursor: null }], options);
const offer = (view, name) => view.getByRole('article', { name });
const names = view => view.queryAllByRole('article').map(article => within(article).getByRole('heading', { level: 2 }).textContent);
const categories = view => view.queryAllByRole('radio').map(radio => radio.closest('label').textContent);
/** The facts of a project as { label: text }. */
const facts = article => Object.fromEntries([...article.querySelectorAll('dl > div')].map(row => [row.querySelector('dt').textContent, [...row.querySelectorAll('dd')].map(dd => dd.textContent.trim()).join(' | ')]));
const tag = article => article.querySelector('.iv-tag');
const picture = article => article.querySelector('figure svg');
const blue = article => Number(picture(article).dataset.blue);

test('a project says what decides: whether it can be bought, its price, its yield, and what is left', () => {
  const { view, asked } = one([project('p1', 'Solar')]);
  assert.equal(view.getByRole('heading', { level: 1 }).textContent, 'Explore projects');
  assert.ok(view.getByText('Pick a project to see what it does, how it earns and what you could get'));
  const solar = offer(view, 'Solar');
  assert.equal(tag(solar).textContent, 'Public sale open');
  assert.equal(tag(solar).className, 'iv-tag iv-tag-blue');
  assert.ok(within(solar).getByText('Solar project'));
  assert.deepEqual(facts(solar), {
    'Price per share': '25 USDT',
    'Indicative yield': '10–30% | a year, not guaranteed',
    'Available at this price': '350 shares | 25% sold650 shares left | Seed, open to everyone',
  });
  assert.equal(solar.querySelector('.iv-offer__sold b').style.getPropertyValue('--sold'), '25%');
  assert.doesNotMatch(solar.textContent, /Reserved|issued|BNB · Ethereum · TRON|You own|Min\./i);
  assert.deepEqual(asked.filter(([path]) => path.endsWith('/supply'))[0], ['projects/p1/supply', 60000]);
});

test('one link opens a project and it says which one; nothing else in the article can be focused', () => {
  const { view } = one([project('p1', 'Solar'), project('p2', 'Grid')]);
  for (const [name, id] of [['Solar', 'p1'], ['Grid', 'p2']]) {
    const link = within(offer(view, name)).getByRole('link');
    assert.equal(link.getAttribute('href'), `/invest/products/${id}`);
    assert.equal(link.textContent, `View project ${name}`);
    assert.equal(offer(view, name).querySelectorAll('a, button, [tabindex]').length, 1);
  }
  // The link covers its article, and pressing it must not turn the button into the frame of that cover.
  const css = read('src/styles/invest/explore.css');
  assert.match(css, /\.iv-offer \{[^}]*position: relative/);
  assert.match(css, /\.iv-offer \.iv-offer__go \{[^}]*position: static/);
  assert.match(css, /\.iv-offer \.iv-offer__go::after \{ content: ""; position: absolute; inset: 0; \}/);
  assert.match(css, /\.iv-offer \.iv-offer__go:active \{ transform: none;/);
});

test('blue blocks are the shares on sale now, one per cent each, and the colour is explained once', () => {
  const { view } = one([project('p1', 'Solar'), project('p2', 'Grid'), project('p3', 'Last share')], { supplies: { p3: { data: supply('p3', { phases: [phase({ sold: '599', available: '1' })] }) } } });
  const solar = offer(view, 'Solar');
  assert.equal(blue(solar), 35);
  assert.equal(picture(solar).dataset.out, 'true', 'the blue part is pulled out');
  assert.equal(picture(solar).dataset.shape, 'bank', 'the symbol of its category');
  assert.equal(within(solar).getByRole('img').getAttribute('aria-label'), '35 of 100 blocks of Solar are on sale now');
  // A tenth of a per cent is still on sale, so it is not drawn as nothing.
  assert.equal(blue(offer(view, 'Last share')), 1);
  assert.equal(solar.querySelector('figcaption').textContent, 'Blue blocks are on sale now. One block is 1%.');
  assert.match(read('src/styles/invest/explore.css'), /\.iv-offer\[data-open\] ~ \.iv-offer figcaption \{ display: none; \}/);
});

test('a Coming soon project comes last, without sale figures, and its sale is never read', () => {
  const { view, asked } = one([
    { ...project('p3', 'Infra', 'Infrastructure'), deploymentMode: 'INFRA', unitPriceUsdtAtomic: '25000000' },
    project('p2', 'Soon', 'Finance', { listingStatus: 'COMING_SOON', unitPriceUsdtAtomic: '25000000' }),
    project('p1', 'Live', 'Finance', { listingStatus: 'LIVE' }),
  ]);
  assert.deepEqual(names(view), ['Live', 'Infra', 'Soon']);
  const live = offer(view, 'Live'), soon = offer(view, 'Soon'), infra = offer(view, 'Infra');
  assert.equal(tag(live).textContent, 'Public sale open');
  assert.match(live.textContent, /25 USDT/);
  assert.equal(tag(soon).textContent, 'Coming soon');
  assert.equal(tag(infra).textContent, 'INFRA · coming soon');
  for (const waiting of [soon, infra]) {
    assert.equal(tag(waiting).className, 'iv-tag iv-tag-neutral');
    assert.doesNotMatch(waiting.textContent, /USDT|Price|Left|Seed|sold|sale|—/);
    assert.equal(blue(waiting), 0);
    assert.equal(picture(waiting).dataset.out, 'false');
    assert.equal(waiting.querySelector('figcaption'), null);
    assert.ok(waiting.classList.contains('iv-offer--soon'));
  }
  assert.deepEqual(facts(soon), { 'Indicative yield': '10–30% | a year, not guaranteed' });
  assert.deepEqual(facts(infra), {});
  assert.equal(within(soon).getByRole('link').getAttribute('href'), '/invest/products/p2');
  assert.deepEqual([...new Set(asked.map(([path]) => path).filter(path => path.endsWith('/supply')))], ['projects/p1/supply']);
});

test('a Coming soon project shows its price when the platform already has one', () => {
  const { view } = one([project('p1', 'Soon', 'Finance', { listingStatus: 'COMING_SOON', phasePriceAtomic: '25000000', minBlocks: 4 })]);
  assert.deepEqual(facts(offer(view, 'Soon')), { 'Price per share': '25 USDT | Min. 4 shares ≈ 100 USDT', 'Indicative yield': '10–30% | a year, not guaranteed' });
});

test('categories filter the projects, and what the investor owns is said with the project', () => {
  const { view } = one([project('p1', 'INFRA Global', 'Finance'), project('p2', 'reID', 'Identity', { unitsPerBlock: 1 })], {
    holdings: [holding('p2', '12')],
    supplies: { p1: { data: supply('p1', { saleOpen: false, sold: '0', available: '900', phases: [phase({ status: 'DRAFT', whitelist: true, sold: '0', available: '600' })] }) } },
  });
  assert.ok(within(offer(view, 'reID')).getByText('You own 12 shares'));
  assert.equal(tag(offer(view, 'reID')).textContent, 'Public sale open');
  assert.equal(tag(offer(view, 'INFRA Global')).textContent, 'Sales not started');
  assert.doesNotMatch(offer(view, 'INFRA Global').textContent, /You own/);
  // Categories without a project in the complete catalogue are hidden instead of showing an empty page.
  const group = view.getByRole('group', { name: 'Project category' });
  assert.deepEqual(categories(view), ['All', 'Finance', 'Identity']);
  assert.ok(within(group).getByRole('radio', { name: 'All' }).checked);
  fireEvent.click(within(group).getByRole('radio', { name: 'Identity' }));
  assert.deepEqual(names(view), ['reID']);
  fireEvent.click(within(group).getByRole('radio', { name: 'All' }));
  assert.deepEqual(names(view), ['INFRA Global', 'reID']);
});

test('parts of a share are counted, one share is singular, and an unknown or empty holding says nothing', () => {
  const items = [project('p1', 'Solar'), project('p2', 'Grid'), project('p3', 'Clinic'), project('p4', 'Farm')];
  const { view } = one(items, { holdings: [holding('p1', '3750', 100), holding('p2', '100', 100), holding('p3', '0', 100), holding('p4', '-1', 100)] });
  assert.ok(within(offer(view, 'Solar')).getByText('You own 37.5 shares'));
  assert.ok(within(offer(view, 'Grid')).getByText('You own 1 share'));
  for (const name of ['Clinic', 'Farm']) assert.doesNotMatch(offer(view, name).textContent, /You own/);
  cleanup();
  const down = one(items, { holdings: [holding('p1', '3750', 100)], portfolio: { error: new Error('offline') } });
  assert.doesNotMatch(down.view.container.textContent, /You own/);
  assert.equal(names(down.view).length, 4, 'the projects do not wait for the holdings');
});

test('the minimum is said once it is above one share, and a place only when the project has one', () => {
  const { view } = one([project('p1', 'Solar', 'Finance', { minBlocks: 4 }), project('p2', 'Grid', 'Finance', { location: 'Dubai' }), project('p3', 'Cents', 'Finance', { minBlocks: 3 }), project('p4', 'Rest', 'Finance', { minBlocks: 4 })], {
    supplies: { p3: { data: supply('p3', { phases: [phase({ priceUsdtMicros: '100000' })] }) }, p4: { data: supply('p4', { phases: [phase({ sold: '598', available: '2' })] }) } },
  });
  assert.equal(facts(offer(view, 'Solar'))['Price per share'], '25 USDT | Min. 4 shares ≈ 100 USDT');
  assert.equal(facts(offer(view, 'Cents'))['Price per share'], '0.10 USDT | Min. 3 shares ≈ 0.30 USDT');
  assert.equal(facts(offer(view, 'Rest'))['Price per share'], '25 USDT | Min. 2 shares ≈ 50 USDT', 'the rest may be bought when fewer than the minimum remain');
  assert.doesNotMatch(offer(view, 'Grid').textContent, /Min\./, 'a minimum of one share is not repeated');
  assert.ok(within(offer(view, 'Grid')).getByText('Dubai'));
  assert.deepEqual([...offer(view, 'Solar').querySelectorAll('.iv-offer__about p')].map(p => p.textContent), ['Solar project'], 'networks are never shown as a place');
});

test('a price is never rounded, and the largest one stays exact', () => {
  const prices = { p1: ['15000', '0.015 USDT | Min. 4 shares ≈ 0.06 USDT'], p2: ['1234500', '1.2345 USDT | Min. 4 shares ≈ 4.938 USDT'], p3: ['1', '0.000001 USDT | Min. 4 shares ≈ 0.000004 USDT'], p4: ['123456789012345678901234', '123,456,789,012,345,678.901234 USDT | Min. 4 shares ≈ 493,827,156,049,382,715.604936 USDT'] };
  const { view } = one(Object.keys(prices).map(id => project(id, `Project ${id}`, 'Finance', { minBlocks: 4 })), { supplies: Object.fromEntries(Object.entries(prices).map(([id, [priceUsdtMicros]]) => [id, { data: supply(id, { phases: [phase({ priceUsdtMicros })] }) }])) });
  for (const [id, [, text]] of Object.entries(prices)) assert.equal(facts(offer(view, `Project ${id}`))['Price per share'], text);
});

test('a sale for approved investors says so instead of calling itself public', () => {
  const { view } = one([project('p1', 'Solar'), project('p2', 'Grid')], { supplies: { p1: { data: supply('p1', { phases: [phase({ requiresHni: true })] }) }, p2: { data: supply('p2', { phases: [phase({ whitelist: true })] }) } } });
  for (const [name, who] of [['Solar', 'HNI'], ['Grid', 'early-access']]) {
    const article = offer(view, name);
    assert.equal(tag(article).textContent, 'Approval needed');
    assert.equal(tag(article).className, 'iv-tag iv-tag-amber');
    assert.match(facts(article)['Available at this price'], new RegExp(`Seed, for approved ${who} investors$`));
    assert.doesNotMatch(article.textContent, /Public sale open|open to everyone/);
    assert.equal(blue(article), 35);
  }
});

test('a sale that is closed, sold out or not started says so, never "0 left"', () => {
  const states = { Closed: [phase({ status: 'CLOSED' })], 'Sold out': [phase({ sold: '600', available: '0' })], Waiting: [phase({ status: 'DRAFT', sold: '0', available: '600' })] };
  const words = { Closed: 'Sales closed', 'Sold out': 'Sold out', Waiting: 'Sales not started' };
  const ids = Object.fromEntries(Object.keys(states).map((name, i) => [name, `p${i + 1}`]));
  const counts = { Closed: {}, 'Sold out': { sold: '900', available: '0' }, Waiting: { sold: '0', available: '900' } };
  const said = { Closed: '25% sold650 shares left', 'Sold out': '90% sold', Waiting: '0% sold900 shares left' };
  const { view } = one(Object.entries(ids).map(([name, id]) => project(id, name)), { supplies: Object.fromEntries(Object.entries(ids).map(([name, id]) => [id, { data: supply(id, { phases: states[name], ...counts[name] }) }])) });
  for (const name of Object.keys(states)) {
    const article = offer(view, name);
    assert.equal(tag(article).textContent, words[name]);
    assert.equal(tag(article).className, 'iv-tag iv-tag-neutral');
    assert.equal(facts(article).Sale, `Not on sale right now | ${said[name]}`);
    assert.equal(article.querySelector('.iv-offer__sold b') === null, name === 'Waiting');
    assert.equal(blue(article), 0);
    assert.equal(within(article).getByRole('img').getAttribute('aria-label'), `${name}, drawn as 100 blocks`);
    assert.doesNotMatch(article.textContent, /\b0 |Available at this price|on sale now/);
  }
});

test('shares held for a purchase that is not finished are neither left nor sold', () => {
  const { view } = one([project('p1', 'Solar')], { supplies: { p1: { data: supply('p1', { sold: '60', pendingReservations: '40', available: '800', phases: [phase({ sold: '60', reserved: '40', available: '500' })] }) } } });
  assert.equal(facts(offer(view, 'Solar'))['Available at this price'], '500 shares | 6% sold800 shares left | Seed, open to everyone');
  assert.equal(offer(view, 'Solar').querySelector('.iv-offer__sold b').style.getPropertyValue('--sold'), '6%');
});

test('more sold than are gone cannot be true, so nothing is counted and nothing is said to be on sale', () => {
  const { view } = one([project('p1', 'Solar')], { supplies: { p1: { data: supply('p1', { sold: '251' }) } } });
  assert.equal(tag(offer(view, 'Solar')).textContent, 'Sales status unavailable');
  assert.equal(facts(offer(view, 'Solar'))['Available at this price'], '— | Supply unavailable – Retry');
  assert.equal(offer(view, 'Solar').querySelector('.iv-offer__sold'), null);
});

test('one share is one share, and a project with a single share left says so', () => {
  const { view } = one([project('p1', 'Solar')], { supplies: { p1: { data: supply('p1', { sold: '899', available: '1', phases: [phase({ blocks: '900', sold: '899', available: '1' })] }) } } });
  assert.equal(facts(offer(view, 'Solar'))['Available at this price'], '1 share | 89.9% sold1 share left | Seed, open to everyone');
});

test('with early access and the public sale both open, every figure belongs to the public one, which is the one that sells', () => {
  const early = phase({ number: 1, name: 'Early', whitelist: true, blocks: '300', sold: '50', available: '250', priceUsdtMicros: '20000000' });
  const open = phase({ number: 2, name: 'Public', blocks: '400', sold: '200', available: '200' });
  for (const phases of [[early, open], [open, early]]) {
    const { view } = one([project('p1', 'Solar')], { supplies: { p1: { data: supply('p1', { phases }) } } });
    const solar = offer(view, 'Solar');
    assert.equal(tag(solar).textContent, 'Public sale open');
    assert.equal(facts(solar)['Price per share'], '25 USDT');
    assert.equal(facts(solar)['Available at this price'], '200 shares | 25% sold650 shares left | Public, open to everyone');
    assert.equal(blue(solar), 20);
    cleanup();
  }
  // Once the public phase is sold out nothing can be bought, whatever early access has left.
  const { view } = one([project('p1', 'Solar')], { supplies: { p1: { data: supply('p1', { sold: '450', available: '450', phases: [early, { ...open, sold: '400', available: '0' }] }) } } });
  assert.equal(tag(offer(view, 'Solar')).textContent, 'Sold out');
  assert.equal(facts(offer(view, 'Solar')).Sale, 'Not on sale right now | 45% sold450 shares left');
  assert.equal(blue(offer(view, 'Solar')), 0);
});

test('a sale that cannot be read shows dashes and Retry, and reads only that project again', () => {
  const { view, again } = one([project('p1', 'Solar'), project('p2', 'Grid')], { supplies: { p1: { error: new Error('offline'), data: supply('p1') } } });
  const solar = offer(view, 'Solar');
  assert.equal(tag(solar).textContent, 'Sales status unavailable');
  assert.deepEqual(facts(solar), { 'Price per share': '—', 'Indicative yield': '10–30% | a year, not guaranteed', 'Available at this price': '— | Supply unavailable – Retry' });
  assert.equal(within(solar).getAllByLabelText('Unavailable').length, 2);
  assert.equal(blue(solar), 0);
  assert.doesNotMatch(solar.textContent, /\b0\b|25 USDT|350/);
  assert.equal(tag(offer(view, 'Grid')).textContent, 'Public sale open', 'the other project is not affected');
  fireEvent.click(within(solar).getByRole('button', { name: 'Retry' }));
  assert.deepEqual(again, ['projects/p1/supply']);
});

test('a sale that contradicts the project is not trusted', () => {
  const { view } = one([project('p1', 'Solar')], { supplies: { p1: { data: supply('p1', { maxFractions: '2000' }) } } });
  assert.equal(tag(offer(view, 'Solar')).textContent, 'Sales status unavailable');
  assert.equal(facts(offer(view, 'Solar'))['Price per share'], '—');
});

test('while a sale is read the project is already there, without a figure', () => {
  const { view } = one([project('p1', 'Solar', 'Finance', { indicativeYieldBps: null, indicativeYieldMaxBps: null })], { supplies: { p1: { isLoading: true } } });
  const solar = offer(view, 'Solar');
  assert.equal(tag(solar).textContent, 'Checking sales…');
  assert.deepEqual(facts(solar), { 'Price per share': '—', 'Indicative yield': 'Not set', 'Available at this price': '— | Loading supply…' });
  assert.equal(within(solar).queryByRole('button'), null);
});

test('loading, an outage and an empty catalogue each say what is happening', () => {
  const loading = explore([{ isLoading: true }]);
  assert.match(loading.view.getByRole('status').textContent, /Loading projects…/);
  assert.equal(loading.view.queryByRole('radio'), null);
  cleanup();

  const outage = explore([{ error: Object.assign(new Error('offline'), { transient: true }) }]);
  assert.ok(outage.view.getByRole('alert'));
  assert.equal(outage.view.queryByText('Discover your next investment'), null, 'never a false "nothing here"');
  fireEvent.click(outage.view.getByRole('button', { name: 'Retry' }));
  assert.deepEqual(outage.again, ['projects']);
  cleanup();

  const { view } = one([]);
  assert.equal(view.getByRole('heading', { level: 2 }).textContent, 'Discover your next investment');
  assert.ok(view.getByText('Published projects will appear here when they’re ready.'));
  assert.equal(view.queryByRole('alert'), null);
  assert.equal(view.queryByRole('article'), null);
  assert.equal(view.queryByRole('radio'), null);
});

test('the switch appears only when there is something to choose, and long names scroll instead of being cut', () => {
  const { view } = one([project('p1', 'Solar'), project('p2', 'Grid')]);
  assert.equal(view.queryByRole('group', { name: 'Project category' }), null);
  cleanup();
  const short = one([project('p1', 'Solar'), project('p2', 'reID', 'Identity')]);
  assert.doesNotMatch(short.view.getByRole('group', { name: 'Project category' }).className, /segmented--many/);
  cleanup();
  const long = one([project('p1', 'Tower', 'Real-world assets'), project('p2', 'reID', 'Identity')]);
  assert.match(long.view.getByRole('group', { name: 'Project category' }).className, /segmented--many/);
  assert.deepEqual(categories(long.view), ['All', 'Real-world assets', 'Identity']);
});

test('three or more projects stand in pairs on wide screens, and an odd one out comes first', () => {
  const half = view => view.getAllByRole('article').map(article => article.classList.contains('iv-offer--half'));
  for (const [count, expected] of [[1, [false]], [2, [false, false]], [3, [false, true, true]], [4, [true, true, true, true]]]) {
    assert.deepEqual(half(one(Array.from({ length: count }, (_, i) => project(`p${i}`, `Project ${i}`))).view), expected, `${count} projects`);
    cleanup();
  }
});

const twoPages = [{ items: [project('p1', 'Solar', 'Finance')], nextCursor: 'c2' }, { items: [project('p2', 'Clinic', 'Services')], nextCursor: null }];

test('categories cover every page of the catalogue, so a match on a later page is never missed', async () => {
  const { view, calls } = explore(twoPages, { api: async path => (path === 'projects?cursor=c2' ? twoPages[1] : null) });
  await waitFor(() => assert.deepEqual(categories(view), ['All', 'Finance', 'Services']));
  assert.deepEqual(calls, ['projects?cursor=c2']);
  assert.ok(view.getByRole('button', { name: 'Next projects' }));
  fireEvent.click(view.getByRole('radio', { name: 'Services' }));
  assert.deepEqual(names(view), ['Clinic']);
  assert.equal(view.queryByRole('button', { name: 'Next projects' }), null, 'a category already covers all pages');
});

test('if a later page fails, every category stays and a chosen one offers Retry instead of the switch vanishing', async () => {
  let fail = true;
  const { view, calls } = explore(twoPages, { api: async path => { if (fail) throw new Error('offline'); return path === 'projects?cursor=c2' ? twoPages[1] : null; } });
  await waitFor(() => assert.deepEqual(categories(view), ALL_CATEGORIES));
  assert.deepEqual(names(view), ['Solar'], 'the first page stays');
  fireEvent.click(view.getByRole('radio', { name: 'Services' }));
  assert.ok(view.getByRole('alert'));
  assert.equal(view.queryByText('Discover your next investment'), null, 'never a false "nothing here"');
  fail = false;
  fireEvent.click(view.getByRole('button', { name: 'Retry' }));
  await waitFor(() => assert.deepEqual(names(view), ['Clinic']));
  assert.deepEqual(calls, ['projects?cursor=c2', 'projects?cursor=c2']);
  assert.deepEqual(categories(view), ['All', 'Finance', 'Services']);
});

test('at most 20 pages are followed, and a longer catalogue never pretends to be complete', async () => {
  let page = 1;
  const { view, calls } = explore([{ items: [project('p1', 'Solar', 'Finance')], nextCursor: 'c2' }], { api: async () => { page += 1; return { items: [project(`q${page}`, `Project ${page}`, 'Services')], nextCursor: `c${page + 1}` }; } });
  await waitFor(() => assert.deepEqual(categories(view), ALL_CATEGORIES));
  assert.equal(calls.length, 19);
  assert.equal(calls.at(-1), 'projects?cursor=c20');
});

test('the pages of the catalogue turn both ways, and the keyboard goes to the top of the new page', async () => {
  const { view, asked } = explore(twoPages, { api: async () => twoPages[1] });
  await waitFor(() => assert.equal(categories(view).length, 3));
  assert.equal(view.queryByRole('button', { name: 'First page' }), null);
  fireEvent.click(view.getByRole('button', { name: 'Next projects' }));
  assert.deepEqual(names(view), ['Clinic']);
  assert.ok(asked.some(([path]) => path === 'projects?cursor=c2'));
  assert.equal(document.activeElement, view.getByRole('region', { name: 'Projects' }));
  assert.equal(view.queryByRole('button', { name: 'Next projects' }), null);
  assert.deepEqual(categories(view), ['All', 'Finance', 'Services'], 'the switch still counts the first page');
  fireEvent.click(view.getByRole('button', { name: 'First page' }));
  assert.deepEqual(names(view), ['Solar']);
});

test('a page that cannot be read offers Retry and the way back to the first one', async () => {
  const { view, again } = explore([twoPages[0], { error: Object.assign(new Error('offline'), { transient: true }) }], { api: async () => twoPages[1] });
  await waitFor(() => assert.equal(categories(view).length, 3));
  fireEvent.click(view.getByRole('button', { name: 'Next projects' }));
  assert.ok(view.getByRole('alert'));
  fireEvent.click(view.getByRole('button', { name: 'Retry' }));
  assert.deepEqual(again, ['projects?cursor=c2']);
  fireEvent.click(view.getByRole('button', { name: 'First page' }));
  assert.deepEqual(names(view), ['Solar']);
});

test('nonEmptyCategories keeps the fixed order and ignores a category it does not know', () => {
  const { nonEmptyCategories } = clientRenderer({ './PlatformProvider': {}, '../ActionFeedback': {}, 'next/link': link, '@/lib/platform/client': {} }).load('src/components/invest/Explore.tsx');
  assert.deepEqual([...nonEmptyCategories([{ category: 'Services' }, { category: 'Finance' }, { category: 'Art' }, { category: null }, {}])], ['All', 'Finance', 'Services']);
  assert.deepEqual([...nonEmptyCategories([])], ['All']);
});

test('no text on this page is smaller than 12px, and the page still checks the session on every visit', () => {
  const css = read('src/styles/invest/explore.css');
  const sizes = [...css.matchAll(/(?:font-size:|font: \d+) ?(?:max\(|clamp\()?([\d.]+)rem/g)].map(match => Number(match[1]));
  assert.ok(sizes.length > 6);
  for (const size of sizes) assert.ok(size >= 0.75, `${size}rem`);
  assert.doesNotMatch(css, /font(-size)?:[^;]*\dpx/);
  const page = read('src/app/invest/(authenticated)/explore/page.tsx');
  assert.match(page, /import \{ InvestorExplore \} from "@\/components\/invest\/Explore";/);
  assert.match(page, /export const instant = false;/);
});
