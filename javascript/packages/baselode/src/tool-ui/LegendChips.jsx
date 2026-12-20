/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// A legend entry's identity: its name and colour (two series can share a
// name), unless the entry gives its own key.
export function legendKey(item) {
  return item.key ?? `${item.label}\u0000${item.color}`;
}

/**
 * Legend entries as chips, each a button that shows or hides its entry.
 * Used under strip-log plots and the collar map.
 */
export function LegendChips({ title, items, hidden, onToggle }) {
  return (
    <ul className="baselode-tool-strip-log__chips" aria-label={title ? `${title} legend` : 'Legend'}>
      {title && <li className="baselode-tool-strip-log__chips-title">{title}</li>}
      {items.map((item) => {
        const key = legendKey(item);
        const off = hidden?.has(key) === true;
        return (
          <li key={key} className="baselode-tool-strip-log__chip">
            {/* Shows or hides the entry's traces, as Plotly's legend does. */}
            <button
              type="button"
              className={`baselode-tool-strip-log__chip-toggle${off ? ' is-off' : ''}`}
              aria-pressed={!off}
              title={off ? `Show ${item.label}` : `Hide ${item.label}`}
              onClick={() => onToggle?.(item)}
            >
              <span className="baselode-tool-strip-log__chip-swatch" style={{ backgroundColor: item.color }} />
              {item.label}
            </button>
          </li>
        );
      })}
    </ul>
  );
}
