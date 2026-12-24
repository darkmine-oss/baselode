Copyright (C) 2026 Darkmine Pty Ltd

# Consistent drillhole colours

A drillhole represents the same value in the line overview and on the close-up tube. Use one sRGB palette, disable tone mapping on those two materials and keep the renderer settings of adjacent objects. Keep lighting cues by applying a bounded, neutral brightness factor from the existing tube lighting. Reflections must never lift a swatch above its original colour. Enlarge selection without muting neighbouring data. Retain the explicit hole filter, which is a deliberate instruction to fade excluded holes.

A flat unlit surface loses cylindrical shape. Adjusting lights for the whole scene would affect blocks and other objects, and could still bleach a tube when the camera moves. Keep this behaviour inside the shared materials. Verify zoom, selection, filtering, texture transitions and clipping in the scene tests. Compare dense geometry and colour update costs before and after changes.

At overview zoom the renderer splits a line at each colour boundary and survey station. Reserve typed buffers for at most one segment per station span plus one per colour change. Walk both sequences in depth order. This adds a scan of the colour texture while avoiding large resizable arrays, repeated searches of the same stations and data required only for dashed lines. Preserve the original hit index for each segment.
