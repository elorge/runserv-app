// Home-screen ads (Admin → Ads). Mirrors backend/src/services/adverts.service.js.
export type AdStatus = 'DRAFT' | 'ACTIVE' | 'PAUSED';
/** Where an ad stands for staff: calculated by the server from its status and dates. */
export type AdLiveState = 'DRAFT' | 'PAUSED' | 'SCHEDULED' | 'LIVE' | 'ENDED';

export interface AdStats { impressions: number; clicks: number; uniqueClicks: number; ctr: number }

export interface Advert {
  id: string;
  title: string;
  subtitle: string | null;
  advertiserName: string;
  imageUrl: string;
  destinationUrl: string;
  ctaLabel: string | null;
  status: AdStatus;
  countryCode: string | null;
  startsAt: string | null;
  endsAt: string | null;
  displayOrder: number;
  createdAt: string;
  updatedAt: string;
  liveState: AdLiveState;
  stats: AdStats;
}

/** What the editor sends. Empty optional fields are sent as null so they can be cleared. */
export interface AdInput {
  title: string;
  advertiserName: string;
  subtitle: string | null;
  ctaLabel: string | null;
  imageUrl: string;
  destinationUrl: string;
  countryCode: string | null;
  startsAt: string | null;
  endsAt: string | null;
  displayOrder: number;
}

export interface AdsSummary { total: number; live: number; impressions: number; clicks: number; uniqueClicks: number; ctr: number }
export interface AdsList { ads: Advert[]; summary: AdsSummary; rotationSeconds: number }
export interface AdDaily { day: string; impressions: number; clicks: number; uniqueClicks: number }
