import React, { useEffect, useRef, useState, type RefObject } from 'react';

const GAP = 6;
const EDGE = 8;

/**
 * A panel under its button (above it when there is no room), in the browser's top layer so no card can clip it.
 * The browser closes it on Escape and on a click outside. The button needs popoverTarget={id}
 */
export const Popover: React.FC<
  React.HTMLAttributes<HTMLDivElement> & { id: string; anchor: RefObject<HTMLElement | null>; onOpenChange: (open: boolean) => void }
> = ({ anchor, onOpenChange, className = '', children, ...rest }) => {
  const ref = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const panel = ref.current;
    if (!panel) return;
    const toggled = (e: Event) => {
      const isOpen = (e as ToggleEvent).newState === 'open';
      setOpen(isOpen);
      onOpenChange(isOpen);
    };
    panel.addEventListener('toggle', toggled);
    return () => panel.removeEventListener('toggle', toggled);
  }, [onOpenChange]);

  useEffect(() => {
    const panel = ref.current;
    if (!open || !panel) return;
    const place = () => {
      const at = anchor.current?.getBoundingClientRect();
      if (!at) return;
      const height = panel.offsetHeight;
      const below = at.bottom + GAP + height <= window.innerHeight - EDGE;
      panel.style.top = `${below ? at.bottom + GAP : Math.max(EDGE, at.top - GAP - height)}px`;
      panel.style.left = `${Math.max(EDGE, Math.min(at.left, window.innerWidth - panel.offsetWidth - EDGE))}px`;
      panel.style.minWidth = `${at.width}px`;
    };
    place();
    // The contents can change height while open (a month with six weeks)
    const size = new ResizeObserver(place);
    size.observe(panel);
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      size.disconnect();
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [open, anchor]);

  return (
    <div
      {...rest}
      ref={ref}
      popover="auto"
      // Escape closes this panel only, not the dialog around it
      onKeyDown={(e) => {
        if (e.key === 'Escape') e.stopPropagation();
        rest.onKeyDown?.(e);
      }}
      className={`fixed inset-auto m-0 max-h-[calc(100dvh-1rem)] overflow-auto rounded-xl border border-rule bg-surface text-ink shadow-2xl shadow-ink/20 ${className}`}
    >
      {children}
    </div>
  );
};
