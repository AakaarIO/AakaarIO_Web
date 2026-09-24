// Icon components
// This file will contain:
// - Icons object with various SVG icons (Lightning, Database, Palette, etc.)
// - Social media icons (Discord, LinkedIn, X/Twitter, Instagram)

import React from 'react';

export const Icons = {
    Lightning: () => <svg width="26" height="26" viewBox="0 0 24 24" fill="none"><path d="M13 3L4 14H12L11 21L20 10H12L13 3Z" stroke="var(--c-main)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" fill="rgba(var(--c-main-rgb),0.15)" /></svg>,
    Database: () => <svg width="26" height="26" viewBox="0 0 24 24" fill="none"><rect x="4" y="4" width="16" height="6" rx="2" stroke="currentColor" strokeOpacity="0.5" strokeWidth="1.5" strokeLinecap="round" /><rect x="4" y="14" width="16" height="6" rx="2" stroke="currentColor" strokeOpacity="0.5" strokeWidth="1.5" strokeLinecap="round" /><path d="M8 7H12" stroke="var(--c-main)" strokeWidth="2" strokeLinecap="round" /><path d="M8 17H10" stroke="var(--c-main)" strokeWidth="2" strokeLinecap="round" /></svg>,
    Palette: () => <svg width="26" height="26" viewBox="0 0 24 24" fill="none"><path d="M12 22C17.5228 22 22 17.5228 22 12C22 6.47715 17.5228 2 12 2C6.47715 2 2 6.47715 2 12C2 13.8242 2.50153 15.5262 3.36647 16.966C3.90487 17.8621 4.25624 18.9164 4.14811 20.0076L4.01633 21.3364C3.96349 21.8692 4.41703 22.3023 4.9515 22.2222L6.15579 22.0415C7.26978 21.8744 8.4116 22.1264 9.38072 22.7161L9.61081 22.8561C10.3541 23.3085 11.1648 23.6335 12 23.8055V22Z" stroke="currentColor" strokeOpacity="0.5" strokeWidth="1.5" /><circle cx="8" cy="10" r="1.5" fill="var(--c-main)" /><circle cx="12" cy="7" r="1.5" fill="var(--c-dark)" /><circle cx="16" cy="11" r="1.5" fill="var(--c-light)" /></svg>,
    Chart: () => <svg width="26" height="26" viewBox="0 0 24 24" fill="none"><path d="M3 20H21" stroke="currentColor" strokeOpacity="0.5" strokeWidth="1.5" strokeLinecap="round" /><rect x="5" y="12" width="4" height="8" rx="1" fill="var(--c-light)" /><rect x="11" y="6" width="4" height="14" rx="1" fill="var(--c-main)" /><rect x="17" y="10" width="4" height="10" rx="1" fill="var(--c-dark)" /></svg>,
    Search: () => <svg width="26" height="26" viewBox="0 0 24 24" fill="none"><circle cx="11" cy="11" r="7" stroke="currentColor" strokeOpacity="0.5" strokeWidth="1.5" /><path d="M20 20L16 16" stroke="currentColor" strokeOpacity="0.5" strokeWidth="1.5" strokeLinecap="round" /><path d="M10 8L12 10L14 8" stroke="var(--c-main)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>,
    Rocket: () => <svg width="26" height="26" viewBox="0 0 24 24" fill="none"><path d="M4 14C4 14 5.5 14.5 6 15.5C6.5 16.5 6.5 19 6.5 19C6.5 19 8.5 18 9.5 17.5C10.5 17 11.5 17 11.5 17" stroke="currentColor" strokeOpacity="0.5" strokeWidth="1.5" strokeLinecap="round" /><path d="M13.5 4.5L19.5 10.5M10 14L14 10" stroke="currentColor" strokeOpacity="0.5" strokeWidth="1.5" strokeLinecap="round" /><path d="M21 3C21 3 19 3 15 5C11 7 8 10 8 10C8 10 6 11 4.5 11.5C3 12 3 13 3 13C3 13 5.5 14 7 15.5C8.5 17 10 19 10 19C10 19 11 19 11.5 17.5C12 16 13 14 13 14C13 14 16 11 18 7C20 3 21 3 21 3Z" stroke="var(--c-main)" strokeWidth="1.5" fill="rgba(var(--c-main-rgb),0.1)" strokeLinecap="round" strokeLinejoin="round" /></svg>
};

export function IconDiscord() {
    return (
        <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path d="M20.317 4.37a19.791 19.791 0 00-4.885-1.515.074.074 0 00-.079.037c-.21.375-.444.864-.608 1.25a18.27 18.27 0 00-5.487 0 12.64 12.64 0 00-.617-1.25.077.077 0 00-.079-.037A19.736 19.736 0 003.677 4.37a.07.07 0 00-.032.027C.533 9.046-.32 13.58.099 18.057c.001.025.015.048.035.063a19.9 19.9 0 005.993 3.03.078.078 0 00.084-.028c.462-.63.874-1.295 1.226-1.994a.076.076 0 00-.041-.106 13.107 13.107 0 01-1.872-.892.077.077 0 01-.008-.128 10.2 10.2 0 00.372-.292.074.074 0 01.077-.01c3.928 1.793 8.18 1.793 12.062 0a.074.074 0 01.078.01c.12.098.246.198.373.292a.077.077 0 01-.006.127 12.299 12.299 0 01-1.873.892.077.077 0 00-.041.107c.36.698.772 1.362 1.225 1.993a.076.076 0 00.084.028 19.839 19.839 0 006.002-3.03.077.077 0 00.032-.054c.5-5.177-.838-9.674-3.549-13.66a.061.061 0 00-.031-.03z" /></svg>
    );
}
export function IconLinkedIn() {
    return (
        <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor"><path d="M20.447 20.452h-3.554v-5.569c0-1.328-.027-3.037-1.852-3.037-1.853 0-2.136 1.445-2.136 2.939v5.667H9.351V9h3.414v1.561h.046c.477-.9 1.637-1.85 3.37-1.85 3.601 0 4.267 2.37 4.267 5.455v6.286zM5.337 7.433c-1.144 0-2.063-.926-2.063-2.065 0-1.138.92-2.063 2.063-2.063 1.14 0 2.064.925 2.064 2.063 0 1.139-.925 2.065-2.064 2.065zm1.782 13.019H3.555V9h3.564v11.452zM22.225 0H1.771C.792 0 0 .774 0 1.729v20.542C0 23.227.792 24 1.771 24h20.451C23.2 24 24 23.227 24 22.271V1.729C24 .774 23.2 0 22.225 0z" /></svg>
    );
}
export function IconX() {
    return (
        <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-4.714-6.231-5.401 6.231H2.744l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" /></svg>
    );
}
export function IconInstagram() {
    return (
        <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor"><path d="M12 2.163c3.204 0 3.584.012 4.85.07 3.252.148 4.771 1.691 4.919 4.919.058 1.265.069 1.645.069 4.849 0 3.205-.012 3.584-.069 4.849-.149 3.225-1.664 4.771-4.919 4.919-1.266.058-1.644.07-4.85.07-3.204 0-3.584-.012-4.849-.07-3.26-.149-4.771-1.699-4.919-4.92-.058-1.265-.07-1.644-.07-4.849 0-3.204.013-3.583.07-4.849.149-3.227 1.664-4.771 4.919-4.919 1.266-.057 1.645-.069 4.849-.069zm0-2.163c-3.259 0-3.667.014-4.947.072-4.358.2-6.78 2.618-6.98 6.98-.059 1.281-.073 1.689-.073 4.948 0 3.259.014 3.668.072 4.948.2 4.358 2.618 6.78 6.98 6.98 1.281.058 1.689.072 4.948.072 3.259 0 3.668-.014 4.948-.072 4.354-.2 6.782-2.618 6.979-6.98.059-1.28.073-1.689.073-4.948 0-3.259-.014-3.667-.072-4.947-.196-4.354-2.617-6.78-6.979-6.98-1.281-.059-1.69-.073-4.949-.073zm0 5.838a6.162 6.162 0 100 12.324 6.162 6.162 0 000-12.324zM12 16a4 4 0 110-8 4 4 0 010 8zm6.406-11.845a1.44 1.44 0 100 2.881 1.44 1.44 0 000-2.881z" /></svg>
    );
}