<?php
declare(strict_types=1);
// Search intent: pasted Taobao/Tmall links, share texts and item numbers open the product; brand
// misspellings/transliterations and spacing/case are normalised; Mongolian words pass through.
require __DIR__.'/taoworld-catalog.php';
require_once $fixture.'/server/search-query.php';
$_SERVER['REMOTE_ADDR']='192.0.2.160';
$intent=fn(string $q,?callable $resolve=null)=>search_query_intent($q,$resolve??fn()=>null);
foreach(['https://item.taobao.com/item.htm?spm=a1z10&id=701556726681&ns=1','https://detail.tmall.com/item.htm?abbucket=3&id=701556726681','https://m.intl.taobao.com/detail/detail.html?id=701556726681',
    'https://world.taobao.com/item/701556726681.htm','https://a.m.taobao.com/i701556726681.htm','701556726681','tb-701556726681',' 701556726681 ','Энийг аваач https://item.taobao.com/item.htm?id=701556726681'] as $q)
    check(array_intersect_key($intent($q),['type'=>1,'id'=>1])===['type'=>'product','id'=>'tb-701556726681'],'Product intent for '.$q);
check($intent('【淘宝】https://m.tb.cn/h.TEST123?tk=x 「收纳盒 大号」',fn($u)=>str_starts_with($u,'https://m.tb.cn/h.TEST123')?'701556726681':null)===['type'=>'product','id'=>'tb-701556726681','title'=>'收纳盒 大号'],'Short link resolves to the item and keeps its title');
check($intent('https://item.taobao.com/item.htm?id=701556726681')['title']===''&&$intent('Uniclo цамц https://item.taobao.com/item.htm?id=701556726681')['title']==='uniqlo цамц','Text around a link becomes a normalised title');
check($intent('【淘宝】https://m.tb.cn/h.TEST123 「收纳盒 大号」')===['type'=>'search','q'=>'收纳盒 大号'],'Unresolved share text searches its title');
check($intent('https://example.com/page')===['type'=>'empty'],'A bare unrelated link is not searched');
check($intent('  UNICLO   Цамц ')===['type'=>'search','q'=>'uniqlo цамц'],'Brand typo, spacing and case');
check($intent('найк гутал')['q']==='nike гутал'&&$intent('сяоми watch')['q']==='xiaomi watch'&&$intent('the north face')['q']==='the north face','Transliterated brands');
check($intent('зарах ширээ')['q']==='зарах ширээ'&&$intent('малгай')['q']==='малгай','Aliases only replace whole words; Mongolian words pass through');
check($intent('12345')===['type'=>'search','q'=>'12345'],'Short numbers are ordinary searches');
check(search_resolve_short_link('https://m.tb.cn/h.TEST123')===null,'Short links are not fetched when supplier network is disabled');

// Catalog search: a product seen in a recent search opens directly; page 2 is empty.
supplier_search(['q'=>'link fixture warmup','page'=>1,'limit'=>12],true);
$r=supplier_search(['q'=>'https://item.taobao.com/item.htm?id=700000000000','page'=>1,'limit'=>12],true);
check($r['redirect']==='/v/tb-700000000000'&&count($r['products'])===1&&$r['products'][0]['id']==='tb-700000000000'&&!$r['more'],'Known product link returns the product and a redirect');
check(supplier_search(['q'=>'700000000000','page'=>2,'limit'=>12],true)['products']===[],'Later pages of a product link are empty');
// TaoWorld needs a search-issued mi_id: an unseen product without a title explains what to do.
$u=supplier_search(['q'=>'https://item.taobao.com/item.htm?id=711111111111','page'=>1,'limit'=>12],true);
check($u['products']===[]&&!isset($u['redirect'])&&str_contains($u['notice'],'нэр эсвэл зургаар'),'Unseen product without a title gives guidance');
// An unseen product with a share title is searched by name and opens when it is among the results.
unlink(tw_catalog_dir().'/item-700000000005.json');
$f=supplier_search(['q'=>'【淘宝】https://item.taobao.com/item.htm?id=700000000005 「Storage box」','page'=>1,'limit'=>12],true);
check(($f['redirect']??'')==='/v/tb-700000000005'&&count($f['products'])>1,'Unseen product found by its title opens directly');
$n=supplier_search(['q'=>'https://item.taobao.com/item.htm?id=799999999999 「Storage box」','page'=>1,'limit'=>12],true);
check(!isset($n['redirect'])&&count($n['products'])>0&&str_contains($n['notice'],'Ижил нэртэй'),'Otherwise products with the same name are shown');
// Normalised text reaches TaoWorld once for equivalent spellings.
$before=count($calls);supplier_search(['q'=>'  UNICLO  T-Shirt','page'=>1,'limit'=>12],true);supplier_search(['q'=>'uniqlo t-shirt','page'=>1,'limit'=>12],true);
$search=array_values(array_filter(array_slice($calls,$before),fn($c)=>$c[0]==='/traffic/item/search'));
check(count($search)===1&&$search[0][1]['keyword']==='uniqlo t-shirt','Equivalent searches share one normalised provider call');
// Refined category links and their Mongolian labels resolve to the same upstream query.
$before=count($calls);
foreach(['phone screen protectors',' Утасны хамгаалалтын шил '] as $q)supplier_search(['q'=>$q,'page'=>1,'limit'=>12],true);
$search=array_values(array_filter(array_slice($calls,$before),fn($c)=>$c[0]==='/traffic/item/search'));
check(count($search)===1&&$search[0][1]['keyword']==='手机钢化膜'&&$search[0][1]['language']==='en','Subcategory and Mongolian label share a precise keyword and keep English product titles');
check($intent('spinning reels')['q']==='纺车轮'&&$intent('PVC хоолойн булан')['q']==='PVC水管90度弯头','Fishing and plumbing subcategories use specific upstream phrases');
check($intent('cheap spinning reels')['q']==='cheap spinning reels','Exact category aliases leave ordinary queries intact');

$plan=fn(string $q): array=>search_catalog_plan(tw_catalog_keyword($intent($q)['q']));
$phonePlan=$plan('айфон 15 про макс гэр');
check($phonePlan['keyword']==='iphone 15 pro max 手机壳'&&isset($phonePlan['models']['15promax']),'Translate the accessory and keep the full model');
foreach(['iPhone15ProMax case','айфон15 про максын кейс','  IPHONE 15 PRO MAX CASE  '] as $q){
    check($plan($q)===$phonePlan,'Equivalent phone queries share the same plan: '.$q);
}
check($plan('гэр')['keyword']==='гэр'&&$plan('ноосон малгай')['keyword']==='ноосон малгай','Unknown terms and context-sensitive words stay intact');
check($plan('хар загасны сүүлтэй гоёлын даашинз')['keyword']==='黑色 鱼尾 晚礼服','Translate the dress family, cut and color');
check($plan('black fishtail evening dress xl')['keyword']==='黑色 鱼尾 晚礼服 xl','Preserve the requested size in the provider query');
check($plan('эрэгтэй өвлийн гутал')['keyword']==='男士 冬季 雪地靴','Translate the winter boot family and audience');
check($plan('nike эрэгтэй өвлийн гутал')['keyword']==='nike 男士 冬季 雪地靴','Keep shopping qualifiers such as brand names');

$rankTitles=static function(array $titles,array $plan): array {
    $rows=array_map(static fn(string $title): array=>['title'=>$title],$titles);
    return array_column(search_catalog_rank($rows,$plan),'title');
};
check($rankTitles(['iPhone 15 Pro Max smartphone','iPhone 15 Pro case','iPhone 16 Pro Max case','Phone case with soft silicone','iPhone 15 Pro Max case'],$phonePlan)
    ===['iPhone 15 Pro Max case','Phone case with soft silicone','iPhone 15 Pro case','iPhone 16 Pro Max case','iPhone 15 Pro Max smartphone'],
    'Phone cases beat devices, and an exact model beats an unknown or explicitly different model');
check($rankTitles(['Black evening dress rental','Red A-line evening dress','Black mermaid evening dress','Red mermaid evening dress','Electric sewing machine'],
    $plan('хар загасны сүүлтэй гоёлын даашинз'))
    ===['Black mermaid evening dress','Red mermaid evening dress','Red A-line evening dress','Electric sewing machine','Black evening dress rental'],
    'Dress color and silhouette improve rank while rental titles stay below products');
check($rankTitles(["Women's snow boots","Men's Martin boots with winter snow boot lining",'Warm snow boots',"Men's winter snow boots"],$plan('эрэгтэй өвлийн гутал'))[0]
    ==="Men's Martin boots with winter snow boot lining",'Men’s snow boots rank above neutral or explicitly different audiences');

$coverPlan=$plan('lc300 машины өвлийн хуцлага');
check($coverPlan['keyword']==='兰德酷路泽 LC300 冬季 防雪 车衣'&&$coverPlan['winter_cover']&&isset($coverPlan['models'][300]),
    'A Mongolian typo keeps the vehicle model, winter use and full cover product type');
foreach(['LC300 машины өвлийн хучлага','LC-300 өвлийн хуцлага','Ланд 300 өвлийн бүтээлэг','Toyota Land Cruiser 300 winter car cover'] as $q){
    check($plan($q)===$coverPlan,'Vehicle model and cover aliases share the same plan: '.$q);
}
check($plan('буйдангийн хучлага')['keyword']==='буйдангийн хучлага'&&$plan('lc300')['keyword']==='lc300',
    'A cover for furniture or a bare model query is left intact');
check($plan('lc200 машины өвлийн хучлага')['keyword']==='兰德酷路泽 LC200 冬季 防雪 车衣','Preserve other Land Cruiser series');
check($rankTitles([
    'Land Cruiser LC300 front bumper',
    'Toyota Land Cruiser 200 winter car cover',
    'SUV winter car cover',
    'Toyota LC300 paint protection film',
    'Toyota Land Cruiser LC300 all-season car cover',
    'Toyota LC300 winter car cover',
],$coverPlan)=== [
    'Toyota LC300 winter car cover',
    'Toyota Land Cruiser LC300 all-season car cover',
    'SUV winter car cover',
    'Toyota Land Cruiser 200 winter car cover',
    'Land Cruiser LC300 front bumper',
    'Toyota LC300 paint protection film',
], 'Full winter covers for the requested model rank above other parts and wrong models');
$before=count($calls);
foreach(['lc300 машины өвлийн хуцлага','Toyota Land Cruiser 300 winter car cover'] as $q){
    supplier_search(['q'=>$q,'page'=>1,'limit'=>12],true);
}
$search=array_slice($calls,$before);
check(count($search)===1&&$search[0][0]==='/traffic/item/search'&&$search[0][1]['keyword']===$coverPlan['keyword'],
    'Vehicle cover aliases reuse one upstream search page without detail calls');

// Seed three raw provider pages with the best matches at the end of each.
$searchParams=['keyword'=>$phonePlan['keyword'],'language'=>'en'];
$orderedIds=[];
for($n=1;$n<=3;$n++){
    $rows=[];$ids=[];
    for($i=0;$i<20;$i++){
        $id=(string)(740000000000+$n*100+$i);
        $ids[]='tb-'.$id;
        $title=$i===19?'iPhone 15 Pro Max phone case':'iPhone 16 Pro Max phone case';
        $rows[]=['item_id'=>$id,'mi_id'=>'rank-'.$id,'title'=>$title,'multi_language_info'=>['title'=>$title],
            'main_image_url'=>'https://img.alicdn.com/example.jpg','price'=>'14.47'];
    }
    foreach($n===1?['','PRICE_ASC']:[''] as $sort){
        $params=$searchParams+($sort===''?[]:['sort'=>$sort])+['page_no'=>(string)$n,'page_size'=>'20'];
        $file=tw_catalog_dir().'/'.supplier_cache_key('/traffic/item/search',$params).'.json';
        supplier_snapshot_write($file,['time'=>time(),'data'=>['data'=>$rows]]);
    }
    array_unshift($ids,array_pop($ids));
    $orderedIds=array_merge($orderedIds,$ids);
}
$before=count($calls);
$request=['q'=>'айфон 15 про макс гэр','page'=>1,'limit'=>50];
$ids=fn(array $result): array=>array_column($result['products'],'id');
$preview=supplier_search($request+['preview'=>1],true);
check($preview['partial']&&$ids($preview)===array_slice($orderedIds,0,20),'Preview ranks its complete provider page');
check($ids(supplier_search($request,true))===array_slice($orderedIds,0,50),'Full results keep the preview order');
$mobile=['q'=>'iPhone15ProMax case','page'=>1,'limit'=>12];
check($ids(supplier_search($mobile,true))===array_slice($orderedIds,0,12),'Phone alias and app results reuse the same ordering');
check($ids(supplier_search(array_replace($mobile,['page'=>2]),true))===array_slice($orderedIds,12,12),'Ranking does not repeat or skip products across app pages');
check($ids(supplier_search($mobile+['sort'=>'price'],true))[0]==='tb-740000000100','Explicit price sort preserves provider order');
check(count($calls)===$before,'Relevance uses the shared cached pages without a provider detail or search call');
echo "PASS search: product links, query aliases, relevance, stable pagination, explicit price sort and shared provider cache.\n";
