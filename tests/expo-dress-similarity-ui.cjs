const assert = require('node:assert/strict');
const { chromium } = require('../tmp/tooling/node_modules/playwright');
const base = process.env.EXPO_TEST_URL;
assert.match(base, /^http:\/\/127\.0\.0\.1:\d+$/);
const image = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
const id = 'tb-920013010000';
const product = { id, dress_similarity: true, name: 'Champagne Maxi Evening Dress', mnt: 35000, cny: 70, min_qty: 1, step: 1, sellable: true, image, images: [image], variants: [
  { id: '111', label: 'Color: Champagne / Size: M', cny: 70, stock: 3 },
  { id: '222', label: 'Color: Black / Size: XL', cny: 70, stock: 3 },
] };
const entry = (item, name) => ({ ...product, id: `tb-${item}`, name, variants: [] });
const champagne = entry(920013010001, 'Champagne M Mermaid Gown');
const black = entry(920013010002, 'Black XL Mermaid Gown');
const fresh = entry(920013010003, 'Black XL Satin Evening Dress');

(async () => {
  const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const requests = [];
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  try {
    page.setDefaultTimeout(25000);
    await page.route('**/api/mobile.php?**', async route => {
      const params = new URL(route.request().url()).searchParams;
      const action = params.get('action');
      const json = { customer: null, shipping: { cny_rate: 500, pickup_locations: [] }, messages: [], csrf: 'fixture' };
      const source = params.get('id');
      if (action === 'supplier-product') json.product = source === black.id ? black : product;
      if (action === 'product-reviews') Object.assign(json, { reviews: [], total: 0, average: null, more: false, mine: null, authenticated: false, blocked_count: 0 });
      if (action === 'supplier-recommend') {
        const sku = params.get('sku'), number = params.get('page');
        requests.push([source, sku, number]);
        json.products = source === black.id ? (number === '1' ? [product, champagne] : [fresh]) : sku === '222' ? [champagne, black] : [champagne];
        json.more = source === black.id && number === '1';
      }
      await route.fulfill({ json });
    });
    await page.goto(base + '/product/' + id, { waitUntil: 'domcontentloaded' });
    await page.getByText('Ижил төстэй даашинз', { exact: true }).waitFor();
    await page.getByText('Өнгө, размераа сонгоход санал шинэчлэгдэнэ.', { exact: true }).waitFor();
    await page.getByRole('tab', { name: 'Санал болгох', exact: true }).click();
    const cards = page.getByTestId('recommendation-card').and(page.locator(':visible'));
    await cards.filter({ hasText: champagne.name }).scrollIntoViewIfNeeded();
    await page.waitForFunction(id => JSON.parse(localStorage.getItem('gostore-recommendation-history-v1') || '{}').seen?.[id], champagne.id);
    await page.getByRole('button', { name: 'Сагсанд нэмэх', exact: true }).click();
    await page.getByRole('button', { name: /Color: Black \/ Size: XL/ }).click();
    await page.getByRole('button', { name: 'Хаах', exact: true }).click();
    await cards.filter({ hasText: black.name }).waitFor();
    assert.equal(await cards.filter({ hasText: champagne.name }).count(), 0);
    await cards.filter({ hasText: black.name }).click();
    await page.waitForURL('**/product/' + black.id);
    await page.getByRole('tab', { name: 'Санал болгох', exact: true }).click();
    await cards.filter({ hasText: fresh.name }).scrollIntoViewIfNeeded();
    assert.equal(await cards.count(), 1);
    assert.equal(await cards.filter({ hasText: fresh.name }).count(), 1);
    assert.deepEqual(requests, [[id, null, '1'], [id, '222', '1'], [black.id, null, '1'], [black.id, null, '2']]);
    await page.waitForFunction(id => JSON.parse(localStorage.getItem('gostore-recommendation-history-v1') || '{}').seen?.[id], fresh.id);
    await page.reload();
    await page.getByText('Одоогоор шинэ ижил төстэй бараа алга.', { exact: true }).waitFor();
    assert.equal(await cards.count(), 0);
    assert.deepEqual(errors, []);
    console.log('PASS app recommendation history: variant change, new product, skipped repeated page, and reload');
  } catch (error) {
    const status = await page.getByTestId('recommendation-status').allTextContents();
    console.error({ requests, status, errors });
    throw error;
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
