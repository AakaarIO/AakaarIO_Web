# Aakaario — Prompt Guide

## What This File Is For
This guide explains how the AI prompt pipeline works and how to
edit `design-guide.md` to change what Gemini generates.

---

## How The Pipeline Works

```
User description + Niche
        ↓
design_guide_reader.py  →  reads the matching ## section from design-guide.md
        ↓
prompt_builder.py       →  combines description + niche + design section
        ↓
Gemini 2.5 Flash        →  generates JSX wrapped in ```jsx fences
        ↓
code_parser.py          →  strips fences, validates, retries if invalid
        ↓
Clean JSX string        →  returned to frontend → rendered in iframe
```

---

## The design-guide.md File

**Location:** `app/core/frontend_gen/design-guide.md`

**Format:** Each niche is a `##` heading followed by a paragraph.

```markdown
## SaaS Dashboard

Build a professional SaaS dashboard with a dark sidebar...
```

**Rules:**
- The `##` heading must exactly match the niche name sent by the frontend
- Content is plain English — not code
- Aim for 150–250 words per section
- Mention: colours (hex codes), layout structure, key components, reference apps

---

## How To Edit a Niche Section

Open `design-guide.md` and find the `##` heading for the niche.
Edit the paragraph below it. Save the file.

The change takes effect on the next API request — no server restart needed.

**What to mention in each section:**
- Colour palette with hex codes (e.g. `#3B82F6` for blue)
- Layout structure (sidebar width, column count, grid layout)
- Key components to include (stat cards, tables, modals)
- Typography (font size, weight)
- Reference apps for visual style (e.g. Vercel, Stripe, Linear)

---

## How To Add a New Niche

**Step 1 — Add the section to design-guide.md:**
```markdown
## My New Niche

Build a ... (your 150-250 word description)
```

**Step 2 — Add the niche name to VALID_NICHES in design_guide_reader.py:**
```python
VALID_NICHES = [
    ...
    "My New Niche",   # ← add here
]
```

That's it. The endpoint will now accept and handle the new niche.

---

## The Prompt Rules (prompt_builder.py)

These rules are injected into every Gemini request:

| Rule | Why It Exists |
|---|---|
| No import statements | iframe has no module system |
| No export default | iframe runs as script, not module |
| Named `GeneratedComponent` | iframe HTML hardcodes this name |
| Use `React.useState()` | React is a global in iframe, not imported |
| No fetch() or API calls | sandboxed iframe blocks network requests |
| Tailwind CSS only | Tailwind CDN is loaded inside iframe |
| Use `className` not `class` | JSX attribute, not HTML attribute |

**To change a rule:** edit `app/core/frontend_gen/prompt_builder.py`.
Add the rule to the numbered list inside the `build_prompt()` function.

---

## Debugging Bad Output

If Gemini generates something unexpected:

1. **Wrong component name** — add stronger emphasis in Rule 5:
   `Rule 5: The component MUST be named EXACTLY 'GeneratedComponent'. Any other name will break the preview.`

2. **Using imports** — add to Rule 3:
   `Rule 3: ABSOLUTELY NO import statements. Not even React. Everything is global.`

3. **Wrong niche style** — edit the niche section in `design-guide.md`.
   Be more specific about colours, layout, and component names.

4. **Too simple output** — add to Rule 9:
   `Rule 9: The output must be production-quality. Include realistic hardcoded data.`