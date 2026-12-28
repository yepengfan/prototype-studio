import { createRoot } from "react-dom/client";
import { ActionButton } from "~/components/action-button";
import { Panel } from "~/components/panel";
import "./index.css";

createRoot(document.getElementById("root")!).render(
  <Panel title="Shop" description="The product itself. Prototypes never change this code.">
    <ActionButton>Open catalogue</ActionButton>
  </Panel>,
);
