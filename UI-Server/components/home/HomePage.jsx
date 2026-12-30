// The light home page (docs/LANDING_REDESIGN.md). Section order is section 4
// of the plan.

import PageRoot from './PageRoot';
import Nav from './Nav';
import Hero from './Hero';
import Story from './story/Story';
import Products from './Products';
import Orion from './orion/Orion';
import PricingLine from './PricingLine';
import Faq from './Faq';
import Closing from './Closing';
import Footer from './Footer';

export default function HomePage() {
  return (
    <PageRoot>
      <Nav />
      <main>
        <Story>
          <Hero />
        </Story>
        <Products />
        <Orion />
        <PricingLine />
        <Faq />
        <Closing />
      </main>
      <Footer />
    </PageRoot>
  );
}
