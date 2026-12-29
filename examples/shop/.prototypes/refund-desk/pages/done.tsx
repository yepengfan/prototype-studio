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
          <EmptyTitle>Refunded {money(total(lines))}</EmptyTitle>
          <EmptyDescription>The money arrives in 1 to 3 working days. The customer has been told by text message.</EmptyDescription>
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
                <span>Reason</span>
                <span>{refund.reason}</span>
              </div>
            </CardContent>
          </Card>
          <Button size="lg" className="mt-2" onClick={() => go("orders")}>
            Back to orders
          </Button>
        </EmptyContent>
      </Empty>
    </main>
  );
}
