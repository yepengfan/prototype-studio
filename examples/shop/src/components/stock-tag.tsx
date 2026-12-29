import { join } from "~/lib/join";
import styles from "./stock-tag.module.css";

export function StockTag({ level, children }: { level: "good" | "low"; children: string }) {
  return <span className={join(styles.tag, styles[level])}>{children}</span>;
}
