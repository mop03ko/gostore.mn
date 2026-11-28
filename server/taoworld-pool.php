<?php
declare(strict_types=1);

const TW_POOL_TARGET = 1000;
const TW_POOL_SCAN_PAGES = 85;
const TW_POOL_BLOCK = 100;
const TW_POOL_MIN_READY = 24;
const TW_POOL_REFRESH = 21 * 86400;
const TW_POOL_MAX_AGE = 45 * 86400;

function tw_pool_definitions(): array {
    static $groups = null;
    if ($groups !== null) return $groups;
    $categories = json_decode((string)file_get_contents(__DIR__.'/catalog-pool-categories.json'), true, 512, JSON_THROW_ON_ERROR);
    $groups = [];
    foreach ($categories as [$main]) $groups[$main] = ['keyword'=>tw_catalog_keyword($main), 'kind'=>'category'];
    foreach (array_keys(tw_recommend_types()) as $type) {
        $groups[$type] = ['keyword'=>$type === '晚礼服' ? '女士晚礼服连衣裙' : $type, 'kind'=>'type', 'type'=>$type];
    }
    foreach ([
        'colors'=>['黑色','白色','米白色','红色','粉色','蓝色','绿色','紫色','香槟色','金色','银色'],
        'cuts'=>['鱼尾','A字','修身','蓬蓬','直筒'],
        'lengths'=>['长款','中长款','短款'],
        'sizes'=>['XS','S','M','L','XL','2XL','3XL','4XL'],
    ] as $field=>$values) foreach ($values as $value) {
        $keyword = $field === 'sizes' ? '女士晚礼服连衣裙 '.$value.'码' : $value.'晚礼服';
        $groups[tw_pool_dress_group($field, $value)] = ['keyword'=>$keyword, 'kind'=>'facet', 'type'=>'晚礼服', 'field'=>$field, 'value'=>$value];
    }
    foreach ([['空气炸锅','4l','4升'],['空气炸锅','5l','5升'],['空气炸锅','6l','6升'],['空气炸锅','8l','8升'],
        ['手机','128gb','128GB'],['手机','256gb','256GB'],['手机','512gb','512GB']] as [$type,$trait,$label]) {
        $groups['trait:'.$type.':'.$trait] = ['keyword'=>$type.' '.$label, 'kind'=>'facet', 'type'=>$type, 'field'=>'traits', 'value'=>$trait];
    }
    foreach ($categories as $category) foreach (array_slice($category,1) as $child) {
        $groups[$child] ??= ['keyword'=>tw_catalog_keyword($child), 'kind'=>'subcategory'];
    }
    // Prioritize common departments and evening wear on the first pass. Later passes visit every group.
    return $groups = array_intersect_key($groups, array_fill_keys(['晚礼服'],true)) + $groups;
}

function tw_pool_dress_group(string $field, string $value): string {return 'dress:'.$field.':'.$value;}

function tw_pool_group_for_query(string $query): string {
    $query = mb_strtolower($query);
    if (in_array($query,['evening dress','evening dresses','formal dress','formal dresses','гоёлын даашинз'],true)) return '晚礼服';
    $groups = tw_pool_definitions();
    if (isset($groups[$query])) return $query;
    foreach ($groups as $key=>$group) if (mb_strtolower($group['keyword'])===$query) return $key;
    return $query;
}

function tw_pool_directory(): string {
    $dir = tw_catalog_dir().'/sample-pools-v1';
    if (!is_dir($dir) && !@mkdir($dir,0700,true) && !is_dir($dir)) throw new RuntimeException('Catalog pool directory unavailable');
    return $dir;
}

function tw_pool_path(string $group, string $suffix = ''): string {
    return tw_pool_directory().'/'.hash('sha256',$group).$suffix.'.json';
}

function tw_pool_cached_detail(string $id, int $maxAge = TW_CATALOG_DETAIL_DISPLAY_MAX): ?array {
    $key = supplier_cache_key('/traffic/item/get',['id'=>$id,'language'=>'en']);
    $c = supplier_snapshot_read(tw_catalog_dir().'/'.$key.'.json');
    return tw_catalog_fresh($c,$maxAge) && 'tb-'.($c['data']['item_id']??'') === $id ? $c['data'] : null;
}

function tw_pool_eligible(array $row, array $group): bool {
    $id = 'tb-'.($row['item_id']??'');
    $title = tw_dress_label($row['title']??null).' '.tw_dress_label($row['multi_language_info']['title']??null);
    if (!preg_match('/^tb-\d{5,20}$/D',$id) || empty($row['mi_id']) || tw_catalog_price($row,false) === null
        || supplier_image((string)($row['main_image_url']??'')) === ''
        || product_policy_blocked(['id'=>$id,'name'=>$title,'category_path'=>$row['category_path']??'','shop_name'=>$row['shop_name']??''])) return false;
    if (!isset($group['type'])) return true;
    $profile = tw_recommend_profile($row);
    if ($profile['type'] !== $group['type']) return false;
    if ($group['type'] === '晚礼服' && !tw_dress_is_product($title)) return false;
    $field = $group['field']??null;
    if ($field === null) return true;
    if ($field === 'traits') return isset($profile['traits'][$group['value']]);
    if ($field === 'sizes') $row = array_replace($row,tw_pool_cached_detail($id,TW_POOL_REFRESH)??[]);
    $facts = tw_dress_facts($row);
    return isset($facts[$field][$group['value']]) || ($field === 'colors' && isset($facts['available_colors'][$group['value']]));
}

function tw_pool_read(string $group): ?array {
    $record = supplier_snapshot_read(tw_pool_path($group));
    return tw_catalog_fresh($record,TW_POOL_MAX_AGE) && count($record['data']) >= TW_POOL_MIN_READY ? $record : null;
}

// First builds append stable blocks. Completed pools can draw the first page from the full stock.
function tw_pool_order(array $rows, string $group, ?int $now = null, bool $complete = false): array {
    $seed = gmdate('Y-m-d',($now??time())+8*3600).':'.$group.':';
    $ordered = [];
    foreach (array_chunk($rows,$complete?max(1,count($rows)):TW_POOL_BLOCK) as $block) {
        $random = [];
        foreach ($block as $row) $random[$row['item_id']] = hash('sha256',$seed.$row['item_id']);
        usort($block,static fn($a,$b)=>$random[$a['item_id']] <=> $random[$b['item_id']]);
        array_push($ordered,...$block);
    }
    return $ordered;
}

function tw_pool_cards(array $rows, int $fetched): array {
    return array_values(array_filter(tw_catalog_cards($rows,$fetched),static fn($p)=>$p['sellable'] && ($p['mnt']??$p['approx_mnt']??0)>0));
}

function tw_pool_search(string $group, int $page, int $limit): ?array {
    if ($group !== '__all__' && !isset(tw_pool_definitions()[$group])) return null;
    $record = tw_pool_read($group);
    if ($record === null) return null;
    $rows = tw_pool_order($record['data'],$group,null,$record['complete']??false);
    $count = count($rows);
    return tw_catalog_response([
        'products'=>tw_pool_cards(array_slice($rows,($page-1)*$limit,$limit),$record['time']),
        'page'=>$page,'total'=>$count,'pages'=>(int)ceil($count/$limit),'more'=>$page*$limit<$count&&$page<100,
        'partial'=>false,'scope'=>'catalog_pool','pool_target'=>TW_POOL_TARGET,
        'cache_ttl'=>60,'cache_expires'=>time()+60,
    ],$record['time'],60);
}

function tw_pool_related(string $id, array $profile, int $page, int $limit): ?array {
    $type = $profile['type'];
    $group = $type ?: tw_pool_group_for_query($profile['leaf']);
    if (!isset(tw_pool_definitions()[$group]) || ($record = tw_pool_read($group)) === null) return null;
    $matches = [];
    foreach (tw_pool_order($record['data'],$group.':'.$id,null,$record['complete']??false) as $row) {
        if ('tb-'.$row['item_id'] === $id) continue;
        $candidate = tw_recommend_profile($row);
        $score = tw_recommend_score($profile,$candidate);
        if ($score !== null) $matches[] = ['score'=>$score,'row'=>$row];
    }
    if (count($matches)<$limit) return null;
    usort($matches,static fn($a,$b)=>$b['score']<=>$a['score']);
    $total = count($matches);
    return tw_catalog_response([
        'products'=>tw_pool_cards(array_column(array_slice($matches,($page-1)*$limit,$limit),'row'),$record['time']),
        'page'=>$page,'total'=>$total,'pages'=>(int)ceil($total/$limit),'more'=>$page*$limit<$total&&$page<100,
        'scope'=>'catalog_pool','cache_ttl'=>60,'cache_expires'=>time()+60,
    ],$record['time'],60);
}

function tw_pool_dress_rows(string $id, array $facts): array {
    $groups = [];
    foreach (['colors','cuts','lengths','sizes'] as $field) foreach (array_slice(array_keys($facts[$field]),0,1) as $value) {
        $groups[tw_pool_dress_group($field,(string)$value)] = $field==='cuts'?100:35;
    }
    $groups['晚礼服'] = 180;
    $rows = [];
    foreach ($groups as $group=>$limit) {
        if (!isset(tw_pool_definitions()[$group]) || ($record = tw_pool_read($group)) === null) continue;
        foreach (array_slice(tw_pool_order($record['data'],$group.':'.$id,null,$record['complete']??false),0,$limit) as $row) {
            $candidate = 'tb-'.$row['item_id'];
            if ($candidate !== $id) $rows[$candidate] ??= $row;
        }
    }
    return $rows;
}
