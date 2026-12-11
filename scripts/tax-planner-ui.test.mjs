// Event wiring checks against the real UI module with a minimal DOM. Browser
// layout, focus, downloads, and embedding are checked separately in the preview.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';
import * as model from '../site/tax-planner/model.mjs';

const html = fs.readFileSync(new URL('../site/tax-planner/index.html', import.meta.url), 'utf8');
const script = fs.readFileSync(new URL('../site/tax-planner/planner.mjs', import.meta.url), 'utf8')
  .replace(/^import [^\n]+\n/, '');

class Element {
  _value = ''; checked = false; hidden = false; disabled = false; open = false;
  get value() { return this._value; }
  set value(value) { this._value = String(value); }
  textContent = ''; innerHTML = ''; style = {}; dataset = {}; children = []; listeners = {};
  classList = { toggle() {} };
  addEventListener(type, fn) { (this.listeners[type] ??= []).push(fn); }
  setAttribute(key, value) { this[key] = value; }
  appendChild(node) { this.children.push(node); node.parent = this; }
  append(...nodes) { nodes.forEach(node => this.appendChild(node)); }
  replaceChildren(...nodes) { this.children = []; this.append(...nodes); }
  querySelectorAll() { return this.children; }
  remove() { this.parent.children = this.parent.children.filter(node => node !== this); }
  dispatch(type) { for (const fn of this.listeners[type] ?? []) fn({ target: this }); }
  click() { this.dispatch('click'); }
}

function page() {
  const elements = new Map([...html.matchAll(/\bid="([^"]+)"/g)].map(match => [match[1], new Element()]));
  const get = id => { assert.ok(elements.has(id), `missing HTML element ${id}`); return elements.get(id); };
  for (const [key, value] of Object.entries(model.defaults)) {
    if (key === 'niit') get(key).checked = value;
    else get(key).value = String(value);
  }
  get('standardChoice').value = 'standard';
  get('itemizeChoice').value = 'itemize';
  const estimates = Array.from(html.matchAll(/data-estimate/g), () => new Element());
  const drawers = ['taxAdvanced', 'assetAdvanced', 'giftAdvanced', 'forecastAdvanced'].map(get);
  const downloads = [];
  const document = {
    getElementById: get,
    querySelectorAll(selector) {
      if (selector === '[data-estimate]') return estimates;
      if (selector === '.advanced-drawer') return drawers;
      if (selector === 'input[name="deduction-choice"]') return [get('standardChoice'), get('itemizeChoice')];
      throw new Error(`Unhandled selector ${selector}`);
    },
    createElement: () => new Element(), createElementNS: () => new Element(),
  };
  const window = {}; window.parent = window;
  vm.runInNewContext(script, {
    ...model, document, window, Intl, Blob, setTimeout: fn => fn(),
    URL: { createObjectURL(blob) { downloads.push(blob); return 'blob:test'; }, revokeObjectURL() {} },
  });
  function input(id, value) { get(id).value = String(value); get(id).dispatch('input'); }
  return { get, input, estimates, drawers, downloads };
}

test('the UI starts with the documented example and the configured Stripe donation form', () => {
  const p = page();
  assert.equal(p.get('saved26').textContent, '$785');
  assert.equal(p.get('giftBenefit').textContent, '$125');
  assert.equal(p.get('warning').hidden, true);
  assert.match(html, /href="\/donate\/" id="donationLink"/);
  const donationPage = fs.readFileSync(new URL('../site/donate.html.tmpl', import.meta.url), 'utf8');
  const stripeForm = /<stripe-buy-button\b[\s\S]*?<\/stripe-buy-button>/;
  assert.ok(stripeForm.test(html));
  assert.equal(html.match(stripeForm)[0], donationPage.match(stripeForm)[0]);
  assert.match(html, /<script async src="https:\/\/js\.stripe\.com\/v3\/buy-button\.js"><\/script>/);
  assert.ok(!html.includes('gainsSimple'));
});

test('donation shortcuts follow net proceeds, custom gifts persist, and reset restores the example', () => {
  const p = page();
  p.input('price', 2000);
  assert.equal(Number(p.get('donate').value), 1980);
  p.get('halfProceeds').click();
  assert.equal(Number(p.get('donate').value), 990);
  p.input('fees', 20.02);
  assert.equal(Number(p.get('donate').value), 989.99);
  p.input('donate', 123);
  p.input('price', 3000);
  assert.equal(Number(p.get('donate').value), 123);
  assert.equal(p.get('allProceeds')['aria-pressed'], 'false');
  p.get('noGift').click();
  assert.equal(p.get('giftBenefit').textContent, '$0');
  p.drawers.forEach(drawer => { drawer.open = true; });
  p.get('reset').click();
  assert.equal(Number(p.get('donate').value), 980);
  assert.equal(p.get('saved26').textContent, '$785');
  assert.ok(p.drawers.every(drawer => !drawer.open));
});

test('independent gains inputs and deduction-choice warning work through UI events', () => {
  const p = page();
  p.input('st2026', 10000);
  p.input('lt2026', 5000);
  assert.equal(p.get('st2026').value, '10000');
  p.get('reset').click();
  p.input('otherItemized', 0);
  assert.equal(p.get('warning').hidden, false);
  assert.match(p.get('warning').textContent, /standard deduction could reduce/);
  p.get('standardChoice').checked = true;
  p.get('standardChoice').dispatch('change');
  assert.equal(p.get('summaryDeduction').textContent, 'Standard deduction');
  assert.equal(p.get('warning').hidden, true);
});

test('invalid edits hide stale estimates, block exports, and recover after correction', () => {
  const p = page();
  for (const invalid of [500, -1, '']) {
    p.input('basis', invalid);
    assert.ok(p.estimates.every(section => section.hidden));
    assert.equal(p.get('saleLoss').textContent, '—');
    assert.equal(p.get('exportCsv').disabled, true);
    p.get('exportCsv').click();
    assert.equal(p.downloads.length, 0);
  }
  p.input('basis', 21000);
  assert.ok(p.estimates.every(section => !section.hidden));
  assert.equal(p.get('exportCsv').disabled, false);
});

test('CSV export uses the current model after edits', async () => {
  const p = page();
  p.input('horizon', 5);
  p.get('exportCsv').click();
  const csv = await p.downloads[0].text();
  assert.equal(csv.split('\r\n').length, 6);
  assert.match(csv, /"2026","85000","82000"/);
  assert.match(csv, /"660","125.4","785.4"/);
});

test('future inputs follow the selected horizon and retain edits when expanded again', () => {
  const p = page();
  const rows = p.get('futureRows');
  const futureInputs = () => rows.children.flatMap(node => node.children).filter(node => node.dataset.year);
  assert.equal(futureInputs().length, 18);
  p.input('horizon', 15);
  const last = futureInputs().find(input => input.dataset.year === 2040 && input.dataset.kind === 'lt');
  last.value = '1234';
  for (const fn of rows.listeners.input) fn({ target: last });
  p.input('horizon', 5);
  assert.equal(futureInputs().length, 8);
  p.input('horizon', 15);
  assert.equal(futureInputs().find(input => input.dataset.year === 2040 && input.dataset.kind === 'lt').value, '1234');
  p.get('reset').click();
  p.input('horizon', 15);
  assert.equal(futureInputs().find(input => input.dataset.year === 2040 && input.dataset.kind === 'lt').value, '0');
});
