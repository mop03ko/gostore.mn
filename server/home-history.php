<?php
declare(strict_types=1);

const HOME_HISTORY_TTL=7*86400;
const HOME_HISTORY_MAX=1200;
const HOME_HISTORY_OPENED_MAX=24;

function home_history_schema(): void {
    db()->exec('CREATE TABLE IF NOT EXISTS customer_home_history (customer_id TEXT PRIMARY KEY REFERENCES customers(id), history TEXT NOT NULL, updated INTEGER NOT NULL);
        CREATE INDEX IF NOT EXISTS customer_home_history_updated ON customer_home_history(updated);
        CREATE TABLE IF NOT EXISTS customer_home_history_sync (customer_id TEXT PRIMARY KEY REFERENCES customers(id))');
}

function home_history_prune(int $now): void {
    home_history_schema();
    db()->prepare('DELETE FROM customer_home_history WHERE updated<=?')->execute([$now-HOME_HISTORY_TTL]);
}

function home_history_trim(array $history,int $now): array {
    $seen=[];$opened=[];
    foreach($history['seen']??[] as $id=>$at)if(preg_match('/^tb-[0-9]{5,20}$/D',(string)$id)&&is_int($at)&&$at>$now-HOME_HISTORY_TTL&&$at<=$now)$seen[$id]=$at;
    foreach($history['opened']??[] as $id=>$item){
        if(!preg_match('/^tb-[0-9]{5,20}$/D',(string)$id)||!is_array($item))continue;
        $at=$item['at']??null;$name=$item['name']??null;
        if(is_int($at)&&$at>$now-HOME_HISTORY_TTL&&$at<=$now&&is_string($name)&&$name!=='')$opened[$id]=['at'=>$at,'name'=>mb_substr($name,0,120)];
    }
    arsort($seen,SORT_NUMERIC);
    uasort($opened,static fn($a,$b)=>$b['at']<=>$a['at']);
    return ['seen'=>array_slice($seen,0,HOME_HISTORY_MAX,true),'opened'=>array_slice($opened,0,HOME_HISTORY_OPENED_MAX,true)];
}

function home_history_read(string $customer,int $now): array {
    home_history_schema();
    $sync=db()->prepare('SELECT 1 FROM customer_home_history_sync WHERE customer_id=?');$sync->execute([$customer]);
    $enabled=(bool)$sync->fetchColumn();
    $s=db()->prepare('SELECT history FROM customer_home_history WHERE customer_id=?');$s->execute([$customer]);
    return ['enabled'=>$enabled]+home_history_trim($enabled?(json_decode((string)$s->fetchColumn(),true)?:[]):[],$now);
}

function home_history_update(string $customer,array $body): array {
    if(($body['owner']??null)!==$customer)fail('Бүртгэл өөрчлөгдсөн байна.',409);
    $events=$body['events']??null;
    if(!is_array($events)||!array_is_list($events)||count($events)>48)fail('Бараа үзсэн түүхийн хүсэлт буруу.',422);
    limit_attempts('customer-home-history:'.$customer,180,3600);
    $now=time();$db=db();home_history_schema();$db->exec('BEGIN IMMEDIATE');
    try{
        $history=home_history_read($customer,$now);
        if(array_key_exists('enabled',$body)){
            if(!is_bool($body['enabled']))fail('Түүх синк хийх сонголт буруу.',422);
            if($body['enabled'])$db->prepare('INSERT OR IGNORE INTO customer_home_history_sync VALUES (?)')->execute([$customer]);
            else{
                $db->prepare('DELETE FROM customer_home_history_sync WHERE customer_id=?')->execute([$customer]);
                $db->prepare('DELETE FROM customer_home_history WHERE customer_id=?')->execute([$customer]);
            }
            $history['enabled']=$body['enabled'];
        }
        if(!$history['enabled']){$db->exec('COMMIT');return ['enabled'=>false,'seen'=>[],'opened'=>[]];}
        foreach($events as $event){
            if(!is_array($event))continue;
            $id=$event['id']??null;$at=$event['at']??null;$name=$event['name']??null;
            if(!is_string($id)||!preg_match('/^tb-[0-9]{5,20}$/D',$id)||!is_int($at)||$at<=$now-HOME_HISTORY_TTL||$at>$now+300)continue;
            $at=min($at,$now);
            $history['seen'][$id]=max($history['seen'][$id]??0,$at);
            $opened=$event['opened_at']??$at;
            if(is_int($opened)&&$opened>$now-HOME_HISTORY_TTL&&$opened<=$at+300&&is_string($name)&&trim($name)!==''&&min($opened,$at)>=($history['opened'][$id]['at']??0))$history['opened'][$id]=['at'=>min($opened,$at),'name'=>trim(mb_substr($name,0,120))];
        }
        $history=home_history_trim($history,$now);
        $db->prepare('INSERT OR REPLACE INTO customer_home_history (customer_id,history,updated) VALUES (?,?,?)')->execute([$customer,json_encode($history,JSON_UNESCAPED_UNICODE|JSON_THROW_ON_ERROR),$now]);
        $db->exec('COMMIT');
        return ['enabled'=>true]+$history;
    }catch(Throwable $error){$db->exec('ROLLBACK');throw $error;}
}
