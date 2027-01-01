export default async function walk({ page, reached }) {
  const more = (name) => page.getByRole("button", { name: `One more: ${name}` });
  for (let i = 0; i < 3; i++) await more("Beeswax candle").click();
  await page.getByText("Only 3 left").waitFor();
  console.assert(await more("Beeswax candle").isDisabled(), "a limit must stop the plus");
  await page.getByRole("button", { name: "One less: Mountain tea" }).click();
  await page.getByText("Total $36").waitFor();
  await page.getByRole("button", { name: "Finish the box" }).click();
  await reached("done");
  await page.getByText("3 x Beeswax candle").waitFor();
  await page.getByRole("button", { name: "Change the box" }).click();
  await reached("fill");
}
