# xAI — Dark Theme Design System

> Injected into the Frontend Agent prompt whenever `theme == "dark"`.
> Source: xAI-design-analysis v-alpha. Engineered-cosmic, unmarketed, dark-canvas only.

## Voice

A frontier research lab announcing its work — not a SaaS marketing site. A strict
near-black canvas broken only by white outline pills. No gradient hero, no
atmospheric backdrop, no product screenshot. Confidently sparse.

## Colour Tokens

| Role | Hex | Tailwind arbitrary |
| :--- | :--- | :--- |
| primary | `#ffffff` | the brand's "colour" is white |
| on-primary | `#0a0a0a` | text on white fill |
| ink | `#ffffff` | all display text |
| body | `#dadbdf` | secondary copy |
| body-mid / mute | `#7d8187` | captions, fine print |
| canvas | `#0a0a0a` | the only page surface |
| canvas-soft | `#1a1c20` | inputs, hovered nav, tooltips |
| canvas-card | `#191919` | card fill |
| canvas-mid | `#363a3f` | nested surfaces, code mockups |
| hairline | `#212327` | 1px divider / border |

Illustrative accents — used **only inside SVG illustrations and icons**, never as
UI chrome: sunset `#ff7a17` · sunset-soft `#ffc285` · dusk `#7c3aed` ·
twilight `#c4b5fd` · breeze `#a0c3ec` · midnight `#0d1726`.

## Typography

Stack: `font-family: "Universal Sans", Inter, system-ui, -apple-system, sans-serif`
for everything; `"Geist Mono", ui-monospace, SFMono-Regular, Menlo, monospace` for
eyebrows and labels.

| Role | Size | Weight | Line height | Tracking |
| :--- | :--- | :--- | :--- | :--- |
| display-xl | 96px | 400 | 96px | -2.4px |
| display-lg | 72px | 400 | 72px | -1.8px |
| display-md | 48px | 400 | 48px | -1.2px |
| display-sm | 32px | 400 | 36px | -0.6px |
| display-xs | 20px | 400 | 28px | 0 |
| body-lg | 18px | 400 | 28px | 0 |
| body-md | 16px | 400 | 24px | 0 |
| body-sm | 14px | 400 | 20px | 0 |
| caption-mono | 14px | 400 | 20px | **+1.4px, UPPERCASE** |
| caption-mono-sm | 12px | 400 | 16px | **+1.2px, UPPERCASE** |

Rules:
- **Weight 400 for absolutely everything.** The brand never bolds. Size and
  negative tracking do all the emphasis work.
- **Aggressive negative tracking on display sizes.** -2.4px at 96px. This precision
  is the voice — neutral tracking loses the brand entirely.
- **Every section headline is preceded by an UPPERCASE Geist Mono eyebrow** with
  positive tracking. It should read like a code comment, not a marketing label.

## Radius

`none: 0` · `sm: 8px` · `pill: 9999px`

That is the entire scale. There is no `md`, no `lg`.

- **Every interactive element is a pill** (`rounded-full`). The pill IS the brand.
- Cards are tight 8px rectangles.
- Full-bleed bands are square.

## Spacing

Base 4px. `xxs 2 · xs 4 · sm 8 · md 12 · lg 16 · xl 24 · 2xl 32 · 3xl 48 · 4xl 64`

- Hero / content band padding: **64px** vertical, 24px horizontal.
- Card interior padding: 24px.
- Content centres at ~1200px.
- The Impeccable craft rules that accompany this system decide section order, responsive stacking, and copy. They do not add colours, sizes, or radii.

## Elevation

**No shadows anywhere.** Hairline borders (`1px solid #212327`) carry every
elevation cue. Level 0 is flat; Level 1 is a hairline. That is the whole scale.

## Components

- **Outline pill (canonical CTA)** — transparent fill, white text, 1px
  `rgba(255,255,255,0.25)` border, `rounded-full`, `px-4 py-2`. Used for nearly
  every CTA on the site.
- **Filled pill (rare)** — `bg-white text-[#0a0a0a] rounded-full px-3 py-1`.
  Reserved for a single primary Sign-Up action per page.
- **Card** — `bg-[#191919]` fill, 1px `#212327` border, `rounded-lg` (8px), 24px padding.
- **Input** — `bg-[#1a1c20]`, white text, 1px `#212327` border, `rounded-lg`, 12px/16px padding.
- **Eyebrow** — uppercase Geist Mono, 14px, +1.4px tracking, above every section headline.

## Do Not

- Do not introduce a light-mode counterpart. This system is dark-canvas only.
- Do not bold display headlines. Weight 400 is the entire scale.
- Do not use filled buttons broadly — outline pills carry the system.
- Do not put a drop-shadow on cards.
- Do not drop the negative tracking on display sizes.
- Do not use the accent colours as UI chrome; they belong inside illustrations.
