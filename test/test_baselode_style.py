# SPDX-License-Identifier: GPL-3.0-or-later

# Copyright (C) 2026 Darkmine Pty Ltd

"""Both Plotly templates come from ``baselode_style.json``, shared with JS."""

import pandas as pd
import plotly.graph_objects as go
import plotly.io as pio

import baselode.baselode_dark_template
import baselode.colours
import baselode.drill.view
import baselode.template


def test_templates_are_built_from_the_shared_file():
    style = baselode.template.BASELODE_STYLE
    assert baselode.template.BASELODE_LIGHT == style["palettes"]["light"]
    assert baselode.baselode_dark_template.BASELODE_DARK == style["palettes"]["dark"]
    assert baselode.template.BASELODE_COLORWAY == style["templates"]["baselode"]["layout"]["colorway"]
    assert len(baselode.template.BASELODE_COLORWAY) == 10
    assert baselode.template.BASELODE_TEMPLATE.to_plotly_json() == style["templates"]["baselode"]
    assert (
        baselode.baselode_dark_template.BASELODE_DARK_TEMPLATE.to_plotly_json()
        == style["templates"]["baselode-dark"]
    )


def test_templates_are_registered_by_name():
    style = baselode.template.BASELODE_STYLE
    assert pio.templates["baselode"].to_plotly_json() == style["templates"]["baselode"]
    assert pio.templates["baselode-dark"].to_plotly_json() == style["templates"]["baselode-dark"]


def test_dark_template_shares_the_light_typography_and_axis_lines():
    light = baselode.template.BASELODE_TEMPLATE.layout
    dark = baselode.baselode_dark_template.BASELODE_DARK_TEMPLATE.layout
    assert dark.font.family == light.font.family
    assert dark.font.size == light.font.size
    assert dark.title.x == light.title.x
    assert dark.title.font.size == light.title.font.size
    assert dark.hoverlabel.font.size == light.hoverlabel.font.size
    assert dark.legend.font.size == light.legend.font.size
    for axis in (dark.xaxis, dark.yaxis):
        assert axis.showline is True
        assert axis.linecolor == baselode.baselode_dark_template.BASELODE_DARK["line"]


def test_dark_template_keeps_dark_ternary_polar_and_scene_backgrounds():
    dark = baselode.baselode_dark_template.BASELODE_DARK_TEMPLATE.layout
    bg = baselode.baselode_dark_template.BASELODE_DARK["bg"]
    assert dark.ternary.bgcolor == bg
    assert dark.polar.bgcolor == bg
    assert dark.scene.xaxis.backgroundcolor == bg


def test_data_colours_come_from_the_shared_style():
    data_colours = baselode.template.BASELODE_STYLE["data_colours"]
    assert baselode.colours.ASSAY_COLOR_PALETTE_10 == data_colours["assay_ramp"]
    assert baselode.colours.MULTI_SERIES_COLORWAY == data_colours["multi_series"]
    assert baselode.colours.NO_DATA_COLOUR == data_colours["no_data"]
    assert baselode.colours.PRESENCE_COLOUR == data_colours["presence"]
    assert len(data_colours["assay_ramp"]) == 10


def test_striplog_layout_defaults_come_from_the_shared_style():
    striplog = baselode.template.BASELODE_STYLE["striplog"]
    assert baselode.drill.view.STRIPLOG_COMPACT_MARGIN == striplog["margin"]
    assert baselode.drill.view.STRIPLOG_AXIS_TICK_FONT_SIZE == striplog["tick_font_size"]
    assert baselode.drill.view.STRIPLOG_AXIS_TITLE_FONT_SIZE == striplog["title_font_size"]
    assert baselode.drill.view.STRIPLOG_XAXIS_TITLE_STANDOFF == striplog["xaxis_title_standoff"]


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
