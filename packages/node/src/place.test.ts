import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { cloudflarePlace, PLACE_HEADER, withPlace } from './index';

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
