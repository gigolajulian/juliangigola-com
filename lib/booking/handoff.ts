/* A name and email typed on /contact, handed to the booking form in the same tab so nobody types them twice
   (components/contact/plan-form.tsx to components/booking/picker/use-picker.tsx). Read once, then gone. */
const KEY = "jg-you";

export function handYou(name: string, email: string) {
  try {
    sessionStorage.setItem(KEY, JSON.stringify({ name, email }));
  } catch {}
}

export function takeYou(): Record<string, string> {
  try {
    const x = JSON.parse(sessionStorage.getItem(KEY) ?? "{}") as Record<string, unknown>;
    sessionStorage.removeItem(KEY);
    return Object.fromEntries(["name", "email"].flatMap((k) => (typeof x[k] === "string" ? [[k, x[k] as string]] : [])));
  } catch {
    return {};
  }
}
