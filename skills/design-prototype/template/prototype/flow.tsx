import { defineFlow } from "@prototype/runtime";
import { Home } from "./pages/home";

// Keys match the page ids in prototype.json.
export default defineFlow({
  start: "home",
  pages: { home: Home },
});
