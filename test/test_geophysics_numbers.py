# Copyright (C) 2026 Darkmine Pty Ltd
# SPDX-License-Identifier: GPL-3.0-or-later
"""The geophysics modules share one portable-number check."""

import pytest

import baselode.geophysics.corrections
import baselode.geophysics.crossovers
import baselode.geophysics.microlevelling
import baselode.geophysics.observations
import baselode.geophysics.regional

MODULES = [
    baselode.geophysics.observations,
    baselode.geophysics.crossovers,
    baselode.geophysics.regional,
    baselode.geophysics.microlevelling,
]


@pytest.mark.parametrize("module", MODULES, ids=lambda module: module.__name__)
@pytest.mark.parametrize(
    "value, expected",
    [(1.5, True), (-1e100, True), (3, True), (1e101, False), (10**400, False), (True, False), ("1", False), (float("nan"), False), (float("inf"), False)],
)
def test_portable_number(module, value, expected):
    assert module._number(value) is expected


def test_oversized_integer_is_rejected_not_overflowed():
    # Before the shared check, observations and crossovers raised OverflowError.
    assert baselode.geophysics.observations._number(10**400) is False
    assert baselode.geophysics.corrections._number(10**400) is False
