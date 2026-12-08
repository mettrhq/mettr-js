'use client';

/**
 * The app's own events from the browser, in client components, and props
 * for every page view and event (set). The script <Mettr /> adds sends
 * page views, navigation and the rest on its own.
 */
export { set, track } from '@mettr/browser';
export type { GlobalProps, Props } from '@mettr/browser';
