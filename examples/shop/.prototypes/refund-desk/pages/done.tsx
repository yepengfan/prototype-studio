import { CircleCheckIcon } from "lucide-react";
import { useNav } from "@prototype/runtime";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { money, reasons, total, useOrder } from "../data";

export function Done() {
  const { go } = useNav();
  const [order] = useOrder();
  const refund = order.refund ?? { skus: [order.lines[0].sku], reason: reasons[0] };
  const lines = order.lines.filter((line) => refund.skus.includes(line.sku));
  return (
    <main className="mx-auto w-full max-w-xl px-4 py-12 sm:py-20">
      <Empty>
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <CircleCheckIcon />
          </EmptyMedia>
          <EmptyTitle>已退款 {money(total(lines))}</EmptyTitle>
          <EmptyDescription>预计 1 到 3 个工作日到账, 并已短信通知客户.</EmptyDescription>
        </EmptyHeader>
        <EmptyContent>
          <Card className="w-full text-left">
            <CardHeader>
              <CardTitle>{order.id}</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-2">
              {lines.map((line) => (
                <div key={line.sku} className="flex justify-between gap-4">
                  <span>{line.name}</span>
                  <span className="tabular-nums">{money(line.price * line.quantity)}</span>
                </div>
              ))}
              <div className="flex justify-between gap-4 text-muted-foreground">
                <span>原因</span>
                <span>{refund.reason}</span>
              </div>
            </CardContent>
          </Card>
          <Button size="lg" className="mt-2" onClick={() => go("orders")}>
            返回订单列表
          </Button>
        </EmptyContent>
      </Empty>
    </main>
  );
}
