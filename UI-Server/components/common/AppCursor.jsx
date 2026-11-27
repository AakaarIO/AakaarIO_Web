'use client';

// The same cursor Build, Deploy and Settings use, for the other app pages.
import dynamic from 'next/dynamic';

const TargetCursor = dynamic(() => import('@/app/prompt-entry/_components/TargetCursor'), { ssr: false });

export default function AppCursor() {
  return <TargetCursor />;
}
