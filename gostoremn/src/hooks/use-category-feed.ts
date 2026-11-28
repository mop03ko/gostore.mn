import { useCallback, useEffect, useRef, useState } from "react";
import { catalog } from "@/lib/api";
import type { Product } from "@/lib/types";

type Lane = { query: string; page: number };
type Page = { products: Product[]; more: boolean };
type Session = {
  lanes: Lane[];
  shown: Set<string>;
  controller: AbortController;
  loading: boolean;
  paused: boolean;
};

export function useCategoryFeed(queries: readonly string[]) {
  const session = useRef<Session | null>(null);
  const [feed, setFeed] = useState({ items: [] as Product[], loading: true, error: "", more: true });

  const load = useCallback(async (manual = false) => {
    const current = session.current;
    if (!current || current.loading || !current.lanes.length || (current.paused && !manual)) return;
    current.loading = true;
    current.paused = false;
    setFeed(previous => ({ ...previous, loading: true, error: "" }));

    const items: Product[] = [];
    let error = "";
    // An empty or duplicate-only batch can be skipped without requesting every lane at once.
    for (let attempt = 0; attempt < 2 && current.lanes.length && !items.length; attempt++) {
      const lanes = current.lanes.splice(0, 2);
      const responses = await Promise.allSettled(lanes.map(({ query, page }) =>
        catalog<Page>("supplier-search", { q: query, page, limit: 12 }, current.controller.signal)));
      if (current.controller.signal.aborted) return;

      const products = responses.map((result, i) => {
        const lane = lanes[i];
        if (result.status === "rejected") {
          current.lanes.push(lane);
          return [];
        }
        if (result.value.more === true && lane.page < 100) current.lanes.push({ ...lane, page: lane.page + 1 });
        return result.value.products ?? [];
      });
      const rows = Math.max(...products.map(group => group.length));
      for (let i = 0; i < rows; i++) {
        for (const group of products) {
          const product = group[i];
          if (!product?.id || product.sellable === false || current.shown.has(product.id)) continue;
          current.shown.add(product.id);
          items.push(product);
        }
      }
      if (responses.every(result => result.status === "rejected")) {
        error = "Ангиллын барааг ачаалж чадсангүй.";
        break;
      }
    }
    current.loading = false;
    current.paused = !items.length && current.lanes.length > 0;
    setFeed(previous => ({ items: [...previous.items, ...items], loading: false, more: current.lanes.length > 0, error }));
  }, []);

  useEffect(() => {
    const lanes = [...new Set(queries)].map(query => ({ query, page: 1 }));
    for (let i = lanes.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [lanes[i], lanes[j]] = [lanes[j], lanes[i]];
    }
    const controller = new AbortController();
    session.current = { lanes, controller, shown: new Set(), loading: false, paused: false };
    void load();
    return () => controller.abort();
  }, [load, queries]);

  return { ...feed, load };
}
