import { useState } from "react";
import { PackageOpenIcon, SearchIcon } from "lucide-react";
import { useNav } from "@prototype/runtime";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { money, total, useOrders } from "../data";
import { Shell, StatusBadge } from "../parts";

export function Orders() {
  const { go, params } = useNav();
  const [orders] = useOrders();
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("all");
  const loading = params.state === "loading";
  const shown = params.state === "empty" ? [] : orders.filter((order) => (status === "all" || order.status === status) && `${order.id} ${order.customer}`.toLowerCase().includes(query.trim().toLowerCase()));

  return (
    <Shell title="订单" description="查找订单, 查看详情或办理退款.">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Tabs value={status} onValueChange={setStatus}>
          <TabsList>
            <TabsTrigger value="all">全部</TabsTrigger>
            <TabsTrigger value="paid">待发货</TabsTrigger>
            <TabsTrigger value="shipped">已发货</TabsTrigger>
            <TabsTrigger value="refunded">已退款</TabsTrigger>
          </TabsList>
        </Tabs>
        <InputGroup className="w-full sm:w-64">
          <InputGroupInput aria-label="搜索订单" placeholder="订单号或客户姓名" value={query} onChange={(event) => setQuery(event.target.value)} />
          <InputGroupAddon>
            <SearchIcon />
          </InputGroupAddon>
        </InputGroup>
      </div>
      <Card className="py-0">
        <CardContent className="px-0">
          {loading ? (
            <div className="grid gap-4 p-6" aria-label="正在加载订单">
              {[1, 2, 3, 4].map((row) => (
                <Skeleton key={row} className="h-8 w-full" />
              ))}
            </div>
          ) : shown.length === 0 ? (
            <Empty className="py-16">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <PackageOpenIcon />
                </EmptyMedia>
                <EmptyTitle>没有找到订单</EmptyTitle>
                <EmptyDescription>换一个状态, 或检查订单号是否正确.</EmptyDescription>
              </EmptyHeader>
            </Empty>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-6">订单</TableHead>
                  <TableHead className="hidden sm:table-cell">下单时间</TableHead>
                  <TableHead>状态</TableHead>
                  <TableHead className="pr-6 text-right sm:pr-2">金额</TableHead>
                  <TableHead className="hidden pr-6 sm:table-cell">
                    <span className="sr-only">操作</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {shown.map((order) => (
                  <TableRow key={order.id}>
                    <TableCell className="py-3 pl-6">
                      <Button variant="link" className="h-auto p-0" onClick={() => go("order", { id: order.id })}>
                        {order.id}
                      </Button>
                      <div className="text-muted-foreground">{order.customer}</div>
                    </TableCell>
                    <TableCell className="hidden text-muted-foreground sm:table-cell">{order.placedAt}</TableCell>
                    <TableCell>
                      <StatusBadge status={order.status} />
                    </TableCell>
                    <TableCell className="pr-6 text-right tabular-nums sm:pr-2">{money(total(order.lines))}</TableCell>
                    <TableCell className="hidden pr-6 text-right sm:table-cell">
                      <Button variant="outline" size="sm" onClick={() => go("order", { id: order.id })}>
                        查看
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </Shell>
  );
}
