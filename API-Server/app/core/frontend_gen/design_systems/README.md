# Design Systems — Frontend Agent Theme Rules

This directory holds the brand design systems the **Frontend Agent** injects into
its Gemini prompt. One file per theme. The agent reads the file matching the
requested theme and pastes it into the prompt verbatim, ahead of the niche
guidelines and the user's request.

## Theme → File Mapping

| `theme` value | File | Brand | Canvas |
| :--- | :--- | :--- | :--- |
| `light` *(default)* | `apple-light.md` | Apple | `#ffffff` / `#f5f5f7` |
| `dark` | `xai-dark.md` | xAI | `#0a0a0a` |
| *(both)* | `impeccable.md` | shared craft | layout, type roles, spacing, responsive |

`light` is the default when no theme is supplied.

## How It Reaches Gemini

```
POST /api/v1/app/design/generate-ui/jsx  { description, niche, theme }
          │
          ├─ design_system_reader.read_design_system(theme)   → this directory
          ├─ design_guide_reader.read_section(niche)          → ../design-guide.md
          │
          └─ prompt_builder.build_prompt(description, niche, design_section, theme)
                   │
                   ▼
             ┌──────────────────────────┐
             │ STRICT OUTPUT RULES      │  ← JSX contract (Babel/iframe constraints)
             │ THEME DESIGN SYSTEM      │  ← apple-light.md OR xai-dark.md
             │ IMPECCABLE CRAFT         │  ← impeccable.md (both themes)
             │ NICHE DESIGN GUIDELINES  │  ← the niche section
             │ USER REQUEST             │  ← sanitised user text
             └──────────────────────────┘
                   │
                   ▼  Gemini 2.5 Flash
             ```jsx GeneratedComponent ```
```

The generated component renders inside a sandboxed `<iframe srcdoc>` with Tailwind
CDN loaded, so **all styling must be Tailwind classes** — arbitrary-value syntax
(`bg-[#0066cc]`, `text-[17px]`, `tracking-[-0.374px]`) is how the exact brand
tokens get expressed.

## The Two Systems Are Deliberately Opposite

They are not two palettes of one system. They are two different design languages,
and mixing them produces incoherent output:

| | Apple (light) | xAI (dark) |
| :--- | :--- | :--- |
| Accent | one blue `#0066cc` | white outlines |
| Display weight | 600 | **400 — never bolds** |
| Tracking | -0.28px @ 56px | **-2.4px @ 96px** |
| Body size | **17px** | 16px |
| Radius scale | 0 / 8 / 11 / 18 / pill | **0 / 8 / pill only** |
| Shadow | exactly one, on product imagery | **none at all** |
| Elevation via | surface colour change | hairline borders |
| Eyebrows | none | **uppercase mono, +1.4px tracking** |

Rule of thumb: Apple recedes so photography can speak. xAI is sparse because there
is no photography — type and hairlines carry everything.

## Adding a Theme

1. Drop `<name>.md` in this directory, following the section order of the existing
   two (Voice → Colour → Typography → Radius → Spacing → Elevation → Components → Do Not).
2. Register it in `THEME_FILES` in `../design_system_reader.py`.
3. Add it to the `theme` `Literal[...]` in `app/forms/design.py`.

Keep each file under ~120 lines. It is prompt budget — every line is billed on
every generation call.

## Editing Guidance

- Write **rules the model can follow**, not prose about the brand.
- Always give the hex, the px value, and the Tailwind arbitrary-value form.
- The **Do Not** section matters most — it is what stops the model drifting back
  to generic Bootstrap-looking output.
- After editing, re-run `python3 -m tests.test_frontend_agent` to confirm the
  tokens still reach the prompt.
