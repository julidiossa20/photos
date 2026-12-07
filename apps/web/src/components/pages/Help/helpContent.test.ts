import { expect, it, vi } from 'vitest';
import { compileArticle } from '../../../../helpContent';

it('conserva HTML y enlaces ejecutables como texto sin generar nodos activos', () => {
  const resolveTarget = vi.fn();
  const article = compileArticle(
    'library',
    [
      '# Fotografías',
      '',
      '## Álbum de verano',
      '',
      '<script>texto</script>',
      '',
      '<img src="local.png" onerror="texto">',
      '',
      '[enlace](javascript:texto)',
    ].join('\n'),
    resolveTarget,
  );
  expect(article.sections[1]?.anchor).toBe('álbum-de-verano');
  expect(article.nodes[1]).toEqual({
    tag: 'p',
    children: ['<script>texto</script>'],
  });
  expect(article.nodes[2]).toEqual({
    tag: 'p',
    children: ['<img src="local.png" onerror="texto">'],
  });
  expect(resolveTarget).not.toHaveBeenCalled();
});
