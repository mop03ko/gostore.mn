const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('../gostoremn/node_modules/typescript');
const exportsObject = {};
const source = fs.readFileSync(require.resolve('../gostoremn/src/lib/holiday-outfits.ts'), 'utf8');
vm.runInNewContext(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, { exports: exportsObject });
const { holidayOutfitCards, holidayOutfitGroups } = exportsObject;

function product(id, name, fields={}) {
  return { id: 'tb-'+id, name, image: 'https://fixture.example/item.jpg', approx_mnt: 40000, ...fields };
}
const women = [product(5100000, 'Evening gown'), product(5100001, 'Evening dress rental'), product(5100002, 'Formal Gown', {original_name:'量身定制礼服裙'}), product(5100003, 'Evening dress', {sellable:false}), product(5100004, 'Tailoring scissors'), product(5100005, 'Evening Dress', {price_status:'unavailable'}), product(5100006, 'Gown', {approx_mnt:0}), product(5100007, 'Coat', {original_name:'连衣裙'}), product(5100008, 'Evening Gown', {image:''})];
const men = [product(5200000, 'Three-Piece Suit'), product(5200001, 'Suit Rental'), product(5200002, 'Necktie'), product(5200003, 'Tuxedo', {original_name:'西装出租'}), ...Array.from({length:14},(_,i)=>product(5200010+i,'Slim Fit Suit'))];
const used = new Set(['tb-5200000']);
assert.deepEqual(Array.from(holidayOutfitCards([...women, women[0]], holidayOutfitGroups[0], used), p=>p.id), ['tb-5100000','tb-5100007']);
const shortlist=holidayOutfitCards(men, holidayOutfitGroups[1], used);
assert.equal(shortlist.length,12);
assert.equal(shortlist[0].id,'tb-5200010');
assert.equal(used.size,15);
console.log('PASS holiday apparel: dresses and suits, ready-to-wear filtering, price and stock checks, deduplication, and shelf cap');
