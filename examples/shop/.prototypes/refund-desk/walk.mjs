export default async function walk({ page, reached }) {
  // Search narrows the list before an order is opened.
  await page.getByLabel("搜索订单").fill("周雨桐");
  await page.getByText("SO-1041").waitFor({ state: "hidden" });
  await page.getByRole("button", { name: "SO-1042" }).click();
  await reached("order");

  await page.getByRole("button", { name: "申请退款" }).click();
  await reached("refund");

  // Validation blocks an empty form.
  await page.getByRole("button", { name: "下一步" }).click();
  await page.getByText("请至少选择一件商品").waitFor();
  await page.getByRole("checkbox", { name: /手作陶瓷杯/ }).click();
  await page.getByRole("radio", { name: "商品破损" }).click();
  await page.getByRole("button", { name: "下一步" }).click();
  await page.getByRole("button", { name: "确认退款" }).click();
  await reached("done");
  await page.getByText("已退款 ¥256.00").waitFor();

  // The change shows on the list, because all pages share one data set.
  await page.getByRole("button", { name: "返回订单列表" }).click();
  await page.getByRole("row", { name: /SO-1042/ }).getByText("已退款").waitFor();
}
