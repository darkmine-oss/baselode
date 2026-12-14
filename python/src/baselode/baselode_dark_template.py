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

"""Baselode Dark Plotly template.

Defines and registers a named Plotly template called ``baselode-dark`` that
applies the Baselode Dark visual identity: dark warm backgrounds, Inter-based
sans-serif typography, subtle warm grid lines, and light ink primary colours
accented with the signature highlight yellow.

Importing this module registers the template with Plotly's template
registry so it can be referenced by name::

    import baselode.baselode_dark_template  # registers the template
    fig.update_layout(template="baselode-dark")

The template object is also exported as :data:`BASELODE_DARK_TEMPLATE` for
direct use without string-based lookup.  The template and palette are
defined in ``baselode_style.json`` (see :mod:`baselode.template`).
"""

import plotly.graph_objects as go
import plotly.io as pio

import baselode.template

#: Dark palette: named colours the dark template is built from.
BASELODE_DARK = baselode.template.BASELODE_STYLE["palettes"]["dark"]

BASELODE_DARK_TEMPLATE_NAME = "baselode-dark"

BASELODE_DARK_TEMPLATE = go.layout.Template(
    baselode.template.BASELODE_STYLE["templates"][BASELODE_DARK_TEMPLATE_NAME]
)

pio.templates[BASELODE_DARK_TEMPLATE_NAME] = BASELODE_DARK_TEMPLATE
