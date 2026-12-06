
"use client";

import {
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";

import styles from "./Select.module.scss";

export interface SelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}

export interface SelectProps {
  id?: string;
  name?: string;
  label?: string;
  ariaLabel?: string;
  helperText?: string;
  error?: string;
  options: SelectOption[];
  placeholder?: string;
  fullWidth?: boolean;
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  required?: boolean;
}

export default function Select({
  id,
  name,
  label,
  helperText,
  error,
  options,
  placeholder = "Selecciona una opción",
  fullWidth = true,
  value,
  onChange,
  disabled = false,
  required = false,
}: SelectProps) {
  const generatedId = useId();
  const selectId = id ?? generatedId;
  const listId = `${selectId}-listbox`;
  const messageId = `${selectId}-message`;

  const containerRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);

  const selectedOption = options.find((option) => option.value === value);
  const enabledOptions = options
    .map((option, index) => ({ option, index }))
    .filter(({ option }) => !option.disabled);

  useEffect(() => {
    function handleOutsideClick(event: PointerEvent) {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setOpen(false);
      }
    }

    document.addEventListener("pointerdown", handleOutsideClick);

    return () => {
      document.removeEventListener("pointerdown", handleOutsideClick);
    };
  }, []);

  function selectOption(option: SelectOption) {
    if (option.disabled) return;

    onChange(option.value);
    setOpen(false);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    if (disabled) return;

    if (event.key === "Escape") {
      setOpen(false);
      return;
    }

    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();

      if (!open) {
        setOpen(true);
        const currentIndex = options.findIndex(
          (option) => option.value === value,
        );
        setActiveIndex(currentIndex >= 0 ? currentIndex : enabledOptions[0]?.index ?? -1);
      } else if (activeIndex >= 0) {
        selectOption(options[activeIndex]);
      }
      return;
    }

    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();

      if (!open) {
        setOpen(true);
        const currentIndex = options.findIndex(
          (option) => option.value === value,
        );
        setActiveIndex(currentIndex >= 0 ? currentIndex : enabledOptions[0]?.index ?? -1);
        return;
      }

      const currentPosition = enabledOptions.findIndex(
        ({ index }) => index === activeIndex,
      );

      const nextPosition =
        event.key === "ArrowDown"
          ? Math.min(currentPosition + 1, enabledOptions.length - 1)
          : Math.max(currentPosition - 1, 0);

      setActiveIndex(enabledOptions[nextPosition]?.index ?? -1);
      return;
    }

    if (event.key === "Home" || event.key === "End") {
      event.preventDefault();
      setOpen(true);
      setActiveIndex(
        event.key === "Home"
          ? enabledOptions[0]?.index ?? -1
          : enabledOptions[enabledOptions.length - 1]?.index ?? -1,
      );
    }
  }

  const containerClasses = [
    styles.container,
    fullWidth ? styles.fullWidth : "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <div className={containerClasses} ref={containerRef}>
      {label && (
        <label className={styles.label} id={`${selectId}-label`}>
          {label}
          {required && <span className={styles.required}> *</span>}
        </label>
      )}

      <input type="hidden" name={name} value={value} />

      <button
        id={selectId}
        type="button"
        className={`${styles.trigger} ${error ? styles.invalid : ""}`}
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-labelledby={label ? `${selectId}-label` : undefined}
        aria-describedby={error || helperText ? messageId : undefined}
        onClick={() => {
          if (!open) {
            const currentIndex = options.findIndex(
              (option) => option.value === value,
            );
            setActiveIndex(currentIndex >= 0 ? currentIndex : enabledOptions[0]?.index ?? -1);
          }
          setOpen((current) => !current);
        }}
        onKeyDown={handleKeyDown}
      >
        <span className={!selectedOption ? styles.placeholder : ""}>
          {selectedOption?.label ?? placeholder}
        </span>
        <span className={styles.chevron} aria-hidden="true">
          ▾
        </span>
      </button>

      {open && !disabled && (
        <ul
          id={listId}
          className={styles.listbox}
          role="listbox"
          aria-labelledby={label ? `${selectId}-label` : undefined}
        >
          {options.map((option, index) => (
            <li
              key={option.value}
              id={`${listId}-${index}`}
              role="option"
              aria-selected={option.value === value}
              aria-disabled={option.disabled || undefined}
              className={[
                styles.option,
                option.value === value ? styles.selected : "",
                activeIndex === index ? styles.active : "",
                option.disabled ? styles.optionDisabled : "",
              ].filter(Boolean).join(" ")}
              onMouseEnter={() => setActiveIndex(index)}
              onClick={() => selectOption(option)}
            >
              {option.label}
            </li>
          ))}
        </ul>
      )}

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
