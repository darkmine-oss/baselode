# SPDX-License-Identifier: GPL-3.0-or-later

# Copyright (C) 2026 Darkmine Pty Ltd

# This file is part of baselode.

# baselode is free software: you can redistribute it and/or modify
# it under the terms of the GNU General Public License as published by
# the Free Software Foundation, either version 3 of the License, or
# (at your option) any later version.

# baselode is distributed in the hope that it will be useful,
# but WITHOUT ANY WARRANTY; without even the implied warranty of
# MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
# GNU General Public License for more details.

# You should have received a copy of the GNU General Public License
# along with baselode.  If not, see <https://www.gnu.org/licenses/>.

"""Baselode Light Plotly template.

Defines and registers a named Plotly template called ``baselode`` that
captures Baselode's default chart visual identity.

Importing this module registers the template with Plotly's template registry
so it can be referenced by name::

    import baselode.template  # registers the template
    fig.update_layout(template="baselode")

The template is automatically imported by Baselode plotting helpers, so
charts will use it by default without any manual setup.

To override the template when calling a Baselode plotting helper, pass a
``template`` keyword argument::

    fig = plot_drillhole_trace(df, value_col="grade", template="plotly_white")

The palettes and both templates (whose light colorway is the default
colorway) are defined once in
``baselode_style.json``, which the JavaScript package bundles a copy of.
"""

import json
import pathlib

import plotly.graph_objects as go
import plotly.io as pio

#: Shared chart style (palettes and templates), also bundled by the JS package.
BASELODE_STYLE = json.loads(
    (pathlib.Path(__file__).resolve().parent / "baselode_style.json").read_text(encoding="utf-8")
)

#: Light palette: named colours the light template is built from.
BASELODE_LIGHT = BASELODE_STYLE["palettes"]["light"]

#: Name of the Baselode Plotly template as registered with ``plotly.io.templates``.
BASELODE_TEMPLATE_NAME = "baselode"

#: Default colorway used across Baselode charts: the light template's colorway.
BASELODE_COLORWAY = BASELODE_STYLE["templates"][BASELODE_TEMPLATE_NAME]["layout"]["colorway"]

BASELODE_TEMPLATE = go.layout.Template(BASELODE_STYLE["templates"][BASELODE_TEMPLATE_NAME])

pio.templates[BASELODE_TEMPLATE_NAME] = BASELODE_TEMPLATE
