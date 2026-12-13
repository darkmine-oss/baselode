/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { useCallback, useLayoutEffect, useRef, useState } from 'react';

/**
 * Whether merging `patch` into `current` with object spread would change it:
 * spread copies own enumerable keys, symbols included, and adds a key that
 * is absent even when its value is undefined.
 */
function patchChanges(current, patch) {
  if (patch == null) return false;
  if (typeof patch !== 'object') return true;
  return Reflect.ownKeys(patch).some((key) => Object.prototype.propertyIsEnumerable.call(patch, key)
    && (current == null
      || !Object.prototype.hasOwnProperty.call(current, key)
      || !Object.is(current[key], patch[key])));
}

/**
 * Controlled / uncontrolled state hook used by every panel.
 *
 * When the caller passes `{ value, onChange }`, the hook is fully
 * controlled — `value` is the source of truth and every setter
 * routes back through `onChange`.  Mode is locked on first render;
 * a runtime switch (controlled ↔ uncontrolled) would lose user
 * picks, so we warn instead of toggling.
 *
 * When `value` or `onChange` is missing, the hook is uncontrolled —
 * it holds its own state seeded from `defaultValue`.
 *
 * The returned setter accepts either a flat patch object (merged
 * into the current state) or a function `(current) => patch` —
 * matching the way callers thread defaults through `useEffect`s
 * without listing the state itself as a dep.
 *
 * @param {Object} options
 * @param {Object} [options.value] - Controlled value (caller-owned).
 * @param {Function} [options.onChange] - Notified with the next
 *   state object whenever a setter is invoked in controlled mode.
 * @param {Object} options.defaultValue - Initial state in
 *   uncontrolled mode; ignored in controlled mode.
 * @returns {[Object, Function]} `[state, setState]` — setState
 *   accepts `(current) => patch` or a flat patch object and merges
 *   it into the current state shallowly.
 */
export function useControllable({ value, onChange, defaultValue } = {}) {
  // The panel state is always an object — accept controlled mode
  // only when the caller actually hands us one.  This rejects
  // `value: null` (a common "not ready yet" sentinel) and
  // `value: undefined`, both of which would otherwise enter
  // controlled mode and then crash the first `{ ...value }` spread.
  const isControlled = (
    value !== null
    && typeof value === 'object'
    && typeof onChange === 'function'
  );
  const controlledRef = useRef(isControlled);
  // Default the internal store to `{}` so an uncontrolled caller
  // that omits `defaultValue` doesn't crash the merge below.
  const [internal, setInternal] = useState(() => defaultValue ?? {});

  // Warn (dev only) if the caller flips between controlled and
  // uncontrolled — React's own components do the same and the
  // mid-life switch loses state silently otherwise.
  if (process.env.NODE_ENV !== 'production' && controlledRef.current !== isControlled) {
    // eslint-disable-next-line no-console
    console.warn(
      'useControllable: panel switched between controlled and uncontrolled modes — ' +
      'pass a stable `value` + `onChange` from the first render.'
    );
  }

  // The latest committed controlled value: a setter captured from an older
  // render must not skip a patch just because it matches that older value.
  const committedValueRef = useRef(value);
  useLayoutEffect(() => {
    committedValueRef.current = value;
  });

  const setState = useCallback((patchOrFn) => {
    if (isControlled) {
      const current = value;
      const patch = typeof patchOrFn === 'function' ? patchOrFn(current) : patchOrFn;
      // Patches returning null / undefined are a no-op (the current state
      // stays), as are patches that change nothing in the current value,
      // which keeps the panel from re-plotting on an unchanged state.
      if (patch == null) return;
      if (current === committedValueRef.current && !patchChanges(current, patch)) return;
      onChange({ ...current, ...patch });
      return;
    }
    setInternal((current) => {
      const patch = typeof patchOrFn === 'function' ? patchOrFn(current) : patchOrFn;
      if (!patchChanges(current, patch)) return current;
      return { ...current, ...patch };
    });
  }, [isControlled, value, onChange]);

  return [isControlled ? value : internal, setState];
}
