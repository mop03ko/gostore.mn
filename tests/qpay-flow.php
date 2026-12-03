<?php
// Isolated SQLite + fake QPay transport. Never uses real merchant credentials.
$fixture=__DIR__.'/../tmp/qpay-flow-'.bin2hex(random_bytes(6));
mkdir($fixture.'/server',0700,true);
foreach(['product-policy.php','bootstrap.php','qpay.php','checkout.php','staff-push.php','customer-push.php','config.example.php','seed.json'] as $file)copy(__DIR__.'/../server/'.$file,$fixture.'/server/'.$file);
file_put_contents($fixture.'/server/config.local.php','<?php return '.var_export([
    'data_dir'=>$fixture.'/data','site_url'=>'https://example.test',
    'qpay'=>['enabled'=>true,'environment'=>'sandbox','client_id'=>'test','client_secret'=>'fake','invoice_code'=>'TEST'],
],true).';');
$calls=[];$paymentRows=[];$invoiceFails=false;$checkFails=false;$cancelFails=false;$payDuringCancel=false;$invalidCheck=false;$purchases=[];
putenv('GOSTORE_DATA_DIR='.$fixture.'/data');
putenv('GOSTORE_DISABLE_QPAY=0'); // Only the fake transport below is available in this process.
function qpay_http(string $path,array $payload,string $auth,string $method='POST'): array {
    global $calls,$paymentRows,$invoiceFails,$checkFails,$cancelFails,$payDuringCancel,$invalidCheck;
    $calls[]=$path;
    if($path==='/v2/auth/token')return ['access_token'=>'fake-token','expires_in'=>time()+3600];
    if($path==='/v2/invoice'){
        if($invoiceFails)throw new ApiError('Simulated timeout',502);
        if($payload['amount']!==100)throw new RuntimeException('Invoice must use the stored quote.');
        if(!str_starts_with($payload['callback_url'],'https://example.test/api/index.php?action=qpay-callback&'))throw new RuntimeException('Callback URL incorrect.');
        return ['invoice_id'=>'fake-invoice','qr_image'=>'ZmFrZQ==','urls'=>[]];
    }
    if($path==='/v2/payment/check'){
        if($checkFails)throw new ApiError('Check unavailable',502);
        if($payload['object_type']!=='INVOICE'||$payload['object_id']!=='fake-invoice')throw new RuntimeException('Wrong invoice checked.');
        if($invalidCheck)return [];
        return ['rows'=>$paymentRows];
    }
    if($path==='/v2/invoice/fake-invoice'){
        if($method!=='DELETE')throw new RuntimeException('Must cancel the invoice, never a payment');
        if($cancelFails)throw new ApiError('Cancel unavailable',502);
        if($payDuringCancel)$paymentRows=[['payment_id'=>'race','payment_status'=>'PAID','payment_currency'=>'MNT','payment_amount'=>'100.00']];
        return ['ok'=>true];
    }
    throw new RuntimeException('Unexpected QPay operation.');
}
require $fixture.'/server/bootstrap.php';
require $fixture.'/server/qpay.php';
require $fixture.'/server/checkout.php';
function tw_after_payment(string $id):void {$GLOBALS['purchases'][]=$id;}
function verify_flow(bool $ok,string $message):void {if(!$ok)throw new RuntimeException($message);}
function rejected_flow(callable $action,int $status):void {try{$action();}catch(ApiError $e){verify_flow($e->getCode()===$status,'Wrong error status');return;}throw new RuntimeException('Expected rejection');}
function seed_flow(string $id,bool $demo=false):void {
    $o=['id'=>$id,'status'=>'quoted','amount'=>100,'demo'=>$demo,'paid'=>false,'internal_note'=>''];
    db()->prepare('INSERT INTO orders VALUES (?,?,?,?,?,?)')->execute([$id,hash('sha256',$id),$id,json_encode($o),gmdate('c'),gmdate('c')]);
}
seed_flow('demo',true);rejected_flow(fn()=>qpay_invoice('demo'),409);
seed_flow('paid');$o=qpay_invoice('paid');qpay_invoice('paid');
verify_flow(strtotime($o['payment_due'])-strtotime($o['invoice']['issued_at'])===900,'Payment window must start when QR is ready and last 15 minutes');
verify_flow(qpay_invoice('paid')['payment_due']===$o['payment_due'],'Reopening must never extend payment time');
verify_flow(count(array_filter($calls,fn($p)=>$p==='/v2/invoice'))===1,'Repeated clicks created duplicate invoices');
verify_flow(!isset(public_order($o)['callback_token']),'Public order leaked callback secret');
$before=count($calls);rejected_flow(fn()=>qpay_callback('paid','wrong'),403);verify_flow(count($calls)===$before,'Invalid callback contacted QPay');
qpay_callback('paid',$o['callback_token']);verify_flow(!order_row('paid')['order']['paid'],'Unpaid invoice marked paid');
$paymentRows=[['payment_id'=>'one','payment_status'=>'PAID','payment_currency'=>'MNT','payment_amount'=>'60.00']];
$paymentRows[]=$paymentRows[0];qpay_callback('paid',$o['callback_token']);
verify_flow(!order_row('paid')['order']['paid'],'Duplicate partial payment counted twice');
$paymentRows[]=['payment_id'=>'two','payment_status'=>'PAID','payment_currency'=>'MNT','payment_amount'=>'40.00'];
qpay_callback('paid',$o['callback_token']);$paid=order_row('paid')['order'];
verify_flow($paid['paid']&&$paid['status']==='confirmed'&&!empty($paid['paid_at']),'Full payment not confirmed');
$before=count($calls);qpay_callback('paid',$o['callback_token']);verify_flow(count($calls)===$before,'Duplicate callback queried paid invoice again');
seed_flow('timeout');$invoiceFails=true;rejected_flow(fn()=>qpay_invoice('timeout'),502);
verify_flow(order_row('timeout')['order']['invoice']['state']==='review','Uncertain invoice must require review');
$before=count($calls);rejected_flow(fn()=>qpay_invoice('timeout'),409);verify_flow(count($calls)===$before,'Timeout retry duplicated invoice');
verify_flow(count(array_filter($calls,fn($p)=>$p==='/v2/auth/token'))===1,'Valid token was not reused');

$invoiceFails=false;$paymentRows=[];
function overdue_flow(string $id):array {
    seed_flow($id);$o=qpay_invoice($id);$o['payment_due']=gmdate('c',time()-1);save_order($o);return $o;
}
$expired=overdue_flow('expired');
verify_flow(!checkout_expired($expired,strtotime($expired['payment_due'])-1)&&checkout_expired($expired,strtotime($expired['payment_due'])),'Deadline boundary must be exact');
verify_flow(public_order($expired)['invoice']===['state'=>'expired'],'Expired QR must not reach old clients');
rejected_flow(fn()=>qpay_invoice('expired'),409);
checkout_expire_order('expired');$cancelled=order_row('expired')['order'];
verify_flow($cancelled['status']==='cancelled'&&$cancelled['cancel_reason']==='payment_timeout','Unpaid order must cancel');
$before=count($calls);checkout_expire_order('expired');verify_flow(count($calls)===$before,'Expiry must be idempotent');
overdue_flow('offline');$checkFails=true;checkout_expire_order('offline');verify_flow(order_row('offline')['order']['status']==='quoted','QPay outage must defer cancellation');$checkFails=false;
$cancelFails=true;checkout_expire_order('offline');verify_flow(order_row('offline')['order']['status']==='quoted','Uncertain remote cancellation must retry');$cancelFails=false;
overdue_flow('race');$payDuringCancel=true;checkout_expire_order('race');$race=order_row('race')['order'];verify_flow($race['paid']&&$race['status']==='confirmed','Concurrent payment must win');$payDuringCancel=false;$paymentRows=[];
overdue_flow('partial');$paymentRows=[['payment_id'=>'partial','payment_status'=>'PAID','payment_currency'=>'MNT','payment_amount'=>'10.00']];$before=count(array_filter($calls,fn($p)=>$p==='/v2/invoice/fake-invoice'));checkout_expire_order('partial');
verify_flow(order_row('partial')['order']['payment_review']==='partial_payment'&&order_row('partial')['order']['status']==='quoted','Partial payment requires reconciliation');
verify_flow(count(array_filter($calls,fn($p)=>$p==='/v2/invoice/fake-invoice'))===$before,'Do not cancel an invoice with partial payment');
$paymentRows=[];checkout_expire_due(true);verify_flow(order_row('offline')['order']['status']==='cancelled','Background sweep must retry without a browser');
verify_flow(order_row('partial')['order']['status']==='quoted','A recorded partial payment must survive a later empty provider response');

seed_flow('customer-no-invoice');
$before=count($calls);
verify_flow(public_order(order_row('customer-no-invoice')['order'])['customer_can_cancel'],'Unpaid quote must expose the action');
$o=checkout_cancel_by_customer('customer-no-invoice');
verify_flow($o['status']==='cancelled'&&$o['cancel_reason']==='customer_cancelled'&&count($calls)===$before,'Cancel an unpaid order without contacting QPay when there is no invoice');
verify_flow(checkout_cancel_by_customer('customer-no-invoice')===$o,'Repeat cancellation must return the saved order');
rejected_flow(fn()=>qpay_invoice('customer-no-invoice'),409);
rejected_flow(fn()=>checkout_cancel_by_customer('paid'),409);
verify_flow(checkout_cancel_by_customer('demo')['status']==='cancelled','A demo order can be cancelled without billing');
rejected_flow(fn()=>checkout_cancel_by_customer('timeout'),409);
verify_flow(count($calls)===$before,'Ineligible orders must not contact QPay');

seed_flow('customer-issued');$issued=qpay_invoice('customer-issued');
$before=count($calls);
$o=checkout_cancel_by_customer('customer-issued');
verify_flow($o['status']==='cancelled'&&array_slice($calls,$before)===['/v2/payment/check','/v2/invoice/fake-invoice','/v2/payment/check'],'Check, close, and recheck the exact issued invoice');
verify_flow(!public_order($o)['customer_can_cancel']&&public_order($o)['invoice']===['state'=>'expired'],'Hide both QR and cancellation after success');
$paymentRows=[['payment_id'=>'late','payment_status'=>'PAID','payment_currency'=>'MNT','payment_amount'=>'100.00']];
qpay_callback('customer-issued',$issued['callback_token']);$o=order_row('customer-issued')['order'];
verify_flow($o['paid']&&$o['status']==='cancelled'&&$o['payment_review']==='late_payment'&&!in_array('customer-issued',$purchases,true),'Record late funds for review without buying a cancelled order');
$paymentRows=[];

seed_flow('customer-retry');qpay_invoice('customer-retry');
$invalidCheck=true;$before=count($calls);
rejected_flow(fn()=>checkout_cancel_by_customer('customer-retry'),502);
verify_flow(array_slice($calls,$before)===['/v2/payment/check'],'An incomplete payment response must never trigger cancellation');
$invalidCheck=false;$cancelFails=true;
rejected_flow(fn()=>checkout_cancel_by_customer('customer-retry'),502);
$o=public_order(order_row('customer-retry')['order']);
verify_flow($o['status']==='quoted'&&$o['customer_can_cancel']&&$o['customer_action']===null&&$o['invoice']===['state'=>'expired'],'Hide payable QR while a remote cancellation is uncertain, leaving a retry available');
rejected_flow(fn()=>qpay_invoice('customer-retry'),409);
$cancelFails=false;
verify_flow(checkout_cancel_by_customer('customer-retry')['status']==='cancelled','Retry completes an uncertain cancellation');

seed_flow('customer-race');qpay_invoice('customer-race');$payDuringCancel=true;
$o=checkout_cancel_by_customer('customer-race');$payDuringCancel=false;$paymentRows=[];
verify_flow($o['paid']&&$o['status']==='confirmed'&&empty($o['payment_cancel_pending']),'A payment during cancellation wins and clears the pending marker');
seed_flow('customer-partial');qpay_invoice('customer-partial');
$paymentRows=[['payment_id'=>'part','payment_status'=>'PAID','payment_currency'=>'MNT','payment_amount'=>'10.00']];
$before=count($calls);$o=checkout_cancel_by_customer('customer-partial');
verify_flow($o['status']==='quoted'&&$o['payment_review']==='partial_payment'&&array_slice($calls,$before)===['/v2/payment/check'],'Partial payment must prevent customer cancellation');

echo "PASS: 15-minute invoice deadline, reopen, exact boundary, redacted QR, expiry retries, partial payment protection, cancellation race, background sweep.\n";
echo "PASS: customer cancellation, QPay void and recheck, protected paid orders, retry, and late-payment review.\n";
echo "PASS: stored quote, demo blocking, token cache, single invoice, callback authorization, unpaid/partial/full payment, duplicate callback, timeout recovery guard.\n";
