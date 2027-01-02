import { articles, images } from 'virtual:photos-help';
import { Button, ButtonLink } from '@photos/ui/Button';
import { Icon, type IconName } from '@photos/ui/Icon';
import { InputField } from '@photos/ui/InputField';
import { PageHeading } from '@photos/ui/PageHeading';
import { Panel } from '@photos/ui/Panel';
import { useEffect } from 'react';
import {
  Link,
  useLocation,
  useParams,
  useSearchParams,
} from 'react-router-dom';
import { HelpArticle } from './HelpArticle';
import styles from './HelpPage.module.css';
import { searchHelp } from './helpSearch';
import { exampleParts, helpGoals, isFeaturedExample } from './helpTopics';
import type { HelpArticleId } from './helpTypes';

const categories: {
  title: string;
  icon: IconName;
  entries: HelpArticleId[];
}[] = [
  {
    title: 'Primeros pasos',
    icon: 'settings',
    entries: ['account', 'android'],
  },
  {
    title: 'Mi espacio familiar',
    icon: 'settings',
    entries: ['authentication'],
  },
  { title: 'Biblioteca', icon: 'photos', entries: ['library'] },
  { title: 'Documents', icon: 'folder', entries: ['documents'] },
  { title: 'Home', icon: 'calendar', entries: ['home'] },
  {
    title: 'Organización',
    icon: 'albums',
    entries: ['albums', 'metadata', 'organize'],
  },
  { title: 'Importación y conservación', icon: 'upload', entries: ['imports'] },
];

const lookup = new Map(articles.map((article) => [article.id, article]));
const sections: {
  id: string;
  title: string;
  icon: IconName;
  searchExample: string;
  entries: HelpArticleId[];
}[] = [
  {
    id: 'photos',
    title: 'Photos',
    icon: 'photos',
    searchExample: 'recuperar una foto',
    entries: [
      'library',
      'places',
      'albums',
      'metadata',
      'organize',
      'imports',
      'storage',
      'family',
      'examples',
      'shortcuts',
      'faq',
    ],
  },
  {
    id: 'documents',
    title: 'Documents',
    icon: 'folder',
    searchExample: 'buscar una factura',
    entries: ['documents'],
  },
  {
    id: 'home',
    title: 'Home',
    icon: 'calendar',
    searchExample: 'planificar un menú',
    entries: ['home'],
  },
  {
    id: 'account',
    title: 'Mi cuenta',
    icon: 'settings',
    searchExample: 'cerrar una sesión',
    entries: ['authentication', 'account', 'android'],
  },
];

function shortText(text: string) {
  return text.length > 150
    ? `${text.slice(0, 150).replace(/\s+\S*$/, '')}…`
    : text;
}

function links(id: HelpArticleId, anchor?: string) {
  return `/help/${id}${anchor ? `#${encodeURIComponent(anchor)}` : ''}`;
}

function ArticleRow({ id }: { id: HelpArticleId }) {
  const article = lookup.get(id);
  if (!article) return null;
  return (
    <Link to={links(id)} className={styles.row}>
      <span>
        <strong>{article.title}</strong>
        <span className={styles.description}>
          {shortText(article.description)}
        </span>
      </span>
      <Icon name="next" />
    </Link>
  );
}

function HelpIndex({ portal }: { portal: boolean }) {
  const [params, setParams] = useSearchParams();
  const query = (params.get('q') ?? '').slice(0, 120);
  const section = portal
    ? sections.find((item) => item.id === params.get('section'))
    : undefined;
  const source = section
    ? articles.filter((article) => section.entries.includes(article.id))
    : articles;
  const results = searchHelp(source, query);
  const visibleCategories = portal
    ? section
      ? [section]
      : sections
    : categories;
  const showPhotosExamples = !section || section.id === 'photos';
  function setQuery(value: string) {
    const updated = new URLSearchParams(params);
    if (value) updated.set('q', value);
    else updated.delete('q');
    setParams(updated, { replace: true });
  }
  const exampleArticle = lookup.get('examples');
  const examples =
    exampleArticle?.sections.filter(({ anchor }) =>
      isFeaturedExample(anchor),
    ) ?? [];
  const questions =
    lookup
      .get('faq')
      ?.sections.filter(({ anchor }) => anchor)
      .slice(0, 3) ?? [];
  return (
    <div className={styles.index}>
      <header className={styles.intro}>
        <PageHeading
          title="¿En qué podemos ayudarte?"
          description="Busca una respuesta sobre cuentas, recuerdos, documentos o el hogar."
        />
        {/* biome-ignore lint/a11y/useSemanticElements: role remains available in WebViews without the search element. */}
        <form
          className={styles.search}
          role="search"
          aria-label={
            portal ? 'Buscar en el centro de ayuda' : 'Ayuda de Photos'
          }
          onSubmit={(event) => event.preventDefault()}
        >
          <InputField
            label="Buscar en la ayuda"
            type="search"
            name="q"
            maxLength={120}
            placeholder={`Por ejemplo, ${section?.searchExample ?? 'recuperar una foto'}`}
            value={query}
            onChange={(event) => {
              const value = event.currentTarget.value;
              setQuery(value);
            }}
          />
          {query && (
            <Button type="button" variant="subtle" onClick={() => setQuery('')}>
              Limpiar búsqueda
            </Button>
          )}
        </form>
      </header>
      {portal && (
        <nav aria-label="Secciones de ayuda" className={styles.helpSections}>
          <Link
            className={styles.helpSection}
            aria-current={!section ? 'page' : undefined}
            to={query ? `/help?q=${encodeURIComponent(query)}` : '/help'}
          >
            Todas
          </Link>
          {sections.map((item) => (
            <Link
              className={styles.helpSection}
              aria-current={section === item ? 'page' : undefined}
              key={item.id}
              to={`/help?${new URLSearchParams({ section: item.id, ...(query ? { q: query } : {}) })}`}
            >
              {item.title}
            </Link>
          ))}
        </nav>
      )}
      {query.trim() ? (
        <Panel className={styles.results}>
          <h2>Resultados de ayuda</h2>
          <p role="status">
            {results.length
              ? `${results.length} ${results.length === 1 ? 'artículo encontrado' : 'artículos encontrados'}.`
              : 'No encontramos artículos. Prueba con otras palabras o vuelve a las tareas frecuentes.'}
          </p>
          {results.map(({ article, section }) => (
            <Link
              key={article.id}
              className={styles.row}
              to={links(article.id, section.anchor)}
            >
              <span>
                <strong>
                  {section.anchor ? section.title : article.title}
                </strong>
                {section.anchor && (
                  <span className={styles.description}>{article.title}</span>
                )}
              </span>
              <Icon name="next" />
            </Link>
          ))}
        </Panel>
      ) : (
        <>
          <section aria-labelledby="help-goals">
            <h2 id="help-goals">Quiero…</h2>
            <div className={styles.goals}>
              {helpGoals
                .filter(
                  (goal) => !section || section.entries.includes(goal.article),
                )
                .map(({ title, icon, article, anchor }) => (
                  <Link
                    className={styles.goal}
                    key={title}
                    to={links(article, anchor)}
                  >
                    <span className={styles.icon}>
                      <Icon name={icon} />
                    </span>
                    <strong>{title}</strong>
                    <Icon name="next" />
                  </Link>
                ))}
            </div>
          </section>
          {showPhotosExamples && (
            <section aria-labelledby="help-examples">
              <h2 id="help-examples">Aprende con un ejemplo</h2>
              <div className={styles.examples}>
                {examples.map(({ anchor, title }) => {
                  const example =
                    exampleArticle &&
                    exampleParts(exampleArticle.nodes, anchor);
                  if (!example?.image?.target) return null;
                  return (
                    <Link
                      key={anchor}
                      className={styles.example}
                      to={links('examples', anchor)}
                    >
                      <img
                        src={images[example.image.target]}
                        alt=""
                        loading="lazy"
                      />
                      <span>
                        <strong>{title}</strong>
                        <span className={styles.description}>
                          {example.description}
                        </span>
                        <span className={styles.stepCount}>
                          {example.steps.length} pasos <Icon name="next" />
                        </span>
                      </span>
                    </Link>
                  );
                })}
              </div>
              <ButtonLink variant="subtle" to={links('examples')}>
                Ver todos los ejemplos
              </ButtonLink>
            </section>
          )}
          <section aria-labelledby="help-categories">
            <h2 id="help-categories">Todas las funciones</h2>
            <div className={styles.categories}>
              {visibleCategories.map(({ title, icon, entries }) => (
                <Panel key={title} className={styles.category}>
                  <h3>
                    <span className={styles.icon}>
                      <Icon name={icon} />
                    </span>
                    {title}
                  </h3>
                  {entries.map((id) => (
                    <ArticleRow key={id} id={id} />
                  ))}
                </Panel>
              ))}
            </div>
          </section>
          {showPhotosExamples && (
            <section aria-labelledby="help-quick">
              <h2 id="help-quick">Consultas rápidas</h2>
              <Panel className={styles.category}>
                <ArticleRow id="faq" />
                {questions.map(({ anchor, title }) => (
                  <Link
                    key={anchor}
                    className={styles.row}
                    to={links('faq', anchor)}
                  >
                    <strong>{title}</strong>
                    <Icon name="next" />
                  </Link>
                ))}
                <ArticleRow id="shortcuts" />
              </Panel>
            </section>
          )}
        </>
      )}
    </div>
  );
}

export default function HelpPage({
  portal = false,
  allowDestination = () => false,
}: {
  portal?: boolean;
  allowDestination?(path: string): boolean;
}) {
  const { article: slug } = useParams();
  const { hash } = useLocation();
  // biome-ignore lint/correctness/useExhaustiveDependencies: cada artículo empieza arriba aunque siga sin ancla.
  useEffect(() => {
    if (!hash)
      document.scrollingElement?.scrollTo({ top: 0, behavior: 'instant' });
  }, [slug, hash]);
  if (!slug) return <HelpIndex portal={portal} />;
  const article = articles.find(({ id }) => id === slug);
  if (article)
    return (
      <HelpArticle
        article={article}
        hash={hash}
        portal={portal}
        allowDestination={allowDestination}
      />
    );
  return (
    <Panel>
      <PageHeading title="Artículo no encontrado" />
      <ButtonLink to="/help">Volver a Ayuda</ButtonLink>
    </Panel>
  );
}
