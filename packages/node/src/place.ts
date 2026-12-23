import { PLACE_HEADER } from './contract.js';
import { placedByCloudflare } from './ip.js';
import type { Place } from './types.js';

type Said = { [field in keyof Place]?: unknown };

/** The place's fields and Cloudflare's header for each. */
const HEADERS = {
    country: 'cf-ipcountry',
    region: 'cf-region',
    region_code: 'cf-region-code',
    city: 'cf-ipcity',
    lat: 'cf-iplatitude',
    lon: 'cf-iplongitude',
    timezone: 'cf-timezone',
} as const;

function text(value: unknown, length = 100): string | undefined {
    return typeof value === 'string' && value !== '' ? value.slice(0, length) : undefined;
}

function degrees(value: unknown, most: number): number | undefined {
    const number = typeof value === 'number' || (typeof value === 'string' && value !== '') ? Number(value) : NaN;

    return Math.abs(number) <= most ? number : undefined;
}

/**
 * What is known of the place, in the shape mettr takes: it refuses a batch
 * with a field it cannot read, so anything odd is left out. "XX" is a
 * country Cloudflare does not know, "T1" is Tor: mettr goes by the address.
 */
function known(said: Said): Place | undefined {
    const { country } = said;

    if (typeof country !== 'string' || !/^[A-Z]{2}$/.test(country) || country === 'XX') {
        return undefined;
    }

    const timezone = text(said.timezone, 64);
    const place = {
        country,
        region: text(said.region),
        region_code: text(said.region_code, 10),
        city: text(said.city),
        lat: degrees(said.lat, 90),
        lon: degrees(said.lon, 180),
        timezone: timezone !== undefined && /^[A-Za-z0-9_+\-/]+$/.test(timezone) ? timezone : undefined,
    };

    return Object.fromEntries(Object.entries(place).filter(([, value]) => value !== undefined)) as Place;
}

/**
 * Where the visitor is, as Cloudflare tells a Worker (request.cf, always
 * there, nothing to turn on). Undefined off Cloudflare.
 */
export function cloudflarePlace(request: Request): Place | undefined {
    const cf = (request as { cf?: Record<string, unknown> }).cf ?? {};

    return known({
        country: cf.country,
        region: cf.region,
        region_code: cf.regionCode,
        city: cf.city,
        lat: cf.latitude,
        lon: cf.longitude,
        timezone: cf.timezone,
    });
}

/** A header as Cloudflare wrote it: UTF-8, which HTTP servers read as Latin-1. */
function utf8(value: string | null | undefined): string | undefined {
    if (value === null || value === undefined) {
        return undefined;
    }

    try {
        return new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(value, (char) => char.charCodeAt(0)));
    } catch {
        // Read as UTF-8 already.
        return value;
    }
}

function fromWorker(header: string | null | undefined): Place | undefined {
    try {
        return known(Object(JSON.parse(decodeURIComponent(header ?? ''))) as Said);
    } catch {
        return undefined;
    }
}

/**
 * Where Cloudflare says the visitor is, on a request it relayed to a server;
 * undefined when it says nothing, and mettr goes by the address. With
 * METTR_WORKER=true a Worker in front of the app hands the place on in
 * Mettr-Place (withPlace); otherwise it is in Cloudflare's own headers: the
 * country, and the rest when the zone adds visitor location headers.
 */
export function visitorPlace(relay: string | undefined, header: (name: string) => string | null | undefined): Place | undefined {
    if (!placedByCloudflare(relay, header('cf-connecting-ip'))) {
        return undefined;
    }

    const process = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process;
    const worker = ['1', 'true', 'yes', 'on'].includes((process?.env?.METTR_WORKER ?? '').toLowerCase());

    return (
        (worker ? fromWorker(header(PLACE_HEADER.toLowerCase())) : undefined) ??
        known(Object.fromEntries(Object.entries(HEADERS).map(([field, name]) => [field, utf8(header(name))])))
    );
}

/**
 * The request with Cloudflare's place in a header, for a Worker in front of
 * an app that sends its own events with METTR_WORKER=true. A header of that
 * name the visitor sent never gets through.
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
