import HomePage from '@/components/home/HomePage';

// Preview of the new home page (docs/LANDING_REDESIGN.md). Not linked from
// anywhere; it replaces app/page.js in the last phase and this route goes away.
export const metadata = {
  title: 'AakaarIO — Give your idea a shape',
  description:
    'Describe what you want to build. AakaarIO plans it, designs it, writes the code and puts it online.',
  robots: { index: false, follow: false },
};

export default function HomeNextPage() {
  return <HomePage />;
}
