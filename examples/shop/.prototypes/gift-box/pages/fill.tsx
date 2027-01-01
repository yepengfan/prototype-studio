import { useNav } from "@prototype/runtime";
import { ActionButton, Panel, StockTag } from "~/components";
import { QuantityStepper } from "../components/QuantityStepper/QuantityStepper";
import { ROOM, useBox } from "../data";
import { Page } from "./page";

export function Fill() {
  const { go } = useNav();
  const { items, count, price, put } = useBox();
  const room = ROOM - count;
  return (
    <Page>
      <Panel title="Fill your gift box" description={`${count} of ${ROOM} places taken`} actions={room === 0 && <StockTag level="good">Box is full</StockTag>}>
        <ul style={{ display: "grid", gap: 20, margin: 0, padding: 0, listStyle: "none" }}>
          {items.map((item) => (
            <li key={item.id} style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
              <div style={{ display: "grid" }}>
                <strong>{item.name}</strong>
                <span style={{ color: "var(--shop-muted)" }}>{`$${item.price} each`}</span>
              </div>
              <QuantityStepper label={item.name} value={item.count} max={Math.min(item.left, item.count + room)} note={item.count === item.left ? `Only ${item.left} left` : undefined} onChange={(next) => put(item.id, next)} />
            </li>
          ))}
        </ul>
      </Panel>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
        <strong>{`Total $${price}`}</strong>
        <ActionButton disabled={count === 0} onClick={() => go("done")}>
          Finish the box
        </ActionButton>
      </div>
    </Page>
  );
}
