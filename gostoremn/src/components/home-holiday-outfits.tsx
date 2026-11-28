import { useEffect, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { router } from "expo-router";
import { catalog } from "@/lib/api";
import { orderProducts } from "@/lib/home-feed-core";
import type { HomeVisit } from "@/lib/home-feed";
import { holidayOutfitCards, holidayOutfitGroups } from "@/lib/holiday-outfits";
import { usePalette } from "@/lib/palette";
import type { Product } from "@/lib/types";
import { DiscoveryCard } from "./discovery";
import { HomeCarousel } from "./home-deals";

type OutfitRows = { group: typeof holidayOutfitGroups[number]; products: Product[] }[];

export function HomeHolidayOutfits({ active, visit, onOpen }: { active: boolean; visit: HomeVisit; onOpen: (product: Product) => void }) {
  const colors = usePalette();
  const [rows, setRows] = useState<OutfitRows | null>(null);
  useEffect(() => {
    if (!active || rows) return;
    const controller = new AbortController();
    const queries = holidayOutfitGroups.map(group => catalog<{ products: Product[] }>(
      "supplier-search", { q: group.query, page: 1, limit: 50, preview: 1 }, controller.signal,
    ));
    void Promise.all([visit.dealIds().catch(() => new Set<string>()), Promise.allSettled(queries)]).then(([used, results]) => {
      if (controller.signal.aborted) return;
      const seen = visit.history.current().seen;
      setRows(holidayOutfitGroups.map((group, index) => {
        const response = results[index];
        const candidates = response.status === "fulfilled" ? orderProducts(response.value.products, seen) : [];
        return { group, products: holidayOutfitCards(candidates, group, used) };
      }));
    });
    return () => controller.abort();
  }, [active, rows, visit]);

  if (!rows) return null;
  return <View testID="home-holiday-outfits" style={{ paddingVertical: 4, gap: 10 }}>
    <Text accessibilityRole="header" style={{ color: colors.navy, fontSize: 20, fontWeight: "800", paddingHorizontal: 5 }}>Шинэ жилийн гоёлын хувцас</Text>
    {rows.map(({ group, products }) => <View key={group.id} style={{ gap: 4 }}>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8, paddingHorizontal: 5 }}>
        <Text accessibilityRole="header" style={{ flex: 1, color: colors.ink, fontSize: 15, fontWeight: "700" }}>{group.title}</Text>
        <Pressable accessibilityRole="link" accessibilityLabel={group.title + " бүгдийг үзэх"} onPress={() => router.navigate({ pathname: "/", params: { q: group.query, image: "" } })} style={{ minHeight: 44, justifyContent: "center" }}>
          <Text style={{ color: colors.accentText, fontSize: 12, fontWeight: "700" }}>Бүгдийг үзэх ›</Text>
        </Pressable>
      </View>
      {products.length > 0 && <HomeCarousel testID={`holiday-outfits-${group.id}`} horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingHorizontal: 5 }}>
        {products.map(product => <View key={product.id} style={{ width: 132 }}><DiscoveryCard product={product} onOpen={onOpen} /></View>)}
      </HomeCarousel>}
    </View>)}
  </View>;
}
