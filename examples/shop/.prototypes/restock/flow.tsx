import { defineFlow } from "@prototype/runtime";
import { Request } from "./pages/request";
import { Sent } from "./pages/sent";
import { Stock } from "./pages/stock";

export default defineFlow({ start: "stock", pages: { stock: Stock, request: Request, sent: Sent } });
