import { defineFlow } from "@prototype/runtime";
import { Done } from "./pages/done";
import { Fill } from "./pages/fill";

export default defineFlow({ start: "fill", pages: { fill: Fill, done: Done } });
