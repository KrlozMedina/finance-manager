
import type { HTMLAttributes, ReactNode } from "react";
import styles from "./Card.module.scss";

export type CardVariant = "default" | "outlined" | "elevated";

export interface CardProps extends HTMLAttributes<HTMLElement> {
  variant?: CardVariant;
  padding?: "sm" | "md" | "lg";
  header?: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
}

export default function Card({
  variant = "default",
  padding = "md",
  header,
  footer,
  children,
  className = "",
  ...props
}: CardProps) {
  const cardClasses = [
    styles.card,
    styles[variant],
    styles[padding],
    className,
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <section {...props} className={cardClasses}>
      {header && <div className={styles.header}>{header}</div>}

      <div className={styles.body}>{children}</div>

      {footer && <div className={styles.footer}>{footer}</div>}
    </section>
  );
}
