import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// Investor stylesheet fixes from the approved audit (Q2, L5, L6). Visible sizes elsewhere are unchanged.
const css = readFileSync(new URL('../src/app/invest/investor.css', import.meta.url), 'utf8');
const phone = css.slice(css.indexOf('@media(max-width:767px) {'), css.indexOf('@media(max-width:374px) {'));
const size = (block, selector) => Number(block.split('\n').find(line => line.trim().startsWith(`${selector} {`))?.match(/font-size:(\d+)px/)?.[1]);

test('Q2: the amber 12px deposit warning is not overridden by the grey 10px small print', () => {
  assert.match(css, /\.iv-deposit-address small:not\(\.iv-add-warning\) \{[^}]*font-size:10px/);
  assert.doesNotMatch(css, /\.iv-deposit-address small \{/);
  assert.match(readFileSync(new URL('../src/components/invest/MultichainWallet.css', import.meta.url), 'utf8'), /\.iv-add-warning \{[^}]*color:#b54708; font-size:12px/);
});

test('L5: on phones Explore and Deposit text is at least 12px (tags 11px) and the price line is 13px bold', () => {
  // The header pill is on every page and outside L5 (Q1 changed only its wording): it keeps its 10px phone size.
  assert.equal(size(phone, '.iv-network'), 10);
  const text = ['.iv-tabs button', '.iv-product-card > small', '.iv-product-card > p', '.iv-product-supply', '.iv-product-revenue', '.iv-deposit-methods small', '.iv-deposit-methods strong', '.iv-deposit-address code', '.iv-deposit-address p', '.iv-deposit-address .iv-small', '.iv-recent-row small'];
  for (const selector of text) assert.ok(size(phone, selector) >= 12, selector);
  for (const selector of ['.iv-product-placeholder .iv-tag', '.iv-deposit-address .iv-tag', '.iv-recent-row .iv-tag']) assert.ok(size(phone, selector) >= 11, selector);
  assert.match(phone, /\.iv-product-revenue strong \{ font-size:13px; font-weight:700; \}/);
});

test('L6: phone tap targets reach 44px with invisible padding and the dialog close button is 44px', () => {
  const tap = css.slice(css.indexOf('/* Phone tap targets (L6)'));
  assert.match(tap, /\.iv-small::after,\.investor-app button\.iv-text-link::after \{ top:min\(0px,calc\(\(100% - 44px\) \/ 2\)\); bottom:min\(0px,calc\(\(100% - 44px\) \/ 2\)\)/);
  // 32px bell and avatar: 6px above and below, 3px into the shared 7px gap and 9px outward make 44px x 44px.
  assert.match(tap, /\.iv-notification::after \{ inset:-6px -3px -6px -9px; \}/);
  assert.match(tap, /\.iv-account::after \{ inset:-6px -9px -6px -3px; \}/);
  assert.match(tap, /\.iv-modal-heading button \{[^}]*width:44px; height:44px;/);
  // Visible sizes are unchanged.
  assert.match(phone, /\.iv-notification \{ width:32px; height:32px; \}/);
  assert.match(phone, /\.iv-avatar \{ width:32px; height:32px;/);
});
