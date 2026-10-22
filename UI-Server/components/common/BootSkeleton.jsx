/**
 * BootSkeleton — the dotted-grid skeleton on a full page load or reload, in
 * the shape of the page being loaded.
 *
 * Rendered by the root layout into every page's HTML, so it's the first thing
 * painted. The HTML carries every layout; a tiny inline script picks the one
 * for this URL (and the light tone on Canvas.io) before the first paint.
 * BootDone fades it out once the page's code is running; if scripts never run,
 * CSS hides it after a few seconds so the page is never blocked.
 * Page switches inside the app use NavSkeleton instead (this runs once).
 * Pages mapped to 'none' (sign-in, sign-up) get no skeleton: it's hidden before paint.
 */

import { AllDotGridLayouts } from './DotGridSkeleton';
import BootDone from './BootDone';
import { ROUTE_LAYOUTS } from './skeletonLayouts';
import s from './DotGridSkeleton.module.css';

const PICK = `(function(){try{var b=document.getElementById('aakaar-boot');if(!b)return;var p=b.querySelector('[data-show]');var r=${JSON.stringify(ROUTE_LAYOUTS)};var l='generic';for(var i=0;i<r.length;i++){if(new RegExp(r[i][0]).test(location.pathname)){l=r[i][1];break;}}if(l==='none'){b.style.display='none';return;}if(p)p.setAttribute('data-show',l);if(l==='editor')b.setAttribute('data-boot-tone','light');}catch(e){}})();`;

export default function BootSkeleton() {
  return (
    <>
      <div id="aakaar-boot" className={s.boot} suppressHydrationWarning>
        <AllDotGridLayouts label="Loading Aakaar.io…" />
      </div>
      <script dangerouslySetInnerHTML={{ __html: PICK }} />
      <BootDone />
    </>
  );
}
