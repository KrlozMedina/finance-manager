
import styles from "./LoadingState.module.scss";

export interface LoadingStateProps {
  message?: string;
  fullPage?: boolean;
  size?: "sm" | "md" | "lg";
}

export default function LoadingState({
  message = "Cargando...",
  fullPage = false,
  size = "md",
}: LoadingStateProps) {
  return (
    <div
      className={`${styles.container} ${
        fullPage ? styles.fullPage : ""
      }`}
      role="status"
      aria-live="polite"
    >
      <span
        className={`${styles.spinner} ${styles[size]}`}
        aria-hidden="true"
      />

      <span className={styles.message}>{message}</span>
    </div>
  );
}
