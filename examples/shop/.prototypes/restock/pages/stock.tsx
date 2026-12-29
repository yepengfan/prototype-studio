import { useNav } from "@prototype/runtime";
import { ActionButton, Panel, StockTag } from "~/components";
import { useProducts } from "../data";
import { Page } from "./page";

export function Stock() {
  const { go, params } = useNav();
  const [products] = useProducts();
  if (params.state === "clear")
    return (
      <Page>
        <Panel title="Low stock" description="Everything is well stocked. Nothing to order right now.">
          <StockTag level="good">Fully stocked</StockTag>
        </Panel>
      </Page>
    );
  return (
    <Page>
      <Panel title="Low stock" description="These products are about to sell out.">
        <ul style={{ display: "grid", gap: 20, margin: 0, padding: 0, listStyle: "none" }}>
          {products.map((product) => (
            <li key={product.id} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
              <div style={{ display: "grid", justifyItems: "start", gap: 4 }}>
                <strong>{product.name}</strong>
                <StockTag level={product.ordered ? "good" : "low"}>{product.ordered ? `${product.ordered} ordered` : `Only ${product.left} left`}</StockTag>
              </div>
              <ActionButton tone="quiet" aria-label={`Restock ${product.name}`} disabled={product.ordered > 0} onClick={() => go("request", { id: product.id })}>
                Restock
              </ActionButton>
            </li>
          ))}
        </ul>
      </Panel>
    </Page>
  );
}
