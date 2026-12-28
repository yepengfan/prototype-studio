export default async function walk({ page, reached }) {
  await page.getByText("明天", { exact: true }).click();
  await page.getByText("拳击入门").waitFor();
  await page.getByText("今天", { exact: true }).click();
  await page.getByText("流瑜伽").click();
  await reached("class");

  await page.getByRole("button", { name: "预约" }).click();
  await reached("confirm");

  // An incomplete number blocks the booking.
  const phone = page.getByRole("textbox", { name: "联系电话" });
  await phone.fill("138");
  await page.getByText("请输入 11 位手机号").waitFor();
  await phone.fill("13800138000");
  await page.getByRole("button", { name: "确认预约" }).click();
  await reached("bookings");
  await page.getByText("流瑜伽").waitFor();

  await page.getByRole("button", { name: "取消预约" }).click();
  await page.getByText("取消这次预约?").waitFor();
  await page.getByRole("button", { name: "取消预约" }).last().click();
  await page.getByText("还没有预约").waitFor();

  await page.getByRole("tab", { name: "课程" }).click();
  await reached("classes");
}
