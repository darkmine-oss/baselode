/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// Draws one Tool UI result: parses it, shows a state card when it is
// invalid, empty or fails to draw, and wires the widget's callbacks to
// onEvent. Shared by the assistant-ui toolkit and mountBaselodeToolUi.

import { Component, useMemo, useRef } from 'react';

// Structural equality of parsed data: arrays and plain objects by content
// and key order (strip logs list columns in key order), everything else by
// Object.is (so NaN, null and -0 stay distinct).
function sameData(a, b) {
  if (Object.is(a, b)) return true;
  if (Array.isArray(a)) {
    return Array.isArray(b) && a.length === b.length && a.every((item, i) => sameData(item, b[i]));
  }
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(b)) return false;
  if (Object.getPrototypeOf(a) !== Object.prototype || Object.getPrototypeOf(b) !== Object.prototype) return false;
  const keys = Object.keys(a);
  const otherKeys = Object.keys(b);
  return keys.length === otherKeys.length
    && keys.every((key, i) => otherKeys[i] === key && sameData(a[key], b[key]));
}
import { useHostColorScheme } from './hostTheme.js';
import {
  BASELODE_TOOL_UI_CONTRACTS,
  isBaselodeToolUiResultEmpty,
  parseBaselodeToolUiResult,
} from './contracts.js';
import { BASELODE_TOOL_UI_EVENT_TYPES } from './events.js';

export const DEFAULT_STATE_MESSAGES = Object.freeze({
  running: 'Preparing visualisation…',
  'requires-action': 'Waiting for the tool to continue…',
  incomplete: 'The visualisation tool did not complete.',
  empty: 'The tool returned no visualisation data.',
  invalid: 'The tool returned an invalid visualisation contract.',
  error: 'The visualisation could not be rendered.',
});

function issueSummary(issues) {
  return (issues || []).map((issue) => {
    const path = issue.path?.length ? issue.path.join('.') : 'result';
    return `${path}: ${issue.message}`;
  });
}

export function BaselodeToolUiState({ state, message, issues = [] }) {
  const isError = state === 'invalid' || state === 'incomplete' || state === 'error';
  const summaries = issueSummary(issues);
  // The same light or dark as the Tool UI cards: the nearest dark/light
  // class, else the page's scheme.
  const rootRef = useRef(null);
  const scheme = useHostColorScheme(rootRef);
  return (
    <section
      ref={rootRef}
      className={`baselode-assistant-tool-state baselode-assistant-tool-state--${state}`}
      data-baselode-theme={scheme === 'dark' ? 'baselode-dark' : 'baselode'}
      data-baselode-tool-state={state}
      role={isError ? 'alert' : 'status'}
      aria-live={isError ? 'assertive' : 'polite'}
    >
      <p>{message || DEFAULT_STATE_MESSAGES[state] || DEFAULT_STATE_MESSAGES.error}</p>
      {summaries.length > 0 && (
        <details>
          <summary>Contract details</summary>
          <ul>
            {summaries.map((summary) => <li key={summary}>{summary}</li>)}
          </ul>
        </details>
      )}
    </section>
  );
}

class BaselodeToolErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidUpdate(previousProps) {
    if (this.state.error && previousProps.resetKey !== this.props.resetKey) {
      this.setState({ error: null });
    }
  }

  componentDidCatch(error, info) {
    this.props.onRenderError?.(error, info);
  }

  render() {
    if (this.state.error) {
      return this.props.renderState({
        state: 'error',
        message: this.state.error?.message || DEFAULT_STATE_MESSAGES.error,
        error: this.state.error,
        issues: [],
      });
    }
    return this.props.children;
  }
}

export function renderDefaultState(state) {
  return <BaselodeToolUiState {...state} />;
}

/**
 * The widget props that report each of the kind's callbacks to
 * `callbacks[kind][name]` and `onEvent({ type, kind, toolName, toolCallId, payload })`.
 */
export function toolUiEventProps(kind, toolIdentity, options) {
  const contract = BASELODE_TOOL_UI_CONTRACTS[kind];
  const configured = options.callbacks?.[kind] || {};
  const props = {};
  for (const callbackName of contract.callbacks) {
    const directCallback = configured[callbackName];
    if (!directCallback && !options.onEvent) continue;
    props[callbackName] = (payload) => {
      directCallback?.(payload);
      options.onEvent?.({
        type: BASELODE_TOOL_UI_EVENT_TYPES[callbackName] || callbackName,
        kind,
        toolName: toolIdentity.toolName,
        toolCallId: toolIdentity.toolCallId,
        payload,
      });
    };
  }
  return props;
}

/**
 * Check a host's `widgetProps` option: an object mapping widget kinds to
 * props drawn over each result of that kind, such as
 * `{ 'collar-map': { basemap: 'none' } }`.
 *
 * @throws {TypeError} For anything else.
 */
// A callback in widgetProps and the same event's handler both run.
function withHostCallbacks(eventProps, hostProps) {
  if (!hostProps || !eventProps) return eventProps;
  const merged = { ...eventProps };
  Object.keys(eventProps).forEach((name) => {
    const own = hostProps[name];
    const handler = eventProps[name];
    if (typeof own === 'function' && typeof handler === 'function') {
      merged[name] = (...args) => {
        own(...args);
        handler(...args);
      };
    }
  });
  return merged;
}

export function checkWidgetProps(widgetProps) {
  if (widgetProps === undefined) return;
  const plain = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
  if (!plain(widgetProps)) {
    throw new TypeError('widgetProps must be an object mapping widget kinds to props.');
  }
  Object.entries(widgetProps).forEach(([kind, props]) => {
    if (!Object.hasOwn(BASELODE_TOOL_UI_CONTRACTS, kind)) {
      throw new TypeError(`widgetProps names an unknown Baselode Tool UI kind: ${kind}`);
    }
    if (!plain(props)) {
      throw new TypeError(`widgetProps['${kind}'] must be an object of props.`);
    }
  });
}

/**
 * Parse and draw a completed tool result, or the state card for an empty,
 * invalid or failing one. A new `revision` re-parses the same payload
 * object, for callers that change a result in place and redraw it.
 * `hostProps` are drawn over the result's own props.
 */
export function BaselodeToolUiResultView({
  kind,
  payload,
  revision,
  eventProps,
  hostProps,
  renderState = renderDefaultState,
  onRenderError,
  part,
}) {
  const contract = BASELODE_TOOL_UI_CONTRACTS[kind];
  const present = payload !== undefined && payload !== null;
  // Widgets treat new data objects as new content (the strip log resets its
  // tracks, the 3D scene reframes), so when a redraw validates to the same
  // data as last time, keep the last parse and its objects.
  const lastParse = useRef(null);
  const parsed = useMemo(() => {
    if (!present) return null;
    const next = parseBaselodeToolUiResult(kind, payload);
    const last = lastParse.current;
    if (next.success && last?.kind === kind && last.parsed.success && sameData(last.parsed.data, next.data)) {
      return last.parsed;
    }
    lastParse.current = { kind, parsed: next };
    return next;
  }, [kind, payload, present, revision]);
  if (!present) {
    return renderState({ state: 'empty', issues: [], part });
  }
  if (!parsed.success) {
    return renderState({
      state: 'invalid',
      error: parsed.error,
      issues: parsed.error.issues,
      part,
    });
  }
  if (isBaselodeToolUiResultEmpty(kind, parsed.data)) {
    return renderState({ state: 'empty', issues: [], part });
  }
  return (
    <BaselodeToolErrorBoundary
      resetKey={revision === undefined ? payload : `${revision}`}
      renderState={renderState}
      onRenderError={onRenderError}
    >
      {/* Keyed by the result id: a different result starts the widget
          afresh (zoom, selected tracks, camera); the same id keeps them. */}
      {/* The host's props (widgetProps) win over the result's own. */}
      <contract.Component key={parsed.data.id} {...parsed.data} {...hostProps} {...withHostCallbacks(eventProps, hostProps)} />
    </BaselodeToolErrorBoundary>
  );
}
