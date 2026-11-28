import AsyncStorage from "@react-native-async-storage/async-storage";
import { api, catalog } from "./api";
import { createHistory, pageProducts, recommendationHistoryKey, type HomeHistory } from "./home-feed-core";
import { mixHomeDeals } from "./home-deal-mix";
import type { Product } from "./types";

export type HomeResults = { products: Product[]; more: boolean; scope?: string; revalidate?: boolean; stale?: boolean };

export const recommendationHistory = createHistory("", {
  read: key => AsyncStorage.getItem(key),
  write: (key, data) => AsyncStorage.setItem(key, data),
  isCurrent: () => true,
}, recommendationHistoryKey);

export function createHomeVisit(owner: string) {
  let active = false;
  const syncAvailable = !!owner && process.env.EXPO_PUBLIC_HOME_HISTORY_SYNC_ENABLED === "1";
  const checkOwner = (history: HomeHistory & { owner: string }) => {
    if (history.owner !== owner) throw Error("Бүртгэл өөрчлөгдсөн байна.");
    return history;
  };
  const history = createHistory(owner, {
    read: key => AsyncStorage.getItem(key),
    write: (key, data) => active ? AsyncStorage.setItem(key, data) : undefined,
    isCurrent: () => active,
    fetch: syncAvailable ? () => api<HomeHistory & { owner: string }>("customer-home-history").then(checkOwner) : undefined,
    send: syncAvailable ? (owner, events, enabled) => api<HomeHistory & { owner: string }>("customer-home-history", { owner, events, enabled }).then(checkOwner) : undefined,
  });
  let ordered: Promise<HomeResults> | undefined;
  const viewed = new Set<string>();
  const read = () => ordered ??= Promise.all([catalog<HomeResults>("supplier-deals", { page: 1, pool: 1 }), history.load()])
    .then(([result, snapshot]) => result.scope === "home_deals_pool" ? { ...result, products: mixHomeDeals(result.products, snapshot) } : result)
    .catch(error => { ordered = undefined; throw error; });
  return {
    history,
    syncAvailable,
    setActive(value: boolean) { active = value; },
    async dealIds() { return new Set((await read()).products.map(product => product.id)); },
    async page(page: number, signal: AbortSignal): Promise<HomeResults> {
      const result = await read();
      if (signal.aborted) return { products: [], more: false };
      if (result.scope === "home_deals_pool") return { ...result, ...pageProducts(result.products, page) };
      return page === 1 ? result : catalog<HomeResults>("supplier-deals", { page }, signal);
    },
    see(products: Product[]) {
      const fresh = products.filter(product => !viewed.has(product.id));
      for (const product of fresh) viewed.add(product.id);
      if (fresh.length) history.mark(fresh);
    },
  };
}

export type HomeVisit = ReturnType<typeof createHomeVisit>;
