import { createData } from "@prototype/runtime";

// One set of mock data for the whole flow, so a change on one page shows on the next.
export const useItems = createData([{ id: "1", name: "First item" }]);
