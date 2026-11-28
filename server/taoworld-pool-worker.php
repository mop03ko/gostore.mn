<?php
declare(strict_types=1);

// The catalog-worker lock is held by the caller. Readers see only atomically published pools.
function tw_pool_warm(int $pageBudget = 12, float $seconds = 24): array {
    if (!tw_catalog_warming()) throw new LogicException('Catalog pools require the background budget');
    $started = microtime(true);
    $deadline = $started + $seconds;
    $statePath = tw_pool_directory().'/progress.json';
    $state = supplier_snapshot_read($statePath)??['groups'=>[],'cursor'=>0,'steps'=>0];
    $definitions = tw_pool_definitions();
    $keys = array_keys($definitions);
    $state['groups'] = array_intersect_key($state['groups'],$definitions);
    $state['cursor'] %= count($keys);
    $before = supplier_budget_status();
    supplier_budget_schema();
    $used = db()->prepare("SELECT hits FROM supplier_budget_daily WHERE day=? AND kind='bg:pool'");
    $used->execute([$before['date']]);
    $usedToday = (int)$used->fetchColumn();
    $used->closeCursor();
    $remaining = max(0,min($before['background_limit']-$before['background_used'],
        (int)floor($before['background_limit']*.65)-$usedToday,$before['browse_limit']-$before['used']));
    $pageBudget = min($pageBudget,$remaining);
    $attempted = $errors = $checked = 0;
    $status = $pageBudget === 0 ? 'budget' : 'idle';
    while ($attempted<$pageBudget && $checked<count($keys) && microtime(true)<$deadline) {
        $group = $keys[$state['cursor']];
        $meta = $state['groups'][$group]??[];
        if (($meta['next_run']??0)>time()) {
            $state['steps'] = 0;
            $state['cursor'] = ($state['cursor']+1)%count($keys);
            $checked++;
            continue;
        }
        $attempted++;
        try {
            $progress = tw_pool_collect_page($group,$definitions[$group]);
            $state['groups'][$group] = $progress;
            $status = 'running';
            $advance = (++$state['steps']>=5 || $progress['done']);
        } catch (ApiError $error) {
            if ($error->getCode()===429) {$status = 'budget'; break;}
            $state['groups'][$group] = array_replace($meta,['next_run'=>time()+3600,'error'=>true]);
            $advance = true;
            $errors++;
        }
        if ($advance) {
            $state['steps'] = 0;
            $state['cursor'] = ($state['cursor']+1)%count($keys);
            $checked++;
        }
        if ($errors>=3) {$status = 'deferred'; break;}
    }
    $state['mixed'] = tw_pool_mix($definitions,(int)($state['mixed']??0));
    $summary = tw_pool_summary($state,$definitions);
    $used->execute([$before['date']]);
    $summary += ['status'=>$status,'page_attempts'=>$attempted,'errors'=>$errors,'api_calls'=>(int)$used->fetchColumn()-$usedToday];
    $state['summary'] = $summary;
    supplier_snapshot_write($statePath,$state);
    return $summary;
}

function tw_pool_collect_page(string $group, array $definition): array {
    $path = tw_pool_path($group);
    $buildPath = tw_pool_path($group,'.build');
    $published = supplier_snapshot_read($path);
    $build = supplier_snapshot_read($buildPath)??['time'=>time(),'next_page'=>1,'last_page'=>null,'data'=>[]];
    $next = $build['next_page'];
    $query = ['keyword'=>$definition['keyword'],'language'=>'en','page_no'=>(string)$next,'page_size'=>'20'];
    $source = tw_catalog_cached('/traffic/item/search',$query);
    $rows = $source['data']['data']??null;
    if (!is_array($rows)) fail('TaoWorld хайлтын хариу дутуу.',502);
    $signature = hash('sha256',json_encode(array_column(array_filter($rows,'is_array'),'item_id'),JSON_THROW_ON_ERROR));
    $repeated = $signature === $build['last_page'];
    foreach ($rows as $row) {
        if (count($build['data'])>=TW_POOL_TARGET) break;
        if (!is_array($row) || !tw_pool_eligible($row,$definition)) continue;
        $id = $row['item_id'];
        $card = array_intersect_key($row,array_flip(['item_id','mi_id','title','main_image_url','shopDsr','shippingOrigin','deliveryTimes','shop_name','price','category_id','category_name','category_path','properties']));
        $card['multi_language_info'] = array_intersect_key((array)($row['multi_language_info']??[]),['title'=>true,'properties'=>true]);
        $build['data'][$id] ??= $card+['_pool_fetched_at'=>$source['time']];
    }
    $count = count($build['data']);
    $done = $count>=TW_POOL_TARGET || count($rows)<20 || $next>=TW_POOL_SCAN_PAGES || $repeated;
    $buildingCount = intdiv($count,TW_POOL_BLOCK)*TW_POOL_BLOCK;
    $sameCycle = ($published['cycle']??null)===$build['time'];
    // While refreshing, keep the previous generation available until the new scan has completed.
    if (($done && ($count>=TW_POOL_MIN_READY || !$published)) || (($sameCycle || !$published) && $buildingCount>count($published['data']??[]))) {
        supplier_snapshot_write($path,['time'=>time(),'cycle'=>$build['time'],'complete'=>$done,'data'=>array_slice(array_values($build['data']),0,$done?$count:$buildingCount)]);
    }
    if ($done) {
        if (is_file($buildPath)) unlink($buildPath);
    } else {
        $build['next_page'] = $next+1;
        $build['last_page'] = $signature;
        supplier_snapshot_write($buildPath,$build);
    }
    $active = tw_pool_read($group);
    return ['ready'=>count($active['data']??[]),'collected'=>$count,'pages'=>$next,'done'=>$done,
        'next_run'=>$done?time()+($count>=TW_POOL_TARGET?TW_POOL_REFRESH:14*86400):0];
}

function tw_pool_mix(array $definitions, int $previous): int {
    if (time()-$previous<6*3600) return $previous;
    $lanes = [];
    foreach ($definitions as $group=>$definition) {
        if ($definition['kind']!=='category' || ($record = tw_pool_read($group))===null) continue;
        $lanes[] = array_slice(tw_pool_order($record['data'],$group,null,$record['complete']??false),0,100);
    }
    if (count($lanes)<3) return $previous;
    $mixed = [];
    for ($i=0;$i<100 && count($mixed)<TW_POOL_TARGET;$i++) foreach ($lanes as $lane) {
        if (!isset($lane[$i])) continue;
        $row = $lane[$i];
        $mixed[$row['item_id']] ??= $row;
        if (count($mixed)>=TW_POOL_TARGET) break;
    }
    if (count($mixed)<TW_POOL_MIN_READY) return $previous;
    $now = time();
    supplier_snapshot_write(tw_pool_path('__all__'),['time'=>$now,'complete'=>true,'data'=>array_values($mixed)]);
    return $now;
}

function tw_pool_summary(array $state, array $definitions): array {
    $counts = [];
    foreach ($definitions as $key=>$definition) {
        $kind = $definition['kind'];
        $counts[$kind] ??= ['groups'=>0,'ready'=>0,'at_target'=>0,'entries'=>0];
        $ready = (int)($state['groups'][$key]['ready']??0);
        $counts[$kind]['groups']++;
        $counts[$kind]['ready'] += (int)($ready>=TW_POOL_MIN_READY);
        $counts[$kind]['at_target'] += (int)($ready>=TW_POOL_TARGET);
        $counts[$kind]['entries'] += $ready;
    }
    $evening = $state['groups']['晚礼服']??[];
    return ['target'=>TW_POOL_TARGET,'groups'=>$counts,'mixed'=>count(tw_pool_read('__all__')['data']??[]),
        'evening_dresses'=>['ready'=>$evening['ready']??0,'collected'=>$evening['collected']??0,'pages'=>$evening['pages']??0]];
}
