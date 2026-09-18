'use client';

// /change-password and /forgot-password render the same component; it switches
// mode internally. In react-router these were two <Route>s onto one element.
export { default } from '../forgot-password/page';
