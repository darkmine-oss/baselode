/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { defineToolkit } from '@assistant-ui/react';
import { useMemo } from 'react';
import {
  BaselodeToolUiThemeProvider,
  normalizeToolUiHostTheme,
} from '../tool-ui/hostTheme.js';
import {
  BASELODE_TOOL_UI_CONTRACTS,
  BASELODE_TOOL_UI_KINDS,
  BASELODE_TOOL_UI_TOOL_NAMES,
  getBaselodeToolUiContract,
  resolveBaselodeToolUiToolNames,
} from '../tool-ui/contracts.js';
import { BASELODE_TOOL_UI_EVENT_TYPES, describeBaselodeToolUiEvent } from '../tool-ui/events.js';
import {
  BaselodeToolUiResultView,
  BaselodeToolUiState,
  checkWidgetProps,
  DEFAULT_STATE_MESSAGES,
  renderDefaultState,
  toolUiEventProps,
} from '../tool-ui/resultView.jsx';

// The default state card, under the name this module has always exported.
export const BaselodeAssistantToolState = BaselodeToolUiState;

function resolveStateRenderer(options) {
  return typeof options.renderState === 'function'
    ? options.renderState
    : renderDefaultState;
}

function incompleteMessage(status) {
  if (status?.reason === 'cancelled') return 'The visualisation tool was cancelled.';
  if (status?.reason === 'error' && status.error instanceof Error) {
    return status.error.message;
  }
  return DEFAULT_STATE_MESSAGES.incomplete;
}

export function createBaselodeAssistantToolRenderer(kind, options = {}) {
  if (!getBaselodeToolUiContract(kind)) {
    throw new TypeError(`Unknown Baselode Tool UI kind: ${String(kind)}`);
  }
  const payloadSource = options.payloadSource || 'result';
  if (!['result', 'args'].includes(payloadSource)) {
    throw new TypeError(`Unsupported Baselode Tool UI payload source: ${payloadSource}`);
  }
  const renderState = resolveStateRenderer(options);
  const hostTheme = normalizeToolUiHostTheme(options.theme);

  function BaselodeAssistantToolRenderer(part) {
    const content = useToolPartContent(part);
    if (hostTheme === 'auto') return content;
    return <BaselodeToolUiThemeProvider theme={hostTheme}>{content}</BaselodeToolUiThemeProvider>;
  }

  // A hook (it calls useMemo), so it runs on every render of the renderer.
  function useToolPartContent(part) {
    const status = part.status || { type: part.result === undefined ? 'running' : 'complete' };
    const payload = payloadSource === 'args' ? part.args : part.result;
    const componentEventProps = useMemo(
      () => toolUiEventProps(kind, {
        toolName: part.toolName,
        toolCallId: part.toolCallId,
      }, options),
      [part.toolName, part.toolCallId],
    );

    if (status.type === 'running') {
      return renderState({ state: 'running', issues: [], part });
    }
    if (status.type === 'requires-action') {
      return renderState({ state: 'requires-action', issues: [], part });
    }
    if (status.type === 'incomplete' || part.isError) {
      return renderState({
        state: 'incomplete',
        message: incompleteMessage(status),
        error: status.error,
        issues: [],
        part,
      });
    }
    return (
      <BaselodeToolUiResultView
        kind={kind}
        payload={payload}
        eventProps={componentEventProps}
        hostProps={options.widgetProps?.[kind]}
        renderState={renderState}
        onRenderError={options.onRenderError}
        part={part}
      />
    );
  }

  BaselodeAssistantToolRenderer.displayName = `BaselodeAssistantToolRenderer(${kind})`;
  return BaselodeAssistantToolRenderer;
}

export function createBaselodeAssistantUiToolkit(options = {}) {
  const toolNames = resolveBaselodeToolUiToolNames(options.toolNames);
  checkWidgetProps(options.widgetProps);

  const toolkit = {};
  for (const kind of Object.keys(BASELODE_TOOL_UI_CONTRACTS)) {
    toolkit[toolNames[kind]] = {
      type: 'backend',
      display: options.display || 'standalone',
      render: createBaselodeAssistantToolRenderer(kind, options),
    };
  }
  return defineToolkit(toolkit);
}

export { setBaselodeMapLibre } from '../tool-ui/maplibre.js';
export {
  BASELODE_TOOL_UI_EVENT_TYPES,
  describeBaselodeToolUiEvent,
  BASELODE_TOOL_UI_KINDS,
  BASELODE_TOOL_UI_TOOL_NAMES,
  BaselodeToolUiThemeProvider,
};
