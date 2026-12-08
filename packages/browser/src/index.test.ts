import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_SRC, identify, load, set, track } from './index';

function script(): HTMLScriptElement | null {
    return document.querySelector<HTMLScriptElement>('script#mettr-script');
}

afterEach(() => {
    document.head.innerHTML = '';
    delete window.mettr;
});

describe('load', () => {
    it('adds mettr\'s script once, with the site\'s key', () => {
        load('pk_site');
        load('pk_other');

        const tags = document.querySelectorAll('script#mettr-script');
        expect(tags).toHaveLength(1);
        expect(script()!.src).toBe(DEFAULT_SRC);
        expect(script()!.defer).toBe(true);
        expect(script()!.dataset.key).toBe('pk_site');
        expect(script()!.dataset.api).toBeUndefined();
    });

    it('takes the script and the events through a proxy', () => {
        load('pk_site', {
            src: 'https://example.com/_live/script.js',
            api: 'https://example.com/_live/events',
        });

        expect(script()!.src).toBe('https://example.com/_live/script.js');
        expect(script()!.dataset.api).toBe('https://example.com/_live/events');
    });
});

describe('track', () => {
    it('queues events until the script has loaded', () => {
        track('signup', { plan: 'pro' });
        load('pk_site');
        track('upgrade');

        expect(window.mettr!.q).toEqual([
            ['event', 'signup', { plan: 'pro' }],
            ['event', 'upgrade', undefined],
        ]);
    });

    it('hands events to the script once it runs', () => {
        const real = vi.fn();
        window.mettr = real;

        track('signup', { plan: 'pro' });

        expect(real).toHaveBeenCalledWith('event', 'signup', { plan: 'pro' });
    });
});

describe('set', () => {
    it('queues global props until the script has loaded', () => {
        const variant = () => ({ variant: 'b' });
        set({ plan: 'free' });
        load('pk_site');
        set(variant);

        expect(window.mettr!.q).toEqual([
            ['set', { plan: 'free' }],
            ['set', variant],
        ]);
    });

    it('hands global props to the script once it runs', () => {
        const real = vi.fn();
        window.mettr = real;

        set({ variant: 'b' });

        expect(real).toHaveBeenCalledWith('set', { variant: 'b' });
    });
});

describe('identify', () => {
    it('names the user on the tag when they are known as the page loads', () => {
        load('pk_site', { user: { id: '4821', signature: 'a'.repeat(64) } });

        expect(script()!.dataset.user).toBe('4821');
        expect(script()!.dataset.userSig).toBe('a'.repeat(64));
    });

    it('queues the user until the script has loaded, and hands them over once it runs', () => {
        identify('4821', 'a'.repeat(64));
        load('pk_site');
        identify(null);

        expect(window.mettr!.q).toEqual([
            ['identify', '4821', 'a'.repeat(64)],
            ['identify', null, undefined],
        ]);

        const real = vi.fn();
        window.mettr = real;
        identify('7', 'b'.repeat(64));

        expect(real).toHaveBeenCalledWith('identify', '7', 'b'.repeat(64));
    });
});
