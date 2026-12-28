import { useNav } from "@prototype/runtime";
import { ActionButton, Panel, StockTag } from "~/components";
import { useProduct } from "../data";
import { Page } from "./page";

export function Sent() {
  const { go } = useNav();
  const { product } = useProduct();
  return (
    <Page>
      <Panel title="补货单已提交" description={`${product.supplier} 会在 24 小时内确认.`} actions={<StockTag level="good">等待确认</StockTag>}>
        <div style={{ display: "grid", gap: 20 }}>
          <div>
            {product.name}, <strong>{product.ordered || 24} 件</strong>
          </div>
          <ActionButton wide onClick={() => go("stock")}>
            继续补货
          </ActionButton>
        </div>
      </Panel>
    </Page>
  );
}
