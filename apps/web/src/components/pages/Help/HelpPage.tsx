import { useEffect } from 'react';
import {
  Link,
  useLocation,
  useParams,
  useSearchParams,
} from 'react-router-dom';
import { articles, images } from 'virtual:photos-help';
import { Button, ButtonLink } from '../../core/Button';
import { Icon, type IconName } from '../../core/Icon';
import { InputField } from '../../core/InputField';
import { PageHeading } from '../../core/PageHeading';
import { Panel } from '../../core/Panel';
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
  { title: 'Primeros pasos', icon: 'settings', entries: ['account'] },
  { title: 'Authentication', icon: 'settings', entries: ['authentication'] },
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

function HelpIndex() {
  const [params, setParams] = useSearchParams();
  const query = (params.get('q') ?? '').slice(0, 120);
  const results = searchHelp(articles, query);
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
          aria-label="Ayuda de Photos"
          onSubmit={(event) => event.preventDefault()}
        >
          <InputField
            label="Buscar en la ayuda"
            type="search"
            name="q"
            maxLength={120}
            placeholder="Por ejemplo, recuperar una foto"
            value={query}
            onChange={(event) => {
              const value = event.currentTarget.value;
              setParams(value ? { q: value } : {}, { replace: true });
            }}
          />
          {query && (
            <Button
              type="button"
              variant="subtle"
              onClick={() => setParams({}, { replace: true })}
            >
              Limpiar búsqueda
            </Button>
          )}
        </form>
      </header>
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
              {helpGoals.map(({ title, icon, article, anchor }) => (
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
          <section aria-labelledby="help-examples">
            <h2 id="help-examples">Aprende con un ejemplo</h2>
            <div className={styles.examples}>
              {examples.map(({ anchor, title }) => {
                const example =
                  exampleArticle && exampleParts(exampleArticle.nodes, anchor);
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
          <section aria-labelledby="help-categories">
            <h2 id="help-categories">Todas las funciones</h2>
            <div className={styles.categories}>
              {categories.map(({ title, icon, entries }) => (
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
        </>
      )}
    </div>
  );
}

export default function HelpPage() {
  const { article: slug } = useParams();
  const { hash } = useLocation();
  // biome-ignore lint/correctness/useExhaustiveDependencies: cada artículo empieza arriba aunque siga sin ancla.
  useEffect(() => {
    if (!hash)
      document.scrollingElement?.scrollTo({ top: 0, behavior: 'instant' });
  }, [slug, hash]);
  if (!slug) return <HelpIndex />;
  const article = articles.find(({ id }) => id === slug);
  if (article) return <HelpArticle article={article} hash={hash} />;
  return (
    <Panel>
      <PageHeading title="Artículo no encontrado" />
      <ButtonLink to="/help">Volver a Ayuda</ButtonLink>
    </Panel>
  );
}
