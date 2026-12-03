<?php
declare(strict_types=1);
define('GOSTORE_ADMIN_API_DISPATCH', true);
require __DIR__.'/../server/bootstrap.php';
require __DIR__.'/../server/qpay-http.php';
require __DIR__.'/../server/qpay.php';
require __DIR__.'/../server/customers.php';
require __DIR__.'/../server/admin-customers.php';
require __DIR__.'/../server/verify-mn.php';
require_once __DIR__.'/../server/sms-otp.php';
require_once __DIR__.'/../server/sms-orders.php';
require_once __DIR__.'/../server/product-reviews.php';
require __DIR__.'/../server/customer-state.php';
require __DIR__.'/../server/shipping.php';
require __DIR__.'/../server/supplier.php';
require __DIR__.'/../server/ot-operator-http.php';
require __DIR__.'/../server/ot-operator.php';
require __DIR__.'/../server/warehouse.php';
require __DIR__.'/../server/warehouse-batches.php';
require __DIR__.'/../server/logistics.php';
require __DIR__.'/../server/freight-payment.php';
require __DIR__.'/../server/checkout.php';
require __DIR__.'/../server/taobao-http.php';
require __DIR__.'/../server/taobao-purchase.php';
require_once __DIR__.'/../server/taoworld-auth.php';
require_once __DIR__.'/../server/taoworld-http.php';
require __DIR__.'/../server/taoworld-purchase.php';
require __DIR__.'/../server/admin-users.php';
require __DIR__.'/../server/admin-reports.php';
require __DIR__.'/../server/taoworld-aftersale.php';
require __DIR__.'/../server/catalog-controls.php';
try {
    $local=in_array($_SERVER['REMOTE_ADDR']??'',['127.0.0.1','::1'],true);
    if (!$local && (empty($_SERVER['HTTPS']) || $_SERVER['HTTPS']==='off')) fail('HTTPS холболт шаардлагатай.',403);
    $action=$_GET['action']??'catalog'; $method=$_SERVER['REQUEST_METHOD'];
    // Uptime probe: no session; database reachable and the age of the newest daily backup (hours).
    if($action==='health'&&$method==='GET'){require_once __DIR__.'/../server/operations-health.php';db()->query('SELECT 1')->fetchColumn();$b=glob(config()['data_dir'].'/backups/daily/gostore-*.sqlite.gz')?:[];$age=$b?round((time()-max(array_map('filemtime',$b)))/3600,1):null;header('Cache-Control: no-store');ini_set('serialize_precision','-1');json_out(['ok'=>true,'time'=>gmdate('c'),'backup_age_hours'=>$age,'workers'=>operations_workers(db())]);}
    if($action==='warehouse-push-delivery'&&$method==='GET')json_out(warehouse_push_delivery());
    if($action==='warehouse-push-revoke'&&$method==='POST')json_out(warehouse_push_revoke_token());
    if($action==='warehouse-fcm-rotate'&&$method==='POST')json_out(warehouse_fcm_rotate(body()));
    if($action==='warehouse-fcm-test'&&$method==='POST')json_out(warehouse_fcm_test());
    if ($action==='qpay-callback' && in_array($method,['GET','POST'],true)) json_out(qpay_callback((string)($_GET['id']??''),(string)($_GET['key']??'')));
    if ($action==='freight-callback' && in_array($method,['GET','POST'],true)) json_out(freight_callback((string)($_GET['id']??''),(string)($_GET['key']??'')));
    // Public product reads never open or expose a customer/admin session.
    if($method==='GET'&&in_array($action,['supplier-search','supplier-deals','supplier-product','supplier-recommend','supplier-free-shipping','supplier-official-stores','supplier-logistics'],true)){
        if($action==='supplier-deals'){if(!tw_catalog_enabled())fail('Хямдралын мэдээллийг түр үзүүлэх боломжгүй байна.',503);supplier_public_json(tw_catalog_deals($_GET));}
        if($action==='supplier-logistics'){require_once __DIR__.'/../server/taoworld-domestic.php';supplier_public_json(tw_product_logistics(str_field($_GET,'id',50)));}
        if($action==='supplier-official-stores'){if(!tw_catalog_enabled())fail('Дэлгүүрийн каталог түр ажиллахгүй байна.',503);supplier_public_json(official_stores_directory());}
        if($action==='supplier-product'&&!empty($_GET['shop'])){if(!tw_catalog_enabled())fail('Дэлгүүрийн каталог түр ажиллахгүй байна.',503);supplier_public_json(official_store_detail(str_field($_GET,'id',50),str_field($_GET,'shop',20)));}
        if($action==='supplier-free-shipping'){require_once __DIR__.'/../server/discovery.php';supplier_public_json(discovery_free_shipping());}
        if($action==='supplier-recommend'){
            $page=filter_var($_GET['page']??1,FILTER_VALIDATE_INT);
            if($page===false||$page<1||$page>100)fail('Хуудасны дугаар буруу.');
            $sku=str_field($_GET,'sku',30,false);
            if($sku!==''&&!preg_match('/^\d{1,30}$/D',$sku))fail('Барааны хувилбар буруу.');
            supplier_public_json(supplier_recommend(str_field($_GET,'id',50),$page,$sku));
        }
        if($action==='supplier-product')supplier_public_json(supplier_detail(str_field($_GET,'id',50),true,str_field($_GET,'brand',30,false)));
        $page=filter_var($_GET['page']??1,FILTER_VALIDATE_INT);
        if($page===false)fail('Хуудасны дугаар буруу.');
        if(isset($_GET['image']))supplier_public_json(supplier_image_search(str_field($_GET,'image',32),$page,true,supplier_page_size($_GET)));
        $flags=[];foreach(['preview','refresh'] as $flag)if(isset($_GET[$flag])){
            $value=filter_var($_GET[$flag],FILTER_VALIDATE_INT);if(!in_array($value,[0,1],true))fail('Хайлтын тохиргоо буруу.');$flags[$flag]=$value;
        }
        $found=supplier_search(['q'=>$_GET['q']??'bag','brand'=>$_GET['brand']??'','shop'=>$_GET['shop']??'','page'=>$page,'limit'=>$_GET['limit']??12,'sort'=>$_GET['sort']??'default','price_min'=>$_GET['price_min']??'','price_max'=>$_GET['price_max']??'']+$flags,true);
        // Search insights count each finished first page once (a partial preview is completed by a follow-up request).
        if($page===1&&empty($flags['refresh'])&&empty($found['partial'])&&isset($_GET['q'])&&is_string($_GET['q'])&&($_GET['brand']??'')===''&&($_GET['shop']??'')==='')search_log_record($_GET['q'],count($found['products']??[]));
        if($page===1&&tw_catalog_enabled()){
            require_once __DIR__.'/../server/catalog-card-prices.php';
            catalog_queue_card_prices(array_slice($found['products']??[],0,4));
        }
        supplier_public_json($found);
    }
    // Promotional popup (website home page, app launch): public and session-free.
    // Campaign period set in the admin (Сайтын тохиргоо): public and session-free.
    if($action==='campaign'&&$method==='GET')json_out(['eleven'=>catalog_campaign_public()]);
    if($action==='promo-popup'&&$method==='GET'){require_once __DIR__.'/../server/promo-popup.php';header('Cache-Control: public, max-age=60');json_out(['popup'=>promo_popup_public()]);}
    $adminAction=str_starts_with($action,'admin-')||str_starts_with($action,'catalog-')||str_starts_with($action,'taoworld-')||str_starts_with($action,'ot-operator-')||str_starts_with($action,'taobao-buyer-')||str_starts_with($action,'taobao-purchase-')||str_starts_with($action,'admin-message')||in_array($action,['admin-customers','admin-customer','admin-customer-save','admin-promo-popup','admin-promo-popup-save','reviews-admin','review-moderate','session','dashboard','admin-order','login','logout','image-upload','product-save','product-delete','admin-password-change','warehouse-profile-save','warehouse-create','warehouse-assign-order','order-update','order-refund','shipping-save','shipping-calculate','warehouse-account-save'],true);
    $warehouseAction=!$adminAction&&str_starts_with($action,'warehouse-');
    session_boot($adminAction?'admin':($warehouseAction?'warehouse':'customer'));
    if($warehouseAction)warehouse_device_resume();
    // Staff roles: each admin action needs a minimal role; successful admin writes are audited.
    if($adminAction&&admin_authenticated()){
        admin_authorize($action,$method);
        if($method==='POST'&&!in_array($action,['login','logout','admin-totp-setup'],true))admin_audit_on_success($action);
    }
    // Unpaid instant checkouts are released lazily (at most every five minutes).
    if(in_array($action,['catalog','customer-orders','dashboard'],true))checkout_expire_due_deferrable();
    if ($method==='GET') {
        if($action==='phone-verification-config')json_out(['enabled'=>sendsms_enabled('otp'),'sms_otp_enabled'=>sendsms_enabled('otp'),'csrf'=>$_SESSION['csrf']]);
        if($warehouseAction)warehouse_get($action);
        if($action==='product-reviews')json_out(reviews_get());
        if($action==='review-photo')review_photo();
        if($action==='reviews-admin')json_out(reviews_admin());
        if ($action==='catalog') json_out(['products'=>products(),'local_products_enabled'=>config()['local_products_enabled'],'qpay'=>qpay_ready(),'supplier'=>supplier_ready(),'shipping'=>shipping_public(),'customer'=>customer_public(current_customer()),'csrf'=>$_SESSION['csrf']]);
        if (str_starts_with($action,'customer-')) customer_get($action);
        if ($action==='session') json_out(['authenticated'=>admin_authenticated(),'csrf'=>$_SESSION['csrf'],'configured'=>admin_password_hash()!=='','admin'=>admin_current_public()]);
        admin_required();
        if($action==='admin-workspace'){
            require_once __DIR__.'/../server/admin-workspace.php';
            json_out(workspace_query($_GET));
        }
        if($action==='admin-users')json_out(admin_users_list());
        if($action==='admin-audit')json_out(admin_audit_list($_GET));
        if($action==='admin-report')json_out(admin_report($_GET));
        if($action==='admin-finance-entry'){$o=order_row(str_field($_GET,'id',50))['order'];json_out(admin_finance_order($o));}
        if($action==='admin-finance-batches')json_out(finance_batch_report_list($_GET));
        if($action==='admin-finance-batch')json_out(finance_batch_get(str_field($_GET,'id',50),($_GET['view']??'')==='1'));
        if($action==='admin-finance-fx-reference')json_out(admin_fx_reference($_GET));
        if($action==='admin-export')admin_export($_GET);
        if($action==='admin-search-insights')json_out(admin_search_insights($_GET));
        if($action==='admin-api-usage')json_out(admin_api_usage());
        if($action==='admin-sms-usage'){require_once __DIR__.'/../server/sms-usage.php';json_out(admin_sms_usage($_GET));}
        if($action==='admin-alerts')json_out(admin_alerts());
        if($action==='catalog-controls'){tw_catalog_enabled();json_out(catalog_controls_admin());}
        if($action==='admin-messages')json_out(customer_messages_admin());
        if($action==='admin-promo-popup'){require_once __DIR__.'/../server/promo-popup.php';json_out(promo_popup_admin());}
        if($action==='admin-customers')json_out(admin_customers($_GET));
        if($action==='admin-customer')json_out(admin_customer_detail(str_field($_GET,'id',64)));
        if($action==='admin-order-batch-status')json_out(['batch'=>warehouse_admin_batch_status($_GET,false)]);
        if($action==='admin-order'){
            $o=order_row(str_field($_GET,'id',50))['order'];
            $o['billing']=settlement_summary($o);
            $o['shipment_parts']=shipment_summary($o);
            $o['warehouse_names']=['erenhot'=>warehouse_profile(warehouse_order_location($o,'erenhot'))['name'],'ulaanbaatar'=>warehouse_profile(warehouse_order_location($o,'ulaanbaatar'))['name']];
            json_out(['order'=>$o]);
        }
        if ($action==='dashboard') {
            $orders=array_map(function($r){$o=json_decode($r['data'],true);$o['billing']=settlement_summary($o);$o['shipment_parts']=shipment_summary($o);return $o;},db()->query('SELECT data FROM orders ORDER BY created DESC LIMIT 1000')->fetchAll());
            json_out(['products'=>products(true),'orders'=>$orders,'email'=>config()['admin_email'],'warehouse_profiles'=>warehouse_catalog(),'warehouse_account'=>warehouse_account_public(),'warehouse_accounts'=>warehouse_accounts(),'local_products_enabled'=>config()['local_products_enabled'],'shipping'=>shipping_settings(),'supplier_health'=>supplier_snapshot_health(),'supplier'=>supplier_ready(),'ot_operator'=>ot_operator_public(),'taobao_buyer'=>taobao_buyer_public(),'taoworld'=>tw_settings_public(),'qpay'=>['enabled'=>qpay_ready(),'environment'=>config()['qpay']['environment']],'admin'=>admin_current_public(),'csrf'=>$_SESSION['csrf']]);
        }
        fail('Үйлдэл олдсонгүй.',404);
    }
    if ($method!=='POST') fail('Зөвшөөрөөгүй хүсэлт.',405);
    csrf_required();
    if($action==='review-save')json_out(review_save());
    if($action==='supplier-image-upload')json_out(supplier_image_search_upload());
    if($action==='warehouse-photo-upload')logistics_photo_upload();
    if($action==='warehouse-exception-photo-upload')logistics_photo_upload(true);
    if ($action==='image-upload') {
        admin_required(); $file=$_FILES['image']??null;
        if (!$file || $file['error']!==UPLOAD_ERR_OK || $file['size']>5*1024*1024) fail('5 MB хүртэл зураг сонгоно уу.');
        $info=@getimagesize($file['tmp_name']);
        if (!$info || !in_array($info[2],[IMAGETYPE_JPEG,IMAGETYPE_PNG,IMAGETYPE_WEBP],true) || $info[0]*$info[1]>12000000) fail('JPEG, PNG, WebP зураг (12 MP хүртэл) оруулна уу.');
        if (!function_exists('imagecreatefromstring')) fail('Серверт GD өргөтгөл шаардлагатай.',503);
        $image=@imagecreatefromstring(file_get_contents($file['tmp_name'])); if (!$image) fail('Зургийг уншиж чадсангүй.');
        $width=min(1600,imagesx($image));$height=max(1,(int)round(imagesy($image)*$width/imagesx($image)));
        $canvas=imagecreatetruecolor($width,$height);imagefill($canvas,0,0,imagecolorallocate($canvas,255,255,255));
        imagecopyresampled($canvas,$image,0,0,0,0,$width,$height,imagesx($image),imagesy($image));
        $name='uploads/'.bin2hex(random_bytes(16));$path=__DIR__.'/../assets/'.$name.'.jpg';
        if (!imagejpeg($canvas,$path,87)) fail('Зургийг хадгалж чадсангүй.',503);
        imagedestroy($canvas);imagedestroy($image);json_out(['image'=>$name]);
    }
    $b=body();
    if($action==='customer-pin-login')json_out(pin_auth_login($b));
    if($action==='customer-pin-setup')json_out(pin_auth_setup($b));
    if($action==='customer-pin-change')json_out(pin_auth_change($b));
    if($action==='phone-verification-start')json_out(sms_verification_start($b));
    if($action==='phone-verification-status')json_out(sms_otp_status($b));
    if(in_array($action,['review-delete','review-report','review-block','review-unblock-all'],true))json_out(reviews_post($action,$b));
    if($action==='review-moderate')json_out(reviews_moderate($b));
    if(in_array($action,TW_AFTERSALE_ACTIONS,true))tw_aftersale_post($action,$b);
    if(str_starts_with($action,'taoworld-'))tw_admin_post($action,$b);
    if(str_starts_with($action,'ot-operator-'))ot_operator_post($action,$b);
    if(str_starts_with($action,'taobao-buyer-')||str_starts_with($action,'taobao-purchase-'))taobao_admin_post($action,$b);
    if($action==='checkout-quote')json_out(checkout_preview($b));
    if($action==='order-cancel'){
        $customer=customer_required();$id=str_field($b,'id',50);
        if(order_owner($id)!==$customer['id'])fail('Энэ захиалгыг цуцлах эрхгүй.',403);
        limit_attempts('order-cancel:'.$customer['id'],20,300);
        json_out(['order'=>public_order(checkout_cancel_by_customer($id))]);
    }
    if(in_array($action,['order-photo','freight-invoice','payment-check'],true)){
        $r=order_row(str_field($b,'id',50));customer_order_access($r,$b);
        if($action==='payment-check'){checkout_expire_order($r['id']);$r=order_row($r['id']);}
        if($action==='order-photo')logistics_photo_read($r['order'],str_field($b,'photo',32));
        if($action==='freight-invoice')json_out(['order'=>public_order(freight_invoice($r['id']))]);
        if(isset($r['order']['callback_token'])&&!$r['order']['paid'])qpay_callback($r['id'],$r['order']['callback_token']);
        if(isset($r['order']['freight']['callback_token']))freight_callback($r['id'],$r['order']['freight']['callback_token']);
        json_out(['order'=>public_order(order_row($r['id'])['order'])]);
    }
    if($warehouseAction)warehouse_post($action,$b);
    if($action==='admin-password-change')json_out(($_SESSION['admin_user']??'owner')==='owner'?admin_password_change($b):admin_staff_password_change($b));
    if(in_array($action,['admin-totp-setup','admin-totp-enable','admin-totp-disable'],true)){admin_required();json_out(admin_totp_post($action,$b));}
    if($action==='admin-user-save'){admin_required();json_out(admin_user_save($b));}
    if($action==='admin-quota-save'){admin_required();json_out(admin_quota_save($b));}
    if($action==='admin-finance-save'){admin_required();json_out(admin_finance_save($b));}
    if($action==='admin-finance-batch-save'){admin_required();json_out(finance_batch_save($b));}
    if($action==='catalog-controls-save'){admin_required();tw_catalog_enabled();json_out(catalog_controls_save($b));}
    if($action==='catalog-stores-save'){admin_required();tw_catalog_enabled();json_out(catalog_stores_save($b));}
    if($action==='catalog-store-test'){admin_required();if(!tw_catalog_enabled())fail('TaoWorld каталог идэвхгүй байна.',409);json_out(catalog_store_test($b));}
    if($action==='warehouse-create')json_out(['warehouse'=>warehouse_create($b)],201);
    if($action==='warehouse-assign-order')json_out(['order'=>warehouse_assign_order($b)]);
    if($action==='warehouse-profile-save')json_out(['profile'=>warehouse_profile_save($b)]);
    if($action==='warehouse-account-save')json_out(['account'=>warehouse_account_save($b)]);
    if($action==='supplier-search')json_out(supplier_search($b));
    if($action==='supplier-product')json_out(supplier_detail(str_field($b,'id',50)));
    if($action==='shipping-calculate'){admin_required();json_out(['quote'=>shipping_calculate($b)]);}
    // Preview is a POST so a customer's phone number never lands in URLs or access logs.
    if($action==='admin-message-preview'){admin_required();json_out(customer_message_preview($b));}
    if($action==='admin-message-send'){admin_required();json_out(customer_message_send($b),201);}
    if($action==='admin-promo-popup-save'){admin_required();require_once __DIR__.'/../server/promo-popup.php';json_out(promo_popup_save($b));}
    if($action==='shipping-save'){admin_required();json_out(['shipping'=>shipping_save($b)]);}
    if (str_starts_with($action,'customer-')) customer_post($action,$b);
    if ($action==='login') json_out(admin_login($b));
    if ($action==='logout') { require_once __DIR__.'/../server/staff-push.php';staff_push_revoke_session(); if(admin_authenticated())admin_audit_write('logout','',''); $_SESSION=[]; session_destroy(); json_out(['ok'=>true]); }
    if ($action==='order-create') {
        if(($b['type']??'')==='link')fail('Линкээр захиалах үйлчилгээ зогссон. Каталогоос бараагаа сонгоно уу.',410);
        if(($b['require_account']??false)===true||($b['type']??'')==='checkout')customer_required();
        limit_attempts('order:'.($_SERVER['REMOTE_ADDR']??''),15,3600);
        $token=str_field($b,'token',100); if (!preg_match('/^[a-f0-9]{64}$/',$token)) fail('Хүсэлтийн түлхүүр буруу.');
        $key=hash('sha256',$token); $s=db()->prepare('SELECT id FROM orders WHERE request_key=?');$s->execute([$key]);
        if ($existing=$s->fetchColumn()) { $r=order_row($existing);customer_order_access($r,$b);json_out(['order'=>public_order($r['order'])]); }
        $type=str_field($b,'type',10); if (!in_array($type,['cart','supplier','checkout'],true)) fail('Захиалгын төрөл буруу.');
        $o=['type'=>$type,'title'=>str_field($b,'title',120),'customer'=>str_field($b,'customer',100),'phone'=>str_field($b,'phone',30),'notes'=>str_field($b,'notes',1000,false),'status'=>'new','amount'=>0,'paid'=>false,'demo'=>false,'internal_note'=>'','created'=>gmdate('c')];
        if (!preg_match('/^[+\d ()-]{8,25}$/',$o['phone'])) fail('Холбогдох утасны дугаараа шалгана уу.');
        $address=str_field($b,'address',500,false);
        $o['delivery_address']=$address;
        if($address!=='')$o['notes']=trim($o['notes']."\nХүргэлтийн хаяг: ".$address);
        if($type==='checkout')$o=checkout_order($b,$o);
        elseif ($type==='supplier') {
            $o['supplier']=supplier_order($b);$o['title']=mb_substr($o['supplier']['name'],0,120);$o['url']=$o['supplier']['url'];$o['variant']=$o['supplier']['variant'];$o['qty']=$o['supplier']['qty'];$o['route']=['Эрээн','Замын-Үүд','Улаанбаатар'];
        } else {
            $items=$b['items']??[];if (!is_array($items)||!array_is_list($items)||count($items)<1||count($items)>100) fail('Сагс буруу байна.');
            $catalog=array_column(products(),null,'id');$o['items']=[];$o['subtotal']=0;$quantities=[];
            foreach($items as $item) {
                if(!is_array($item))fail('Сагсны барааны мэдээлэл буруу байна.');
                $p=$catalog[str_field($item,'id',60)]??null; if (!$p) fail('Бараа худалдаанд байхгүй байна.');
                $qty=int_field($item,'qty',1,99);$variant=str_field($item,'variant',100);
                $quantities[$p['id']]=($quantities[$p['id']]??0)+$qty;
                if (!$p['demo'] && $p['type']==='local' && $quantities[$p['id']]>$p['stock']) fail('Барааны үлдэгдэл хүрэлцэхгүй байна.');
                if (!in_array($variant,$p['variants'],true)) fail('Барааны хувилбар өөрчлөгдсөн байна.');
                if($p['type']==='china')$o['route']=['Эрээн','Замын-Үүд','Улаанбаатар'];
                $o['items'][]=['id'=>$p['id'],'name'=>$p['name'],'qty'=>$qty,'variant'=>$variant,'price'=>$p['price']];
                $o['subtotal']+=$p['price']*$qty;$o['demo']=$o['demo']||$p['demo'];
            }
        }
        $customer=current_customer();$db=db();$db->exec('BEGIN IMMEDIATE');
        try {
            // Another session may have saved this request while supplier validation was running.
            $s=$db->prepare('SELECT id FROM orders WHERE request_key=?');$s->execute([$key]);$existing=$s->fetchColumn();$s->closeCursor();
            if($existing){$r=order_row($existing);customer_order_access($r,$b);$db->exec('COMMIT');json_out(['order'=>public_order($r['order'])]);}
            // Hold the write lock so another request cannot claim the same short code.
            $exists=$db->prepare('SELECT 1 FROM orders WHERE id=?');
            for($attempt=0;$attempt<20;$attempt++){
                $o['id']='GS-'.strtoupper(bin2hex(random_bytes(3)));
                $exists->execute([$o['id']]);$taken=(bool)$exists->fetchColumn();$exists->closeCursor();
                if(!$taken)break;
            }
            if($taken)fail('Захиалгын код үүсгэж чадсангүй. Дахин оролдоно уу.',503);
            if(isset($o['route'])){$o['warehouse']=warehouse_destination($o,$b);$o['customer']=$o['warehouse']['family_name'].' '.$o['warehouse']['given_name'];}
            if($type==='checkout'){
                // Recheck while holding the write lock: a branch may have been disabled during pricing.
                checkout_pickup_location($b);
                if(($o['quote']['verified_until']??0)<=time())fail('Үнэ шалгах хугацаа дууссан. Дахин шалгана уу.',409);
                if(isset($o['quote']['domestic']))tw_domestic_assert_warehouse($o['quote'],$o['warehouse']);
            }
            if(!isset($o['route'])&&($b['family_name']??'')!=='')$o['customer']=str_field($b,'family_name',100).' '.$o['customer'];
            $db->prepare('INSERT INTO orders VALUES (?,?,?,?,?,?)')->execute([$o['id'],hash('sha256',$token),$key,json_encode($o,JSON_UNESCAPED_UNICODE),$o['created'],$o['created']]);
            if($customer)$db->prepare('INSERT INTO customer_orders VALUES (?,?,?)')->execute([$o['id'],$customer['id'],$o['created']]);
            $db->exec('COMMIT');
        } catch(Throwable $e){$db->exec('ROLLBACK');throw $e;}
        json_out(['order'=>public_order($o)],201);
    }
    if (in_array($action,['order-get','invoice'],true)) {
        $r=order_row(str_field($b,'id',50));customer_order_access($r,$b);checkout_expire_order($r['id']);
        if($action==='invoice'&&checkout_expired_or_cancelled($r['id']))fail('Төлбөрийн хугацаа дууссан тул захиалга цуцлагдсан. Сагсаа дахин захиална уу.',409);
        json_out(['order'=>public_order($action==='invoice'?qpay_invoice($r['id']):order_row($r['id'])['order'])]);
    }
    admin_required();
    if(str_starts_with($action,'admin-workspace-')){
        require_once __DIR__.'/../server/admin-workspace.php';
        if($action==='admin-workspace-assign')json_out(workspace_assign($b));
        if($action==='admin-workspace-qpay'){
            $id=str_field($b,'id',50);
            $f=order_row($id)['order']['freight']??[];
            if(empty($f['callback_token']))fail('Тээврийн QPay нэхэмжлэл үүсээгүй байна.',409);
            freight_callback($id,$f['callback_token']);
            json_out(workspace_detail($id));
        }
        if(in_array($action,['admin-workspace-arrive','admin-workspace-split','admin-workspace-batch'],true))workspace_logistics($action,$b);
    }
    if($action==='admin-order-freight-receipt'){
        $o=freight_record_receipt(str_field($b,'id',50),int_field($b,'amount',1,100000000),isset($b['reference'])?str_field($b,'reference',64):null);
        $o['billing']=settlement_summary($o);$o['shipment_parts']=shipment_summary($o);
        json_out(['order'=>$o],201);
    }
    if($action==='admin-order-status-save'){
        $id=str_field($b,'id',50);$status=str_field($b,'status',30);$expected=str_field($b,'expected_status',30);
        if(!in_array($status,ORDER_STATUSES,true))fail('Төлөв буруу.');
        $db=db();$db->exec('BEGIN IMMEDIATE');
        try{
            $o=order_row($id)['order'];
            if(order_display_status($o)!==$expected)fail('Захиалгын төлөв өөрчлөгдсөн байна. Жагсаалтаа шинэчилнэ үү.',409);
            if($status!==$expected){
                if($status===$o['status'])unset($o['admin_status']);
                else $o['admin_status']=$status;
                save_order($o);
            }
            $db->exec('COMMIT');
        }catch(Throwable $e){$db->exec('ROLLBACK');throw $e;}
        $o['billing']=settlement_summary($o);$o['shipment_parts']=shipment_summary($o);
        json_out(['order'=>$o]);
    }
    if($action==='admin-order-batch-status')json_out(['batch'=>warehouse_admin_batch_status($b,true)]);
    if($action==='admin-order-transport-sms'){
        $result=sms_transport_reminder(str_field($b,'id',50));
        json_out($result,$result['state']==='queued'?201:200);
    }
    if($action==='admin-customer-save')json_out(admin_customer_save($b));
    if ($action==='product-delete') {
        $id=str_field($b,'id',60);
        if(($b['confirm_id']??'')!==$id)fail('Устгах барааг баталгаажуулна уу.');
        $db=db();$db->exec('BEGIN IMMEDIATE');
        try {
            $s=$db->prepare('SELECT data FROM products WHERE id=?');$s->execute([$id]);$raw=$s->fetchColumn();
            if(!$raw)fail('Бараа олдсонгүй.',404);
            $p=json_decode($raw,true);$p['active']=false;$p['deleted_at']=$p['deleted_at']??gmdate('c');
            $db->prepare('UPDATE products SET data=?,updated=? WHERE id=?')->execute([json_encode($p,JSON_UNESCAPED_UNICODE|JSON_THROW_ON_ERROR),gmdate('c'),$id]);
            $db->exec('COMMIT');
        }catch(Throwable $e){$db->exec('ROLLBACK');throw $e;}
        json_out(['ok'=>true]);
    }
    if ($action==='product-save') {
        $id=str_field($b,'id',60,false)?:'p-'.bin2hex(random_bytes(8)); if (!preg_match('/^[a-z0-9-]+$/',$id)) fail('Барааны код буруу.');
        $p=['id'=>$id,'name'=>str_field($b,'name',150),'description'=>str_field($b,'description',3000),'category'=>str_field($b,'category',30),'type'=>str_field($b,'type',10),'image'=>str_field($b,'image',100),'price'=>int_field($b,'price',0,100000000),'stock'=>int_field($b,'stock',0,1000000),'active'=>($b['active']??false)===true,'demo'=>($b['demo']??true)===true];
        if (!in_array($p['category'],['home','tech','bags','shoes','accessories','beauty','lighting'],true)||!in_array($p['type'],['local','china'],true)) fail('Ангилал/төрөл буруу.');
        if (!in_array($p['image'],['chair','headphones','backpack','sneakers','watch','lamp','skincare','living'],true) && !(preg_match('#^uploads/[a-f0-9]{32}$#',$p['image']) && is_file(__DIR__.'/../assets/'.$p['image'].'.jpg'))) fail('Зураг буруу.');
        $variants=$b['variants']??null; if (!is_array($variants)||count($variants)<1||count($variants)>30) fail('Хувилбар оруулна уу.');
        $p['variants']=array_values(array_unique(array_map(fn($v)=>str_field(['v'=>$v],'v',100),$variants)));$p['source']=$p['type']==='local'?'GOStore сонголт':'Хятад захиалга';
        if($p['active'])product_policy_assert($p,400);
        $db=db();$db->exec('BEGIN IMMEDIATE');
        try {
            $s=$db->prepare('SELECT data FROM products WHERE id=?');$s->execute([$id]);$existing=json_decode($s->fetchColumn()?:'{}',true);
            if(!empty($existing['deleted_at']))fail('Энэ бараа устгагдсан. Жагсаалтаа шинэчилнэ үү.',409);
            $data=json_encode($p,JSON_UNESCAPED_UNICODE);$updated=gmdate('c');
            $db->prepare('INSERT OR IGNORE INTO products VALUES (?,?,?)')->execute([$id,$data,$updated]);
            $db->prepare('UPDATE products SET data=?,updated=? WHERE id=?')->execute([$data,$updated,$id]);
            $db->exec('COMMIT');
        } catch(Throwable $e){$db->exec('ROLLBACK');throw $e;}
        json_out(['product'=>$p]);
    }
    // The admin records money sent back after the final bill went below what was paid; handover waits for it.
    if($action==='order-refund'){
        $db=db();$db->exec('BEGIN IMMEDIATE');
        try{
            $o=order_row(str_field($b,'id',50))['order'];$amount=int_field($b,'amount',1,100000000);
            if($amount>settlement_summary($o)['refund_due'])fail('Буцаах дүн илүү төлсөн дүнгээс их байна.',409);
            $o['refunds'][]=['amount'=>$amount,'note'=>str_field($b,'note',500),'at'=>gmdate('c')];save_order($o);$db->exec('COMMIT');
        }catch(Throwable $e){$db->exec('ROLLBACK');throw $e;}
        $o['billing']=settlement_summary($o);json_out(['order'=>$o]);
    }
    if ($action==='order-update') {
        $id=str_field($b,'id',50);$status=str_field($b,'status',30);
        $statusOnly=($b['status_only']??false)===true;
        $expected=str_field($b,'expected_status',30,$statusOnly);
        $operational=in_array($status,['ready_pickup','ready_delivery','out_for_delivery','completed'],true);
        if($statusOnly&&($b['warehouse_operation']??false)===true&&$operational&&$status!==$expected){
            $current=order_row($id)['order'];
            $from=$current['status'];
            if($from!==$expected)fail('Захиалгын төлөв өөрчлөгдсөн байна. Шинэчилнэ үү.',409);
            $sort=in_array($status,['ready_pickup','ready_delivery'],true);
            $managed=$sort||$status==='out_for_delivery'||isset($current['batch_id'])||isset($current['fulfillment'])
                ||in_array($from,['ulaanbaatar_unsorted','ready_pickup','ready_delivery','out_for_delivery'],true);
            if($managed){
                $location=warehouse_order_location($current,'ulaanbaatar');
                $actor=['actor'=>'admin','actor_location'=>$location,'actor_email'=>admin_current()['email']];
                if($sort){
                    if(!in_array($from,['ulaanbaatar_unsorted','ulaanbaatar'],true))fail('Эхлээд барааг хүлээн авна уу.',409);
                    $b['method']=$status==='ready_pickup'?'pickup':'delivery';
                    if($b['method']==='pickup')$b['delivery_mnt']=0;
                    $o=warehouse_ub_sort($b,$location,$actor);
                }else{
                    $b['operation']=$status==='completed'?'complete':'dispatch_delivery';
                    $o=warehouse_fulfillment_order($b,$location,$actor);
                }
                $o['billing']=settlement_summary($o);$o['shipment_parts']=shipment_summary($o);
                json_out(['order'=>$o]);
            }
        }
        $db=db();$db->exec('BEGIN IMMEDIATE');
        try {
            $o=order_row($id)['order'];
            if($expected!==''&&$expected!==$o['status'])fail('Захиалгын төлөв өөрчлөгдсөн байна. Шинэчилнэ үү.',409);
            if((isset($o['batch_id'])||isset($o['fulfillment'])||in_array($o['status'],['erenhot_ready','ulaanbaatar_unsorted','ready_pickup','ready_delivery','out_for_delivery'],true)||in_array($status,['erenhot_ready','ulaanbaatar_unsorted','ready_pickup','ready_delivery','out_for_delivery'],true))&&$status!==$o['status'])fail('Багцтай болон ангилсан захиалгын явцыг агуулахын панелаас шинэчилнэ.',409);
            if (!in_array($status,ORDER_STATUSES,true)) fail('Төлөв буруу.');
            if($status==='completed'&&$status!==$o['status']&&isset($o['settlement']))logistics_ready($o);
            $amount=$statusOnly?$o['amount']:int_field($b,'amount',0,100000000);
            if(isset($o['settlement'])&&($amount!==$o['amount']||isset($b['quote_inputs'])))fail('Эцсийн тооцоотой захиалгын эхний дүнг өөрчлөхгүй.',409);
            if (isset($o['invoice']) && ($amount!==$o['amount']||($status==='cancelled'&&$status!==$o['status']))) fail('Нэхэмжлэлтэй захиалгын дүн/цуцлалтыг QPay-тай тулган шийднэ.',409);

            if(!$statusOnly&&isset($b['quote_inputs'])){if(isset($o['invoice']))fail('Нэхэмжлэлтэй захиалгын тооцоог өөрчлөхгүй.',409);if(!is_array($b['quote_inputs']))fail('Тооцоо буруу.');$o['quote']=shipping_calculate($b['quote_inputs']);$amount=$o['quote']['total'];}
            if ($status==='quoted'&&$amount<1) fail('Хүргэлт орсон нийт үнийн санал оруулна уу.');
            if(!$statusOnly&&isset($o['quote'])&&$amount!==$o['quote']['total'])unset($o['quote']);
            if($o['status']!==$status){$o['history'][]=['status'=>$status,'at'=>gmdate('c'),'actor'=>'admin'];}
            $o['status']=$status;$o['amount']=$amount;
            if(!$statusOnly)$o['internal_note']=str_field($b,'internal_note',2000,false);
            save_order($o);$db->exec('COMMIT');
        } catch(Throwable $e){$db->exec('ROLLBACK');throw $e;}
        $o['billing']=settlement_summary($o);$o['shipment_parts']=shipment_summary($o);
        json_out(['order'=>$o]);
    }
    fail('Үйлдэл олдсонгүй.',404);
} catch(SupplierBusy $e) { header('Retry-After: 2');json_out(['error'=>$e->getMessage(),'code'=>'supplier_busy','retry_after'=>2],503); }
catch(ApiError $e) { json_out(['error'=>(($warehouseAction??false)&&($_GET['lang']??'')==='zh')?warehouse_error_zh($e->getMessage()):$e->getMessage()],$e->getCode()?:400); }
catch(Throwable $e) { error_log('GOStore API: '.get_class($e).' action='.(preg_match('/^[a-z0-9-]{1,40}$/D',(string)($_GET['action']??''))?$_GET['action']:'?').' at '.basename($e->getFile()).':'.$e->getLine().($e instanceof PDOException?' '.substr((string)preg_replace('/\s+/',' ',$e->getMessage()),0,160):''));json_out(['error'=>(($warehouseAction??false)&&($_GET['lang']??'')==='zh')?'服务器暂时不可用，请联系管理员。':'Серверийн тохиргоо эсвэл өгөгдлийн алдаа. Админтай холбогдоно уу.'],503); }
