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
    types: ['pageview', 'event', 'error', 'engagement', 'vital', 'presence'],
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

/**
 * The user agents sent as crawler visits: a quick filter held to the list
 * of bots mettr's door knows, so people's requests stay home; mettr names
 * the crawler. V8 reads it in about a microsecond, so no answer is kept.
 */
export const CRAWLER_PATTERN =
    /(?:^|[^c]u|[^u])bot|crawl|rowler|spider|slurp|facebookexternalhit|facebookcatalog|embedly|iframely|whatsapp|perplexity|chatgpt|claude|anthropic|cohere|diffbot|bytespider|meta-external|uptime|pingdom|statuscake|site24x7|checkly|screaming frog|feed|rss|monitor|check|fetch|(?:^|[^m])scan|scrap|validator|health|inspect|probe|preview|proxy|agent|research|analy[sz]|audit|exporter|prerender|thumbnail|favicon|-user\b|-extended|-ai\b|index|grabber|parser|[-:]search\b|search ?console|mnogosearch|searcher|synthetic|nagios|prometheus|grafana|wordpress|google-|gemini|mistral|devin|manus|kimi|archive|dcv|verif|ssl|security|masscan|zgrab|gobuster|httpx|colly|scrapy|heritrix|\bk6\b|apachebench|wappalyzer|builtwith|gtmetrix|siteimprove|sitebulb|seobility|seokicks|sistrix|backlink|link ?checker|linkwalker|catchpoint|dynatrace|ruxit|thousandeyes|munin|collectd|prtg|nodeping|httpmon|yottaa|uptimia|montastic|mshots|xenforo|yourls|matomo|phpmyadmin|tineye|grammarly|asana|bluesky|friendica|castopod|substack|bloglovin|bloglines|netvibes|feedly|inoreader|simplepie|magpie|freshrss|tiny tiny|commafeed|meltwater|muckrack|sprinklr|datanyze|dataprovider|lycos|startpagina|wikido|pagepeeker|webthumbnail|miniature|shopalike|shopwiki|amzn|novaact|buyforme|copilot|character-ai|phantomas|spinn3r|sitesucker|detectify|assetnote|recordedfuture|valimail|paypal ipn|seekport|mixnode|webmon|browsershots|twingly|opengraph|img2dataset|whatcms|hypestat|marketgoo|wpmu dev|ezgif|functionize|-google|owler|lookup|domain|measurement|detector|dummy connection|bubing|webzio|sparkler|nuzzel|blogtrottr|bazqux|addthis|arachni|l9tcpid|l9explore|xpanse|barracuda|clickagy|workona|apps script|ltx71|riddler|adbeat|dataxu|pingadmin|webdatastats|cincraw|abonti|internetmeasurement|adstxt|macocu|pigafetta|cotoyogi|sbider|imagesift|evc-batch|ezooms|kouio|wotbox|vagabondo|tracemyfile|brandverity|emailwolf|hackermention|htmlyse|fontradar|copyvio|rootevidence|prorata|poggio|googleother|yandex|qwantify|yeti|mastodon/i;

/** Cloudflare's addresses, from cloudflare.com/ips (October 2026). */
export const CLOUDFLARE = [
    '173.245.48.0/20', '103.21.244.0/22', '103.22.200.0/22', '103.31.4.0/22', '141.101.64.0/18',
    '108.162.192.0/18', '190.93.240.0/20', '188.114.96.0/20', '197.234.240.0/22', '198.41.128.0/17',
    '162.158.0.0/15', '104.16.0.0/13', '104.24.0.0/14', '172.64.0.0/13', '131.0.72.0/22',
    '2400:cb00::/32', '2606:4700::/32', '2803:f800::/32', '2405:b500::/32', '2405:8100::/32',
    '2a06:98c0::/29', '2c0f:f248::/32',
] as const;

/** Carries the visitor's place from a Worker to the app behind it (withPlace). */
export const PLACE_HEADER = 'Mettr-Place';
