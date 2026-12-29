// Drives the flow like a user, from the first page to the last. `page` is a
// Playwright page, `reached(id)` waits for a page and takes its screenshot, and
// `size` is "desktop" or "phone". The start page is already open.
export default async function walk({ page, reached }) {
  // await page.getByRole("button", { name: "Open" }).click();
  // await reached("detail");
}
