import type { ReactNode } from "react";
import { Badge } from "@/components/ui/badge";
import { statusText, type Order } from "./data";

export function StatusBadge({ status }: { status: Order["status"] }) {
  return <Badge variant={status === "refunded" ? "outline" : status === "paid" ? "default" : "secondary"}>{statusText[status]}</Badge>;
}

export function Shell({ title, description, action, children }: { title: string; description?: string; action?: ReactNode; children: ReactNode }) {
  return (
    <main className="mx-auto grid w-full max-w-4xl gap-6 px-4 py-8 sm:px-8 sm:py-12">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="grid gap-1">
          <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
          {description && <p className="text-muted-foreground">{description}</p>}
        </div>
        {action}
      </header>
      {children}
    </main>
  );
}
