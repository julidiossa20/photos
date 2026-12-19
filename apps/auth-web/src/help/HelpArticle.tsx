import { images } from 'virtual:photos-help';
import { ButtonLink } from '@photos/ui/Button';
import { Icon } from '@photos/ui/Icon';
import { PageHeading } from '@photos/ui/PageHeading';
import { createElement, type ReactNode, useEffect } from 'react';
import { Link } from 'react-router-dom';
import styles from './HelpPage.module.css';
import { HelpTutorial } from './HelpTutorial';
import { exampleParts, isFeaturedExample } from './helpTopics';
import type {
  HelpArticle as Article,
  HelpArticleId,
  HelpNode,
} from './helpTypes';

const destinations: Partial<Record<HelpArticleId, [string, string]>> = {
  library: ['/library', 'Ir a Fotografías'],
  places: ['/library/places', 'Abrir Lugares'],
  albums: ['/library/albums', 'Abrir Álbumes'],
  metadata: ['/library/tags', 'Ir a Etiquetas'],
  organize: ['/library/organize', 'Ir a Organizar'],
  imports: ['/library/manage', 'Abrir Importaciones'],
  storage: ['/library/storage', 'Abrir Almacenamiento'],
  family: ['/library/family', 'Ver mis aportaciones y solicitudes'],
  account: ['/profile', 'Ir a Perfil'],
  authentication: ['/auth/?view=profile', 'Abrir Mi cuenta'],
  documents: ['/documents/', 'Abrir Documents'],
  home: ['/home/', 'Abrir Home'],
  examples: ['/library', 'Ir a Fotografías'],
};

function renderNodes(nodes: HelpNode[], examples?: Article): ReactNode[] {
  const tutorials = examples?.sections.flatMap(({ anchor }) => {
    const parts = isFeaturedExample(anchor) && exampleParts(nodes, anchor);
    return parts ? [{ anchor, ...parts }] : [];
  });
  return nodes.map((node, key): ReactNode => {
    if (typeof node === 'string') return node;
    const tutorial = tutorials?.find(({ list }) => list === node);
    if (tutorial)
      return (
        <HelpTutorial
          key={tutorial.anchor}
          steps={tutorial.steps.map((step) => renderNodes(step.children ?? []))}
          result={renderNodes(tutorial.result.children ?? [])}
        />
      );
    if (
      tutorials?.some(({ result, cover }) => result === node || cover === node)
    )
      return null;
    const children = node.children ? renderNodes(node.children) : undefined;
    if (node.tag === 'img' && node.target) {
      return (
        <a
          key={key}
          className={styles.capture}
          href={images[node.target]}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={`Ampliar captura: ${node.alt}`}
        >
          <img
            src={images[node.target]}
            alt={node.alt}
            loading="lazy"
            decoding="async"
          />
          <span>
            <Icon name="zoom" /> Ampliar captura
          </span>
        </a>
      );
    }
    if (node.tag === 'a' && node.target) {
      return node.target.startsWith('/help') ? (
        <Link key={key} to={node.target}>
          {children}
        </Link>
      ) : (
        <a
          key={key}
          href={images[node.target] ?? node.target}
          target="_blank"
          rel="noopener noreferrer"
        >
          {children}
        </a>
      );
    }
    const properties = {
      key,
      id: node.id,
      tabIndex: node.id && node.tag !== 'summary' ? -1 : undefined,
      start: node.tag === 'ol' ? node.start : undefined,
      scope: node.tag === 'th' ? 'col' : undefined,
    };
    const element = createElement(node.tag, properties, children);
    return node.tag === 'table' ? (
      <section
        key={key}
        className={styles.table}
        aria-label="Tabla del artículo"
        // biome-ignore lint/a11y/noNoninteractiveTabindex: permite desplazar con teclado una tabla ancha.
        tabIndex={0}
      >
        {element}
      </section>
    ) : (
      element
    );
  });
}

export function HelpArticle({
  article,
  hash,
  allowDestination,
  portal,
}: {
  article: Article;
  hash: string;
  allowDestination(path: string): boolean;
  portal: boolean;
}) {
  useEffect(() => {
    if (!hash) return;
    const section = article.sections.find(
      ({ anchor }) =>
        hash === `#${anchor}` || hash === `#${encodeURIComponent(anchor)}`,
    );
    if (!section) return;
    const frame = requestAnimationFrame(() => {
      const heading = document.getElementById(section.anchor);
      const details = heading?.closest('details');
      if (details) details.open = true;
      heading?.focus({ preventScroll: true });
      heading?.scrollIntoView?.({ block: 'start' });
    });
    return () => cancelAnimationFrame(frame);
  }, [article.sections, hash]);

  const destination: readonly [string, string] | undefined =
    article.id === 'account' && portal
      ? ['/auth/?view=profile', 'Ir a Perfil']
      : destinations[article.id];
  return (
    <div className={styles.articleLayout}>
      <nav className={styles.breadcrumb} aria-label="Ruta de Ayuda">
        <Link to="/help">Ayuda</Link>
        <span aria-current="page">{article.title}</span>
      </nav>
      <div className={styles.articleTitle}>
        <PageHeading title={article.title} />
      </div>
      <nav className={styles.contents} aria-label="En este artículo">
        <details>
          <summary>En este artículo</summary>
          <ul>
            {article.sections
              .filter(({ anchor }) => anchor)
              .map(({ anchor, title }) => (
                <li key={anchor}>
                  <Link to={`#${encodeURIComponent(anchor)}`}>{title}</Link>
                </li>
              ))}
          </ul>
        </details>
      </nav>
      <article className={styles.article} key={article.id}>
        {renderNodes(
          article.nodes,
          article.id === 'examples' ? article : undefined,
        )}
        {destination && allowDestination(destination[0]) && (
          <footer>
            {portal ? (
              <a href={destination[0]}>
                {destination[1]} <Icon name="next" />
              </a>
            ) : (
              <ButtonLink to={destination[0]}>
                {destination[1]} <Icon name="next" />
              </ButtonLink>
            )}
          </footer>
        )}
      </article>
    </div>
  );
}
