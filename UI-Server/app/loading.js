import MascotLoader from '@/components/kit/MascotLoader';

// Shown while a route segment loads (see node_modules/next/dist/docs …/loading.md).
export default function Loading() {
  return <MascotLoader fullPage lines={['Opening the page…', 'Loading your data…', 'Almost there…']} />;
}
