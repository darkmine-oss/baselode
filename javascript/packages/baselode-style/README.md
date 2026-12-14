# baselode-style

The Baselode look as plain CSS, for any app: the light ("Gothic Alabaster") and dark ("Neo-Gothic Noir") design tokens, document defaults and a few shared widgets. It has no JavaScript and no dependencies, and is separate from the `baselode` library.

## Use

```js
import 'baselode-style';            // tokens, document defaults, widgets
import 'baselode-style/fonts.css';  // optional: Inter and Lexend from Google Fonts
```

Light applies by default. Add `class="dark"` to `<html>` for the dark scheme; `class="light"` also selects light.

| File | What it holds |
|---|---|
| `light.css`, `dark.css` | The tokens: `--color-*` (surfaces, primary, secondary, error), `--font-*`, `--type-*`, `--space-*`, `--radius`, `--border-hairline`, and Tailwind/shadcn HSL aliases such as `--accent` (use as `hsl(var(--accent))`) |
| `base.css` | Border-box sizing, body font, background and text colour |
| `components.css` | `.ghost-button`, `.primary-button`, `.error-banner`, `.warning-banner`, `.error-text`, `.label-caps`, and the mapping of the tokens onto the `--baselode-*` hooks of the `baselode` React panels |
| `fonts.css` | Loads Inter (`--font-sans`) and Lexend (`--font-display`) |
| `index.css` | Light, dark, base and components |

Each file can also be imported on its own, for example `baselode-style/light.css`.

## Source

`light.css`, `dark.css` and `components.css` are copied from baselode-frontend's `src/styles/` (`light.css`, `dark.css`, `app.css`) at commit `0614d3c`. Changes from the frontend's copy:

- Light also applies on `:root`, so it is the default without a class.
- `--baselode-control-border` is a colour, as the `baselode` panels expect. The frontend's copy sets a whole border, so its log toggles and property dropdowns lose their border.
- `--baselode-panel-radius` and `--baselode-panel-controls-radius` follow `--radius`, so the panels are square like the rest of the look.
- `.ghost-button:hover` keeps the button's own text colour, so components that colour their buttons (such as the 3D toolbar on a dark scene) stay readable.
- `.warning-banner` works on its own, with `.small` for the compact size (the frontend styles only `.warning-banner.small`).
- The files carry licence headers.

Change the look here and copy it back to baselode-frontend, so the two apps stay the same.
