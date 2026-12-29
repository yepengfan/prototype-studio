import { useState } from "react";
import { useNav } from "@prototype/runtime";
import { ActionButton, Panel, StockTag, TextField } from "~/components";
import { suppliers, useProduct } from "../data";
import { Page } from "./page";

export function Request() {
  const { go, back } = useNav();
  const { product, order } = useProduct();
  const [quantity, setQuantity] = useState("");
  const [supplier, setSupplier] = useState(product.supplier);
  const [tried, setTried] = useState(false);
  const count = Number(quantity);
  const invalid = !Number.isInteger(count) || count < 1;
  const submit = () => {
    setTried(true);
    if (invalid) return;
    order(count, supplier);
    go("sent", { id: product.id });
  };
  return (
    <Page>
      <Panel title={`补货: ${product.name}`} actions={<StockTag level="low">{`仅剩 ${product.left} 件`}</StockTag>}>
        <div style={{ display: "grid", gap: 20 }}>
          <TextField label="补货数量" inputMode="numeric" placeholder="例如 24" value={quantity} onChange={(event) => setQuantity(event.target.value)} hint="一箱 12 件" error={tried && invalid ? "请输入大于 0 的整数" : undefined} />
          <div style={{ display: "grid", gap: 6 }}>
            <strong id="supplier">供应商</strong>
            <select aria-labelledby="supplier" value={supplier} onChange={(event) => setSupplier(event.target.value)} style={{ minHeight: 44, padding: "0 10px", border: "1px solid var(--shop-line)", borderRadius: 10, background: "var(--shop-surface)", color: "inherit", font: "inherit" }}>
              {suppliers.map((name) => (
                <option key={name}>{name}</option>
              ))}
            </select>
          </div>
          <div style={{ display: "flex", justifyContent: "flex-end", gap: 12 }}>
            <ActionButton tone="quiet" onClick={back}>
              返回
            </ActionButton>
            <ActionButton onClick={submit}>提交补货单</ActionButton>
          </div>
        </div>
      </Panel>
    </Page>
  );
}
