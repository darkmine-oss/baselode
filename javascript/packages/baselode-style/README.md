# baselode-style

The Baselode look as plain CSS, for any app: the light ("Gothic Alabaster") and dark ("Neo-Gothic Noir") design tokens, an opt-in liquid glass scheme, document defaults and a few shared widgets. It has no JavaScript and no dependencies, and is separate from the `baselode` library.

## Use

```js
import 'baselode-style';            // tokens, document defaults, widgets
import 'baselode-style/fonts.css';  // optional: Inter and Lexend from Google Fonts
```

Light applies by default. Add `class="dark"` to `<html>` for the dark scheme; `class="light"` also selects light.

## Liquid glass

Add `class="glass"` to `<html>`, beside `dark` for dark glass (`<html class="dark glass">`), or to any container to scope it. A glass scope takes the theme of its own `dark` or `light` class, else the page's (`<html>`); a `dark` or `light` container inside it switches the glass from there. Surfaces become translucent and frosted (`backdrop-filter`), with a bright specular rim, a faint outer edge, soft depth and rounded corners, and the page gets a soft ambient backdrop for the glass to show. It applies itself to the shared widgets, the `baselode` panel hooks and the `baselode` Tool UI cards. Inside the cards, charts, strip-log tracks, the 3D viewport and the raster viewer sit on inset glass panes, and on screen the Plotly legend becomes a rounded glass chip, the mode bar a frosted pill and hover labels lightly translucent (downloaded images keep the figure's own styling). Add `.glass-surface` (or `.glass-surface--strong` for denser text) to your own panels and `.glass-pill` for pill shapes. The `--glass-*` variables (tints, rim, edge, specular, sheen, shadow, blur, radii, ambient) are there to build your own glass elements.

It is CSS only, so it works in any app, React or not. Browsers without `backdrop-filter`, and users who ask for reduced transparency, get near-opaque surfaces; reduced motion turns off the button press spring. The look follows [Liquid Glass UI](https://liquidglass.onemorethink.dev/docs) (MIT), which draws refracting glass in WebGL; this scheme does not refract.

| File | What it holds |
|---|---|
| `light.css`, `dark.css` | The tokens: `--color-*` (surfaces, primary, secondary, error), `--font-*`, `--type-*`, `--space-*`, `--radius`, `--border-hairline`, and Tailwind/shadcn HSL aliases such as `--accent` (use as `hsl(var(--accent))`) |
| `base.css` | Border-box sizing, body font, background and text colour |
| `components.css` | `.ghost-button`, `.primary-button`, `.error-banner`, `.warning-banner`, `.error-text`, `.label-caps`, and the mapping of the tokens onto the `--baselode-*` hooks of the `baselode` React panels and Tool UI cards |
| `glass.css` | The liquid glass scheme under `.glass` |
| `fonts.css` | Loads Inter (`--font-sans`) and Lexend (`--font-display`) |
| `index.css` | Light, dark, base, components and glass |

Each file can also be imported on its own, for example `baselode-style/light.css`.

## Source

`light.css`, `dark.css` and `components.css` are copied from baselode-frontend's `src/styles/` (`light.css`, `dark.css`, `app.css`) at commit `0614d3c`. Changes from the frontend's copy:

- Light also applies on `:root`, so it is the default without a class.
- `--baselode-control-border` is a colour, as the `baselode` panels expect. The frontend's copy sets a whole border, so its log toggles and property dropdowns lose their border.
- `--baselode-panel-radius` and `--baselode-panel-controls-radius` follow `--radius`, so the panels are square like the rest of the look.
- `.ghost-button:hover` keeps the button's own text colour, so components that colour their buttons (such as the 3D toolbar on a dark scene) stay readable.
- `.warning-banner` works on its own, with `.small` for the compact size (the frontend styles only `.warning-banner.small`).
- The files carry licence headers.
- `components.css` also maps the tokens onto the `baselode` Tool UI card hooks, and `glass.css` is new here; neither is in the frontend's copy yet.

Change the look here and copy it back to baselode-frontend, so the two apps stay the same.
