export default async function walk({ page, reached }) {
  await page.getByRole("button", { name: "One less: Water jug" }).click();
  await page.getByText("Books say 4").waitFor();
  await page.getByRole("button", { name: "Save count" }).click();
  await reached("saved");
  await page.getByText("Water jug: 3 instead of 4").waitFor();
  await page.getByRole("button", { name: "Count again" }).click();
  await reached("count");
}
