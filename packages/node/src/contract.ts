/**
 * What every mettr SDK shares (the app's resources/sdk-contract.json, copied
 * to this repository's sdk-contract.json; contract.test.ts holds the two
 * together).
 */

export const DEFAULT_ENDPOINT = 'https://mettr.app';

export const PATHS = {
    events: '/api/v1/events',
    import: '/api/v1/import',
    subscriptions: '/api/v1/subscriptions',
    annotations: '/api/v1/annotations',
    script: '/script.js',
} as const;

export const LIMITS = {
    batch: 100,
    importBatch: 1000,
    subscriptionsBatch: 100,
    props: 30,
    propLength: 500,
} as const;

export const SUBSCRIPTION_STATUSES = ['active', 'trialing', 'past_due', 'paused', 'canceled'] as const;

export const SUBSCRIPTION_INTERVALS = ['day', 'week', 'month', 'year'] as const;

export const PROXY = {
    path: '_live',
    maxBytes: 65536,
    maxEvents: 20,
    types: ['pageview', 'event', 'engagement', 'vital', 'presence'],
    fields: ['type', 'name', 'url', 'referrer', 'props', 'automated'],
    scriptCacheSeconds: 3600,
    scriptRetrySeconds: 60,
} as const;

export const TIMEOUT_MS = 3000;

export const RESPONSE_TIME_SAMPLE = 0.05;

/**
 * Calls to the app's own MCP server (@mettr/node/mcp): the event of each
 * JSON-RPC method recorded, the props sent, how a call may end, how much
 * of an error's message is kept when asked, and where a request since MCP
 * 2026-07-28 names its client and protocol.
 */
export const MCP = {
    methods: {
        initialize: 'mcp.connect',
        'server/discover': 'mcp.connect',
        'tools/call': 'mcp.tool',
        'resources/read': 'mcp.resource',
        'prompts/get': 'mcp.prompt',
    },
    props: [
        'tool',
        'resource',
        'prompt',
        'client',
        'client_version',
        'protocol',
        'outcome',
        'status',
        'duration_ms',
        'error_code',
        'error',
        'session',
    ],
    outcomes: ['ok', 'tool_error', 'error', 'sign_in', 'forbidden', 'throttled', 'failed'],
    errorLength: 200,
    meta: {
        clientInfo: 'io.modelcontextprotocol/clientInfo',
        protocolVersion: 'io.modelcontextprotocol/protocolVersion',
    },
    sessionHeader: 'Mcp-Session-Id',
} as const;

export const CRAWLER_PATTERN =
    /bot|crawl|spider|slurp|facebookexternalhit|facebookcatalog|embedly|iframely|whatsapp|perplexity|chatgpt|claude|anthropic|cohere|diffbot|bytespider|meta-external|uptime|pingdom|statuscake|site24x7|checkly|screaming frog/i;

/** Cloudflare's addresses, from cloudflare.com/ips (October 2026). */
export const CLOUDFLARE = [
    '173.245.48.0/20', '103.21.244.0/22', '103.22.200.0/22', '103.31.4.0/22', '141.101.64.0/18',
    '108.162.192.0/18', '190.93.240.0/20', '188.114.96.0/20', '197.234.240.0/22', '198.41.128.0/17',
    '162.158.0.0/15', '104.16.0.0/13', '104.24.0.0/14', '172.64.0.0/13', '131.0.72.0/22',
    '2400:cb00::/32', '2606:4700::/32', '2803:f800::/32', '2405:b500::/32', '2405:8100::/32',
    '2a06:98c0::/29', '2c0f:f248::/32',
] as const;
