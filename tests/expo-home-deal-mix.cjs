const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('../gostoremn/node_modules/typescript');
const core = require('../gostoremn/src/lib/home-feed-core.js');
const exportsObject = {};
const source = fs.readFileSync(require.resolve('../gostoremn/src/lib/home-deal-mix.ts'), 'utf8');
vm.runInNewContext(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, {
  exports: exportsObject,
  require: name => { assert.equal(name, './home-feed-core'); return core; },
});

const groups = [['Winter Jacket', 48], ['Frying Pan for Kitchen', 8], ['Bluetooth Headphones', 8], ['Fishing Rod', 8], ['Newborn Baby Toy', 8], ['Martin Boots', 8], ['Christmas Tree', 20], ['Portable Stand', 8]];
let nextId = 9000000;
const catalog = groups.flatMap(([name, count], group) => Array.from({ length: count }, () => ({
  id: `tb-${nextId++}`,
  name,
  ...(group === 6 ? { new_year_deal: true } : {}),
  ...(group === 7 ? { original_name: '汽车用品' } : {}),
  group,
})));
const now = Math.floor(Date.now() / 1000);
const old = catalog.slice(0, 2).concat(catalog.slice(-2));
const recent = catalog.slice(2, 5);
const history = {
  opened: {},
  seen: Object.fromEntries([...old.map(p => [p.id, now - 3 * 86400]), ...recent.map(p => [p.id, now - 180])]),
};

const result = exportsObject.mixHomeDeals([...catalog, catalog[0]], history);
assert.equal(result.length, catalog.length);
assert.equal(new Set(result.map(p => p.id)).size, catalog.length);
const first = core.pageProducts(result, 1).products;
const second = core.pageProducts(result, 2).products;
assert.equal(new Set(first.map(p => p.group)).size, groups.length);
assert.equal(first.filter(p => p.group === 0).length, 3, 'Clothing is spread across the first page');
assert.equal(first.filter(p => p.group === 6).length, 3, 'Holiday items are distributed through the mix');
assert.equal(new Set([...first, ...second].map(p => p.id)).size, 48);
assert.ok(result.slice(0, -(old.length + recent.length)).every(p => !history.seen[p.id]));
assert.deepEqual(new Set(result.slice(-7, -3).map(p => p.id)), new Set(old.map(p => p.id)));
assert.ok(result.slice(-7, -3).every((p, i, items) => i === 0 || p.group !== items[i - 1].group));
assert.deepEqual(new Set(result.slice(-3).map(p => p.id)), new Set(recent.map(p => p.id)));
console.log('PASS app home mixes categories across pages without repeating products or overriding viewing priority');
