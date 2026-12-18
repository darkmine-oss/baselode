# SPDX-License-Identifier: GPL-3.0-or-later

# Copyright (C) 2026 Darkmine Pty Ltd

"""Model tool definitions and JSON Schemas for the chat Tool UI widgets.

``tool_ui_definitions.json`` is generated from the JavaScript package's zod
schemas, so both languages describe the same payloads.  After changing
``javascript/packages/baselode/src/tool-ui/schema.js`` or
``toolDefinitions.js``, regenerate it with::

    python scripts/sync_tool_ui_definitions.py

``test/test_tool_ui.py`` fails while the file is out of date.
"""

import copy
import functools
import json
import pathlib

DEFINITIONS_PATH = pathlib.Path(__file__).resolve().parent / "tool_ui_definitions.json"


@functools.lru_cache(maxsize=1)
def _document():
    with DEFINITIONS_PATH.open("r", encoding="utf-8") as handle:
        return json.load(handle)


def _tools():
    return tuple(_document()["tools"])


def widget_kinds():
    """Return the widget kinds, in registry order.

    Returns
    -------
    list of str
        ``strip-log``, ``3d-scene``, ``geophysics-raster``,
        ``scatter-plot``, ``histogram-plot``, ``box-plot``,
        ``violin-plot`` and ``ternary-plot``.
    """
    return [tool["kind"] for tool in _tools()]


def _tool(kind):
    for tool in _tools():
        if isinstance(kind, str) and tool["kind"] == kind:
            return tool
    raise ValueError(f"unknown Tool UI kind {kind!r}; expected one of {widget_kinds()}")


def resolve_tool_names(overrides=None):
    """Return the tool name of every widget kind.

    Parameters
    ----------
    overrides : dict, optional
        Kind to tool name, renaming some tools.

    Returns
    -------
    dict
        Kind to tool name, for every kind.

    Raises
    ------
    ValueError
        For an unknown kind, a blank name, or two kinds sharing a name.
    """
    if overrides is None:
        overrides = {}
    if not isinstance(overrides, dict):
        raise ValueError("tool name overrides must be a dict of kind to tool name")
    for kind in overrides:
        _tool(kind)
    names = {tool["kind"]: overrides.get(tool["kind"], tool["name"]) for tool in _tools()}
    for kind, name in names.items():
        if not isinstance(name, str) or not name.strip():
            raise ValueError(f"tool name for {kind!r} must be a non-empty string")
    if len(set(names.values())) != len(names):
        raise ValueError("Tool UI tool names must be unique")
    return names


def kind_for_tool_name(name, overrides=None):
    """Return the widget kind a tool name draws, or ``None``.

    Use it to route a model's tool call to ``validate_tool_ui_payload``.

    Parameters
    ----------
    name : str
        Tool name from the model's tool call.
    overrides : dict, optional
        The same renames given to ``tool_definitions``.

    Returns
    -------
    str or None
    """
    for kind, candidate in resolve_tool_names(overrides).items():
        if candidate == name:
            return kind
    return None


def tool_name(kind):
    """Return the default tool name for a widget kind.

    Parameters
    ----------
    kind : str
        A widget kind from ``widget_kinds()``.

    Returns
    -------
    str
        For example ``baselode_strip_log``.
    """
    return _tool(kind)["name"]


def tool_ui_json_schema(kind):
    """Return the JSON Schema of one widget's payload.

    The schema is JSON Schema draft 2020-12 without a ``$schema`` key, an
    object schema with a description on every field.  Tuples use ``items``
    with ``minItems`` and ``maxItems`` so draft-07 validators read them too.
    Two rules are not expressible in it and are checked only by
    ``baselode.tool_ui.validation``: raster bands share one shape, and
    stretch limits increase.

    Parameters
    ----------
    kind : str
        A widget kind from ``widget_kinds()``.

    Returns
    -------
    dict
        A fresh copy, safe to change.
    """
    return copy.deepcopy(_tool(kind)["inputSchema"])


def tool_definitions(tool_names=None, kinds=None, descriptions=None):
    """Return model tool definitions for the Tool UI widgets.

    Each definition carries a tool name, a description written for the model
    and the payload's JSON Schema.  Map them onto a model API like this:

    * Claude Messages API: ``{"name": d["name"], "description":
      d["description"], "input_schema": d["inputSchema"]}``.
    * OpenAI Responses API: ``{"type": "function", "name": d["name"],
      "description": d["description"], "parameters": d["inputSchema"],
      "strict": False}``.  The schemas have optional fields, which strict
      mode does not allow.
    * MCP: ``{"name": d["name"], "description": d["description"],
      "inputSchema": d["inputSchema"]}``.

    Parameters
    ----------
    tool_names : dict, optional
        Kind to tool name, renaming some tools.  Use the same names when
        registering the widgets in the chat UI.
    kinds : list of str, optional
        Only these widgets, in this order.  Defaults to all of them.
    descriptions : dict, optional
        Kind to description, replacing the built-in model description.

    Returns
    -------
    list of dict
        ``{"kind", "name", "description", "inputSchema"}`` per widget, fresh
        copies safe to change.

    Raises
    ------
    ValueError
        For an unknown kind, a blank name or description, or two widgets
        sharing a tool name.
    """
    names = resolve_tool_names(tool_names)
    descriptions = dict(descriptions or {})
    if kinds is None:
        selected = widget_kinds()
    elif isinstance(kinds, (list, tuple)):
        selected = list(kinds)
    else:
        raise ValueError("kinds must be a list of widget kinds")
    for kind in [*descriptions, *selected]:
        _tool(kind)
    definitions = []
    for kind in dict.fromkeys(selected):
        description = descriptions.get(kind, _tool(kind)["description"])
        if not isinstance(description, str) or not description.strip():
            raise ValueError(f"description for {kind!r} must be a non-empty string")
        definitions.append({
            "kind": kind,
            "name": names[kind],
            "description": description,
            "inputSchema": tool_ui_json_schema(kind),
        })
    return definitions
