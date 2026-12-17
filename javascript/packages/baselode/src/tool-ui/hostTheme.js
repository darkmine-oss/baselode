/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import { useLayoutEffect, useState, useSyncExternalStore } from 'react';

const DARK_QUERY = '(prefers-color-scheme: dark)';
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
 * no explicit theme. A `dark`/`light` class on the nearest ancestor of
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
  const page = useSyncExternalStore(
    enabled ? subscribe : subscribeNever,
    enabled ? readDocumentColorScheme : lightOnServer,
    lightOnServer,
  );
  const [ancestor, setAncestor] = useState(null);
  useIsomorphicLayoutEffect(() => {
    if (!enabled) {
      setAncestor(null);
      return undefined;
    }
    // From the root's parent: the root itself carries its own resolved theme.
    const parent = ref.current?.parentElement;
    const update = () => setAncestor(readAncestorColorScheme(parent));
    update();
    return observeAncestorClasses(parent, update);
  }, [enabled, page, ref]);
  if (!enabled) return 'light';
  return ancestor || page;
}
