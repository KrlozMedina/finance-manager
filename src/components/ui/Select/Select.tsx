
"use client";

import {
  useEffect,
  useId,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
} from "react";
import { createPortal } from "react-dom";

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
  compact?: boolean;
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  required?: boolean;
}

export default function Select({
  id,
  name,
  label,
  ariaLabel,
  helperText,
  error,
  options,
  placeholder = "Selecciona una opción",
  fullWidth = true,
  compact = false,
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
  const triggerRef = useRef<HTMLButtonElement>(null);
  const listboxRef = useRef<HTMLUListElement>(null);

  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [listboxStyle, setListboxStyle] = useState<CSSProperties>({});

  useEffect(() => {
    if (!open || disabled) return;

    function updateListboxPosition() {
      const trigger = triggerRef.current;
      if (!trigger) return;

      const rect = trigger.getBoundingClientRect();
      const viewportHeight = window.innerHeight;
      const gap = 6;
      const edgePadding = 8;

      const spaceBelow =
        viewportHeight - rect.bottom - gap - edgePadding;

      const spaceAbove = rect.top - gap - edgePadding;

      const shouldOpenUp =
        spaceBelow < Math.min(220, spaceAbove) &&
        spaceAbove > spaceBelow;

      const availableSpace = shouldOpenUp
        ? spaceAbove
        : spaceBelow;

      const maxHeight = Math.max(
        96,
        Math.min(260, availableSpace),
      );

      setListboxStyle({
        position: "fixed",
        left: rect.left,
        width: rect.width,
        maxHeight,
        ...(shouldOpenUp
          ? { bottom: viewportHeight - rect.top + gap }
          : { top: rect.bottom + gap }),
      });
    }

    updateListboxPosition();

    window.addEventListener("resize", updateListboxPosition);
    window.addEventListener("scroll", updateListboxPosition, true);

    return () => {
      window.removeEventListener("resize", updateListboxPosition);
      window.removeEventListener("scroll", updateListboxPosition, true);
    };
  }, [open, disabled, options.length]);

  useEffect(() => {
    if (!open) return;

    function handleOutsideClick(event: PointerEvent) {
      const target = event.target as Node;

      if (
        !containerRef.current?.contains(target) &&
        !listboxRef.current?.contains(target)
      ) {
        setOpen(false);
      }
    }

    document.addEventListener("pointerdown", handleOutsideClick);

    return () => {
      document.removeEventListener("pointerdown", handleOutsideClick);
    };
  }, [open]);

  const selectedOption = options.find(
    (option) => option.value === value,
  );

  const enabledOptions = options
    .map((option, index) => ({ option, index }))
    .filter(({ option }) => !option.disabled);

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

        setActiveIndex(
          currentIndex >= 0
            ? currentIndex
            : enabledOptions[0]?.index ?? -1,
        );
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

        setActiveIndex(
          currentIndex >= 0
            ? currentIndex
            : enabledOptions[0]?.index ?? -1,
        );

        return;
      }

      const currentPosition = enabledOptions.findIndex(
        ({ index }) => index === activeIndex,
      );

      const nextPosition =
        event.key === "ArrowDown"
          ? Math.min(
              currentPosition + 1,
              enabledOptions.length - 1,
            )
          : Math.max(currentPosition - 1, 0);

      setActiveIndex(
        enabledOptions[nextPosition]?.index ?? -1,
      );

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
        <label
          className={styles.label}
          id={`${selectId}-label`}
        >
          {label}
          {required && (
            <span className={styles.required}> *</span>
          )}
        </label>
      )}

      <input type="hidden" name={name} value={value} />

      <button
        ref={triggerRef}
        id={selectId}
        type="button"
        className={[
          styles.trigger,
          compact ? styles.compact : "",
          error ? styles.invalid : "",
        ]
          .filter(Boolean)
          .join(" ")}
        disabled={disabled}
        aria-label={label ? undefined : ariaLabel}
        aria-haspopup="listbox"
        aria-controls={listId}
        aria-expanded={open}
        aria-labelledby={label ? `${selectId}-label` : undefined}
        aria-describedby={
          error || helperText ? messageId : undefined
        }
        onClick={() => {
          if (!open) {
            const currentIndex = options.findIndex(
              (option) => option.value === value,
            );

            setActiveIndex(
              currentIndex >= 0
                ? currentIndex
                : enabledOptions[0]?.index ?? -1,
            );
          }

          setOpen((current) => !current);
        }}
        onKeyDown={handleKeyDown}
      >
        <span
          className={!selectedOption ? styles.placeholder : ""}
        >
          {selectedOption?.label ?? placeholder}
        </span>

        <span className={styles.chevron} aria-hidden="true">
          ▾
        </span>
      </button>

      {open &&
        !disabled &&
        createPortal(
          <ul
            ref={listboxRef}
            id={listId}
            className={styles.listbox}
            style={listboxStyle}
            role="listbox"
            aria-labelledby={
              label ? `${selectId}-label` : undefined
            }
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
                ]
                  .filter(Boolean)
                  .join(" ")}
                onMouseEnter={() => setActiveIndex(index)}
                onClick={() => selectOption(option)}
              >
                {option.label}
              </li>
            ))}
          </ul>,
          document.body,
        )}

      {(error || helperText) && (
        <span
          id={messageId}
          className={
            error ? styles.errorMessage : styles.helperText
          }
          role={error ? "alert" : undefined}
        >
          {error || helperText}
        </span>
      )}
    </div>
  );
}
