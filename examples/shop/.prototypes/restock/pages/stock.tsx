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
        <Panel title="低库存" description="所有商品库存充足, 暂时不用补货.">
          <StockTag level="good">库存充足</StockTag>
        </Panel>
      </Page>
    );
  return (
    <Page>
      <Panel title="低库存" description="这些商品快卖完了.">
        <ul style={{ display: "grid", gap: 20, margin: 0, padding: 0, listStyle: "none" }}>
          {products.map((product) => (
            <li key={product.id} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
              <div style={{ display: "grid", justifyItems: "start", gap: 4 }}>
                <strong>{product.name}</strong>
                <StockTag level={product.ordered ? "good" : "low"}>{product.ordered ? `已补 ${product.ordered} 件` : `仅剩 ${product.left} 件`}</StockTag>
              </div>
              <ActionButton tone="quiet" aria-label={`补货 ${product.name}`} disabled={product.ordered > 0} onClick={() => go("request", { id: product.id })}>
                补货
              </ActionButton>
            </li>
          ))}
        </ul>
      </Panel>
    </Page>
  );
}
