/* `data-daypick` on <html>: the Month time picker (components/booking/picker/day-picker.tsx), in place of the
   calendar and the times under it. On for everyone since
   2026-12-26; `?daypick=0` turns it off for the tab (the old picker, kept as the way back), `?daypick=1` on again. */
export const DAYPICK_HEAD = `(function(){try{var k="jg-daypick",v=location.search.match(/[?&]daypick(?:=([01]))?(?:&|$)/);if(v)sessionStorage.setItem(k,v[1]==="0"?"0":"1");if(sessionStorage.getItem(k)==="0")return}catch(e){}document.documentElement.dataset.daypick=""})()`;

/** Whether the tab has the new time picker on (client only). */
export const daypickOn = () => typeof document !== "undefined" && "daypick" in document.documentElement.dataset;
