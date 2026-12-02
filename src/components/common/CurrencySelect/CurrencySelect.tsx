
"use client";

import {
  useEffect,
  useId,
  useRef,
  useState,
  type ChangeEvent,
  type KeyboardEvent,
} from "react";

import { CURRENCIES } from "@/lib/currency/currency";
import styles from "./CurrencySelect.module.scss";

interface CurrencySelectProps {
  value: string;
  onChange: (currency: string) => void;
  id?: string;
  disabled?: boolean;
  placeholder?: string;
}

export default function CurrencySelect({
  value,
  onChange,
  id,
  disabled = false,
  placeholder = "Buscar moneda...",
}: CurrencySelectProps) {
  const generatedId = useId();
  const inputId = id ?? generatedId;
  const listboxId = `${inputId}-listbox`;

  const containerRef = useRef<HTMLDivElement>(null);

  const [isOpen, setIsOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);

  const selectedCurrency = CURRENCIES.find(
    (currency) => currency.code === value.toUpperCase()
  );

  const filteredCurrencies = CURRENCIES.filter((currency) => {
    const query = search.trim().toLocaleLowerCase();

    return (
      currency.code.toLowerCase().includes(query) ||
      currency.name.toLocaleLowerCase().includes(query) ||
      currency.symbol.toLowerCase().includes(query)
    );
  });

  useEffect(() => {
    function handleOutsideClick(event: MouseEvent) {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setIsOpen(false);
        setSearch("");
      }
    }

    document.addEventListener("mousedown", handleOutsideClick);

    return () => {
      document.removeEventListener("mousedown", handleOutsideClick);
    };
  }, []);

  function handleSelect(currency: string) {
    onChange(currency);
    setSearch("");
    setIsOpen(false);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (disabled) return;

    switch (event.key) {
      case "ArrowDown":
        event.preventDefault();

        if (!isOpen) {
          setIsOpen(true);
          return;
        }

        setActiveIndex((current) =>
          Math.min(current + 1, filteredCurrencies.length - 1)
        );
        break;

      case "ArrowUp":
        event.preventDefault();

        setActiveIndex((current) => Math.max(current - 1, 0));
        break;

      case "Enter":
        event.preventDefault();

        if (isOpen && filteredCurrencies[activeIndex]) {
          handleSelect(filteredCurrencies[activeIndex].code);
        }
        break;

      case "Escape":
        setIsOpen(false);
        setSearch("");
        break;
    }
  }

  function handleSearchChange(event: ChangeEvent<HTMLInputElement>) {
    setSearch(event.target.value);
    setActiveIndex(0);

    if (!isOpen) {
      setIsOpen(true);
    }
  }

  function handleFocus() {
    if (!disabled) {
      setSearch("");
      setIsOpen(true);
    }
  }

  return (
    <div className={styles.container} ref={containerRef}>
      <input
        id={inputId}
        type="text"
        role="combobox"
        value={
          isOpen
            ? search
            : selectedCurrency
              ? `${selectedCurrency.code} — ${selectedCurrency.name}`
              : ""
        }
        onChange={handleSearchChange}
        onFocus={handleFocus}
        onKeyDown={handleKeyDown}
        placeholder={placeholder}
        disabled={disabled}
        autoComplete="off"
        aria-autocomplete="list"
        aria-expanded={isOpen}
        aria-controls={listboxId}
        aria-activedescendant={
          isOpen && filteredCurrencies[activeIndex]
            ? `${listboxId}-${filteredCurrencies[activeIndex].code}`
            : undefined
        }
        className={styles.input}
      />

      <span className={styles.chevron} aria-hidden="true">
        {isOpen ? "▴" : "▾"}
      </span>

      {isOpen && (
        <ul
          id={listboxId}
          role="listbox"
          className={styles.listbox}
        >
          {filteredCurrencies.length > 0 ? (
            filteredCurrencies.map((currency, index) => (
              <li
                key={currency.code}
                id={`${listboxId}-${currency.code}`}
                role="option"
                aria-selected={currency.code === value}
                className={[
                  styles.option,
                  index === activeIndex ? styles.active : "",
                  currency.code === value ? styles.selected : "",
                ]
                  .filter(Boolean)
                  .join(" ")}
                onMouseEnter={() => setActiveIndex(index)}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => handleSelect(currency.code)}
              >
                <span className={styles.symbol}>
                  {currency.symbol}
                </span>

                <span className={styles.currencyInfo}>
                  <strong>{currency.code}</strong>
                  <span>{currency.name}</span>
                </span>

                {currency.code === value && (
                  <span className={styles.check} aria-hidden="true">
                    ✓
                  </span>
                )}
              </li>
            ))
          ) : (
            <li className={styles.empty}>
              No se encontraron monedas.
            </li>
          )}
        </ul>
      )}
    </div>
  );
}
