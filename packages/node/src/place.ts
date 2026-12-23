import { PLACE_HEADER } from './contract.js';
import type { Place } from './types.js';

/** What a Worker's request.cf says of the visitor's place. */
type Cf = {
    country?: unknown;
    region?: unknown;
    regionCode?: unknown;
    city?: unknown;
    latitude?: unknown;
    longitude?: unknown;
    timezone?: unknown;
};

function text(value: unknown): string | undefined {
    return typeof value === 'string' && value !== '' ? value.slice(0, 100) : undefined;
}

function degrees(value: unknown): number | undefined {
    const number = typeof value === 'string' && value !== '' ? Number(value) : NaN;

    return Number.isFinite(number) ? number : undefined;
}

/**
 * Where the visitor is, as Cloudflare tells a Worker (request.cf, always
 * there, nothing to turn on). Undefined off Cloudflare and for a country
 * it does not know ("XX") or Tor ("T1"): mettr then goes by the address.
 */
export function cloudflarePlace(request: Request): Place | undefined {
    const cf = (request as { cf?: Cf }).cf;
    const country = cf?.country;

    if (typeof country !== 'string' || !/^[A-Z]{2}$/.test(country) || country === 'XX') {
        return undefined;
    }

    const place = {
        country,
        region: text(cf?.region),
        region_code: text(cf?.regionCode),
        city: text(cf?.city),
        lat: degrees(cf?.latitude),
        lon: degrees(cf?.longitude),
        timezone: text(cf?.timezone),
    };

    return Object.fromEntries(Object.entries(place).filter(([, value]) => value !== undefined)) as Place;
}

/**
 * The request with Cloudflare's place in a header, for a Worker in front of
 * an app that sends its own events (mettr/laravel with METTR_WORKER=true).
 * A header of that name the visitor sent never gets through.
 */
export function withPlace(request: Request): Request {
    const place = cloudflarePlace(request);
    const headers = new Headers(request.headers);

    headers.delete(PLACE_HEADER);

    if (place !== undefined) {
        headers.set(PLACE_HEADER, encodeURIComponent(JSON.stringify(place)));
    }

    return new Request(request, { headers });
}
