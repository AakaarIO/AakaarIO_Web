# iOS & Apple-inspired UI — original AakaarIO components. Inspired by general
# iOS conventions (large titles, grouped lists, tab bars, sheets) described in
# Apple's public Human Interface Guidelines; no Apple assets, fonts or icons are
# used and nothing implies affiliation with Apple.

SOURCES = {
"ios-settings": r'''import { useState } from 'react';

export default function SettingsScreen() {
  const [wifi, setWifi] = useState(true);
  const [focus, setFocus] = useState(false);
  const Row = ({ icon, color, label, value, toggle, on, onChange }) => (
    <div className="flex items-center gap-3 px-4 py-2.5 bg-white">
      <span className={`grid h-7 w-7 place-items-center rounded-md text-sm text-white ${color}`}>{icon}</span>
      <span className="flex-1 text-[15px] text-gray-900">{label}</span>
      {toggle ? (
        <button type="button" role="switch" aria-checked={on} aria-label={label} onClick={() => onChange(!on)}
          className={`relative h-[31px] w-[51px] rounded-full transition-colors ${on ? 'bg-green-500' : 'bg-gray-300'}`}>
          <span className={`absolute top-0.5 h-[27px] w-[27px] rounded-full bg-white shadow transition-all ${on ? 'left-[22px]' : 'left-0.5'}`} />
        </button>
      ) : (
        <span className="text-[15px] text-gray-400">{value} ›</span>
      )}
    </div>
  );
  return (
    <div className="min-h-full bg-gray-100 px-4 pb-8 pt-10 font-sans">
      <h1 className="mb-4 text-[34px] font-bold tracking-tight text-gray-900">Settings</h1>
      <div className="mb-6 flex items-center gap-3 rounded-xl bg-white p-3">
        <div className="h-14 w-14 rounded-full bg-gradient-to-br from-orange-400 to-pink-500" />
        <div><p className="text-lg font-semibold text-gray-900">Alex Morgan</p><p className="text-sm text-gray-500">Account, cloud & sign-in</p></div>
      </div>
      <div className="mb-6 divide-y divide-gray-100 overflow-hidden rounded-xl">
        <Row icon="✈" color="bg-orange-500" label="Airplane Mode" toggle on={false} onChange={() => {}} />
        <Row icon="⌁" color="bg-blue-500" label="Wi-Fi" toggle on={wifi} onChange={setWifi} />
        <Row icon="◉" color="bg-blue-600" label="Bluetooth" value="On" />
      </div>
      <div className="divide-y divide-gray-100 overflow-hidden rounded-xl">
        <Row icon="☾" color="bg-indigo-500" label="Focus" toggle on={focus} onChange={setFocus} />
        <Row icon="◐" color="bg-gray-500" label="Display & Brightness" value="" />
        <Row icon="♪" color="bg-rose-500" label="Sounds" value="" />
      </div>
    </div>
  );
}
''',
"ios-tab-bar": r'''import { useState } from 'react';

const TABS = [
  { id: 'home', label: 'Home', icon: 'M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z' },
  { id: 'search', label: 'Search', icon: 'M11 4a7 7 0 1 1 0 14 7 7 0 0 1 0-14zm9 16-4.3-4.3' },
  { id: 'library', label: 'Library', icon: 'M4 5h4v14H4zM10 5h4v14h-4zM16 6l3.5-1 3 13-3.5 1z' },
  { id: 'profile', label: 'Profile', icon: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zm-8 8a8 8 0 0 1 16 0' },
];

export default function TabBar() {
  const [active, setActive] = useState('home');
  return (
    <div className="flex min-h-full flex-col bg-gray-50">
      <div className="flex-1 p-6">
        <h1 className="text-[34px] font-bold tracking-tight text-gray-900">{TABS.find((t) => t.id === active).label}</h1>
        <p className="mt-2 text-gray-500">Tap a tab — the bar keeps your place in each section.</p>
      </div>
      <nav className="sticky bottom-0 grid grid-cols-4 border-t border-gray-200 bg-white/80 pb-5 pt-1.5 backdrop-blur-xl" aria-label="Tabs">
        {TABS.map((t) => (
          <button key={t.id} type="button" onClick={() => setActive(t.id)} aria-current={active === t.id ? 'page' : undefined}
            className={`flex flex-col items-center gap-0.5 text-[10px] font-medium ${active === t.id ? 'text-blue-600' : 'text-gray-400'}`}>
            <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={t.icon} /></svg>
            {t.label}
          </button>
        ))}
      </nav>
    </div>
  );
}
''',
"ios-large-title-nav": r'''export default function LargeTitleList() {
  const items = ['Inbox', 'Drafts', 'Sent', 'Archive', 'Junk', 'Trash'];
  return (
    <div className="min-h-full bg-white">
      <header className="sticky top-0 flex items-center justify-between bg-white/80 px-4 py-2 backdrop-blur-xl">
        <button type="button" className="text-[17px] text-blue-600">‹ Accounts</button>
        <button type="button" className="text-[17px] font-semibold text-blue-600">Edit</button>
      </header>
      <h1 className="px-4 pb-2 text-[34px] font-bold tracking-tight text-gray-900">Mailboxes</h1>
      <div className="px-4 pb-3">
        <label className="flex items-center gap-2 rounded-xl bg-gray-100 px-3 py-2 text-gray-400">
          <span aria-hidden="true">⌕</span><input className="w-full bg-transparent text-[17px] text-gray-900 outline-none placeholder:text-gray-400" placeholder="Search" />
        </label>
      </div>
      <ul className="divide-y divide-gray-100 border-y border-gray-100">
        {items.map((m, i) => (
          <li key={m} className="flex items-center justify-between px-4 py-3 text-[17px] text-gray-900">
            <span>{m}</span><span className="text-gray-400">{[12, 3, 0, 0, 4, 0][i] || ''} ›</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
''',
"ios-dynamic-island": r'''import { useState } from 'react';

export default function IslandConcept() {
  const [open, setOpen] = useState(false);
  return (
    <div className="grid min-h-full place-items-start justify-center bg-gradient-to-b from-slate-800 to-slate-950 pt-6">
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open}
        className={`flex items-center overflow-hidden rounded-[28px] bg-black text-white shadow-2xl transition-all duration-500 ${open ? 'h-28 w-80 gap-4 px-5' : 'h-9 w-32 justify-between px-3'}`}>
        {open ? (
          <>
            <div className="h-14 w-14 flex-none rounded-xl bg-gradient-to-br from-orange-400 to-rose-500" />
            <div className="flex-1 text-left">
              <p className="text-sm font-semibold">Ride arriving</p>
              <p className="text-xs text-gray-400">Grey sedan · 2 min away</p>
              <div className="mt-2 h-1.5 rounded-full bg-white/20"><div className="h-full w-2/3 rounded-full bg-green-400" /></div>
            </div>
          </>
        ) : (
          <>
            <span className="h-3 w-3 rounded-full bg-green-400" /><span className="text-xs">2 min</span>
          </>
        )}
      </button>
      <p className="mt-6 max-w-xs text-center text-sm text-slate-400">A live-activity pill concept — tap it to expand. Original design, not an Apple component.</p>
    </div>
  );
}
''',
"ios-onboarding": r'''import { useState } from 'react';

const STEPS = [
  { title: 'Plan your week', body: 'Everything you need to do, in one calm list.', color: 'from-sky-400 to-indigo-500' },
  { title: 'Stay on track', body: 'Gentle reminders at the right moment.', color: 'from-emerald-400 to-teal-500' },
  { title: 'See your progress', body: 'Small wins add up — watch them grow.', color: 'from-orange-400 to-pink-500' },
];

export default function Onboarding() {
  const [i, setI] = useState(0);
  const s = STEPS[i];
  return (
    <div className="flex min-h-full flex-col items-center justify-between bg-white px-6 py-10 text-center">
      <div className={`mt-6 h-48 w-48 rounded-[40px] bg-gradient-to-br ${s.color} shadow-xl transition-all`} />
      <div>
        <h1 className="text-[28px] font-bold tracking-tight text-gray-900">{s.title}</h1>
        <p className="mt-2 text-[17px] text-gray-500">{s.body}</p>
      </div>
      <div className="w-full">
        <div className="mb-6 flex justify-center gap-2" aria-hidden="true">
          {STEPS.map((_, n) => <span key={n} className={`h-2 rounded-full transition-all ${n === i ? 'w-6 bg-gray-900' : 'w-2 bg-gray-300'}`} />)}
        </div>
        <button type="button" onClick={() => setI((i + 1) % STEPS.length)} className="w-full rounded-2xl bg-blue-600 py-4 text-[17px] font-semibold text-white">
          {i === STEPS.length - 1 ? 'Get Started' : 'Continue'}
        </button>
      </div>
    </div>
  );
}
''',
"ios-sign-in": r'''import { useState } from 'react';

export default function SignIn() {
  const [email, setEmail] = useState('');
  const valid = /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email);
  return (
    <div className="flex min-h-full flex-col bg-gray-100 px-5 pt-14">
      <div className="mx-auto mb-6 h-16 w-16 rounded-2xl bg-gradient-to-br from-gray-800 to-black" />
      <h1 className="text-center text-[28px] font-bold tracking-tight text-gray-900">Sign in</h1>
      <p className="mb-8 mt-1 text-center text-gray-500">Use your email to continue.</p>
      <div className="overflow-hidden rounded-xl bg-white">
        <label className="block border-b border-gray-100 px-4 py-3">
          <span className="block text-xs text-gray-500">Email</span>
          <input value={email} onChange={(e) => setEmail(e.target.value)} type="email" className="w-full text-[17px] outline-none" placeholder="name@example.com" />
        </label>
        <label className="block px-4 py-3">
          <span className="block text-xs text-gray-500">Password</span>
          <input type="password" className="w-full text-[17px] outline-none" placeholder="Required" />
        </label>
      </div>
      {email && !valid && <p className="mt-2 px-1 text-sm text-red-600" role="alert">Enter a valid email address.</p>}
      <button type="button" disabled={!valid} className="mt-6 rounded-2xl bg-blue-600 py-4 text-[17px] font-semibold text-white disabled:opacity-40">Continue</button>
      <button type="button" className="mt-3 rounded-2xl bg-black py-4 text-[17px] font-semibold text-white">Continue with a passkey</button>
    </div>
  );
}
''',
"ios-profile": r'''export default function Profile() {
  const rows = [['Personal information', '›'], ['Payment methods', '2 ›'], ['Notifications', 'On ›'], ['Privacy', '›']];
  return (
    <div className="min-h-full bg-gray-100 pb-10">
      <div className="flex flex-col items-center bg-white px-6 pb-6 pt-12">
        <div className="h-24 w-24 rounded-full bg-gradient-to-br from-amber-300 to-orange-500 ring-4 ring-white shadow" />
        <h1 className="mt-3 text-2xl font-bold text-gray-900">Priya Shah</h1>
        <p className="text-gray-500">priya@example.com</p>
        <div className="mt-4 grid w-full grid-cols-3 gap-2 text-center">
          {[['28', 'Orders'], ['4', 'Saved'], ['2', 'Reviews']].map(([n, l]) => (
            <div key={l} className="rounded-xl bg-gray-100 py-2"><p className="text-lg font-semibold text-gray-900">{n}</p><p className="text-xs text-gray-500">{l}</p></div>
          ))}
        </div>
      </div>
      <ul className="mx-4 mt-6 divide-y divide-gray-100 overflow-hidden rounded-xl bg-white">
        {rows.map(([l, v]) => <li key={l} className="flex justify-between px-4 py-3 text-[17px]"><span className="text-gray-900">{l}</span><span className="text-gray-400">{v}</span></li>)}
      </ul>
      <button type="button" className="mx-4 mt-6 w-[calc(100%-2rem)] rounded-xl bg-white py-3 text-[17px] text-red-600">Sign Out</button>
    </div>
  );
}
''',
"ios-finance": r'''export default function FinanceHome() {
  const tx = [['Coffee House', 'Food & drink', -4.6], ['Salary', 'Income', 3200], ['Metro card', 'Transport', -25], ['Bookshop', 'Shopping', -18.9]];
  return (
    <div className="min-h-full bg-black px-4 pb-10 pt-10 text-white">
      <p className="text-sm text-gray-400">Total balance</p>
      <h1 className="text-[40px] font-bold tracking-tight">$12,480.32</h1>
      <div className="mt-5 rounded-3xl bg-gradient-to-br from-indigo-500 via-purple-500 to-pink-500 p-5 shadow-2xl">
        <div className="flex justify-between text-sm text-white/80"><span>Everyday</span><span>•••• 4021</span></div>
        <p className="mt-8 text-2xl font-semibold">$3,214.10</p>
      </div>
      <h2 className="mb-2 mt-7 text-lg font-semibold">Recent</h2>
      <ul className="divide-y divide-white/10 rounded-2xl bg-white/5">
        {tx.map(([n, c, a]) => (
          <li key={n} className="flex items-center justify-between px-4 py-3">
            <div><p className="font-medium">{n}</p><p className="text-sm text-gray-400">{c}</p></div>
            <span className={a > 0 ? 'text-green-400' : 'text-white'}>{a > 0 ? '+' : '−'}${Math.abs(a).toFixed(2)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
''',
"ios-health-rings": r'''const RINGS = [
  { label: 'Move', value: 0.72, color: '#fa114f', r: 70 },
  { label: 'Exercise', value: 0.5, color: '#92e82a', r: 54 },
  { label: 'Stand', value: 0.9, color: '#1eeaef', r: 38 },
];

export default function ActivityRings() {
  return (
    <div className="flex min-h-full flex-col items-center bg-black px-6 pt-10 text-white">
      <h1 className="self-start text-[34px] font-bold">Activity</h1>
      <svg viewBox="0 0 160 160" className="my-6 h-56 w-56 -rotate-90" role="img" aria-label="Activity rings">
        {RINGS.map((g) => {
          const c = 2 * Math.PI * g.r;
          return (
            <g key={g.label}>
              <circle cx="80" cy="80" r={g.r} fill="none" stroke={g.color} strokeOpacity="0.2" strokeWidth="13" />
              <circle cx="80" cy="80" r={g.r} fill="none" stroke={g.color} strokeWidth="13" strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - g.value)} />
            </g>
          );
        })}
      </svg>
      <div className="grid w-full grid-cols-3 gap-3 text-center">
        {RINGS.map((g) => <div key={g.label}><p className="text-sm" style={{ color: g.color }}>{g.label}</p><p className="text-xl font-semibold">{Math.round(g.value * 100)}%</p></div>)}
      </div>
    </div>
  );
}
''',
"ios-weather": r'''export default function Weather() {
  const hours = [['Now', '☀', 24], ['14', '☀', 25], ['15', '⛅', 25], ['16', '⛅', 24], ['17', '☁', 22], ['18', '☁', 21]];
  const days = [['Today', 18, 26], ['Tue', 17, 24], ['Wed', 16, 22], ['Thu', 18, 27], ['Fri', 19, 28]];
  return (
    <div className="min-h-full bg-gradient-to-b from-sky-500 via-sky-600 to-indigo-800 px-5 pb-10 pt-12 text-white">
      <div className="text-center">
        <p className="text-3xl">Lisbon</p><p className="text-8xl font-thin">24°</p><p className="text-lg">Mostly sunny</p><p className="text-lg">H:26° L:18°</p>
      </div>
      <div className="mt-8 rounded-2xl bg-white/15 p-4 backdrop-blur">
        <p className="mb-3 border-b border-white/20 pb-2 text-sm text-white/80">Clear conditions expected until 17:00.</p>
        <div className="flex justify-between">{hours.map(([h, i, t]) => <div key={h} className="flex flex-col items-center gap-1 text-sm"><span>{h}</span><span className="text-xl">{i}</span><span>{t}°</span></div>)}</div>
      </div>
      <div className="mt-4 rounded-2xl bg-white/15 p-4 backdrop-blur">
        {days.map(([d, lo, hi]) => (
          <div key={d} className="flex items-center gap-3 py-1.5">
            <span className="w-14">{d}</span><span className="w-8 text-white/70">{lo}°</span>
            <span className="h-1 flex-1 rounded-full bg-gradient-to-r from-cyan-300 to-orange-300" /><span className="w-8 text-right">{hi}°</span>
          </div>
        ))}
      </div>
    </div>
  );
}
''',
"ios-music-player": r'''import { useState } from 'react';

export default function MusicPlayer() {
  const [playing, setPlaying] = useState(true);
  const [t, setT] = useState(42);
  return (
    <div className="flex min-h-full flex-col bg-gradient-to-b from-rose-900 to-black px-7 pb-10 pt-12 text-white">
      <div className={`mx-auto aspect-square w-full max-w-xs rounded-2xl bg-gradient-to-br from-orange-400 via-rose-500 to-purple-700 shadow-2xl transition-transform ${playing ? 'scale-100' : 'scale-90'}`} />
      <div className="mt-8"><h1 className="text-2xl font-bold">Midnight Drive</h1><p className="text-white/60">The Night Shifts</p></div>
      <input type="range" min="0" max="100" value={t} onChange={(e) => setT(+e.target.value)} aria-label="Position" className="mt-6 w-full accent-white" />
      <div className="flex justify-between text-xs text-white/50"><span>1:{String(t).padStart(2, '0')}</span><span>3:42</span></div>
      <div className="mt-6 flex items-center justify-center gap-10 text-4xl">
        <button type="button" aria-label="Previous">⏮</button>
        <button type="button" aria-label={playing ? 'Pause' : 'Play'} onClick={() => setPlaying(!playing)} className="text-5xl">{playing ? '⏸' : '▶'}</button>
        <button type="button" aria-label="Next">⏭</button>
      </div>
    </div>
  );
}
''',
"ios-action-sheet": r'''import { useState } from 'react';

export default function ActionSheet() {
  const [open, setOpen] = useState(true);
  return (
    <div className="relative min-h-full bg-gray-200 p-6">
      <button type="button" onClick={() => setOpen(true)} className="rounded-xl bg-white px-4 py-3 font-medium text-blue-600 shadow">Share photo…</button>
      {open && (
        <div className="absolute inset-0 flex items-end bg-black/30 p-2" onClick={() => setOpen(false)}>
          <div className="w-full space-y-2" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Share options">
            <div className="overflow-hidden rounded-2xl bg-white/90 backdrop-blur-xl">
              <p className="border-b border-gray-200 py-3 text-center text-[13px] text-gray-500">Share this photo with</p>
              {['Messages', 'Mail', 'Copy Link', 'Save to Files'].map((a) => (
                <button key={a} type="button" onClick={() => setOpen(false)} className="block w-full border-b border-gray-200 py-3.5 text-[20px] text-blue-600 last:border-0">{a}</button>
              ))}
            </div>
            <button type="button" onClick={() => setOpen(false)} className="w-full rounded-2xl bg-white py-3.5 text-[20px] font-semibold text-blue-600">Cancel</button>
          </div>
        </div>
      )}
    </div>
  );
}
''',
"ios-device-frame": r'''export default function PhoneMockup({ children }) {
  return (
    <div className="grid min-h-full place-items-center bg-gradient-to-br from-zinc-200 to-zinc-400 p-6">
      <div className="relative h-[560px] w-[280px] rounded-[48px] border-[10px] border-zinc-900 bg-zinc-900 shadow-2xl">
        <div className="absolute left-1/2 top-2 z-10 h-6 w-24 -translate-x-1/2 rounded-full bg-black" />
        <div className="h-full w-full overflow-hidden rounded-[38px] bg-white">
          {children || (
            <div className="flex h-full flex-col items-center justify-center gap-3 bg-gradient-to-b from-orange-50 to-white p-6 text-center">
              <div className="h-16 w-16 rounded-2xl bg-gradient-to-br from-orange-400 to-orange-600" />
              <p className="text-xl font-bold text-gray-900">Your app here</p>
              <p className="text-sm text-gray-500">Pass any screen as children to present it in the frame.</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
''',
}
