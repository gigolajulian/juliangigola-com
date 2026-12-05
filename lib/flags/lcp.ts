/* `data-lcp` on <html>: the home intro holds its photo wall at opacity 0.001 instead of 0 (app/styles/mtscroll.css),
   so Chrome records a Largest Contentful Paint on a first visit. Chrome skips anything painted at opacity 0, and the
   wall never repaints as a new candidate after the intro lifts it, so today the home reports no LCP at all. 0.001 of
   the wall over the ground rounds to the same 8-bit pixel. Off for everyone; `?lcp` or `?lcp=1` turns it on for the
   tab, `?lcp=0` off again. Waits on Julian's look at the side by side recording. */
export const LCP_HEAD = `(function(){try{var k="jg-lcp",v=location.search.match(/[?&]lcp(?:=([01]))?(?:&|$)/);if(v)sessionStorage.setItem(k,v[1]==="0"?"0":"1");if(sessionStorage.getItem(k)==="1")document.documentElement.dataset.lcp=""}catch(e){}})()`;
