import { useCallback, useEffect, useRef, useState } from "react";
import { Alert, AppState, Linking, Platform } from "react-native";
import { PaymentSheet } from "@/components/payment-sheet";
import { router, useFocusEffect, useLocalSearchParams } from "expo-router";
import { api } from "@/lib/api";
import { bankLink } from "@/lib/cart";
import { useStore } from "@/lib/store";
import type { Order } from "@/lib/types";
import { statusName, partName, dateText, orderAction, orderActionTitle, pickupMap, shipmentProgress } from "@/lib/orders";
import {
  Page,
  Card,
  Title,
  Copy,
  Row,
  Button,
  Busy,
  ErrorBox,
  money,
} from "@/components/ui";
export default function OrderRoute() {
  const { customer } = useStore(),
    { id } = useLocalSearchParams<{ id: string }>();
  return <OrderScreen key={(customer?.id || "guest") + ":" + id} />;
}
function OrderScreen() {
  const { id, pay } = useLocalSearchParams<{ id: string; pay?: string }>(),
    { customer, qpay } = useStore();
  const [order, setOrder] = useState<Order | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const [payment, setPayment] = useState<"initial" | "freight" | null>(pay === "initial" || pay === "freight" ? pay : null);
  const [now, setNow] = useState(Date.now);
  const locked = useRef(false),
    bankOpened = useRef(false);
  const load = useCallback(
    async (action = "order-get") => {
      if (locked.current) return;
      locked.current = true;
      setBusy(true);
      try {
        const r = await api<{ order: Order }>(action, { id });
        setOrder(r.order);
        if (action === "order-cancel") {
          setPayment(null);
          setError(r.order.status === "cancelled" ? "" : r.order.paid
            ? "Төлбөр баталгаажсан тул захиалга цуцлагдах боломжгүй."
            : r.order.payment_review === "partial_payment"
              ? "Хэсэгчилсэн төлбөр орсон байна. Тусламжийн хэсгээр холбогдоно уу."
              : "Захиалгын төлөв өөрчлөгдсөн байна. Дахин шалгана уу.");
        } else {
          setError("");
        }
      } catch (e) {
        setError((e as Error).message);
        if (action === "order-cancel") {
          setPayment(null);
          try {
            const r = await api<{ order: Order }>("order-get", { id });
            setOrder(r.order);
            if (r.order.status === "cancelled") setError("");
          } catch {
            // Keep the cancellation error when the refreshed status is unavailable.
          }
        }
      } finally {
        locked.current = false;
        setBusy(false);
      }
    },
    [id],
  );
  useFocusEffect(
    useCallback(() => {
      if (!customer) return;
      void load();
      const listener = AppState.addEventListener("change", (state) => {
        if (state === "active" && bankOpened.current) {
          bankOpened.current = false;
          void load("payment-check");
        }
      });
      return () => listener.remove();
    }, [customer, load]),
  );
  const deadline = order?.payment_due ? Date.parse(order.payment_due) : 0;
  const timedPayment = !!order?.invoice && !order.paid && order.status === "quoted" && !!deadline;
  const expired = timedPayment && now >= deadline;
  useEffect(() => {
    if (!timedPayment) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [timedPayment]);
  useEffect(() => {
    if (!expired) return;
    const timer = setTimeout(() => void load(), 0);
    return () => clearTimeout(timer);
  }, [expired, load]);
  async function open(link: string) {
    const safe = bankLink(link);
    if (!safe) {
      setError("Банкны холбоос буруу.");
      return;
    }
    try {
      bankOpened.current = true;
      await Linking.openURL(safe);
    } catch {
      bankOpened.current = false;
      setError(
        "Банкны апп нээгдсэнгүй. Тухайн апп суусан эсэхийг шалгана уу, эсвэл QR ашиглана уу.",
      );
    }
  }
  if (!customer)
    return (
      <Page>
        <Button title="Нэвтрэх" onPress={() => router.push("/login")} />
      </Page>
    );
  const bill = order?.cargo?.billing;
  const action = order && orderAction(order, now);
  const pickup = action === "pickup" ? pickupMap(order?.pickup_warehouse) : "";
  const initialDue = (order?.customer_action === undefined || action === "initial") &&
    order?.type !== "forwarding" && !order?.demo && !order?.paid && order?.status === "quoted" && !expired;
  const freightDue = order?.customer_action === undefined
    ? !!(order && (order.paid || order.type === "forwarding") && bill?.finalized && bill.due > 0)
    : action === "freight";
  function openMap(link: string) {
    void Linking.openURL(link).catch(() => setError("Газрын зураг нээж чадсангүй."));
  }
  const seconds = Math.max(0, Math.ceil((deadline - now) / 1000));
  function startPayment(kind: "initial" | "freight") {
    setPayment(kind);
    if (!(kind === "freight" ? order?.cargo?.freight_invoice : order?.invoice)) void load(kind === "freight" ? "freight-invoice" : "invoice");
  }
  function confirmCancellation() {
    const title = "Захиалгаа цуцлах уу?";
    const message = order?.id + " захиалгыг төлбөр орсон эсэхийг шалгасны дараа цуцална.";
    if (Platform.OS === "web") {
      if (globalThis.confirm(title + "\n" + message)) void load("order-cancel");
      return;
    }
    Alert.alert(title, message, [
      { text: "Үгүй", style: "cancel" },
      { text: "Захиалга цуцлах", style: "destructive", onPress: () => void load("order-cancel") },
    ]);
  }
  return (
    <Page>
      {order && payment && (payment === "initial" ? initialDue : freightDue) && (
        <PaymentSheet key={payment} orderId={order.id} freight={payment === "freight"}
          invoice={payment === "initial" ? order.invoice : order.cargo?.freight_invoice}
          amount={payment === "initial" ? order.amount : bill!.due} busy={busy} error={error}
          remaining={payment === "initial" && timedPayment ? Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0") : ""}
          onClose={() => setPayment(null)} onOpen={open} onCheck={() => void load("payment-check")}
          onInvoice={() => startPayment(payment)}
          onCancelOrder={payment === "initial" && order.customer_can_cancel ? confirmCancellation : undefined} />
      )}
      <ErrorBox message={error} retry={() => void load()} />
      {busy && <Busy />}
      {order && (
        <>
          <Card>
            <Title>{order.id}</Title>
            <Row label="Төлөв" value={statusName(order.status)} />
            <Row
              label="Эхний төлбөр"
              value={order.shipment_parent ? "Үндсэн захиалгад бүртгэсэн" : order.type === "forwarding" ? "Барааг өөрөө худалдан авсан" : order.paid ? "Төлсөн" : "Төлөөгүй"}
            />
            {order.shipment_parent ? <Copy>{order.shipment_parent} захиалгын тусдаа илгээж буй хэсэг. Барааны төлбөрийг давхар тооцохгүй.</Copy> : order.type === "forwarding" ? <Copy>Өөрөө худалдан авсан бараа. Зөвхөн тээврийн төлбөрийг GOStore-д төлнө.</Copy> : <Row label="Захиалгын дүн" value={money(order.amount)} />}
            <Copy>{dateText(order.created)}</Copy>
            {!!order.payment_due && !order.paid && order.status === "quoted" && (
              <Copy>Төлөх хугацаа: {dateText(order.payment_due)}</Copy>
            )}
            <Button
              title="Төлөв шинэчлэх"
              secondary
              disabled={busy}
              onPress={() => void load()}
            />
          </Card>
          {!!order.shipment_parts?.length && (
            <Card>
              <Title>{shipmentProgress(order) || "Захиалгын хэсгүүд"}</Title>
              <Copy>Барааны төлбөрийг үндсэн захиалгад нэг удаа, тээврийн төлбөрийг хэсэг бүрд тусад нь тооцно. Хэсгээ нээж явц, зураг, төлбөрөө харна уу.</Copy>
              {order.shipment_parts.map((part) => {
                const map = part.action === "pickup" ? pickupMap(part.pickup_warehouse) : "";
                return (
                <Card key={part.id}>
                  <Title>{part.names?.join(" · ") || part.numbers.join(", ") || part.id}</Title>
                  {part.remainder && <Copy>Үлдсэн хэсэг</Copy>}
                  <Row label="Төлөв" value={statusName(part.status)} />
                  <Row label={part.unit === "parcel" ? "Хайрцаг" : "Тоо ширхэг"} value={String(part.quantity)} />
                  {!!part.numbers.length && <Copy>{part.numbers.join("\n")}</Copy>}
                  <Row label="Төлөх үлдэгдэл" value={money(part.billing.due)} />
                  {part.id !== order.id && part.action === "freight" && qpay && <Button title={orderActionTitle.freight} onPress={() => router.push({ pathname: "/order/[id]", params: { id: part.id, pay: "freight" } })} />}
                  {part.id !== order.id && !!map && <Button title={orderActionTitle.pickup} secondary onPress={() => openMap(map)} />}
                  {part.id !== order.id && <Button title="Хэсгийг харах" secondary onPress={() => router.push({ pathname: "/order/[id]", params: { id: part.id } })} />}
                </Card>
                );
              })}
            </Card>
          )}
          {order.parcel_progress && <Card>
            <Title>{shipmentProgress(order)}</Title>
            {order.parcel_progress.parcels.map(parcel => <Card key={parcel.number}>
              <Title>{parcel.names.join(" · ") || parcel.number}</Title>
              <Copy>{parcel.arrived ? "Эрээнд ирсэн" : "Эрээнд ирээгүй"}{parcel.names.length ? " · " + parcel.number : ""}</Copy>
            </Card>)}
          </Card>}
          {timedPayment && <Copy>{expired
            ? "Төлөх хугацаа дууссан. Төлбөрийн төлөвийг шалгаж байна."
            : `Төлөх хугацаа: ${Math.floor(Math.max(0, Math.ceil((deadline-now)/1000))/60)}:${String(Math.max(0, Math.ceil((deadline-now)/1000))%60).padStart(2,"0")} · Хугацаандаа төлөөгүй захиалга автоматаар цуцлагдана.`}</Copy>}
          {order.cancel_reason === "payment_timeout" && <Copy>Төлбөрийн хугацаа дууссан тул захиалга цуцлагдсан. Сагсаа дахин шалгаж захиална уу.</Copy>}
          {order.cancel_reason === "customer_cancelled" && <Copy>Та захиалгаа цуцалсан.</Copy>}
          {order.payment_review === "late_payment" && <Copy>Цуцалсны дараа төлбөр бүртгэгдсэн байна. Тусламжийн хэсгээр холбогдоно уу.</Copy>}
          {order.items?.map((i) => (
            <Card key={i.id + i.sku}>
              <Copy>
                {i.name}
                {"\n"}
                {i.variant} · {i.qty} ш
              </Copy>
              {order.type !== "forwarding" && <Row label="Барааны дүн" value={"¥" + i.goods_cny?.toFixed(2)} />}
            </Card>
          ))}
          {initialDue && <Button title={orderActionTitle.initial} disabled={busy || (!qpay && !order.invoice)} onPress={() => startPayment("initial")} />}
          {order.customer_can_cancel && <Button title="Захиалга цуцлах" secondary disabled={busy} onPress={confirmCancellation} />}
          {order.paid && order.status !== "cancelled" && (
            <Copy>
              Таны төлбөр баталгаажсан. Нийлүүлэгчийн худалдан авалт,
              тээвэрлэлтийн явц захиалгын төлөвөөр шинэчлэгдэнэ.
            </Copy>
          )}
          {bill && (
            <Card>
              <Title>
                {bill.finalized ? "Эцсийн тооцоо" : "Одоогийн тооцоо"}
              </Title>
              {Object.entries(bill.breakdown).map(([k, v]) => (
                <Row key={k} label={partName(k)} value={money(v)} />
              ))}
              <Row label="Нийт" value={money(bill.total)} />
              <Row label="Төлсөн" value={money(bill.paid)} />
              <Row label="Үлдэгдэл" value={money(bill.due)} />
              {!!bill.refund_due && (
                <Row label="Буцаан олгох дүн" value={money(bill.refund_due)} />
              )}
              {!bill.finalized && (
                <Copy>
                  Бодит жин, эзлэхүүнээр карго болон хүргэлтийн эцсийн төлбөр
                  нэмэгдэнэ.
                </Copy>
              )}
            </Card>
          )}
          {order.cargo?.measurement && (
            <Card>
              <Row
                label="Бодит жин"
                value={order.cargo.measurement.weight_kg + " кг"}
              />
              <Row
                label="Эзлэхүүн"
                value={order.cargo.measurement.volume_m3 + " м³"}
              />
            </Card>
          )}
          {freightDue && <Button title={orderActionTitle.freight} disabled={busy || (!qpay && !order.cargo?.freight_invoice)} onPress={() => startPayment("freight")} />}
          {!!order.cargo?.pickup_code && (
            <Card>
              <Title>Авах код: {order.cargo.pickup_code}</Title>
              <Copy>
                {order.pickup_warehouse?.name}
                {"\n"}
                {order.pickup_warehouse?.address}
              </Copy>
              {!!pickup && <Button title={orderActionTitle.pickup} secondary onPress={() => openMap(pickup)} />}
            </Card>
          )}
          {!!order.cargo?.issue_count && (
            <Copy>
              Захиалгад тодруулах асуудал байна. Тусламжийн хэсгээр холбогдоно
              уу.
            </Copy>
          )}
          <Card>
            <Title>Захиалгын явц</Title>
            {order.history?.map((h, n) => (
              <Row
                key={n}
                label={statusName(h.status)}
                value={dateText(h.at)}
              />
            ))}
          </Card>
          <Button
            title="Тусламж авах"
            secondary
            onPress={() => router.push("/help")}
          />
        </>
      )}
    </Page>
  );
}
