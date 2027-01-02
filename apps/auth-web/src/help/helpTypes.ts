export const helpArticleIds = [
  'account',
  'android',
  'authentication',
  'library',
  'places',
  'albums',
  'metadata',
  'organize',
  'imports',
  'storage',
  'family',
  'documents',
  'home',
  'examples',
  'shortcuts',
  'faq',
] as const;

export type HelpArticleId = (typeof helpArticleIds)[number];

export const helpTags = [
  'p',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'ul',
  'ol',
  'li',
  'blockquote',
  'table',
  'thead',
  'tbody',
  'tr',
  'th',
  'td',
  'strong',
  'em',
  's',
  'code',
  'pre',
  'a',
  'img',
  'br',
  'hr',
] as const;

export type HelpElement = {
  tag: (typeof helpTags)[number] | 'details' | 'summary' | 'kbd';
  children?: HelpNode[];
  id?: string;
  start?: number;
  target?: string;
  alt?: string;
};
export type HelpNode = string | HelpElement;
export type HelpSection = { anchor: string; title: string; text: string };
export type HelpArticle = {
  id: HelpArticleId;
  title: string;
  description: string;
  nodes: HelpNode[];
  sections: HelpSection[];
};
