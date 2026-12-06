/**
 * What GET /api/money answers (app/api/money/route.ts), read by the money
 * desk and the Today screen. Types only, so the route and the client share it.
 */

/** One Stripe balance transaction, in cents, with who or what it was. */
export type Txn = {
  id: string;
  at: string;
  type: string;
  amount: number;
  fee: number;
  net: number;
  currency: string;
  status: string;
  what: string;
};

/** One Stripe payout to his bank, in cents. `arrives`: the arrival date, ISO. */
export type Payout = { id: string; amount: number; arrives: string; status: string };

/** A page of transactions; the first page (no `after`) also carries the balance, the latest payouts and this month's fees, in cents.
 *  `fees.card`: what card payments brought in this month, so the fee reads as a share of it. */
export type MoneyAnswer = {
  available?: number;
  pending?: number;
  test?: boolean;
  payouts?: Payout[];
  fees?: { month: number; card: number };
  more: boolean;
  txns: Txn[];
};
