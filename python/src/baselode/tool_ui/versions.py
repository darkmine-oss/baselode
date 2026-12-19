# SPDX-License-Identifier: GPL-3.0-or-later

# Copyright (C) 2026 Darkmine Pty Ltd

"""Tool UI payload format versions and upgrades of saved payloads.

Tool UI results are saved in chat transcripts, so a payload written for an
older format must still draw after the format changes.  Every payload may
carry ``version``; a payload without one is version 1.

One version number covers every widget kind, and matches the JavaScript
package (``BASELODE_TOOL_UI_RESULT_VERSION``).  A breaking change to any
kind's payload raises it and adds an upgrade step for that kind from the
previous version, here and in ``versions.js``; kinds without a step for a
version pass through as they are.
"""

import baselode.tool_ui.definitions

# {kind: {from_version: function(payload) -> payload in the next version}}
_UPGRADE_STEPS = {}


def result_version():
    """Return the current Tool UI payload format version.

    Returns
    -------
    int
    """
    return baselode.tool_ui.definitions._document()["resultVersion"]


def _upgrade_with(kind, payload, steps, current):
    """Upgrade ``payload`` with ``steps``; tests simulate format changes with it.

    Parameters
    ----------
    kind : str
        Widget kind.
    payload : object
        The tool result.
    steps : dict
        ``{kind: {from_version: function}}``.
    current : int
        The version to upgrade to.

    Returns
    -------
    object
        A new dict with ``version`` set to ``current``, or ``payload`` itself
        when it is already current, is not a dict, or has a version the
        validation will reject (not a whole number from 1 to ``current``).
    """
    if not isinstance(payload, dict):
        return payload
    start = payload.get("version", 1)
    # JSON has one number type: 1.0 is version 1, as it is in JavaScript.
    if isinstance(start, float) and start.is_integer():
        start = int(start)
    if isinstance(start, bool) or not isinstance(start, int) or start < 1 or start >= current:
        return payload
    kind_steps = steps.get(kind, {})
    result = payload
    for version in range(start, current):
        step = kind_steps.get(version)
        if step is not None:
            result = step(result)
    return {**result, "version": current}


def upgrade_tool_ui_payload(kind, payload):
    """Bring a saved payload up to the current format.

    ``baselode.tool_ui.validation.validate_tool_ui_payload`` calls this
    before checking, as the widgets do before drawing.

    Parameters
    ----------
    kind : str
        A widget kind from ``baselode.tool_ui.definitions.widget_kinds()``.
    payload : dict
        The tool result.

    Returns
    -------
    dict
        The payload in the current format (the same object when it is
        already current).

    Raises
    ------
    ValueError
        For an unknown kind.
    """
    baselode.tool_ui.definitions.tool_name(kind)
    return _upgrade_with(kind, payload, _UPGRADE_STEPS, result_version())
