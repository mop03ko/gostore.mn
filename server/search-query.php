<?php
declare(strict_types=1);

// Shopper search text → intent. Pasted Taobao/Tmall links, app share texts and bare item numbers open
// the product itself; brand misspellings and Mongolian transliterations become the brand name (Taobao
// already understands ordinary Mongolian words such as "малгай"); spacing and letter case are
// normalised so equivalent searches share one cache entry and one API call.
function search_brand_aliases(): array {
    return ['uniclo'=>'uniqlo','uniqulo'=>'uniqlo','unicqlo'=>'uniqlo','юникло'=>'uniqlo','юниклo'=>'uniqlo',
        'найк'=>'nike','найки'=>'nike','nayk'=>'nike','адидас'=>'adidas','addidas'=>'adidas','adiddas'=>'adidas','пума'=>'puma',
        'нью баланс'=>'new balance','норт фэйс'=>'the north face',
        'шаоми'=>'xiaomi','сяоми'=>'xiaomi','ксиаоми'=>'xiaomi','xiomi'=>'xiaomi','xaomi'=>'xiaomi',
        'айфон'=>'iphone','эпл'=>'apple','самсунг'=>'samsung','хуавэй'=>'huawei','хуавей'=>'huawei',
        'сони'=>'sony','лего'=>'lego','зара'=>'zara','икеа'=>'ikea','хайер'=>'haier'];
}
function search_query_intent(string $raw,?callable $resolve=null): array {
    $q=trim((string)preg_replace('/\s+/u',' ',$raw));
    // Item pages: item.taobao.com/item.htm?id=…, detail.tmall.com/item.htm?id=…, m.intl.taobao.com…?id=…,
    // world.taobao.com/item/….htm, a.m.taobao.com/i….htm
    // Text around a link (an app share text's 「title」, or whatever remains without links and 【…】 tags)
    // is kept as the product's title, so an item GOStore has not seen yet can be found by name.
    $title='';
    if(preg_match('~https?://\S+~i',$q)){
        $title=preg_match('/「([^」]{2,100})」/u',$q,$t)?$t[1]:(string)preg_replace(['~https?://\S+~i','/【[^】]*】/u','/[「」]/u'],' ',$q);
        $title=search_normalise(trim((string)preg_replace('/\s+/u',' ',$title)));
    }
    if(preg_match('~(?:taobao|tmall)\.com/\S*?[?&](?:id|itemId|item_id)=(\d{6,20})~i',$q,$m)
        ||preg_match('~(?:taobao|tmall)\.com/(?:item/|i)(\d{6,20})\.htm~i',$q,$m)
        ||preg_match('/^(?:tb-)?(\d{9,20})$/D',$q,$m))return ['type'=>'product','id'=>'tb-'.$m[1],'title'=>$title];
    if(preg_match('~https?://\S+~i',$q)){
        // App share text: a short link resolves to the item; otherwise search its title.
        if(preg_match('~https?://(?:m|e|s)\.tb\.cn/[\w./-]+~i',$q,$m)&&($id=($resolve??'search_resolve_short_link')($m[0])))return ['type'=>'product','id'=>'tb-'.$id,'title'=>$title];
        return $title===''?['type'=>'empty']:['type'=>'search','q'=>$title];
    }
    return ['type'=>'search','q'=>search_category_keyword(search_normalise($q))];
}
// Exact category labels share the same provider keyword and cached results.
function search_category_keyword(string $q): string {
    return match ($q) {
        'kitchen counter racks', 'гал тогооны тавиур' => '厨房台面置物架',
        'wardrobe storage boxes', 'шүүгээний хадгалах хайрцаг' => '衣柜收纳箱',
        'under bed storage', 'орны доорх хадгалах сав' => '床底扁平收纳袋',

        'women winter coats', 'эмэгтэй өвлийн гадуур хувцас' => '女士冬季外套',
        'women plus size clothing', 'том размерын эмэгтэй хувцас' => '大码女装',
        'knit dress', 'нэхмэл даашинз' => '针织连衣裙',

        'men winter sneakers', 'дотортой эрэгтэй пүүз' => '男士加绒运动鞋',
        'men hiking boots', 'эрэгтэй уулын гутал' => '男士户外登山鞋',
        'men slip on shoes', 'үдээсгүй эрэгтэй гутал' => '男士一脚蹬鞋',

        'phone cases', 'утасны гэр' => '手机保护壳',
        'phone screen protectors', 'утасны хамгаалалтын шил' => '手机钢化膜',
        'usb c cables', 'usb-c кабель' => 'USB-C数据线',

        'spinning reels', 'ил дамар' => '纺车轮',
        'baitcasting reels', 'байткаст дамар' => '路亚水滴轮',
        'fishing soft lures', 'зөөлөн өгөөш' => '路亚软饵',

        'expansion anchors', 'тэлэгч анкер' => '膨胀螺栓',
        'pvc pipe elbows', 'pvc хоолойн булан' => 'PVC水管90度弯头',
        'butyl waterproof tape', 'ус тусгаарлах тууз' => '自粘丁基防水胶带',
        default => $q,
    };
}
function search_normalise(string $q): string {
    $q=mb_strtolower($q);
    foreach(search_brand_aliases() as $alias=>$brand)$q=(string)preg_replace('/(?<![\p{L}\p{N}])'.preg_quote($alias,'/').'(?![\p{L}\p{N}])/u',$brand,$q);
    return mb_substr($q,0,100);
}

function search_catalog_replace(string $query, array $aliases): string {
    $pattern=implode('|',array_map(static fn(string $word): string=>preg_quote($word,'~'),array_keys($aliases)));
    return preg_replace_callback('~(?<![\p{L}\p{N}])(?:'.$pattern.')(?![\p{L}\p{N}])~u',
        static fn(array $match): string=>$aliases[$match[0]],$query)??$query;
}

function search_iphone_models(string $text): array {
    preg_match_all('~(?<![a-z0-9])(?:iphone|苹果|apple)[\s-]*(\d{1,2})(?:[\s-]*(pro[\s-]*max|pro|plus|mini))?(?![a-z0-9])~iu',
        $text,$matches,PREG_SET_ORDER);
    $models=[];
    foreach($matches as $match)$models[$match[1].preg_replace('/[\s-]+/','',strtolower($match[2]??''))]=true;
    return $models;
}

const SEARCH_LAND_CRUISER_MODEL = '~(?<![a-z0-9])(?:(?:toyota|тоёота|丰田)\s*)?(?:land[ -]+cruiser(?:\s*lc)?|lc|ланд(?:\s+(?:круйзер|крузер))?|兰德酷路泽(?:\s*lc)?)[\s-]*(100|200|300)(?![a-z0-9])~iu';

function search_car_cover_keyword(string $query): string {
    // A bare cover can be for furniture or bedding. Only infer a full car
    // cover from the vehicle words or an explicitly recognised vehicle model.
    $vehicle='(?:автомашины|машины|машинд|авто)\s+';
    if(preg_match(SEARCH_LAND_CRUISER_MODEL,$query))$vehicle='(?:'.$vehicle.')?';
    $keyword=preg_replace_callback('~(?<![\p{L}\p{N}])'.$vehicle.'(өвлийн\s+)?(?:хучлага|хуцлага|бүтээлэг)(?![\p{L}\p{N}])~u',
        static fn(array $match): string=>empty($match[1])?'车衣':'冬季 防雪 车衣',$query)??$query;
    $keyword=search_catalog_replace($keyword,[
        'winter car covers'=>'冬季 防雪 车衣','winter car cover'=>'冬季 防雪 车衣',
        'car covers'=>'车衣','car cover'=>'车衣','vehicle cover'=>'车衣',
    ]);
    if(search_car_cover_type($keyword)!=='车衣')return $keyword;
    return preg_replace_callback(SEARCH_LAND_CRUISER_MODEL,static fn(array $match): string=>'兰德酷路泽 LC'.$match[1],$keyword)??$keyword;
}

function search_car_cover_type(string $text): string {
    if(preg_match('~隐形车衣|漆面保护膜|paint protection film|\bppf\b~iu',$text))return '隐形车衣';
    return preg_match('~车衣|车罩|\b(?:car|vehicle|automobile|suv) (?:body )?covers?\b~iu',$text)?'车衣':'';
}

function search_catalog_models(string $type, string $text): array {
    if($type==='手机壳'||$type==='手机保护膜')return search_iphone_models($text);
    if($type!=='车衣')return [];
    preg_match_all(SEARCH_LAND_CRUISER_MODEL,$text,$matches);
    return array_fill_keys($matches[1],true);
}

function search_car_cover_winter(string $text): bool {
    return (bool)preg_match('~冬季|防雪|防霜|\b(?:winter|snow(?:proof)?|frost(?:proof)?)\b~iu',$text);
}

function search_catalog_type(string $text): string {
    if(str_contains($text,'手机保护壳'))return '手机壳';
    return search_car_cover_type($text)?:tw_recommend_type($text);
}

function search_catalog_audience(string $text): string {
    if(preg_match('~\bunisex\b|男女(?:同款|通用)~iu',$text))return '';
    $men=preg_match('~\b(?:men|mens)\b|男士|男款|男式|男靴|男鞋~iu',$text);
    $women=preg_match('~\b(?:women|womens|ladies)\b|女士|女款|女式|女靴|女鞋~iu',$text);
    return $men===$women?'':($men?'men':'women');
}

// Canonical keywords keep equivalent queries on one cache key. Keep any other
// words in the query, including brand names, sizes and unfamiliar qualifiers.
function search_catalog_plan(string $query): array {
    $keyword=search_catalog_replace($query,[
        'гоёлын даашинзууд'=>'晚礼服', 'гоёлын даашинз'=>'晚礼服', 'үдшийн даашинз'=>'晚礼服','үдэшлэгийн даашинз'=>'晚礼服',
        'evening dresses'=>'晚礼服', 'evening dress'=>'晚礼服',
        'өвлийн гутал'=>'冬季 雪地靴', 'winter boots'=>'冬季 雪地靴',
        'утасны хамгаалалтын шил'=>'手机钢化膜', 'утасны гэр'=>'手机壳',
        'утасны кейс'=>'手机壳', 'утасны кэйс'=>'手机壳',
        'загасны уурга'=>'鱼竿', 'загас барих уурга'=>'鱼竿', 'загасны дамар'=>'渔轮',
        'утасгүй чихэвч'=>'无线 耳机', 'тоглоомын чихэвч'=>'游戏耳机',
        'агаар шарагч'=>'空气炸锅', 'хадгалах хайрцаг'=>'收纳盒',
        'пуховик'=>'羽绒服', 'даашинз'=>'连衣裙',
    ]);
    $keyword=search_car_cover_keyword($keyword);
    $iphone=preg_replace('~(?<![\p{L}\p{N}])айфон(?=[\s-]*\d)~u','iphone',$keyword)??$keyword;
    if(preg_match('~(?<![a-z0-9])iphone[\s-]*\d{1,2}(?!\d)~i',$iphone)){
        $phone=search_catalog_replace($iphone,[
            'про максын'=>'pro max','про макс'=>'pro max','про'=>'pro','плас'=>'plus','мини'=>'mini',
            'хамгаалалтын шил'=>'手机钢化膜','хамгаалалтын гэр'=>'手机壳','гэр'=>'手机壳',
            'кейс'=>'手机壳','кэйс'=>'手机壳','cases'=>'手机壳','case'=>'手机壳',
        ]);
        $keyword=preg_replace_callback('~(?<![a-z0-9])iphone[\s-]*(\d{1,2})(?:[\s-]*(pro[\s-]*max|pro|plus|mini))?(?![a-z0-9])~i',
            static fn(array $match): string=>'iphone '.$match[1].(isset($match[2])?' '.preg_replace('/^pro[\s-]*max$/i','pro max',$match[2]):''),
            $phone)??$phone;
    }
    $type=search_catalog_type($keyword);
    $dress=in_array($type,['晚礼服','连衣裙'],true);
    if($dress){
        $keyword=search_catalog_replace($keyword,[
            'загасны сүүлтэй'=>'鱼尾','загасны сүүлэн'=>'鱼尾','fish-tail'=>'鱼尾','fishtail'=>'鱼尾','mermaid'=>'鱼尾',
            'а хэлбэрийн'=>'A字','a-line'=>'A字','бариу'=>'修身','bodycon'=>'修身',
            'шал шүргэсэн'=>'及地','макси'=>'长款','maxi'=>'长款','миди'=>'中长款','midi'=>'中长款','мини'=>'短款','mini'=>'短款',
            'урт'=>'长款','богино'=>'短款',
            'хар'=>'黑色','black'=>'黑色','цагаан'=>'白色','white'=>'白色',
            'улаан'=>'红色','red'=>'红色','ягаан'=>'粉色','pink'=>'粉色',
            'цэнхэр'=>'蓝色','blue'=>'蓝色','ногоон'=>'绿色','green'=>'绿色',
            'мөнгөлөг'=>'银色','silver'=>'银色','алтлаг'=>'金色','gold'=>'金色',
        ]);
    }
    if(in_array($type,['雪地靴','靴子','运动鞋','羽绒服','外套'],true)){
        $keyword=search_catalog_replace($keyword,[
            'эрэгтэй'=>'男士','men’s'=>'男士',"men's"=>'男士','mens'=>'男士','men'=>'男士',
            'эмэгтэй'=>'女士','women’s'=>'女士',"women's"=>'女士','womens'=>'女士','women'=>'女士',
        ]);
    }
    return [
        'keyword'=>$keyword,
        'type'=>$type,
        'models'=>search_catalog_models($type,$keyword),
        'winter_cover'=>$type==='车衣'&&search_car_cover_winter($keyword),
        'audience'=>search_catalog_audience($keyword),
        'dress'=>$dress?tw_dress_facts(['title'=>$keyword]):null,
    ];
}

function search_catalog_rank(array $rows, array $plan): array {
    if($plan['type']==='')return $rows;
    $scores=[];
    foreach($rows as $index=>$row){
        if(!is_array($row)){
            $scores[$index]=-100;
            continue;
        }
        $title=tw_recommend_text($row['title']??null).' '.tw_recommend_text($row['multi_language_info']['title']??null);
        $type=search_catalog_type($title)?:search_catalog_type(tw_recommend_leaf($row));
        $sameType=$type===$plan['type']||($plan['type']==='耳机'&&str_ends_with($type,'耳机'));
        if($plan['type']==='雪地靴'&&!$sameType){
            $sameType=(bool)preg_match('~雪地靴|\b(?:snow|winter) boots?\b~iu',$title);
        }
        $score=$sameType?100:0;
        if($plan['dress']&&in_array($type,['晚礼服','连衣裙'],true)&&tw_dress_is_product($title)){
            $facts=tw_dress_facts($row);
            $score+=25+tw_dress_similarity($plan['dress'],$facts);
            if($plan['dress']['cuts']&&$facts['cuts'])$score+=array_intersect_key($plan['dress']['cuts'],$facts['cuts'])?45:-45;
        }elseif($plan['dress']&&!tw_dress_is_product($title)){
            $score=-90;
        }
        if($score>0&&$plan['models']){
            $models=search_catalog_models($plan['type'],$title);
            if($models)$score+=array_intersect_key($plan['models'],$models)?40:-45;
        }
        if($sameType&&$plan['winter_cover']&&search_car_cover_winter($title))$score+=20;
        if($score>0&&$plan['audience']!==''){
            $audience=search_catalog_audience($title);
            if($audience!=='')$score+=$audience===$plan['audience']?25:-45;
        }
        $scores[$index]=$score;
    }
    // Stable sort preserves the supplier's order when the match is equally strong.
    arsort($scores,SORT_NUMERIC);
    return array_map(static fn($index)=>$rows[$index],array_keys($scores));
}

// m.tb.cn / e.tb.cn share links redirect to the item; the item number is read from the redirect or page
// (4-second limit, results cached for 30 days). Never called when supplier network access is disabled.
function search_resolve_short_link(string $url): ?string {
    if(getenv('GOSTORE_DISABLE_SUPPLIER_NETWORK')==='1'||!preg_match('~^https?://(?:m|e|s)\.tb\.cn/[\w./-]{1,80}$~i',$url))return null;
    $dir=config()['data_dir'].'/search-links';$file=$dir.'/'.hash('sha256',strtolower($url)).'.json';
    $cached=json_decode((string)@file_get_contents($file),true);
    if(is_array($cached)&&($cached['time']??0)>time()-30*86400)return is_string($cached['id']??null)?$cached['id']:null;
    $location='';$curl=curl_init('https://'.preg_replace('~^https?://~i','',$url));
    curl_setopt_array($curl,[CURLOPT_RETURNTRANSFER=>true,CURLOPT_FOLLOWLOCATION=>false,CURLOPT_CONNECTTIMEOUT=>2,CURLOPT_TIMEOUT=>4,CURLOPT_PROTOCOLS=>CURLPROTO_HTTPS,CURLOPT_MAXFILESIZE=>300000,
        CURLOPT_USERAGENT=>'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148',
        CURLOPT_HEADERFUNCTION=>function($c,$h)use(&$location){if(stripos($h,'location:')===0)$location=trim(substr($h,9));return strlen($h);}]);
    $body=(string)curl_exec($curl);curl_close($curl);
    $id=preg_match('~(?:[?&](?:id|itemId)=|/item/|/i)(\d{9,20})~',$location.' '.substr($body,0,300000),$m)?$m[1]:null;
    if(!is_dir($dir))@mkdir($dir,0700,true);@file_put_contents($file,json_encode(['time'=>time(),'id'=>$id]),LOCK_EX);
    return $id;
}
