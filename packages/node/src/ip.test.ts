import { describe, expect, it } from 'vitest';
import { forwardedFor, inRange, isIp, parseIp, visitorIp } from './ip';

describe('addresses', () => {
    it.each([
        ['203.0.113.7', 4],
        ['::1', 6],
        ['2606:4700::6810:84e5', 6],
        ['2001:db8:0:0:0:0:0:1', 6],
        ['::ffff:203.0.113.7', 6],
        ['fe80::1%en0', 6],
        ['1::', 6],
        [' 10.0.0.1 ', 4],
    ])('reads %s', (address, family) => {
        expect(parseIp(address)?.family).toBe(family);
    });

    it.each([
        '',
        'example.com',
        '1.2.3',
        '1.2.3.256',
        '1.2.3.x',
        '1::2::3',
        '1:2:3:4:5:6:7',
        '1:2:3:4:5:6:7:8::',
        '1:2:3:4:5:6:7:8:9',
        '12345::',
        '::ffff:1.2.3',
    ])('refuses %j', (address) => {
        expect(isIp(address)).toBe(false);
    });

    it('matches ranges of either family', () => {
        expect(inRange('104.16.0.1', '104.16.0.0/13')).toBe(true);
        expect(inRange('104.24.0.1', '104.16.0.0/13')).toBe(false);
        expect(inRange('2606:4700::1', '2606:4700::/32')).toBe(true);
        expect(inRange('2607::1', '2606:4700::/32')).toBe(false);
        expect(inRange('10.0.0.1', '10.0.0.1')).toBe(true);
        expect(inRange('104.16.0.1', '2606:4700::/32')).toBe(false);
        expect(inRange('nonsense', '104.16.0.0/13')).toBe(false);
    });
});

describe('the visitor\'s address', () => {
    it('is CF-Connecting-IP when the request came from Cloudflare', () => {
        expect(visitorIp('104.16.0.1', '198.51.100.9')).toBe('198.51.100.9');
        expect(visitorIp('2a06:98c0::1', ' 2001:db8::9 ')).toBe('2001:db8::9');
    });

    it('is the relay when the request did not come from Cloudflare, whatever the header says', () => {
        expect(visitorIp('203.0.113.7', '198.51.100.9')).toBe('203.0.113.7');
    });

    it('is the relay when the header is missing or not an address', () => {
        expect(visitorIp('104.16.0.1', null)).toBe('104.16.0.1');
        expect(visitorIp('104.16.0.1', 'evil')).toBe('104.16.0.1');
        expect(visitorIp(undefined, '198.51.100.9')).toBeUndefined();
    });

    it('reads an IPv4 address of a dual-stack socket as IPv4', () => {
        expect(visitorIp('::ffff:127.0.0.1', null)).toBe('127.0.0.1');
        expect(visitorIp('::FFFF:104.16.0.1', '::ffff:198.51.100.9')).toBe('198.51.100.9');
        expect(visitorIp('::ffff:7f00:1', null)).toBe('::ffff:7f00:1');
    });

    it('reads the first address of X-Forwarded-For', () => {
        expect(forwardedFor('198.51.100.9, 10.0.0.1')).toBe('198.51.100.9');
        expect(forwardedFor('unknown')).toBeUndefined();
        expect(forwardedFor('')).toBeUndefined();
        expect(forwardedFor(null)).toBeUndefined();
    });
});
