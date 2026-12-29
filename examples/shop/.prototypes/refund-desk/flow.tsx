import { defineFlow } from "@prototype/runtime";
import { Done } from "./pages/done";
import { Order } from "./pages/order";
import { Orders } from "./pages/orders";
import { Refund } from "./pages/refund";

export default defineFlow({
  start: "orders",
  pages: { orders: Orders, order: Order, refund: Refund, done: Done },
});
