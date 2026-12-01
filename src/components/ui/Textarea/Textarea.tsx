
import { useId, type TextareaHTMLAttributes } from "react";
import styles from "./Textarea.module.scss";

export interface TextareaProps
  extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  label?: string;
  helperText?: string;
  error?: string;
  fullWidth?: boolean;
  containerClassName?: string;
}

export default function Textarea({
  id,
  label,
  helperText,
  error,
  fullWidth = true,
  containerClassName = "",
  className = "",
  disabled,
  readOnly,
  ...props
}: TextareaProps) {
  const generatedId = useId();
  const textareaId = id ?? generatedId;
  const messageId = `${textareaId}-message`;

  const describedBy =
    [
      props["aria-describedby"],
      error || helperText ? messageId : undefined,
    ]
      .filter(Boolean)
      .join(" ") || undefined;

  const containerClasses = [
    styles.container,
    fullWidth ? styles.fullWidth : "",
    containerClassName,
  ]
    .filter(Boolean)
    .join(" ");

  const textareaClasses = [
    styles.textarea,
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
        <label className={styles.label} htmlFor={textareaId}>
          {label}
          {props.required && (
            <span className={styles.required} aria-hidden="true">
              {" "}*
            </span>
          )}
        </label>
      )}

      <textarea
        {...props}
        id={textareaId}
        disabled={disabled}
        readOnly={readOnly}
        className={textareaClasses}
        aria-invalid={error ? true : props["aria-invalid"]}
        aria-describedby={describedBy}
      />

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
