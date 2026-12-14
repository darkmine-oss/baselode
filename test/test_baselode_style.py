# SPDX-License-Identifier: GPL-3.0-or-later

# Copyright (C) 2026 Darkmine Pty Ltd

"""Both Plotly templates come from ``baselode_style.json``, shared with JS."""

import plotly.io as pio

import baselode.baselode_dark_template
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
