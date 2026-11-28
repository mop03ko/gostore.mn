import { useCompactAndroid } from "@/hooks/use-compact-android";
import { ProductReviews } from "./product-reviews";
import { ProductDiscountBadge, ProductOffers } from "./product-offers";
import { usePalette, type Palette } from "@/lib/palette";
import { useCallback, useEffect, useRef, useState, type ComponentProps, type ComponentRef } from "react";
import { FlatList, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { Image } from "expo-image";
import { router, useFocusEffect } from "expo-router";
import { catalog } from "@/lib/api";
import { recommendationHistory } from "@/lib/home-feed";
import { nextUnseenRecommendations } from "@/lib/home-feed-core";
import type { Product, Variant } from "@/lib/types";
import { facts as productChoiceFacts } from "@/lib/product-choice";
import { Icon } from "./shop-ui";
import { Busy, Button, Card, Copy, ErrorBox, money } from "./ui";

const tabs = [
  { id: "overview", label: "Тойм" }, { id: "reviews", label: "Үнэлгээ" },
  { id: "details", label: "Үзүүлэлт" }, { id: "recommend", label: "Санал болгох" },
] as const;
type Section = typeof tabs[number]["id"];
type OnViewableProducts = NonNullable<ComponentProps<typeof FlatList<Product>>["onViewableItemsChanged"]>;
const recommendationViewability = { itemVisiblePercentThreshold: 50 };

function useRecommendations(id: string, sku = "") {
  const key = `${id}:${sku}`;
  const [feed, setFeed] = useState({ key: "", items: [] as Product[], loading: true, error: "", more: true, paused: false });
  const state = useRef({ key: "", page: 1, loading: false, more: true, failed: false, paused: false, controller: new AbortController(), displayed: new Set([id]) });
  const load = useCallback(async (manual = false) => {
    const current = state.current;
    const cancelled = () => current.controller.signal.aborted;
    if (current.key !== key || current.loading || !current.more || cancelled() || (!manual && (current.failed || current.paused))) return;
    current.loading = true;
    current.failed = false;
    setFeed(previous => ({ key, items: previous.key === key ? previous.items : [], loading: true, error: "", more: current.more, paused: current.paused }));
    try {
      await recommendationHistory.load();
      if (cancelled()) return;
      const result = await nextUnseenRecommendations(page =>
        catalog<{ products: Product[]; more?: boolean }>("supplier-recommend", { id, page, ...(sku ? { sku } : {}) }, current.controller.signal),
        current.page, () => recommendationHistory.current().seen, current.displayed, cancelled);
      if (!result || cancelled()) return;
      const { products, page, more } = result;
      current.page = page;
      current.more = more;
      current.paused = !products.length && more;
      setFeed(previous => previous.key === key ? { ...previous, items: [...previous.items, ...products], more, paused: current.paused } : previous);
    } catch (reason) {
      if (!cancelled()) {
        current.failed = true;
        const error = reason instanceof Error ? reason.message : "Бараа ачаалж чадсангүй.";
        setFeed(previous => previous.key === key ? { ...previous, error } : previous);
      }
    } finally {
      current.loading = false;
      if (!cancelled()) setFeed(previous => previous.key === key ? { ...previous, loading: false } : previous);
    }
  }, [id, key, sku]);
  useEffect(() => {
    // Isolate canceled requests when React replays effects during development.
    state.current = { key, page: 1, loading: false, more: true, failed: false, paused: false, controller: new AbortController(), displayed: new Set([id]) };
    void load();
    const current = state.current;
    return () => current.controller.abort();
  }, [id, key, load]);
  return feed.key === key ? { ...feed, load } : { items: [], loading: true, error: "", more: true, paused: false, load };
}

export function ProductDetails({ product, variant, rate, stale, onChoose }: { product: Product; variant?: Variant; rate: number; stale?: boolean; onChoose: () => void }) {
  const colors = usePalette();
  const compact = useCompactAndroid();
  const styles = createStyles(colors, compact);
  const scroll = useRef<ComponentRef<typeof FlatList<Product>>>(null), positions = useRef<Partial<Record<Section, number>>>({ overview: 0 });
  const [active, setActive] = useState<Section>("overview"), [expanded, setExpanded] = useState(false), [fullName, setFullName] = useState(false);
  const recommendations = useRecommendations(product.id, product.dress_similarity ? variant?.id : undefined);
  const focused = useRef(false);
  const currentId = product.id;
  useFocusEffect(useCallback(() => {
    focused.current = true;
    recommendationHistory.mark([{ id: currentId }]);
    return () => { focused.current = false; };
  }, [currentId]));
  const markVisible = useCallback<OnViewableProducts>(({ changed }) => {
    if (focused.current) recommendationHistory.mark(changed.filter(item => item.isViewable).map(item => item.item));
  }, []);
  const [imagePosition, setImagePosition] = useState({ key: "", index: 0 });
  const width = Math.min(useWindowDimensions().width, 820);
  const images = [...new Set([variant?.image, product.image, ...(product.images || [])])].filter((uri): uri is string => !!uri).slice(0, 12);
  const galleryKey = width + ":" + (variant?.image || "");
  const imageIndex = imagePosition.key === galleryKey ? imagePosition.index : 0;
  const selection = productChoiceFacts(product, variant, stale);
  const attributes = (product.attributes || []).filter(a => a.name?.trim() && a.value?.trim());
  const find = (pattern: RegExp) => attributes.find(a => pattern.test(a.name) && !/^(other|others|其他|无)$/i.test(a.value))?.value;
  const facts = [
    { name: "Брэнд", value: product.brand || find(/^(brand|品牌|брэнд)$/i) },
    { name: "Материал", value: find(/material|fabric|材质|面料|материал/i) },
    { name: "Хувилбар", value: product.variants.length ? `${product.variants.length} хувилбар` : undefined },
    { name: "Илгээх газар", value: product.ship_from },
  ].filter(a => a.value);
  const summary = facts.length ? facts : attributes.slice(0, 4);
  const rating = typeof product.shop_rating === "number" && product.shop_rating > 0 && product.shop_rating <= 5 ? product.shop_rating : null;
  function jump(id: Section) { setActive(id); scroll.current?.scrollToOffset({ offset: positions.current[id] || 0, animated: true }); }
  return <View style={{ flex: 1 }}>
    <View style={styles.tabs}>{tabs.map(tab => <Pressable key={tab.id} accessibilityRole="tab" accessibilityState={{ selected: active === tab.id }}
      onPress={() => jump(tab.id)} style={[styles.tab, active === tab.id && { borderBottomColor: colors.orange }]}>
      <Text numberOfLines={1} style={{ fontSize: 12, fontWeight: active === tab.id ? "700" : "500", color: active === tab.id ? colors.accentText : colors.muted }}>{tab.label}</Text>
    </Pressable>)}</View>
    <FlatList ref={scroll} testID="product-content"
      data={recommendations.items} numColumns={2} keyExtractor={item => item.id}
      initialNumToRender={8} maxToRenderPerBatch={8} windowSize={7}
      viewabilityConfig={recommendationViewability} onViewableItemsChanged={markVisible}
      onEndReached={() => { void recommendations.load(); }} onEndReachedThreshold={0.7}
      columnWrapperStyle={{ paddingHorizontal: 10, gap: 8 }}
      renderItem={({ item: p }) => <Pressable testID="recommendation-card" accessibilityRole="button" accessibilityLabel={p.name}
        onPress={() => {
          recommendationHistory.mark([p]);
          router.push({ pathname: "/product/[id]", params: { id: p.id } });
        }} style={styles.product}>
        <Image source={p.image || undefined} recyclingKey={p.id} contentFit="cover" style={{ width: "100%", aspectRatio: 1 }} />
        <ProductDiscountBadge product={p} amount={p.mnt || p.approx_mnt} />
        <View style={{ padding: 10, gap: 6 }}>
          <Text numberOfLines={2} style={{ fontSize: 13, lineHeight: 19, minHeight: 38, color: colors.ink }}>{p.name}</Text>
          <Text style={{ fontSize: 19, fontWeight: "800", color: colors.accentText }}>{p.mnt ? money(p.mnt) : "≈ " + money(p.approx_mnt!)}</Text>
          <ProductOffers product={p} amount={p.mnt || p.approx_mnt} />
        </View>
      </Pressable>}
      ListFooterComponent={<View testID="recommendation-status" style={{ padding: 16, gap: 12 }}>
        {recommendations.loading && <Busy />}
        {!!recommendations.error && <ErrorBox message={recommendations.error} retry={() => { void recommendations.load(true); }} />}
        {!recommendations.loading && !recommendations.error && recommendations.more && <Button title={recommendations.paused ? "Шинэ санал хайх" : "Дараагийн бараа"} secondary onPress={() => { void recommendations.load(true); }} />}
        {!recommendations.loading && !recommendations.error && !recommendations.more && <Copy>Одоогоор шинэ ижил төстэй бараа алга.</Copy>}
        <Text style={styles.muted}>Үнэ, үлдэгдлийг захиалга үүсгэхэд дахин шалгана.</Text>
      </View>} scrollEventThrottle={80} contentInsetAdjustmentBehavior="never"
      onScroll={e => {
        const { contentOffset, contentSize, layoutMeasurement } = e.nativeEvent;
        if (contentOffset.y > 0 && contentOffset.y + layoutMeasurement.height >= contentSize.height - 12) { setActive("recommend"); return; }
        const y = e.nativeEvent.contentOffset.y + 40;
        const current = [...tabs].reverse().find(t => positions.current[t.id] !== undefined && y >= positions.current[t.id]!);
        if (current) setActive(current.id);
      }} contentContainerStyle={{ paddingBottom: 24, gap: 10, maxWidth: 820, width: "100%", alignSelf: "center" }}
      ListHeaderComponent={<View style={{ gap: 10 }}>
      <View onLayout={e => { positions.current.overview = e.nativeEvent.layout.y; }} style={{ gap: 10 }}>
        <View style={{ backgroundColor: colors.surface }}>
          <ScrollView key={galleryKey} horizontal pagingEnabled showsHorizontalScrollIndicator={false}
            onMomentumScrollEnd={e => setImagePosition({ key: galleryKey, index: Math.round(e.nativeEvent.contentOffset.x / width) })}>
            {images.map(uri => <Image key={uri} source={uri} contentFit="contain" style={{ width, height: compact ? Math.round(width * 0.80) : width }} />)}
          </ScrollView>
          {!!images.length && <View style={styles.counter}><Text style={{ color: "white", fontSize: 12 }}>{Math.min(imageIndex + 1, images.length)} / {images.length}</Text></View>}
        </View>
        <View style={styles.summary}>
          <Text style={styles.price}>{variant?.cny && rate ? money(Math.ceil(variant.cny * rate)) : product.mnt ? money(product.mnt) : "Үнэ шалгах"}<Text style={{ fontSize: 12, color: colors.muted }}> / нэгж</Text></Text>
          <ProductOffers product={product} amount={variant?.cny && rate ? Math.ceil(variant.cny * rate) : product.mnt} discount={variant ? variant.card_discount ?? null : product.card_discount} details />
          <Pressable accessibilityRole="button" accessibilityLabel="Барааны нэрийг дэлгэрүүлэх" accessibilityState={{ expanded: fullName }} onPress={() => setFullName(v => !v)}>
            <Text numberOfLines={fullName ? undefined : 2} style={{ fontSize: compact ? 15 : 17, lineHeight: compact ? 21 : 24, fontWeight: "600", color: colors.ink }}>{product.name}</Text>
            <Text style={styles.more}>{fullName ? "Хураах" : "Бүтэн нэрийг харах"}</Text>
          </Pressable>
          <Text style={styles.muted}>Барааны үнэ · Хүргэлтийг тусад нь тооцно</Text>
        </View>
        <View style={styles.inset}><Card>
          <Pressable accessibilityRole="button" accessibilityLabel="Хувилбар сонгох" onPress={onChoose} style={styles.row}>
            <Text style={styles.muted}>Сонголт</Text><Text numberOfLines={2} style={{ color: colors.ink, flex: 1, fontSize: 14, fontWeight: "600" }}>{variant?.label || "Өнгө, хэмжээ, тоо сонгох"}</Text><Icon name="chevron" size={18} />
          </Pressable>
          {!!selection.stock && <Text style={styles.muted}>{selection.stock}</Text>}
          {!!selection.pack && <Text style={styles.muted}>{selection.pack}</Text>}
          <View style={styles.separator} />
          <View style={styles.row}><Icon name="truck" color={colors.success} /><View style={{ flex: 1, gap: 5 }}>
            <Text style={{ color: colors.ink, fontWeight: "600" }}>Хятад → Эрээн → Улаанбаатар</Text><Text style={styles.muted}>Хятад хүргэлтийг захиалахын өмнө, каргоны төлбөрийг бодит хэмжилтээр тооцно.</Text>
          </View></View>
          <View style={styles.separator} />
          <Pressable accessibilityRole="button" onPress={() => router.push("/help")} style={styles.row}><Icon name="shield" color={colors.success} />
            <Text style={{ color: colors.ink, flex: 1, fontSize: 14 }}>Хүргэлт, төлбөрийн нөхцөл</Text><Icon name="chevron" size={18} /></Pressable>
        </Card></View>
      </View>
      <View onLayout={e => { positions.current.reviews = e.nativeEvent.layout.y; }} style={styles.inset} testID="product-reviews"><Card>
        <Text style={styles.heading}>Үнэлгээ, сэтгэгдэл</Text>
        {!!product.vendor_name && <View style={styles.row}><Icon name="home" size={22} color={colors.accentText} /><Text style={{ color: colors.ink, flex: 1, fontWeight: "600" }}>{product.vendor_name}</Text></View>}
        {rating !== null && <View style={styles.rating}><Text style={{ fontSize: 27, fontWeight: "800", color: colors.accentText }}>★ {rating.toFixed(1)}<Text style={{ color: colors.ink, fontSize: 14 }}> / 5</Text></Text>
          <View style={{ flex: 1 }}><Text style={{ color: colors.ink, fontWeight: "600" }}>Дэлгүүрийн үнэлгээ</Text><Text style={styles.muted}>Taobao дэлгүүрийн нийт үзүүлэлт</Text></View></View>}
        <View style={styles.separator} />
        <ProductReviews key={product.id} productId={product.id} />
      </Card></View>
      <View onLayout={e => { positions.current.details = e.nativeEvent.layout.y; }} style={styles.inset} testID="product-specifications"><Card>
        <Text style={styles.heading}>Товч үзүүлэлт</Text>
        {(expanded ? attributes : summary).map((a, i) => <View key={i} style={styles.fact} testID="product-fact">
          <Text style={{ width: "34%", fontSize: 12, color: colors.muted }}>{a.name}</Text>
          <Text numberOfLines={expanded ? undefined : 2} style={{ flex: 1, fontSize: 13, lineHeight: 19, color: colors.ink }}>{a.value}</Text>
        </View>)}
        {!summary.length && <Text style={styles.muted}>Өнгө, хэмжээ, бүрдлийг сонгосон хувилбарын нэрээс шалгана уу.</Text>}
        {!!attributes.length && <Pressable accessibilityRole="button" accessibilityState={{ expanded }} accessibilityLabel="Бүх үзүүлэлтийг дэлгэрүүлэх"
          onPress={() => setExpanded(v => !v)} style={styles.expand}><Text style={styles.more}>{expanded ? "Үзүүлэлтийг хураах" : `Бүх ${attributes.length} үзүүлэлтийг харах`}</Text></Pressable>}
      </Card></View>
      <View onLayout={e => { positions.current.recommend = e.nativeEvent.layout.y; }} style={[styles.inset, { gap: 8 }]} testID="product-recommendations">
        <Text style={styles.heading}>{product.dress_similarity ? "Ижил төстэй даашинз" : "Танд санал болгох"}</Text>
        {product.dress_similarity && <Text style={styles.muted}>Өнгө, размераа сонгоход санал шинэчлэгдэнэ.</Text>}
      </View>
      </View>}
    />
  </View>;
}
const createStyles = (colors: Palette, compact: boolean) => StyleSheet.create({
  tabs: { flexDirection: "row", backgroundColor: colors.surface, borderBottomWidth: 1, borderColor: colors.line },
  tab: { flex: 1, minHeight: 46, alignItems: "center", justifyContent: "center", borderBottomWidth: 2, borderBottomColor: "transparent" },
  summary: { backgroundColor: colors.surface, padding: compact ? 10 : 16, gap: compact ? 7 : 10 },
  price: { fontSize: compact ? 23 : 30, fontWeight: "800", color: colors.accentText },
  inset: { paddingHorizontal: 10 },
  heading: { fontSize: 17, fontWeight: "700", color: colors.ink },
  muted: { fontSize: 12, lineHeight: 19, color: colors.muted },
  more: { fontSize: 12, color: colors.accentText, marginTop: 5 },
  row: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 44 },
  separator: { height: 1, backgroundColor: colors.line },
  rating: { flexDirection: "row", gap: 16, alignItems: "center", backgroundColor: colors.accentSurface, borderRadius: 10, padding: 12 },
  fact: { flexDirection: "row", gap: 12, borderBottomWidth: 1, borderBottomColor: colors.line, paddingVertical: 8 },
  expand: { minHeight: 44, alignItems: "center", justifyContent: "center" },
  counter: { position: "absolute", bottom: 12, right: 12, borderRadius: 20, paddingHorizontal: 12, paddingVertical: 5, backgroundColor: "#00000080" },
  product: { width: "48%", flexGrow: 1, maxWidth: "50%", backgroundColor: colors.surface, borderRadius: 12, overflow: "hidden" },
});
