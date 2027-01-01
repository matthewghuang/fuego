import { useEffect, useMemo, useRef, useState } from 'react';
import { SearchIcon, XIcon } from './Icons';

export interface CommandItem {
  id: string;
  group: 'Actions' | 'Views' | 'Scenarios' | 'Milestones';
  title: string;
  subtitle?: string;
  shortcut?: string;
  keywords?: string;
  run: () => void;
}

interface CommandPaletteProps {
  open: boolean;
  items: CommandItem[];
  onClose: () => void;
}

export function CommandPalette({ open, items, onClose }: CommandPaletteProps) {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items;
    const tokens = q.split(/\s+/).filter(Boolean);
    return items.filter((item) => {
      const hay = `${item.title} ${item.subtitle ?? ''} ${item.group} ${item.keywords ?? ''}`.toLowerCase();
      return tokens.every((tok) => hay.includes(tok));
    });
  }, [items, query]);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setActiveIndex(0);
    window.setTimeout(() => inputRef.current?.focus(), 0);
  }, [open]);

  useEffect(() => {
    setActiveIndex((idx) => (filtered.length === 0 ? 0 : Math.min(idx, filtered.length - 1)));
  }, [filtered.length]);

  if (!open) return null;

  const execute = (item: CommandItem | undefined) => {
    if (!item) return;
    onClose();
    item.run();
  };

  return (
    <div
      className="modal-backdrop palette-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Command palette"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="palette-panel">
        <div className="palette-search-row">
          <SearchIcon size={15} />
          <input
            ref={inputRef}
            type="text"
            className="palette-input"
            placeholder="Type a command, scenario, tab, or milestone…"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setActiveIndex(0);
            }}
            onKeyDown={(event) => {
              if (event.key === 'ArrowDown') {
                event.preventDefault();
                setActiveIndex((i) => (filtered.length === 0 ? 0 : (i + 1) % filtered.length));
              } else if (event.key === 'ArrowUp') {
                event.preventDefault();
                setActiveIndex((i) =>
                  filtered.length === 0 ? 0 : (i - 1 + filtered.length) % filtered.length,
                );
              } else if (event.key === 'Enter') {
                event.preventDefault();
                execute(filtered[activeIndex]);
              } else if (event.key === 'Escape') {
                event.preventDefault();
                onClose();
              }
            }}
          />
          <kbd className="kbd-hint">ESC</kbd>
          <button
            type="button"
            className="icon-button"
            onClick={onClose}
            aria-label="Close command palette"
          >
            <XIcon size={14} />
          </button>
        </div>

        <div className="palette-list" role="listbox">
          {filtered.length === 0 ? (
            <div className="palette-empty">No matching commands for &ldquo;{query}&rdquo;.</div>
          ) : (
            filtered.map((item, idx) => {
              const prevGroup = idx > 0 ? filtered[idx - 1].group : null;
              const showGroup = item.group !== prevGroup;
              const selected = idx === activeIndex;
              return (
                <div key={item.id}>
                  {showGroup ? <div className="palette-group">{item.group}</div> : null}
                  <button
                    type="button"
                    role="option"
                    aria-selected={selected}
                    className={selected ? 'palette-item active' : 'palette-item'}
                    onMouseEnter={() => setActiveIndex(idx)}
                    onClick={() => execute(item)}
                  >
                    <span className="palette-item-main">
                      <span className="palette-item-title">{item.title}</span>
                      {item.subtitle ? (
                        <span className="palette-item-sub">{item.subtitle}</span>
                      ) : null}
                    </span>
                    {item.shortcut ? <kbd className="kbd-hint">{item.shortcut}</kbd> : null}
                  </button>
                </div>
              );
            })
          )}
        </div>

        <div className="palette-footer">
          <span>
            <kbd className="kbd-hint">↑</kbd> <kbd className="kbd-hint">↓</kbd> navigate
          </span>
          <span>
            <kbd className="kbd-hint">↵</kbd> select
          </span>
          <span>
            <kbd className="kbd-hint">⌘K</kbd> toggle palette
          </span>
        </div>
      </div>
    </div>
  );
}
