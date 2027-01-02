import { createData, useNav } from "@prototype/runtime";

export const ROOM = 8;

const things = [
  { id: "tea", name: "Mountain tea", price: 9, left: 14 },
  { id: "candle", name: "Beeswax candle", price: 12, left: 3 },
  { id: "spoon", name: "Olive wood spoon", price: 7, left: 20 },
];

const usePicked = createData<Record<string, number>>({ tea: 1 });

/** What lies in the box. The state "full" shows a box without room for more. */
export function useBox() {
  const [saved, setPicked] = usePicked();
  const picked: Record<string, number> = useNav().params.state === "full" ? { tea: 4, candle: 3, spoon: 1 } : saved;
  const items = things.map((thing) => ({ ...thing, count: picked[thing.id] ?? 0 }));
  const count = items.reduce((sum, item) => sum + item.count, 0);
  return {
    items,
    count,
    price: items.reduce((sum, item) => sum + item.count * item.price, 0),
    put: (id: string, next: number) => setPicked({ ...picked, [id]: next }),
  };
}
