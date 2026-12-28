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

export const statusText = { paid: "待发货", shipped: "已发货", refunded: "已退款" } as const;
export const reasons = ["商品破损", "尺码不合适", "发错商品", "不想要了"];

export const useOrders = createData<Order[]>([
  {
    id: "SO-1042",
    customer: "周雨桐",
    phone: "138 0013 8042",
    placedAt: "12月26日 14:20",
    status: "shipped",
    lines: [
      { sku: "MUG-01", name: "手作陶瓷杯", option: "雾蓝 / 350ml", price: 128, quantity: 2 },
      { sku: "TRAY-03", name: "胡桃木托盘", option: "中号", price: 219, quantity: 1 },
    ],
  },
  {
    id: "SO-1041",
    customer: "陈嘉言",
    phone: "139 0024 1041",
    placedAt: "12月26日 11:05",
    status: "paid",
    lines: [{ sku: "LAMP-02", name: "纸艺台灯", option: "暖白", price: 459, quantity: 1 }],
  },
  {
    id: "SO-1038",
    customer: "Olivia Martinez",
    phone: "137 0057 1038",
    placedAt: "12月25日 20:47",
    status: "shipped",
    lines: [{ sku: "BLKT-07", name: "羊毛盖毯", option: "燕麦色 / 130x180cm", price: 688, quantity: 1 }],
  },
  {
    id: "SO-1035",
    customer: "林越",
    phone: "136 0082 1035",
    placedAt: "12月25日 09:12",
    status: "refunded",
    lines: [{ sku: "VASE-11", name: "玻璃花瓶", option: "烟灰", price: 168, quantity: 1 }],
    refund: { skus: ["VASE-11"], reason: "商品破损" },
  },
]);

export const total = (lines: Line[]) => lines.reduce((sum, line) => sum + line.price * line.quantity, 0);
export const money = (value: number) => `¥${value.toFixed(2)}`;

/** The order named in the address, so every page opens directly too. */
export function useOrder() {
  const [orders, setOrders] = useOrders();
  const { params } = useNav();
  const order = orders.find((item) => item.id === params.id) ?? orders[0];
  const update = (patch: Partial<Order>) => setOrders((all) => all.map((item) => (item.id === order.id ? { ...item, ...patch } : item)));
  return [order, update] as const;
}
