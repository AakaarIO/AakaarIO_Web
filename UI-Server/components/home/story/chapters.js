// The story, as data. Positions on the story are counted in chapters: 0 is the
// top of the hero, 1 the start of the first chapter, 2 the start of the second.
//
// view: where the camera rests for a chapter.
//   at      the spot on the ground, [right, down] as seen on screen
//   wide    world units that must fit across the scene's part of the screen
//   tall    and down it
//   travel  the stretch of the story in which the camera gets there
// A chapter without a view has no scene yet and is shown as a plain section.

export const HERO_VIEW = { at: [0, 0], wide: 4.7, tall: 5.4 };

export const CHAPTERS = [
  {
    id: 'describe',
    title: 'Say what you want.',
    text: 'One sentence is enough to start.',
    view: { at: [-0.4, 11], wide: 4.5, tall: 5.4, travel: [0, 1] },
  },
  {
    id: 'plan',
    title: 'It gets a plan.',
    text: 'Features, users and data, laid out before anything is built.',
    view: { at: [0.3, 23], wide: 5.2, tall: 5.4, travel: [1.7, 2.14] },
  },
  {
    id: 'design',
    title: 'It gets a look.',
    text: 'Change anything by clicking on it.',
  },
  {
    id: 'build',
    title: 'It gets built.',
    text: 'Real code that you own and can export.',
  },
  {
    id: 'launch',
    title: 'It goes live.',
    text: 'Hosting and HTTPS are taken care of. Connect your own domain when you are ready.',
  },
  {
    id: 'grow',
    title: 'It keeps running.',
    text: 'Monitoring, fixes you approve, and a CRM for the customers who arrive.',
  },
];
