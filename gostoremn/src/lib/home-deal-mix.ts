import { mergeHistory, orderProducts, type HomeHistory } from "./home-feed-core";
import type { Product } from "./types";

// Deal cards carry translated and original titles, without a department field.
const departments = [
  /\b(bab(?:y|ies)|infants?|newborn|toddlers?|kids?|children|toys?|building blocks|dolls?)\b|婴儿|宝宝|儿童|玩具|积木|童装/u,
  /\b(car seat|car mount|dashboard|steering wheel|parking sign|automotive|windshield|motorcycle)\b|汽车|车载|摩托车|停车牌/u,
  /\b(pliers|screwdrivers?|power drills?|wrenches|soldering|welding|tool ?(?:box|bags?|sets?))\b|钳|螺丝刀|电钻|扳手|五金|工具箱|工具包/u,
  /\b(headphones?|earbuds?|earphones?|bluetooth|phone (?:cases?|holders?)|smart ?watch|usb|keyboards?|speakers?|power banks?|chargers?|tablets?|laptops?|monitors?|microphones?|cameras?)\b|耳机|手机壳|充电|键盘|蓝牙|数据线|电脑/u,
  /\b(sneakers?|boots?|slippers?|sandals?|shoes?|loafers?|trainers?)\b|运动鞋|拖鞋|凉鞋|皮鞋|靴|板鞋/u,
  /\b(camping|fishing|bait|reels?|hiking|tent|yoga mats?|dumbbells?|bicycles?)\b|钓鱼|鱼竿|路亚|露营|帐篷|户外折叠|瑜伽垫|哑铃/u,
  /\b(jackets?|coats?|sweaters?|shirts?|sweatshirts?|hoodies?|cardigans?|dresses|dress|jeans|pants|leggings|underwear|socks?|skirts?|outerwear|clothing)\b|卫衣|外套|羽绒服|棉服|毛衣|衬衫|连衣裙|牛仔裤|裤|袜|睡衣/u,
  /\b(earrings?|necklaces?|bracelets?|jewelry|jewellery|handbags?|backpacks?|luggage|wallets?|crossbody)\b|耳环|项链|手链|首饰|女包|男包|背包|钱包|行李箱/u,
  /\b(skin ?care|cosmetics?|makeup|perfume|lipstick|shampoo|face creams?|nail polish)\b|护肤|化妆|香水|口红|洗发|美甲/u,
  /\b(pet|dogs?|cats?|aquarium)\b|宠物|猫砂|狗窝|鱼缸/u,
  /\b(kitchen|air fryers?|plates?|tableware|storage|organizers?|cleaning|bedding|curtains?|furniture|decor|lamps?|lights?|cushions?|chairs?|bathroom)\b|厨房|收纳|餐具|空气炸锅|清洁|家居|床品|窗帘|抱枕|灯具/u,
  /\b(stationery|notebooks?|pens?|markers?|sticky notes?|office supplies)\b|文具|笔记本|记事本|便签/u,
];

function department(product: Product): number | "holiday" {
  if (product.new_year_deal) return "holiday";
  const title = `${product.name} ${product.original_name ?? ""}`.toLowerCase();
  return departments.findIndex(pattern => pattern.test(title));
}

function interleave(products: Product[]): Product[] {
  const groups = new Map<ReturnType<typeof department>, Product[]>();
  // Popping the buckets preserves each category's original ordering.
  for (let index = products.length - 1; index >= 0; index--) {
    const product = products[index];
    const key = department(product);
    const bucket = groups.get(key);
    if (bucket) bucket.push(product);
    else groups.set(key, [product]);
  }
  const result: Product[] = [];
  while (groups.size) {
    for (const [key, bucket] of groups) {
      result.push(bucket.pop()!);
      if (!bucket.length) groups.delete(key);
    }
  }
  return result;
}

export function mixHomeDeals(products: Product[], history: HomeHistory): Product[] {
  const now = Math.floor(Date.now() / 1000);
  const { seen } = mergeHistory([history], now);
  const ordered = orderProducts(products, seen, now);
  const firstSeen = ordered.findIndex(product => Object.hasOwn(seen, product.id));
  if (firstSeen < 0) return interleave(ordered);

  const result = interleave(ordered.slice(0, firstSeen));
  let remaining: Product[] = [];
  let day = -1;
  for (const product of ordered.slice(firstSeen)) {
    const seenDay = Math.floor(seen[product.id] / 86400);
    if (seenDay !== day) {
      result.push(...interleave(remaining));
      remaining = [];
      day = seenDay;
    }
    remaining.push(product);
  }
  return result.concat(interleave(remaining));
}
