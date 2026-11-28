const assert = require('node:assert/strict');
const { chromium } = require('../tmp/tooling/node_modules/playwright');
const categories = require('../gostoremn/src/lib/discovery.json');
const base = process.env.EXPO_TEST_URL;
assert.match(base, /^http:\/\/127\.0\.0\.1:\d+$/);

const electronics = categories.find(category => category.id === 'tech');
const bags = categories.find(category => category.id === 'bags');
const scope = category => new Set([category.query, ...category.children.map(child => child.query)]);
const techQueries = scope(electronics), bagQueries = scope(bags);
const product = (id, name) => ({ id: `tb-${id}`, name, approx_mnt: 9800 });
const shared = product(870000000001, 'Shared exclusive product');

(async () => {
  const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe' });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    page.setDefaultTimeout(20000);
    const calls = [], errors = [];
    let view = 'overview', failBags = true;
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/api/mobile.php?**', async route => {
      const input = new URL(route.request().url()).searchParams;
      if (input.get('action') !== 'supplier-search') {
        return route.fulfill({ json: { customer: null, csrf: 'fixture', shipping: { cny_rate: 500, pickup_locations: [] }, products: [], more: false } });
      }
      const q = input.get('q'), number = Number(input.get('page'));
      calls.push({ view, q, page: number });
      if (view === 'bags' && failBags) return route.fulfill({ status: 503, json: { error: 'Fixture unavailable' } });
      const lane = view === 'tech' ? [...techQueries].indexOf(q) : view === 'bags' ? [...bagQueries].indexOf(q) : 0;
      const firstId = (view === 'tech' ? 871 : view === 'bags' ? 872 : 873) * 1e9 + lane * 1000 + number * 20;
      const items = Array.from({ length: 6 }, (_, index) => product(firstId + index, `${view} ${q} ${number}.${index}`));
      return route.fulfill({ json: { products: view === 'tech' ? [shared, ...items] : items, more: view === 'tech' && number === 1 } });
    });
    await page.goto(base + '/categories');
    const feed = page.getByTestId('category-products');
    await feed.getByRole('button', { name: /^overview / }).first().waitFor();
    await page.getByTestId('category-photo-grid').getByRole('button').first().waitFor();
    view = 'tech';
    await page.getByRole('tab', { name: electronics.name, exact: true }).click();
    await feed.getByRole('button', { name: shared.name, exact: true }).waitFor();
    const initial = calls.filter(call => call.view === 'tech');
    assert.equal(initial.length, 2);
    assert.notEqual(initial[0].q, initial[1].q, 'Each load starts two different lanes');
    const names = await feed.getByTestId('category-product').getByRole('button').evaluateAll(buttons => buttons.map(button => button.getAttribute('aria-label')));
    assert.deepEqual(names.slice(0, 3), [shared.name, `tech ${initial[0].q} 1.0`, `tech ${initial[1].q} 1.0`], 'Cards from the two lanes are interleaved');
    assert.equal(names.filter(name => name === shared.name).length, 1, 'Duplicates across subcategories are hidden');
    await page.setViewportSize({ width: 320, height: 844 });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'No horizontal overflow at 320px');
    await page.setViewportSize({ width: 390, height: 844 });

    async function scrollUntil(predicate) {
      for (let i = 0; i < 20 && !predicate(); i++) {
        const before = calls.length;
        await feed.evaluate(list => { list.scrollTop = list.scrollHeight; });
        await page.waitForFunction(() => !document.querySelector('[data-testid="category-products"] [role="progressbar"]'));
        await page.waitForTimeout(250);
        if (calls.length === before) await feed.evaluate(list => { list.scrollTop = Math.max(0, list.scrollTop - list.clientHeight); });
      }
      assert.ok(predicate(), 'Vertical scroll automatically requests later results');
    }
    await scrollUntil(() => calls.filter(call => call.view === 'tech').some(call => call.page === 2));
    await feed.getByRole('button', { name: /^tech .* 2\./ }).first().waitFor();
    await scrollUntil(() => calls.filter(call => call.view === 'tech').length === techQueries.size * 2);
    await feed.getByText('Энэ ангиллын барааг бүгдийг үзлээ.', { exact: true }).waitFor();
    const requested = calls.filter(call => call.view === 'tech');
    assert.ok(requested.every(call => techQueries.has(call.q)), 'Every request stays in the selected category');
    assert.equal(new Set(requested.map(call => `${call.q}:${call.page}`)).size, requested.length, 'Pages are requested once per lane');

    view = 'bags';
    await page.getByRole('tab', { name: bags.name, exact: true }).click();
    assert.equal(await feed.getByRole('button', { name: /^tech / }).count(), 0, 'Switching categories clears the old list');
    await feed.getByText('Ангиллын барааг ачаалж чадсангүй.', { exact: true }).waitFor();
    failBags = false;
    await feed.getByRole('button', { name: 'Дахин оролдох', exact: true }).click();
    await feed.getByRole('button', { name: /^bags / }).first().waitFor();
    assert.ok(calls.filter(call => call.view === 'bags').every(call => bagQueries.has(call.q)), 'Retry stays in the new category');
    assert.deepEqual(errors, []);
    console.log('PASS Expo categories: mixed subcategories, auto paging through multiple lanes, deduplication, scoped switch, and retry');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
