import type { ReactNode } from "react";
import styles from "./panel.module.css";

type Props = { title: string; description?: string; actions?: ReactNode; children: ReactNode };

/** Titled surface that holds one task. */
export function Panel({ title, description, actions, children }: Props) {
  return (
    <section className={styles.panel}>
      <header className={styles.header}>
        <div>
          <h2 className={styles.title}>{title}</h2>
          {description && <p className={styles.description}>{description}</p>}
        </div>
        {actions}
      </header>
      {children}
    </section>
  );
}
