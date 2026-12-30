# Glossary

The words the Leads desk uses for money on paper. The rules behind them are in `lib/leads/paper.ts`.

- **Paper**: a quote or an invoice on a lead. It has a number, a page (its PDF) and a day it was made.
- **Quote**: a price offered, numbered `Q1226`. A new one sets the lead's price and clears any yes. Never money owed.
- **Invoice**: a bill, numbered `1226`. Made from a quote or on its own, with the deposit taken off.
- **Sent**: the paper's mail went out, with its PDF. The desk marks it by its number; mail sent from Gmail itself is matched by its words. A paper is sent once.
- **Replaced**: an older quote of the same job, once a newer one is made. Still visible, never sent, never an invoice. (Agreed, not built yet.)
- **Canceled**: an invoice with no payment on it that no longer counts. It keeps its number and can be restored. (Agreed, not built yet.)
