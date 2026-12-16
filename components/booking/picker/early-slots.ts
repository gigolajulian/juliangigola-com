import { takesDeposit } from "@/lib/leads/deposit-terms";
import { AHEAD } from "@/components/booking/picker/parts";
import { DAY_MS, TZ } from "@/lib/time-zone";

/* A booking page's times, asked for as the page is read: the picker only asks
   after the bundle has loaded and hydrated (seconds on a phone's first visit),
   with the JG cover up all that while. The page's markup runs this script and
   `use-slots` takes the request over, under the key it keeps its answers by. */
const KEY = "__jgSlots";

/** The inline script for `cal` ("juliangigola/portraits"): same URL and zone as `use-slots` sends. */
export function earlySlotsScript(cal: string) {
  const [, slug] = cal.split("/");
  // a deposit session lists in Pacific, any other in the visitor's own zone (`use-picker`)
  const zone = takesDeposit(slug) ? JSON.stringify(TZ) : `(Intl.DateTimeFormat().resolvedOptions().timeZone||${JSON.stringify(TZ)})`;
  return (
    `try{var a=new Date,b=new Date(+a+${AHEAD * DAY_MS}),z=${zone},` +
    `k=function(d){return d.getFullYear()+"-"+("0"+(d.getMonth()+1)).slice(-2)+"-"+("0"+d.getDate()).slice(-2)};` +
    `(window.${KEY}=window.${KEY}||{})[${JSON.stringify(cal)}+"/"+z]=fetch("/api/slots?slug="+${JSON.stringify(slug)}+"&start="+k(a)+"&end="+k(b)+"&timeZone="+encodeURIComponent(z),` +
    `{signal:AbortSignal.timeout&&AbortSignal.timeout(8000)})}catch(e){}`
  );
}

/** The request the page started for this key, once; undefined when there was none. */
export function takeEarlySlots(key: string): Promise<Response> | undefined {
  const w = window as unknown as Record<string, Record<string, Promise<Response>> | undefined>;
  const early = w[KEY]?.[key];
  if (early) delete w[KEY]![key];
  return early;
}
