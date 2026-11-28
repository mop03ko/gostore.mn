import { useCompactAndroid } from "@/hooks/use-compact-android";
import { useCategoryFeed } from "@/hooks/use-category-feed";
import { usePalette, type Palette } from "@/lib/palette";
import { useMemo, useRef, useState, type ComponentRef, type ReactElement, type Ref } from "react";
import { FlatList, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { router } from "expo-router";
import { CategoryPhoto, DiscoveryCard, categories } from "@/components/discovery";
import { Icon, IconButton } from "@/components/shop-ui";
import { Busy, Button, Copy, ErrorBox } from "@/components/ui";
import type { Product } from "@/lib/types";

function CategoryProducts({ queries, header, listRef, styles }: {
  queries: string[];
  header: ReactElement;
  listRef: Ref<FlatList<Product>>;
  styles: ReturnType<typeof createStyles>;
}) {
  const { items, loading, error, more, load } = useCategoryFeed(queries);
  return <FlatList ref={listRef} testID="category-products" style={styles.results}
    contentContainerStyle={styles.content} data={items} keyExtractor={item => item.id} numColumns={2}
    initialNumToRender={8} maxToRenderPerBatch={8} windowSize={7} columnWrapperStyle={styles.row}
    ListHeaderComponent={header} onEndReachedThreshold={0.65} onEndReached={() => { void load(); }}
    renderItem={({ item }) => <View style={styles.result} testID="category-product"><DiscoveryCard product={item} /></View>}
    ListFooterComponent={<View style={styles.footer}>
      {loading && <Busy />}
      {error ? <ErrorBox message={error} retry={() => { void load(true); }} /> : !loading && (more
        ? <Button title="Дараагийн бараа" secondary onPress={() => { void load(true); }} />
        : <Copy>{items.length ? "Энэ ангиллын барааг бүгдийг үзлээ." : "Энэ ангилалд бараа олдсонгүй."}</Copy>)}
    </View>} />;
}

export default function Categories() {
  const colors = usePalette(), inset = useSafeAreaInsets();
  const s = createStyles(colors, useCompactAndroid());
  const [selected, setSelected] = useState(-1), [query, setQuery] = useState(""), [expanded, setExpanded] = useState(false);
  const content = useRef<ComponentRef<typeof FlatList<Product>>>(null), current = categories[selected];
  const tiles = current?.children || categories;
  const queries = useMemo(() => current ? [...current.children.map(child => child.query), current.query] : categories.map(category => category.query), [current]);
  const search = (q: string) => { if (q.trim()) router.navigate({ pathname: "/", params: { q: q.trim(), image: "" } }); };
  const select = (index: number) => {
    setSelected(index); setExpanded(false);
    content.current?.scrollToOffset({ offset: 0, animated: false });
  };
  return <View style={[s.screen, { paddingTop: inset.top }]}>
    <View style={s.search}><Icon name="search" size={18} color={colors.muted} /><TextInput value={query} onChangeText={setQuery} onSubmitEditing={() => search(query)} placeholder="Нэр, брэндээр хайх" placeholderTextColor={colors.muted} accessibilityLabel="Ангиллаас бараа хайх" returnKeyType="search" style={s.input} />
      <IconButton name="camera" label="Зургаар хайх" onPress={() => router.navigate("/search")} /><Pressable onPress={() => search(query)} accessibilityRole="button" accessibilityLabel="Хайх" style={s.searchButton}><Text style={{ color: colors.onPrimary, fontWeight: "700" }}>Хайх</Text></Pressable></View>
    <View style={s.body}>
      <ScrollView style={s.rail} showsVerticalScrollIndicator={false}>
        <Pressable accessibilityRole="tab" accessibilityState={{ selected: selected === -1 }} onPress={() => select(-1)} style={[s.railItem, selected === -1 && s.active]}><Text style={[s.railLabel, selected === -1 && { color: colors.accentText, fontWeight: "700" }]}>Танд зориулсан</Text></Pressable>
        {categories.map((d, n) => <Pressable key={d.id} accessibilityRole="tab" accessibilityLabel={d.name} accessibilityState={{ selected: n === selected }} onPress={() => select(n)} style={[s.railItem, n === selected && s.active]}><Text style={[s.railLabel, n === selected && { color: colors.accentText, fontWeight: "700" }]}>{d.name}</Text></Pressable>)}
      </ScrollView>
      <CategoryProducts key={current?.id || "all"} queries={queries} listRef={content} styles={s} header={<View style={s.header}>
        <View style={s.heading}><Text style={s.section}>{current?.name || "Онцлох ангиллууд"}</Text><Pressable accessibilityRole="button" accessibilityLabel={(current?.name || "Бүх бараа") + " бүгдийг үзэх"} onPress={() => search(current?.query || "__all__")} style={{ minHeight: 44, justifyContent: "center" }}><Text style={s.accent}>Бүгд ›</Text></Pressable></View>
        <View testID="category-photo-grid" style={s.tiles}>{tiles.slice(0, expanded ? undefined : 9).map(t => <Pressable accessibilityRole="button" key={t.query} accessibilityLabel={t.name} onPress={() => search(t.query)} style={s.tile}><CategoryPhoto key={t.image} image={t.image} size={54} /><Text numberOfLines={2} style={s.tileLabel}>{t.name}</Text></Pressable>)}</View>
        {tiles.length > 9 && <Pressable accessibilityRole="button" onPress={() => setExpanded(x => !x)} style={s.more}><Text style={s.accent}>{expanded ? "Хураах ∧" : "Цааш үзэх ∨"}</Text></Pressable>}
        <Text accessibilityRole="header" style={s.section}>Танд санал болгох</Text>
      </View>} />
    </View>
  </View>;
}
const createStyles = (colors: Palette, compact: boolean) => StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.surface }, search: { margin: compact ? 8 : 12, paddingLeft: 10, paddingRight: 3, borderWidth: 1.5, borderColor: colors.orange, borderRadius: 26, flexDirection: "row", alignItems: "center", gap: 5 },
  input: { flex: 1, minWidth: 0, minHeight: 46, fontSize: 13, color: colors.ink }, searchButton: { minWidth: 48, minHeight: compact ? 44 : 38, borderRadius: 22, backgroundColor: colors.orange, alignItems: "center", justifyContent: "center" },
  body: { flex: 1, flexDirection: "row" }, rail: { width: compact ? 84 : 92, flexGrow: 0, backgroundColor: colors.subtle }, railItem: { minHeight: compact ? 50 : 68, paddingVertical: compact ? 7 : 14, paddingHorizontal: 8, justifyContent: "center", borderLeftWidth: 3, borderLeftColor: "transparent" }, active: { borderLeftColor: colors.orange, backgroundColor: colors.surface }, railLabel: { fontSize: 12, lineHeight: 18, color: colors.muted },
  content: { padding: 10, paddingBottom: 30, gap: compact ? 8 : 12 }, heading: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 6 }, section: { fontSize: 17, flex: 1, fontWeight: "800", color: colors.ink }, accent: { color: colors.accentText, fontWeight: "600", fontSize: 12 }, tiles: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", rowGap: compact ? 10 : 16 }, tile: { width: "31%", alignItems: "center", gap: compact ? 4 : 6, minHeight: compact ? 80 : 96 }, tileLabel: { fontSize: 11, lineHeight: 15, textAlign: "center", color: colors.ink }, more: { minHeight: 44, justifyContent: "center", alignItems: "center" },
  results: { flex: 1 }, header: { gap: compact ? 8 : 12 }, row: { gap: 8, marginBottom: 8 }, result: { flex: 1, maxWidth: "50%" }, footer: { paddingVertical: 8 },
});
