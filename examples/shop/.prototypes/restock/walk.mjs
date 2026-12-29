export default async function walk({ page, reached }) {
  await page.getByRole("button", { name: "Restock Handmade ceramic mug" }).click();
  await reached("request");

  await page.getByRole("button", { name: "Send order" }).click();
  await page.getByText("Enter a whole number above 0").waitFor();
  await page.getByLabel("Quantity").fill("24");
  await page.getByLabel("Supplier").selectOption("Local warehouse");
  await page.getByRole("button", { name: "Send order" }).click();
  await reached("sent");
  await page.getByText("Local warehouse will confirm within 24 hours.").waitFor();

  await page.getByRole("button", { name: "Restock more" }).click();
  await reached("stock");
  await page.getByText("24 ordered").waitFor();
}
