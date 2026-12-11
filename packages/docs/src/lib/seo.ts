export const docsUrl = (process.env.NEXT_PUBLIC_DOCS_URL || "https://docs.tickrbase.top").replace(/\/$/, "");
export const docsTitle = "Tickr Docs | Stock Leagues, Markets & Meme Arena";
export const docsDescription = "Explore TICKR's stock and crypto leagues, price-target markets and Meme Arena on Base Sepolia. Read the rules, campaign receipts and onchain verification guides.";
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
