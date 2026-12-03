<?php
declare(strict_types=1);
require_once __DIR__.'/product-policy.php';

function config(): array {
    static $value;
    if ($value !== null) return $value;
    $value = require __DIR__ . '/config.example.php';
    if (is_file(__DIR__ . '/config.local.php')) $value = array_replace_recursive($value, require __DIR__ . '/config.local.php');
    if (getenv('GOSTORE_DATA_DIR')) $value['data_dir'] = getenv('GOSTORE_DATA_DIR');
    if (getenv('GOSTORE_ADMIN_HASH')) $value['admin_password_hash'] = getenv('GOSTORE_ADMIN_HASH');
    if (getenv('GOSTORE_OTCOMMERCE_API_KEY')) $value['otcommerce']['api_key'] = getenv('GOSTORE_OTCOMMERCE_API_KEY'); // CI placeholder; tests disable supplier network.
    if (getenv('GOSTORE_DISABLE_QPAY') === '1') $value['qpay']['enabled'] = false;
    if (getenv('GOSTORE_LOCAL_PRODUCTS_ENABLED') === '1') $value['local_products_enabled'] = true;
    return $value;
}
function fail(string $message, int $status = 400): never { throw new ApiError($message, $status); }
class ApiError extends RuntimeException {}
function json_out(array $data, int $status = 200): never {
    if(defined('GOSTORE_MOBILE_API')&&session_status()===PHP_SESSION_ACTIVE){
        header('X-GOStore-Mobile-Token: '.session_id());$data['csrf']=$_SESSION['csrf']??null;
    }
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store');
    header('X-Content-Type-Options: nosniff');
    echo json_encode($data, JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR); exit;
}
function db(): PDO {
    static $db;
    if ($db) return $db;
    $dir = config()['data_dir'];
    if (!is_dir($dir) && !mkdir($dir, 0700, true)) fail('Өгөгдлийн хавтас үүсгэж чадсангүй.', 503);
    $db = new PDO('sqlite:' . $dir . '/gostore.sqlite', null, null, [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION, PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC]);
    $db->exec('PRAGMA busy_timeout=10000; PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;');
    $db->exec('CREATE TABLE IF NOT EXISTS products (id TEXT PRIMARY KEY, data TEXT NOT NULL, updated TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS orders (id TEXT PRIMARY KEY, token_hash TEXT NOT NULL, request_key TEXT UNIQUE NOT NULL, data TEXT NOT NULL, created TEXT NOT NULL, updated TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS limits (key TEXT PRIMARY KEY, hits INTEGER NOT NULL, expires INTEGER NOT NULL);
        CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS customers (id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE COLLATE NOCASE, name TEXT NOT NULL, phone TEXT NOT NULL, address TEXT NOT NULL, password_hash TEXT NOT NULL, auth_version INTEGER NOT NULL DEFAULT 1, created TEXT NOT NULL, updated TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS customer_phone_auth (phone TEXT PRIMARY KEY, customer_id TEXT NOT NULL UNIQUE REFERENCES customers(id), pin_hash TEXT NOT NULL, verified_at TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS customer_orders (order_id TEXT PRIMARY KEY REFERENCES orders(id), customer_id TEXT NOT NULL REFERENCES customers(id), created TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS customer_cargo_ids (customer_id TEXT PRIMARY KEY REFERENCES customers(id), cargo_id TEXT NOT NULL UNIQUE, created TEXT NOT NULL);
        CREATE INDEX IF NOT EXISTS customer_orders_owner ON customer_orders(customer_id, created);
        CREATE TABLE IF NOT EXISTS customer_addresses (id TEXT PRIMARY KEY, customer_id TEXT NOT NULL REFERENCES customers(id), label TEXT NOT NULL, recipient TEXT NOT NULL, phone TEXT NOT NULL, address TEXT NOT NULL, is_default INTEGER NOT NULL DEFAULT 0, created TEXT NOT NULL, updated TEXT NOT NULL);
        CREATE INDEX IF NOT EXISTS customer_addresses_owner ON customer_addresses(customer_id, created);
        CREATE TABLE IF NOT EXISTS customer_state (customer_id TEXT PRIMARY KEY REFERENCES customers(id), cart TEXT NOT NULL, favorites TEXT NOT NULL, version INTEGER NOT NULL, updated TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS shipment_batches (id TEXT PRIMARY KEY, request_key TEXT UNIQUE NOT NULL, data TEXT NOT NULL, created TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS shipment_batch_orders (order_id TEXT PRIMARY KEY REFERENCES orders(id), batch_id TEXT NOT NULL REFERENCES shipment_batches(id));
        CREATE INDEX IF NOT EXISTS shipment_batch_members ON shipment_batch_orders(batch_id);
        CREATE TABLE IF NOT EXISTS order_notifications (id INTEGER PRIMARY KEY AUTOINCREMENT,order_id TEXT NOT NULL REFERENCES orders(id),kind TEXT NOT NULL,message TEXT NOT NULL,created TEXT NOT NULL,read_at TEXT);
        CREATE INDEX IF NOT EXISTS order_notifications_order ON order_notifications(order_id,id);
        CREATE TABLE IF NOT EXISTS warehouse_exceptions (id INTEGER PRIMARY KEY AUTOINCREMENT,location TEXT NOT NULL,code TEXT NOT NULL,kind TEXT NOT NULL,note TEXT NOT NULL,state TEXT NOT NULL,created TEXT NOT NULL,resolution TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS warehouse_exception_photos (id TEXT PRIMARY KEY,exception_id INTEGER NOT NULL REFERENCES warehouse_exceptions(id),created TEXT NOT NULL);');
    if (!$db->query("SELECT value FROM meta WHERE key='seeded'")->fetchColumn()) {
        $db->beginTransaction();
        try {
            foreach (json_decode(file_get_contents(__DIR__.'/seed.json'), true, 512, JSON_THROW_ON_ERROR) as $p) {
                $stmt=$db->prepare('INSERT OR IGNORE INTO products VALUES (?, ?, ?)');
                $stmt->execute([$p['id'],json_encode($p,JSON_UNESCAPED_UNICODE),gmdate('c')]);
            }
            $db->exec("INSERT OR IGNORE INTO meta VALUES ('seeded','1')"); $db->commit();
        } catch (Throwable $e) { $db->rollBack(); throw $e; }
    }
    if (!$db->query("SELECT value FROM meta WHERE key='demo_catalog_removed_v1'")->fetchColumn()) {
        $db->exec('BEGIN IMMEDIATE');
        try {
            if (!$db->query("SELECT value FROM meta WHERE key='demo_catalog_removed_v1'")->fetchColumn()) {
                $removed=0;$now=gmdate('c');
                foreach($db->query('SELECT id,data FROM products')->fetchAll() as $row){
                    $p=json_decode($row['data'],true,512,JSON_THROW_ON_ERROR);
                    if(($p['demo']??false)!==true||!empty($p['deleted_at']))continue;
                    $p['active']=false;$p['deleted_at']=$now;
                    $db->prepare('UPDATE products SET data=?,updated=? WHERE id=?')->execute([json_encode($p,JSON_UNESCAPED_UNICODE|JSON_THROW_ON_ERROR),$now,$row['id']]);$removed++;
                }
                $db->prepare('INSERT OR IGNORE INTO meta VALUES (?,?)')->execute(['demo_catalog_removed_v1',json_encode(['at'=>$now,'removed'=>$removed],JSON_THROW_ON_ERROR)]);
            }
            $db->exec('COMMIT');
        } catch(Throwable $e){$db->exec('ROLLBACK');throw $e;}
    }
    return $db;
}
function limit_attempts(string $key, int $max, int $seconds): void {
    $db=db(); $key=hash('sha256',$key); $now=time();
    $db->prepare('DELETE FROM limits WHERE expires < ?')->execute([$now]);
    // cPanel can expose SQLite 3.7.x, which predates UPSERT syntax.
    $db->prepare('INSERT OR IGNORE INTO limits VALUES (?,0,?)')->execute([$key,$now+$seconds]);
    $db->prepare('UPDATE limits SET hits=hits+1 WHERE key=?')->execute([$key]);
    $s=$db->prepare('SELECT hits FROM limits WHERE key=?'); $s->execute([$key]);
    if ((int)$s->fetchColumn()>$max) fail('Хэт олон удаа оролдлоо. Түр хүлээгээд дахин оролдоно уу.',429);
}
// Shoppers stay signed in while they keep coming back: 30 days on the website and 90 days in the app
// (each visit extends it). Staff devices remain signed in during regular use. Logout and
// PIN/password changes end every session at once (auth_version).
const CUSTOMER_SESSION_TTL = 30 * 86400;
const MOBILE_SESSION_TTL = 90 * 86400;
const STAFF_SESSION_IDLE = 1800;
const ADMIN_SESSION_TTL = 365 * 86400;
// Long-lived sessions live in the private data directory: the host's own clean-up of the default
// session directory removes files after its short php.ini lifetime. server/daily-worker.php prunes them.
function session_private_dir(string $name,int $ttl): void {
    $dir=config()['data_dir'].'/'.$name;
    if(!is_dir($dir)&&!mkdir($dir,0700,true)&&!is_dir($dir))fail('Нэвтрэх үйлчилгээ түр ажиллахгүй байна.',503);
    session_save_path($dir);ini_set('session.gc_maxlifetime',(string)$ttl);
}
function session_boot(string $realm = 'admin'): void {
    if (session_status()===PHP_SESSION_ACTIVE) return;
    if(defined('GOSTORE_MOBILE_API')){
        if($realm!=='customer')fail('Mobile action unavailable',403);
        mobile_session_boot();return;
    }
    $customer=$realm==='customer';$secure=!empty($_SERVER['HTTPS'])&&$_SERVER['HTTPS']!=='off';
    session_name(match($realm){'customer'=>'gostore_customer','warehouse'=>'gostore_warehouse',default=>'gostore_session'});
    ini_set('session.use_strict_mode','1'); ini_set('session.use_only_cookies','1');
    $admin=$realm==='admin';$ttl=$customer?CUSTOMER_SESSION_TTL:($admin?ADMIN_SESSION_TTL:STAFF_SESSION_IDLE);
    if($customer)session_private_dir('customer-sessions',$ttl);
    if($admin){
        // Preserve currently valid admin sessions while moving out of cPanel's short-lived session directory.
        $legacy=session_save_path()?:sys_get_temp_dir();session_private_dir('admin-sessions',$ttl);
        $id=$_COOKIE[session_name()]??'';
        if(is_string($id)&&preg_match('/^[A-Za-z0-9,-]{16,128}$/D',$id)&&!str_contains($legacy,';')){
            $old=$legacy.'/sess_'.$id;$next=session_save_path().'/sess_'.$id;
            if($old!==$next&&!file_exists($next)&&is_file($old)&&!is_link($old)&&filemtime($old)>=time()-STAFF_SESSION_IDLE)@rename($old,$next);
        }
    }
    session_set_cookie_params(['lifetime'=>$customer||$admin?$ttl:0,'path'=>'/','secure'=>$secure,'httponly'=>true,'samesite'=>'Lax']);
    session_start();
    if (isset($_SESSION['last']) && time()-$_SESSION['last']>$ttl) { $_SESSION=[]; session_regenerate_id(true); }
    $_SESSION['last']=time(); $_SESSION['csrf'] ??= bin2hex(random_bytes(32));
    // PHP sends the cookie only for new IDs; renew persistent expiry once a day during use.
    if(($customer||$admin)&&($_SESSION['cookie_at']??0)<time()-86400&&!headers_sent()){
        setcookie(session_name(),session_id(),['expires'=>time()+$ttl,'path'=>'/','secure'=>$secure,'httponly'=>true,'samesite'=>'Lax']);$_SESSION['cookie_at']=time();
    }
}
// Removes session files idle for longer than their lifetime (called by the daily worker).
function session_files_prune(?int $now=null): int {
    $now??=time();$removed=0;
    foreach(['customer-sessions'=>CUSTOMER_SESSION_TTL,'mobile-sessions'=>MOBILE_SESSION_TTL,'admin-sessions'=>ADMIN_SESSION_TTL] as $name=>$ttl)
        foreach(glob(config()['data_dir'].'/'.$name.'/sess_*')?:[] as $file)if(@filemtime($file)<$now-$ttl&&@unlink($file))$removed++;
    return $removed;
}
function admin_password_hash(): string {
    $s=db()->prepare('SELECT value FROM meta WHERE key=?');$s->execute(['admin_password_hash']);
    return $s->fetchColumn() ?: config()['admin_password_hash'];
}
// Staff accounts and roles live in admin-users.php; entry points without it accept only the owner.
function admin_authenticated(): bool {
    if(function_exists('admin_current'))return admin_current()!==null;
    return !empty($_SESSION['admin']) && ($_SESSION['admin_user']??'owner')==='owner' && hash_equals(hash('sha256',admin_password_hash()),(string)($_SESSION['admin_version']??''));
}
function admin_required(): void {
    session_boot();
    require_once __DIR__.'/admin-users.php';
    if (!admin_authenticated()) fail('Админаар нэвтэрнэ үү.',401);
    admin_security_guard(defined('GOSTORE_ADMIN_API_DISPATCH')?(string)($_GET['action']??''):'',(string)($_SERVER['REQUEST_METHOD']??''));
}
function admin_password_change(array $b): array {
    admin_required();limit_attempts('admin-password:'.($_SERVER['REMOTE_ADDR']??'cli'),8,900);
    if(($_SESSION['admin_user']??'owner')!=='owner')fail('Таны эрх энэ үйлдэлд хүрэлцэхгүй.',403);
    $current=$b['current_password']??null;$next=$b['new_password']??null;$confirm=$b['password_confirm']??null;
    if(!is_string($current)||strlen($current)>1000||!is_string($next)||str_contains($next,"\0")||mb_strlen($next)<12||strlen($next)>72)fail('Шинэ нууц үг 12-оос доошгүй тэмдэгттэй, 72 байтаас хэтрэхгүй байх ёстой.');
    if(!is_string($confirm)||!hash_equals($next,$confirm))fail('Шинэ нууц үгийн давталт таарахгүй байна.');
    admin_password_rules($next,$confirm);
    $db=db();$db->exec('BEGIN IMMEDIATE');
    try {
        admin_required();$hash=admin_password_hash();
        if(!password_verify($current,$hash))fail('Одоогийн нууц үг буруу байна.',422);
        if(password_verify($next,$hash))fail('Өмнөхөөс өөр шинэ нууц үг сонгоно уу.');
        $newHash=password_hash($next,PASSWORD_BCRYPT,['cost'=>12]);
        $db->prepare('INSERT OR REPLACE INTO meta VALUES (?,?)')->execute(['admin_password_hash',$newHash]);
        admin_security_password_record(admin_owner_record());
        $db->exec('COMMIT');
    }catch(Throwable $e){$db->exec('ROLLBACK');throw $e;}
    session_regenerate_id(true);$_SESSION['admin_version']=admin_session_version(admin_owner_record());$_SESSION['csrf']=bin2hex(random_bytes(32));
    return ['ok'=>true,'csrf'=>$_SESSION['csrf']];
}
function csrf_required(): void {
    session_boot();
    if (!hash_equals($_SESSION['csrf'], $_SERVER['HTTP_X_CSRF_TOKEN']??'')) fail('Хуудас шинэчлээд дахин оролдоно уу.',403);
}
function body(): array {
    if ((int)($_SERVER['CONTENT_LENGTH']??0)>65536) fail('Хүсэлт хэт том байна.',413);
    try { $b=json_decode(file_get_contents('php://input',false,null,0,65537),true,32,JSON_THROW_ON_ERROR); }
    catch (JsonException) { fail('JSON хүсэлт буруу байна.'); }
    if (!is_array($b)) fail('Хүсэлт буруу байна.'); return $b;
}
function str_field(array $b,string $key,int $max,bool $required=true): string {
    $v=$b[$key]??''; if (!is_string($v)) fail("Талбар буруу: $key"); $v=trim($v);
    if (($required && $v==='') || mb_strlen($v)>$max) fail("Талбарын утга буруу: $key"); return $v;
}
function int_field(array $b,string $key,int $min,int $max): int {
    $v=$b[$key]??null; if (!is_int($v) || $v<$min || $v>$max) fail("Тоо буруу: $key"); return $v;
}
function products(bool $all=false): array {
    $rows=db()->query('SELECT data FROM products ORDER BY rowid')->fetchAll();
    $items=array_map(fn($r)=>json_decode($r['data'],true),$rows);
    return array_values(array_filter($items,fn($p)=>empty($p['deleted_at']) && ($all || (!product_policy_blocked($p)&&$p['active']&&($p['type']!=='local'||config()['local_products_enabled'])))));
}
function order_row(string $id): array {
    $s=db()->prepare('SELECT * FROM orders WHERE id=?'); $s->execute([$id]); $r=$s->fetch();
    if (!$r) fail('Захиалга олдсонгүй.',404); $r['order']=json_decode($r['data'],true); return $r;
}
function save_order(array $o): void {
    require_once __DIR__.'/staff-push.php';staff_push_schema();
    $old=order_row($o['id'])['order'];
    if(!empty($old['shipment_parent'])&&(($o['type']??'')!=='forwarding'||($o['amount']??0)!==0||!empty($o['paid'])||isset($o['purchase'])||isset($o['invoice'])))fail('Салгасан хэсэгт барааны төлбөр эсвэл худалдан авалт давхар үүсгэхгүй.',409);
    if(!empty($old['shipment_parent']))foreach(['goods_mnt','domestic_mnt','service_mnt'] as $key)if(($o['settlement']['breakdown'][$key]??0)!==0)fail('Салгасан хэсэгт барааны төлбөр эсвэл худалдан авалт давхар үүсгэхгүй.',409);
    if((!empty($old['shipment_split'])||!empty($old['shipment_parent']))&&$o['status']==='cancelled'&&$old['status']!=='cancelled')fail('Салгасан захиалгыг бүх хэсэгтэй нь тулгаж шийднэ үү.',409);
    db()->exec('SAVEPOINT save_order_write');
    try{
    db()->prepare('UPDATE orders SET data=?,updated=? WHERE id=?')->execute([json_encode($o,JSON_UNESCAPED_UNICODE|JSON_THROW_ON_ERROR),gmdate('c'),$o['id']]);
    if(function_exists('logistics_notify'))logistics_notify($o,$old);
    if(function_exists('warehouse_notice_record'))warehouse_notice_record($o,$old);
    staff_push_record($o,$old);
    if(function_exists('sms_order_event'))sms_order_event($o,$old);
    db()->exec('RELEASE SAVEPOINT save_order_write');
    }catch(Throwable $e){db()->exec('ROLLBACK TO SAVEPOINT save_order_write');db()->exec('RELEASE SAVEPOINT save_order_write');throw $e;}
}
// The admin status is a manual order record. Fulfillment and payment decisions use the verified status.
const ORDER_STATUSES=['new','reviewing','quoted','confirmed','shipping','erenhot','erenhot_ready','erenhot_dispatched','zamyn_uud','ulaanbaatar','ulaanbaatar_unsorted','ready_pickup','ready_delivery','out_for_delivery','completed','cancelled'];
function order_display_status(array $o): string {
    return $o['admin_status']??$o['status'];
}
function customer_order_can_cancel(array $o): bool {
    $pending=['new','reviewing','quoted'];
    return in_array($o['status'],$pending,true)&&in_array(order_display_status($o),$pending,true)
        &&empty($o['paid'])&&($o['type']??'')!=='forwarding'
        &&empty($o['shipment_parent'])&&empty($o['shipment_split'])&&empty($o['purchase'])
        &&empty($o['freight'])&&empty($o['payment_review'])
        &&(!isset($o['invoice'])||(($o['invoice']['state']??'')==='ready'&&is_string($o['invoice']['id']??null)&&$o['invoice']['id']!==''&&!empty($o['callback_token'])));
}
function customer_order_action(array $o,array $cargo): ?string {
    if(!empty($o['demo'])||in_array($o['status'],['cancelled','completed'],true)||
        in_array($o['admin_status']??'',['cancelled','completed'],true))return null;
    if($o['status']==='quoted'&&empty($o['paid'])&&($o['type']??'')!=='forwarding'&&
        empty($o['shipment_parent'])&&empty($o['payment_cancel_pending'])&&(empty($o['payment_due'])||strtotime($o['payment_due'])>time()))return 'initial';
    if(!empty($cargo['billing']['finalized'])&&($cargo['billing']['due']??0)>0)return 'freight';
    return $o['status']==='ready_pickup'&&!empty($cargo['pickup_code'])?'pickup':null;
}
function public_order(array $o): array {
    $displayStatus=$o['admin_status']??null;
    $o['customer_can_cancel']=customer_order_can_cancel($o);
    // Keep the initial payment action available on older clients while the actual quote awaits payment.
    $awaitingInitialPayment=$o['status']==='quoted'&&!($o['paid']??false);
    if(function_exists('shipment_summary')){
        $o['shipment_parts']=shipment_summary($o,true);
    }
    // Old app versions must not receive a payable QR after the deadline either.
    if(isset($o['invoice'])&&($o['status']==='cancelled'||!empty($o['payment_cancel_pending'])||(!$o['paid']&&!empty($o['payment_due'])&&strtotime($o['payment_due'])<=time()))){
        $o['invoice']=['state'=>'expired'];
    }
    unset($o['quote']['domestic'],$o['quote']['verified_until']);
    if(function_exists('logistics_public'))$o['cargo']=logistics_public($o);
    $o['customer_action']=customer_order_action($o,$o['cargo']??[]);
    if(function_exists('warehouse_parcels')&&empty($o['shipment_parts'])&&!empty($o['inbound']['numbers'])&&$o['status']!=='cancelled'&&($o['admin_status']??'')!=='cancelled'){
        $parcels=warehouse_parcels($o);
        if($parcels['total']>1){
            $names=shipment_parcel_names($o);
            $o['parcel_progress']=['arrived'=>$parcels['arrived'],'total'=>$parcels['total'],'parcels'=>array_map(
                fn($p)=>['number'=>$p['no'],'arrived'=>$p['arrived_at']!==null,'names'=>$names[$p['no']]??[]],$parcels['list'])];
        }
    }
    if(!empty($o['shipment_parts'])&&empty($o['shipment_parent'])){$o['remaining_status']=$o['status'];$o['status']=shipment_customer_status($o['shipment_parts']);}
    if(function_exists('warehouse_profile')&&($o['customer_action']==='pickup'||($o['fulfillment']['method']??'')==='pickup'||(($o['type']??'')==='checkout'&&!isset($o['fulfillment'])&&($o['fulfillment_request']['method']??'pickup')==='pickup')))$o['pickup_warehouse']=warehouse_profile(function_exists('warehouse_order_location')?warehouse_order_location($o,'ulaanbaatar'):'ulaanbaatar');
    if(function_exists('warehouse_order_location'))$o['warehouse_names']=['erenhot'=>warehouse_profile(warehouse_order_location($o,'erenhot'))['name'],'ulaanbaatar'=>warehouse_profile(warehouse_order_location($o,'ulaanbaatar'))['name']];
    if($displayStatus!==null&&!$awaitingInitialPayment){
        $o['status']=$displayStatus;
        if(in_array($displayStatus,['completed','cancelled'],true))unset($o['cargo']['pickup_code']);
    }
    unset($o['admin_status'],$o['warehouse_assignment_history'],$o['warehouse_locations'],$o['payment_cancel_pending']);
    unset($o['purchase'],$o['internal_note'],$o['callback_token'],$o['customer'],$o['phone'],$o['batch_id'],$o['logistics'],$o['pickup_code'],$o['freight'],$o['freight_receipts'],$o['settlement'],$o['shipment_split'],$o['shipping_items']);
    if(isset($o['history']))$o['history']=array_map(fn($h)=>array_intersect_key($h,array_flip(['status','at'])),$o['history']);
    if(isset($o['fulfillment']))$o['fulfillment']=array_intersect_key($o['fulfillment'],array_flip(['method']));
    if (isset($o['invoice'])) unset($o['invoice']['raw']); return $o;
}
function product_link(string $url): bool {
    $p=parse_url($url); if (!$p || !in_array($p['scheme']??'',['http','https'],true) || isset($p['user']) || isset($p['pass']) || isset($p['port'])) return false;
    $h=strtolower($p['host']??''); foreach (['taobao.com','tmall.com','1688.com','tb.cn'] as $d) if ($h===$d || str_ends_with($h,'.'.$d)) return true; return false;
}
