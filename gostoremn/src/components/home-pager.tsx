import { useCompactAndroid } from "@/hooks/use-compact-android";
import { useCallback, useEffect, useMemo, useRef, useState, type ComponentProps, type ComponentRef } from "react";
import { Animated, AppState, FlatList, Platform, Pressable, ScrollView, Text, View, useWindowDimensions, type NativeScrollEvent, type NativeSyntheticEvent } from "react-native";
import { router, useFocusEffect } from "expo-router";
import { CarouselTouch, HomeCategories, HomeCategoryPhotos, HomeDealHighlights, HomeSubcategories, homeCategories, homeDealGroups } from "./home-deals";
import { HomeNewYear, homeNewYearActive } from "./home-new-year";
import { HomeHolidayOutfits } from "./home-holiday-outfits";
import { DiscoveryCard } from "./discovery";
import { Busy, Button, Copy, ErrorBox } from "./ui";
import { catalog } from "@/lib/api";
import { usePalette } from "@/lib/palette";
import { productSavings } from "@/lib/product-offers";
import { createHomeVisit, type HomeVisit } from "@/lib/home-feed";
import type { HomeHistory } from "@/lib/home-feed-core";
import { useStore } from "@/lib/store";
import type { Product } from "@/lib/types";

type Snapshot = { products: Product[]; page: number; more: boolean; fetched: number; offset: number; stale?: boolean };
type Results = { products: Product[]; more: boolean; revalidate?: boolean; stale?: boolean };
const empty: Snapshot = { products: [], page: 0, more: false, fetched: 0, offset: 0 };

function mergeProducts(previous: Product[], incoming: Product[]): Product[] {
  const byId = new Map(previous.map(product => [product.id, product]));
  const received = new Set<string>();
  for (const product of incoming) {
    if (received.has(product.id)) continue;
    received.add(product.id);
    // Updating a Map entry retains its position and uses the latest page's product data.
    byId.set(product.id, product);
  }
  return [...byId.values()];
}

const itemVisibility = { itemVisiblePercentThreshold:50, minimumViewTime:800 };
type OnViewableProducts = NonNullable<ComponentProps<typeof FlatList<Product>>["onViewableItemsChanged"]>;

function CatalogPlaceholder({columns,gap,compact}: {columns:number;gap:number;compact:boolean}) {
  const c=usePalette();
  return <View testID="catalog-placeholder" accessible accessibilityLabel="Бараа ачаалж байна" accessibilityState={{busy:true}} style={{flexDirection:"row",gap}}>
    {Array.from({length:columns},(_,index)=><View key={index} style={{flex:1,overflow:"hidden",borderRadius:12,backgroundColor:c.surface}}>
      <View style={{aspectRatio:1,backgroundColor:c.subtle}} />
      <View style={{height:compact?67:80,padding:compact?6:8,gap:9}}>
        <View style={{height:12,width:"82%",borderRadius:6,backgroundColor:c.subtle}} />
        <View style={{height:10,width:"56%",borderRadius:6,backgroundColor:c.subtle}} />
      </View>
    </View>)}
  </View>;
}

function CategoryFeed({ index, active, focused, visit, initial, onSave, onSelect }: { index: number; active: boolean; focused: boolean; visit: HomeVisit; initial: Snapshot; onSave: (index: number, data: Snapshot) => void; onSelect: (index: number) => void }) {
  const c = usePalette(), { width } = useWindowDimensions(), columns = width >= 800 ? 4 : 2;
  const compact = useCompactAndroid();
  const [data, setData] = useState(initial), [page, setPage] = useState(Math.max(1, initial.page));
  const [busy, setBusy] = useState(false), [error, setError] = useState(""), [retry, setRetry] = useState(0), [tick, setTick] = useState(0);
  const list = useRef<FlatList<Product>>(null), lock = useRef(false), offset = useRef(initial.offset);
  const [restoreOffset] = useState(initial.offset);
  const padding = compact ? 6 : 8;
  const bannerHeight = useRef(144);
  const [bannerInView, setBannerInView] = useState(initial.offset < 144 + padding);
  const [highlightsVisible, setHighlightsVisible] = useState(false);
  const highlightsLayout = useRef({ top:0,height:0,viewport:0 });
  const canTrack = useRef(false);
  const [recent, setRecent] = useState<HomeHistory["opened"]>({});
  const [sync, setSync] = useState(false), [syncBusy,setSyncBusy]=useState(false), [syncError,setSyncError]=useState("");
  useEffect(() => { canTrack.current = active && focused; }, [active,focused]);
  useEffect(() => {
    if (index || !focused) return;
    let subscribed = true;
    void visit.history.load().then(() => { if (subscribed) {setRecent(visit.history.current().opened);setSync(visit.history.syncEnabled());} });
    return () => { subscribed = false; };
  }, [focused,index,visit]);
  const see = useCallback((products: Product[]) => { if (canTrack.current) visit.see(products); }, [visit]);
  const onVisible = useCallback<OnViewableProducts>(({viewableItems}) => see(viewableItems.map(item => item.item)),[see]);
  const open = useCallback((product: Pick<Product,"id"|"name">) => {
    visit.history.mark([product],true);
    setRecent(visit.history.current().opened);
    void visit.history.flush();
  }, [visit]);
  const changeSync = async () => {
    if (syncBusy) return;
    setSyncBusy(true);setSyncError("");
    try {await visit.history.setSync(!sync);setSync(visit.history.syncEnabled());setRecent(visit.history.current().opened);}
    catch {setSyncError("Тохиргоог хадгалж чадсангүй.");}
    finally {setSyncBusy(false);}
  };
  const updateHighlights = () => {
    const {top,height,viewport} = highlightsLayout.current, y = offset.current;
    if (index === 0) setHighlightsVisible(height > 0 && Math.min(top+height,y+viewport)-Math.max(top,y) >= height/2);
  };
  const updateBannerVisibility = (scrollY: number) => {
    if (index === 0) setBannerInView(scrollY < bannerHeight.current + padding);
  };
  const restored = useRef(initial.offset === 0), snapshotRef = useRef(initial);
  const scrollTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const handledRetry = useRef(0);
  useEffect(() => () => clearTimeout(scrollTimer.current), []);
  useEffect(() => {
    if (!active) return;
    const resume = AppState.addEventListener("change", state => { if (state === "active") setTick(x => x + 1); });
    const expiry = Math.min(...data.products.map(p => p.card_discount?.expires || 0).filter(t => t * 1000 > Date.now()));
    const timer = Number.isFinite(expiry) ? setTimeout(() => setTick(x => x + 1), Math.min(2147483647, Math.max(20, expiry * 1000 - Date.now() + 20))) : undefined;
    return () => { clearTimeout(timer); resume.remove(); };
  }, [active, data.products, tick]);
  useEffect(() => {
    if (!active || (data.page === page && Date.now() - data.fetched < 300000 && retry === handledRetry.current)) return;
    handledRetry.current = retry;
    const controller = new AbortController();
    // This effect owns a cancellable request for this page only.
    setBusy(true); setError(""); lock.current = true;
    const params = { q: homeCategories[index].query, page, limit: 12, sort: "default" };
    const display = (result: Results) => {
      const stale = !!(result.stale || result.revalidate);
      const products = mergeProducts(page === 1 ? [] : data.products, result.products);
      const next = { products, page, more: result.more, fetched: stale ? 0 : Date.now(), offset: offset.current, stale };
      snapshotRef.current = next; setData(next); onSave(index, next);
    };
    void (async () => {
      try {
        const result = index ? await catalog<Results>("supplier-search", params, controller.signal) : await visit.page(page,controller.signal);
        if (controller.signal.aborted) return;
        if (index && result.revalidate) {
          if (page === 1) display(result);
          try {
            const fresh = await catalog<Results>("supplier-search", { ...params, refresh: 1 }, controller.signal);
            if (!controller.signal.aborted) display(fresh);
          } catch {
            if (!controller.signal.aborted) setError(page === 1 ? "Хадгалсан барааг харуулж байна. Шинэчилж чадсангүй." : "Дараагийн барааг ачаалж чадсангүй.");
          }
        } else display(result);
      } catch (e) { if (!controller.signal.aborted) setError((e as Error).message); }
      finally { if (!controller.signal.aborted) { setBusy(false); lock.current = false; } }
    })();
    return () => { controller.abort(); lock.current = false; };
    // data is the snapshot captured when this request starts, not a trigger for a second request.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, index, page, retry, onSave, visit]);
  // Only the dedicated deals tab excludes full-price products.
  const products = useMemo(() => {
    // Re-evaluate verified discounts when their expiry timer or app foreground changes.
    void tick;
    return index === 0 ? data.products.filter(p => productSavings(p, p.mnt || p.approx_mnt).sale) : data.products;
  }, [index,data.products,tick]);
  const featuredGroups = useMemo(() => index === 0 ? homeDealGroups(products.slice(0,24)) : [],[index,products]);
  const featuredIds = new Set(featuredGroups.flat().map(p => p.id));
  const gridProducts = featuredIds.size ? products.filter(p => !featuredIds.has(p.id)) : products;
  const hasNewYearDeals = index === 0 && products.some(p => p.new_year_deal);
  const initialLoading = !error && data.page === 0;
  const pagingFailed = page > 1 && products.length > 0;
  const retryPage = () => setRetry(x => x + 1);
  const nextPage = () => { if (active && !busy && !lock.current && data.more && !error) { lock.current = true; setPage(x => x + 1); } };
  const saveScroll = () => onSave(index, { ...snapshotRef.current, offset: offset.current });
  return <FlatList ref={list} testID={`home-feed-${index}`} key={columns} numColumns={columns} data={gridProducts} keyExtractor={p => p.id}
    nestedScrollEnabled directionalLockEnabled keyboardShouldPersistTaps="handled" initialNumToRender={6} windowSize={5}
    viewabilityConfig={itemVisibility} onViewableItemsChanged={onVisible}
    onLayout={event => { highlightsLayout.current.viewport = event.nativeEvent.layout.height; updateHighlights(); }}
    contentOffset={{ x: 0, y: restoreOffset }}
    onContentSizeChange={(_, height) => { if (!restored.current && height > restoreOffset) { restored.current = true; list.current?.scrollToOffset({ offset: restoreOffset, animated: false }); } }}
    onScroll={e => {
      if (!restored.current) return;
      offset.current = e.nativeEvent.contentOffset.y;
      updateBannerVisibility(offset.current);
      updateHighlights();
      clearTimeout(scrollTimer.current);
      scrollTimer.current = setTimeout(saveScroll, 150);
    }} scrollEventThrottle={100}
    onScrollEndDrag={saveScroll} onMomentumScrollEnd={saveScroll}
    contentContainerStyle={{ padding, paddingBottom: 24, gap: compact ? 6 : 8 }} columnWrapperStyle={{ gap: compact ? 6 : 8 }}
    onEndReached={() => { if (products.length) nextPage(); }} onEndReachedThreshold={0.4}
    ListHeaderComponent={<View style={{ gap: compact ? 8 : 12, marginBottom: compact ? 4 : 8 }}>
      {index === 0 && <><HomeNewYear onDeals={hasNewYearDeals ? () => list.current?.scrollToOffset({ offset: bannerHeight.current + padding, animated: false }) : undefined} visiblePage={active && bannerInView} onHeight={height => { bannerHeight.current = height; updateBannerVisibility(offset.current); }} />
        {Object.keys(recent).length > 0 && <View testID="home-recent" style={{ gap:4, padding:5 }}><Text accessibilityRole="header" style={{ color:c.navy,fontWeight:"800",fontSize:16 }}>Сүүлд үзсэн</Text><ScrollView horizontal nestedScrollEnabled showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap:8 }}>{Object.entries(recent).slice(0,6).map(([id,item]) => <Pressable key={id} accessibilityRole="button" accessibilityLabel={item.name} onPress={() => { open({id,name:item.name});router.push({pathname:"/product/[id]",params:{id}}); }} style={{ maxWidth:200,paddingHorizontal:10,minHeight:44,justifyContent:"center",backgroundColor:c.subtle,borderRadius:9 }}><Text numberOfLines={1} style={{color:c.ink}}>{item.name}</Text></Pressable>)}</ScrollView></View>}
        {visit.syncAvailable && <View style={{ paddingHorizontal:5 }}><Pressable accessibilityRole="switch" accessibilityState={{checked:sync,disabled:syncBusy}} disabled={syncBusy} onPress={() => void changeSync()} style={{ minHeight:40,justifyContent:"center" }}><Text style={{ color:c.navy,fontWeight:"700" }}>Веб, аппын түүхийн синк · {sync ? "Асаалттай" : "Унтраалттай"}</Text></Pressable><Text style={{ color:c.muted,fontSize:12 }}>{syncError || "Асаахад сүүлийн 7 хоногт харагдсан, нээсэн барааг бүртгэлтэй холбоно."}</Text></View>}
        <View onLayout={event => { const box = event.nativeEvent.layout; highlightsLayout.current = {...highlightsLayout.current,top:box.y+padding,height:box.height};updateHighlights(); }}>
          <HomeDealHighlights groups={featuredGroups} visible={active && focused && highlightsVisible} onVisible={see} onOpen={open} />
        </View>
        {homeNewYearActive() && <HomeHolidayOutfits active={active && focused && (data.page > 0 || !!error)} visit={visit} onOpen={open} />}
        <HomeCategoryPhotos onSelect={onSelect} /></>}
      <View testID="home-deals-heading" style={{ padding: 5, gap: 6 }}><Text accessibilityRole="header" style={{ color: c.navy, fontSize: compact ? 18 : 21, fontWeight: "800" }}>{index ? homeCategories[index].name : "Хямдралтай бараа"}</Text><Text style={{ color: c.muted, fontSize: 12 }}>{index ? "Ангиллын бүх бараа · Ангиллыг хоёр тийш шударна уу" : "Бодит үнэ буурсан бараа · Ангиллыг хоёр тийш шударна уу"}</Text></View>
      {index > 0 && <HomeSubcategories categoryId={homeCategories[index].id} />}
      {data.stale && !error && <Copy>{busy ? "Хадгалсан барааг харуулж байна. Шинэчилж байна…" : "Хадгалсан барааг харуулж байна."}</Copy>}
      {!pagingFailed && <ErrorBox message={error} retry={retryPage} />}
    </View>}
    renderItem={({ item }) => <View style={{ flex: 1, maxWidth: columns === 4 ? "25%" : "50%" }}><DiscoveryCard product={item} onOpen={open} /></View>}
    ListFooterComponent={<View style={{ paddingVertical: 12, gap: 8 }}>
      {pagingFailed && <ErrorBox message={error} retry={retryPage} />}
      {initialLoading ? <CatalogPlaceholder columns={columns} gap={compact ? 6 : 8} compact={compact} /> : busy && page > 1 ? <Busy /> : !products.length && !error ? <Copy>{index ? "Энэ ангилалд одоогоор бараа олдсонгүй." : "Одоогоор баталгаажсан хямдралтай бараа алга."}</Copy> : null}
      {!busy && data.more && !error && <Button title="Дараагийн бараанууд" onPress={nextPage} />}
      <Text style={{ color: c.muted, fontSize: 11, textAlign: "center" }}>Эцсийн үнэ, хүргэлтийг захиалахын өмнө шалгана.</Text>
    </View>} />;
}

export function HomePager() {
  const { customer, ready } = useStore();
  const owner = customer?.id || "";
  const [generation, setGeneration] = useState(0), [focused,setFocused] = useState(false);
  const visit = useMemo(() => {
    void generation;
    return createHomeVisit(owner);
  }, [owner,generation]);
  useEffect(() => { visit.setActive(true);return () => visit.setActive(false); }, [visit]);
  useFocusEffect(useCallback(() => {
    setFocused(true);
    return () => { setFocused(false);void visit.history.flush(); };
  }, [visit]));
  useEffect(() => {
    let hiddenAt = 0;
    const subscription = AppState.addEventListener("change", next => {
      if (next !== "active" && !hiddenAt) { hiddenAt = Date.now();void visit.history.flush(); }
      else if (next === "active" && hiddenAt) {
        if (Date.now() - hiddenAt >= 30*60000) setGeneration(value => value+1);
        hiddenAt = 0;
      }
    });
    return () => subscription.remove();
  },[visit]);
  return ready ? <HomePagerPages key={owner+":"+generation} visit={visit} focused={focused} /> : <Busy />;
}

function HomePagerPages({visit, focused}: {visit:HomeVisit;focused:boolean}) {
  const c = usePalette(), { width } = useWindowDimensions();
  const [selected, setSelected] = useState(0), [visited, setVisited] = useState([0]), [snapshots, setSnapshots] = useState<Record<number, Snapshot>>({});
  const [carouselActive, setCarouselActive] = useState(false);
  const [position] = useState(() => new Animated.Value(0));
  const pager = useRef<ComponentRef<typeof ScrollView>>(null), settleTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const current = useRef(0), dragging = useRef(false), lastX = useRef(0), target = useRef<number | null>(null);
  const save = useCallback((index: number, data: Snapshot) => setSnapshots(prev => ({ ...prev, [index]: data })), []);
  const commit = useCallback((index: number) => {
    const next = Math.max(0, Math.min(homeCategories.length - 1, index));
    current.current = next; setSelected(next);
    setVisited(prev => [...prev.filter(i => i !== next), next].slice(-5));
  }, []);
  const select = useCallback((index: number) => {
    clearTimeout(settleTimer.current);
    const adjacent = Math.abs(index - current.current) === 1;
    target.current = index;
    commit(index);
    pager.current?.scrollTo({ x: index * width, animated: adjacent });
  }, [commit, width]);
  useEffect(() => { pager.current?.scrollTo({ x: current.current * width, animated: false }); position.setValue(current.current * width); }, [width, position]);
  useEffect(() => () => clearTimeout(settleTimer.current), []);
  const settleAt = (x: number) => {
    if (target.current !== null && Math.abs(x - target.current * width) > 1) return;
    target.current = null; commit(Math.round(x / width));
  };
  const settled = (e: NativeSyntheticEvent<NativeScrollEvent>) => settleAt(e.nativeEvent.contentOffset.x);
  // Animated.event invokes the listener on scroll, never during render.
  // eslint-disable-next-line react-hooks/refs
  const onScroll = Animated.event([{ nativeEvent: { contentOffset: { x: position } } }], { useNativeDriver: Platform.OS !== "web", listener: (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    // RN Web uses CSS scroll snapping and has no momentum-end callback.
    if (Platform.OS !== "web") return;
    const x = e.nativeEvent.contentOffset.x; lastX.current = x;
    clearTimeout(settleTimer.current);
    settleTimer.current = setTimeout(() => { if (!dragging.current) settleAt(x); }, 140);
  } });
  return <View style={{ flex: 1 }}>
    <HomeCategories selected={selected} onSelect={select} position={position} pageWidth={width} />
    <CarouselTouch value={setCarouselActive}>
      <Animated.ScrollView ref={pager} testID="home-category-pager" horizontal pagingEnabled snapToInterval={width} disableIntervalMomentum decelerationRate="fast"
        directionalLockEnabled nestedScrollEnabled bounces={false} overScrollMode="never" showsHorizontalScrollIndicator={false}
        scrollEnabled={Platform.OS === "web" || !carouselActive} style={{ flex: 1 }} scrollEventThrottle={16}
        onTouchStart={() => { if (Platform.OS === "web") { dragging.current = true; target.current = null; clearTimeout(settleTimer.current); } }}
        onTouchEnd={() => { if (Platform.OS === "web") { dragging.current = false; clearTimeout(settleTimer.current); settleTimer.current = setTimeout(() => settleAt(lastX.current), 180); } }}
        onTouchCancel={() => { if (Platform.OS === "web") dragging.current = false; }}
        onScrollBeginDrag={() => { dragging.current = true; target.current = null; clearTimeout(settleTimer.current); }}
        onScrollEndDrag={() => { dragging.current = false; }} onMomentumScrollEnd={settled}
        onScroll={onScroll}>
        {homeCategories.map((category, index) => <View key={category.id} testID={`home-page-${index}`} accessibilityElementsHidden={selected !== index} importantForAccessibility={selected === index ? "auto" : "no-hide-descendants"} aria-hidden={selected !== index} style={{ width, height: "100%", backgroundColor: c.surface }}>
          {visited.includes(index) ? <CategoryFeed index={index} active={selected === index} focused={focused} visit={visit} initial={snapshots[index] || empty} onSave={save} onSelect={select} /> : <View style={{ padding: 24, gap: 20 }}><Text style={{ color: c.navy, fontSize: 21, fontWeight: "800" }}>{category.name}</Text>{[0, 1, 2].map(row => <View key={row} style={{ flexDirection: "row", gap: 12 }}>{[0, 1].map(col => <View key={col} style={{ flex: 1, height: 170, borderRadius: 16, backgroundColor: c.subtle }} />)}</View>)}</View>}
        </View>)}
      </Animated.ScrollView>
    </CarouselTouch>
  </View>;
}
