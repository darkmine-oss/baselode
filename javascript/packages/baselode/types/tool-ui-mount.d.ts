/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import type { ReactNode } from 'react';
import type {
  BaselodeToolUiCallbacksMap,
  BaselodeToolUiHostTheme,
  BaselodeToolUiKind,
  BaselodeToolUiPropsMap,
} from './tool-ui.js';

export type {
  BaselodeToolUiCallbacksMap,
  BaselodeToolUiHostTheme,
  BaselodeToolUiKind,
} from './tool-ui.js';
export {
  BASELODE_TOOL_UI_EVENT_TYPES,
  BASELODE_TOOL_UI_KINDS,
  BASELODE_TOOL_UI_TOOL_NAMES,
  describeBaselodeToolUiEvent,
  setBaselodeMapLibre,
} from './tool-ui.js';

/** One user interaction with a mounted widget. */
export interface BaselodeToolUiMountEvent<K extends BaselodeToolUiKind = BaselodeToolUiKind> {
  type:
    | 'property-change'
    | 'track-change'
    | 'interval-click'
    | 'depth-range-change'
    | 'view-change'
    | 'hole-click'
    | 'structure-click'
    | 'block-click'
    | 'point-click'
    | 'selection-change'
    | string;
  kind: K;
  toolName: string;
  toolCallId: string | undefined;
  payload: unknown;
}

/** What a custom state card is given for an empty, invalid or failing result. */
export interface BaselodeToolUiMountStateInfo {
  state: 'empty' | 'invalid' | 'error';
  message?: string;
  issues: ReadonlyArray<{ path?: PropertyKey[]; message: string }>;
  error?: unknown;
}

export interface BaselodeToolUiMountOptions<K extends BaselodeToolUiKind = BaselodeToolUiKind> {
  /** Called for each user interaction; describeBaselodeToolUiEvent turns one into a sentence. */
  onEvent?: (event: BaselodeToolUiMountEvent<K>) => void;
  /** Per-kind widget callbacks, as for the assistant-ui toolkit. */
  callbacks?: { [P in BaselodeToolUiKind]?: BaselodeToolUiCallbacksMap[P] };
  /** Light or dark; auto (the default) follows the page. */
  theme?: BaselodeToolUiHostTheme;
  /** Reported on events; defaults to the kind's tool name. */
  toolName?: string;
  /** Reported on events. */
  toolCallId?: string;
  /**
   * Props drawn over each result of a kind, such as
   * `{ 'collar-map': { basemap: 'none' } }` or a MapLibre style URL for the basemap.
   */
  widgetProps?: { [P in BaselodeToolUiKind]?: Partial<BaselodeToolUiPropsMap[P]> };
  /** Replaces the default state card; returns a React node. */
  renderState?: (state: BaselodeToolUiMountStateInfo) => ReactNode;
  onRenderError?: (error: unknown, info: unknown) => void;
}

export interface BaselodeToolUiMountHandle<K extends BaselodeToolUiKind = BaselodeToolUiKind> {
  /**
   * Draw new data: the result is checked again even when it is the same
   * object changed in place. Options are merged over the current ones.
   */
  update(result: unknown, options?: BaselodeToolUiMountOptions<K>): void;
  /** Change the theme or handlers only, keeping the widget's zoom, tracks and camera. */
  setOptions(options: BaselodeToolUiMountOptions<K>): void;
  /** Remove the widget and free its resources. Safe to call twice. */
  unmount(): void;
}

/**
 * Draw a Tool UI result into a DOM element, from any framework or none.
 * Invalid or empty results show a state card instead of throwing.
 */
export function mountBaselodeToolUi<K extends BaselodeToolUiKind>(
  element: Element,
  kind: K,
  result: unknown,
  options?: BaselodeToolUiMountOptions<K>,
): BaselodeToolUiMountHandle<K>;
