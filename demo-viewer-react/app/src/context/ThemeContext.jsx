/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import { createContext, useCallback, useContext, useEffect, useState } from 'react';

// App-wide light/dark theme.  Stores the user's pick in localStorage
// so the choice survives reloads, and falls back to the OS preference
// otherwise.  Toggles a `.light` / `.dark` class on `<html>` so any
// page-level CSS (and the baselode wrapper components' custom
// properties) can re-theme through a single switch.  Liquid glass is a
// separate on/off choice over either theme (`.glass` on `<html>`).

const STORAGE_KEY = 'baselode-demo-viewer-theme';
const GLASS_STORAGE_KEY = 'baselode-demo-viewer-glass';
const VALID = new Set(['dark', 'light']);

const ThemeContext = createContext({
  theme: 'light',
  toggleTheme: () => {},
  setTheme: () => {},
  glass: false,
  setGlass: () => {},
});

function readInitialGlass() {
  if (typeof window === 'undefined') return false;
  try {
    return localStorage.getItem(GLASS_STORAGE_KEY) === 'on';
  } catch (e) {
    return false;
  }
}

function readInitialTheme() {
  if (typeof window === 'undefined') return 'light';
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored && VALID.has(stored)) return stored;
  } catch (e) {
    /* ignore */
  }
  if (typeof window.matchMedia === 'function') {
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }
  return 'light';
}

export function ThemeProvider({ children }) {
  const [theme, setThemeState] = useState(readInitialTheme);
  const [glass, setGlass] = useState(readInitialGlass);

  useEffect(() => {
    document.documentElement.classList.toggle('glass', glass);
    try {
      localStorage.setItem(GLASS_STORAGE_KEY, glass ? 'on' : 'off');
    } catch (e) {
      /* ignore */
    }
  }, [glass]);

  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('dark', theme === 'dark');
    root.classList.toggle('light', theme === 'light');
    try {
      localStorage.setItem(STORAGE_KEY, theme);
    } catch (e) {
      /* ignore */
    }
  }, [theme]);

  const setTheme = useCallback((next) => {
    if (VALID.has(next)) setThemeState(next);
  }, []);

  const toggleTheme = useCallback(() => {
    setThemeState((current) => (current === 'dark' ? 'light' : 'dark'));
  }, []);

  return (
    <ThemeContext.Provider value={{ theme, setTheme, toggleTheme, glass, setGlass }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  return useContext(ThemeContext);
}
