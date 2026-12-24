/* The three questions before the free call's calendar (components/booking/call-questions.tsx). On in production (.env.production), off elsewhere: with it off
   /book/consultation and the call card on Inquire are as before. On for everyone where the build sets
   NEXT_PUBLIC_CALL_QUESTIONS=1. No `?` override: the page's own script puts the calendar's cover up before React runs, so
   the server and the tab have to agree. Tests flip it with vi.mock. */
export const CALL_QUESTIONS = process.env.NEXT_PUBLIC_CALL_QUESTIONS === "1";
