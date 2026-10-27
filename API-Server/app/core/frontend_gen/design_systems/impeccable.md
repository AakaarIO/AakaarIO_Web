# Impeccable craft

Shared composition rules for every niche. They sit beside the Apple (light) or xAI (dark) design system and do not replace it.

- The design system owns colour, the type scale, radius, and the spacing steps.
- This block owns layout, repetition, responsive behaviour, and whether the page fits the client's business.
- The niche block owns which regions exist and in what order.
- If a niche sentence names a colour, font, gradient, or shadow, ignore that sentence and keep the design system.

## One clear page

- Build the whole page the niche describes, not a single card and not a wireframe.
- First screen: navigation, one headline, one sentence that says what this business does, and one primary action. Nothing else competes with those four.
- Then the niche's regions, in the listed order, each as its own full-width band.
- One centred content column inside every band. Do not centre one band and left-align the next unless the niche says the hero is centred and the rest are not.
- One primary action per band, drawn with the design system's canonical button. Do not invent a new button style per section.

## Typography

- Use only the type roles in the active design system. Do not invent in-between sizes.
- A page uses four roles and repeats them: one hero, one section title, one body, one caption.
- Section titles are the same size in every band. Captions are the same size in every band.
- Headlines are under 12 words. Body copy sits in a column narrow enough to read (about 65 characters), not stretched across the full grid.
- Write real sentences for this client's business. No "Lorem ipsum", no "Welcome to our website", no "Your tagline here", no "Description goes here".

## Spacing

- Use only the spacing steps in the active design system. Do not mix one-off gaps.
- Every band uses the same vertical padding, taken from that system's section step.
- Cards in a grid share one gap. Form fields share one gap. Buttons in a group share one gap.
- Cards, fields, and text in a band share one left edge, except a hero the niche marks as centred.
- Equal cards in a row are equal height. Do not leave one card taller because its text wrapped and the others did not (`h-full` on the card, consistent padding).

## Responsive

- Mobile first. One column below the `md` breakpoint.
- At `md`, two columns where the niche shows a pair, a split, or a short card row.
- At `lg`, the niche's desktop grid: three or four columns, or a sidebar plus content.
- A sidebar becomes a top bar on small screens. Never leave a fixed side column on a phone.
- Buttons and inputs are full width on small screens and shrink to their label from `sm` upward.
- No horizontal scroll. Grids start at `grid-cols-1`. Images and media are `w-full`.

## Fit the business

- Copy, names, prices, times, and metrics must be plausible for the business in the user request.
- Do not drop a marketing hero onto a dashboard niche, or a stat-card grid onto a portfolio, unless that niche's region list includes it.
- Sample data is specific: a bakery shows loaves and prices, a clinic shows services and times, a dashboard shows that product's metrics.
- Repeat the same card pattern for every item in a collection. Three feature cards are the same component with different text, not three different layouts.

## Do not

- Do not ship one centred stack of boxes with a different padding on each box.
- Do not use a different gap on every row.
- Do not use gradient text, rainbow accents, or a second accent colour.
- Do not leave a box whose only content is the word "Image". Use a sized frame and a short caption, or omit the frame.
- Do not stop at the hero. Finish every region the niche lists, including the closing band and footer when the niche includes them.
