<?php
declare(strict_types=1);
require __DIR__.'/taoworld-catalog.php';
$_SERVER['REMOTE_ADDR']='192.0.2.224';

$variant=static fn(string $id,string $color,string $size,int $qty=4)=>['sku_id'=>$id,'quantity'=>$qty,'price'=>6500,'properties'=>[['prop_name'=>'Color Classification','value_name'=>$color],['prop_name'=>'Size','value_name'=>$size]]];
$product=static fn(int $i,string $title,array $skus,string $category='162702')=>[
    'item_id'=>(string)(920013010000+$i),'mi_id'=>'dress-'.$i,'title'=>$title,'category_id'=>$category,
    'category_name'=>'晚礼服','main_image_url'=>'https://img.alicdn.com/dress-'.$i.'.jpg','price'=>6500,'sku_list'=>$skus,
];
$base=$product(0,'香槟色鱼尾长款晚礼服 Champagne Mermaid Maxi Evening Dress',[$variant('111','Champagne','M'),$variant('222','Black','XL'),$variant('333','Pink','XS',0)]);
$options=[
    $base,
    $product(1,'Champagne Mermaid Maxi Evening Dress',[$variant('101','Champagne','M')],'50010850'),
    $product(2,'Black Mermaid Maxi Evening Dress',[$variant('102','Black','XL')],'50010850'),
    $product(3,'Black Mermaid Maxi Evening Dress',[$variant('103','Black','S'),$variant('104','Black','XL',0)]),
    $product(4,'Blue A-Line Midi Evening Dress',[$variant('105','Blue','M')]),
    $product(5,'Evening Dress Sewing Pattern',[]),
    $product(6,'Sports jacket',[$variant('106','Black','XL')]),
];
for($i=7;$i<34;$i++)$options[]=$product($i,'Formal Gown Velvet Straight-Cut Red',[$variant('7'.$i,'Red','S')]);
$id='tb-'.$base['item_id'];
$detailPath=static fn($p)=>tw_catalog_dir().'/'.supplier_cache_key('/traffic/item/get',['id'=>'tb-'.$p['item_id'],'language'=>'en']).'.json';
foreach($options as $item){
    tw_catalog_remember($item);
    supplier_snapshot_write($detailPath($item),['time'=>time(),'data'=>$item]);
}
// Cache the same candidate IDs under different targeted and broad keywords, as a supplier can return them in both.
foreach(['','111','222'] as $sku){
    $plan=tw_dress_search_plan(tw_dress_facts($base,$sku));
    check(count($plan)<=4,'Dress selection must bound upstream search calls');
    foreach($plan as [$keyword,$number]){
        $path=tw_catalog_dir().'/'.supplier_cache_key('/traffic/item/search',['keyword'=>$keyword,'language'=>'en','page_no'=>(string)$number,'page_size'=>'20']).'.json';
        $rows=array_map(static function($p){$p['price']='65';unset($p['sku_list']);return $p;},array_slice($options,($number-1)*20,20));
        supplier_snapshot_write($path,['time'=>time()-15,'data'=>['data'=>$rows]]);
    }
}
$black=tw_dress_facts($base,'222');
check(array_keys($black['colors'])===['黑色']&&array_keys($black['sizes'])===['XL']&&$black['selected'],'A selected, in-stock SKU has priority over the title and other sizes');
check(array_keys(tw_dress_facts($base,'333')['colors'])===['香槟色']&&tw_dress_sizes('XXL Weight 60kg')===['2XL'=>true],'Sold-out selection falls back, and size labels are normalized');
check(str_contains(tw_dress_search_plan($black)[0][0],'黑色鱼尾长款'),'Primary search carries selected color, cut and length');
$before=count($calls);
$first=tw_catalog_recommend($id,24,1,'222');
$second=tw_catalog_recommend($id,24,2,'222');
$champagne=tw_catalog_recommend($id,24,1,'111');
check($first['scope']==='dress_similarity'&&$first['products'][0]['id']==='tb-'.$options[2]['item_id'],'An available matching color and size across supplier categories ranks first');
check($champagne['products'][0]['id']==='tb-'.$options[1]['item_id'],'Changing SKU selects a closer color and size');
check(count($first['products'])===24&&$first['more']&&count($second['products'])>0&&!$second['more'],'Relevant results span multiple pages');
$ids=array_column(array_merge($first['products'],$second['products']),'id');
check(count($ids)===count(array_unique($ids))&&!in_array($id,$ids,true)&&!in_array('tb-'.$options[6]['item_id'],$ids,true),'Exclude open and unrelated items without repeating IDs across pages');
check(count($calls)===$before,'Dress ranking uses cached queries and does not fetch candidate details');
echo "PASS dress recommendations: color, cut, length, in-stock SKU size, cross-category dresses, and stable paging.\n";
