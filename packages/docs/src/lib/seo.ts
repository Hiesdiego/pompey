export const docsUrl = (process.env.NEXT_PUBLIC_DOCS_URL || "https://docs.tickrbase.top").replace(/\/$/, "");
export const docsTitle = "Tickr Docs | Crypto & Stock League Rules, Prices & Settlement";
export const docsDescription = "Official Tickr guides to crypto and stock prediction leagues on Base: fixtures, scoring, TICK staking, payouts, price sources, settlement and smart contracts.";
export const docsImage = {
  url: `${docsUrl}/og/image.png`,
  width: 1672,
  height: 941,
  type: "image/png",
  alt: "Tickr Docs — Every rule. Every price. Every result.",
};

export function jsonLd(value: unknown): string {
  return JSON.stringify(value).replace(/</g, "\\u003c");
}
