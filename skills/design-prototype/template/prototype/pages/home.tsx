import { useItems } from "../data";

// Placeholder. Replace it with real components from the chosen design system.
export function Home() {
  const [items] = useItems();
  return items.map((item) => item.name).join(", ");
}
