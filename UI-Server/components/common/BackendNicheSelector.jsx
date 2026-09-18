'use client';

// components/common/BackendNicheSelector.jsx
// 5-niche dropdown for backend type selection

const BACKEND_NICHES = [
  { id: 'REST CRUD API',      desc: 'Express CRUD with Prisma ORM' },
  { id: 'Auth System',        desc: 'JWT auth with register/login' },
  { id: 'Task Manager API',   desc: 'Projects, tasks, team members' },
  { id: 'E-commerce Backend', desc: 'Products, orders, cart' },
  { id: 'Blog / CMS API',     desc: 'Posts, tags, authors' },
];

export { BACKEND_NICHES };

export default function BackendNicheSelector({ value, onChange }) {
  return (
    <div className="space-y-2">
      <label className="text-xs font-bold text-gray-400 uppercase tracking-wider">
        Backend Type
      </label>
      <div className="space-y-2">
        {BACKEND_NICHES.map((niche) => (
          <button
            key={niche.id}
            onClick={() => onChange(niche.id)}
            className={`w-full text-left px-4 py-3 rounded-xl border transition-all ${
              value === niche.id
                ? 'bg-blue-600/20 border-blue-500 text-white'
                : 'bg-gray-900 border-gray-700 text-gray-400 hover:border-gray-500 hover:text-white'
            }`}
          >
            <div className="text-sm font-semibold">{niche.id}</div>
            <div className="text-xs text-gray-500 mt-0.5">{niche.desc}</div>
          </button>
        ))}
      </div>
    </div>
  );
}

