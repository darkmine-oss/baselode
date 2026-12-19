# Repository conventions for AI agents

Baselode styling is opinionated. Follow these rules.

## Python style

**Do not use the `typing` module or PEP-484 type annotations.**

This applies to all Python code in this repo (`python/src/baselode/`, `test/`,
scripts, notebooks, etc.). That means:

- No `from typing import ...` imports.
- No parameter annotations: write `def f(x, y=None)`, not
  `def f(x: int, y: Optional[str] = None)`.
- No return-type annotations: no `-> pd.DataFrame`, no `-> None`.
- No variable annotations: `params = {}`, not `params: dict = {}`.
- No `TypeAlias` / `TypedDict` / `Protocol` / `Generic` declarations.

Document the contract in the docstring instead — parameter types and return
shapes go under `Parameters` / `Returns` sections in numpydoc style, the same
way the existing `baselode.drill.data` module does it.

### One exception: FastAPI

(There is no FastAPI code in the repository today; this applies if any is
added.) FastAPI route handlers and Pydantic models depend on annotations for request
validation, response schema generation, and OpenAPI docs. Use type hints
freely there — but only there. If you find yourself writing FastAPI-style
annotations in a non-FastAPI module, you're in the wrong file.


Use fully qualified python imports and names for internal modules to improve readability

- Use `import baselode.drill.data` 
- NOT `from baselode.drill import data`

## Imports

**Don't `try: import …` to "softly" handle a missing dependency.** If the code
imports it, the project depends on it — declare it. Always import directly at
the top of the module; if the import fails when you run the code, add the
package to `python/pyproject.toml` (and `python/requirements.txt` if it's used
in CI / scripts), then re-run.

```python
# WRONG — silently masks a missing dep, hides bugs, leaves dead branches
try:
    import pyproj
except ImportError:
    pyproj = None
```

```python
# RIGHT — declare the dep and import normally
import pyproj
```

### One exception: optional baselode extras

Packages declared under `[project.optional-dependencies]` in
`python/pyproject.toml` (for example `viz`, `sql`, `las`, `api`, `raster`,
`potential-fields`; see that file for the full list) are genuinely
optional — they're only present when the user installs the matching extra
(`pip install baselode[api]`, etc.). For *those specific imports only*, the
soft-import pattern is correct:

```python
# In code that should work without the optional extra installed:
try:
    import requests as _requests   # provided by the `api` extra
except ImportError:
    _requests = None
```

The downstream code path that needs the extra must raise a clear `ImportError`
with installation instructions when `_requests is None`, the same way
`baselode.adaptors.raw_gswa.api.RawGswaApiClient.__init__` does.

If you find yourself wrapping a `try: import …` around anything that *isn't*
listed under `[project.optional-dependencies]`, the answer is to add it to
the deps — not to soften the import.

## Shared JSON

`python/src/baselode/geophysics/*.json` is the canonical copy of every
geophysics descriptor and colour-scale file, and
`python/src/baselode/baselode_style.json` the canonical chart style (palettes,
colorway and both Plotly templates). The JavaScript package bundles
byte-identical copies in `javascript/packages/baselode/src/data/`. Edit the
Python copy, then run `python scripts/sync_shared_json.py`;
`test/test_shared_json.py` fails while the copies differ.

## Tests

Tests check behaviour: what a function returns, what a component draws or
reports, what a user can do. Keep them few, fast and meaningful.

- **Don't test what a linter or check script can enforce.** Import style,
  file copies staying identical, generated files being current, CSS text,
  version strings matching: use a `--check` mode on the script that
  generates the file (`scripts/sync_shared_json.py`,
  `scripts/sync_tool_ui_definitions.py`,
  `python -m baselode.datamodel.regen_schemas`) or the package checks in
  `javascript/packages/baselode/scripts/check-package-contracts.mjs`. When a
  sync must also fail the test suite (as AGENTS.md requires for shared JSON),
  one test calls the script's check; never one test per file.
- **Don't test styling.** No assertions on hex colours, fonts, pixel margins,
  legend positions or template cosmetics, and no regex over CSS. Test
  appearance only where it is the behaviour: a grade mapped to the right
  colour bin, missing values in the no-data colour, a user colour map
  applied, a toolbar that appears only when asked. Where layout matters,
  assert the relationship ("the top margin grows when the mode bar shows",
  "the legend sits right of the plot"), not the number. Visual layout is
  checked by the manual "Strip-log visual coverage" workflow.
- **Don't restate the source.** A test that a constant equals the JSON it
  was loaded from, or that a module exports a name the type checks already
  cover, adds nothing.
- **Don't duplicate across languages.** When Python and JavaScript share a
  contract, test each side's behaviour once; a parity test runs the same
  cases through both and compares results, rather than each language
  re-checking the other's files.
- **Check exports by importing them,** not by searching source text.
- **Keep fixtures small.** Use the smallest data that shows the behaviour;
  test size limits by lowering the limit (monkeypatch) rather than building
  data at the full limit.
- **No wall-clock assertions.** They fail on slow runners; assert the result,
  or count the work done.
- **Tests must run in parallel.** CI runs `pytest -n auto`: no shared
  temporary files, global state or ordering between tests.
- **Prove a new check can fail.** Break the thing it guards once, locally,
  and see the test fail before relying on it.
