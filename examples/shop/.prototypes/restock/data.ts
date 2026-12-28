import { createData, useNav } from "@prototype/runtime";

export const suppliers = ["景德镇陶坊", "北欧木作", "本地仓库"];

export const useProducts = createData([
  { id: "mug", name: "手作陶瓷杯", left: 3, ordered: 0, supplier: suppliers[0] },
  { id: "tray", name: "胡桃木托盘", left: 5, ordered: 0, supplier: suppliers[1] },
  { id: "lamp", name: "纸艺台灯", left: 2, ordered: 0, supplier: suppliers[2] },
]);

export function useProduct() {
  const [products, setProducts] = useProducts();
  const { params } = useNav();
  const product = products.find((item) => item.id === params.id) ?? products[0];
  const order = (ordered: number, supplier: string) => setProducts((all) => all.map((item) => (item.id === product.id ? { ...item, ordered, supplier } : item)));
  return { product, order };
}
