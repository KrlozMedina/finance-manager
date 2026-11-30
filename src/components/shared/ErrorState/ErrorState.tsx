
import Button from "@/components/ui/Button";
import styles from "./ErrorState.module.scss";

export interface ErrorStateProps {
  title?: string;
  message?: string;
  retryLabel?: string;
  onRetry?: () => void;
}

export default function ErrorState({
  title = "Ha ocurrido un error",
  message = "No fue posible cargar la información. Inténtalo nuevamente.",
  retryLabel = "Reintentar",
  onRetry,
}: ErrorStateProps) {
  return (
    <section className={styles.container} role="alert">
      <div className={styles.icon} aria-hidden="true">
        !
      </div>

      <h3 className={styles.title}>{title}</h3>

      <p className={styles.message}>{message}</p>

      {onRetry && (
        <Button variant="secondary" onClick={onRetry}>
          {retryLabel}
        </Button>
      )}
    </section>
  );
}
