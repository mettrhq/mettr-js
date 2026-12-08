// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { identify, load, set, track } from './index';

describe('during server rendering', () => {
    it('does nothing without a window', () => {
        expect(() => {
            load('pk_site');
            track('signup');
            set({ variant: 'b' });
            identify('4821', 'a'.repeat(64));
        }).not.toThrow();
        expect(typeof window).toBe('undefined');
    });
});
