/* `data-daypick` on <html>: the Day, Week, Month time picker (components/booking/picker/day-picker.tsx), in place of the
   calendar and the times under it. Off by default: `?daypick=1` turns it on for the tab, `?daypick=0` off again. */
export const DAYPICK_HEAD = `(function(){try{var k="jg-daypick",v=location.search.match(/[?&]daypick(?:=([01]))?(?:&|$)/);if(v)sessionStorage.setItem(k,v[1]==="0"?"0":"1");if(sessionStorage.getItem(k)==="1")document.documentElement.dataset.daypick=""}catch(e){}})()`;

/** Whether the tab has the new time picker on (client only). */
export const daypickOn = () => typeof document !== "undefined" && "daypick" in document.documentElement.dataset;
