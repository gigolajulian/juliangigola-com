"use client";

/* The root layout itself failed, so there is no site styling to lean on:
   plain inline type, a retry, and the email. */
export default function GlobalError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="en">
      <body
        style={{ margin: 0, minHeight: "100svh", display: "grid", placeItems: "center", background: "#0b0b0b", color: "#f2f2f2", font: "15px/1.6 system-ui, sans-serif" }}
      >
        <main style={{ maxWidth: 480, padding: 24 }} role="alert">
          <p>The site did not load. Try again, or email me.</p>
          <p>
            <button type="button" onClick={reset} style={{ font: "inherit", padding: "10px 18px", cursor: "pointer" }}>
              Try again
            </button>{" "}
            <a href="mailto:hello@juliangigola.com" style={{ color: "inherit" }}>
              hello@juliangigola.com
            </a>
          </p>
        </main>
      </body>
    </html>
  );
}
