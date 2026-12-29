import { useNav } from "@prototype/runtime";
import { ActionButton, Panel, StockTag } from "~/components";
import { useProduct } from "../data";
import { Page } from "./page";

export function Sent() {
  const { go } = useNav();
  const { product } = useProduct();
  return (
    <Page>
      <Panel title="Restock order sent" description={`${product.supplier} will confirm within 24 hours.`} actions={<StockTag level="good">Awaiting reply</StockTag>}>
        <div style={{ display: "grid", gap: 20 }}>
          <div>
            {product.name}, <strong>{product.ordered || 24} units</strong>
          </div>
          <ActionButton wide onClick={() => go("stock")}>
            Restock more
          </ActionButton>
        </div>
      </Panel>
    </Page>
  );
}
