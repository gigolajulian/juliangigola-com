/* `data-clock` on <html>: the rest of the One Clock Rule on trial. Off for everyone; `?clock` or `?clock=1` turns it on
   for the tab, `?clock=0` off again. app/styles/v3.css reads its old hard-coded 150 / 250 / 400ms and plain `ease`
   through `--oc-*` tokens whose fallback is the old value, and app/styles/ds.css moves the tokens to 200 / 300 / 500ms
   and the out curve under `html[data-clock]`. Waits on Julian's look; when he says yes, the tokens lose the flag. */
export const CLOCK_HEAD = `(function(){try{var k="jg-clock",v=location.search.match(/[?&]clock(?:=([01]))?(?:&|$)/);if(v)sessionStorage.setItem(k,v[1]==="0"?"0":"1");if(sessionStorage.getItem(k)==="1")document.documentElement.dataset.clock=""}catch(e){}})()`;
