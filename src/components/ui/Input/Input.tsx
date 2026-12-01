
import { useId, type InputHTMLAttributes, type ReactNode } from "react";
import styles from "./Input.module.scss";

export interface InputProps
  extends InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  helperText?: string;
  error?: string;
  leftIcon?: ReactNode;
  rightIcon?: ReactNode;
  fullWidth?: boolean;
  containerClassName?: string;
}

export default function Input({
  id,
  label,
  helperText,
  error,
  leftIcon,
  rightIcon,
  fullWidth = true,
  containerClassName = "",
  className = "",
  disabled,
  readOnly,
  ...props
}: InputProps) {
  const generatedId = useId();
  const inputId = id ?? generatedId;
  const messageId = `${inputId}-message`;

  const describedBy =
    [props["aria-describedby"], error || helperText ? messageId : undefined]
      .filter(Boolean)
      .join(" ") || undefined;

  const containerClasses = [
    styles.container,
    fullWidth ? styles.fullWidth : "",
    containerClassName,
  ]
    .filter(Boolean)
    .join(" ");

  const inputClasses = [
    styles.input,
    leftIcon ? styles.hasLeftIcon : "",
    rightIcon ? styles.hasRightIcon : "",
    error ? styles.invalid : "",
    disabled ? styles.disabled : "",
    readOnly ? styles.readOnly : "",
    className,
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <div className={containerClasses}>
      {label && (
        <label className={styles.label} htmlFor={inputId}>
          {label}
          {props.required && (
            <span className={styles.required} aria-hidden="true">
              {" "}*
            </span>
          )}
        </label>
      )}

      <div className={styles.inputWrapper}>
        {leftIcon && (
          <span className={`${styles.icon} ${styles.leftIcon}`} aria-hidden="true">
            {leftIcon}
          </span>
        )}

        <input
          {...props}
          id={inputId}
          disabled={disabled}
          readOnly={readOnly}
          className={inputClasses}
          aria-invalid={error ? true : props["aria-invalid"]}
          aria-describedby={describedBy}
        />

        {rightIcon && (
          <span className={`${styles.icon} ${styles.rightIcon}`} aria-hidden="true">
            {rightIcon}
          </span>
        )}
      </div>

      {(error || helperText) && (
        <span
          id={messageId}
          className={error ? styles.errorMessage : styles.helperText}
          role={error ? "alert" : undefined}
        >
          {error || helperText}
        </span>
      )}
    </div>
  );
}
