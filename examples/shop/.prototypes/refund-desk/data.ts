import { createData, useNav } from "@prototype/runtime";

export type Line = { sku: string; name: string; option: string; price: number; quantity: number };
export type Order = {
  id: string;
  customer: string;
  phone: string;
  placedAt: string;
  status: "paid" | "shipped" | "refunded";
  lines: Line[];
  refund?: { skus: string[]; reason: string };
};

export const statusText = { paid: "To ship", shipped: "Shipped", refunded: "Refunded" } as const;
export const reasons = ["Item damaged", "Wrong size", "Wrong item sent", "Changed their mind"];

export const useOrders = createData<Order[]>([
  {
    id: "SO-1042",
    customer: "Amelia Clarke",
    phone: "(212) 555-0142",
    placedAt: "Dec 26, 2:20 PM",
    status: "shipped",
    lines: [
      { sku: "MUG-01", name: "Handmade ceramic mug", option: "Mist blue / 12 oz", price: 32, quantity: 2 },
      { sku: "TRAY-03", name: "Walnut tray", option: "Medium", price: 58, quantity: 1 },
    ],
  },
  {
    id: "SO-1041",
    customer: "Noah Bennett",
    phone: "(312) 555-0141",
    placedAt: "Dec 26, 11:05 AM",
    status: "paid",
    lines: [{ sku: "LAMP-02", name: "Paper table lamp", option: "Warm white", price: 89, quantity: 1 }],
  },
  {
    id: "SO-1038",
    customer: "Olivia Martinez",
    phone: "(415) 555-0138",
    placedAt: "Dec 25, 8:47 PM",
    status: "shipped",
    lines: [{ sku: "BLKT-07", name: "Wool throw blanket", option: "Oatmeal / 50 x 70 in", price: 145, quantity: 1 }],
  },
  {
    id: "SO-1035",
    customer: "Priya Shah",
    phone: "(617) 555-0135",
    placedAt: "Dec 25, 9:12 AM",
    status: "refunded",
    lines: [{ sku: "VASE-11", name: "Glass vase", option: "Smoke grey", price: 42, quantity: 1 }],
    refund: { skus: ["VASE-11"], reason: "Item damaged" },
  },
]);

export const total = (lines: Line[]) => lines.reduce((sum, line) => sum + line.price * line.quantity, 0);
export const money = (value: number) => `$${value.toFixed(2)}`;

/** The order named in the address, so every page opens directly too. */
export function useOrder() {
  const [orders, setOrders] = useOrders();
  const { params } = useNav();
  const order = orders.find((item) => item.id === params.id) ?? orders[0];
  const update = (patch: Partial<Order>) => setOrders((all) => all.map((item) => (item.id === order.id ? { ...item, ...patch } : item)));
  return [order, update] as const;
}
