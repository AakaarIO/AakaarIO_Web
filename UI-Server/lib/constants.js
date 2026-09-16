// ============================================
// IMAGE ASSETS
// ============================================
export const HERO_IMG = '/assets/hero-bg.png';
export const BOTTOM_IMG = '/assets/hero-bg.png';

// ============================================
// SAMPLE PROMPTS
// ============================================
export const PROMPTS = [
    'Build a website for my local bakery.',
    'Create a dashboard for my consulting agency.',
    'Launch an online store for my clothing brand.',
    'Generate a portfolio for my photography business.',
];

// ============================================
// THEME SETS WITH IMAGE URLS
// ============================================
export const THEME_SETS = [
    [
        { url: 'https://images.unsplash.com/photo-1551288049-bebda4e38f71?auto=format&fit=crop&w=600&q=80', label: 'Analytics' },
        { url: 'https://images.unsplash.com/photo-1460925895917-afdab827c52f?auto=format&fit=crop&w=600&q=80', label: 'Fintech UI' },
        { url: 'https://images.unsplash.com/photo-1504868584819-f8e8b4b6d7e3?auto=format&fit=crop&w=600&q=80', label: 'Data Viz' },
        { url: 'https://images.unsplash.com/photo-1555066931-4365d14bab8c?auto=format&fit=crop&w=600&q=80', label: 'Admin Panel' }
    ],
    [
        { url: 'https://images.unsplash.com/photo-1507238691740-187a5b1d37b8?auto=format&fit=crop&w=600&q=80', label: 'Dashboard' },
        { url: 'https://images.unsplash.com/photo-1542831371-29b0f74f9713?auto=format&fit=crop&w=600&q=80', label: 'Dev portal' },
        { url: 'https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?auto=format&fit=crop&w=600&q=80', label: 'Growth Web' },
        { url: 'https://images.unsplash.com/photo-1551434678-e076c223a692?auto=format&fit=crop&w=600&q=80', label: 'CRM Tool' }
    ],
    [
        { url: 'https://images.unsplash.com/photo-1498050108023-c5249f4df085?auto=format&fit=crop&w=600&q=80', label: 'Studio UI' },
        { url: 'https://images.unsplash.com/photo-1517694712202-14dd9538aa97?auto=format&fit=crop&w=600&q=80', label: 'Agency Home' },
        { url: 'https://images.unsplash.com/photo-1522542550221-31fd19575a2d?auto=format&fit=crop&w=600&q=80', label: '3D Art Form' },
        { url: 'https://images.unsplash.com/photo-1611162617474-5b21e879e113?auto=format&fit=crop&w=600&q=80', label: 'Dark Mode' }
    ],
    [
        { url: 'https://images.unsplash.com/photo-1616469829581-73993eb86b02?auto=format&fit=crop&w=600&q=80', label: 'Social App' },
        { url: 'https://images.unsplash.com/photo-1563986768494-4dee2763ff3f?auto=format&fit=crop&w=600&q=80', label: 'Wireframes' },
        { url: 'https://images.unsplash.com/photo-1554224155-6726b3ff858f?auto=format&fit=crop&w=600&q=80', label: 'Cloud Tech' },
        { url: 'https://images.unsplash.com/photo-1611974789855-9c2a0a7236a3?auto=format&fit=crop&w=600&q=80', label: 'Trading SaaS' }
    ]
];

// ============================================
// BRAND THEME COLOR PALETTES
// ============================================
export const BRAND_THEMES = [
    {
        colors: ['#000000', '#111111', '#FF3300', '#FF5500', '#FF8C00', '#FFB347', '#FFD280', '#FFE8B5', '#ffffff'],
        primary: '#FF5500', bgLight: '#FFF5E0', text: 'Sunset Orange'
    },
    {
        colors: ['#020617', '#0F172A', '#1E3A8A', '#2563EB', '#3B82F6', '#60A5FA', '#93C5FD', '#DBEAFE', '#ffffff'],
        primary: '#2563EB', bgLight: '#EFF6FF', text: 'Ocean Blue'
    },
    {
        colors: ['#052E16', '#064E3B', '#065F46', '#059669', '#10B981', '#34D399', '#6EE7B7', '#D1FAE5', '#ffffff'],
        primary: '#059669', bgLight: '#ECFDF5', text: 'Emerald Green'
    },
    {
        colors: ['#2E1065', '#4C1D95', '#5B21B6', '#6D28D9', '#8B5CF6', '#A78BFA', '#C4B5FD', '#EDE9FE', '#ffffff'],
        primary: '#8B5CF6', bgLight: '#F5F3FF', text: 'Amethyst Purple'
    },
    {
        colors: ['#451A03', '#78350F', '#92400E', '#B45309', '#D97706', '#F59E0B', '#FBBF24', '#FDE68A', '#ffffff'],
        primary: '#D97706', bgLight: '#FFFBEB', text: 'Amber Warmth'
    },
    {
        colors: ['#3F3F46', '#52525B', '#71717A', '#A1A1AA', '#D4D4D8', '#E4E4E7', '#F4F4F5', '#FAFAFA', '#ffffff'],
        primary: '#71717A', bgLight: '#F4F4F5', text: 'Minimal Silver'
    },
    {
        colors: ['#4C0519', '#881337', '#BE123C', '#E11D48', '#F43F5E', '#FB7185', '#FDA4AF', '#FCE7F3', '#ffffff'],
        primary: '#E11D48', bgLight: '#FFF1F2', text: 'Rose Crimson'
    }
];

// ============================================
// API CONFIGURATION
// ============================================
export const API_CONFIG = {
    WAITLIST_URL: 'https://quiet-pup-summary.ngrok-free.app/api/count',
    FETCH_INTERVAL: 15000, // 15 seconds
};

// ============================================
// ANIMATION CONFIGURATION
// ============================================
export const ANIMATION_CONFIG = {
    SCROLL_LERP_FACTOR: 0.068,
    PARALLAX_SPEED: 0.5,
    REVEAL_DELAY: 0.065,
    PARALLAX_LERP: 0.07,
    CURSOR_LERP: 0.11,
    CURSOR_SCALE_LERP: 0.12,
};

// ============================================
// SCROLL & TOUCH CONFIGURATION
// ============================================
export const SCROLL_CONFIG = {
    WHEEL_DELTA_Y_THRESHOLD: 0.5,
    WHEEL_MULTIPLIER: 0.85,
    TOUCH_MULTIPLIER: 2.2,
    TOUCH_VELOCITY_THRESHOLD: 0.3,
    TOUCH_MOMENTUM_MULTIPLIER: 400,
    PAGE_DOWN_MULTIPLIER: 0.82,
    ARROW_DOWN_VALUE: 110,
    ARROW_UP_VALUE: -110,
};

// ============================================
// CURSOR CONFIGURATION
// ============================================
export const CURSOR_CONFIG = {
    OUTER_SIZE: 40,
    INNER_SIZE: 5,
    HOVER_SCALE: 1.8,
    DEFAULT_SCALE: 1,
    POSITION_OFFSET: 20,
    INNER_OFFSET: 3,
    MOBILE_THRESHOLD: 768,
};

// ============================================
// COMPONENT SIZING
// ============================================
export const COMPONENT_SIZING = {
    ANIMATED_BARS: {
        HEIGHT: 110,
        GAP: 6,
        HEIGHTS: [35, 55, 40, 70, 45, 85, 60, 90, 75, 95, 80, 100],
    },
    ANIMATED_CIRCLE: {
        SIZE: 84,
        RADIUS: 34,
        STROKE_WIDTH: 6,
        CIRCUMFERENCE: 213.6,
        LABEL_SIZE: 12,
    },
    SPOTLIGHT_CARD: {
        BORDER_RADIUS: 24,
        PADDING: '24px 48px',
        GRADIENT_RADIUS: 350,
        BORDER_GRADIENT_RADIUS: 250,
    },
    SECTION_DIVIDER: {
        HEIGHT_CLAMP: 'clamp(80px, 12vw, 180px)',
        VIEWBOX: '0 0 1440 100',
        GLOW_FILTER: 'drop-shadow(0px 12px 24px rgba(255, 80, 0, 0.9)) drop-shadow(0px 24px 48px rgba(255, 120, 0, 0.6))',
    },
};

// ============================================
// TYPOGRAPHY CONFIGURATION
// ============================================
export const TYPOGRAPHY_CONFIG = {
    REVEAL_DURATION: 1.4,
    SPLIT_REVEAL_DURATION: 1.2,
    COUNTER_DURATION: 2400,
    ANIMATION_EASE: 'cubic-bezier(0.16,1,0.3,1)',
    ANIMATION_EASE_SPRING: 'cubic-bezier(0.22, 1, 0.36, 1)',
};

// ============================================
// ANIMATION TIMINGS (in milliseconds)
// ============================================
export const ANIMATION_TIMINGS = {
    TYPING_SPEED: 35,
    BUTTON_CYCLE_IDLE: { min: 2000, max: 4500 },
    BUTTON_CYCLE_LOAD: { min: 1500, max: 3000 },
    RIPPLE_DURATION: 800,
    GENERAL_SEQUENCE: { min: 2000, max: 2500 },
};

// ============================================
// BREAKPOINTS FOR RESPONSIVE DESIGN
// ============================================
export const BREAKPOINTS = {
    MOBILE: 768,
    TABLET: 1024,
    DESKTOP: 1200,
};

// ============================================
// SVG & ICON CONFIGURATION
// ============================================
export const SVG_CONFIG = {
    ICON_SIZE: 26,
    ICON_STROKE_WIDTH: 2,
    ICON_STROKE_LINECAP: 'round',
    ICON_STROKE_LINEJOIN: 'round',
};

// ============================================
// COLOR & GRADIENT CONFIGURATION
// ============================================
export const COLOR_CONFIG = {
    DIVIDER_COLOR: '#FF3300',
    DARK_BG: '#09090b',
    LIGHT_BG: '#fafafa',
    NOISE_OPACITY: 0.025,
    GRADIENT_VALLEY: 'radial-gradient(ellipse 60% 50% at 50% 0%, rgba(255, 100, 0, 0.2) 0%, rgba(255, 60, 0, 0.05) 40%, transparent 70%)',
    GRADIENT_PEAK: 'radial-gradient(ellipse 60% 50% at 50% 100%, rgba(255, 100, 0, 0.2) 0%, rgba(255, 60, 0, 0.05) 40%, transparent 70%)',
};

// ============================================
// ACCESSIBILITY CONFIGURATION
// ============================================
export const A11Y_CONFIG = {
    INTERSECTION_THRESHOLD: 0.08,
    INTERSECTION_THRESHOLD_REVEAL: 0.06,
    INTERSECTION_THRESHOLD_CIRCLE: 0.2,
    INTERSECTION_THRESHOLD_BARS: 0.2,
    INTERSECTION_THRESHOLD_COUNTER: 0.3,
};

// ============================================
// ANIMATION DELAY & DURATION CONSTANTS
// ============================================
export const ANIMATION_DELAYS = {
    WORD_STAGGER: 0.065,      // Delay between words in split reveal
    BUTTON_TIMEOUT_SHORT: 50,   // Short delay for animation reset
    TYPING_ANIMATION: 35,       // Delay between each character
    RIPPLE_TIMEOUT: 800,        // Ripple animation duration
    REVEAL_STAGGER_UNIT: 1.4,   // Base unit for reveal animations
};

// ============================================
// EASING FUNCTIONS (as strings for CSS)
// ============================================
export const EASING = {
    EASE_OUT_CUBIC: 'cubic-bezier(0.16,1,0.3,1)',
    EASE_OUT_SPRING: 'cubic-bezier(0.22, 1, 0.36, 1)',
    EASE_OUT_BOUNCE: 'cubic-bezier(0.34, 1.56, 0.64, 1)',
    EASE_CIRCLE_OUT: 'cubic-bezier(0.04, 0.88, 0.24, 0.94)',
};

// ============================================
// VIEWPORT DEFAULTS
// ============================================
export const VIEWPORT_DEFAULTS = {
    WIDTH: 1200,
    HEIGHT: 800,
};

// ============================================
// SVG & PATH CONFIGURATION
// ============================================
export const SVG_PATHS = {
    VALLEY_MAIN: 'M0,0 Q720,100 1440,0',
    VALLEY_FILL: 'M0,0 Q720,100 1440,0 Z',
    PEAK_MAIN: 'M0,100 Q720,0 1440,100',
    PEAK_FILL: 'M0,100 Q720,0 1440,100 Z',
};

// ============================================
// REVEAL ANIMATION DISTANCES (in pixels)
// ============================================
export const REVEAL_DISTANCES = {
    LEFT: 50,
    RIGHT: 50,
    BOTTOM: 50,
    SCALE_MIN: 0.9,
    VERTICAL_OFFSET: 115,  // % offset for split reveals
};

// ============================================
// SMOOTH SCROLL CONFIGURATION
// ============================================
export const SMOOTH_SCROLL_CONFIG = {
    SMALL_DELTA_THRESHOLD: 0.5,
    LERP_FACTOR: 0.068,
    PROXIMITY_THRESHOLD: 0.5,
    KEY_SCROLL_ARROW: 110,
    KEY_PAGE_MULTIPLIER: 0.82,
    TOUCH_SCROLL_MULTIPLIER: 2.2,
    TOUCH_VELOCITY_BOOST: 400,
};

// ============================================
// CURSOR VISUAL CONFIGURATION
// ============================================
export const CURSOR_VISUAL = {
    OUTER_BORDER_WIDTH: 1,
    OUTER_BORDER_COLOR_OPACITY: 0.6,
    FIXED_Z_INDEX: 99999999,
    POSITION_SMOOTHING: 0.11,
    SCALE_SMOOTHING: 0.12,
};

// ============================================
// BAR ANIMATION CONFIGURATION
// ============================================
export const BAR_ANIMATION = {
    BORDER_RADIUS_TOP_ONLY: '6px 6px 0 0',
    TRANSFORM_ORIGIN: 'bottom',
    ANIMATION_DURATION: 0.8,
    ANIMATION_EASING: 'cubic-bezier(0.34, 1.56, 0.64, 1)',
    ANIMATION_STEP_DELAY: 0.05,
    HOVER_BRIGHTNESS: 1.5,
    HOVER_GLOW_SIZE: 16,
    MIN_OPACITY: 0.05,
    MAX_OPACITY: 0.7,
};

// ============================================
// CIRCLE ANIMATION CONFIGURATION
// ============================================
export const CIRCLE_ANIMATION = {
    STROKE_LINECAP: 'round',
    ANIMATION_DURATION: 1.5,
    ANIMATION_EASING: 'cubic-bezier(0.22, 1, 0.36, 1)',
    HOVER_SHADOW_SIZE: 8,
    DEFAULT_SHADOW_SIZE: 4,
    SHADOW_OPACITY: 0.4,
};

// ============================================
// GENERATE SIMULATOR CONFIGURATION
// ============================================
export const GENERATE_SIMULATOR_CONFIG = {
    FULL_TEXT: '"I need a website for my coffee shop..."',
    TYPING_DELAY: 35,
    TYPING_INTERVAL: 400,
    STEP_DELAYS: [400, 400, 400, 400],
    COMPLETION_TIME: 9,
    AUTO_LOOP_INTERVAL: 3500,
    PROGRESS_STEPS: 4,
};

// ============================================
// CUSTOMIZE SIMULATOR CONFIGURATION
// ============================================
export const CUSTOMIZE_SIMULATOR_CONFIG = {
    CYCLE_INTERVAL: 1400,
    AUTO_CYCLE_COUNT: 12,
    DEFAULT_TEXT: 'Make It Yours',
    DEFAULT_THEME: '#333333',
    DEFAULT_LAYOUT: 'center',
    DEFAULT_FONT_SIZE: 22,
    DEFAULT_ICON_RADIUS: 10,
    DEFAULT_BG_STYLE: 'solid',
    BUTTON_TEXT: 'Get Started',
};

// ============================================
// LAUNCH SIMULATOR CONFIGURATION
// ============================================
export const LAUNCH_SIMULATOR_CONFIG = {
    SEQUENCE_DELAYS: [800, 800, 800, 800],
    COMPLETION_DELAY: 3500,
    TOTAL_STEPS: 5,
};

// ============================================
// TRANSFORM & MOTION
// ============================================
export const MOTION = {
    SCALE_HOVER: 1.05,
    SCALE_SLIGHT: 1.1,
    SCALE_INTERACTIVE: 1.2,
    TRANSLATE_SMALL: 2,
    TRANSLATE_MEDIUM: 4,
    TRANSLATE_LARGE: 6,
};

// ============================================
// FEATURES DATA
// ============================================
export const FEATURES = [
    { tabLabel: 'Generate', tag: 'DESCRIBE YOUR BUSINESS', title: 'Generate', desc: 'Tell us what you do in a single sentence. Aakaario handles the rest—creating your website layout, writing the text, and even setting up your customer database.' },
    { tabLabel: 'Customize', tag: 'EASY TO EDIT', title: 'Customize', desc: 'No coding needed. Just click on anything you want to change. Easily swap images, edit text, or add new sections to match your exact brand.' },
    { tabLabel: 'Launch', tag: 'GO LIVE INSTANTLY', title: 'Launch', desc: 'Stop worrying about hosting servers or buying complicated domains. Click one button, and your website is live and secure for the world to see.' },
];

// ============================================
// CAPABILITIES DATA
// ============================================
export const CAPABILITIES = [
    { icon: 'Lightning', title: 'All-In-One Platform', desc: 'You don\'t need a separate website builder, form tool, and database. Aakaario combines them all to save you money.' },
    { icon: 'Database', title: 'Ready-To-Use Database', desc: 'Easily collect emails, save customer requests, or track inventory. A secure database is automatically created for your business.' },
    { icon: 'Palette', title: 'Custom Branding', desc: 'Tell us the look you want. Our system automatically picks the perfect fonts, colors, and layout for your brand.' },
    { icon: 'Chart', title: 'Free Analytics', desc: 'See exactly how many people are visiting your website without paying for confusing third-party tracking tools.' },
    { icon: 'Search', title: 'Fast & SEO Friendly', desc: 'Your website is built to load instantly on phones and computers, helping you rank higher on Google search results.' },
    { icon: 'Rocket', title: 'You Own Your Data', desc: 'Unlike other platforms, you can export your entire website and customer data at any time. You are never locked in.' },
];

// ============================================
// STATS DATA
// ============================================
export const STATS = [
    { value: '10', suffix: '+', label: 'Tools Replaced' },
    { value: '0', suffix: '', label: 'Setup Required' },
    { value: '100', suffix: '%', label: 'Mobile Optimized' },
    { value: '24', suffix: '/7', label: 'Secure Hosting' },
];

// ============================================
// MARQUEE ITEMS
// ============================================
export const MARQUEE_ITEMS = ['Save Time', 'Stop Overpaying', 'Everything In One Place', 'No Coding Needed', 'Grow Your Business', 'Fast Hosting Included', 'Simple Setup'];
export const MARQUEE_ITEMS_2 = ['Websites', 'Online Stores', 'Portfolios', 'Landing Pages', 'Customer Forms', 'Analytics', 'Custom Domains', 'SEO Ready'];

// ============================================
// FAQ DATA
// ============================================
export const FAQ_DATA = [
    { q: 'How does Aakaar work?', a: 'Simply describe your business in one sentence, and our AI creates a complete website with layout, content, and database. No coding required.' },
    { q: 'Can I customize the design?', a: 'Absolutely! Click on any element to edit text, swap images, or change colors. Everything is editable in real-time.' },
    { q: 'What about hosting and domains?', a: 'We handle everything. Your site is hosted securely and you can connect custom domains instantly.' },
    { q: 'Is my data safe?', a: 'Yes, you own all your data. Export your website and customer information anytime. We never lock you in.' },
    { q: 'How much does it cost?', a: 'Pricing starts at $29/month with no setup fees. Includes hosting, analytics, and unlimited edits.' },
];



