// AakaarIO mascot system.
//
//   import { MascotScene, MASCOT_TYPES, MASCOT_STATES } from '@/components/mascots';
//
//   <MascotScene ref={scene} energy="calm" lineup={['duck', 'fox']} />
//   scene.current.lookAt('email');
//   scene.current.play('wave', 'duck');
//   scene.current.react('success');
//
// The 3D engine (stage.js + mascots.js, Three.js) is loaded lazily by
// MascotScene, so importing this module stays light. The lists below are
// plain data, kept here so they don't pull Three.js into the page bundle.

export { default as MascotScene } from './MascotScene';

// Mascot ids, in line-up order (the robot is anchored front-centre).
export const MASCOT_TYPES = ['fox', 'panda', 'bunny', 'cat', 'duck', 'dino', 'penguin', 'bear', 'husky', 'robot'];

// States accepted by play(); keep in sync with STATE_TASKS in stage.js.
export const MASCOT_STATES = ['idle', 'happy', 'thinking', 'excited', 'wave', 'working', 'sleeping', 'surprised', 'error', 'success', 'celebrate'];

// Page events accepted by react().
export const MASCOT_EVENTS = ['success', 'error', 'google', 'github', 'welcome', 'notice'];
