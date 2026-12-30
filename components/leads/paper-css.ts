/* ── a paper on the desk: its rows and its full form ──────────────
 * The desk's own colors (`color.tsx`), with the plain desk's where the color is off. One family, no mono.
 * Used by `paper-sheet.tsx` and `paper-rows.tsx`.
 * ─────────────────────────────────────────────────────────────── */
const FOCUS = "outline:2px solid var(--color-accent);outline-offset:2px";
export const PAPER_CSS = `
.pp{--v:var(--veil,var(--color-background-muted));--q:var(--soft,var(--color-text-secondary));container-type:inline-size;display:grid;gap:14px;font:400 14px/1.45 var(--font-family-body);color:var(--color-text-primary);font-variant-numeric:tabular-nums}
.pp :is(p,ul){margin:0;padding:0;list-style:none}.pp *{min-width:0}
.pp.pp h2.pp-h{margin:0;scroll-margin-block:72px 16px;font:500 22px/1.25 var(--font-family-heading);letter-spacing:-.015em;outline:none}
.pp-soft{color:var(--q)}.pp-err{color:var(--red,var(--color-text-error,#ff8b7c))}
.pp-b{display:inline-flex;align-items:center;justify-content:center;min-height:36px;padding:0 12px;border:0;border-radius:10px;background:var(--v);color:var(--color-text-primary);font:500 14px/1.2 var(--font-family-body);text-decoration:none;white-space:nowrap;cursor:pointer}
.pp-b[data-main]{background:var(--color-text-primary);color:light-dark(#fff,#111)}.pp-b:is(:disabled,[aria-disabled=true]){cursor:default;opacity:.6}
.pp :is(button,input,textarea,a):focus-visible,.pp-b:focus-within{${FOCUS}}
.pp-link{padding:4px 0;border:0;background:none;color:var(--color-text-primary);font:inherit;text-decoration:underline;text-underline-offset:3px;cursor:pointer}
.pp-act{display:flex;flex-wrap:wrap;align-items:center;gap:8px}.pp-form .pp-act .pp-b{min-height:44px;padding:0 16px;border-radius:12px;font-size:15px}.pp-form .pp-act [data-main]{flex:1 1 180px}

.pp-two{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:28px;align-items:start}
.pp-page{position:sticky;top:16px;border-radius:6px;overflow:hidden}
.pp-form{display:grid;gap:20px}
.pp fieldset{display:grid;gap:10px;margin:0;padding:0;border:0}.pp legend{padding:0;margin-bottom:8px;font:500 15px/1.3 var(--font-family-body)}
.pp fieldset label:not(.pp-b){display:grid;gap:4px;color:var(--q);font-size:13px}
.pp :is(input:not([type=range],[type=file]),textarea){width:100%;min-height:44px;padding:10px 11px;border:0;border-radius:10px;background:var(--v);color:var(--color-text-primary);font:400 16px/1.4 var(--font-family-body)}
.pp input[readonly]{padding-inline:2px;background:none;color:var(--q)}.pp ::placeholder{color:var(--q);opacity:1}
.pp textarea{display:block;min-height:176px;resize:vertical;field-sizing:content}.pp :is(input,textarea):disabled{opacity:.65}
.pp .pp-c3{grid-template-columns:repeat(3,minmax(0,1fr));align-items:end}.pp .pp-c2{grid-template-columns:110px minmax(0,1fr)}.pp :is(.pp-c2,.pp-c3)>:is(legend,p){grid-column:1/-1}
.pp-ln{display:grid;grid-template-columns:minmax(0,1fr) 96px 44px;gap:8px}.pp-ln input:nth-of-type(2){text-align:right}
.pp-x{width:44px;height:44px;border:0;border-radius:10px;background:none;color:var(--q);font-size:20px;cursor:pointer}
.pp fieldset label.pp-zoom{display:flex;align-items:center;gap:12px}.pp-zoom input{flex:1;accent-color:var(--color-text-primary)}.pp-zoom span{width:40px;text-align:right}
.pp-tot{display:flex;justify-content:space-between;align-items:baseline;padding-top:14px!important;border-top:1px solid var(--v);color:var(--q)}.pp-tot b{font:500 24px/1.1 var(--font-family-heading);letter-spacing:-.02em;color:var(--color-text-primary)}
.pp-note{padding:12px 14px!important;border-radius:12px;background:var(--v)}

.pp-row{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:4px 14px;align-items:center;padding:14px 0;border-top:1px solid var(--v)}.pp-row:first-child{border:0;padding-top:4px}
.pp-t{display:flex;flex-wrap:wrap;align-items:center;gap:4px 10px;font-size:15px}.pp-t b{font-weight:500}
.pp-why{grid-column:1}.pp .pp-why p{color:var(--q)}
.pp-do{grid-row:1/3;grid-column:2;display:flex;flex-wrap:wrap;justify-content:flex-end;gap:6px}
.pp-row[data-off] .pp-t :is(b,.pp-amt){color:var(--q)}.pp-row[data-off] .pp-amt{text-decoration:line-through}
.pp-tell{grid-column:1/-1;display:grid;gap:10px;margin-top:8px;padding:14px;border-radius:12px;background:var(--v)}.pp-tell b{font-weight:500}
.pp-sep{padding:16px 0 2px!important;border-top:1px solid var(--v);color:var(--q);font-size:13px}
@container(max-width:760px){
.pp-two{grid-template-columns:minmax(0,1fr);gap:18px}.pp-page{position:static;width:min(100%,250px);margin-inline:auto}
.pp .pp-c3{grid-template-columns:repeat(2,minmax(0,1fr))}.pp .pp-c3 label:first-of-type{grid-column:1/-1}
.pp-row{grid-template-columns:minmax(0,1fr)}.pp-do{grid-row:auto;grid-column:1;justify-content:flex-start;margin-top:8px}.pp-amt{margin-left:auto}
.pp-form .pp-act .pp-b:not([data-main]){flex:1 1 auto;padding:0 12px}}
@media(pointer:coarse){.pp-b{min-height:44px}.pp-link{padding:12px 0}.pp-zoom input{min-height:44px}}
@media(hover:hover){.pp-b:not([data-main],:disabled):hover{background:color-mix(in oklab,var(--color-text-primary) 14%,transparent)}}
@media(prefers-reduced-motion:no-preference){.pp-b{transition:background-color .16s,scale .12s}.pp-b:active{scale:.98}}
`;
