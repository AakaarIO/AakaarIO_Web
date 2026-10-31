# UI prompt enhancement

The frontend generator's instructions were updated so generated pages keep a clear layout, one type scale, consistent spacing, and a responsive grid that fits the client's business. Apple (`light`) and xAI (`dark`) stay the colour and type systems. A shared craft layer now sits beside them.

Three layers changed. The first is the hidden instruction the API adds when it generates JSX. The second is the text you see on the prompt page when you pick a card such as Portfolio, and the pages planned from that card. The third is what happens after you send that prompt: the page now carries you to the follow-up instead of leaving you on the same box. API routes and response fields are unchanged.

## Before

The prompt had four blocks, in this order:

1. Output rules (JSX contract, component name `GeneratedComponent`).
2. Apple or xAI design system (colour, type, radius, spacing).
3. A niche blurb from `design-guide.md`.
4. The user's request.

Rule 13 said the design system owned colour, type, radius, and spacing, and the niche owned structure. The niche blurbs did not follow that. Each one named its own colours, fonts, and effects.

| Niche | What the old blurb also demanded |
| :--- | :--- |
| SaaS Dashboard | Sidebar `#1E293B`, accent `#3B82F6`, Inter at 14px |
| E-commerce Store | CTA orange `#F97316` |
| Landing Page | Full-viewport hero, gradient background, 56px gradient headline |
| CRM Admin Panel | Green, yellow, and grey status badges, blue action buttons |
| Social Media App | Background `#0F172A`, muted `#94A3B8`, accent `#8B5CF6` |
| Portfolio Site | 64px bold name, subtle box shadows, one invented accent |
| Booking Scheduling | Blue dots for booked and green dots for available |

Those instructions fought the design system. A light page was told to be Apple and, in the same prompt, to use a gradient headline or a second accent. The usual result was a generic stack with uneven spacing and weak responsive behaviour.

There was no shared rule for column count, repeated type roles, equal card gaps, or copy that matches the business.

## Now

The prompt has five blocks:

1. Output rules, unchanged through Rule 12.
2. Apple or xAI design system, unchanged except one sentence that points at the craft rules.
3. **Impeccable craft** (`design_systems/impeccable.md`), included for both themes.
4. Niche region list from `design-guide.md`.
5. The user's request, still fenced the same way.

Rule 13 now splits the work:

- Design system: colour, type sizes, radius, spacing steps.
- Impeccable craft: composition, one type ladder, one spacing step, responsive stacking.
- Niche: which regions exist, and in what order.

Rule 14 was added. It requires one column on small screens, the niche grid at `md` and `lg`, the same section padding and card gap, and copy for the client's business. A generic centred stack with uneven spacing is called out as not acceptable.

The craft file tells the model to:

- Open with navigation, one headline, one sentence, and one primary action.
- Repeat four type roles only (hero, section title, body, caption) from the active design system.
- Use that system's spacing steps, with the same vertical padding on every band and the same gap between cards.
- Start at `grid-cols-1`, then two columns at `md` and the niche grid at `lg`. Collapse sidebars into a top bar on small screens.
- Write real copy for the business in the request. No "Lorem ipsum", "Welcome to our website", or "Your tagline here".

Niche sections no longer contain hex colours, font names, gradients, or shadows. Each one is a numbered region list plus how that region behaves on a small screen.

Landing page regions now:

1. Top bar: wordmark, three links, one primary action.
2. Hero: headline, one sentence, one primary action, one quiet secondary action.
3. Proof row of four names.
4. Three equal feature cards.
5. Three offer tiers. The middle tier uses the design-system accent, not a new colour.
6. Closing band that repeats the hero's primary action.
7. Footer.

## Files

| File | Change |
| :--- | :--- |
| `API-Server/app/core/frontend_gen/design_systems/impeccable.md` | New shared craft rules |
| `API-Server/app/core/frontend_gen/prompt_builder.py` | Inserts the craft block and Rules 13–14 |
| `API-Server/app/core/frontend_gen/design-guide.md` | Seven niches rewritten as region lists |
| `API-Server/app/core/frontend_gen/design_systems/apple-light.md` | One line pointing at the craft rules |
| `API-Server/app/core/frontend_gen/design_systems/xai-dark.md` | One line pointing at the craft rules |
| `API-Server/app/core/frontend_gen/design_systems/README.md` | Prompt diagram includes the craft block |

## Test case — previous prompt and updated prompt

Script: `API-Server/tests/test_ui_generation_compare.py`

```bash
cd API-Server
.venv/bin/python tests/test_ui_generation_compare.py
```

It needs `GEMINI_API_KEY` in `API-Server/.env`. Both generations use the mid-tier model at temperature 0.2.

### Shared input

| Field | Value |
| :--- | :--- |
| Theme | `light` (Apple) |
| Niche | Landing Page |
| User request | A landing page for a neighbourhood bakery that sells sourdough and pastries |

### Previous prompt

The previous template is frozen as `build_legacy_prompt` in the script. It has Rules 1–13 only, then the Apple design system, then the old landing blurb, then the user request. It does not include the Impeccable craft block or Rule 14.

The old landing blurb, frozen as `OLD_SECTION`:

> Build a full marketing landing page with stacked full-width sections. Start with a hero section at 100vh height with a gradient background, a large centred headline at 56px with gradient text effect, a subheading, and two CTA buttons side by side. Add a top navbar with logo on the left, navigation links in the centre, and a CTA button on the right. Below the hero, add a features section with three icon cards in a row, each with an icon, heading, and description. Follow with a social proof section showing company logo placeholders in a horizontal row. Add a pricing section with three tier cards where the middle tier is visually highlighted with a border and badge. End with a CTA banner section and a footer with links. Reference Stripe.com, Linear.app, and Vercel.com for clean minimal style.

### Updated prompt

`build_prompt(...)` from `prompt_builder.py`, with the current Landing Page section from `design-guide.md`. That is Rules 1–14, the Apple design system, the Impeccable craft block, the seven-region landing list, and the same user request.

### How a page is scored

| Check | Points |
| :--- | :--- |
| Has an `sm:` class | 1 |
| Has an `md:` class | 2 |
| Has an `lg:` class | 2 |
| Has `grid-cols-1` | 2 |
| Uses Apple accent `#0066cc` | 2 |
| Uses Apple ink `#1d1d1f` | 1 |
| Has header, section, or footer tags | up to 3 |
| No lorem or "your tagline" | 2 |
| No gradient text | 2 |
| Copy mentions sourdough, bread, pastry, loaf, or bake | 2 |

The run fails if the updated page does not score higher, is not valid JSX, or misses the medium breakpoint, the Apple accent, or bakery-specific copy.

### Result from the run on 26 Oct 2026

| | Valid JSX | Characters | Score | Breakdown |
| :--- | :--- | ---: | ---: | :--- |
| Previous prompt | yes | 13,656 | 17 | `sm` 1, `md` 2, `lg` 0, mobile grid 2, accent 2, ink 1, regions 3, no lorem 2, no gradient 2, bakery copy 2 |
| Updated prompt | yes | 14,543 | 19 | same, except `lg` 2 |

The updated page gained the large-screen grid. Both pages were on-brand and written for a bakery. The script printed `PASS updated prompt produced the stronger page`.

## Offline checks

`API-Server/tests/test_ui_prompt_quality.py` does not call the model. It checks that:

- All seven niches list regions and say how they behave on small screens.
- None of the old conflicting colours or the phrases "gradient text" and "Inter font" remain in the niche text.
- Every niche, on both themes, contains the craft block between the brand system and the niche list.
- The craft block itself does not contain Apple or xAI signature tokens (`#0066cc`, `#0a0a0a`, `SF Pro`, `Geist Mono`, `17px`, `-2.4px`).

`API-Server/tests/test_frontend_agent.py` still checks that Apple tokens stay on the light prompt and xAI tokens stay on the dark prompt. That suite passed after this change.

```bash
cd API-Server
.venv/bin/python tests/test_ui_prompt_quality.py
.venv/bin/python tests/test_frontend_agent.py
```

## Prompts shown on the prompt page

The generator changes above do not appear in the text box. Picking a card on http://localhost:8080/prompt-entry types a sentence from `UI-Server/app/prompt-entry/_components/data.js` into the box. Those sentences were still the old generic briefs, so Portfolio, a shop, and a restaurant looked like the same prompt with the nouns swapped. Every website was then planned as the same four pages: Home, About, Services, Contact.

### Before — what the card typed in

| Card | Text that filled the box |
| :--- | :--- |
| SaaS Landing | A modern SaaS landing page with a bold hero section featuring a gradient background, feature grid with icons, pricing table with 3 tiers, testimonial carousel, and a call-to-action footer |
| E-Commerce | An e-commerce product page with a hero banner, product grid with hover effects, category filters, featured products section, customer reviews, and newsletter signup |
| Portfolio | A creative portfolio website with an animated hero section, project gallery with masonry layout, skills showcase, about me section with timeline, and contact form |
| Blog | A minimalist blog homepage with a featured post hero, article cards in a grid layout, category sidebar, author bio section, and newsletter subscription |
| Agency | A professional agency website with a video hero background, services grid with icons, team member cards, client logos carousel, case studies section, and contact form |
| Restaurant | An elegant restaurant website with a fullscreen hero image, menu sections with categories, photo gallery, chef spotlight, customer reviews, and online reservation form |
| Travel | A travel booking website with a search hero section, popular destinations grid, travel packages with pricing, customer testimonials, travel tips blog, and booking form |
| Health & Wellness | A health and wellness website with a calming hero section, services grid, practitioner profiles, client testimonials, wellness blog, and appointment scheduling |

The four suggestion chips under the box were just as thin: "A modern portfolio website with a hero section and project gallery", and the same pattern for a shop, a dashboard, and a blog.

### Now — what the card types in

Each card names a real business, the regions in order, how the grid changes on a phone, and the copy it must not fake.

| Card | Brief that fills the box |
| :--- | :--- |
| SaaS Landing | A landing page for a shared inbox used by support teams. One headline, one sentence, a single Start free trial action, three equal feature cards, four customer names, and three pricing tiers with the middle one marked Most chosen. The same trial action closes the page. One column on a phone, three cards on a desktop. |
| E-Commerce | An online shop for a ceramics studio selling handmade cups, plates, and bowls. Header with search and a cart count, category chips, and eight identical product cards (photo, name, price, Add to bag). One column on a phone, two on a tablet, four on a desktop. |
| Portfolio | A portfolio for an independent interface designer. Name and role, View work and Contact, three equal project cards with the outcome of each project, a skills row, and a contact form. One column on a phone, three projects on a desktop. Real name and three different projects, not placeholders. |
| Blog | A magazine homepage for a city food writer. One featured essay, six equal article cards with category and reading time, a topic list beside the grid on desktop, an author note, and an email sign-up. No "Welcome to my blog". |
| Agency | A site for a three-person brand studio that works with local food and drink companies. One Start a project action, three service cards, two case studies that name the client and the result, four client names, and a contact form. No video background. |
| Restaurant | A neighbourhood wood-fired restaurant. Cuisine and neighbourhood in the headline, a Book a reservation action, a menu in three groups with dish and price on the same line, a kitchen note, three guest quotes, and a reservation form. |
| Travel | Week-long walking trips. Search by month and region, six destination cards with place, length, and price, three day-by-day itineraries, and a booking form. Not "Destination 1". |
| Health & Wellness | A physiotherapy clinic. Who they treat, one Book a visit action, four equal service cards, three practitioners with a focus each, and a booking form for service, day, and time. Not a generic spa. |

The suggestion chips now match that standard: a designer portfolio with three projects, a bakery shop with prices, a support inbox with three prices, and a food writer’s featured essay.

### Pages planned from the card

`plan.js` used to ignore which card you picked and, for a website, always planned Home, About, Services, and Contact. It now uses the card id. A written-from-scratch description with no card still gets the old four pages.

| Card | Pages now |
| :--- | :--- |
| SaaS Landing | Home, Product, Pricing, Contact |
| E-Commerce | Shop, Product, Cart |
| Portfolio | Home, Work, About, Contact |
| Blog | Home, Article, About |
| Agency | Home, Work, Contact |
| Restaurant | Home, Menu, Reserve |
| Travel | Trips, Trip, Book |
| Health & Wellness | Home, Team, Book |

The home screen’s subtitle uses the first sentence of the brief when discovery has not answered “what is the business”.

### Files for this part

| File | Change |
| :--- | :--- |
| `UI-Server/app/prompt-entry/_components/data.js` | Card briefs and the four suggestion chips |
| `UI-Server/app/prompt-entry/_components/plan.js` | `TEMPLATE_PAGES` so each card plans its own screens |

Refresh http://localhost:8080/prompt-entry and pick Portfolio. The box should show the interface-designer brief, not the old masonry-gallery sentence.

## After you send the prompt

### Before

Sending the description played a short card inside the same box: chips, a progress bar, and the phases “Analyzing requirements”, “Planning architecture”, and “Waking builder agents”. When that finished, the card disappeared and the original description was back in the box. It looked as if nothing had been accepted.

The follow-up questions live in the Blueprint panel on the right (below the description on a narrow screen). That panel was often collapsed, and nothing moved the view or the keyboard to the question. The follow-up was easy to miss.

### Now

The same card still plays in the box, but the phases say what actually happened:

1. Reading your prompt
2. Prompt received
3. Opening your follow-up

A line under the bar says the next step is the follow-up in Blueprint.

When the card finishes:

- Blueprint opens if it was collapsed.
- The page scrolls to the discovery question and focuses the first answer.
- A button under the description stays up: “Prompt received. Next, answer the follow-up in Blueprint.” Choosing it jumps to the question again.
- The question is outlined, and a line above it says the prompt was received and to answer below.

That cue goes away once you answer the first follow-up. The description itself stays in the box so you can still edit it. Sending still starts the same discovery session. The follow-up area now appears as soon as the prompt is sent, with a loading state, instead of waiting until the blueprint request finishes.

### Files for this part

| File | Change |
| :--- | :--- |
| `UI-Server/app/prompt-entry/page.js` | After the card, open Blueprint, scroll to the question, and keep the “prompt received” cue |
| `UI-Server/app/prompt-entry/_components/blueprint.js` | Follow-up area shows as soon as the prompt is sent |
| `UI-Server/app/prompt-entry/_components/RequestHandoff.jsx` | Phases and the line that names the follow-up |
| `UI-Server/app/prompt-entry/_components/BlueprintPanel.jsx` | Banner above the question |
| `UI-Server/app/prompt-entry/_components/DiscoveryChat.jsx` | Spotlight on the current question |
| `UI-Server/app/prompt-entry/prompt-entry.module.css` | Cue, banner, and outline |

Send a prompt on http://localhost:8080/prompt-entry. After the card, the view should land on the Blueprint question, and the “Prompt received” button should still be under the description until you answer.
