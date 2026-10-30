# Aakaario Frontend AI Generator — Design Guide

Structure only. Colour, type sizes, radius, and shadows come from the active design system (Apple light or xAI dark) plus the Impeccable craft rules. Do not invent a palette in these sections.

## SaaS Dashboard

Regions, in order:

1. Navigation. On `lg`, a fixed side column (about 240px) with the product name and links: Overview, Customers, Billing, Reports, Settings. Below `lg`, those links move into a top bar. The active link is the only one that uses the design system's accent.
2. Top bar in the content column: page title, a search field, and an account chip.
3. Metric row: four cards. Each card is the same height and padding, with a caption, one large figure, and a one-line change note. One column on small screens, two at `md`, four at `lg`. The gap is the same between every card.
4. Chart band: a single panel labelled with the metric it plots, taller than the cards, full width of the content column.
5. Table band: column headers, six rows, and a status caption on each row. Rows share one height. On small screens the table scrolls inside its panel, not the page.
6. Activity list: five timestamped lines. On `xl` it sits beside the table; below `xl` it stacks under the table with the same panel padding.

Copy is about the product named in the request (revenue, seats, error rate), not a generic "Total Users / 1,234".

## E-commerce Store

Regions, in order:

1. Header: wordmark, search field, and a cart control with a count. Search is full width under the wordmark on small screens and inline at `md`.
2. Hero: one product-line headline, one sentence on who it is for, one primary action. Centred. No second hero below it.
3. Category row: one line of filter chips that wrap. The selected chip uses the design system's accent; the others are quiet.
4. Product grid: eight products. Each card is identical: image frame at a fixed ratio, name, price, a one-line rating, and one button. One column on small screens, two at `md`, four at `lg`. Same gap, same card height.
5. Footer: three link groups in a row at `md`, stacked on small screens.

Prices, names, and the headline must match the shop in the request (a bakery sells bread, not sneakers, unless the request says sneakers).

## Landing Page

Regions, in order:

1. Top bar: wordmark, three links, one primary action. Links collapse under the wordmark on small screens.
2. Hero: headline, one supporting sentence, one primary action and one quiet secondary action. The headline uses the design system's hero role, not a larger invented size.
3. Proof row: four short names (customers or publications) in one wrapping line, caption above them.
4. Feature band: three equal cards. Each has a title and two sentences. One column on small screens, three at `lg`.
5. Offer band: three tiers. The middle tier is marked with the design system's accent border and a small caption ("Most chosen"), not a new colour. One column on small screens, three at `lg`.
6. Closing band: one sentence and the same primary action as the hero.
7. Footer: wordmark and two link groups.

The headline names the client's business. Do not use a generic startup headline.

## CRM Admin Panel

Regions, in order:

1. Side navigation with Dashboard, Contacts, Pipeline, Reports. Same collapse rule as the SaaS dashboard.
2. Contacts table: avatar initial, name, company, email, status caption, and a quiet actions control. Six rows, one row height. Status captions use the design system's caption role; do not invent green/yellow/grey badges that break the palette.
3. Pipeline: four columns (New, Contacted, Proposal, Closed). Each card shows name, company, and a value. On small screens the columns stack; at `lg` they sit in one row with equal width.
4. Detail panel: when a contact is selected, show name, company, email, and four timeline lines. On `xl` the panel sits to the right of the table; below that it stacks underneath.

Sample people and companies should fit the business in the request.

## Social Media App

Regions, in order:

1. Navigation: Home, Search, Alerts, Profile. Icon plus label in a top bar on small screens; a narrow side column at `lg`.
2. Composer: one field and one primary action, full width of the centre column.
3. Feed: three posts. Each post uses the same structure: name, handle, time, two or three sentences, an optional media frame, and one action row (Like, Repost, Comment) with counts. Same padding on every post.
4. Side column at `lg` only: three follow suggestions and five topic lines. Below `lg` this column is omitted rather than squeezed beside the feed.

Posts read like the community named in the request, not placeholder "Hello world" updates.

## Portfolio Site

Regions, in order:

1. Hero, left aligned: the person's name at the design system's hero size, a one-line role, and two actions (View work, Contact).
2. Selected work: three projects. Each card is the same: media frame, project name, one sentence, and a row of skill captions. One column on small screens, three at `lg`.
3. Skills: one wrapping row of captions. Same chip padding on each.
4. Contact: name, email, message, and one submit action. Fields are full width and share one gap. The section title matches the other section titles.

The name, role, and projects come from the request. Do not use "Jane Doe" or "Project One" unless the request gives no name.

## Booking Scheduling

Regions, in order:

1. Side stack on `lg` (service choice, visit length, month label). On small screens this stack sits above the calendar, full width.
2. Month grid: seven equal day columns, weekday captions, and day numbers. A day is either quiet or marked with the design system's accent when it has availability. Do not use a second colour for "booked".
3. Time list for the selected day: slots from morning to evening, each row the same height, with the time and one action (Book, or a quiet "Taken" caption).
4. Confirm panel: service, date, time, guest name, email, and one confirm action. It replaces the time list after a slot is chosen, or sits under it on small screens.

Service names and hours must match the business in the request (a clinic, a salon, a studio), not a generic "Service 1".
