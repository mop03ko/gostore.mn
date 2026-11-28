<?php
declare(strict_types=1);

// Narrow the supplier's broad leaf categories where the title identifies the actual product.
// Accessory types must precede the products they fit.
function tw_recommend_types(): array {
    static $types=[
        '鱼竿手把缠带'=>'手把缠带|竿把缠带|吸汗带|鱼竿握把带|rod (?:handle wraps?|grip tapes?)|grip tape for fishing rods?',
        '鱼竿绕线夹'=>'绕线夹|收线器|缠线器|line winders?|rod reel clips?',
        '束竿夹'=>'束[竿杆][夹器]|夹[竿杆]器|鱼竿夹|鱼竿捆绑固定器|rod (?:holder )?clips?|rod (?:binders?|bundlers?|storage organizers?)',
        '束竿带'=>'鱼竿绑带|绑竿带|束[竿杆]带|竿绑带|竿束带|杆绑带|rod (?:binding )?(?:ties|straps?|bands?)',
        '鱼竿支架'=>'鱼竿支架|钓竿支架|炮台支架|rod (?:stands?|rests?|holders?)',
        '渔轮'=>'渔轮|纺车轮|水滴轮|fishing reels?|spinning reels?|baitcasting reels?',
        '鱼竿'=>'鱼竿|钓竿|路亚竿|fishing rods?|lure rods?',
        '手机保护膜'=>'手机膜|手机贴膜|钢化膜|screen protectors?|tempered glass (?:film|for)',
        '手机壳'=>'手机壳|手机保护套|phone cases?|(?:iphone|galaxy|redmi)\b[^,]{0,26}\bcases?\b|cases? for (?:iphone|galaxy|redmi)',
        '手机支架'=>'手机支架|phone (?:stands?|mounts?|holders?)',
        '耳机保护套'=>'耳机保护套|耳机收纳包|headphone (?:carrying )?cases?|earbud cases?',
        '空气炸锅烘焙纸'=>'空气炸锅纸|炸锅垫纸|空气炸锅用纸|air fryer (?:paper|liners?|parchment)|liners? for (?:an? )?air fryer',
        '空气炸锅配件'=>'空气炸锅内胆|空气炸锅炸篮|炸锅配件|air fryer (?:replacement )?(?:baskets?|trays?)|(?:baskets?|trays?) for (?:an? )?air fryer',
        '收纳袋'=>'收纳袋|真空压缩袋|storage bags?|vacuum bags?',
        '收纳盒'=>'收纳盒|收纳箱|储物盒|储物箱|storage (?:boxes?|bins?|containers?)',
        '收纳筐'=>'收纳篮|收纳筐|储物篮|storage baskets?',
        '空气炸锅'=>'空气炸锅|air fryers?',
        '四六级听力耳机'=>'四六级[^\s，。]{0,12}耳机|英语听力耳机|listening headphones?|exam headphones?',
        '游戏耳机'=>'电竞耳机|游戏耳机|gaming (?:headphones?|headsets?)|e-sports headsets?',
        '头戴式耳机'=>'头戴(?:式)?耳机|(?:over|on)[ -]ear (?:wireless )?(?:headphones?|headsets?)|over[ -]ear for',
        '入耳式耳机'=>'入耳(?:式)?耳机|无线耳塞|(?:in[ -]ear (?:headphones?|earphones?)|earbuds?)',
        '耳机'=>'耳机|headphones?|earphones?|headsets?',
        '切尔西靴'=>'切尔西靴|chelsea boots?',
        '马丁靴'=>'马丁靴|martin boots?|dr[. ]*martens',
        '雪地靴'=>'雪地靴|snow boots?|winter boots?',
        '短靴'=>'短靴|短筒靴|ankle boots?',
        '靴子'=>'男靴|女靴|靴子|高筒靴|boots?',
        '拖鞋'=>'拖鞋|slippers?',
        '运动鞋'=>'运动鞋|跑步鞋|(?:running shoes?|sneakers?)',
        '晚礼服'=>'晚礼服|晚宴礼服|宴会礼服|(?:evening|formal|prom) (?:dress(?:es)?|gowns?)|(?:party|cocktail|banquet) dress(?:es)?',
        '连衣裙'=>'连衣裙|dress(?:es)?',
        '西装套装'=>'西装套装|西服套装|(?:three|two)[ -]piece suits?|suit sets?|tuxedos?',
        '羽绒服'=>'羽绒服|down (?:jackets?|coats?)|puffer (?:jackets?|coats?)',
        '毛衣'=>'针织毛衣|毛针织衫|羊毛衫|羊绒衫|毛衣|sweaters?|pullovers?',
        '外套'=>'外套|夹克|jackets?|coats?',
        '保温杯'=>'保温杯|保温壶|insulated (?:bottles?|tumblers?|mugs?)|thermos',
        '电钻'=>'电钻|cordless drills?|power drills?',
        '手机'=>'智能手机|手机整机|smartphones?|(?:apple )?iphone\s*\d{1,2}|galaxy\s*s\d{1,2}',
    ];
    return $types;
}

function tw_recommend_type(string $title): string {
    foreach(tw_recommend_types() as $type=>$pattern)if(preg_match('~(?<![a-z])(?:'.$pattern.')(?![a-z])~iu',$title))return $type;
    return '';
}

function tw_recommend_text(mixed $value): string {
    if(!is_string($value))return '';
    $value=trim(supplier_text($value,180));
    return in_array(mb_strtolower($value),['','0','null','other','others','其他','其它'],true)?'':$value;
}

function tw_recommend_leaf(array $product): string {
    $leaf=tw_recommend_text($product['category_name']??null);
    if($leaf!=='')return $leaf;
    $path=$product['category_path']??null;
    if(is_array($path)){
        $last=end($path);
        return tw_recommend_text(is_array($last)?($last['name']??$last['category_name']??null):$last);
    }
    if(!is_string($path))return '';
    $parts=preg_split('/(?:->|>|\x{2192})/u',html_entity_decode($path,ENT_QUOTES|ENT_HTML5,'UTF-8'));
    return tw_recommend_text($parts?end($parts):null);
}

function tw_recommend_terms(string $title): array {
    static $stop=['the','for','and','with','from','new','style','type','high','quality','luxury','popular','sale','hot','fashion','official','model','brand','same','men','women','use','home','pcs','multi','version','upgraded','authentic','2025','2026','2027'];
    $text=str_replace(['新款','同款','厂家','正品','包邮','热卖','清仓','专用','高端','高档','加厚'],' ',mb_strtolower($title));
    preg_match_all('/[\p{Latin}\p{Cyrillic}][\p{Latin}\p{Cyrillic}\d]{1,}|\p{Han}+/u',$text,$matches);
    $terms=[];
    foreach($matches[0] as $word){
        if(preg_match('/^\p{Han}/u',$word)){
            $points=preg_split('//u',$word,-1,PREG_SPLIT_NO_EMPTY);
            for($i=1;$i<count($points);$i++)$terms[$points[$i-1].$points[$i]]=true;
            continue;
        }
        if(in_array($word,$stop,true))continue;
        if(strlen($word)>4&&str_ends_with($word,'s')&&!str_ends_with($word,'ss'))$word=substr($word,0,preg_match('/(?:sses|ches|shes|xes)\z/',$word)?-2:-1);
        $terms[$word]=true;
    }
    return $terms;
}

function tw_recommend_profile(array $product): array {
    $original=tw_recommend_text($product['title']??null);$translated=tw_recommend_text($product['multi_language_info']['title']??null);
    $title=trim($original.' '.$translated);$leaf=tw_recommend_leaf($product);
    $type=tw_recommend_type($title)?:tw_recommend_type($leaf);
    $category=$product['category_id']??'';$category=is_int($category)||is_string($category)?(string)$category:'';
    $brand='';$traits=[];
    $properties=$product['properties']??[];
    foreach(is_array($properties)?$properties:[] as $property){
        if(!is_array($property))continue;
        $label=tw_recommend_text($property['prop_name']??null);$value=mb_strtolower(tw_recommend_text($property['value_name']??null));
        if($value==='')continue;
        if((string)($property['prop_id']??'')==='20000'||preg_match('/^(?:brand|品牌)$/iu',$label))$brand=$value;
        elseif(preg_match('/^(?:material|fabric|capacity|size|材质|面料|容量|规格)$/iu',$label))$traits[$value]=true;
    }
    preg_match_all('/(?<!\d)(\d+(?:\.\d+)?)\s*(ml|l|cm|mm|inch(?:es)?|gb|tb|升)(?![a-z])/iu',$title,$measures,PREG_SET_ORDER);
    foreach($measures as $measure)$traits[mb_strtolower($measure[1].($measure[2]==='升'?'l':$measure[2]))]=true;
    preg_match_all('/\b(?:[a-z]{1,8}[-]?\d{2,6}[a-z0-9]{0,5}|(?:iphone|galaxy|ipad)\s*[a-z]?\d{1,2}(?:\s*(?:pro max|pro|plus|ultra|mini))?)\b/iu',$title,$modelMatches);
    $models=array_fill_keys(array_map(static fn($v)=>preg_replace('/[\s-]+/u','',mb_strtolower($v)), $modelMatches[0]),true);
    $audience='';
    if(in_array($type,['切尔西靴','马丁靴','雪地靴','短靴','靴子','拖鞋','运动鞋','晚礼服','连衣裙','西装套装','羽绒服','毛衣','外套'],true)&&!preg_match('/unisex|男女同款|男女通用/iu',$title)){
        $men=preg_match('/\b(?:men|mens|gentlemen)\b|男士|男款|男式|男靴|男鞋/iu',$title);
        $women=preg_match('/\b(?:women|womens|ladies)\b|女士|女款|女式|女靴|女鞋/iu',$title);
        if($men!==$women)$audience=$men?'men':'women';
    }
    return ['type'=>$type,'category'=>$category==='0'?'':$category,'leaf'=>$leaf,'title'=>$original?:$translated,'terms'=>tw_recommend_terms($title),'brand'=>$brand,'traits'=>$traits,'models'=>$models,'audience'=>$audience];
}

function tw_recommend_score(array $source,array $candidate): ?int {
    $sameCategory=$source['category']!==''&&$source['category']===$candidate['category'];
    if($source['category']!==''&&$candidate['category']!==''&&!$sameCategory)return null;
    $sameType=$source['type']!==''&&$source['type']===$candidate['type'];
    if($source['audience']!==''&&$candidate['audience']!==''&&$source['audience']!==$candidate['audience'])return null;
    $parents=['四六级听力耳机'=>'耳机','游戏耳机'=>'耳机','头戴式耳机'=>'耳机','入耳式耳机'=>'耳机','切尔西靴'=>'靴子','马丁靴'=>'靴子','雪地靴'=>'靴子','短靴'=>'靴子','晚礼服'=>'连衣裙','羽绒服'=>'外套'];
    if($source['type']!==''&&$candidate['type']!==''&&!$sameType&&($parents[$source['type']]??null)!==$candidate['type']&&($parents[$candidate['type']]??null)!==$source['type'])return null;
    $shared=count(array_intersect_key($source['terms'],$candidate['terms']));
    $base=min(count($source['terms']),count($candidate['terms']));
    $overlap=$base>0?$shared/$base:0;
    $modelMatch=(bool)array_intersect_key($source['models'],$candidate['models']);
    if(!$sameType&&!$modelMatch&&($shared<2||$overlap<($sameCategory?.17:.30)))return null;
    return ($sameType?80:0)+($sameCategory?25:0)+($modelMatch?32:0)
        +($source['brand']!==''&&$source['brand']===$candidate['brand']?12:0)
        +count(array_intersect_key($source['traits'],$candidate['traits']))*6
        +min(30,$shared*3)+(int)round($overlap*32);
}

function tw_catalog_recommend_query(array $product): string {
    $p=tw_recommend_profile($product);
    if($p['type']!==''&&$p['type']!==tw_recommend_type($p['leaf']))return $p['type'];
    return $p['leaf']?:mb_substr($p['title'],0,100);
}
