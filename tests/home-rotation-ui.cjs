const {chromium,request}=require('../tmp/tooling/node_modules/playwright');
const assert=require('node:assert/strict');
const {randomBytes}=require('node:crypto');
const {orderProducts,pageProducts}=require('../gostoremn/src/lib/home-feed-core.js');
const base=process.env.TEST_BASE;
assert.match(base,/^http:\/\/127\.0\.0\.1:\d+$/);
const now=Math.floor(Date.now()/1000), expires=now+3600;
const cards=Array.from({length:60},(_,i)=>({id:'tb-'+(5000000+i),name:'Rotation '+i,image:'',mnt:7000,price_status:'available',card_discount:{was_mnt:10000,current_mnt:7000,percent:30,expires}}));
const festive=cards.slice(0,12).map((p,i)=>({...p,id:'tb-'+(6000000+i),name:'Festive '+i,new_year_deal:true}));
const viewed=Object.fromEntries(cards.slice(0,15).map((p,i)=>[p.id,now-i-60]));
const seen=orderProducts([...cards,cards[0]],viewed,now,()=>.3);
assert.equal(seen.length,60);
assert.deepEqual(seen.slice(-15).map(p=>p.id),cards.slice(0,15).reverse().map(p=>p.id));
assert.equal(pageProducts(seen,1).products.length,24);
assert.equal(pageProducts(seen,3).more,false);

function account(client, mobile=false) {
  let csrf='', token='';
  return async(action,body)=>{
    const response=await client.fetch(base+'/api/'+(mobile?'mobile.php':'index.php')+'?action='+action,{method:body?'POST':'GET',headers:{...(body?{'X-CSRF-Token':csrf}:{}),...(token?{'X-GOStore-Mobile-Token':token}:{})},data:body});
    const json=await response.json();csrf=json.csrf||csrf;token=response.headers()['x-gostore-mobile-token']||token;
    return {status:response.status(),json,cache:response.headers()['cache-control']};
  };
}

(async()=>{
  const browser=await chromium.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
  const mobile=await request.newContext();
  try {
    const context=await browser.newContext({viewport:{width:1280,height:850}});
    const web=account(context.request), app=account(mobile,true);
    const password='Test-rotation-2026-foobar', email=randomBytes(6).toString('hex')+'@example.test';
    assert.equal((await web('customer-home-history')).status,401);
    await web('customer-me');
    const setup=await web('customer-register',{name:'History Fixture',email,password,password_confirm:password});
    assert.equal(setup.status,201);
    const owner=setup.json.customer.id;
    await app('customer-me');assert.equal((await app('customer-login',{email,password})).status,200);
    assert.equal((await app('customer-home-history',{owner,events:[{id:cards[0].id,at:now,name:'Without opt-in'}]})).json.opened.length,0);
    assert.equal((await app('customer-home-history',{owner,events:[],enabled:true})).json.enabled,true);
    const posted=await app('customer-home-history',{owner,events:[...Object.entries(viewed).map(([id,at])=>({id,at})),{id:'tb-9999999',at:now-9*86400,name:'Expired'},{id:cards[0].id,at:now-58,name:'Opened on mobile'}]});
    assert.equal(posted.status,200);assert.equal(posted.json.seen['tb-9999999'],undefined);
    const sync=await web('customer-home-history');
    assert.match(sync.cache,/no-store/);assert.equal(sync.json.opened[cards[0].id].name,'Opened on mobile');
    assert.equal((await web('customer-home-history',{owner:'another-account',events:[]})).status,409);
    const page=await context.newPage();page.setDefaultTimeout(25000);
    const errors=[];page.on('pageerror',e=>errors.push(e.message));
    await page.addInitScript(()=>sessionStorage.setItem('gostore-warehouse-reminded-v1','1'));
    await page.route('**/*', route => route.request().url().startsWith(base+'/') && !['image','font'].includes(route.request().resourceType()) ? route.continue() : route.abort());
    await page.route(base+'/',async route=>{
      const response=await route.fetch();
      const body=(await response.text()).replace(/(const start = Date\.parse\(")[^"]+/,`$1${new Date((now-86400)*1000).toISOString()}`).replace(/(const end = Date\.parse\(")[^"]+/,`$1${new Date((now+86400)*1000).toISOString()}`);
      await route.fulfill({response,body});
    });
    let poolReads=0;
    await page.route('**/api/index.php?action=supplier-deals*', r=>{
      if(new URL(r.request().url()).searchParams.get('pool')==='1')poolReads++;
      return r.fulfill({json:{products:[...cards,...festive],scope:'home_deals_pool',more:false,shipping:{}}});
    });
    await page.goto(base+'/',{waitUntil:'domcontentloaded'});
    const grid=page.locator('#supplier-grid [data-home-product]');
    await grid.first().waitFor();
    const ids=()=>grid.evaluateAll(nodes=>nodes.map(n=>n.dataset.homeProduct));
    const first=await ids();assert.equal(first.length,24);
    const shelf=page.locator('#new-year-deals-grid [data-home-product]');
    const seasonalIds=()=>shelf.evaluateAll(nodes=>nodes.map(n=>n.dataset.homeProduct));
    const featured=await seasonalIds();assert.equal(featured.length,6);assert.equal(new Set([...featured,...first]).size,30);
    const showMore=page.locator('.new-year-deals-more');
    assert.equal(await showMore.getAttribute('aria-expanded'),'false');
    await showMore.evaluate(button=>button.click());assert.equal(await shelf.count(),festive.length);
    assert.equal(await showMore.getAttribute('aria-expanded'),'true');
    await showMore.evaluate(button=>button.click());assert.deepEqual(await seasonalIds(),featured);
    assert.ok(first.every(id=>!(id in viewed)),JSON.stringify(await page.evaluate(async()=>{
      const r=await fetch('/api/index.php?action=customer-home-history');
      const data=await r.json();return {signedIn:!!window.customerAccount?.user,privateStatus:r.status,enabled:data.enabled,seen:Object.keys(data.seen||{}).length};
    })));
    await page.locator('#home-recent').getByText('Opened on mobile').waitFor();
    await page.evaluate(()=>loadSupplier(2,true));
    const next=await ids();assert.equal(next.length,48);assert.deepEqual(next.slice(0,24),first);assert.equal(new Set(next).size,48);assert.equal(poolReads,1);
    assert.deepEqual(await seasonalIds(),featured);assert.equal(new Set([...featured,...next]).size,54);
    await page.evaluate(()=>window.addEventListener('click',event=>{if(event.target.closest('#supplier-grid a[href^="/v/"]'))event.preventDefault();}));
    const firstLink=grid.first().locator('h3 a');const title=await firstLink.textContent();await firstLink.click();
    await page.locator('#home-recent').getByText(title,{exact:true}).waitFor();
    await page.waitForFunction(async id=>{const r=await fetch('/api/index.php?action=customer-home-history');return !!(await r.json()).opened[id];},first[0]);
    await page.reload({waitUntil:'domcontentloaded'});await grid.first().waitFor();
    assert.ok(!(await ids()).includes(first[0]),'Returning visitor sees other items first');
    assert.ok((await app('customer-home-history')).json.opened[first[0]],'Web view synced back to the app');
    assert.equal((await app('customer-home-history',{owner,events:[],enabled:false})).json.enabled,false);
    assert.deepEqual((await web('customer-home-history')).json.opened,[]);
    assert.deepEqual(errors,[]);
    console.log('PASS home rotation: cached pool, stable paging, no repeats, actual opens, week expiry and web/mobile account sync');
  } finally {await browser.close();await mobile.dispose();}
})().catch(error=>{console.error(error);process.exitCode=1;});
