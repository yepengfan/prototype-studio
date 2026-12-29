import { Fragment } from "react";
import { ArrowLeftIcon, PackageIcon } from "lucide-react";
import { useNav } from "@prototype/runtime";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Item, ItemActions, ItemContent, ItemDescription, ItemMedia, ItemTitle } from "@/components/ui/item";
import { Separator } from "@/components/ui/separator";
import { money, total, useOrder } from "../data";
import { Shell, StatusBadge } from "../parts";

export function Order() {
  const { go, back } = useNav();
  const [order] = useOrder();
  return (
    <>
      <div className="mx-auto -mb-6 w-full max-w-4xl px-4 pt-6 sm:-mb-10 sm:px-8">
        <Button variant="ghost" className="-ml-2.5" onClick={back}>
          <ArrowLeftIcon data-icon="inline-start" />
          订单列表
        </Button>
      </div>
      <Shell
        title={order.id}
        description={`${order.placedAt} 下单`}
        action={
          order.status === "refunded" ? undefined : (
            <Button size="lg" onClick={() => go("refund", { id: order.id })}>
              申请退款
            </Button>
          )
        }
      >
        <div className="grid items-start gap-4 md:grid-cols-[1fr_260px]">
          <Card>
            <CardHeader>
              <CardTitle>商品</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-1">
              {order.lines.map((line, index) => (
                <Fragment key={line.sku}>
                  {index > 0 && <Separator />}
                  <Item className="px-0">
                    <ItemMedia variant="icon">
                      <PackageIcon />
                    </ItemMedia>
                    <ItemContent>
                      <ItemTitle>{line.name}</ItemTitle>
                      <ItemDescription>
                        {line.option}, 数量 {line.quantity}
                      </ItemDescription>
                    </ItemContent>
                    <ItemActions className="tabular-nums">{money(line.price * line.quantity)}</ItemActions>
                  </Item>
                </Fragment>
              ))}
              <Separator />
              <div className="flex justify-between pt-3 font-medium">
                <span>合计</span>
                <span className="tabular-nums">{money(total(order.lines))}</span>
              </div>
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>{order.customer}</CardTitle>
              <CardDescription>{order.phone}</CardDescription>
            </CardHeader>
            <CardContent className="flex items-center justify-between">
              <span className="text-muted-foreground">订单状态</span>
              <StatusBadge status={order.status} />
            </CardContent>
          </Card>
        </div>
      </Shell>
    </>
  );
}
