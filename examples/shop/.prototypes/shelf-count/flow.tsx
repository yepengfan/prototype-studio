import { defineFlow } from "@prototype/runtime";
import { Count } from "./pages/count";
import { Saved } from "./pages/saved";

export default defineFlow({ start: "count", pages: { count: Count, saved: Saved } });
