# SPDX-License-Identifier: GPL-3.0-or-later

# Copyright (C) 2026 Darkmine Pty Ltd

"""Run the ``test/data/*_parity.mjs`` scripts the parity tests compare against.

The scripts load the JavaScript library through Vite (see
``test/data/vite_library.mjs``), so they run with the JS package as their
working directory.
"""

import pathlib
import subprocess

import pytest

ROOT = pathlib.Path(__file__).resolve().parent.parent
JS_PACKAGE = ROOT / "javascript" / "packages" / "baselode"
SCRIPTS = ROOT / "test" / "data"


def run_script(script, *args, input=None):
    """Run a parity script with Node and return the finished process.

    Parameters
    ----------
    script : str or pathlib.Path
        Script name in ``test/data`` (or a path).
    *args : str or pathlib.Path
        Command-line arguments, usually the input and output JSON paths.
    input : str, optional
        Text passed on standard input.

    Returns
    -------
    subprocess.CompletedProcess
        With ``stdout`` and ``stderr`` as text.  A non-zero exit fails the
        calling test with the script's standard error.
    """
    path = SCRIPTS / script
    completed = subprocess.run(
        ["node", str(path), *[str(arg) for arg in args]],
        cwd=JS_PACKAGE,
        input=input,
        capture_output=True,
        text=True,
    )
    if completed.returncode:
        pytest.fail(f"node {path.name} exited with {completed.returncode}:\n{completed.stderr[-4000:]}", pytrace=False)
    return completed
