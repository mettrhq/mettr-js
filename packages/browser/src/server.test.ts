// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { load, set, track } from './index';

describe('during server rendering', () => {
    it('does nothing without a window', () => {
        expect(() => {
            load('pk_site');
            track('signup');
            set({ variant: 'b' });
        }).not.toThrow();
        expect(typeof window).toBe('undefined');
    });
});
