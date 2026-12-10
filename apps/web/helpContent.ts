import { readFileSync, realpathSync } from 'node:fs';
import { isAbsolute, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import MarkdownIt from 'markdown-it';
import { normalizePath, type Plugin } from 'vite';
import { validateHelpTopics } from './src/components/pages/Help/helpTopics.ts';
import {
  type HelpArticle,
  type HelpArticleId,
  type HelpElement,
  type HelpNode,
  type HelpSection,
  helpArticleIds,
  helpTags,
} from './src/components/pages/Help/helpTypes.ts';

const moduleId = 'virtual:photos-help';
const guide = fileURLToPath(new URL('../../docs/user-guide/', import.meta.url));
const evidence = fileURLToPath(
  new URL('../../docs/evidence/', import.meta.url),
);
const assets = 'virtual:photos-help-image:';
const repositoryDocs = 'https://github.com/julidiossa20/photos/blob/main/docs/';
const technicalDocs = new Set(['backup.md', 'imports.md', 'security.md']);
const markdown = new MarkdownIt({
  html: false,
  linkify: false,
  typographer: false,
});
type Token = ReturnType<typeof markdown.parse>[number];
const tags: ReadonlySet<string> = new Set(helpTags);

function nodeText(nodes: HelpNode[]): string {
  return nodes
    .map((node) =>
      typeof node === 'string'
        ? node
        : (node.alt ?? nodeText(node.children ?? [])),
    )
    .join('');
}

function headingId(text: string) {
  return text
    .toLowerCase()
    .trim()
    .replace(/[^\p{L}\p{M}\p{N}\s_-]/gu, '')
    .replace(/\s/g, '-');
}

export function compileArticle(
  id: HelpArticleId,
  source: string,
  resolveTarget: (url: string, image: boolean) => string,
): HelpArticle {
  const [heading, content, closing, ...body] = markdown.parse(source, {});
  if (
    heading?.tag !== 'h1' ||
    !content?.content ||
    closing?.type !== 'heading_close'
  )
    throw new Error(`${id}.md necesita un título principal.`);
  const anchors = new Set<string>();

  function parse(tokens: Token[]) {
    const root: HelpNode[] = [];
    const stack: HelpNode[][] = [root];
    for (const [index, token] of tokens.entries()) {
      const current = stack.at(-1);
      if (!current) throw new Error('Estructura de Markdown incompleta.');
      if (token.type === 'inline') current.push(...parse(token.children ?? []));
      else if (token.type === 'text' || token.type === 'softbreak')
        current.push(token.type === 'softbreak' ? '\n' : token.content);
      else if (token.type === 'code_inline')
        current.push({
          tag: id === 'shortcuts' ? 'kbd' : 'code',
          children: [token.content],
        });
      else if (token.type === 'fence' || token.type === 'code_block')
        current.push({
          tag: 'pre',
          children: [{ tag: 'code', children: [token.content] }],
        });
      else if (token.type === 'hardbreak') current.push({ tag: 'br' });
      else if (token.nesting === -1) stack.pop();
      else {
        if (!tags.has(token.tag))
          throw new Error(
            `Elemento de ayuda no permitido en ${id}: ${token.type}.`,
          );
        const node: HelpElement = { tag: token.tag as HelpElement['tag'] };
        if (token.type === 'heading_open') {
          node.id = headingId(tokens[index + 1]?.content ?? '');
          if (!node.id || anchors.has(node.id))
            throw new Error(`Encabezado sin ancla única en ${id}.md.`);
          anchors.add(node.id);
        }
        if (node.tag === 'a')
          node.target = resolveTarget(
            String(token.attrGet('href') ?? ''),
            false,
          );
        if (node.tag === 'img') {
          node.target = resolveTarget(String(token.attrGet('src') ?? ''), true);
          node.alt = token.content.trim();
          if (!node.alt) throw new Error(`Imagen sin descripción en ${id}.md.`);
        }
        const start = node.tag === 'ol' && token.attrGet('start');
        if (start) node.start = Number(start);
        current.push(node);
        if (token.nesting === 1) {
          node.children = [];
          stack.push(node.children);
        }
      }
    }
    return root;
  }

  const nodes = parse(body);
  const first = nodes[0];
  if (
    first &&
    typeof first !== 'string' &&
    first.tag === 'p' &&
    first.children?.length === 1 &&
    typeof first.children[0] !== 'string' &&
    first.children[0]?.target === '/help'
  )
    nodes.shift();
  const intro = nodes.find(
    (node) => typeof node !== 'string' && node.tag === 'p',
  );
  const description = intro ? nodeText([intro]).trim() : '';
  const sections: HelpSection[] = [
    { anchor: '', title: content.content, text: '' },
  ];
  for (const node of nodes) {
    if (typeof node !== 'string' && node.id)
      sections.push({ anchor: node.id, title: nodeText([node]), text: '' });
    else {
      const section = sections.at(-1);
      if (section) section.text += ` ${nodeText([node])}`;
    }
  }
  const articleNodes: HelpNode[] = [];
  let details: HelpNode[] | undefined;
  for (const node of nodes) {
    if (typeof node !== 'string' && node.tag === 'h2') details = undefined;
    if (
      typeof node !== 'string' &&
      node.tag === 'h3' &&
      nodeText([node]).startsWith('Detalles')
    ) {
      details = [{ ...node, tag: 'summary' }];
      articleNodes.push({ tag: 'details', children: details });
    } else (details ?? articleNodes).push(node);
  }
  return {
    id,
    title: content.content,
    description,
    nodes: articleNodes,
    sections,
  };
}

function confined(root: string, child: string) {
  const path = realpathSync(child);
  const location = relative(realpathSync(root), path);
  if (
    isAbsolute(location) ||
    location === '..' ||
    location.startsWith(`..${sep}`)
  )
    throw new Error('Recurso de ayuda fuera de su directorio permitido.');
  return path;
}

export function helpContent(): Plugin {
  const captures = new Map<string, string>();
  const known = new Set<string>(helpArticleIds);
  return {
    name: 'photos-help',
    resolveId(id) {
      if (id === moduleId) return `\0${id}`;
      if (id.startsWith(assets)) {
        const path = captures.get(id);
        if (path) return `${normalizePath(path)}?no-inline`;
      }
    },
    load(id) {
      if (id !== `\0${moduleId}`) return;
      captures.clear();
      const links: { article: string; fragment: string }[] = [];
      const articles = helpArticleIds.map((articleId) => {
        const source = confined(guide, resolve(guide, `${articleId}.md`));
        this.addWatchFile(source);
        return compileArticle(
          articleId,
          readFileSync(source, 'utf8'),
          (url, image) => {
            const [name = '', fragment = ''] = decodeURI(url).split('#', 2);
            if (
              /^\.\.\/evidence\/[a-z\d/-]+\.(?:png|webp|jpe?g)$/i.test(name) &&
              !fragment
            ) {
              const file = confined(evidence, resolve(guide, name));
              const key = `${assets}${name}`;
              captures.set(key, file);
              return key;
            }
            if (!image) {
              if (name === 'README.md' && !fragment) return '/help';
              const slug = name ? name.replace(/\.md$/, '') : articleId;
              if (known.has(slug) && (!name || name === `${slug}.md`)) {
                if (fragment) links.push({ article: slug, fragment });
                return `/help/${slug}${fragment ? `#${encodeURIComponent(fragment)}` : ''}`;
              }
              if (name.startsWith('../') && technicalDocs.has(name.slice(3)))
                return `${repositoryDocs}${name.slice(3)}${fragment ? `#${encodeURIComponent(fragment)}` : ''}`;
            }
            throw new Error(
              `Recurso de ayuda no permitido en ${articleId}.md: ${url}`,
            );
          },
        );
      });
      for (const { article, fragment } of links)
        if (
          !articles
            .find(({ id: slug }) => slug === article)
            ?.sections.some(({ anchor }) => anchor === fragment)
        )
          throw new Error(`Ancla de ayuda inexistente: ${article}#${fragment}`);
      validateHelpTopics(articles);
      const images = [...captures.keys()];
      return [
        ...images.map(
          (key, index) => `import capture${index} from ${JSON.stringify(key)};`,
        ),
        `export const images = {${images.map((key, index) => `${JSON.stringify(key)}:capture${index}`).join(',')}};`,
        `export const articles = ${JSON.stringify(articles)};`,
      ].join('\n');
    },
  };
}
