import type { ButtonHTMLAttributes } from "react";
import { join } from "~/lib/join";
import styles from "./action-button.module.css";

type Props = ButtonHTMLAttributes<HTMLButtonElement> & {
  /** Visual weight. Use one `primary` per page. */
  tone?: "primary" | "quiet" | "warning";
  wide?: boolean;
};

export function ActionButton({ tone = "primary", wide, className, ...props }: Props) {
  return <button type="button" className={join(styles.button, styles[tone], wide && styles.wide, className)} {...props} />;
}
