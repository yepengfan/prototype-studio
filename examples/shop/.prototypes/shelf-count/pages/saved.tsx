import { useNav } from "@prototype/runtime";
import { ActionButton, Panel, StockTag } from "~/components";
import { useShelf } from "../data";
import { Page } from "./page";

export function Saved() {
  const { go } = useNav();
  const [items] = useShelf();
  const different = items.filter((item) => item.counted !== item.expected);
  return (
    <Page>
      <Panel title="Count saved" description="Shelf 4" actions={<StockTag level={different.length ? "low" : "good"}>{different.length ? `${different.length} different` : "All as expected"}</StockTag>}>
        {different.length > 0 && (
          <ul style={{ display: "grid", gap: 8, margin: "0 0 20px", padding: 0, listStyle: "none" }}>
            {different.map((item) => (
              <li key={item.id}>{`${item.name}: ${item.counted} instead of ${item.expected}`}</li>
            ))}
          </ul>
        )}
        <ActionButton tone="quiet" onClick={() => go("count")}>
          Count again
        </ActionButton>
      </Panel>
    </Page>
  );
}
