export const PAGE_SIZE = 25;

/** Supabase range endpoints are inclusive, so request one sentinel row. */
export function getPageRange(page: number): [from: number, through: number] {
  const from = (page - 1) * PAGE_SIZE;
  return [from, from + PAGE_SIZE];
}

export function getPageWindow<T>(rows: readonly T[]): { items: T[]; hasNextPage: boolean } {
  return {
    items: rows.slice(0, PAGE_SIZE),
    hasNextPage: rows.length > PAGE_SIZE,
  };
}
