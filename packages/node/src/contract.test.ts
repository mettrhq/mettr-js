import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
    CLOUDFLARE,
    CRAWLER_PATTERN,
    DEFAULT_ENDPOINT,
    LIMITS,
    MCP,
    PATHS,
    PROXY,
    RESPONSE_TIME_SAMPLE,
    SUBSCRIPTION_INTERVALS,
    SUBSCRIPTION_STATUSES,
    TIMEOUT_MS,
} from './contract';

// The repository's copy of the app's resources/sdk-contract.json.
const contract = JSON.parse(readFileSync(new URL('../../../sdk-contract.json', import.meta.url), 'utf8'));

describe('the shared contract', () => {
    it('is what the package sends by', () => {
        expect(DEFAULT_ENDPOINT).toBe(contract.endpoint);
        expect(PATHS).toEqual(contract.paths);
        expect(LIMITS).toEqual({
            batch: contract.limits.batch,
            importBatch: contract.limits.import_batch,
            subscriptionsBatch: contract.limits.subscriptions_batch,
            props: contract.limits.props,
            propLength: contract.limits.prop_length,
        });
        expect(SUBSCRIPTION_STATUSES).toEqual(contract.subscription.statuses);
        expect(SUBSCRIPTION_INTERVALS).toEqual(contract.subscription.intervals);
        expect(PROXY).toEqual({
            path: contract.proxy.path,
            maxBytes: contract.proxy.max_bytes,
            maxEvents: contract.proxy.max_events,
            types: contract.proxy.types,
            fields: contract.proxy.fields,
            scriptCacheSeconds: contract.proxy.script_cache_seconds,
            scriptRetrySeconds: contract.proxy.script_retry_seconds,
        });
        expect(TIMEOUT_MS).toBe(contract.timeout_seconds * 1000);
        expect(RESPONSE_TIME_SAMPLE).toBe(contract.response_time_sample);
        expect(CRAWLER_PATTERN.source).toBe(contract.crawler_pattern);
        expect(CRAWLER_PATTERN.flags).toBe('i');
        // A feed reader is a crawler, a person on a Cubot phone is not.
        expect(
            CRAWLER_PATTERN.test(
                'Feedly/1.0 (+http://www.feedly.com/fetcher.html; 3 subscribers)',
            ),
        ).toBe(true);
        expect(
            CRAWLER_PATTERN.test(
                'Mozilla/5.0 (Linux; Android 13; CUBOT KINGKONG 9) AppleWebKit/537.36 Chrome/120.0 Mobile Safari/537.36',
            ),
        ).toBe(false);
        expect(CLOUDFLARE).toEqual(contract.cloudflare);
        expect(MCP).toEqual({
            methods: contract.mcp.methods,
            props: contract.mcp.props,
            outcomes: contract.mcp.outcomes,
            errorLength: contract.mcp.error_length,
            meta: {
                clientInfo: contract.mcp.meta.client_info,
                protocolVersion: contract.mcp.meta.protocol_version,
            },
            sessionHeader: contract.mcp.session_header,
        });
    });
});
