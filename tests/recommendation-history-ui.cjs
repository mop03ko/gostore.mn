const assert = require('node:assert/strict');
const { chromium } = require('../tmp/tooling/node_modules/playwright');
const base = process.env.TEST_BASE;
assert.match(base, /^http:\/\/127\.0\.0\.1:\d+$/);

const product = number => ({ id: `tb-85000000000${number}`, name: `Evening dress ${number}`, dress_similarity: true,
  image: 'https://img.alicdn.com/recommend-fixture.jpg', images: [], variants: [{ id: '100', label: 'Color: Red / Size: M', cny: 50, stock: 5 }],
  approx_mnt: 25000, sellable: true, min_qty: 1, step: 1 });
const [source, shown, target, newProduct] = [0, 1, 2, 3].map(product);
const storage = 'gostore-recommendation-history-v1';

(async () => {
  const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe' });
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 950 }, reducedMotion: 'reduce' });
    const requests = [], errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.addInitScript(() => sessionStorage.setItem('gostore-warehouse-reminded-v1', '1'));
    await page.route('https://img.alicdn.com/**', route => route.fulfill({ path: 'assets/backpack.jpg', contentType: 'image/jpeg' }));
    await page.route('**/api/index.php?**', async route => {
      const query = new URL(route.request().url()).searchParams;
      if (query.get('action') === 'promo-popup') return route.fulfill({ json: { popup: null } });
      if (query.get('action') === 'supplier-product') {
        return route.fulfill({ json: { product: query.get('id') === target.id ? target : source, shipping: { cny_rate: 500 } } });
      }
      if (query.get('action') === 'supplier-recommend') {
        const first = query.get('page') === '1', fromSource = query.get('id') === source.id;
        requests.push([query.get('id'), query.get('page')]);
        const products = fromSource ? [shown, target] : first ? [source, shown, target] : [newProduct];
        return route.fulfill({ json: { products, more: !fromSource && first } });
      }
      return route.continue();
    });
    const section = page.locator('#pd-recommend');
    const heading = section.getByRole('heading', { level: 2 });
    const card = id => section.locator(`[data-recommendation-id="${id}"]`);
    const visible = id => page.waitForFunction(([key, id]) => !!JSON.parse(localStorage.getItem(key) || '{}').seen?.[id], [storage, id]);
    await page.goto(`${base}/v/${source.id}`);
    await heading.scrollIntoViewIfNeeded();
    await card(shown.id).scrollIntoViewIfNeeded();
    await visible(shown.id);
    await card(target.id).getByRole('link', { name: target.name }).last().click();
    await page.waitForURL('**/v/' + target.id);
    await heading.scrollIntoViewIfNeeded();
    await card(newProduct.id).scrollIntoViewIfNeeded();
    await visible(newProduct.id);
    assert.deepEqual(await section.locator('[data-recommendation-id]').evaluateAll(cards => cards.map(card => card.dataset.recommendationId)), [newProduct.id]);
    assert.deepEqual(requests, [[source.id, '1'], [target.id, '1'], [target.id, '2']]);
    await page.reload();
    await heading.scrollIntoViewIfNeeded();
    await section.getByRole('status').getByText('Одоогоор шинэ ижил төстэй бараа алга.').waitFor();
    assert.equal(await card(newProduct.id).count(), 0);
    assert.deepEqual(errors, []);
    console.log('PASS web recommendation history: viewed but unopened, opened product, skipped repeated page, and reload');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
