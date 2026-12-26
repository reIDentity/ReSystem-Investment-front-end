// The building kit of the redesign: a project is always 100 blocks, so one block is exactly 1% of it.
// Covers the shapes and their drawing, shares drawn to scale, the switch, the stepper, the sheet and the number helpers.
import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { clientRenderer } from './client-renderer.mjs';
import { ART, DRAWER, SHAPES, cellsOf, shareBox, symbolOf } from '../src/lib/blocks.ts';
import { UNKNOWN, clock, count, day, dayMonth, percent, plural, shortDate, time, usd, usdt } from '../src/lib/format.ts';

const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'https://investor.example.invalid' });
const { window } = dom;
for (const [key, value] of Object.entries({ window, self: window, document: window.document, navigator: window.navigator, HTMLElement: window.HTMLElement })) Object.defineProperty(globalThis, key, { value, configurable: true });
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
// Parts of a browser that jsdom leaves out.
window.PointerEvent = class extends window.MouseEvent { constructor(type, init = {}) { super(type, init); this.pointerId = init.pointerId ?? 1; } };
Object.assign(window.HTMLDialogElement.prototype, {
  showModal() { this.setAttribute('open', ''); },
  close() { if (this.open) { this.removeAttribute('open'); this.dispatchEvent(new window.Event('close')); } },
});
let wide = false;
window.matchMedia = query => ({ matches: wide && query === '(min-width: 900px)', addEventListener() {}, removeEventListener() {} });
const { act, cleanup, createEvent, fireEvent, render } = await import('@testing-library/react');
afterEach(() => { cleanup(); wide = false; });

const el = React.createElement;
const page = html => new JSDOM(`<body>${html}</body>`).window.document;
const drawn = node => page(renderToStaticMarkup(node)).querySelector('svg');
const spot = cell => cell.join();
const blocks = (load = clientRenderer().load) => ({ ...load('src/components/blocks/Blocks.tsx'), ...load('src/components/blocks/Holding.tsx') });

// ---------- Shapes ----------
test('every sculpture is made of exactly 100 blocks that stand on the ground and never share a place', () => {
  assert.deepEqual(Object.keys(SHAPES), ['arrow', 'key', 'dollar', 'shop', 'bank', 'solid']);
  for (const [name, cells] of Object.entries(SHAPES)) {
    assert.equal(cells.length, 100, name);
    assert.equal(new Set(cells.map(spot)).size, 100, `${name}: two blocks in one place`);
    assert.ok(cells.flat().every(Number.isInteger), name);
    assert.equal(Math.min(...cells.map(([, y]) => y)), 0, `${name} floats`);
  }
  for (const [name, { cells, accent }] of Object.entries(ART)) {
    assert.equal(new Set(cells.map(spot)).size, cells.length, name);
    assert.ok(accent > 0 && accent < cells.length, name);
  }
});

test('the category picks the symbol, and a category without one gets the plain solid', () => {
  assert.deepEqual(['Identity', 'Finance', 'Real-world assets', 'Services', 'Infrastructure', null, undefined, ''].map(symbolOf), ['key', 'bank', 'solid', 'solid', 'solid', 'solid', 'solid', 'solid']);
});

test('the blocks on sale can slide out of a symbol without running into the blocks that stay', () => {
  const collisions = (name, sale) => {
    const stays = new Set(SHAPES[name].slice(sale).map(spot));
    return SHAPES[name].slice(0, sale).filter(cell => stays.has(spot(cell.map((n, i) => n + DRAWER[name][i])))).length;
  };
  // Reserves differ from project to project, so it has to work for every number the platform can report.
  for (const name of Object.keys(DRAWER)) for (let sale = 0; sale <= 100; sale++) assert.equal(collisions(name, sale), 0, `${name} with ${sale} on sale`);
});

test('one block splits into exactly its number of shares, filled from the ground up', () => {
  for (let n = 1; n <= 1000; n++) {
    const box = shareBox(n);
    assert.equal(box[0] * box[1] * box[2], n, `${n} shares`);
    assert.equal(new Set(cellsOf(box).map(spot)).size, n, `${n} shares`);
  }
  assert.deepEqual([...shareBox(100)], [5, 4, 5]);
  const heights = cellsOf(shareBox(100)).map(([, y]) => y);
  assert.deepEqual(heights, [...heights].sort((a, b) => a - b));
});

// ---------- Drawing ----------
test('a drawing is the same on the server and in every browser, and holds only finite, rounded numbers', () => {
  const draw = () => clientRenderer({}, {}, {}, { Math: Object.assign(Object.create(Math), { random() { throw new Error('Drawings must not be random'); } }) }).load('src/lib/iso.ts').draw;
  const first = draw()('arrow', SHAPES.arrow), again = draw()('arrow', SHAPES.arrow);
  assert.equal(JSON.stringify(first), JSON.stringify(again));
  assert.match(first.view, /^(-?(\d+(\.\d{1,3})?|\.\d{1,3}) ?){4}$/);
  for (const { faces } of first.blocks) for (const face of faces) {
    assert.match(face.d, /^M(-?(\d+(\.\d{1,3})?|\.\d{1,3}) -?(\d+(\.\d{1,3})?|\.\d{1,3})l?){4}z$/);
    assert.ok(face.tone >= 0 && face.tone <= 1);
  }
});

test('hidden sides are left out, unless the blocks have to move one by one', () => {
  const { draw } = clientRenderer().load('src/lib/iso.ts');
  const sides = art => art.blocks.reduce((sum, block) => sum + block.faces.length, 0);
  assert.equal(sides(draw('solid-loose', SHAPES.solid, { loose: true })), 300);
  // A box of 5 x 4 x 5 shows one side of 20, one of 20 and one of 25 blocks.
  assert.equal(sides(draw('solid', SHAPES.solid)), 65);
});

test('drawings of different sizes share one frame when they are given the same room', () => {
  const { draw } = clientRenderer().load('src/lib/iso.ts');
  const small = draw('one', cellsOf([1, 1, 1]), { room: [5, 5, 5] }), large = draw('many', cellsOf([5, 5, 5]), { room: [5, 5, 5] });
  const [left, , width] = small.view.split(' ').map(Number), [left2, , width2] = large.view.split(' ').map(Number);
  assert.ok(Math.abs((left + width) - (left2 + width2)) < 0.02);
  assert.notEqual(draw('one', cellsOf([1, 1, 1])).view, small.view); // the same cells in another frame are another drawing
});

test('the memory for drawings has a limit, so artwork made from changing data cannot fill up the server', () => {
  const { draw, cache } = clientRenderer({}, { 'src/lib/iso.ts': ['cache'] }).load('src/lib/iso.ts');
  assert.equal(draw('one', [[0, 0, 0]]), draw('one', [[0, 0, 0]]));
  for (let n = 0; n < 500; n++) draw(`amount-${n}`, [[0, 0, 0]]);
  assert.ok(cache.size <= 160, `${cache.size} drawings kept`);
});

test('artwork is hidden from screen readers unless it says what it shows', () => {
  const { Blocks } = blocks();
  const plain = drawn(el(Blocks, { shape: 'arrow' })), named = drawn(el(Blocks, { shape: 'solid', label: '20 of 100 blocks are for investors' }));
  assert.equal(plain.getAttribute('aria-hidden'), 'true'); assert.equal(plain.getAttribute('role'), null);
  assert.equal(named.getAttribute('role'), 'img'); assert.equal(named.getAttribute('aria-label'), '20 of 100 blocks are for investors'); assert.equal(named.getAttribute('aria-hidden'), null);
});

test('the drawer holds exactly the blocks on sale, and stays shut until it may open', () => {
  const { Blocks } = blocks();
  const art = out => drawn(el(Blocks, { shape: 'solid', loose: true, slide: { n: 20, by: DRAWER.solid }, out, tone: i => (i < 20 ? 'blue' : 'white') }));
  const open = art(true), drawer = open.querySelector('g.blocks__drawer');
  assert.equal(drawer.querySelectorAll('.t-blue').length, 20); assert.equal(drawer.querySelectorAll('.t-white').length, 0);
  assert.equal(open.querySelectorAll('.t-blue').length, 20); assert.equal(open.querySelectorAll('.t-white').length, 80);
  assert.ok(!open.classList.contains('is-shut')); assert.ok(art(false).classList.contains('is-shut'));
});

// ---------- Shares drawn to scale ----------
test('a few shares are drawn inside one block and more shares inside the whole project, always to scale', () => {
  const { Holding, sharesPerBlock, blocksForSale, isCloseUp, holdingCaption } = blocks();
  assert.deepEqual([10000, 1000, 100, 50].map(sharesPerBlock), [100, 10, 1, 1]);
  assert.deepEqual([[10000, 100], [10000, 101], [1000, 10], [1000, 11], [100, 1], [100000, 1000], [200000, 1]].map(([total, shares]) => isCloseUp(total, shares)), [true, false, true, false, false, true, false]);
  // One block looks like the whole project, so the line under it says which of the two it is.
  assert.deepEqual([[10000, 4], [10000, 250], [250, 1], [100, 3], [200000, 1]].map(([total, shares]) => holdingCaption('IDOS', total, shares)), [
    'A close look at one block: 1% of IDOS, or 100 shares.', 'All 100 blocks of IDOS. Each one is 100 shares.', 'A close look at one block: 1% of IDOS, or about 3 shares.',
    'All 100 blocks of IDOS. Each one is 1 share.', 'All 100 blocks of IDOS. Each one is 2,000 shares.']);
  assert.deepEqual([[10000, 8000], [10000, 0], [10000, null], [1000, 1000], [1000, 1200]].map(([total, reserved]) => blocksForSale(total, reserved)), [20, 100, 100, 0, 0]);
  // Blocks that nothing can see are not drawn, so the colours are counted before the drawing is made.
  const colours = (total, shares) => {
    let seen;
    renderToStaticMarkup(el(clientRenderer({ './Blocks': { Blocks: props => { seen = props; return null; } } }).load('src/components/blocks/Holding.tsx').Holding, { total, reserved: null, shares }));
    const all = Array.from({ length: (seen.cells ?? SHAPES[seen.shape]).length }, (_, i) => i);
    return { blocks: all.length, blue: all.filter(i => seen.tone(i) === 'blue').length, partly: all.map(i => seen.block?.(i)?.style['--part']).filter(Boolean) };
  };
  assert.deepEqual(colours(10000, 4), { blocks: 100, blue: 4, partly: [] }); // 4 of the 100 shares in one block
  assert.deepEqual(colours(1000, 3), { blocks: 10, blue: 3, partly: [] }); // a block of this project has 10 shares
  assert.deepEqual(colours(10000, 250), { blocks: 100, blue: 3, partly: ['50%'] }); // two and a half blocks of 100
  assert.deepEqual(colours(10000, 10000), { blocks: 100, blue: 100, partly: [] });
  assert.match(drawn(el(Holding, { total: 10000, reserved: 8000, shares: 250, label: 'Your part' })).innerHTML, /class="t-blue" style="--part:50%"/);
});

// ---------- Controls ----------
test('a switch is a named group of radio buttons, and two switches on one page never share a choice', () => {
  const { Segmented } = clientRenderer().load('src/components/blocks/Segmented.tsx');
  const chosen = [];
  const options = [['a', 'IDOS'], ['b', 'INFRA Global'], ['c', 'reID'], ['d', 'reMarketplace']];
  const view = render(el('div', null,
    el(Segmented, { label: 'Product', value: 'b', onChange: v => chosen.push(v), options }),
    el(Segmented, { label: 'Network', value: 'a', onChange: v => chosen.push(v), options: options.slice(0, 2) })));
  const product = view.getByRole('group', { name: 'Product' }), network = view.getByRole('group', { name: 'Network' });
  const radios = group => [...group.querySelectorAll('input[type="radio"]')];
  assert.deepEqual(radios(product).map(r => r.checked), [false, true, false, false]);
  assert.equal(new Set(radios(product).map(r => r.name)).size, 1); assert.notEqual(radios(product)[0].name, radios(network)[0].name);
  assert.ok(product.classList.contains('segmented--many')); assert.ok(!network.classList.contains('segmented--many'));
  assert.equal(product.style.getPropertyValue('--at'), '1');
  fireEvent.click(view.getByRole('radio', { name: 'reID' })); assert.deepEqual(chosen, ['c']);
});

test('the stepper only reports whole numbers inside its range, and can be empty while typing', () => {
  const { Stepper } = clientRenderer().load('src/components/blocks/Stepper.tsx');
  const reported = [];
  function Field() { const [value, set] = React.useState(4); return el(Stepper, { label: 'Shares', value, min: 2, max: 1992, onChange: n => { reported.push(n); set(n); } }); }
  const view = render(el(Field)), input = view.getByRole('textbox', { name: 'Shares, from 2 to 1,992' });
  const type = value => fireEvent.change(input, { target: { value } });
  assert.equal(input.getAttribute('inputmode'), 'numeric');
  type(''); assert.equal(input.value, ''); type('1'); type('5000'); assert.deepEqual(reported, []); assert.equal(input.value, '5000');
  fireEvent.blur(input); assert.deepEqual(reported, [1992]); assert.equal(input.value, '1992');
  assert.equal(view.getByRole('button', { name: 'One share more' }).disabled, true);
  type('12a.5'); assert.equal(input.value, '125'); assert.equal(reported.at(-1), 125);
  type('987654321'); assert.equal(input.value, '98765'); type('125'); // one digit more than fits is enough to say that it is too much
  type(''); fireEvent.blur(input); assert.equal(input.value, '125'); // leaving it empty keeps the last amount
  type('2'); fireEvent.click(view.getByRole('button', { name: 'One share more' })); assert.equal(reported.at(-1), 3);
  fireEvent.click(view.getByRole('button', { name: 'One share fewer' })); assert.equal(input.value, '2');
  assert.equal(view.getByRole('button', { name: 'One share fewer' }).disabled, true);
});

// ---------- Sheet ----------
function sheet({ children = 'Text', other } = {}) {
  const timers = new Map(), frames = [];
  let key = 0;
  const { load } = clientRenderer({}, {}, { setTimeout(run) { timers.set(++key, run); return key; }, clearTimeout(id) { timers.delete(id); } }, { requestAnimationFrame: run => frames.push(run), cancelAnimationFrame: id => { frames[id - 1] = null; } });
  const { Sheet } = load('src/components/blocks/Sheet.tsx');
  const closed = [];
  const draw = open => el('div', null, el(Sheet, { open, onClose: () => closed.push('close'), title: 'Choose your shares', footer: el('button', null, 'Continue') }, children), other);
  const view = render(draw(false)), dialog = view.container.querySelector('dialog');
  return {
    view, dialog, closed,
    show: open => view.rerender(draw(open)),
    frames: () => act(() => { for (let i = 0; i < frames.length; i++) frames[i]?.(); }),
    later: () => act(() => { for (const [id, run] of [...timers]) { timers.delete(id); run(); } }),
  };
}
const pointer = (type, node, clientY, at) => { const event = createEvent[type](node, { clientY, pointerId: 1 }); Object.defineProperty(event, 'timeStamp', { value: at }); fireEvent(node, event); };

test('a sheet is a native dialog named by its title; it holds the page still and lets go of it again', () => {
  const s = sheet();
  assert.equal(s.dialog.open, false); assert.equal(document.documentElement.dataset.sheet, undefined);
  s.show(true); s.frames();
  assert.equal(s.dialog.open, true); assert.equal(s.dialog.dataset.open, ''); assert.equal(document.documentElement.dataset.sheet, '');
  const title = document.getElementById(s.dialog.getAttribute('aria-labelledby'));
  assert.equal(title.textContent, 'Choose your shares'); assert.equal(title.tabIndex, -1);
  s.show(false); assert.equal(s.dialog.dataset.open, undefined); assert.equal(document.documentElement.dataset.sheet, undefined);
  assert.equal(s.dialog.open, true); // it slides out first
  s.later(); assert.equal(s.dialog.open, false);
  s.show(true); s.show(false); s.show(true); s.later(); assert.equal(s.dialog.open, true); assert.equal(s.dialog.dataset.open, ''); // opened again while closing
  s.view.unmount(); assert.equal(s.dialog.open, false); assert.equal(document.documentElement.dataset.sheet, undefined);
});

test('Escape, the close button and the backdrop close a sheet; a tap inside it does not', () => {
  const s = sheet({ children: el('p', null, 'Inside') }); s.show(true); s.frames();
  fireEvent.click(s.view.getByText('Inside')); assert.equal(s.closed.length, 0);
  fireEvent.click(s.dialog); assert.equal(s.closed.length, 1);
  fireEvent.click(s.view.getByRole('button', { name: 'Close' })); assert.equal(s.closed.length, 2);
  const escape = new window.Event('cancel', { cancelable: true }); act(() => { s.dialog.dispatchEvent(escape); });
  assert.equal(s.closed.length, 3); assert.equal(escape.defaultPrevented, true); // the sheet closes itself, so it can slide out
  act(() => { s.dialog.close(); }); assert.equal(s.closed.length, 4); // Android's back gesture closes the dialog without asking
});

test('events of a dialog inside a sheet leave the sheet open', () => {
  const s = sheet({ children: el('dialog', { 'data-inner': '' }, 'QR code') }); s.show(true); s.frames();
  const inner = s.dialog.querySelector('[data-inner]');
  act(() => { inner.dispatchEvent(new window.Event('cancel', { cancelable: true, bubbles: true })); inner.dispatchEvent(new window.Event('close', { bubbles: true })); });
  fireEvent.click(inner);
  assert.deepEqual(s.closed, []); assert.equal(s.dialog.open, true);
});

test('a sheet follows the finger down and closes after a long or a quick pull, but not after a short or cancelled one', () => {
  const s = sheet(); s.show(true); s.frames();
  const head = s.dialog.querySelector('.sheet__head'), pulled = () => s.dialog.style.getPropertyValue('--drag');
  const pull = (by, ms, end = 'pointerUp') => { pointer('pointerDown', head, 100, 1000); pointer('pointerMove', head, 100 + by, 1000 + ms / 2); const moved = pulled(); pointer(end, head, 100 + by, 1000 + ms); return moved; };
  assert.equal(pull(60, 600), '60px'); assert.equal(s.closed.length, 0); assert.equal(pulled(), '0px'); assert.equal(s.dialog.dataset.drag, undefined);
  assert.equal(pull(-80, 600), '0px'); assert.equal(s.closed.length, 0); // it does not move up
  pull(200, 600, 'pointerCancel'); assert.equal(s.closed.length, 0); assert.equal(pulled(), '0px');
  pull(30, 20); assert.equal(s.closed.length, 0); // a quick tap that slips a little
  pull(90, 100); assert.equal(s.closed.length, 1);
  pull(200, 2000); assert.equal(s.closed.length, 2);
  // The close button keeps its tap, and a side panel on a wide screen is not dragged.
  const x = s.view.getByRole('button', { name: 'Close' });
  pointer('pointerDown', x, 100, 1000); pointer('pointerUp', x, 400, 1100); assert.equal(s.closed.length, 2);
  wide = true; pull(300, 100); assert.equal(s.closed.length, 2);
});

test('two sheets hold the page together: it only scrolls again when the last one is closed', () => {
  const { lockPage } = clientRenderer().load('src/components/blocks/Sheet.tsx');
  const first = lockPage(), second = lockPage();
  first(); first(); assert.equal(document.documentElement.dataset.sheet, ''); // letting go twice counts once
  second(); assert.equal(document.documentElement.dataset.sheet, undefined);
});

// ---------- Numbers ----------
test('amounts are never rounded to nothing, and an unknown figure is a dash instead of a zero', () => {
  assert.equal(UNKNOWN, '—');
  assert.deepEqual([25, 3000, 12.5, 0.001, 0].map(usdt), ['25', '3,000', '12.50', '0.001', '0']);
  // Staff can set a price with all six decimals of USDT. Checkout charges them, so every page shows them.
  assert.deepEqual([12.345, 0.0125, 1.000001, 1234567.891234].map(usdt), ['12.345', '0.0125', '1.000001', '1,234,567.891234']);
  assert.deepEqual([0.1 * 3, 1.1 * 10, 12.345 * 3, 1.005 * 1000].map(usdt), ['0.30', '11', '37.035', '1,005'], 'what a computer adds to a product of two numbers is not shown');
  // Dollars go to the nearest cent, and a little revenue never reads as none.
  assert.deepEqual([0, 0.004, 0.01, 12.344, 12.346, 105, 1234567.891].map(usd), ['$0.00', '< $0.01', '$0.01', '$12.34', '$12.35', '$105.00', '$1,234,567.89']);
  assert.deepEqual([0, 0.004, 0.01, 0.0451, 12.5, 100].map(percent), ['0%', '<0.01%', '0.01%', '0.05%', '12.5%', '100%']);
  assert.deepEqual([plural(1, 'share'), plural(0, 'share'), plural(1992, 'share')], ['1 share', '0 shares', '1,992 shares']); assert.equal(count(1234567), '1,234,567');
  assert.equal(shortDate('2026-12-05'), '5 Dec'); assert.equal(clock(Date.parse('2026-12-25T09:07:59Z')), '25 Dec, 09:07 UTC');
  // Dates in the dashboard follow the reader's own time zone and never the language of the browser.
  assert.equal(day('2026-03-04T12:00:00Z'), '4 Mar 2026'); assert.equal(dayMonth('2026-03-04T12:00:00Z'), '4 Mar');
  for (const missing of [null, undefined, '', 'not a date']) assert.equal(day(missing), UNKNOWN);
  assert.match(time('2026-03-04T12:05:00Z'), /^\d{1,2}\D05/);
});
