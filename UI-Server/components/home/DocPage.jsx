// A page of plain text in the home page's look: the legal pages, About and
// Contact. The same top bar and footer as the home page, without the footer's
// landscape.

import PageRoot from './PageRoot';
import Nav from './Nav';
import Footer from './Footer';
import d from './doc.module.css';

export default function DocPage({ title, lead, updated, children }) {
  return (
    <PageRoot>
      <Nav home={false} />
      <main className={d.doc}>
        <header className={d.head}>
          <h1>{title}</h1>
          {lead && <p className={d.lead}>{lead}</p>}
          {updated && <p className={d.updated}>Last updated {updated}</p>}
        </header>
        <div className={d.prose}>{children}</div>
      </main>
      <Footer land={false} />
    </PageRoot>
  );
}
