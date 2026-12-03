/**
 * What every mettr SDK shares (the app's resources/sdk-contract.json, copied
 * to this repository's sdk-contract.json; contract.test.ts holds the two
 * together).
 */
export declare const DEFAULT_ENDPOINT = "https://mettr.app";
export declare const PATHS: {
    readonly events: '/api/v1/events';
    readonly import: '/api/v1/import';
    readonly subscriptions: '/api/v1/subscriptions';
    readonly annotations: '/api/v1/annotations';
    readonly script: '/script.js';
};
export declare const LIMITS: {
    readonly batch: 100;
    readonly importBatch: 1000;
    readonly subscriptionsBatch: 100;
    readonly props: 30;
    readonly propLength: 500;
};
export declare const SUBSCRIPTION_STATUSES: readonly ['active', 'trialing', 'past_due', 'paused', 'canceled'];
export declare const SUBSCRIPTION_INTERVALS: readonly ['day', 'week', 'month', 'year'];
export declare const PROXY: {
    readonly path: '_live';
    readonly maxBytes: 65536;
    readonly maxEvents: 20;
    readonly types: readonly ['pageview', 'event', 'engagement', 'vital', 'presence'];
    readonly fields: readonly ['type', 'name', 'url', 'referrer', 'props', 'automated'];
    readonly scriptCacheSeconds: 3600;
    readonly scriptRetrySeconds: 60;
};
export declare const TIMEOUT_MS = 3000;
export declare const RESPONSE_TIME_SAMPLE = 0.05;
export declare const CRAWLER_PATTERN: RegExp;
/** Cloudflare's addresses, from cloudflare.com/ips (October 2026). */
export declare const CLOUDFLARE: readonly ['173.245.48.0/20', '103.21.244.0/22', '103.22.200.0/22', '103.31.4.0/22', '141.101.64.0/18', '108.162.192.0/18', '190.93.240.0/20', '188.114.96.0/20', '197.234.240.0/22', '198.41.128.0/17', '162.158.0.0/15', '104.16.0.0/13', '104.24.0.0/14', '172.64.0.0/13', '131.0.72.0/22', '2400:cb00::/32', '2606:4700::/32', '2803:f800::/32', '2405:b500::/32', '2405:8100::/32', '2a06:98c0::/29', '2c0f:f248::/32'];
