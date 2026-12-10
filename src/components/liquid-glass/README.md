# Liquid Glass UI (pilot)

Copied verbatim from [bilalgursen/liquid-glass](https://github.com/bilalgursen/liquid-glass)
at commit `476bd84cf60d344ce76c76625bfde2ece43bfe4b` (v3.2.11, Dec 9 2026). MIT, see `LICENSE`.

Do not edit these files. The kit's rule is to update by copying them again, and to change the
look only through each component's props, `className` and the `--glass-tint` CSS variable.

Only the pieces that run on this site's stack today (React 18, Tailwind 3) are here:

| File | What uses it |
| --- | --- |
| `glass-card.tsx` | `src/components/GlassStatRings.jsx` (the dashboard header's ratings) |
| `glass-slide-to-confirm.tsx` | Clear Roster in `src/pages/dynasty/DangerZone.jsx` |
| `glass-layer.tsx`, `engine.ts`, `dom-snapshot.ts` | the two above |

The kit's other components need React 19 and Vercel Labs' UI SDK (beta), and are built for
Tailwind 4.

One Tailwind 4 class set can't be read by Tailwind 3: GlassCard's look before WebGL draws (and
on devices without WebGL2). `src/index.css` repeats it in plain CSS under
"Liquid Glass card fallback".
