import type { Paise } from "./money";

export interface StarterProduct {
  slug: string; name: string; pricePaise: Paise; summary: string; includes: string[]; category: string;
}
/** Canonical server-side prices (integer paise). The client never supplies a price. */
export const STARTER_PRODUCTS: readonly StarterProduct[] = [
  { slug: "seven-day-caption-pack", name: "7-Day Caption Pack", pricePaise: 2_900, category: "social-media",
    summary: "A week of ready-to-post captions for your business.",
    includes: ["Seven captions", "Calls to action", "Suggested hashtags", "Basic posting schedule"] },
  { slug: "seven-day-marketing-kit", name: "7-Day Marketing Kit", pricePaise: 4_900, category: "marketing-kits",
    summary: "Captions, WhatsApp promos and a content calendar in one kit.",
    includes: ["Social media captions", "WhatsApp promotional messages", "Campaign ideas", "Offer suggestions", "Content calendar"] },
  { slug: "thirty-day-growth-kit", name: "30-Day Growth Content Kit", pricePaise: 9_900, category: "marketing-kits",
    summary: "A full month of structured content for a small business.",
    includes: ["30-day content calendar", "Promotional copy", "Customer engagement ideas", "Campaign themes", "Reel concepts", "Reusable templates"] },
];
