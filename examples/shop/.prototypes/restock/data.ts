import { createData, useNav } from "@prototype/runtime";

export const suppliers = ["Clayworks Studio", "Nordic Woodcraft", "Local warehouse"];

export const useProducts = createData([
  { id: "mug", name: "Handmade ceramic mug", left: 3, ordered: 0, supplier: suppliers[0] },
  { id: "tray", name: "Walnut tray", left: 5, ordered: 0, supplier: suppliers[1] },
  { id: "lamp", name: "Paper table lamp", left: 2, ordered: 0, supplier: suppliers[2] },
]);

export function useProduct() {
  const [products, setProducts] = useProducts();
  const { params } = useNav();
  const product = products.find((item) => item.id === params.id) ?? products[0];
  const order = (ordered: number, supplier: string) => setProducts((all) => all.map((item) => (item.id === product.id ? { ...item, ordered, supplier } : item)));
  return { product, order };
}
