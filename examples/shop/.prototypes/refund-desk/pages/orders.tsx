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
    <Shell title="Orders" description="Find an order, check its details or refund it.">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Tabs value={status} onValueChange={setStatus}>
          <TabsList>
            <TabsTrigger value="all">All</TabsTrigger>
            <TabsTrigger value="paid">To ship</TabsTrigger>
            <TabsTrigger value="shipped">Shipped</TabsTrigger>
            <TabsTrigger value="refunded">Refunded</TabsTrigger>
          </TabsList>
        </Tabs>
        <InputGroup className="w-full sm:w-64">
          <InputGroupInput aria-label="Search orders" placeholder="Order number or customer" value={query} onChange={(event) => setQuery(event.target.value)} />
          <InputGroupAddon>
            <SearchIcon />
          </InputGroupAddon>
        </InputGroup>
      </div>
      <Card className="py-0">
        <CardContent className="px-0">
          {loading ? (
            <div className="grid gap-4 p-6" aria-label="Loading orders">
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
                <EmptyTitle>No orders found</EmptyTitle>
                <EmptyDescription>Try another status, or check the order number.</EmptyDescription>
              </EmptyHeader>
            </Empty>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-6">Order</TableHead>
                  <TableHead className="hidden sm:table-cell">Placed</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="pr-6 text-right sm:pr-2">Total</TableHead>
                  <TableHead className="hidden pr-6 sm:table-cell">
                    <span className="sr-only">Actions</span>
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
                        View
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
