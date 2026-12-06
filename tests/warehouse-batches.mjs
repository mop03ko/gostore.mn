import {uploadReceipt,confirmCargo} from './warehouse-photo.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import crypto from 'node:crypto';
const base=process.env.TEST_BASE||'http://127.0.0.1:3088';
if(!/^http:\/\/127\.0\.0\.1:\d+$/.test(base))throw Error('Isolated loopback server required.');
function client(){const jar=new Map();let csrf='';return async(action,body)=>{const form=body instanceof FormData;const r=await fetch(base+'/api/index.php?action='+action,{method:body?'POST':'GET',headers:{Cookie:[...jar].map(([k,v])=>k+'='+v).join('; '),...(body?{'X-CSRF-Token':csrf,...(!form?{'Content-Type':'application/json'}:{})}:{})},body:body?(form?body:JSON.stringify(body)):undefined});for(const c of r.headers.getSetCookie()){const p=c.split(';')[0],i=p.indexOf('=');jar.set(p.slice(0,i),p.slice(i+1));}const d=await r.json();if(d.csrf)csrf=d.csrf;return{status:r.status,...d};};}
const admin=client(),cn=client(),ub=client(),guest=client(),other=client();const token=()=>crypto.randomBytes(32).toString('hex');
await admin('session');assert.equal((await admin('login',JSON.parse(fs.readFileSync('tmp/admin-preview.json','utf8')))).status,200);
for(const [location,c] of [['erenhot',cn],['ulaanbaatar',ub]]){const b={location,email:location+'-batch@example.test',password:'Warehouse-batch-tests-2026',enabled:true};assert.equal((await admin('warehouse-account-save',b)).status,200);await c('warehouse-session');assert.equal((await c('warehouse-login',b)).status,200);}
assert.equal((await other('warehouse-batches')).status,401);await guest('catalog');
const ids=['GS-TEST-001','GS-TEST-002','GS-TEST-003','GS-TEST-004'];
const trackingToken=crypto.createHash('sha256').update('warehouse-fixture-1').digest('hex');
async function checkTracking(status){const response=await guest('order-get',{id:ids[0],token:trackingToken});assert.equal(response.status,200);assert.equal(response.order.id,ids[0]);assert.equal(response.order.status,status);assert.equal(response.order.batch_id,undefined);assert.ok(!JSON.stringify(response.order).includes('GB-'),'Tracking never exposes a batch code');}
for(const id of ids){await uploadReceipt(cn,id);assert.equal((await cn('warehouse-order-update',{id,status:'erenhot',expected_status:'confirmed'})).status,200);}
assert.equal((await cn('warehouse-order-update',{id:ids[0],status:'erenhot_dispatched',expected_status:'erenhot'})).status,403,'Dispatch must use a batch');
assert.equal((await admin('order-update',{id:ids[3],status:'ready_delivery',amount:99000,internal_note:''})).status,409,'Admin cannot create fulfillment state without sorting');
for(const id of ids){const m=await cn('warehouse-measure',{id,expected_version:(await cn('warehouse-order&id='+id)).order.logistics.version,weight_kg:1,length_cm:10,width_cm:10,height_cm:10,pieces:2});assert.equal(m.status,200);await confirmCargo(cn,id);}
async function scanAll(c,b){for(const o of b.orders){const r=await c('warehouse-batch-scan',{id:b.id,expected_version:b.version,order_id:o.id});assert.equal(r.status,200);b=r.batch;}return b;}
const create={token:token(),order_ids:[ids[0]],note:'Batch test'};
assert.equal((await ub('warehouse-batch-create',create)).status,403);
let r=await cn('warehouse-batch-create',create);assert.equal(r.status,201);let batch=r.batch;assert.match(batch.id,/^GB-[A-F0-9]{6}$/);assert.equal(batch.order_count,1);assert.equal(batch.piece_count,2);
assert.equal((await cn('warehouse-batch-create',create)).batch.id,batch.id,'Create retries are idempotent');
assert.equal((await cn('warehouse-batch-create',{...create,note:'Changed'})).status,409);
assert.equal((await ub('warehouse-batch&id='+batch.id)).status,404,'UB cannot view draft manifests');
assert.equal((await cn('warehouse-batch-create',{token:token(),order_ids:[ids[0]],note:''})).status,409,'Order cannot belong to two batches');
assert.equal((await cn('warehouse-batch-add',{id:batch.id,expected_version:batch.version,order_ids:[ids[1],ids[1]]})).status,400);
assert.equal((await cn('warehouse-batch-add',{id:batch.id,expected_version:batch.version,order_ids:[ids[2],'GS-TEST-005']})).status,409,'Unreceived order rejects whole addition');
assert.equal((await cn('warehouse-orders&q='+ids[2])).orders[0].batch_id,undefined,'Failed addition rolls back valid earlier member');
const add=await cn('warehouse-batch-add',{id:batch.id,expected_version:batch.version,order_ids:[ids[1]]});assert.equal(add.status,200);batch=add.batch;assert.equal(batch.order_count,2);
assert.equal((await cn('warehouse-batch-add',{id:batch.id,expected_version:1,order_ids:[ids[2]]})).status,409,'Stale membership edits rejected');
assert.equal((await admin('order-update',{id:ids[0],status:'completed',amount:99000,internal_note:''})).status,409,'Admin cannot bypass batched transport');
const removed=await cn('warehouse-batch-remove',{id:batch.id,expected_version:batch.version,order_id:ids[1]});assert.equal(removed.status,200);batch=removed.batch;
assert.equal((await cn('warehouse-orders&q='+ids[1])).orders[0].batch_id,undefined);
batch=(await cn('warehouse-batch-add',{id:batch.id,expected_version:batch.version,order_ids:[ids[1]]})).batch;
const empty=(await cn('warehouse-batch-create',{token:token(),order_ids:[],note:'Empty'})).batch;
assert.equal((await cn('warehouse-batch-dispatch',{id:empty.id,expected_version:empty.version})).status,409);
assert.equal((await ub('warehouse-batch-dispatch',{id:batch.id,expected_version:batch.version})).status,403);
assert.equal((await cn('warehouse-batch-dispatch',{id:batch.id,expected_version:batch.version})).status,409,'Unscanned batch blocked');
assert.equal((await cn('warehouse-batch-ready',{id:empty.id,expected_version:empty.version})).status,409,'Empty packing cannot finish');
assert.equal((await cn('warehouse-batch-ready',{id:batch.id,expected_version:batch.version})).status,409,'Packing requires every member checked');
assert.equal((await ub('warehouse-batch-ready',{id:batch.id,expected_version:batch.version})).status,403);
batch=await scanAll(cn,batch);
assert.equal((await cn('warehouse-batch-dispatch',{id:batch.id,expected_version:batch.version,checked:true})).status,409,'Packing must be completed before dispatch');
let prepared=await cn('warehouse-batch-ready',{id:batch.id,expected_version:batch.version});assert.equal(prepared.status,200);batch=prepared.batch;
assert.equal(batch.status,'ready');assert.ok(batch.ready_at);assert.equal(batch.dispatched_at,undefined);assert.ok(batch.orders.every(o=>o.status==='erenhot_ready'));
await checkTracking('erenhot_ready');assert.equal((await cn('warehouse-orders&status=erenhot_ready')).counts.ready,2);
const ubReady=await ub('warehouse-orders&status=erenhot_ready');assert.equal(ubReady.total,2);assert.ok(ubReady.orders.every(o=>o.read_only&&o.next_status===null));
assert.equal((await ub('warehouse-order&id='+ids[0])).order.status,'erenhot_ready','UB can track a packed order before dispatch');
assert.equal((await ub('warehouse-batch&id='+batch.id)).status,404,'Ready batch has not left Erenhot');
assert.equal((await admin('order-update',{id:ids[0],status:'erenhot_dispatched',amount:99000,internal_note:''})).status,409,'Admin cannot skip manual dispatch');
for(const action of ['add','remove','cancel'])assert.equal((await cn('warehouse-batch-'+action,{id:batch.id,expected_version:batch.version,order_ids:[ids[2]],order_id:ids[0]})).status,409,'Reopen required for packed membership edits');
assert.equal((await cn('warehouse-batch-dispatch',{id:batch.id,expected_version:batch.version})).status,400,'Explicit physical departure confirmation required');
assert.equal((await cn('warehouse-batch-dispatch',{id:batch.id,expected_version:batch.version,checked:'true'})).status,400,'Confirmation must be boolean');
let reopened=await cn('warehouse-batch-reopen',{id:batch.id,expected_version:batch.version});assert.equal(reopened.status,200);batch=reopened.batch;assert.equal(batch.status,'draft');assert.equal(batch.ready_at,undefined);assert.deepEqual(batch.scanned,[]);await checkTracking('erenhot');
assert.equal((await cn('warehouse-batch-ready',{id:batch.id,expected_version:batch.version})).status,409,'Reopened package requires fresh checks');
batch=await scanAll(cn,batch);batch=(await cn('warehouse-batch-ready',{id:batch.id,expected_version:batch.version})).batch;
const dispatch=await cn('warehouse-batch-dispatch',{id:batch.id,expected_version:batch.version,checked:true});assert.equal(dispatch.status,200);batch=dispatch.batch;assert.equal(batch.status,'dispatched');assert.ok(batch.orders.every(o=>o.status==='erenhot_dispatched'));
await checkTracking('erenhot_dispatched');
assert.equal((await cn('warehouse-batch-dispatch',{id:batch.id,expected_version:batch.version})).status,409,'Repeated dispatch cannot duplicate notifications');
for(const action of ['add','remove','cancel','reopen','ready'])assert.equal((await cn('warehouse-batch-'+action,{id:batch.id,expected_version:batch.version,order_ids:[ids[2]],order_id:ids[0]})).status,409,'Dispatched manifest locked');
assert.equal((await ub('warehouse-batches&q='+batch.id)).batches[0].id,batch.id);
assert.equal((await ub('warehouse-order-update',{id:ids[0],status:'ulaanbaatar',expected_status:'erenhot_dispatched'})).status,409,'Cannot bypass batch receiving');
const sort={id:ids[0],operation:'sort',expected_status:'ulaanbaatar_unsorted',method:'pickup',checked:true,contact_phone:'99112233',address:''};
assert.equal((await ub('warehouse-fulfillment-update',sort)).status,409,'Cannot sort before batch receipt');
assert.equal((await cn('warehouse-batch-receive',{id:batch.id,expected_version:batch.version})).status,403);
assert.equal((await ub('warehouse-batch-receive',{id:batch.id,expected_version:batch.version})).status,409,'Unscanned receipt blocked');
batch=await scanAll(ub,batch);
// Since 2026-11-09 the scanned batch is received without per-order photos (they are taken while sorting).
const receiveVersion=batch.version;const receive=await ub('warehouse-batch-receive',{id:batch.id,expected_version:receiveVersion});assert.equal(receive.status,200);batch=receive.batch;assert.equal(batch.status,'received');assert.equal(batch.unsorted_count,2);assert.ok(batch.orders.every(o=>o.status==='ulaanbaatar_unsorted'));
await checkTracking('ulaanbaatar_unsorted');
assert.equal(batch.orders[0].contact.address,'Legacy appended address');assert.equal(batch.orders[1].contact.address,'Legacy address only');assert.ok(!JSON.stringify(batch.orders[0].contact).includes('PRIVATE'));assert.equal((await ub('warehouse-orders&status=pending_sort')).total,2);
assert.equal((await ub('warehouse-batch-receive',{id:batch.id,expected_version:receiveVersion})).status,409,'Repeated receipt does not duplicate history');
assert.equal((await cn('warehouse-fulfillment-update',sort)).status,403);
assert.equal((await ub('warehouse-fulfillment-update',{...sort,checked:false})).status,400);
assert.equal((await ub('warehouse-fulfillment-update',{...sort,method:'delivery'})).status,400,'Delivery requires address');
assert.equal((await ub('warehouse-fulfillment-update',sort)).status,200);await checkTracking('ready_pickup');
assert.equal((await ub('warehouse-fulfillment-update',sort)).status,409,'Cannot duplicate sort with stale state');
assert.equal((await ub('warehouse-batch&id='+batch.id)).batch.status,'received','Batch remains unsorted until all members are checked');
const deliverySort={...sort,id:ids[1],method:'delivery',address:'СБД, 1 хороо, 10 байр'};assert.equal((await ub('warehouse-fulfillment-update',deliverySort)).status,200);
batch=(await ub('warehouse-batch&id='+batch.id)).batch;assert.equal(batch.status,'sorted');assert.equal(batch.unsorted_count,0);
assert.equal((await ub('warehouse-fulfillment-update',{id:ids[0],operation:'dispatch_delivery',expected_status:'ready_pickup',courier_name:'Driver',courier_phone:'99110022'})).status,409);
const pickupCodes={};
for(const id of ids.slice(0,2)){const o=(await ub('warehouse-order&id='+id)).order;const f=await ub('warehouse-settlement',{id,expected_version:o.logistics.version,goods_mnt:95500,domestic_mnt:1500,service_mnt:0,delivery_mnt:0,cargo_method:'auto',note:'Verified test total'});assert.equal(f.status,200,JSON.stringify(f));const token=crypto.createHash('sha256').update('warehouse-fixture-'+Number(id.slice(-3))).digest('hex');pickupCodes[id]=(await guest('order-get',{id,token})).order.cargo.pickup_code;}
assert.equal((await ub('warehouse-fulfillment-update',{id:ids[0],operation:'complete',expected_status:'ready_pickup',received_by:'Бат Тамир',pickup_code:pickupCodes[ids[0]]})).status,200);
assert.equal((await ub('warehouse-fulfillment-update',{id:ids[1],operation:'complete',expected_status:'ready_delivery',received_by:'Бат Тамир'})).status,409,'Delivery must leave warehouse before completion');
assert.equal((await ub('warehouse-fulfillment-update',{id:ids[1],operation:'dispatch_delivery',expected_status:'ready_delivery',courier_name:'Дорж',courier_phone:'99110022'})).status,200);
const deliveryToken=crypto.createHash('sha256').update('warehouse-fixture-2').digest('hex');const deliveryCode=(await guest('order-get',{id:ids[1],token:deliveryToken})).order.cargo.pickup_code;assert.equal((await ub('warehouse-fulfillment-update',{id:ids[1],operation:'complete',expected_status:'out_for_delivery',received_by:'Тамир',pickup_code:deliveryCode})).status,200);
const customerToken=crypto.createHash('sha256').update('warehouse-fixture-1').digest('hex');
const own=(await guest('order-get',{id:ids[0],token:customerToken})).order;assert.equal(own.status,'completed');assert.equal(own.id,ids[0]);assert.equal(own.batch_id,undefined);assert.ok(!JSON.stringify(own).includes(batch.id),'Internal batch code stays private');assert.deepEqual(own.fulfillment,{method:'pickup'});assert.equal(own.history.at(-1).actor_email,undefined);assert.ok(!JSON.stringify(own).includes(ids[1]),'Customer cannot see other batch members');
const erenhotCopy=(await cn('warehouse-batch&id='+batch.id)).batch;assert.equal(erenhotCopy.orders[0].contact,undefined);assert.equal(erenhotCopy.orders[0].fulfillment,undefined);
const saved=(await admin('dashboard')).orders.find(o=>o.id===ids[1]);assert.equal(saved.amount,99000);assert.equal(saved.paid,true);assert.equal(saved.internal_note,'PRIVATE NOTE');assert.equal(saved.fulfillment.courier_phone,'99110022');assert.equal(saved.history.at(-1).actor_location,'ulaanbaatar');
const cancel=(await cn('warehouse-batch-create',{token:token(),order_ids:[ids[2]],note:'Cancel test'})).batch;
assert.equal((await cn('warehouse-batch-cancel',{id:cancel.id,expected_version:cancel.version})).status,200);assert.equal((await cn('warehouse-orders&q='+ids[2])).orders[0].batch_id,undefined);
assert.equal((await cn('warehouse-batch-create',{token:token(),order_ids:[ids[2]],note:'Repack'})).status,201,'Cancelled draft releases membership');
const zh=await cn('warehouse-batch-add&lang=zh',{id:empty.id,expected_version:empty.version,order_ids:['GS-NOTFOUND']});assert.equal(zh.status,404);assert.match(zh.error,/[\u4e00-\u9fff]/);assert.doesNotMatch(zh.error,/[\u0400-\u04ff]/);
assert.equal((await fetch(base+'/api/index.php?action=warehouse-batch-create',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(create)})).status,403);
for(const [index,id] of ids.slice(0,3).entries()){
 const customer=client(),password='Batch-customer-tests-2026';await customer('catalog');
 assert.equal((await customer('customer-register',{email:'batch-owner-'+index+'@example.test',name:'Batch customer',phone:'99112233',password,password_confirm:password})).status,201);
 const token=crypto.createHash('sha256').update('warehouse-fixture-'+Number(id.slice(-3))).digest('hex');await customer('customer-claim-order',{id,token});
 const notices=(await customer('customer-notifications')).notifications;
 assert.ok(notices.every(n=>n.order_id===id),'Customers only see their own notifications');
 assert.equal(notices.filter(n=>n.kind==='status'&&n.message==='erenhot_dispatched').length,index<2?1:0,'Dispatch notifies every member exactly once and no unrelated customer');
}
// The order editor can advance a full manifest on behalf of an administrator.
const adminIds=['GS-TEST-005','GS-TEST-006'];
for(const id of adminIds){
 await uploadReceipt(cn,id);
 assert.equal((await cn('warehouse-order-update',{id,status:'erenhot',expected_status:'confirmed'})).status,200);
 const o=(await cn('warehouse-order&id='+id)).order;
 assert.equal((await cn('warehouse-measure',{id,expected_version:o.logistics.version,weight_kg:1,length_cm:10,width_cm:10,height_cm:10,pieces:2})).status,200);
 await confirmCargo(cn,id);
}
r=await cn('warehouse-batch-create',{token:token(),order_ids:adminIds,note:'Admin manifest'});assert.equal(r.status,201);
const adminBatchId=r.batch.id;
const adminAction='admin-order-batch-status',readAdminBatch=()=>admin(adminAction+'&id='+adminIds[0]);
assert.equal((await guest(adminAction+'&id='+adminIds[0])).status,401);
assert.ok([401,403].includes((await ub(adminAction,{id:adminIds[0]})).status));
for(const status of ['erenhot_ready','erenhot_dispatched','ulaanbaatar_unsorted']){
 const preview=await readAdminBatch();assert.equal(preview.status,200,JSON.stringify(preview));
 assert.equal(preview.batch.id,adminBatchId);assert.equal(preview.batch.order_count,2);assert.equal(preview.batch.next_status,status);
 const update={id:adminIds[0],batch_id:adminBatchId,expected_version:preview.batch.version,status};
 assert.equal((await admin(adminAction,{...update,expected_version:update.expected_version+1})).status,409);
 const result=await admin(adminAction,update);assert.equal(result.status,200,JSON.stringify(result));
 assert.equal((await admin(adminAction,update)).status,409,'Stale repeat cannot advance the batch again');
 for(const id of adminIds){
  const order=(await admin('admin-order&id='+id)).order;
  assert.equal(order.status,status);
  assert.equal(order.history.at(-1).actor,'admin');
  assert.equal(order.paid,true);assert.equal(order.amount,99000);
 }
}
const manualAction='admin-order-status-save',manualId=adminIds[0];
const manual={id:manualId,status:'completed',expected_status:'ulaanbaatar_unsorted'};
assert.ok([401,403].includes((await guest(manualAction,manual)).status),'Customer cannot edit tracking status');
assert.equal((await admin(manualAction,{...manual,status:'invalid'})).status,400);
const recorded=await admin(manualAction,manual);
assert.equal(recorded.status,200,JSON.stringify(recorded));
assert.equal(recorded.order.admin_status,'completed');
assert.equal(recorded.order.status,'ulaanbaatar_unsorted','Batch remains available for sorting');
assert.equal(recorded.order.billing.finalized,false);
assert.equal(recorded.order.paid,true);
assert.equal((await admin('admin-order&id='+adminIds[1])).order.admin_status,undefined,'Only the chosen order changes');
const manualToken=crypto.createHash('sha256').update('warehouse-fixture-5').digest('hex');
const displayed=(await guest('order-get',{id:manualId,token:manualToken})).order;
assert.equal(displayed.status,'completed');assert.equal(displayed.admin_status,undefined);
assert.equal((await admin(manualAction,manual)).status,409);
assert.equal((await admin(manualAction,{id:manualId,status:'ulaanbaatar_unsorted',expected_status:'completed'})).order.admin_status,undefined,'Choosing the warehouse status restores automatic tracking');
const adminReceived=(await ub('warehouse-batch&id='+adminBatchId)).batch;
assert.equal(adminReceived.status,'received');assert.equal(adminReceived.unsorted_count,2);
assert.ok(adminReceived.orders.every(o=>o.logistics.issues.length===0),'Admin records a full receipt');
assert.deepEqual(adminReceived.scanned,[],'An admin receipt does not invent scanner records');
assert.equal((await readAdminBatch()).status,409,'Each order is sorted individually after receiving');

const gsIds=['GS-TEST-041','GS-TEST-042','GS-TEST-043','GS-TEST-044'];
const gsAction='warehouse-gs-receive';
const gsPayload=o=>({id:o.id,expected_status:o.status,expected_version:o.logistics.version,checked:true});
const lookup=async id=>(await ub('warehouse-order&id='+id)).order;
assert.equal((await lookup(gsIds[0])).can_receive_by_gs,false);
assert.equal((await ub(gsAction,gsPayload(await lookup(gsIds[0])))).status,409,'An order still due in Erenhot cannot be received by GS');
for(const gsId of gsIds){
 await uploadReceipt(cn,gsId);
 assert.equal((await cn('warehouse-order-update',{id:gsId,status:'erenhot',expected_status:'confirmed'})).status,200);
 const order=(await cn('warehouse-order&id='+gsId)).order;
 assert.equal((await cn('warehouse-measure',{id:gsId,expected_version:order.logistics.version,weight_kg:1,length_cm:10,width_cm:10,height_cm:10,pieces:2})).status,200);
 await confirmCargo(cn,gsId);
}
const lone=await lookup(gsIds[0]);assert.equal(lone.can_receive_by_gs,true);
assert.equal((await cn(gsAction,gsPayload(lone))).status,403);
assert.equal((await ub(gsAction,{...gsPayload(lone),checked:false})).status,400);
assert.equal((await ub(gsAction,{...gsPayload(lone),expected_version:lone.logistics.version+1})).status,409);
const loneReceived=await ub(gsAction,{...gsPayload(lone),id:lone.id.toLowerCase()});
assert.equal(loneReceived.status,200,JSON.stringify(loneReceived));assert.equal(loneReceived.order.status,'ulaanbaatar_unsorted');
assert.equal(loneReceived.order.batch_id,undefined);assert.equal(loneReceived.order.can_receive_by_gs,false);
assert.equal((await ub(gsAction,gsPayload(lone))).status,409,'Repeat receipt cannot duplicate the event');
assert.equal((await lookup(lone.id)).history.filter(h=>h.status==='ulaanbaatar_unsorted').length,1);

async function dispatchGsBatch(orderIds){
 const draft=(await cn('warehouse-batch-create',{token:token(),order_ids:orderIds,note:''})).batch;
 const scanned=await scanAll(cn,draft);
 const sent=await cn('warehouse-batch-ship',{id:scanned.id,expected_version:scanned.version,checked:true});
 assert.equal(sent.status,200,JSON.stringify(sent));return sent.batch;
}
let mixed=await dispatchGsBatch(gsIds.slice(1,3));
const firstGsInBatch=await ub(gsAction,gsPayload(await lookup(gsIds[1])));
assert.equal(firstGsInBatch.status,200,JSON.stringify(firstGsInBatch));
assert.equal(firstGsInBatch.order.batch_id,mixed.id);
assert.equal((await lookup(gsIds[2])).status,'erenhot_dispatched','GS receipt only receives the matched order');
mixed=(await ub('warehouse-batch&id='+mixed.id)).batch;
assert.deepEqual(mixed.scanned,[gsIds[1]]);
assert.equal(mixed.status,'dispatched');
const secondScan=await ub('warehouse-batch-scan',{id:mixed.id,expected_version:mixed.version,order_id:gsIds[2]});
const mixedReceipt=await ub('warehouse-batch-receive',{id:mixed.id,expected_version:secondScan.batch.version});
assert.equal(mixedReceipt.status,200,JSON.stringify(mixedReceipt));
assert.equal(mixedReceipt.batch.status,'received');
assert.equal((await lookup(gsIds[1])).history.filter(h=>h.status==='ulaanbaatar_unsorted').length,1);
assert.equal((await lookup(gsIds[2])).status,'ulaanbaatar_unsorted');

const singleBatch=await dispatchGsBatch(gsIds.slice(3));
assert.equal((await ub(gsAction,gsPayload(await lookup(gsIds[3])))).status,200);
assert.equal((await ub('warehouse-batch&id='+singleBatch.id)).batch.status,'received','Last GS receipt completes the batch');
console.log('PASS: batch identity/membership, atomic rollback, locked manifests, roles, receive/sort, pickup/delivery completion, privacy, audit, idempotency, Chinese errors and CSRF.');
