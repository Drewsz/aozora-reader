// OWNER: shell agent. About: version, description, credits and licences.
import type { ReactNode } from 'react';
import { hrefFor } from '../lib/router';
import AppHeader from '../components/AppHeader';
import { version } from '../../package.json';

function Ext({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer">
      {children}
    </a>
  );
}

export default function About() {
  return (
    <div className="screen">
      <AppHeader title="About" back={{ href: hrefFor({ name: 'settings' }), label: 'Settings' }} />
      <main className="screen__body about">
        <div className="about__hero">
          <img className="about__icon" src={`${import.meta.env.BASE_URL}icons/icon.svg`} alt="" width={72} height={72} />
          <h2 className="about__name">
            <span lang="ja">青空</span> Reader
          </h2>
          <p className="about__version">Version {version}</p>
          <p className="about__desc">
            A personal reader for Aozora Bunko. Paste a link to a work and read it with furigana on every word, and tap a
            word to look it up in an English dictionary. Saved works, readings and the dictionary are stored on this
            device and work offline. No accounts, no tracking.
          </p>
        </div>

        <section className="credit">
          <h3>
            Aozora Bunko <span lang="ja">青空文庫</span>
          </h3>
          <p>
            The texts come from <Ext href="https://www.aozora.gr.jp/">Aozora Bunko</Ext>, a volunteer-run library of
            Japanese literature. Most works are in the public domain in Japan; some are still in copyright and published
            there with permission. Texts are for personal reading only. Each saved work keeps Aozora Bunko’s
            bibliographic notes (source edition, input and proofreading credits), shown at the end of the work.
          </p>
          <p>
            Files are fetched through the{' '}
            <Ext href="https://github.com/takahashim/aozorabunko_html">takahashim/aozorabunko_html</Ext> mirror on
            GitHub.
          </p>
        </section>

        <section className="credit">
          <h3>JMdict and KANJIDIC2</h3>
          <p>
            This application uses the <Ext href="https://www.edrdg.org/wiki/index.php/JMdict-EDICT_Dictionary_Project">JMdict/EDICT</Ext>{' '}
            and <Ext href="https://www.edrdg.org/wiki/index.php/KANJIDIC_Project">KANJIDIC</Ext> dictionary files. These
            files are the property of the{' '}
            <Ext href="https://www.edrdg.org/">Electronic Dictionary Research and Development Group</Ext>, and are used in
            conformance with the Group’s <Ext href="https://www.edrdg.org/edrdg/licence.html">licence</Ext>.
          </p>
          <p>
            The dictionary data is converted from the JSON releases of{' '}
            <Ext href="https://github.com/scriptin/jmdict-simplified">jmdict-simplified</Ext>.
          </p>
        </section>

        <section className="credit">
          <h3>kuromoji.js and IPADIC</h3>
          <p>
            Words are split and furigana generated with{' '}
            <Ext href="https://github.com/takuyaa/kuromoji.js">kuromoji.js</Ext> (Apache License 2.0) and its bundled
            IPADIC dictionary. Automatic readings can be wrong, especially in classical texts and old spellings.
          </p>
        </section>

        <p className="about__footer">
          <a href={hrefFor({ name: 'library' })}>Back to the library</a>
        </p>
      </main>
    </div>
  );
}
