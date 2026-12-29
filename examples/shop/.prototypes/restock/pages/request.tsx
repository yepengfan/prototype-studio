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
      <Panel title={`Restock: ${product.name}`} actions={<StockTag level="low">{`Only ${product.left} left`}</StockTag>}>
        <div style={{ display: "grid", gap: 20 }}>
          <TextField label="Quantity" inputMode="numeric" placeholder="For example 24" value={quantity} onChange={(event) => setQuantity(event.target.value)} hint="12 per box" error={tried && invalid ? "Enter a whole number above 0" : undefined} />
          <div style={{ display: "grid", gap: 6 }}>
            <strong id="supplier">Supplier</strong>
            <select aria-labelledby="supplier" value={supplier} onChange={(event) => setSupplier(event.target.value)} style={{ minHeight: 44, padding: "0 10px", border: "1px solid var(--shop-line)", borderRadius: 10, background: "var(--shop-surface)", color: "inherit", font: "inherit" }}>
              {suppliers.map((name) => (
                <option key={name}>{name}</option>
              ))}
            </select>
          </div>
          <div style={{ display: "flex", justifyContent: "flex-end", gap: 12 }}>
            <ActionButton tone="quiet" onClick={back}>
              Back
            </ActionButton>
            <ActionButton onClick={submit}>Send order</ActionButton>
          </div>
        </div>
      </Panel>
    </Page>
  );
}
