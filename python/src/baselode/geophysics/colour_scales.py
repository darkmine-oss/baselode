# SPDX-License-Identifier: GPL-3.0-or-later

# Copyright (C) 2026 Darkmine Pty Ltd

"""Colour scales and stretches for geophysics rasters.

A colour scale is an ordered list of RGB stops from low to high values.  A
stretch maps data values to the ``0..1`` position along the scale:

``{"mode": "relative", "low": 2, "high": 98}``
    Percentile clip.  The limits follow the data, so the same stretch suits
    grids with different value ranges.
``{"mode": "absolute", "min": -200, "max": 400}``
    Fixed limits in data units, for comparing grids on one scale.
``{"mode": "equalize"}``
    Histogram equalisation: each colour covers an equal share of cells, the
    usual default for magnetic and gravity imagery.

Values outside the stretch limits take the end colours.  The stops are read
from ``geophysics_color_scales.json`` beside this module, which the
JavaScript package ships byte-for-byte as ``src/data/geophysics_color_scales.json``
and renders with the same arithmetic, so Python and browser renders agree.
"""

import json
import pathlib

import numpy as np


COLOUR_SCALES = json.loads(
    (pathlib.Path(__file__).parent / "geophysics_color_scales.json").read_text()
)["scales"]

STRETCH_MODES = ("relative", "absolute", "equalize")


def validate_stretch(stretch):
    """Check a stretch dictionary and return it with defaults filled in.

    Parameters
    ----------
    stretch : dict or None
        Stretch specification (see module docstring).  ``None`` means
        ``{"mode": "relative", "low": 2, "high": 98}``.

    Returns
    -------
    dict
        A new dictionary with every key for its mode.

    Raises
    ------
    ValueError
        For an unknown mode or limits that are missing, non-finite, outside
        ``0..100`` (relative) or not increasing.
    """
    stretch = dict(stretch or {"mode": "relative"})
    mode = stretch.get("mode")
    if mode not in STRETCH_MODES:
        raise ValueError(f"stretch mode must be one of {STRETCH_MODES}, not {mode!r}")
    if mode == "relative":
        low = float(stretch.get("low", 2))
        high = float(stretch.get("high", 98))
        if not (0 <= low < high <= 100):
            raise ValueError("relative stretch needs 0 <= low < high <= 100 (percentiles)")
        return {"mode": mode, "low": low, "high": high}
    if mode == "absolute":
        if stretch.get("min") is None or stretch.get("max") is None:
            raise ValueError("absolute stretch needs min and max in data units")
        low = float(stretch["min"])
        high = float(stretch["max"])
        if not (np.isfinite(low) and np.isfinite(high) and low < high):
            raise ValueError("absolute stretch needs finite min < max")
        return {"mode": mode, "min": low, "max": high}
    return {"mode": mode}


def valid_mask(values, nodata=None):
    """Return a boolean mask of cells holding measurements.

    Cells are missing when non-finite or equal to ``nodata``.  The comparison
    is made in the array's own dtype: a float32 sentinel such as ``-1e32``
    no longer equals the float64 ``nodata`` once promoted.

    Parameters
    ----------
    values : array-like
    nodata : float, optional

    Returns
    -------
    numpy.ndarray
        ``bool`` array of the same shape.
    """
    array = np.asarray(values)
    if array.dtype.kind not in "fiu":
        array = array.astype(float)
    valid = np.isfinite(array)
    if nodata is not None:
        marker = np.asarray(nodata).astype(array.dtype) if array.dtype.kind == "f" else nodata
        valid &= array != marker
    return valid


def _finite_values(values, nodata):
    valid = valid_mask(values, nodata)
    return np.asarray(values, dtype=float), valid


def stretch_values(values, stretch=None, nodata=None):
    """Map data values to ``0..1`` colour-scale positions.

    Parameters
    ----------
    values : array-like
        Numeric grid of any shape.
    stretch : dict, optional
        Stretch specification; see :func:`validate_stretch`.
    nodata : float, optional
        Value treated as missing in addition to non-finite values.

    Returns
    -------
    ratios : numpy.ndarray
        Same shape as ``values``; ``NaN`` where the input is missing.
    limits : tuple of float
        The ``(low, high)`` data values at the ends of the colour scale.  For
        ``equalize`` these are the data minimum and maximum.
    """
    stretch = validate_stretch(stretch)
    array, valid = _finite_values(values, nodata)
    ratios = np.full(array.shape, np.nan)
    finite = np.sort(array[valid])
    if finite.size == 0:
        raise ValueError("raster contains no finite values")
    if stretch["mode"] == "equalize":
        if finite.size == 1:
            ratios[valid] = 0.5
        else:
            # Mid-rank of each value in the sorted sample: tied values share a
            # colour and the result does not depend on bin choice.
            left = np.searchsorted(finite, array[valid], side="left")
            right = np.searchsorted(finite, array[valid], side="right")
            ratios[valid] = (left + right - 1) / 2.0 / (finite.size - 1)
        return ratios, (float(finite[0]), float(finite[-1]))
    if stretch["mode"] == "relative":
        low, high = np.percentile(finite, [stretch["low"], stretch["high"]])
    else:
        low, high = stretch["min"], stretch["max"]
    span = high - low
    if span > 0:
        ratios[valid] = np.clip((array[valid] - low) / span, 0.0, 1.0)
    else:
        ratios[valid] = 0.5
    return ratios, (float(low), float(high))


def scale_colours(ratios, palette="viridis", reverse=False):
    """Interpolate RGB colours for ``0..1`` positions.

    Parameters
    ----------
    ratios : array-like
        Colour-scale positions; ``NaN`` gives black.
    palette : str, optional
        Name in :data:`COLOUR_SCALES`.
    reverse : bool, optional
        Run the palette from high to low.

    Returns
    -------
    numpy.ndarray
        ``float`` array of shape ``ratios.shape + (3,)`` with 0-255 channels.
    """
    if palette not in COLOUR_SCALES:
        raise ValueError(f"unknown palette {palette!r}; choose from {sorted(COLOUR_SCALES)}")
    stops = np.asarray(COLOUR_SCALES[palette], dtype=float)
    if reverse:
        stops = stops[::-1]
    ratios = np.nan_to_num(np.asarray(ratios, dtype=float), nan=0.0)
    position = np.clip(ratios, 0.0, 1.0) * (len(stops) - 1)
    lower = np.floor(position).astype(int)
    upper = np.minimum(lower + 1, len(stops) - 1)
    portion = (position - lower)[..., np.newaxis]
    return np.round(stops[lower] + (stops[upper] - stops[lower]) * portion)


def colourize(values, palette="viridis", stretch=None, reverse=False, nodata=None,
              shade=None, shade_strength=0.65):
    """Render a grid to RGBA bytes, optionally modulated by a hillshade.

    Parameters
    ----------
    values : array-like
        Two-dimensional ``(row, column)`` grid.
    palette : str, optional
        Name in :data:`COLOUR_SCALES`.
    stretch : dict, optional
        Stretch specification; see :func:`validate_stretch`.
    reverse : bool, optional
        Run the palette from high to low.
    nodata : float, optional
        Value treated as missing.
    shade : array-like, optional
        ``0..1`` illumination grid, for example from
        ``baselode.geophysics.processing.hillshade``.
    shade_strength : float, optional
        Blend between flat colour (0) and full illumination (1).

    Returns
    -------
    numpy.ndarray
        ``uint8`` array of shape ``(rows, columns, 4)``; missing cells are
        fully transparent.
    """
    ratios, _ = stretch_values(values, stretch, nodata)
    rgb = scale_colours(ratios, palette, reverse)
    if shade is not None:
        strength = float(np.clip(shade_strength, 0.0, 1.0))
        illumination = (1 - strength) + strength * np.nan_to_num(np.asarray(shade, dtype=float), nan=1.0)
        rgb = rgb * illumination[..., np.newaxis]
    valid = np.isfinite(ratios)
    rgba = np.zeros(ratios.shape + (4,), dtype=np.uint8)
    # Round half to even, matching a browser Uint8ClampedArray.
    rgba[..., :3] = np.where(valid[..., np.newaxis], np.clip(np.round(rgb), 0, 255), 0)
    rgba[..., 3] = np.where(valid, 255, 0)
    return rgba
