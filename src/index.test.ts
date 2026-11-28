import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_SRC, load, track } from './index';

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
