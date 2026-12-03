<?php
declare(strict_types=1);

// Instant Taobao checkout: goods, China domestic delivery and service are paid upfront;
// cargo and Ulaanbaatar delivery are collected later through the final settlement.
function checkout_items(array $b,?int &$verifiedUntil=null): array {
    $items=$b['items']??null;if(!is_array($items)||!array_is_list($items)||count($items)<1||count($items)>30)fail('Сагсанд 1-30 бараа байх ёстой.');
    $rate=shipping_settings()['cny_rate'];$lines=[];$seen=[];$verifiedUntil=PHP_INT_MAX;
    foreach($items as $item){
        if(!is_array($item))fail('Сагсны барааны мэдээлэл буруу байна.');
        $s=supplier_order(['product_id'=>$item['id']??'','sku'=>$item['sku']??'','qty'=>$item['qty']??null]);
        $verifiedUntil=min($verifiedUntil,(strtotime($s['fetched'])?:0)+SUPPLIER_PURCHASE_MAX_AGE);
        $key=$s['id'].'|'.$s['sku'];if(isset($seen[$key]))fail('Сагсанд давхардсан бараа байна.');$seen[$key]=true;
        $lines[]=['id'=>$s['id'],'provider'=>$s['provider'],'catalog_provider'=>$s['catalog_provider'],'sku'=>$s['sku'],'name'=>$s['name'],'variant'=>$s['variant'],'qty'=>$s['qty'],'unit_cny'=>$s['unit_cny'],'goods_cny'=>$s['goods_cny'],'price'=>(int)ceil(round($s['unit_cny']*$rate,8)),'url'=>$s['url'],'image'=>$s['image'],'vendor_id'=>$s['vendor_id'],'original_name'=>$s['original_name'],'original_variant'=>$s['original_variant']];
    }
    if($verifiedUntil<=time())fail('Сагсны үнэ шалгах хугацаа дууссан. Дахин шалгана уу.',409);
    return $lines;
}
function checkout_quote(array $lines): array {
    $s=shipping_settings();$s['service_basis']='non_cargo';$goods=round(array_sum(array_column($lines,'goods_cny')),2);
    // Each seller ships separately to Erenhot; unknown sellers are counted per product.
    $vendors=count(array_unique(array_map(fn($l)=>$l['vendor_id']!==''?'v:'.$l['vendor_id']:'p:'.$l['id'],$lines)));
    $domestic=round($vendors*$s['domestic_default_cny'],2);
    $native=count(array_filter($lines,fn($l)=>($l['catalog_provider']??'')==='taoworld'));$shipping=null;
    if($native){
        if($native!==count($lines))fail('Өөр өөр каталогийн барааг тусад нь захиална уу.',409);
        require_once __DIR__.'/taoworld-domestic.php';$shipping=tw_domestic_quote($lines);$domestic=$shipping['shipping_fen']/100;$vendors=$shipping['seller_count'];
    }
    $goodsMnt=(int)ceil(round($goods*$s['cny_rate'],8));
    $parts=['goods_mnt'=>$goodsMnt,'domestic_mnt'=>(int)ceil(round($domestic*$s['cny_rate'],8))];
    $parts['service_mnt']=order_service_fee($parts,$s);
    $parts['cargo_mnt']=0;
    $total=array_sum($parts);if($total<1||$total>100000000)fail('Захиалгын дүн зөвшөөрөх хязгаараас гарсан.');
    // OT does not report Taobao domestic shipping; with no admin estimate it is billed at cost in the final settlement.
    return ['inputs'=>['goods_cny'=>$goods,'domestic_cny'=>$domestic,'vendors'=>$vendors],'rates'=>$s,'breakdown'=>$parts,'total'=>$total,'created'=>gmdate('c'),'auto'=>true,'cargo_later'=>true,'domestic_later'=>$shipping?false:$domestic<=0]+($shipping?['domestic'=>$shipping]:[]);
}
function checkout_public_quote(array $q): array {
    return ['breakdown'=>$q['breakdown'],'total'=>$q['total'],'vendors'=>$q['inputs']['vendors'],'goods_cny'=>$q['inputs']['goods_cny'],'domestic_cny'=>$q['inputs']['domestic_cny'],'cny_rate'=>$q['rates']['cny_rate'],'service_basis'=>$q['rates']['service_basis']??'goods','service_percent'=>$q['rates']['service_percent'],'service_fee_mnt'=>$q['rates']['service_fee_mnt'],'domestic_later'=>$q['domestic_later']??false,'domestic_source'=>$q['domestic']['source']??'estimate','payment_window_hours'=>0.25,'payment_window_minutes'=>15];
}
function checkout_preview(array $b): array {
    customer_required();limit_attempts('checkout-quote:'.($_SERVER['REMOTE_ADDR']??''),60,3600);
    $lines=checkout_items($b,$verifiedUntil);$quote=checkout_quote($lines);if($verifiedUntil<=time())fail('Үнэ шалгах хугацаа дууссан. Дахин шалгана уу.',409);
    return ['quote'=>checkout_public_quote($quote),'items'=>array_map(fn($l)=>array_intersect_key($l,array_flip(['id','sku','name','variant','qty','unit_cny','goods_cny','price'])),$lines)];
}
// Fills a new order with priced items; the shared order-create path assigns the ID and saves it.
function checkout_order(array $b,array $o): array {
    $pickupLocation=checkout_pickup_location($b);
    $lines=checkout_items($b,$verifiedUntil);$quote=checkout_quote($lines);
    $quote['verified_until']=min($verifiedUntil,$quote['domestic']['expires_at']??PHP_INT_MAX);
    if($quote['verified_until']<=time())fail('Үнэ шалгах хугацаа дууссан. Дахин шалгана уу.',409);
    if(int_field($b,'expected_total',1,100000000)!==$quote['total'])fail('Үнэ шинэчлэгдсэн байна. Шинэ дүнг шалгаад дахин баталгаажуулна уу.',409);
    $now=time();$hours=(int)$quote['rates']['payment_window_hours'];
    // Customers choose an active collection point; home delivery remains Ulaanbaatar-only.
    $method=str_field($b,'fulfillment',10,false)?:'pickup';if(!in_array($method,['pickup','delivery'],true))fail('Хүлээн авах хэлбэр буруу.');
    if($method==='delivery'&&trim($o['delivery_address']??'')==='')fail('Хүргэлтийн хаягаа оруулна уу.');
    if($method==='pickup')$o['delivery_address']='';
    $o['fulfillment_request']=['method'=>$method];
    $o['warehouse_locations']=['erenhot'=>'erenhot','ulaanbaatar'=>$pickupLocation];
    $o['items']=$lines;$o['quote']=$quote;$o['amount']=$quote['total'];$o['status']='quoted';
    $o['title']=mb_substr($lines[0]['name'],0,100).(count($lines)>1?' +'.(count($lines)-1).' бараа':'');
    $o['qty']=array_sum(array_column($lines,'qty'));$o['route']=['Эрээн','Замын-Үүд','Улаанбаатар'];
    $o['payment_due']=gmdate('c',$now+$hours*3600);$o['history']=[['status'=>'quoted','at'=>gmdate('c',$now)]];
    return $o;
}
function checkout_expired(array $o,?int $now=null): bool {
    return isset($o['payment_due'])&&!$o['paid']&&$o['status']==='quoted'&&strtotime($o['payment_due'])<=($now??time());
}
// Recheck before creating a new invoice, outside the order database transaction.
// Already-issued invoices keep their immutable amount and normal callback handling.
function checkout_validate_payment(array $o): int {
    if(($o['type']??'')!=='checkout'||isset($o['invoice']))return PHP_INT_MAX;
    if(checkout_expired($o))fail('Төлбөрийн хугацаа дууссан. Сагсаа дахин шалгана уу.',409);
    $fresh=checkout_items(['items'=>$o['items']??[]],$verifiedUntil);
    foreach($fresh as $i=>$line){$old=$o['items'][$i];if((float)$line['unit_cny']!==(float)$old['unit_cny']||(float)$line['goods_cny']!==(float)$old['goods_cny'])fail('Үнэ шинэчлэгдсэн байна. Сагсаа дахин шалгаж шинэ захиалга үүсгэнэ үү.',409);}
    if(count(array_filter($fresh,fn($l)=>($l['catalog_provider']??'')==='taoworld'))){
        require_once __DIR__.'/taoworld-domestic.php';$old=$o['quote']['domestic']??null;
        if(!$old||($o['warehouse_locations']['erenhot']??'erenhot')!=='erenhot'||!hash_equals($old['account'],tw_account()))fail('Хүргэлтийн тооцоог шинэчилж дахин захиална уу.',409);
        $shipping=tw_domestic_quote($fresh,$o['warehouse']??null);
        if($shipping['shipping_fen']!==(int)round($o['quote']['inputs']['domestic_cny']*100)||$shipping['receiver']!==$old['receiver'])fail('Хятад доторх хүргэлтийн үнэ эсвэл хаяг өөрчлөгдсөн. Дахин захиална уу.',409);
        $verifiedUntil=min($verifiedUntil,$shipping['expires_at']);
    }
    return $verifiedUntil;
}
// An issued invoice is checked with QPay first, so a late payment is recorded instead of cancelled.
function checkout_expire_order(string $id): void {
    $o=order_row($id)['order'];if(!checkout_expired($o))return;
    if(($o['invoice']['state']??'')==='ready'){
        if(!qpay_ready())return;
        try{
            $checked=qpay_callback($id,$o['callback_token']);$o=order_row($id)['order'];
            if(!checkout_expired($o))return;
            if(($o['payment_review']??'')==='partial_payment')return;
            // Never discard a partial payment; it needs reconciliation with the customer.
            if(($checked['paid_amount']??0)>0){
                $db=db();$db->exec('BEGIN IMMEDIATE');
                try{$o=order_row($id)['order'];if(checkout_expired($o)){$o['payment_review']='partial_payment';save_order($o);}$db->exec('COMMIT');}
                catch(Throwable $e){$db->exec('ROLLBACK');throw $e;}return;
            }
            if(isset($o['invoice']['payment_window_seconds'])){
                qpay_http('/v2/invoice/'.rawurlencode($o['invoice']['id']),[],'Bearer '.qpay_token(),'DELETE');
                // A payment can arrive between the first check and cancellation.
                $checked=qpay_callback($id,$o['callback_token']);
                if(($checked['paid_amount']??0)>0)return;
            }
        }catch(Throwable $e){error_log('GOStore checkout expiry deferred');return;}
    }elseif(isset($o['invoice']))return; // An unresolved invoice attempt needs admin review.
    $db=db();$db->exec('BEGIN IMMEDIATE');
    try{
        $o=order_row($id)['order'];
        if(checkout_expired($o)){$o['status']='cancelled';$o['cancel_reason']='payment_timeout';unset($o['payment_cancel_pending']);$o['history'][]=['status'=>'cancelled','at'=>gmdate('c')];save_order($o);}
        $db->exec('COMMIT');
    }catch(Throwable $e){$db->exec('ROLLBACK');throw $e;}
}
// Catalog, order list and dashboard requests run the sweep on the side. When another request holds the database,
// the sweep waits for the next request instead of failing the page (nothing is recorded, so it runs again).
function checkout_expire_due_deferrable(): void {
    try{checkout_expire_due();}catch(PDOException $e){error_log('GOStore checkout expiry deferred: '.substr((string)preg_replace('/\s+/',' ',$e->getMessage()),0,120));}
}
function checkout_expired_or_cancelled(string $id): bool {
    $o=order_row($id)['order'];return ($o['cancel_reason']??'')==='payment_timeout'&&!$o['paid'];
}
// No database write lock is held while calling QPay. Recheck the payment and
// invoice identity under that lock before reserving or applying a cancellation.
function checkout_write_customer_cancellation(string $id,?string $invoiceId,bool $pending): array {
    $db=db();$db->exec('BEGIN IMMEDIATE');
    try{
        $o=order_row($id)['order'];
        if(customer_order_can_cancel($o)&&($o['invoice']['id']??null)===$invoiceId){
            if($pending)$o['payment_cancel_pending']=true;
            else{
                $o['status']='cancelled';$o['cancel_reason']='customer_cancelled';
                unset($o['admin_status'],$o['payment_cancel_pending']);
                $o['history'][]=['status'=>'cancelled','at'=>gmdate('c')];
            }
            save_order($o);
        }
        $db->exec('COMMIT');return $o;
    }catch(Throwable $e){$db->exec('ROLLBACK');throw $e;}
}
function checkout_customer_cancellation_check(array $order): array {
    $id=$order['id'];$result=qpay_callback($id,$order['callback_token']);
    $db=db();$db->exec('BEGIN IMMEDIATE');
    try{
        $fresh=order_row($id)['order'];
        if(!$fresh['paid']&&($result['paid_amount']??0)>0&&($fresh['invoice']['id']??null)===$order['invoice']['id']){
            $fresh['payment_review']='partial_payment';save_order($fresh);
        }
        $db->exec('COMMIT');return $fresh;
    }catch(Throwable $e){$db->exec('ROLLBACK');throw $e;}
}
function checkout_cancel_by_customer(string $id): array {
    $lock=fopen(config()['data_dir'].'/cancel-order-'.hash('sha256',$id).'.lock','c');
    if(!$lock)fail('Захиалга цуцлах боломж түр хязгаарлагдсан байна.',503);
    try{
        if(!flock($lock,LOCK_EX|LOCK_NB))fail('Захиалгыг цуцалж байна. Төлөвийг шинэчилнэ үү.',409);
        $o=order_row($id)['order'];
        if($o['status']==='cancelled')return $o;
        if(!customer_order_can_cancel($o))fail('Энэ захиалгыг цуцлах боломжгүй. Захиалгын төлөвийг шалгана уу.',409);
        $invoiceId=$o['invoice']['id']??null;
        if($invoiceId!==null){
            $o=checkout_customer_cancellation_check($o);
            if(!customer_order_can_cancel($o)||($o['invoice']['id']??null)!==$invoiceId)return $o;
            $o=checkout_write_customer_cancellation($id,$invoiceId,true);
            if(!customer_order_can_cancel($o)||($o['invoice']['id']??null)!==$invoiceId)return $o;
            qpay_http('/v2/invoice/'.rawurlencode($invoiceId),[],'Bearer '.qpay_token(),'DELETE');
            // Settle a payment that arrived while the invoice was being closed.
            $o=checkout_customer_cancellation_check($o);
            if(!customer_order_can_cancel($o))return $o;
        }
        return checkout_write_customer_cancellation($id,$invoiceId,false);
    }finally{flock($lock,LOCK_UN);fclose($lock);}
}
function checkout_expiry_last_run(): int {
    $s=db()->prepare('SELECT value FROM meta WHERE key=?');$s->execute(['checkout_expiry_run']);$last=(int)$s->fetchColumn();
    // End the read here. An open cursor keeps its WAL snapshot, and writing after another request has committed then
    // fails at once with "database is locked"; busy_timeout does not apply (tests/checkout-expiry-lock.php).
    $s->closeCursor();return $last;
}
function checkout_expire_due(bool $force=false): void {
    $db=db();
    if(!$force&&checkout_expiry_last_run()>time()-300)return;
    $db->prepare('INSERT OR REPLACE INTO meta VALUES (?,?)')->execute(['checkout_expiry_run',(string)time()]);
    // Include older requests that received their first invoice recently, too.
    $since=gmdate('c',time()-14*86400);
    $s=$db->prepare("SELECT id,data FROM orders WHERE (created>=? OR updated>=?) AND data LIKE '%\"payment_due\"%' ORDER BY created");$s->execute([$since,$since]);
    foreach($s->fetchAll() as $row){$o=json_decode($row['data'],true);if(is_array($o)&&checkout_expired($o))checkout_expire_order($row['id']);}
}
