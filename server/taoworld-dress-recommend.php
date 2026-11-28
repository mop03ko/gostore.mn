<?php
declare(strict_types=1);

const TW_DRESS_RECOMMEND_TTL=900;
const TW_DRESS_BROAD_QUERY='女士晚礼服连衣裙';

function tw_dress_recommendable(array $profile): bool {return $profile['type']==='晚礼服';}
function tw_dress_is_product(string $title): bool {
    return !preg_match('/rental|for rent|sewing pattern|fabric by the yard|出租|租赁|服装纸样|面料小样/iu',$title);
}

function tw_dress_match(string $text,array $patterns): array {
    $result=[];
    foreach($patterns as $value=>$pattern)if(preg_match('~(?:'.$pattern.')~iu',$text))$result[$value]=true;
    return $result;
}

function tw_dress_colors(string $text): array {
    return tw_dress_match($text,[
        '香槟色'=>'香槟|champagne', '金色'=>'金色|\bgold(?:en)?\b', '黑色'=>'黑色|纯黑|\bblack\b',
        '白色'=>'白色|纯白|\bwhite\b', '米白色'=>'米白|象牙白|\bivory\b|\boff-white\b',
        '红色'=>'红色|正红|酒红|\bred\b|burgundy|wine red', '粉色'=>'粉色|粉红|\bpink\b|\bblush\b',
        '蓝色'=>'蓝色|藏蓝|宝蓝|\bblue\b|\bnavy\b', '绿色'=>'绿色|墨绿|\bgreen\b|emerald',
        '银色'=>'银色|\bsilver\b', '紫色'=>'紫色|\bpurple\b|\blilac\b|lavender',
    ]);
}

function tw_dress_label(mixed $value): string {return is_string($value)?supplier_text($value,300):'';}

// Size tokens are only parsed from a labelled size field of a sellable SKU, never from arbitrary title numbers.
function tw_dress_sizes(string $text): array {
    preg_match_all('/(?<![a-z\d])(?:[2-9]xl|x{2,8}l|xxs|xs|xl|s|m|l)(?![a-z\d])/iu',$text,$matches);
    $sizes=[];
    foreach($matches[0] as $raw){
        $size=strtoupper($raw);
        if(preg_match('/^(X{2,8})L$/D',$size,$x))$size=strlen($x[1]).'XL';
        $sizes[$size]=true;
    }
    if(preg_match('/^\s*(?:(EU|UK|US)\s*)?(\d{1,2})\s*$/i',$text,$numeric))$sizes[strtoupper($numeric[1]?:'NUM').$numeric[2]]=true;
    return $sizes;
}

function tw_dress_sku_facts(array $product,string $selected): array {
    $translated=[];
    foreach((array)($product['multi_language_info']['sku_properties']??[]) as $sku){
        if(is_array($sku))$translated[(string)($sku['sku_id']??'')]=$sku['properties']??[];
    }
    $options=[];$choice=[];
    foreach((array)($product['sku_list']??[]) as $sku){
        if(!is_array($sku)||(supplier_count($sku['quantity']??null)??0)<1)continue;
        $id=(string)($sku['sku_id']??'');
        $option=['colors'=>[],'sizes'=>[]];
        foreach(array_merge((array)($sku['properties']??[]),(array)($translated[$id]??[])) as $a){
            if(!is_array($a))continue;
            $name=tw_dress_label($a['prop_name']??null);
            $value=tw_dress_label($a['value_name']??null)?:tw_dress_label($a['value_desc']??null);
            if(preg_match('/color|colour|颜色|色分类/iu',$name))$option['colors']+=tw_dress_colors($value);
            elseif(preg_match('/size|尺码|尺寸/iu',$name))$option['sizes']+=tw_dress_sizes($value);
        }
        if($option['colors']||$option['sizes'])$options[]=$option;
        if($selected!==''&&$selected===$id)$choice=$option;
    }
    return [$options,$choice];
}

function tw_dress_facts(array $product,string $selected=''): array {
    $title=tw_dress_label($product['title']??null).' '.tw_dress_label($product['multi_language_info']['title']??null);
    $details=$title;$declaredCut='';$declaredLength='';
    foreach(array_merge((array)($product['properties']??[]),(array)($product['multi_language_info']['properties']??[])) as $a){
        if(!is_array($a))continue;
        $label=tw_dress_label($a['prop_name']??null);$value=tw_dress_label($a['value_name']??null);
        if(preg_match('/silhouette|skirt (?:shape|type)|裙型|裙摆|廓形/iu',$label))$declaredCut.=' '.$value;
        if(preg_match('/(?:dress|skirt) length|裙长/iu',$label))$declaredLength.=' '.$value;
        if(preg_match('/style|fit|silhouette|(?:dress|skirt) length|sleeve|fabric|版型|款式|裙长|袖长|面料/iu',$label))$details.=' '.$value;
    }
    $cutPatterns=['鱼尾'=>'鱼尾|mermaid|fish[ -]?tail','A字'=>'A[字型]|\ba[ -]line\b','修身'=>'修身|包臀|bodycon|sheath|slim[ -]fit','蓬蓬'=>'蓬蓬裙|公主裙|ball[ -]?gown|full skirt','直筒'=>'直筒|straight[ -]cut'];
    $lengthPatterns=['长款'=>'(?<!中)(?:长款|长裙)|拖地|拖尾|及地|\bmaxi\b|floor[ -]length|long (?:(?:evening|formal|prom) )?(?:dress|skirt|gown)|to the ground','中长款'=>'中长裙|中长款|及膝|\bmidi\b|(?:knee|tea)[ -]length','短款'=>'短裙|短款|\bmini\b|short (?:(?:evening|formal|prom) )?(?:dress|skirt|gown)|above the knee'];
    $cuts=tw_dress_match($declaredCut,$cutPatterns)?:tw_dress_match($details,$cutPatterns);
    // Slim fit can describe the bodice even when the skirt has a specific silhouette.
    if(count($cuts)>1)unset($cuts['修身']);
    [$options,$choice]=tw_dress_sku_facts($product,$selected);
    $colors=[];$sizes=[];
    foreach($options as $option){$colors+=$option['colors'];$sizes+=$option['sizes'];}
    $primary=($choice['colors']??[])?:tw_dress_colors($title);
    return [
        'colors'=>$primary?:$colors,'available_colors'=>$colors,'sizes'=>($choice['sizes']??[])?:$sizes,
        'cuts'=>$cuts,
        'lengths'=>tw_dress_match($declaredLength,$lengthPatterns)?:tw_dress_match($details,$lengthPatterns),
        'sleeves'=>tw_dress_match($details,['long'=>'长袖|long[ -]sleeves?','short'=>'短袖|short[ -]sleeves?','none'=>'无袖|吊带|sleeveless|spaghetti straps?|strapless']),
        'fabrics'=>tw_dress_match($details,['satin'=>'缎面|缎布|\bsatin\b','lace'=>'蕾丝|\blace\b','velvet'=>'丝绒|天鹅绒|\bvelvet\b','sequin'=>'亮片|\bsequins?\b','chiffon'=>'雪纺|\bchiffon\b']),
        'options'=>$options,'selected'=>!empty($choice['colors'])&&!empty($choice['sizes']),
    ];
}

function tw_dress_similarity(array $source,array $candidate): int {
    $score=0;
    foreach(['lengths'=>[30,20],'sizes'=>[22,8],'sleeves'=>[8,4],'fabrics'=>[7,0]] as $name=>[$gain,$loss]){
        if($source[$name]&&$candidate[$name])$score+=array_intersect_key($source[$name],$candidate[$name])?$gain:-$loss;
    }
    if($source['colors']){
        if(array_intersect_key($source['colors'],$candidate['colors']))$score+=32;
        elseif(array_intersect_key($source['colors'],$candidate['available_colors']))$score+=16;
        elseif($candidate['colors'])$score-=12;
    }
    return $score;
}

function tw_dress_sku_matches(array $source,array $candidate): bool {
    if(!$source['selected'])return false;
    foreach($candidate['options'] as $option){
        if(array_intersect_key($source['colors'],$option['colors'])&&array_intersect_key($source['sizes'],$option['sizes']))return true;
    }
    return false;
}

function tw_dress_search_plan(array $facts): array {
    $color=array_key_first($facts['colors'])??'';
    $cut=array_key_first($facts['cuts'])??'';
    $length=count($facts['lengths'])===1?array_key_first($facts['lengths']):'';
    $precise=$color.$cut.$length.'晚礼服';
    $style=$cut.$length.'晚礼服';
    $main=$cut===''?TW_DRESS_BROAD_QUERY:$cut.'晚礼服';
    $plan=[];
    foreach(array_unique([$precise,$style,$main]) as $keyword){
        if($keyword!=='晚礼服')$plan[]=[$keyword,1];
    }
    for($page=2;count($plan)<4;$page++)$plan[]=[$main,$page];
    return $plan;
}

function tw_dress_recommend_dir(): string {return tw_catalog_dir().'/dress-related';}

function tw_dress_recommend_prune(): void {
    foreach(glob(tw_dress_recommend_dir().'/*.json')?:[] as $file)if(filemtime($file)<time()-86400)@unlink($file);
}

function tw_dress_rank_rows(array $rows,array $target,array $profile,array &$seen,int $fetched): array {
    $ranked=[];
    foreach($rows as $row){
        if(!is_array($row))continue;
        $id='tb-'.($row['item_id']??'');
        if(isset($seen[$id])||!preg_match('/^tb-\d{5,20}$/D',$id))continue;
        $facts=array_replace($row,tw_pool_cached_detail($id)??[]);
        $related=tw_recommend_profile($facts);
        $titles=$related['title'].' '.tw_dress_label($facts['multi_language_info']['title']??null);
        if(!tw_dress_recommendable($related)||!tw_dress_is_product($titles))continue;
        // Evening dresses are filed under both occasion wear and women's dresses.
        $base=tw_recommend_score($profile,array_replace($related,['category'=>'']));
        if($base===null)continue;
        $card=tw_pool_cards([$row],$fetched)[0]??null;
        if($card===null)continue;
        $seen[$id]=true;
        $candidate=tw_dress_facts($facts);
        $cutRank=!$target['cuts']||!$candidate['cuts']?1:(array_intersect_key($target['cuts'],$candidate['cuts'])?2:0);
        $ranked[]=['card'=>$card,'cut'=>$cutRank,'sku'=>(int)tw_dress_sku_matches($target,$candidate),'score'=>$base+tw_dress_similarity($target,$candidate)];
    }
    return $ranked;
}

// Rank a small, shared search sample once. The resulting list remains stable across pages.
function tw_dress_recommend(string $id,int $limit,int $page,array $product,array $profile,string $sku): array {
    $target=tw_dress_facts($product,$sku);
    $targetKey=array_intersect_key($target,array_flip(['colors','cuts','lengths','sizes','sleeves','fabrics','selected']));
    $dir=tw_dress_recommend_dir();
    if(!is_dir($dir)&&!@mkdir($dir,0700,true)&&!is_dir($dir))throw new RuntimeException('Dress recommendations cache unavailable');
    $key=hash('sha256',json_encode([$id,$profile,$targetKey,PRODUCT_POLICY_VERSION,'same-cut-first-v1'],JSON_THROW_ON_ERROR));
    $path=$dir.'/'.$key.'.json';
    $record=supplier_snapshot_read($path);
    if(!tw_catalog_fresh($record,TW_DRESS_RECOMMEND_TTL)){
        $seen=[$id=>true];$lastError=null;$successful=0;
        $ranked=tw_dress_rank_rows(tw_pool_dress_rows($id,$target),$target,$profile,$seen,time());
        $poolReady=$target['cuts']?count(array_filter($ranked,static fn($p)=>$p['cut']===2))>=36:count($ranked)>=40;
        $plan=$poolReady?[]:tw_dress_search_plan($target);
        foreach($plan as $index=>[$keyword,$number]){
            // Keep focused searches within the existing quota. Use the final slot for a broad fallback when options are scarce.
            if($target['cuts']&&$index===count($plan)-1&&count($ranked)<12){$keyword=TW_DRESS_BROAD_QUERY;$number=1;}
            try{
                $source=tw_catalog_cached('/traffic/item/search',['keyword'=>$keyword,'language'=>'en','page_no'=>(string)$number,'page_size'=>'20'],false,null,true);
                $results=$source['data']['data']??null;
                if(!is_array($results))fail('TaoWorld хайлтын хариу дутуу.',502);
                $successful++;
                array_push($ranked,...tw_dress_rank_rows($results,$target,$profile,$seen,$source['time']));
            }catch(ApiError $error){$lastError=$error;}
        }
        if(!$ranked&&!$successful&&$lastError)throw $lastError;
        usort($ranked,static fn($a,$b)=>[$b['cut'],$b['sku'],$b['score']]<=>[$a['cut'],$a['sku'],$a['score']]);
        $record=['time'=>time(),'data'=>['products'=>array_column($ranked,'card')]];
        supplier_snapshot_write($path,$record);
    }
    $ranked=$record['data']['products'];$pages=max(1,(int)ceil(count($ranked)/$limit));
    $cards=array_slice($ranked,($page-1)*$limit,$limit);
    if($page===1){
        require_once __DIR__.'/catalog-card-prices.php';
        catalog_queue_card_prices(array_slice($cards,0,6));
    }
    return tw_catalog_response(['products'=>$cards,'page'=>$page,'total'=>count($ranked),'pages'=>$pages,'more'=>$page<$pages,'scope'=>'dress_similarity'],$record['time'],TW_DRESS_RECOMMEND_TTL);
}
