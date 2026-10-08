// Real-world legacy element arrays the engine must round-trip exactly.

export const appPlan = {
  name: 'Fleet Desk',
  type: 'WEB_APP',
  design: { theme: 'dark' },
  overview: { description: 'Track every vehicle — in one place', objective: 'Cut idle time by a third.' },
  dev: { entities: [{ name: 'Vehicles', fields: ['id', 'plate', 'driver', 'status', 'ownerId'] }] },
  pages: [
    { name: 'Dashboard', path: '/', sections: ['KPIs', 'Map'] },
    { name: 'Vehicles', path: '/vehicles', sections: [] },
    { name: 'Settings', path: '/settings', sections: [] },
    { name: 'Reports', path: '/reports', sections: [] },
  ],
};

export const sitePlan = {
  ...appPlan,
  name: 'Bloom Café',
  type: 'CONTENT_SITE',
  design: { theme: 'light' },
  pages: [
    { name: 'Home', path: '/', sections: ['Menu', 'Story', 'Visit'] },
    { name: 'Menu', path: '/menu', sections: [] },
  ],
};

// Same expansion addLibraryComponent() performs when inserting a library item.
export function libraryElements(item, ox = 96, oy = -48, t = 1700000000000) {
  const mainId = `${item.type}-${t}`;
  return [
    { id: mainId, type: item.type, x: ox, y: oy, width: item.width, height: item.height, content: item.content || '', style: item.style, locked: false, fromLibrary: item.name },
    ...(item.elements || []).map((el, i) => ({ ...el, id: `${el.type}-${t}-${i}`, parentId: mainId, x: ox + el.x, y: oy + el.y, locked: false })),
  ];
}

// The editor's fallback design for a bare prompt (useProjectCanvas), after centerDesign().
export const fallbackElements = [
  { id: 'container-1', type: 'container', x: -450, y: -300, width: 900, height: 600, content: '', style: 'bg-slate-900 overflow-hidden', locked: true },
  { id: 'logo-1', type: 'logo', parentId: 'container-1', x: -410, y: -270, width: 120, height: 40, content: 'AI.Design', style: 'text-white', locked: false },
  { id: 'headline-1', type: 'text', parentId: 'container-1', x: -400, y: -150, width: 800, height: 300, content: 'A todo app', style: 'text-4xl text-white', locked: false },
  { id: 'btn-1', type: 'button', parentId: 'container-1', x: -100, y: 230, width: 200, height: 60, content: 'Get Started', style: 'bg-blue-600', locked: false },
];

export const editedElements = [
  {
    id: 'card', type: 'container', x: 10.25, y: -3.5, width: 320, height: 200, content: '', style: 'bg-gray-900', locked: false,
    effects: { opacity: 80, shadow: { enabled: true, x: 0, y: 8, blur: 24, spread: 0, color: 'rgba(0,0,0,0.5)' }, texture: 'grain', blendMode: 'screen', blur: 0 },
    animation: { preset: 'fadeIn', trigger: 'load', duration: 0.6 },
    customGradient: { background: 'linear-gradient(90deg,#2563eb,#0891b2)', borderRadius: '12px' },
  },
  { id: 'title', type: 'text', parentId: 'card', x: 30.75, y: 20.125, width: 200, height: 30, content: 'Hello {world} <b>', style: 'text-white', locked: false, groupId: 'group-1' },
  { id: 'cta', type: 'button', parentId: 'card', x: 30, y: 140, width: 120, height: 40, content: 'Go', style: 'bg-white', locked: true, groupId: 'group-1' },
  { id: 'free', type: 'input', x: 400, y: 400, width: 200, height: 50, content: 'Email', style: '', locked: false, effects: { shadow: { enabled: false } } },
];
