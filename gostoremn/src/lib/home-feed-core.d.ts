export type HomeHistory = { seen: Record<string, number>; opened: Record<string, { at: number; name: string }>; enabled?: boolean };
export type HomeEvent = { id: string; at: number; name?: string; opened_at?: number };
type Item = { id: string; name?: string };
export type HomeHistoryStore = {
  load(): Promise<HomeHistory>;
  mark(products: Item[], opened?: boolean): void;
  flush(): Promise<void>;
  setSync(enabled: boolean): Promise<void>;
  syncEnabled(): boolean;
  current(): HomeHistory;
};
export function createHistory(owner: string, io: {
  read(key: string): string | null | Promise<string | null>;
  write(key: string, data: string): void | Promise<void>;
  isCurrent(): boolean;
  fetch?(): Promise<HomeHistory>;
  send?(owner: string, events: HomeEvent[], enabled?: boolean): Promise<HomeHistory>;
}, key?: string): HomeHistoryStore;
export function mergeHistory(sources: HomeHistory[], now?: number): HomeHistory;
export function orderProducts<T extends Item>(products: T[], seen: Record<string, number>, now?: number, random?: () => number): T[];
export function pageProducts<T>(products: T[], page: number): { products:T[]; page:number; more:boolean };
export const recommendationHistoryKey: string;
export function nextUnseenRecommendations<T extends Item & { mnt?: number | null; approx_mnt?: number | null; sellable?: boolean }>(
  fetchPage: (page: number) => Promise<{ products: T[]; more?: boolean }>, page: number,
  recent: () => HomeHistory['seen'], displayed: Set<string>, cancelled: () => boolean,
): Promise<{ products: T[]; page: number; more: boolean } | null>;
