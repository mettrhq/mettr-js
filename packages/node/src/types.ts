import type { SUBSCRIPTION_INTERVALS, SUBSCRIPTION_STATUSES } from './contract.js';

/** Flat props: up to 30, each a string, number, boolean or null. */
export type Props = Record<string, string | number | boolean | null>;

export type EventType = 'pageview' | 'event' | 'error' | 'revenue' | 'engagement' | 'vital' | 'presence' | 'crawl';

/** Where a visitor is, as Cloudflare says it: preferred to the address's. */
export type Place = {
    /** Two letters, in capitals. */
    country: string;
    region?: string;
    region_code?: string;
    city?: string;
    lat?: number;
    lon?: number;
    timezone?: string;
};

/** An event as mettr's ingest API takes it (POST /api/v1/events). */
export type MettrEvent = {
    type: EventType;
    name?: string;
    url?: string | null;
    referrer?: string;
    ts?: string;
    user_id?: string;
    ip?: string;
    user_agent?: string;
    place?: Place;
    props?: Props;
    revenue?: { amount: number; currency: string };
    automated?: boolean;
};

/** An event of the history (POST /api/v1/import): its time and the source's own id. */
export type ImportedEvent = MettrEvent & { ts: string; source_id: string };

/**
 * What the current request knows of the visitor. mettr uses the address
 * for the place and the visitor hash, and keeps nothing of it.
 */
export type Visitor = {
    url?: string;
    ip?: string;
    userAgent?: string;
    /** Where they are (cloudflarePlace); left out, mettr goes by the address. */
    place?: Place;
    userId?: string;
    /**
     * The page they came from (the Referer header): sent with errors
     * alone, so mettr tells a broken link on the site from a scanner's
     * guess, which comes with none.
     */
    referrer?: string;
    /** Staff (the site's own people): nothing of theirs is sent. */
    staff?: boolean;
};

export type SubscriptionStatus = (typeof SUBSCRIPTION_STATUSES)[number];

export type SubscriptionInterval = (typeof SUBSCRIPTION_INTERVALS)[number];

/** A subscription of the app's own billing, as it is now. */
export type Subscription = {
    id: string;
    /** active or past_due (both pay), trialing, paused, canceled. */
    status: SubscriptionStatus;
    /** What it bills each cycle before tax, in the currency's main unit (19.00). */
    amount: number;
    currency: string;
    interval?: SubscriptionInterval;
    intervalCount?: number;
    userId?: string;
    plan?: string;
    startedAt?: Date;
    /** When it stopped paying. */
    canceledAt?: Date;
    /** When it became as sent; now if left out. */
    changedAt?: Date;
};

/** A request as the SDK reads it once the response is known. */
export type Finished = {
    status: number;
    /** How long the response took, in milliseconds. */
    ms: number;
    /** The matched route's pattern (/posts/:id), never the path itself. */
    route?: string | undefined;
    visitor: Visitor;
};
