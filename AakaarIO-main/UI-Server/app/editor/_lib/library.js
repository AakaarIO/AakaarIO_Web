// --- Library Component Templates ---
export const LIBRARY_COMPONENTS = [
  {
    name: 'Glass Navbar',
    type: 'container',
    width: 900,
    height: 70,
    style: 'backdrop-blur-xl bg-white/5 border-b border-white/10 flex items-center px-10 justify-between',
    elements: [
      { id: 'lib-logo', type: 'logo', content: 'AI.Studio', x: 40, y: 20, width: 120, height: 30, style: 'text-white' },
      { id: 'lib-btn', type: 'button', content: 'Join Waitlist', x: 740, y: 15, width: 120, height: 40, style: 'bg-blue-600 text-white rounded-full text-xs font-bold' }
    ]
  },
  {
    name: 'Feature Card',
    type: 'container',
    width: 350,
    height: 300,
    style: 'bg-gray-900 border border-white/5 rounded-3xl p-8 shadow-2xl overflow-hidden group',
    elements: [
      { id: 'lib-icon', type: 'container', x: 30, y: 30, width: 50, height: 50, style: 'bg-blue-500/20 rounded-2xl flex items-center justify-center border border-blue-500/30' },
      { id: 'lib-title', type: 'text', content: 'AI-Powered Workflow', x: 30, y: 100, width: 290, height: 40, style: 'text-xl font-bold text-white' },
      { id: 'lib-desc', type: 'text', content: 'Automate your design process with our intelligent canvas tools.', x: 30, y: 150, width: 290, height: 60, style: 'text-sm text-gray-400' },
      { id: 'lib-cta', type: 'button', content: 'Learn More', x: 30, y: 230, width: 100, height: 36, style: 'text-blue-400 font-semibold' }
    ]
  },
  {
    name: 'Login Form',
    type: 'container',
    width: 400,
    height: 480,
    style: 'bg-black/40 backdrop-blur-2xl border border-white/10 rounded-[32px] p-10 flex flex-col items-center',
    elements: [
      { id: 'lib-lgn-tit', type: 'text', content: 'Welcome Back', x: 50, y: 50, width: 300, height: 40, style: 'text-3xl font-bold text-center text-white' },
      { id: 'lib-lgn-sub', type: 'text', content: 'Enter your details to sign in', x: 50, y: 100, width: 300, height: 20, style: 'text-sm text-gray-500 text-center' },
      { id: 'lib-lgn-inp1', type: 'input', content: 'Email address', x: 50, y: 160, width: 300, height: 55, style: 'bg-white/5 border border-white/10 rounded-xl px-4 text-white' },
      { id: 'lib-lgn-inp2', type: 'input', content: '••••••••', x: 50, y: 230, width: 300, height: 55, style: 'bg-white/5 border border-white/10 rounded-xl px-4 text-white' },
      { id: 'lib-lgn-btn', type: 'button', content: 'Sign In', x: 50, y: 320, width: 300, height: 55, style: 'bg-white text-black rounded-xl font-bold text-base shadow-[0_0_40px_rgba(255,255,255,0.2)]' }
    ]
  },
  {
    name: 'Dark Footer',
    type: 'container',
    width: 900,
    height: 120,
    style: 'bg-gray-950 border-t border-white/5 flex items-center justify-between px-10',
    elements: [
      { id: 'lib-ftr-cp', type: 'text', content: '© 2026 AI Studio Inc.', x: 40, y: 50, width: 200, height: 20, style: 'text-xs text-gray-600' },
      { id: 'lib-ftr-lk', type: 'text', content: 'Privacy Policy · Terms of Service', x: 600, y: 50, width: 260, height: 20, style: 'text-xs text-gray-600 text-right' }
    ]
  },
  {
    name: 'Hero Section',
    type: 'container',
    width: 900,
    height: 500,
    style: 'bg-slate-950 flex flex-col items-center justify-center text-center px-20',
    elements: [
      { id: 'lib-hero-tag', type: 'text', content: 'REIMAGINE CREATIVITY', x: 300, y: 80, width: 300, height: 24, style: 'text-blue-500 font-bold tracking-[0.2em] text-[10px]' },
      { id: 'lib-hero-tit', type: 'text', content: 'Design at the speed of thought.', x: 100, y: 120, width: 700, height: 120, style: 'text-6xl font-black text-white leading-tight' },
      { id: 'lib-hero-sub', type: 'text', content: 'The first AI-native canvas for modern product teams. Build, iterate, and deploy in seconds.', x: 200, y: 260, width: 500, height: 60, style: 'text-lg text-gray-400' },
      { id: 'lib-hero-btn1', type: 'button', content: 'Start Creating Free', x: 280, y: 360, width: 180, height: 50, style: 'bg-blue-600 text-white rounded-xl font-bold' },
      { id: 'lib-hero-btn2', type: 'button', content: 'Watch Demo', x: 480, y: 360, width: 140, height: 50, style: 'bg-white/10 text-white border border-white/10 rounded-xl font-bold' }
    ]
  },
  {
    name: 'Pricing Card',
    type: 'container',
    width: 350,
    height: 550,
    style: 'bg-gray-900 border border-blue-500/30 rounded-[40px] p-10 relative overflow-hidden',
    elements: [
      { id: 'lib-prc-bad', type: 'container', x: 230, y: 30, width: 90, height: 24, style: 'bg-blue-500 rounded-full flex items-center justify-center text-[10px] font-bold text-white' },
      { id: 'lib-prc-tit', type: 'text', content: 'Pro Plan', x: 40, y: 80, width: 200, height: 30, style: 'text-2xl font-bold text-white' },
      { id: 'lib-prc-val', type: 'text', content: '$49', x: 40, y: 130, width: 100, height: 60, style: 'text-5xl font-black text-white' },
      { id: 'lib-prc-per', type: 'text', content: '/month', x: 140, y: 160, width: 80, height: 20, style: 'text-gray-500 text-sm' },
      { id: 'lib-prc-dsc', type: 'text', content: 'Perfect for power users and small teams.', x: 40, y: 210, width: 270, height: 40, style: 'text-sm text-gray-400' },
      { id: 'lib-prc-f1', type: 'text', content: '✓ Unlimited Projects', x: 40, y: 280, width: 270, height: 24, style: 'text-sm text-gray-300' },
      { id: 'lib-prc-f2', type: 'text', content: '✓ Advanced AI Models', x: 40, y: 310, width: 270, height: 24, style: 'text-sm text-gray-300' },
      { id: 'lib-prc-f3', type: 'text', content: '✓ Custom Exports', x: 40, y: 340, width: 270, height: 24, style: 'text-sm text-gray-300' },
      { id: 'lib-prc-f4', type: 'text', content: '✓ Priority Support', x: 40, y: 370, width: 270, height: 24, style: 'text-sm text-gray-300' },
      { id: 'lib-prc-btn', type: 'button', content: 'Get Started Now', x: 40, y: 440, width: 270, height: 55, style: 'bg-blue-600 text-white rounded-2xl font-bold shadow-lg shadow-blue-500/20' }
    ]
  }
];
