import React, { useEffect, useId, useMemo, useRef, useState } from "react";
import { flattenSelectionOptions, getNextEnabledIndex, getSelectedOption } from "./selectionRoller.mjs";
import "./SelectionRoller.css";

/**
 * Shared accessible category/form roller.
 * Category rows are the primary entries; form rows are indented branches.
 */
export default function SelectionRoller({
  categories = [],
  value = "",
  onChange,
  placeholder = "Select a category or form",
  ariaLabel = "Select a category or form",
  className = ""
}) {
  const options = useMemo(() => flattenSelectionOptions(categories), [categories]);
  const selected = getSelectedOption(options, value);
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const rootRef = useRef(null);
  const triggerRef = useRef(null);
  const listRef = useRef(null);
  const instanceId = useId().replace(/:/g, "");
  const listId = "irpa-selection-roller-list-" + instanceId;

  useEffect(() => {
    if (!open) return;
    const selectedIndex = options.findIndex(option => option.value === value && !option.disabled);
    const firstEnabled = options.findIndex(option => !option.disabled);
    setActiveIndex(selectedIndex >= 0 ? selectedIndex : firstEnabled);
    listRef.current?.focus();
  }, [open, options, value]);

  useEffect(() => {
    if (!open) return undefined;
    const closeOutside = event => {
      if (!rootRef.current?.contains(event.target)) setOpen(false);
    };
    document.addEventListener("pointerdown", closeOutside);
    return () => document.removeEventListener("pointerdown", closeOutside);
  }, [open]);

  useEffect(() => {
    listRef.current?.querySelector('[data-active="true"]')?.scrollIntoView?.({ block: "nearest" });
  }, [activeIndex, open]);

  const choose = option => {
    if (!option || option.disabled) return;
    if (typeof onChange === "function") onChange(option.value, option);
    setOpen(false);
    triggerRef.current?.focus();
  };

  const handleKeyDown = event => {
    if (event.key === "Escape") {
      event.preventDefault();
      setOpen(false);
      triggerRef.current?.focus();
      return;
    }
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (!open) {
        setOpen(true);
        return;
      }
      setActiveIndex(current => getNextEnabledIndex(options, current, event.key === "ArrowDown" ? 1 : -1));
      return;
    }
    if (event.key === "Home" || event.key === "End") {
      event.preventDefault();
      const indexes = options.map((option, index) => ({ option, index })).filter(entry => !entry.option.disabled);
      if (indexes.length) setActiveIndex(event.key === "Home" ? indexes[0].index : indexes[indexes.length - 1].index);
      return;
    }
    if (event.key === "Enter" || event.key === " ") {
      if (!open) {
        event.preventDefault();
        setOpen(true);
      } else {
        event.preventDefault();
        choose(options[activeIndex]);
      }
    }
  };

  return (
    <div className={"irpa-selection-roller " + className} ref={rootRef}>
      <button
        ref={triggerRef}
        type="button"
        className="irpa-selection-roller__trigger"
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listId}
        onClick={() => setOpen(current => !current)}
        onKeyDown={handleKeyDown}
      >
        <span>{selected ? selected.label : placeholder}</span>
        <span className="irpa-selection-roller__chevron" aria-hidden="true">▾</span>
      </button>
      {open && (
        <div
          id={listId}
          ref={listRef}
          className="irpa-selection-roller__list"
          role="listbox"
          aria-label={ariaLabel}
          aria-activedescendant={activeIndex >= 0 ? instanceId + "-option-" + activeIndex : undefined}
          tabIndex={0}
          onKeyDown={handleKeyDown}
        >
          {options.map((option, index) => {
            const isSelected = option.value === value;
            const isActive = index === activeIndex;
            const rowClass = "irpa-selection-roller__option irpa-selection-roller__option--" + option.kind
              + (isSelected ? " is-selected" : "")
              + (isActive ? " is-active" : "");
            return (
              <div
                id={instanceId + "-option-" + index}
                key={option.kind + ":" + option.value}
                role="option"
                aria-selected={isSelected}
                aria-disabled={option.disabled || undefined}
                data-kind={option.kind}
                data-depth={option.depth}
                data-active={isActive ? "true" : "false"}
                className={rowClass}
                onMouseMove={() => { if (!option.disabled) setActiveIndex(index); }}
                onClick={() => choose(option)}
              >
                <span className="irpa-selection-roller__pointer" aria-hidden="true">
                  {isSelected ? "▶" : isActive ? "›" : ""}
                </span>
                <span className="irpa-selection-roller__label">{option.label}</span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
