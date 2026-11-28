import { usePalette } from "@/lib/palette";
import { useEffect, useState } from "react";
import {
  ScrollView,
  Text,
  View,
  Pressable,
  Modal,
} from "react-native";
import { Image } from "expo-image";
import { Stack, router, useLocalSearchParams } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { IconButton, Choice, Quantity } from "@/components/shop-ui";
import { ProductDetails } from "@/components/product-details";
import { facts, guide } from "@/lib/product-choice";
import { catalog } from "@/lib/api";
import { addLine } from "@/lib/cart";
import { useStore } from "@/lib/store";
import type { Product } from "@/lib/types";
import {
  Title,
  Copy,
  Button,
  Busy,
  ErrorBox,
  money,
} from "@/components/ui";
export default function ProductScreen() {
  const colors = usePalette();
  const inset = useSafeAreaInsets();
  const [sheet, setSheet] = useState(false),
    [intent, setIntent] = useState<"cart" | "buy">("cart");
  const { id, brand, shop } = useLocalSearchParams<{ id: string; brand?: string; shop?: string }>(),
    { cart, saveCart, shipping, cartReady } = useStore();
  const [stale, setStale] = useState(false);
  const [product, setProduct] = useState<Product | null>(null),
    [sku, setSku] = useState(""),
    [qty, setQty] = useState(1),
    [error, setError] = useState(""),
    [retry, setRetry] = useState(0),
    [saving, setSaving] = useState(false),
    [added, setAdded] = useState(false);
  useEffect(() => {
    const c = new AbortController();
    // Clear a previous product while the new route's network request is pending.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setProduct(null);
    setError("");
    void catalog<{ product: Product; stale?: boolean }>("supplier-product", { id, ...(shop ? { shop } : {}), ...(brand ? { brand } : {}) }, c.signal)
      .then((r) => {
        if (c.signal.aborted) return;
        setProduct(r.product);
        setStale(!!r.stale);
        setQty(r.product.min_qty);
        setSku("");
        setAdded(false);
      })
      .catch((e) => {
        if (!c.signal.aborted) setError(e.message);
      });
    return () => c.abort();
  }, [id, brand, shop, retry]);
  const variant = product?.variants.find((v) => v.id === sku),
    rate = shipping?.cny_rate || 0;
  const selected = facts(product ?? undefined, variant, stale);
  const measurement = guide(product ?? undefined);
  async function add() {
    if (!product || !variant || stale) return;
    setSaving(true);
    try {
      await saveCart(addLine(cart, product, variant, qty));
      setAdded(true);
      if (intent === "buy") {
        setSheet(false);
        router.push("/cart");
      }
      setError("");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  }

  const open = (mode: "cart" | "buy") => {
    setIntent(mode);
    setAdded(false);
    setSheet(true);
  };
  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <Stack.Screen options={{ headerTransparent: false,
        headerTitle: () => <Pressable accessibilityRole="button" accessibilityLabel="Бараа хайх" onPress={() => router.push("/")}
          style={{ backgroundColor: colors.subtle, borderRadius: 12, paddingHorizontal: 16, paddingVertical: 10 }}><Text style={{ color: colors.muted, fontSize: 14 }}>Бараа хайх</Text></Pressable>,
        headerRight: () => <IconButton name="cart" label="Сагс нээх" onPress={() => router.push("/cart")} />,
      }} />
      <ErrorBox message={error} retry={() => setRetry(x => x + 1)} />
      {!product ? <View style={{ flex: 1 }}>{!error && <Busy />}</View> :
        <ProductDetails key={product.id} product={product} variant={variant} rate={rate} stale={stale} onChoose={() => open("cart")} />}
      <View
        style={{
          backgroundColor: colors.surface,
          borderTopWidth: 1,
          borderColor: colors.line,
          padding: 10,
          paddingBottom: Math.max(inset.bottom, 10),
          flexDirection: "row",
          alignItems: "center",
          gap: 8,
        }}
      >
        <IconButton
          name="help"
          label="Тусламж"
          onPress={() => router.push("/help")}
        />
        <IconButton
          name="cart"
          label="Сагс руу очих"
          onPress={() => router.push("/cart")}
        />
        <View style={{ flex: 1 }}>
          <Button
            title="Сагсанд нэмэх"
            secondary
            disabled={!product || product.sellable === false}
            onPress={() => open("cart")}
          />
        </View>
        <View style={{ flex: 1 }}>
          <Button
            title="Захиалах"
            disabled={!product || product.sellable === false}
            onPress={() => open("buy")}
          />
        </View>
      </View>
      <Modal
        visible={sheet}
        transparent
        animationType="slide"
        onRequestClose={() => {
          if (!saving) setSheet(false);
        }}
      >
        <View
          style={{
            flex: 1,
            backgroundColor: "#00000066",
            justifyContent: "flex-end",
          }}
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Хувилбарын цонх хаах"
            onPress={() => {
              if (!saving) setSheet(false);
            }}
            style={{ flex: 1 }}
          />
          <View
            style={{
              backgroundColor: colors.surface,
              borderTopLeftRadius: 20,
              borderTopRightRadius: 20,
              maxHeight: "82%",
              padding: 16,
              paddingBottom: Math.max(inset.bottom, 16),
              gap: 14,
            }}
          >
            <View
              style={{ flexDirection: "row", gap: 12, alignItems: "center" }}
            >
              <Image
                source={variant?.image || product?.image}
                style={{ width: 86, height: 86, borderRadius: 10 }}
              />
              <View style={{ flex: 1, gap: 6 }}>
                <Text
                  style={{ fontSize: 24, fontWeight: "800", color: colors.accentText }}
                >
                  {variant?.cny && rate
                    ? money(Math.ceil(variant.cny * rate))
                    : "Хувилбар сонгох"}
                </Text>
                <Text
                  numberOfLines={2}
                  style={{ fontSize: 12, color: colors.muted }}
                >
                  {variant?.label || "Өнгө, хэмжээ сонгоно уу"}
                </Text>
                {!!selected.stock && <Copy>{selected.stock}</Copy>}
                {!!selected.pack && <Copy>{selected.pack}</Copy>}
              </View>
              <IconButton
                name="close"
                label="Хаах"
                onPress={() => {
                  if (!saving) setSheet(false);
                }}
              />
            </View>
            <ScrollView
              contentInsetAdjustmentBehavior="automatic"
              contentContainerStyle={{ gap: 16, paddingBottom: 8 }}
            >
              <Title>Хувилбар сонгох</Title>
              {!!measurement.length && <View style={{ padding: 12, borderRadius: 10, backgroundColor: colors.subtle, gap: 6 }}>
                <Text style={{ color: colors.ink, fontWeight: "700" }}>Хэмжээгээ см-ээр хэмжих</Text>
                {measurement.map(line => <Copy key={line}>{line}</Copy>)}
              </View>}
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                {product?.variants.map((v) => (
                  <Choice
                    key={v.id}
                    label={
                      v.label +
                      (v.cny !== null ? " · ¥" + v.cny : "") +
                      (stale ? "" : v.stock === 0 ? " · Дууссан" : v.stock != null ? " · Үлд " + v.stock : "")
                    }
                    selected={sku === v.id}
                    disabled={
                      saving ||
                      v.cny === null ||
                      v.stock === 0 ||
                      v.stock === null
                    }
                    onPress={() => {
                      setSku(v.id);
                      setQty(product.min_qty);
                      setAdded(false);
                    }}
                  />
                ))}
              </View>
              {product && (
                <View
                  style={{
                    flexDirection: "row",
                    justifyContent: "space-between",
                    alignItems: "center",
                  }}
                >
                  <Text style={{ color: colors.ink, fontSize: 15, fontWeight: "600" }}>
                    Тоо ширхэг
                  </Text>
                  <Quantity
                    qty={qty}
                    min={product.min_qty}
                    step={product.step}
                    max={Math.min(variant?.stock || 0, 9999)}
                    disabled={saving}
                    onChange={(v) => {
                      setQty(v);
                      setAdded(false);
                    }}
                  />
                </View>
              )}
              {!selected.pack && <Copy>Багцын бүрдлийг хувилбарын нэр, үзүүлэлтээс шалгана уу.</Copy>}
              <ErrorBox message={error} />
            </ScrollView>
            <Button
              title={
                saving
                  ? "Хадгалж байна…"
                  : added
                    ? "Сагсанд нэмэгдлээ ✓"
                    : intent === "buy"
                      ? "Сагсанд оруулаад захиалах"
                      : "Сагсанд нэмэх"
              }
              disabled={
                !variant ||
                stale ||
                saving ||
                !cartReady ||
                product?.sellable === false ||
                added
              }
              onPress={() => void add()}
            />
            {added && (
              <Button
                title="Сагс руу очих"
                secondary
                onPress={() => {
                  setSheet(false);
                  router.push("/cart");
                }}
              />
            )}
          </View>
        </View>
      </Modal>
    </View>
  );
}
