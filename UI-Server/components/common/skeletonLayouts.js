// Which skeleton layout each page uses — shared by NavSkeleton (page switches)
// and BootSkeleton's pre-paint script (reloads), so both draw the same shape.
// First match wins; anything else gets 'generic'. 'none' = no skeleton at all
// (sign-in / sign-up paint their own room straight away).

export const ROUTE_LAYOUTS = [
  ['^/prompt-entry', 'build'],
  ['^/templates', 'templates'],
  ['^/gallery', 'gallery'],
  ['^/deployer', 'deployer'],
  ['^/maintenance', 'maintenance'],
  ['^/settings', 'settings'],
  ['^/(code|deployments)', 'ide'],
  ['^/editor', 'editor'],
  ['^/(login|signup|forgot-password|change-password|auth)', 'none'],
  ['^/workspace/(crm|orion-plan|verify)', 'none'], // ORION draws its own splash
  ['^/backend-generate', 'split'],
  ['^/admin', 'admin'],
  ['^/home-next', 'none'], // the light home page: its text shows straight away, no dark loader over it
  ['^/pricing', 'none'], // light too, and it draws its own loading state
  ['^/?$', 'landing'],
];

export const LAYOUT_NAMES = ['build', 'templates', 'gallery', 'deployer', 'maintenance', 'settings', 'ide', 'editor', 'split', 'admin', 'landing', 'generic'];

export function layoutFor(path) {
  const hit = ROUTE_LAYOUTS.find(([re]) => new RegExp(re).test(path || '/'));
  return hit ? hit[1] : 'generic';
}

// CanvasIO is the only light page.
export const toneFor = (layout) => (layout === 'editor' ? 'light' : 'dark');
