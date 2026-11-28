import type { Product, Variant } from "./types";

export function guide(product?: Product): string[];
export function facts(product?: Product, variant?: Variant | string, stale?: boolean): { pack: string; stock: string };
