/* The hover peek on the Leads desk with a mouse (components/leads/peek.tsx, useHoverPeek): rest the pointer on a lead row for half a second and the phone's peek card shows beside it.
   On by default. To turn it off: NEXT_PUBLIC_DESK_HOVER=0 at build time; rows then do nothing on hover.
   Tests flip it with vi.mock. */
export const DESK_HOVER = process.env.NEXT_PUBLIC_DESK_HOVER !== "0";
