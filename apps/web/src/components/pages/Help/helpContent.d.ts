declare module 'virtual:photos-help' {
  export const articles: import('./helpTypes').HelpArticle[];
  export const images: Record<string, string>;
}
