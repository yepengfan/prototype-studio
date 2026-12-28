import type { ReactNode } from "react";

/** Plain layout; the project has no page shell of its own. */
export function Page({ children }: { children: ReactNode }) {
  return <main style={{ display: "grid", gap: "var(--shop-gap)", maxWidth: 640, margin: "0 auto", padding: "40px 16px" }}>{children}</main>;
}
