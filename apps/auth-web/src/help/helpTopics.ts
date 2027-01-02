import type { HelpArticle, HelpElement, HelpNode } from './helpTypes.ts';

export const helpGoals = [
  {
    title: 'Asignar acceso a una aplicación',
    icon: 'settings',
    article: 'authentication',
    anchor: 'asignar-aplicaciones',
  },
  {
    title: 'Planificar las comidas de la semana',
    icon: 'calendar',
    article: 'home',
    anchor: 'planificar-comidas',
  },
  {
    title: 'Guardar documentos',
    icon: 'upload',
    article: 'documents',
    anchor: 'subir-e-importar-documentos',
  },
  {
    title: 'Administrar cuentas familiares',
    icon: 'settings',
    article: 'family',
    anchor: 'administrar-recuerdos-y-cuentas',
  },
  {
    title: 'Enviar una aportación',
    icon: 'photos',
    article: 'family',
    anchor: 'enviar-una-aportación',
  },
  {
    title: 'Solicitar que retiren una fotografía',
    icon: 'trash',
    article: 'family',
    anchor: 'solicitar-que-retiren-una-fotografía',
  },
  {
    title: 'Revisar el almacenamiento',
    icon: 'archive',
    article: 'storage',
    anchor: 'consultar-el-espacio-y-verificar-un-original',
  },
  {
    title: 'Guardar mis recuerdos',
    icon: 'upload',
    article: 'imports',
    anchor: 'subir-archivos-sueltos',
  },
  {
    title: 'Instalar Photos en Android',
    icon: 'phone',
    article: 'android',
    anchor: 'instalar-photos-en-android',
  },
  {
    title: 'Respaldar las fotos del teléfono',
    icon: 'upload',
    article: 'android',
    anchor: 'respaldar-automáticamente-las-fotos-del-teléfono',
  },
  {
    title: 'Encontrar una foto',
    icon: 'search',
    article: 'library',
    anchor: 'explorar-y-encontrar-recuerdos',
  },
  {
    title: 'Crear un álbum',
    icon: 'albums',
    article: 'albums',
    anchor: 'crear-un-álbum',
  },
  {
    title: 'Guardar una búsqueda',
    icon: 'search',
    article: 'albums',
    anchor: 'guardar-un-álbum-inteligente',
  },
  {
    title: 'Encontrar fotos en el mapa',
    icon: 'pin',
    article: 'places',
    anchor: 'explorar-fotos-en-el-mapa',
  },
  {
    title: 'Organizar mis fotos',
    icon: 'check',
    article: 'organize',
    anchor: 'revisión-rápida',
  },
  {
    title: 'Comparar fotos similares',
    icon: 'photos',
    article: 'organize',
    anchor: 'comparar-y-agrupar-fotos',
  },
  {
    title: 'Corregir una fecha',
    icon: 'calendar',
    article: 'metadata',
    anchor: 'cambiar-la-fecha-de-una-foto',
  },
  {
    title: 'Recuperar una foto',
    icon: 'archive',
    article: 'library',
    anchor: 'recuperar-una-foto',
  },
] as const;

const featuredExamples = [
  'organizar-800-fotos-de-unas-vacaciones',
  'clasificar-recuerdos-familiares',
  'fechar-fotografías-escaneadas',
];

export function isFeaturedExample(anchor: string) {
  return featuredExamples.includes(anchor);
}

const guidedSections: Partial<Record<HelpArticle['id'], readonly string[]>> = {
  examples: featuredExamples,
  authentication: ['entrar-y-elegir-una-aplicación', 'asignar-aplicaciones'],
  documents: ['subir-e-importar-documentos', 'leer-y-descargar'],
  home: [
    'planificar-comidas',
    'guardar-una-receta-y-su-foto',
    'preparar-la-lista-de-compras',
    'pagar-y-dar-seguimiento-a-facturas',
    'organizar-monedas',
    'gestionar-cuentas-y-transferencias',
    'registrar-y-corregir-pagos-de-deuda',
  ],
};

export function isGuidedSection(article: HelpArticle['id'], anchor: string) {
  return guidedSections[article]?.includes(anchor) ?? false;
}

export function exampleParts(nodes: HelpNode[], anchor: string) {
  const start = nodes.findIndex(
    (node) => typeof node !== 'string' && node.id === anchor,
  );
  if (start < 0) return;
  const body: HelpElement[] = [];
  for (const node of nodes.slice(start + 1)) {
    if (typeof node === 'string') continue;
    if (node.tag === 'h2') break;
    body.push(node);
  }
  const list = body.find((node) => node.tag === 'ol');
  const steps = list?.children?.filter(
    (node): node is HelpElement =>
      typeof node !== 'string' && node.tag === 'li',
  );
  const result = list && body[body.indexOf(list) + 1];
  const cover = body.find((node) =>
    node.children?.some(
      (child) => typeof child !== 'string' && child.tag === 'img',
    ),
  );
  const image = cover?.children?.find(
    (node): node is HelpElement =>
      typeof node !== 'string' && node.tag === 'img',
  );
  const description = body[0]?.children?.find(
    (node) => typeof node === 'string',
  );
  if (list && steps?.length && result?.tag === 'p')
    return { list, steps, result, image, cover, description };
}

export function validateHelpTopics(articles: HelpArticle[]) {
  for (const goal of helpGoals)
    if (
      !articles
        .find(({ id }) => id === goal.article)
        ?.sections.some(({ anchor }) => anchor === goal.anchor)
    )
      throw new Error(
        `La tarea «${goal.title}» necesita un apartado de ayuda.`,
      );
  for (const [id, anchors] of Object.entries(guidedSections)) {
    const article = articles.find((item) => item.id === id);
    for (const anchor of anchors) {
      const parts = article && exampleParts(article.nodes, anchor);
      if (!parts || (id === 'examples' && !parts.image))
        throw new Error(`El ejemplo ${anchor} necesita pasos y resultado.`);
    }
  }
}
