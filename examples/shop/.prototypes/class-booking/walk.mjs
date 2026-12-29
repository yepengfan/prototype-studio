export default async function walk({ page, reached }) {
  await page.getByText("Tomorrow", { exact: true }).click();
  await page.getByText("Intro to boxing").waitFor();
  await page.getByText("Today", { exact: true }).click();
  await page.getByText("Flow yoga").click();
  await reached("class");

  await page.getByRole("button", { name: "Book" }).click();
  await reached("confirm");

  // An incomplete number blocks the booking.
  const phone = page.getByRole("textbox", { name: "Phone number" });
  await phone.fill("212");
  await page.getByText("Enter a 10-digit phone number").waitFor();
  await phone.fill("2125550142");
  await page.getByRole("button", { name: "Confirm booking" }).click();
  await reached("bookings");
  await page.getByText("Flow yoga").waitFor();

  await page.getByRole("button", { name: "Cancel booking" }).click();
  await page.getByText("Cancel this booking?").waitFor();
  await page.getByRole("button", { name: "Cancel booking" }).last().click();
  await page.getByText("No bookings yet").waitFor();

  await page.getByRole("tab", { name: "Classes" }).click();
  await reached("classes");
}
