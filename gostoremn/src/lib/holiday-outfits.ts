import type { Product } from "./types";

export const holidayOutfitGroups = [
  { id: "women", title: "Эмэгтэй гоёлын даашинз", query: "女士晚礼服连衣裙", garment: /\b(dress(?:es)?|gowns?)\b|连衣裙|礼服裙/iu },
  { id: "men", title: "Эрэгтэй гоёлын хослол", query: "男士礼服西装套装", garment: /\b(suits?|tuxedos?)\b|西装|西服/iu },
] as const;

const customOrRental = /\b(made to measure|made to order|custom[- ]made|rental|for rent|sewing patterns?|fabric by the (?:yard|meter))\b|出租|租赁|量身定制|量身定做|来图定制|服装纸样|面料小样/iu;

export function matchesHolidayOutfit(product: Product, group: typeof holidayOutfitGroups[number]): boolean {
  if (!/^tb-\d{5,20}$/.test(product.id) || !product.image || product.sellable === false || product.price_status === "unavailable" || !(Number(product.mnt || product.approx_mnt) > 0)) return false;
  const title = `${product.name} ${product.original_name ?? ""}`;
  return !customOrRental.test(title) && group.garment.test(title);
}

export function holidayOutfitCards(products: Product[], group: typeof holidayOutfitGroups[number], used: Set<string>): Product[] {
  const result: Product[] = [];
  for (const product of products) {
    if (result.length >= 12) break;
    if (used.has(product.id) || !matchesHolidayOutfit(product, group)) continue;
    used.add(product.id);
    result.push(product);
  }
  return result;
}
