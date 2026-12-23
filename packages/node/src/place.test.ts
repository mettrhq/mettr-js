import { readFileSync } from 'node:fs';
import type { IncomingMessage } from 'node:http';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cloudflarePlace, PLACE_HEADER, visitorFromRequest, visitorPlace, withPlace } from './index';
import { visitorFromNode } from './node-http';

const contract = JSON.parse(readFileSync(new URL('../../../sdk-contract.json', import.meta.url), 'utf8'));
const KRAKOW = { country: 'PL', region: 'Lesser Poland', regionCode: '12', city: 'Kraków', latitude: '50.06', longitude: '19.94', timezone: 'Europe/Warsaw' };

function from(cf?: Record<string, unknown>, init?: RequestInit): Request {
    return Object.assign(new Request('https://example.com/a', init), cf === undefined ? {} : { cf });
}

describe('cloudflarePlace', () => {
    it("is what the Worker's request says, in the contract's fields", () => {
        const place = cloudflarePlace(from(KRAKOW));

        expect(place).toEqual({ country: 'PL', region: 'Lesser Poland', region_code: '12', city: 'Kraków', lat: 50.06, lon: 19.94, timezone: 'Europe/Warsaw' });
        expect(Object.keys(place!)).toEqual(contract.place.fields);
    });

    it('leaves out what Cloudflare does not know', () => {
        expect(cloudflarePlace(from({ country: 'UA', city: '', latitude: 'x', longitude: '' }))).toEqual({ country: 'UA' });
    });

    it.each([undefined, {}, { country: 'XX' }, { country: 'T1' }])('is none for %o', (cf) => {
        expect(cloudflarePlace(from(cf))).toBeUndefined();
    });
});

describe('withPlace', () => {
    it('hands the place to the app behind, with the request as it was', async () => {
        const request = withPlace(from(KRAKOW, { method: 'POST', body: 'hi', headers: { cookie: 'a=1' } }));

        expect(PLACE_HEADER).toBe(contract.place.header);
        expect(JSON.parse(decodeURIComponent(request.headers.get(PLACE_HEADER)!))).toMatchObject({ country: 'PL', city: 'Kraków' });
        expect([request.method, request.headers.get('cookie'), await request.text()]).toEqual(['POST', 'a=1', 'hi']);
    });

    it("drops a visitor's own header", () => {
        expect(withPlace(from(undefined, { headers: { [PLACE_HEADER]: 'x' } })).headers.has(PLACE_HEADER)).toBe(false);
    });
});

describe('visitorPlace', () => {
    const relay = '104.16.0.1';
    const placed = (headers: Record<string, string>, from: string | undefined = relay) => visitorPlace(from, (name) => headers[name]);
    const handed = (place: unknown) => ({ 'mettr-place': encodeURIComponent(JSON.stringify(place)), 'cf-ipcountry': 'DE' });

    afterEach(() => vi.unstubAllEnvs());

    it("reads Cloudflare's headers, whose bytes are UTF-8", () => {
        expect(
            placed({
                'cf-ipcountry': 'PL',
                'cf-region': 'Lesser Poland',
                'cf-region-code': '12',
                'cf-ipcity': 'KrakÃ³w',
                'cf-iplatitude': '50.06',
                'cf-iplongitude': '19.94',
                'cf-timezone': 'Europe/Warsaw',
            }),
        ).toEqual({ country: 'PL', region: 'Lesser Poland', region_code: '12', city: 'Kraków', lat: 50.06, lon: 19.94, timezone: 'Europe/Warsaw' });
        expect(placed({ 'cf-ipcountry': 'PL', 'cf-ipcity': 'Kraków' })).toEqual({ country: 'PL', city: 'Kraków' });
    });

    it('leaves out what mettr would refuse, and has none away from Cloudflare', () => {
        expect(placed({ 'cf-ipcountry': 'UA', 'cf-iplatitude': '91', 'cf-timezone': 'a b' })).toEqual({ country: 'UA' });
        expect(placed({ 'cf-ipcountry': 'XX' })).toBeUndefined();
        expect(placed({ 'cf-ipcountry': 'UA' }, '203.0.113.7')).toBeUndefined();
        expect(visitorPlace(undefined, () => 'UA')).toBeUndefined();
    });

    it("believes Cloudflare when the relay is the visitor's address already", () => {
        const headers = (connecting: string) => ({ 'cf-ipcountry': 'UA', 'cf-connecting-ip': connecting });

        expect(placed(headers('203.0.113.9'), '::ffff:203.0.113.9')).toEqual({ country: 'UA' });
        expect(placed(headers('2001:DB8:0::7'), '2001:db8::7')).toEqual({ country: 'UA' });
        expect(placed(headers('203.0.113.9'), '198.51.100.4')).toBeUndefined();
        expect(placed(headers('nonsense'), 'nonsense')).toBeUndefined();
    });

    it("takes the Worker's once it is on, else the headers", () => {
        const kyiv = { country: 'UA', city: 'Kyiv', lat: 50.45 };
        vi.stubEnv('METTR_WORKER', '');
        expect(placed(handed(kyiv))).toEqual({ country: 'DE' });

        vi.stubEnv('METTR_WORKER', 'true');
        expect(placed(handed(kyiv))).toEqual(kyiv);
        expect(placed(handed(null))).toEqual({ country: 'DE' });
        expect(placed({ 'cf-ipcountry': 'DE' })).toEqual({ country: 'DE' });

        vi.stubGlobal('process', undefined);
        expect(placed(handed(kyiv))).toEqual({ country: 'DE' });
        vi.unstubAllGlobals();
    });

    it('goes with the visitor of a fetch request and of a Node one', () => {
        const headers = { 'cf-ipcountry': 'UA' };

        expect(visitorFromRequest(new Request('https://example.com/', { headers }), { relay }).place).toEqual({ country: 'UA' });
        expect(visitorFromRequest(from(KRAKOW)).place).toMatchObject({ country: 'PL' });
        expect(visitorFromNode({ headers, url: '/' } as unknown as IncomingMessage, relay, undefined, undefined).place).toEqual({ country: 'UA' });
    });
});
