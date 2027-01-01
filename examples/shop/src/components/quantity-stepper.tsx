import { useId } from "react";
import { ActionButton } from "./action-button";
import styles from "./quantity-stepper.module.css";

type Props = {
  /** What is counted. Read out with the amount and with both buttons. */
  label: string;
  value: number;
  min?: number;
  max?: number;
  /** Why there is a limit, for example how many are left. */
  note?: string;
  onChange: (value: number) => void;
};

/** An amount that changes one by one and stops at its limits. */
export function QuantityStepper({ label, value, min = 0, max = Infinity, note, onChange }: Props) {
  const id = useId();
  return (
    <div className={styles.field}>
      <div className={styles.row} role="group" aria-label={label} aria-describedby={note ? id : undefined}>
        <ActionButton tone="quiet" className={styles.step} aria-label={`One less: ${label}`} disabled={value <= min} onClick={() => onChange(value - 1)}>
          −
        </ActionButton>
        <output className={styles.value}>{value}</output>
        <ActionButton tone="quiet" className={styles.step} aria-label={`One more: ${label}`} disabled={value >= max} onClick={() => onChange(value + 1)}>
          +
        </ActionButton>
      </div>
      {note && (
        <span id={id} className={styles.note}>
          {note}
        </span>
      )}
    </div>
  );
}
