import { createData } from "@prototype/runtime";

export const useShelf = createData([
  { id: "bowl", name: "Blue serving bowl", expected: 6, counted: 6 },
  { id: "jug", name: "Water jug", expected: 4, counted: 4 },
  { id: "cloth", name: "Linen cloth", expected: 12, counted: 12 },
]);
