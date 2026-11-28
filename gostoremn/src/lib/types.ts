import type { CargoTariff } from "./cargo-tariff";

export type Customer = {
  cargo_id?: string;
  pin_enabled?: boolean;
  login_phone?: string;
  email_login?: boolean;
  id: string;
  name: string;
  email: string;
  phone: string;
  address: string;
};
export type Discount = { current_mnt: number; was_mnt: number; percent: number; expires: number };
export type Offers = { expires: number; promotions: { name: string }[] };
export type Variant = {
  card_discount?: Discount | null;
  id: string;
  label: string;
  cny: number | null;
  stock: number | null;
  image?: string;
};
export type Product = {
  new_year_deal?: boolean;
  dress_similarity?: boolean;
  card_discount?: Discount | null;
  offers?: Offers;
  price_status?: string;
  id: string;
  name: string;
  original_name?: string;
  image: string;
  images?: string[];
  cny: number | null;
  mnt: number | null;
  approx_mnt?: number;
  sellable?: boolean;
  min_qty: number;
  step: number;
  variants: Variant[];
  vendor_id?: string;
  vendor_name?: string;
  shop_rating?: number | null;
  brand?: string;
  brand_id?: string;
  official_shop_id?: string;
  ship_from?: string;
  ships_48h?: boolean;
  description?: string;
  attributes?: { name: string; value: string }[];
};
export type CartLine = {
  id: string;
  sku: string;
  name: string;
  image: string;
  variant: string;
  qty: number;
  cny: number;
  min_qty: number;
  step: number;
  stock: number | null;
};
export type PickupLocation = { location: string; city: string; name: string; address: string; phone: string; hours: string };
export type Shipping = {
  pickup_locations?: PickupLocation[];
  cargo_tariff?: CargoTariff;
  cny_rate: number;
  service_percent: number;
  service_fee_mnt: number;
  image_search_enabled: boolean;
  pickup?: { name: string; address: string; phone: string; hours: string };
};
export type Quote = {
  total: number;
  breakdown: Record<string, number>;
  goods_cny: number;
  domestic_cny: number;
  vendors: number;
  cny_rate: number;
  service_percent: number;
  service_fee_mnt: number;
  domestic_later: boolean;
  payment_window_hours: number;
};
export type PricedLine = CartLine & { unit_cny: number; goods_cny: number };
export type Invoice = {
  state: string;
  qr_image?: string;
  urls?: { name: string; description: string; link: string; logo?: string }[];
};
export type OrderAction = "initial" | "freight" | "pickup";
export type Order = {
  customer_action?: OrderAction | null;
  parcel_progress?: { arrived: number; total: number; parcels: { number: string; arrived: boolean; names: string[] }[] };
  shipment_parent?: string;
  remaining_status?: string;
  shipment_parts?: {
    id: string;
    parent_id: string;
    remainder: boolean;
    status: string;
    unit: "parcel" | "item";
    arrived?: boolean;
    action?: OrderAction | null;
    names?: string[];
    pickup_warehouse?: { name: string; address: string };
    quantity: number;
    numbers: string[];
    billing: { due: number; finalized: boolean };
  }[];
  type?: string;
  id: string;
  title: string;
  status: string;
  amount: number;
  paid: boolean;
  demo: boolean;
  created: string;
  payment_due?: string;
  cancel_reason?: string;
  items?: PricedLine[];
  invoice?: Invoice;
  history?: { status: string; at: string }[];
  fulfillment?: { method: string };
  pickup_warehouse?: Shipping["pickup"];
  cargo?: {
    measurement?: { weight_kg: number; volume_m3: number };
    pickup_code?: string;
    issue_count?: number;
    photos?: { id: string; warehouse_name: string }[];
    freight_invoice?: Invoice;
    billing?: {
      finalized: boolean;
      total: number;
      paid: number;
      due: number;
      refund_due?: number;
      breakdown: Record<string, number>;
    };
  };
};
export type Address = {
  id: string;
  label: string;
  recipient: string;
  phone: string;
  address: string;
  is_default: boolean;
};
export type Notice = {
  id: number;
  order_id: string;
  kind: string;
  message: string;
  created: string;
  read_at: string | null;
};
// Admin-written GOStore message (service notice or promotion); links are gostore.mn paths.
export type CustomerMessage = {
  id: number;
  kind: "service" | "promo";
  title: string;
  body: string;
  link: string;
  created: string;
  read_at: string | null;
};
