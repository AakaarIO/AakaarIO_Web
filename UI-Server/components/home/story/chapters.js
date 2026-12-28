// The story, as data. Positions on the story are counted in chapters: 0 is the
// top of the hero, 1 the start of the first chapter, 2 the start of the second,
// and so on to the finale.
//
// view: where the camera rests.
//   at      the spot on the ground, [right, down] as seen on screen: the middle
//           of that chapter's island
//   wide    world units that must fit across the scene's part of the screen
//   tall    and down it
//   eyes    how far above the ground the camera looks
//   travel  the stretch of the story in which the camera gets there
//
// glow: the two colours of the sky behind that chapter's island (skyStates.js),
// chosen to set the island off, not to match it.

export const HERO = { view: { at: [0, 0], wide: 4.7, tall: 5.4, eyes: 0.75 } };

export const CHAPTERS = [
  {
    id: 'describe',
    title: 'Say what you want.',
    text: 'One sentence is enough to start.',
    view: { at: [-0.4, 11], wide: 4.5, tall: 5.4, eyes: 0.75, travel: [0, 1] },
    glow: ['sky', 'lilac'],
  },
  {
    id: 'plan',
    title: 'It gets a plan.',
    text: 'Features, users and data, laid out before anything is built.',
    view: { at: [0.3, 23], wide: 5.2, tall: 5.4, eyes: 0.75, travel: [1.7, 2.14] },
    glow: ['peach', 'butter'],
  },
  {
    id: 'design',
    title: 'It gets a look.',
    text: 'Change anything by clicking on it.',
    view: { at: [-0.3, 35], wide: 5.3, tall: 5.4, eyes: 0.85, travel: [2.72, 3.12] },
    glow: ['mint', 'sky'],
  },
  {
    id: 'build',
    title: 'It gets built.',
    text: 'Real code that you own and can export.',
    view: { at: [0.3, 47], wide: 5.6, tall: 5.6, eyes: 0.85, travel: [3.72, 4.12] },
    glow: ['lilac', 'pink'],
  },
  {
    id: 'launch',
    title: 'It goes live.',
    text: 'Hosting and HTTPS are taken care of. Connect your own domain when you are ready.',
    view: { at: [-0.2, 59], wide: 5.4, tall: 6, eyes: 1.2, travel: [4.74, 5.12] },
    glow: ['peach', 'pink'],
  },
  {
    id: 'grow',
    title: 'It keeps running.',
    text: 'Monitoring, fixes you approve, and a CRM for the customers who arrive.',
    view: { at: [0.2, 71], wide: 5.8, tall: 5.8, eyes: 0.8, travel: [5.78, 6.14] },
    glow: ['butter', 'sky'],
  },
];

// The islands come together and the camera pulls back to show all of them.
export const FINALE = {
  id: 'finale',
  title: 'Your turn.',
  view: { at: [0.2, 65.06], wide: 11.3, tall: 11.2, eyes: 0.9, travel: [6.74, 7.4] },
};
