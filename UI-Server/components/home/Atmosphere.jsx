// The hero's sky, as CSS gradients that paint with the page. The moving version
// is the story's (story/Story.jsx with sky.js): it covers this one and goes on
// behind the chapters. With reduced motion, or without WebGL, this is the sky.
// Goes inside a positioned element; something around it must be isolated (.story).

import s from './home.module.css';

export default function Atmosphere() {
  return <div className={s.sky} aria-hidden="true" />;
}
