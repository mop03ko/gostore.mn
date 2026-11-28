const { chromium } = require('../tmp/tooling/node_modules/playwright');
const assert = require('node:assert/strict');
const { facts, guide } = require('../gostoremn/src/lib/product-choice.js');

const app = process.argv.includes('--expo');
const base = app ? process.env.EXPO_TEST_URL : process.env.TEST_BASE;
assert.match(base, /^http:\/\/(?:localhost|127\.0\.0\.1):\d+$/);
const date = new Date().toISOString();
const firstImage = 'https://img.alicdn.com/imgextra/choice-red.png';
const secondImage = 'https://img.alicdn.com/imgextra/choice-black.png';
const attributes = [{name:'Minimum order quantity',value:'3'}, {name:'Pack size',value:'4 pieces'}];
const variant = { id:'38', label:'Color: Black / Size: 38', image:secondImage, cny:50, stock:7 };
const product = { id:'tb-123456', name:'Winter Boots', variants:[{...variant,id:'37',label:'Color: Red / Size: 37',image:firstImage,stock:12,cny:48},variant], image:firstImage, images:[firstImage], attributes, cny:48, mnt:24000, min_qty:1,step:1,sellable:true };
assert.equal(guide(product).length,2);
assert.equal(guide({name:'Cotton Jacket'}).length,2);
assert.equal(guide({name:'Backpack'}).length,0);
assert.equal(facts(product, variant).pack,'1 багцад 4 ширхэг');
assert.equal(facts({attributes:[attributes[0]]}, variant).pack,'');
assert.equal(facts(product,{...variant,original_label:'包装数量：6件'}).pack,'1 багцад 6 ширхэг');
assert.equal(facts(product,variant,true).stock,'Нөөцийг дахин шалгана');
const customer={id:'choice-customer',name:'Туршилт',email:'customer@example.test',phone:'99000000',address:''};
const pickup={name:'Сонгосон салбар',address:'Сайншанд, туршилтын хаяг'};
const billing={due:3000,paid:0,total:3000,finalized:true,breakdown:{cargo_mnt:3000}};
const parts=[
  { id:'GS-ABC102', parent_id:'GS-ABC101', status:'ready_pickup', unit:'parcel', arrived:true, action:'pickup', pickup_warehouse:pickup, names:['Бэлэн гутал'], numbers:['SF100000000001'], quantity:1,billing:{...billing,due:0} },
  { id:'GS-ABC103', parent_id:'GS-ABC101', status:'ulaanbaatar', unit:'parcel', arrived:true, action:'freight', names:['Өвлийн хүрэм'], numbers:['SF100000000002'], quantity:1,billing },
  { id:'GS-ABC101', parent_id:'GS-ABC101', status:'shipping', unit:'parcel', arrived:false, remainder:true, names:['Замд байгаа цамц'], numbers:['SF100000000003'], quantity:1,billing:{...billing,due:0} },
];
const baseOrder={status:'confirmed',paid:true,customer_action:null,demo:false,created:date,amount:25000,type:'checkout',history:[],cargo:{}};
const orders=[
 {...baseOrder,id:'GS-ABC100',title:'Төлбөрийн захиалга',status:'quoted',paid:false,customer_action:'initial',payment_due:new Date(Date.now()+3600000).toISOString(),invoice:{state:'ready',urls:[]}},
 {...baseOrder,id:'GS-ABC101',title:'Хэсэгчилсэн захиалга',status:'shipping',shipment_parts:parts},
 {...baseOrder,id:'GS-ABC102',...parts[0],title:'Бэлэн гутал',customer_action:'pickup',cargo:{pickup_code:'123456'},pickup_warehouse:pickup},
 {...baseOrder,id:'GS-ABC103',title:'Өвлийн хүрэм',paid:false,type:'forwarding',customer_action:'freight',cargo:{billing,freight_invoice:{state:'ready',urls:[]}}},
 {...baseOrder,id:'GS-ABC104',title:'Цуцалсан',status:'cancelled',customer_action:null},
];
const shipping={cny_rate:500,pickup_locations:[],image_search_enabled:false};

(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
   const page=await browser.newPage({viewport:{width:390,height:900}});
   const diagnostics=[];
   page.on('pageerror',error=>diagnostics.push(error.message));
   page.on('requestfailed',request=>diagnostics.push(new URL(request.url()).pathname+' '+request.failure()?.errorText));
   page.setDefaultTimeout(13000);
   await page.route('https://img.alicdn.com/**',r=>r.fulfill({path:'assets/backpack.jpg',contentType:'image/jpeg'}));
   await page.route(app?'https://gostore.mn/api/mobile.php**':'**/api/index.php?**',r=>{
     const parse=new URL(r.request().url()).searchParams;
     const action=parse.get('action');
     const data={csrf:'fixture',customer,shipping,qpay:true,qpay_enabled:true,products:[],orders:[],reviews:[],messages:[],notifications:[],items:[]};
     if(action==='supplier-product')data.product=product;
     if(action==='product-reviews')Object.assign(data,{average:null,total:0,more:false,mine:null,authenticated:true});
     if(action==='customer-orders')data.orders=orders;
     if(['order-get','invoice','freight-invoice','payment-check'].includes(action)){
       data.order=orders.find(o=>o.id===(r.request().postDataJSON()?.id||parse.get('id')));
     }
     return r.fulfill({json:data,headers:{'Access-Control-Allow-Origin':'*','Access-Control-Allow-Methods':'GET, POST, OPTIONS','Access-Control-Allow-Headers':'*'}});
   });
   await page.goto(base+(app?'/product/tb-123456':'/v/tb-123456'));
   if(app){
     await page.getByRole('button',{name:'Сагсанд нэмэх',exact:true}).click().catch(async err=>{
       console.error(diagnostics, (await page.locator('body').innerText()).slice(0,500));
       throw err;
     });
     await page.getByText('Хэмжээгээ см-ээр хэмжих',{exact:true}).waitFor();
     await page.getByRole('button',{name:/Color: Black.*Size: 38/}).click();
     await page.getByText('1 багцад 4 ширхэг',{exact:true}).last().waitFor();
     await page.getByText('Үлдэгдэл: 7 нэгж',{exact:true}).last().waitFor();
   }else{
     await page.locator('.pd-measure-guide summary').click();
     await page.getByText(/Хоёр хөлөө хэмжиж/).waitFor();
     await page.locator('[name=variant][value="38"]').check();
     assert.match(await page.locator('#pd-main-image').getAttribute('src'),/choice-black/);
     assert.equal(await page.locator('#pd-stock').innerText(),'Үлдэгдэл: 7 нэгж');
     assert.equal(await page.locator('#pd-pack').innerText(),'1 багцад 4 ширхэг');
   }
   await page.goto(base+(app?'/orders':'/account/orders'));
   await page.getByText('3-аас 2 илгээмж авах салбарт ирсэн',{exact:true}).waitFor();
   await page.getByRole('button',{name:'Төлбөрөө үргэлжлүүлэх',exact:true}).first().waitFor();
   await page.getByRole('button',{name:'Карго төлөх',exact:true}).first().waitFor();
   const map=page.getByRole(app?'button':'link',{name:'Авах салбарын байршил харах',exact:true}).first();
   await map.waitFor();
   if(!app)assert.match(decodeURIComponent(await map.getAttribute('href')),/Сайншанд, туршилтын хаяг/);
   await page.getByRole('button',{name:'Карго төлөх',exact:true}).first().click();
   if(app)await page.waitForURL(/\/order\/GS-ABC103\?pay=freight/);
   await page.goto(base+(app?'/order/GS-ABC101':'/account/orders/GS-ABC101'));
   for(const name of parts.flatMap(p=>p.names))await page.getByText(name,{exact:!name.includes('Замд')}).first().waitFor();
   assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
   console.log('Customer UX: size guide, selected SKU, verified pack count, QPay/freight/map actions and named 2-of-3 parcel progress passed.');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
