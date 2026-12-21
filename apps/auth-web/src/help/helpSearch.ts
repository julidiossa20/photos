import type { HelpArticle } from './helpTypes';

function normalize(value: string) {
  return value
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

export function searchHelp(articles: HelpArticle[], query: string) {
  const terms = normalize(query).split(' ').filter(Boolean);
  const specific = terms.filter((word) => !commonWords.has(word));
  const words = [...new Set(specific.length ? specific : terms)];
  if (!words.length) return [];
  return articles
    .flatMap((article) => {
      const title = normalize(article.title);
      const best = article.sections
        .map((section) => {
          const heading = normalize(section.title);
          const text = normalize(section.text);
          let score = 0;
          for (const word of words) {
            const alternatives = synonyms.find((group) =>
              group.includes(word),
            ) ?? [word];
            if (heading.includes(word)) score += 7;
            else if (alternatives.some((term) => heading.includes(term)))
              score += 5;
            else if (alternatives.some((term) => text.includes(term)))
              score += 2;
            else if (alternatives.some((term) => title.includes(term))) score++;
            else return null;
          }
          return { section, score };
        })
        .sort((left, right) => (right?.score ?? 0) - (left?.score ?? 0))[0];
      return best ? [{ article, ...best }] : [];
    })
    .sort((left, right) => right.score - left.score);
}

const commonWords = new Set([
  'a',
  'al',
  'como',
  'de',
  'del',
  'el',
  'en',
  'la',
  'las',
  'lo',
  'los',
  'mi',
  'mis',
  'para',
  'puedo',
  'que',
  'quiero',
  'un',
  'una',
  'unos',
  'y',
]);
const synonyms = [
  ['foto', 'fotos', 'fotografia', 'fotografias', 'recuerdo', 'recuerdos'],
  ['borrar', 'eliminar', 'papelera'],
  ['cambiar', 'corregir', 'editar'],
  ['recuperar', 'restaurar', 'desarchivar'],
];
