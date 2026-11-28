import { usePalette, type Palette } from "@/lib/palette";
import { useCallback, useRef, useState } from "react";
import { Linking, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { router, useFocusEffect, useLocalSearchParams } from "expo-router";
import { api } from "@/lib/api";
import { useStore } from "@/lib/store";
import type { Order } from "@/lib/types";
import { statusName, dateText, matchesOrderFilter, orderFilters, orderAction, orderActionTitle, pickupMap, shipmentProgress, type OrderFilter } from "@/lib/orders";
import { Page, Button, Busy, ErrorBox, money } from "@/components/ui";
import { Icon, IconButton } from "@/components/shop-ui";
import { EmptyState } from "@/components/account-ui";
function Orders({ initialFilter }: { initialFilter: OrderFilter }) {
  const colors = usePalette();
  const styles = createStyles(colors);
  const { customer, ready, error: bootError, refresh, qpay } = useStore();
  const [orders, setOrders] = useState<Order[]>([]);
  const [filter, setFilter] = useState<OrderFilter>(initialFilter);
  const [more, setMore] = useState(false);
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState("");
  const inFlight = useRef(false);
  const load = useCallback(async (offset = 0) => {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    try {
      const r = await api<{ orders: Order[]; more: boolean }>("customer-orders", undefined, { offset });
      setOrders(old => offset ? [...old, ...r.orders.filter(o => !old.some(x => x.id === o.id))] : r.orders);
      setMore(r.more); setError(""); setLoaded(true);
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); inFlight.current = false; }
  }, []);
  useFocusEffect(useCallback(() => { if (customer) void load(); }, [customer, load]));
  if (!ready) return <Page><Busy /></Page>;
  if (!customer) return <Page>
    <ErrorBox message={bootError} retry={() => void refresh().catch(() => {})} />
    <EmptyState icon="box" title="Захиалга бүрээ нэг дор" description="Төлбөрөөс хүргэлт хүртэлх явцыг хянахын тулд бүртгэлээрээ нэвтрээрэй."
      action="Нэвтрэх / Бүртгүүлэх" onPress={() => router.push({ pathname: "/login", params: { next: "/orders" } })} />
    <Button title="Бараа үзэх" secondary onPress={() => router.navigate("/")} />
  </Page>;
  const visible = orders.filter(o => matchesOrderFilter(o, filter));
  return <Page refreshControl={<RefreshControl refreshing={busy && loaded} onRefresh={() => void load()} tintColor={colors.orange} />}>
    <View style={styles.summary}>
      <View style={styles.summaryIcon}><Icon name="truck" size={28} color={colors.accentText} /></View>
      <View style={{ flex: 1, gap: 4 }}><Text style={styles.heading}>Захиалгын явц</Text><Text style={styles.muted}>Төлбөр · Тээвэр · Хүлээн авах</Text></View>
      <IconButton name="refresh" label="Захиалга шинэчлэх" onPress={() => void load()} />
    </View>
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
      {orderFilters.map(f => <Pressable key={f.key} accessibilityRole="tab" accessibilityState={{ selected: filter === f.key }}
        onPress={() => setFilter(f.key)} style={[styles.filter, filter === f.key && styles.selectedFilter]}>
        <Text style={[styles.filterText, filter === f.key && { color: colors.accentText }]}>{f.label}</Text>
      </Pressable>)}
    </ScrollView>
    <ErrorBox message={error} retry={() => void load()} />
    {visible.map(o => {
      const action = orderAction(o);
      const map = action === "pickup" ? pickupMap(o.pickup_warehouse) : "";
      const pay = action === "initial" && (qpay || o.invoice?.state === "ready") ? action
        : action === "freight" && (qpay || o.cargo?.freight_invoice?.state === "ready") ? action : null;
      const progress = shipmentProgress(o);
      return <View key={o.id} style={styles.order}>
        <View style={styles.orderTop}><Text style={styles.orderId}>{o.id}</Text>
          <View style={[styles.status, o.status === "completed" && { backgroundColor: colors.successSurface }]}>
            <Text style={[styles.statusText, o.status === "completed" && { color: colors.success }]}>{statusName(o.status)}</Text>
          </View>
        </View>
        <Text numberOfLines={2} style={styles.product}>{o.title || "Таны захиалга"}</Text>
        {!!progress && <Text style={styles.detailText}>{progress}</Text>}
        <Text style={styles.muted}>{dateText(o.created)}</Text>
        <View style={styles.orderBottom}>
          <View style={{ gap: 4, flex: 1, minWidth: 0 }}><Text style={styles.amount}>{o.type === "forwarding" ? o.cargo?.billing?.finalized ? money(o.cargo.billing.total) : "Тооцоо хүлээж байна" : money(o.amount)}</Text>
            <Text style={{ fontSize: 12, color: o.paid ? colors.success : colors.muted }}>{o.type === "forwarding" ? "Өөрөө худалдан авсан бараа" : o.paid ? "Төлбөр төлсөн" : "Төлбөр төлөөгүй"}</Text></View>
          <Pressable accessibilityRole="button" accessibilityLabel={o.id + ", дэлгэрэнгүй"} style={styles.detail}
            onPress={() => router.push({ pathname: "/order/[id]", params: { id: o.id } })}>
            <Text style={styles.detailText}>Дэлгэрэнгүй</Text><Icon name="chevron" size={16} color={colors.accentText} />
          </Pressable>
        </View>
        {pay && <Button title={orderActionTitle[pay]} onPress={() => router.push({ pathname: "/order/[id]", params: { id: o.id, pay } })} />}
        {!!map && <Button title={orderActionTitle.pickup} secondary onPress={() => void Linking.openURL(map).catch(() => setError("Газрын зураг нээж чадсангүй."))} />}
      </View>;
    })}
    {busy && !loaded && <Busy />}
    {loaded && !busy && !visible.length && !error && <EmptyState icon={filter === "all" ? "bag" : "box"}
      title={orders.length ? "Энэ төлөвт захиалга алга" : "Анхны захиалгаа эхлүүлээрэй"}
      description={more ? "Өмнөх захиалгуудаа ачаалж үргэлжлүүлэн шалгах боломжтой." : orders.length ? "Өөр төлөв сонгож захиалгуудаа хараарай." : "Сонгосон барааныхаа захиалга, төлбөр, хүргэлтийг эндээс хянана."}
      action={orders.length ? "Бүх захиалга" : "Бараа үзэх"} onPress={() => orders.length ? setFilter("all") : router.navigate("/")} />}
    {more && <Button title={busy ? "Ачаалж байна…" : "Өмнөх захиалгуудыг ачаалах"} secondary disabled={busy} onPress={() => void load(orders.length)} />}
    {more && <Text style={styles.footnote}>Шүүлтүүр нь одоогоор ачаалсан захиалгуудад үйлчилнэ.</Text>}
  </Page>;
}
export default function OrdersRoute() {
  const { customer } = useStore();
  const { filter } = useLocalSearchParams<{ filter?: string }>();
  const initialFilter = orderFilters.find(f => f.key === filter)?.key || "all";
  return <Orders key={(customer?.id || "guest") + initialFilter} initialFilter={initialFilter} />;
}
const createStyles = (colors: Palette) => StyleSheet.create({
  summary: { flexDirection: "row", alignItems: "center", gap: 12, padding: 16, backgroundColor: colors.accentSurface, borderRadius: 20 },
  summaryIcon: { width: 48, height: 48, alignItems: "center", justifyContent: "center", backgroundColor: colors.surface, borderRadius: 16 },
  heading: { fontSize: 17, fontWeight: "700", color: colors.ink }, muted: { fontSize: 12, color: colors.muted, lineHeight: 18 },
  filter: { minHeight: 44, borderRadius: 22, paddingHorizontal: 16, justifyContent: "center", backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.line },
  selectedFilter: { backgroundColor: colors.accentSurface, borderColor: colors.line }, filterText: { fontSize: 13, color: colors.muted, fontWeight: "600" },
  order: { padding: 16, borderRadius: 18, backgroundColor: colors.surface, gap: 10 },
  orderTop: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 8 },
  orderId: { fontSize: 14, fontWeight: "700", color: colors.ink },
  status: { backgroundColor: colors.subtle, paddingHorizontal: 9, paddingVertical: 5, borderRadius: 8 },
  statusText: { color: colors.muted, fontSize: 11, fontWeight: "600" },
  product: { fontSize: 14, lineHeight: 21, color: colors.ink },
  orderBottom: { borderTopWidth: 1, borderTopColor: colors.line, paddingTop: 12, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 },
  amount: { fontSize: 19, fontWeight: "800", color: colors.ink, fontVariant: ["tabular-nums"] },
  detail: { flexDirection: "row", alignItems: "center", gap: 4, minHeight: 44 }, detailText: { color: colors.accentText, fontWeight: "600", fontSize: 12 },
  footnote: { color: colors.muted, fontSize: 12, textAlign: "center", lineHeight: 18 },
});
