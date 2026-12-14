/* Gift codes (review A3): every gift surface on the site (the /book card, /book/gift, the code field at the deposit)
   stays hidden unless the build sets NEXT_PUBLIC_GIFTS_ON=1 and its Stripe key is a test key. The server's own switch
   (Worker var GIFTS_ON, BACKEND #2167) gives the client no way to read it, so this one is set beside it, by hand. */
export const giftsUi = () => process.env.NEXT_PUBLIC_GIFTS_ON === "1" && /^pk_test_/.test(process.env.NEXT_PUBLIC_STRIPE_PK ?? "");
