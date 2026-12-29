export default async function walk({ page, reached }) {
  // Search narrows the list before an order is opened.
  await page.getByLabel("Search orders").fill("Amelia");
  await page.getByText("SO-1041").waitFor({ state: "hidden" });
  await page.getByRole("button", { name: "SO-1042" }).click();
  await reached("order");

  await page.getByRole("button", { name: "Start refund" }).click();
  await reached("refund");

  // Validation blocks an empty form.
  await page.getByRole("button", { name: "Next" }).click();
  await page.getByText("Choose at least one item").waitFor();
  await page.getByRole("checkbox", { name: /Handmade ceramic mug/ }).click();
  await page.getByRole("radio", { name: "Item damaged" }).click();
  await page.getByRole("button", { name: "Next" }).click();
  await page.getByRole("button", { name: "Refund now" }).click();
  await reached("done");
  await page.getByText("Refunded $64.00").waitFor();

  // The change shows on the list, because all pages share one data set.
  await page.getByRole("button", { name: "Back to orders" }).click();
  await page.getByRole("row", { name: /SO-1042/ }).getByText("Refunded").waitFor();
}
