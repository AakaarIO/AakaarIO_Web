import Link from 'next/link';
import DocPage from '@/components/home/DocPage';
import d from '@/components/home/doc.module.css';

export const metadata = {
  title: 'About — AakaarIO',
  description: 'AakaarIO turns a description into working software: it plans it, designs it, writes the code and puts it online.',
};

export default function AboutPage() {
  return (
    <DocPage
      title="About AakaarIO"
      lead="Aakaar means shape. AakaarIO gives an idea its shape: you describe what you want, and it becomes working software."
    >
      <h2>What it does</h2>
      <p>
        Most people with an idea for a website or an app cannot build it themselves, and hiring someone is slow and
        costly. AakaarIO does the work in between. You describe what you want in plain words. It writes a plan first,
        so you can see the features, the users and the data before anything is built. Then it designs the pages,
        writes the code and puts the result online.
      </p>
      <ul>
        <li><strong>Blueprint</strong> turns your description into a plan.</li>
        <li><strong>Editor</strong> lets you change any part of a page by clicking on it, or by saying what you want changed.</li>
        <li><strong>Code</strong> is real code that is yours. You can open the files, edit them or download them.</li>
        <li><strong>Deployer</strong> puts a project online and lets you go back to an earlier version.</li>
        <li><strong>ORION</strong> is a CRM for the leads, deals and customers that come after launch. It comes with the larger plans.</li>
      </ul>

      <h2>Where we are</h2>
      <p>
        AakaarIO is built in India, for builders everywhere. We are part of the{' '}
        <a href="https://www.sarvam.ai" target="_blank" rel="noopener noreferrer">Sarvam AI</a> startup programme.
      </p>

      <div className={d.actions}>
        <Link href="/prompt-entry" className={d.button}>
          Start building
        </Link>
      </div>
      <p style={{ marginTop: 24 }}>
        Want to talk to us? See the <Link href="/contact">contact page</Link>.
      </p>
    </DocPage>
  );
}
