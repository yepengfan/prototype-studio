import { useNav } from "@prototype/runtime";
import { ActionButton, Panel } from "~/components";
import { useBox } from "../data";
import { Page } from "./page";

export function Done() {
  const { go } = useNav();
  const { items, price } = useBox();
  return (
    <Page>
      <Panel title="Your box is ready" description={`We pack it today. Total $${price}`}>
        <ul style={{ display: "grid", gap: 8, margin: "0 0 20px", padding: 0, listStyle: "none" }}>
          {items.filter((item) => item.count > 0).map((item) => (
            <li key={item.id}>{`${item.count} x ${item.name}`}</li>
          ))}
        </ul>
        <ActionButton tone="quiet" onClick={() => go("fill")}>
          Change the box
        </ActionButton>
      </Panel>
    </Page>
  );
}
