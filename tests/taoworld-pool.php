<?php
declare(strict_types=1);
require __DIR__.'/taoworld-catalog.php';
require_once $fixture.'/server/taoworld-pool-worker.php';
settings(['api_daily_limit'=>2000]);
$definitions=tw_pool_definitions();
check(count(array_filter($definitions,fn($group)=>$group['kind']==='category'))===27,'All storefront categories are scheduled');
check(isset($definitions['fishing rod'],$definitions['鱼竿'],$definitions['dress:sizes:XL'],$definitions['trait:手机:256gb']),'Subcategories, product types and supported specifications have their own groups');
$category='home storage';
$keyword=$definitions[$category]['keyword'];
$directory=tw_catalog_dir();
$row=fn(int $n,string $title='透明收纳盒')=>['item_id'=>(string)(890100000000+$n),'title'=>$title,'mi_id'=>'local-'.$n,
    'main_image_url'=>'https://img.alicdn.com/pool.jpg','category_id'=>'5500','price'=>'9.50','multi_language_info'=>['title'=>'Storage Box '.$n]];
$seed=static function(string $keyword,int $page,array $rows)use($directory):void{
    $key=supplier_cache_key('/traffic/item/search',['keyword'=>$keyword,'language'=>'en','page_no'=>(string)$page,'page_size'=>'20']);
    supplier_snapshot_write($directory.'/'.$key.'.json',['time'=>time(),'data'=>['data'=>$rows]]);
};
for($page=1;$page<=51;$page++){
    $rows=array_map($row,range(($page-1)*20,$page*20-1));
    if($page===2){$rows[0]=$row(0);$rows[1]['price']='';}
    $seed($keyword,$page,$rows);
}
$before=count($calls);
for($page=1;$page<=51;$page++){
    $step=tw_pool_collect_page($category,$definitions[$category]);
    if($page===4)check(tw_pool_read($category)===null,'Do not expose a draft below the first stable block');
    if($page===6)$first=array_column(tw_pool_search($category,1,12)['products'],'id');
    if($page===30)check(array_column(tw_pool_search($category,1,12)['products'],'id')===$first,'Early pages stay stable while filling');
}
check($step['done']&&$step['ready']===1000&&count($calls)===$before,'Cap at 1,000 eligible unique products and reuse existing TaoWorld pages');
$result=supplier_search(['q'=>$category,'page'=>1,'limit'=>12],true);
$second=supplier_search(['q'=>$category,'page'=>2,'limit'=>12],true);
check($result['scope']==='catalog_pool'&&$result['total']===1000&&$result['more']&&array_column($result['products'],'id')!==$first,'The public category route samples from the full stock after the build completes');
check(!array_intersect(array_column($result['products'],'id'),array_column($second['products'],'id'))&&count($calls)===$before,'Paging uses non-overlapping cached windows without supplier calls');
$record=tw_pool_read($category);
check(array_column(tw_pool_order($record['data'],$category,1760000000),'item_id')!==array_column(tw_pool_order($record['data'],$category,1760086400),'item_id'),'The sampled order rotates by day');
check(!isset($result['products'][0]['mi_id'])&&$result['products'][0]['mnt']===null&&$result['products'][0]['approx_mnt']>0,'Cached card still quotes an approximate amount and does not expose supplier identifiers');
$sorted=supplier_search(['q'=>$category,'page'=>1,'limit'=>12,'sort'=>'price'],true);
check(($sorted['scope']??'')!=='catalog_pool'&&end($calls)[1]['sort']==='PRICE_ASC','Explicit price sort still uses the normal supplier search semantics');
$forbidden=$row(9156,'Butterfly Knife');
check(!tw_pool_eligible($forbidden,$definitions[$category]),'Product policy is enforced before stocking');
$dress=$row(9500,'Black Mermaid Evening Dress');
unset($dress['multi_language_info']);
check(tw_pool_eligible($dress,$definitions['dress:colors:黑色'])&&tw_pool_eligible($dress,$definitions['dress:cuts:鱼尾']),'Facets use recognized product traits');
check(!tw_pool_eligible($dress,$definitions['dress:colors:红色'])&&!tw_pool_eligible($dress,$definitions['dress:sizes:XL']),'A size is never inferred from a keyword or unverified product title');
$detail=$dress+['sku_list'=>[['sku_id'=>'123','quantity'=>2,'properties'=>[['prop_name'=>'Size','value_name'=>'XL']]]]];
$detailFile=$directory.'/'.supplier_cache_key('/traffic/item/get',['id'=>'tb-'.$dress['item_id'],'language'=>'en']).'.json';
supplier_snapshot_write($detailFile,['time'=>time(),'data'=>$detail]);
check(tw_pool_eligible($dress,$definitions['dress:sizes:XL']),'An in-stock SKU validates the size pool');

$dresses=[];
for($n=6000;$n<6060;$n++){
    $candidate=$row($n,'Black Mermaid Evening Dress '.$n);
    unset($candidate['multi_language_info']);
    $dresses[]=$candidate;
}
supplier_snapshot_write(tw_pool_path('晚礼服'),['time'=>time(),'data'=>$dresses]);
$profile=tw_recommend_profile($detail);
$before=count($calls);
$related=tw_dress_recommend('tb-'.$dress['item_id'],24,1,$detail,$profile,'123');
check(count($related['products'])===24&&$related['total']===60&&$related['more']&&count($calls)===$before,'Similar dresses reuse their stocked pool and retain the ranked pagination');

define('GOSTORE_CATALOG_WARMING',true);
$before=count($calls);
tw_pool_warm(3);
check(count($calls)-$before<=3,'One worker run is bounded');
$usage=db()->query("SELECT hits FROM supplier_budget_daily WHERE kind='bg:pool'")->fetchColumn();
check((int)$usage===count($calls)-$before,'Pool traffic is billed to the distinct background usage category');
echo "PASS stock pools: 1,000 unique cards, staged publication, rotating stable pages, fallback scope, detail-backed facets, related pool and bounded worker.\n";
