/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import {
  createContext,
  createElement,
  useContext,
  useLayoutEffect,
  useState,
  useSyncExternalStore,
} from 'react';

const DARK_QUERY = '(prefers-color-scheme: dark)';
const HOST_THEMES = ['auto', 'light', 'dark'];

/**
 * The host theme a `BaselodeToolUiThemeProvider` (or the assistant-ui
 * toolkit's `theme` option) sets: 'auto' (follow the page), 'light' or
 * 'dark'. A missing value means 'auto'.
 *
 * Raises
 * ------
 * TypeError
 *     For any other value, so a misspelt theme fails where it is set rather
 *     than silently following the page.
 */
export function normalizeToolUiHostTheme(theme) {
  if (theme == null) return 'auto';
  if (HOST_THEMES.includes(theme)) return theme;
  throw new TypeError(
    `Unsupported Baselode Tool UI theme: ${String(theme)} (use 'auto', 'light' or 'dark').`,
  );
}

const HostThemeContext = createContext('auto');

/**
 * Set light or dark for every Baselode Tool UI below it that was given no
 * `template` (or 3D `background`) of its own. Use it when the app's theme is
 * not visible in the page: no `dark`/`light` class on an ancestor, `<body>`
 * or `<html>`, and no `color-scheme`. 'auto', the default, restores page
 * detection; the nearest provider wins.
 *
 * Parameters
 * ----------
 * theme : 'auto' | 'light' | 'dark'
 * children : React node
 */
export function BaselodeToolUiThemeProvider({ theme = 'auto', children }) {
  return createElement(
    HostThemeContext.Provider,
    { value: normalizeToolUiHostTheme(theme) },
    children,
  );
}
const WATCHED_ATTRIBUTES = ['class', 'style', 'data-theme'];

function darkQuery() {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia(DARK_QUERY)
    : null;
}

/**
 * 'dark' or 'light' from a computed `color-scheme` value: 'dark' alone means
 * dark; 'light dark' follows the operating system; anything else is light.
 */
export function schemeFromColorScheme(value) {
  const words = `${value || ''}`.split(/\s+/);
  if (!words.includes('dark')) return 'light';
  if (!words.includes('light')) return 'dark';
  return darkQuery()?.matches ? 'dark' : 'light';
}

/**
 * The page's colour scheme: a `dark` or `light` class on <body> or <html>
 * (the convention of baselode-style, Tailwind and shadcn), else the
 * `color-scheme` the page declares, else light.
 */
export function readDocumentColorScheme() {
  if (typeof document === 'undefined') return 'light';
  const { body, documentElement } = document;
  for (const element of [body, documentElement]) {
    if (!element) continue;
    if (element.classList.contains('dark')) return 'dark';
    if (element.classList.contains('light')) return 'light';
  }
  const target = body || documentElement;
  if (!target || typeof getComputedStyle !== 'function') return 'light';
  return schemeFromColorScheme(getComputedStyle(target).colorScheme);
}

/** The scheme a `dark` or `light` class on an ancestor of *element* sets, or null. */
export function readAncestorColorScheme(element) {
  const marked = element?.closest?.('.dark, .light');
  if (!marked) return null;
  return marked.classList.contains('dark') ? 'dark' : 'light';
}

function subscribe(onChange) {
  if (typeof document === 'undefined') return () => {};
  const observer = typeof MutationObserver === 'function' ? new MutationObserver(onChange) : null;
  for (const element of [document.documentElement, document.body]) {
    if (element) observer?.observe(element, { attributes: true, attributeFilter: WATCHED_ATTRIBUTES });
  }
  const media = darkQuery();
  media?.addEventListener?.('change', onChange);
  return () => {
    observer?.disconnect();
    media?.removeEventListener?.('change', onChange);
  };
}

// useLayoutEffect warns during server rendering; nothing to measure there.
const useIsomorphicLayoutEffect = typeof document === 'undefined'
  ? () => {}
  : useLayoutEffect;

/**
 * Call *onChange* when the class of *element* or any of its ancestors below
 * <html> and <body> (which `subscribe` watches) changes, so a container
 * switched between `light` and `dark` re-themes the Tool UIs inside it.
 */
function observeAncestorClasses(element, onChange) {
  if (!element || typeof MutationObserver !== 'function') return undefined;
  const observer = new MutationObserver(onChange);
  const roots = new Set([document.documentElement, document.body]);
  for (let node = element; node && !roots.has(node); node = node.parentElement) {
    observer.observe(node, { attributes: true, attributeFilter: ['class'] });
  }
  return () => observer.disconnect();
}

const subscribeNever = () => () => {};
const lightOnServer = () => 'light';

/**
 * The host's colour scheme, 'light' or 'dark', for a Tool UI that was given
 * no explicit theme. A `BaselodeToolUiThemeProvider` set to 'light' or
 * 'dark' wins, and nothing is observed. Otherwise a `dark`/`light` class on
 * the nearest ancestor of
 * `ref.current` wins; otherwise the page's scheme applies. Both are followed
 * live: class changes on the ancestors, <html> and <body>, and the operating
 * system's scheme. Server
 * rendering and hydration use light, then the client corrects it before paint.
 *
 * Parameters
 * ----------
 * ref : React ref
 *     The Tool UI's root element.
 * enabled : boolean
 *     False when the Tool UI has an explicit theme: nothing is observed and
 *     'light' is returned.
 *
 * Returns
 * -------
 * 'light' | 'dark'
 */
export function useHostColorScheme(ref, enabled = true) {
  const hostTheme = useContext(HostThemeContext);
  const detect = enabled && hostTheme === 'auto';
  const page = useSyncExternalStore(
    detect ? subscribe : subscribeNever,
    detect ? readDocumentColorScheme : lightOnServer,
    lightOnServer,
  );
  const [ancestor, setAncestor] = useState(null);
  useIsomorphicLayoutEffect(() => {
    if (!detect) {
      setAncestor(null);
      return undefined;
    }
    // From the root's parent: the root itself carries its own resolved theme.
    const parent = ref.current?.parentElement;
    const update = () => setAncestor(readAncestorColorScheme(parent));
    update();
    return observeAncestorClasses(parent, update);
  }, [detect, page, ref]);
  if (!enabled) return 'light';
  if (hostTheme !== 'auto') return hostTheme;
  return ancestor || page;
}
