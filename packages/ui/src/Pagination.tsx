import { Button } from './Button';
import styles from './Pagination.module.css';

export function Pagination({
  offset,
  nextOffset,
  pageSize = 30,
  onPage,
  summary,
}: {
  offset: number;
  nextOffset: number | null;
  pageSize?: number;
  onPage(value: number): void;
  summary?: string;
}) {
  const previous = Math.max(0, offset - pageSize);
  return (
    <nav className={styles.pagination} aria-label="Paginación de resultados">
      {offset > 0 && (
        <Button variant="secondary" onClick={() => onPage(previous)}>
          Anterior
        </Button>
      )}
      {summary && <span className={styles.summary}>{summary}</span>}
      {nextOffset !== null && (
        <Button variant="secondary" onClick={() => onPage(nextOffset)}>
          Siguiente
        </Button>
      )}
    </nav>
  );
}
