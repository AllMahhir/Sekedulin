import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { DropdownOption } from '../types';

interface FloatingDropdownProps {
  id?: string;
  options: DropdownOption[];
  value: string;
  onChange: (nextValue: string) => void;
}

export function FloatingDropdown({ id, options, value, onChange }: FloatingDropdownProps) {
  const [open, setOpen] = useState(false);
  const [visible, setVisible] = useState(false);
  const [menuStyle, setMenuStyle] = useState<{
    width: number;
    left: number;
    top?: number;
    bottom?: number;
    openUp: boolean;
  }>({ width: 160, left: 10, top: 0, openUp: false });

  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  const selectedOpt = options.find((o) => o.value === value) || options[0];

  const closeMenu = () => {
    setVisible(false);
    setTimeout(() => {
      setOpen(false);
    }, 200);
  };

  useLayoutEffect(() => {
    if (!open || !triggerRef.current) return;

    const positionMenu = () => {
      if (!triggerRef.current) return;
      const rect = triggerRef.current.getBoundingClientRect();
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const gap = 8;
      const width = Math.max(rect.width, 160);
      const left = Math.min(Math.max(10, rect.left), vw - width - 10);

      const estHeight = Math.min(menuRef.current?.scrollHeight || 220, 240);
      const spaceBelow = vh - rect.bottom - gap;
      const spaceAbove = rect.top - gap;
      const openUp = spaceBelow < estHeight && spaceAbove > spaceBelow;

      setMenuStyle({
        width,
        left,
        openUp,
        top: openUp ? undefined : rect.bottom + gap,
        bottom: openUp ? vh - rect.top + gap : undefined,
      });
    };

    positionMenu();
    const raf = requestAnimationFrame(() => {
      positionMenu();
      setVisible(true);
    });
    return () => cancelAnimationFrame(raf);
  }, [open, options.length]);

  useEffect(() => {
    if (!open) return;

    const onDocClick = (e: MouseEvent) => {
      const target = e.target as Node;
      if (triggerRef.current?.contains(target) || menuRef.current?.contains(target)) return;
      closeMenu();
    };
    const onViewportChange = () => closeMenu();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeMenu();
    };

    document.addEventListener('click', onDocClick);
    window.addEventListener('resize', onViewportChange);
    window.addEventListener('scroll', onViewportChange, true);
    document.addEventListener('keydown', onKeyDown);

    return () => {
      document.removeEventListener('click', onDocClick);
      window.removeEventListener('resize', onViewportChange);
      window.removeEventListener('scroll', onViewportChange, true);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  return (
    <div id={id}>
      <button
        ref={triggerRef}
        type="button"
        className="dd-trigger"
        aria-haspopup="listbox"
        aria-expanded={open && visible ? 'true' : 'false'}
        onClick={(e) => {
          e.stopPropagation();
          if (open) {
            closeMenu();
          } else {
            setVisible(false);
            setOpen(true);
          }
        }}
      >
        <span className="dd-val">
          {selectedOpt?.dot && <span className={`dd-dot ${selectedOpt.dot}`} />}
          <span>{selectedOpt?.label}</span>
        </span>
        <span className="dd-chev">
          <svg
            width="15"
            height="15"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <polyline points="6 9 12 15 18 9" />
          </svg>
        </span>
      </button>

      {open &&
        createPortal(
          <div
            ref={menuRef}
            className={`dd-floating-menu${menuStyle.openUp ? ' open-up' : ''}${visible ? ' visible' : ''}`}
            role="listbox"
            style={{
              width: `${menuStyle.width}px`,
              left: `${menuStyle.left}px`,
              top: menuStyle.top !== undefined ? `${menuStyle.top}px` : 'auto',
              bottom: menuStyle.bottom !== undefined ? `${menuStyle.bottom}px` : 'auto',
            }}
          >
            {options.map((opt) => {
              const isSelected = opt.value === value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  className={`dd-option${isSelected ? ' selected' : ''}`}
                  role="option"
                  aria-selected={isSelected ? 'true' : 'false'}
                  onClick={(e) => {
                    e.stopPropagation();
                    onChange(opt.value);
                    closeMenu();
                  }}
                >
                  <span className="dd-option-left">
                    {opt.dot && <span className={`dd-dot ${opt.dot}`} />}
                    <span>{opt.label}</span>
                  </span>
                  <span className="dd-check">
                    <svg
                      width="13"
                      height="13"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="3.2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <polyline points="20 6 9 17 4 12" />
                    </svg>
                  </span>
                </button>
              );
            })}
          </div>,
          document.body
        )}
    </div>
  );
}
