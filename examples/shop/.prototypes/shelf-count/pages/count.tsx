import { useNav } from "@prototype/runtime";
import { ActionButton, Panel, QuantityStepper } from "~/components";
import { useShelf } from "../data";
import { Page } from "./page";

export function Count() {
  const { go } = useNav();
  const [items, setItems] = useShelf();
  return (
    <Page>
      <Panel title="Shelf 4" description="Count what is there. The numbers start with what the books say.">
        <ul style={{ display: "grid", gap: 20, margin: "0 0 20px", padding: 0, listStyle: "none" }}>
          {items.map((item) => (
            <li key={item.id} style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
              <strong>{item.name}</strong>
              <QuantityStepper label={item.name} value={item.counted} note={item.counted === item.expected ? undefined : `Books say ${item.expected}`} onChange={(counted) => setItems((all) => all.map((other) => (other.id === item.id ? { ...other, counted } : other)))} />
            </li>
          ))}
        </ul>
        <ActionButton onClick={() => go("saved")}>Save count</ActionButton>
      </Panel>
    </Page>
  );
}
