# Apple — Light Theme Design System

> Injected into the Frontend Agent prompt whenever `theme == "light"`.
> Source: Apple-design-analysis v-alpha. Photography-first, UI recedes, one accent colour.

## Voice

A museum gallery, not a marketing page. Edge-to-edge tiles alternate white and
parchment. Nothing competes with the content. No decorative gradients, no shadows
on chrome. Confident but quiet.

## Colour Tokens

| Role | Hex | Tailwind arbitrary |
| :--- | :--- | :--- |
| primary (Action Blue) | `#0066cc` | `bg-[#0066cc]` `text-[#0066cc]` |
| primary-focus | `#0071e3` | focus ring only |
| on-primary | `#ffffff` | text on blue |
| ink / body | `#1d1d1f` | `text-[#1d1d1f]` — all text |
| ink-muted-80 | `#333333` | body on pearl surfaces |
| ink-muted-48 | `#7a7a7a` | disabled text, legal fine print |
| canvas | `#ffffff` | default page surface |
| canvas-parchment | `#f5f5f7` | alternating tile, footer |
| surface-pearl | `#fafafc` | ghost button fill |
| hairline | `#e0e0e0` | 1px card border |
| divider-soft | `#f0f0f0` | soft ring on secondary buttons |

**One accent only.** Every interactive element is `#0066cc`. There is no second
brand colour. Never invent one.

## Typography

Stack: `font-family: "SF Pro Display", system-ui, -apple-system, sans-serif` for
display; `"SF Pro Text", system-ui, -apple-system, sans-serif` for body/UI.

| Role | Size | Weight | Line height | Tracking |
| :--- | :--- | :--- | :--- | :--- |
| hero-display | 56px | 600 | 1.07 | -0.28px |
| display-lg | 40px | 600 | 1.10 | 0 |
| display-md | 34px | 600 | 1.47 | -0.374px |
| lead | 28px | 400 | 1.14 | 0.196px |
| lead-airy | 24px | 300 | 1.5 | 0 |
| tagline | 21px | 600 | 1.19 | 0.231px |
| body | 17px | 400 | 1.47 | -0.374px |
| body-strong | 17px | 600 | 1.24 | -0.374px |
| caption | 14px | 400 | 1.43 | -0.224px |
| fine-print | 12px | 400 | 1.0 | -0.12px |

Rules:
- **Body copy is 17px, never 16px.** The extra pixel is the brand's reading pace.
- **Negative tracking at 17px and above.** This is the signature "Apple tight" cadence.
- **Weight ladder is 300 / 400 / 600 / 700. Weight 500 does not exist.**
- Headlines are weight 600, not 700.
- Never tighten body line-height below 1.47.

## Radius

`none: 0` · `sm: 8px` · `md: 11px` · `lg: 18px` · `pill: 9999px`

- Full-bleed tiles are **square** (`rounded-none`). The colour change is the divider.
- `rounded-full` (pill) = the primary blue CTA, search inputs, option chips.
- `rounded-[18px]` = utility/product cards.
- `rounded-lg` (8px) = compact dark utility buttons.

## Spacing

Base 8px. `xxs 4 · xs 8 · sm 12 · md 17 · lg 24 · xl 32 · xxl 48 · section 80`

- Section vertical padding: **80px**.
- Card interior padding: 24px.
- Button padding: 11px vertical, 22px horizontal.
- At least 64px of air above a tile headline, 48–64px below.

## Elevation

**Exactly one shadow exists in the entire system:**

```
box-shadow: rgba(0, 0, 0, 0.22) 3px 5px 30px 0;
```

It is applied **only** to product imagery resting on a surface. Never to cards,
never to buttons, never to text. UI elevation comes from surface colour change
(white ↔ parchment) and `backdrop-filter: blur(20px) saturate(180%)` on sticky bars.

## Components

- **Primary CTA** — `bg-[#0066cc] text-white rounded-full px-[22px] py-[11px] text-[17px]`
- **Secondary CTA** — transparent fill, `#0066cc` text, 1px `#0066cc` border, pill
- **Card** — white fill, 1px `#e0e0e0` border, `rounded-[18px]`, 24px padding, **no shadow**
- **Press state** — `transform: scale(0.95)` on every button. System-wide.
- **Focus ring** — `outline: 2px solid #0071e3`

## Layout Rhythm

Stack full-bleed sections: light hero → dark tile → light utility → parchment footer.
Max content width ~980px for text, ~1440px for grids, full-bleed for hero tiles.
The Impeccable craft rules that accompany this system decide section order, responsive stacking, and copy. They do not add colours, sizes, or radii.

## Do Not

- Do not introduce a second accent colour.
- Do not put shadows on cards, buttons, or text.
- Do not use gradients as decorative backgrounds.
- Do not use font-weight 500.
- Do not round full-bleed tiles.
- Do not set body text at 16px.
