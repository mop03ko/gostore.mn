import type { Order, OrderAction } from "./types";

export const orderActionTitle: Record<OrderAction,string> = {
  initial: "Төлбөрөө үргэлжлүүлэх",
  freight: "Карго төлөх",
  pickup: "Авах салбарын байршил харах",
};

export function orderAction(order: Order, now = Date.now()): OrderAction | null {
  if (order.customer_action === "initial" && order.payment_due && !(Date.parse(order.payment_due) > now)) return null;
  return order.customer_action ?? null;
}

export function pickupMap(warehouse?: { address: string }) {
  const address = warehouse?.address.trim();
  return address ? "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(address) : "";
}

export function shipmentProgress(order: Order) {
  if (order.status === "cancelled") return "";
  const parts = order.shipment_parts ?? [];
  if (parts.length) {
    if (!parts.some(part => part.arrived !== undefined)) return "";
    const boxes = parts.every(part => part.unit === "parcel");
    const count = (part: typeof parts[number]) => boxes ? part.numbers.length || part.quantity : 1;
    const total = parts.reduce((sum, part) => sum + count(part), 0);
    const arrived = parts.reduce((sum, part) => sum + (part.arrived ? count(part) : 0), 0);
    return total ? `${total}-аас ${arrived} ${boxes ? "илгээмж" : "хэсэг"} авах салбарт ирсэн` : "";
  }
  const progress = order.parcel_progress;
  return progress ? `${progress.total}-аас ${progress.arrived} илгээмж Эрээнд ирсэн` : "";
}
export const orderFilters = [
  { key: "all", label: "Бүгд" },
  { key: "unpaid", label: "Төлбөр хүлээж буй" },
  { key: "active", label: "Явцад байгаа" },
  { key: "completed", label: "Дууссан" },
  { key: "cancelled", label: "Цуцлагдсан" },
] as const;
export type OrderFilter = typeof orderFilters[number]["key"];
export function matchesOrderFilter(order: Order, filter: OrderFilter) {
  if (filter === "all") return true;
  if (filter === "completed" || filter === "cancelled") return order.status === filter;
  if (["completed", "cancelled"].includes(order.status)) return false;
  const unpaid = orderAction(order) === "freight" || order.shipment_parts?.some(part => part.action === "freight")
    || (order.type !== "forwarding" && !order.paid);
  return filter === "unpaid" ? unpaid : !unpaid;
}
export const statusName = (s: string) =>
  ({
    new: "Шинэ",
    reviewing: "Шалгаж байна",
    quoted: "Төлбөр хүлээж байна",
    confirmed: "Баталгаажсан",
    shipping: "Хятадад тээвэрлэж байна",
    erenhot: "Эрээнд ирсэн",
    erenhot_ready: "Эрээнээс гарахад бэлэн",
    erenhot_dispatched: "Эрээнээс гарсан",
    zamyn_uud: "Замын-Үүдэд ирсэн",
    ulaanbaatar: "Авах салбарт ирсэн",
    ulaanbaatar_unsorted: "Агуулахад ангилж байна",
    ready_pickup: "Ирж авахад бэлэн",
    ready_delivery: "Хүргэлтэд бэлэн",
    out_for_delivery: "Хүргэлтэд гарсан",
    completed: "Дууссан",
    cancelled: "Цуцлагдсан",
  })[s] || s;
export const partName = (s: string) =>
  ({
    goods_mnt: "Барааны үнэ",
    domestic_mnt: "Хятад доторх хүргэлт",
    service_mnt: "Үйлчилгээний хураамж",
    cargo_mnt: "Карго тээвэр",
    delivery_mnt: "Улаанбаатар хүргэлт",
    discount_mnt: "Хөнгөлөлт",
    insurance_mnt: "Даатгал",
    other_mnt: "Бусад",
  })[s] || s;
export const dateText = (v: string) =>
  new Date(v).toLocaleString("en-GB", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
