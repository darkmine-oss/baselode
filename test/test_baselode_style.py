# SPDX-License-Identifier: GPL-3.0-or-later

# Copyright (C) 2026 Darkmine Pty Ltd

"""The Plotly templates and strip-log defaults from ``baselode_style.json``."""

import pandas as pd
import plotly.graph_objects as go
import plotly.io as pio

import baselode.baselode_dark_template  # registers the "baselode-dark" template
import baselode.drill.view
import baselode.template


def test_templates_are_registered_by_name():
    style = baselode.template.BASELODE_STYLE
    assert pio.templates["baselode"].to_plotly_json() == style["templates"]["baselode"]
    assert pio.templates["baselode-dark"].to_plotly_json() == style["templates"]["baselode-dark"]


def test_default_striplog_leaves_room_for_depth_labels():
    fig = baselode.drill.view._apply_striplog_defaults(go.Figure())
    margin = baselode.template.BASELODE_STYLE["striplog"]["margin"]
    assert fig.layout.margin.l == margin["l"]
    assert fig.layout.margin.b == margin["b"]
    assert fig.layout.yaxis.automargin is True


def test_tadpole_log_hovers_the_nearest_head():
    df = pd.DataFrame({"depth": [10.0, 20.0], "dip": [45.0, 45.0], "azimuth": [90.0, 180.0]})
    fig = baselode.drill.view.plot_tadpole_log(df, md_col="depth", dip_col="dip", az_col="azimuth")
    assert fig.layout.hovermode == "closest"
