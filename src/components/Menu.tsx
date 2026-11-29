import { useEffect, useRef, useState, type ReactNode } from "react";
import { useAnchoredPopover } from "./popover";

/**
 * A button that opens a dropdown. `children` gets a `close` function, so an item can close the menu when chosen.
 * Clicking outside or pressing Escape closes it too.
 */
export function Menu(props: {
  label: ReactNode;
  title?: string;
  className?: string;
  width?: number;
  disabled?: boolean;
  children: (close: () => void) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const style = useAnchoredPopover(open, buttonRef, props.width ?? 260);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        buttonRef.current?.focus();
      }
    };
    window.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div className="menu" ref={ref}>
      <button
        ref={buttonRef}
        className={props.className}
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="menu"
        aria-expanded={open}
        disabled={props.disabled}
        title={props.title}
      >
        {props.label} <span className="menu-caret">▾</span>
      </button>
      {open && (
        <div className="menu-pop" style={style} role="menu">
          {props.children(() => setOpen(false))}
        </div>
      )}
    </div>
  );
}

/** One choice in a menu, with its keyboard shortcut (if any) at the right. */
export function MenuItem(props: {
  onSelect: () => void;
  shortcut?: string;
  checked?: boolean;
  disabled?: boolean;
  title?: string;
  children: ReactNode;
}) {
  return (
    <button
      className="menu-item"
      role={props.checked === undefined ? "menuitem" : "menuitemradio"}
      aria-checked={props.checked}
      disabled={props.disabled}
      title={props.title}
      onClick={props.onSelect}
    >
      {props.checked !== undefined && (
        <span className="menu-check">{props.checked ? "✓" : ""}</span>
      )}
      <span className="menu-label">{props.children}</span>
      {props.shortcut && <kbd>{props.shortcut}</kbd>}
    </button>
  );
}
