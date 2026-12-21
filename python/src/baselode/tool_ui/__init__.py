# SPDX-License-Identifier: GPL-3.0-or-later

# Copyright (C) 2026 Darkmine Pty Ltd

"""Chat Tool UI support: model tool definitions, payload checks and builders.

The JavaScript package draws ten Tool UI widgets in chat (single- and
multi-hole strip logs, 3D scene, geophysics raster, map and five
charts).  A chat backend asks a model to
call a ``baselode_*`` tool, or calls one itself, and the widget draws the
tool's payload.  This package gives Python backends the same contract:

``baselode.tool_ui.definitions``
    Tool names, model descriptions and JSON Schemas for every widget, read
    from ``tool_ui_definitions.json``, which is generated from the JS zod
    schemas.
``baselode.tool_ui.validation``
    Check a payload before sending it (needs the ``toolui`` extra).
``baselode.tool_ui.builders``
    Build strip log, map and chart payloads from pandas DataFrames and
    GeoDataFrames.
``baselode.tool_ui.versions``
    The payload format version, and upgrades of payloads saved in an older
    format.
``baselode.tool_ui.limits``
    Recommended payload sizes, and seeded sampling and interval merging to
    keep payloads under them.

The geophysics raster payload comes from
``baselode.geophysics.raster.GeophysicsRaster.to_tool_ui_payload``.
"""

import baselode.tool_ui.builders
import baselode.tool_ui.definitions
import baselode.tool_ui.limits
import baselode.tool_ui.validation
import baselode.tool_ui.versions
