# app/catalog/seed_assets.py — Gallery asset metadata (sources in assets/).
#
# kind:
#   component  React + Tailwind source → Preview · Copy code · Add to project · Docs
#   screen     a full mobile/app screen component (same actions as component)
#   visual     SVG markup or a visual component → Preview · Copy · Download
#   section    a Canvas.io section template → Open in canvas (no code here)
#
# Everything is original AakaarIO work; `license` says so. Third-party assets
# would carry `license` + `attribution` (none are used yet).

ASSET_CATEGORIES = ["iOS UI", "Components", "Navigation", "Dashboards", "Cards", "Forms", "AI Interfaces", "Animations", "3D", "Funky",
                    "Illustrations", "Icons", "Device Mockups", "Design Systems", "Canvas Sections"]

PHONE = ["mobile"]
ALL = ["desktop", "tablet", "mobile"]
RT = ["React", "Tailwind CSS"]


def A(id, name, kind, category, collection, style, desc, tags=(), devices=ALL, frameworks=RT, deps=("react",), file_name=None, docs="", age=20, canvas_key=""):
    return {"id": id, "name": name, "kind": kind, "category": category, "collection": collection, "style": style, "description": desc,
            "tags": list(tags), "devices": list(devices), "frameworks": list(frameworks), "dependencies": list(deps),
            "file_name": file_name or (f"components/gallery/{''.join(p.title() for p in id.split('-'))}.jsx" if kind in ("component", "screen") else ""),
            "docs": docs, "age_days": age, "canvas_key": canvas_key}


ASSETS = [
    # iOS & Apple-inspired
    A("ios-settings", "Settings Screen", "screen", "iOS UI", "ios", "iOS", "Large title, profile row and grouped lists with working switches.", ("settings", "lists", "switch"), PHONE, docs="Self-contained. Swap the rows array for your own sections; switches are real role=\"switch\" buttons.", age=3),
    A("ios-tab-bar", "Tab Bar", "component", "Navigation", "ios", "iOS", "Bottom tab bar with blur, icons and active state.", ("tab bar", "navigation"), PHONE, age=3),
    A("ios-large-title-nav", "Large Title List", "screen", "iOS UI", "ios", "iOS", "Navigation bar, large title, search field and a list.", ("navigation bar", "search", "list"), PHONE, age=4),
    A("ios-dynamic-island", "Live Activity Pill", "component", "iOS UI", "ios", "iOS", "An expanding pill concept for live status — original design.", ("live activity", "pill", "animation"), PHONE, age=2),
    A("ios-onboarding", "Onboarding Flow", "screen", "iOS UI", "ios", "iOS", "Three-step onboarding with page dots and a primary button.", ("onboarding", "flow"), PHONE, age=5),
    A("ios-sign-in", "Sign-in Screen", "screen", "Forms", "ios", "iOS", "Grouped inputs, validation and passkey button.", ("auth", "form", "validation"), PHONE, age=5),
    A("ios-profile", "Profile Screen", "screen", "iOS UI", "ios", "iOS", "Avatar header, stats and account rows.", ("profile", "account"), PHONE, age=6),
    A("ios-finance", "Mobile Finance Home", "screen", "Dashboards", "ios", "Dark", "Balance, gradient card and recent transactions.", ("finance", "wallet"), PHONE, age=6),
    A("ios-health-rings", "Activity Rings", "component", "Dashboards", "ios", "Dark", "SVG progress rings for daily goals.", ("health", "fitness", "rings"), PHONE, age=7),
    A("ios-weather", "Weather Screen", "screen", "iOS UI", "ios", "Soft", "Layered gradient, hourly row and 10-day list.", ("weather", "forecast"), PHONE, age=7),
    A("ios-music-player", "Music Player", "screen", "iOS UI", "ios", "Dark", "Artwork, scrubber and transport controls.", ("music", "media", "player"), PHONE, age=8),
    A("ios-action-sheet", "Action Sheet", "component", "iOS UI", "ios", "iOS", "Bottom sheet with actions and a cancel button.", ("sheet", "dialog"), PHONE, age=8),
    A("ios-device-frame", "Phone Mockup Frame", "component", "Device Mockups", "ios", "Minimal", "A phone frame that presents any screen passed as children.", ("mockup", "device", "frame"), ALL, docs="Wrap any screen: <PhoneMockup><YourScreen /></PhoneMockup>.", age=9),
    # Premium components
    A("button-group", "Buttons & Groups", "component", "Components", "components", "Dark", "Primary, secondary, ghost, danger, disabled and a segmented group.", ("buttons", "segmented"), age=10),
    A("pill-nav", "Pill Navigation", "component", "Navigation", "components", "Glass", "A glass pill page switcher with an active state.", ("navigation", "pill"), age=10),
    A("sidebar", "App Sidebar", "component", "Navigation", "components", "Dark", "Sidebar with brand, links, active state and an upgrade note.", ("sidebar", "navigation"), ("desktop", "tablet"), age=11),
    A("metric-cards", "Metric Cards", "component", "Cards", "components", "Dark", "KPI cards with deltas.", ("kpi", "stats", "dashboard"), age=11),
    A("data-table", "Data Table", "component", "Dashboards", "components", "Dark", "Searchable, sortable table with status pills and an empty state.", ("table", "sort", "search"), ("desktop", "tablet"), age=12),
    A("chart-widget", "Bar Chart Widget", "component", "Dashboards", "components", "Dark", "Accessible bar chart in plain HTML — no chart library.", ("chart", "analytics"), age=12),
    A("search-filters", "Search & Filters", "component", "Forms", "components", "Dark", "Search box with shortcut hint and toggle filter chips.", ("search", "filters", "chips"), age=13),
    A("form-validation", "Form with Validation", "component", "Forms", "components", "Dark", "Inline validation on blur with error and success states.", ("form", "validation", "a11y"), age=13),
    A("modal-dialog", "Confirm Dialog", "component", "Components", "components", "Dark", "Alert dialog with Escape-to-close and a destructive action.", ("modal", "dialog"), age=14),
    A("drawer", "Side Drawer", "component", "Components", "components", "Dark", "Slide-in filter drawer with backdrop.", ("drawer", "panel"), age=14),
    A("command-palette", "Command Palette", "component", "Components", "components", "Dark", "Filterable command list with arrow-key navigation.", ("command", "search", "keyboard"), ("desktop", "tablet"), age=15),
    A("pricing-cards", "Pricing Cards", "component", "Cards", "components", "Dark", "Monthly / yearly toggle and three plans.", ("pricing", "plans"), age=15),
    A("toasts", "Toast Notifications", "component", "Components", "components", "Dark", "Stacked toasts that auto-dismiss, announced to screen readers.", ("toast", "notification"), age=16),
    A("empty-skeleton", "Empty & Loading States", "component", "Components", "components", "Dark", "Skeleton loading that becomes an empty state.", ("skeleton", "empty state"), age=16),
    A("file-upload", "File Upload", "component", "Forms", "components", "Dark", "Drag-and-drop zone with file list.", ("upload", "dropzone"), age=17),
    A("profile-menu", "Profile Menu", "component", "Navigation", "components", "Dark", "Avatar button with an account dropdown.", ("avatar", "menu"), age=17),
    A("activity-timeline", "Activity Timeline", "component", "Components", "components", "Dark", "Vertical timeline of team events.", ("timeline", "feed"), age=18),
    A("kanban-board", "Kanban Board", "component", "Dashboards", "components", "Dark", "Drag cards between columns.", ("kanban", "drag and drop"), ("desktop", "tablet"), age=18),
    A("calendar", "Calendar", "component", "Components", "components", "Dark", "Month view with selectable days.", ("calendar", "date picker"), age=19),
    A("chat-ui", "Chat Interface", "component", "Components", "components", "Dark", "Conversation with bubbles and a composer.", ("chat", "messaging"), age=19),
    A("ai-assistant-panel", "AI Assistant Panel", "component", "AI Interfaces", "components", "Dark", "Side panel with suggestions, answer and source.", ("ai", "assistant", "panel"), ("desktop", "tablet"), age=1),
    A("responsive-layout", "Responsive App Shell", "component", "Components", "components", "Dark", "Top tabs on phones, sidebar from tablet up.", ("layout", "responsive"), age=20),
    # Funky & experimental
    A("neon-hero", "Neon Hero", "component", "Funky", "funky", "Neon", "Glowing gradient type and a neon call to action.", ("neon", "hero", "gradient"), age=2),
    A("brutalist-cards", "Neo-Brutalist Cards", "component", "Funky", "funky", "Brutalist", "Thick borders, hard shadows and loud colour.", ("brutalism", "cards"), age=4),
    A("y2k-window", "Y2K Window", "component", "Funky", "funky", "Playful", "Retro OS window with chrome type.", ("y2k", "retro"), age=6),
    A("gradient-blob-landing", "Gradient Blob Landing", "component", "Funky", "funky", "Playful", "Soft blobs and friendly type for a startup.", ("gradient", "landing"), age=9),
    A("oversized-type", "Oversized Type Hero", "component", "Funky", "funky", "Bold", "Huge uppercase headline that scales with the viewport.", ("typography", "agency"), age=11),
    A("retro-dashboard", "Retro-Futuristic Dashboard", "component", "Dashboards", "funky", "Neon", "Terminal-green monitoring panels.", ("retro", "dashboard"), age=13),
    A("playful-product-card", "Playful Product Card", "component", "Cards", "funky", "Playful", "Tilted sticker-style product card.", ("e-commerce", "card"), age=15),
    A("mascot-hero", "Mascot Hero", "component", "Illustrations", "funky", "Playful", "A hero led by an original SVG mascot.", ("mascot", "illustration"), age=10),
    # 3D & animation
    A("tilt-card-3d", "3D Tilt Card", "component", "3D", "funky", "3D", "Pointer-driven 3D tilt with depth layers.", ("3d", "tilt", "hover"), ("desktop", "tablet"), age=3),
    A("isometric-cubes", "Isometric Hero", "component", "3D", "funky", "3D", "Stacked isometric cubes in pure SVG.", ("isometric", "svg", "hero"), age=8),
    A("device-stack-3d", "3D Device Stack", "component", "3D", "funky", "3D", "Layered screens in CSS 3D perspective.", ("3d", "perspective"), age=12),
    A("hover-cards", "Animated Hover Cards", "component", "Animations", "components", "Dark", "Lift, glow and arrow reveal — reduced-motion aware.", ("hover", "animation"), age=5),
    A("marquee", "Text Marquee", "component", "Animations", "funky", "Bold", "Infinite scrolling words; stops for reduced motion.", ("marquee", "animation"), age=7),
    A("shimmer-button", "Shimmer Button", "component", "Animations", "components", "Bold", "A call to action with a shimmer sweep.", ("button", "animation"), age=9),
    # Visual assets
    A("empty-state-illustration", "Empty Inbox Illustration", "visual", "Illustrations", "visual", "Dark", "Original SVG illustration for empty states.", ("svg", "empty state"), frameworks=["SVG"], deps=(), age=6),
    A("dot-grid-pattern", "Dot Grid Background", "visual", "Illustrations", "visual", "Dark", "SVG dot pattern with an orange glow.", ("svg", "pattern", "background"), frameworks=["SVG"], deps=(), age=6),
    A("mesh-gradients", "Mesh Gradients", "component", "Illustrations", "visual", "Bold", "Three CSS mesh gradients ready to copy.", ("gradient", "background"), age=10),
    A("icon-set", "Line Icon Set", "component", "Icons", "visual", "Minimal", "Eight original line icons as inline SVG.", ("icons", "svg"), age=12),
    A("logo-presentation", "Logo Presentation", "component", "Illustrations", "visual", "Minimal", "Show a logo on four backgrounds.", ("logo", "branding"), age=14),
    A("infographic", "Donut Infographic", "component", "Dashboards", "visual", "Dark", "SVG donut with a legend — no chart library.", ("chart", "infographic"), age=16),
    # Design systems
    A("token-sheet", "Design Token Sheet", "component", "Design Systems", "components", "Dark", "Colour, type and radius tokens of the AakaarIO dark style.", ("tokens", "design system"), age=4),
    A("dark-saas-kit", "Dark SaaS Kit", "component", "Design Systems", "components", "Dark", "Buttons, badges, input and card variants in one sheet.", ("ui kit", "design system"), age=8),
    # Canvas.io sections (open straight into the canvas editor)
    A("canvas-hero-centered", "Hero · Centered", "section", "Canvas Sections", "canvas", "Minimal", "Centered hero section — opens in Canvas.io, fully editable.", ("hero", "canvas"), frameworks=["Canvas.io"], deps=(), canvas_key="tpl-hero-centered", age=30),
    A("canvas-hero-split-dark", "Hero · Split with preview", "section", "Canvas Sections", "canvas", "Dark", "Dark split hero with a product preview.", ("hero", "canvas"), frameworks=["Canvas.io"], deps=(), canvas_key="tpl-hero-split-dark", age=30),
    A("canvas-features-grid-dark", "Features · Grid", "section", "Canvas Sections", "canvas", "Dark", "Feature grid section for the canvas.", ("features", "canvas"), frameworks=["Canvas.io"], deps=(), canvas_key="tpl-features-grid-dark", age=30),
    A("canvas-pricing-3tier", "Pricing · Three tiers", "section", "Canvas Sections", "canvas", "Minimal", "Three-tier pricing section.", ("pricing", "canvas"), frameworks=["Canvas.io"], deps=(), canvas_key="tpl-pricing-3tier", age=30),
    A("canvas-testimonials-cards", "Testimonials · Cards", "section", "Canvas Sections", "canvas", "Minimal", "Testimonial cards section.", ("testimonials", "canvas"), frameworks=["Canvas.io"], deps=(), canvas_key="tpl-testimonials-cards", age=30),
    A("canvas-nav-dark-pill", "Navbar · Floating pill", "section", "Canvas Sections", "canvas", "Dark", "Floating pill navigation bar.", ("navigation", "canvas"), frameworks=["Canvas.io"], deps=(), canvas_key="tpl-nav-dark-pill", age=30),
    A("canvas-faq-accordion", "FAQ · Accordion", "section", "Canvas Sections", "canvas", "Minimal", "FAQ accordion section.", ("faq", "canvas"), frameworks=["Canvas.io"], deps=(), canvas_key="tpl-faq-accordion", age=30),
    A("canvas-cta-dark", "CTA · Dark centered", "section", "Canvas Sections", "canvas", "Dark", "Centered dark call-to-action.", ("cta", "canvas"), frameworks=["Canvas.io"], deps=(), canvas_key="tpl-cta-dark", age=30),
]
