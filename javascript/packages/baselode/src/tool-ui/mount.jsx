/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// `baselode/tool-ui/mount`: draw a Tool UI result into a DOM element from
// any framework, or none. React and react-dom still run underneath (they
// are peer dependencies), but the caller writes no React.

import { createRoot } from 'react-dom/client';
import { BaselodeToolUiThemeProvider, normalizeToolUiHostTheme } from './hostTheme.js';
import { BASELODE_TOOL_UI_CONTRACTS, resolveBaselodeToolUiToolNames } from './contracts.js';
import {
  BaselodeToolUiResultView,
  checkWidgetProps,
  renderDefaultState,
  toolUiEventProps,
} from './resultView.jsx';

const OPTION_KEYS = new Set(['onEvent', 'callbacks', 'theme', 'toolName', 'toolCallId', 'renderState', 'onRenderError', 'widgetProps']);

function checkOptions(options) {
  if (!options || typeof options !== 'object' || Array.isArray(options)) {
    throw new TypeError('Baselode Tool UI mount options must be an object.');
  }
  const unknown = Object.keys(options).filter((key) => !OPTION_KEYS.has(key));
  if (unknown.length) {
    throw new TypeError(`Unknown Baselode Tool UI mount option: ${unknown.join(', ')}`);
  }
  if (options.onEvent !== undefined && typeof options.onEvent !== 'function') {
    throw new TypeError('onEvent must be a function.');
  }
  if (options.renderState !== undefined && typeof options.renderState !== 'function') {
    throw new TypeError('renderState must be a function returning a React node.');
  }
  normalizeToolUiHostTheme(options.theme);
  checkWidgetProps(options.widgetProps);
}

/**
 * Draw a Tool UI result into `element`.
 *
 * @param {Element} element - Where to draw; its contents are replaced.
 * @param {string} kind - Widget kind, e.g. 'strip-log' or '3d-scene'.
 * @param {*} result - The tool result. Invalid or empty results show a
 *   state card listing the problems instead of throwing.
 * @param {object} [options]
 * @param {function} [options.onEvent] - Called with
 *   `{ type, kind, toolName, toolCallId, payload }` for each user
 *   interaction; describeBaselodeToolUiEvent turns one into a sentence.
 * @param {object} [options.callbacks] - Per-kind widget callbacks, as for
 *   the assistant-ui toolkit.
 * @param {'auto'|'light'|'dark'} [options.theme='auto'] - Light or dark;
 *   auto follows the page.
 * @param {string} [options.toolName] - Reported on events; defaults to the
 *   kind's tool name.
 * @param {string} [options.toolCallId] - Reported on events.
 * @param {object} [options.widgetProps] - Props drawn over the result's
 *   own, per widget kind, such as `{ 'collar-map': { basemap: 'none' } }`.
 * @returns {{ update: function, setOptions: function, unmount: function }}
 *   `update(result, options?)` draws new data: the result is checked again
 *   even when it is the same object changed in place, and options are
 *   merged over the current ones. `setOptions(options)` changes the theme or
 *   handlers only, keeping the widget's state (zoom, selected tracks,
 *   camera). `unmount()` removes the widget and frees its resources.
 */
export function mountBaselodeToolUi(element, kind, result, options = {}) {
  if (!element || typeof element.appendChild !== 'function') {
    throw new TypeError('mountBaselodeToolUi needs a DOM element to draw into.');
  }
  if (typeof kind !== 'string' || !Object.hasOwn(BASELODE_TOOL_UI_CONTRACTS, kind)) {
    throw new TypeError(`Unknown Baselode Tool UI kind: ${String(kind)}`);
  }
  checkOptions(options);
  const defaultToolName = resolveBaselodeToolUiToolNames()[kind];
  const root = createRoot(element);
  let current = { result, options };
  let revision = 0;
  let mounted = true;

  function render() {
    const { options: currentOptions } = current;
    const theme = normalizeToolUiHostTheme(currentOptions.theme);
    const eventProps = toolUiEventProps(kind, {
      toolName: currentOptions.toolName || defaultToolName,
      toolCallId: currentOptions.toolCallId,
    }, currentOptions);
    const view = (
      <BaselodeToolUiResultView
        kind={kind}
        payload={current.result}
        revision={revision}
        eventProps={eventProps}
        hostProps={currentOptions.widgetProps?.[kind]}
        renderState={currentOptions.renderState || renderDefaultState}
        onRenderError={currentOptions.onRenderError}
      />
    );
    // Always the provider ('auto' follows the page), so a theme change
    // updates the context instead of replacing the widget and its state.
    root.render(<BaselodeToolUiThemeProvider theme={theme}>{view}</BaselodeToolUiThemeProvider>);
  }

  render();
  function requireMounted() {
    if (!mounted) throw new Error('This Baselode Tool UI widget has been unmounted.');
  }

  return Object.freeze({
    update(nextResult, nextOptions = {}) {
      requireMounted();
      checkOptions(nextOptions);
      current = { result: nextResult, options: { ...current.options, ...nextOptions } };
      revision += 1;
      render();
    },
    setOptions(nextOptions) {
      requireMounted();
      checkOptions(nextOptions);
      current = { ...current, options: { ...current.options, ...nextOptions } };
      render();
    },
    unmount() {
      if (!mounted) return;
      mounted = false;
      root.unmount();
    },
  });
}

export { BASELODE_TOOL_UI_KINDS, BASELODE_TOOL_UI_TOOL_NAMES } from './contracts.js';
export { BASELODE_TOOL_UI_EVENT_TYPES, describeBaselodeToolUiEvent } from './events.js';
export { setBaselodeMapLibre } from './maplibre.js';
