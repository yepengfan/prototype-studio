import { defineFlow } from "@prototype/runtime";
import { Bookings } from "./pages/bookings";
import { ClassDetail } from "./pages/class";
import { Classes } from "./pages/classes";
import { Confirm } from "./pages/confirm";

export default defineFlow({
  start: "classes",
  pages: { classes: Classes, class: ClassDetail, confirm: Confirm, bookings: Bookings },
});
