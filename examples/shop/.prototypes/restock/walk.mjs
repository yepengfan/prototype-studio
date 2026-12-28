export default async function walk({ page, reached }) {
  await page.getByRole("button", { name: "补货 手作陶瓷杯" }).click();
  await reached("request");

  await page.getByRole("button", { name: "提交补货单" }).click();
  await page.getByText("请输入大于 0 的整数").waitFor();
  await page.getByLabel("补货数量").fill("24");
  await page.getByLabel("供应商").selectOption("本地仓库");
  await page.getByRole("button", { name: "提交补货单" }).click();
  await reached("sent");
  await page.getByText("本地仓库 会在 24 小时内确认.").waitFor();

  await page.getByRole("button", { name: "继续补货" }).click();
  await reached("stock");
  await page.getByText("已补 24 件").waitFor();
}
