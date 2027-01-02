import type { MediaTimelineScope } from '@photos/shared';
import { Button } from '../../core/Button';
import { Feedback } from '../../core/Feedback';
import {
  periodLabel,
  TimelineControls,
  TimelineOverview,
  type TimelineView,
  type timelineYears,
} from './TimelineNavigation';
import timelineStyles from './TimelineNavigation.module.css';
import type { useGalleryDensity, useMediaTimeline } from './useMediaTimeline';

export function LibraryTimeline({
  period,
  mode,
  showTimeline,
  year,
  density,
  setDensity,
  active,
  years,
  undated,
  showPeriod,
  timeline,
  periods,
  position,
}: {
  period?: MediaTimelineScope;
  mode: TimelineView;
  showTimeline: (view: TimelineView, year?: string) => void;
  year?: string;
  density: ReturnType<typeof useGalleryDensity>[0];
  setDensity: ReturnType<typeof useGalleryDensity>[1];
  active?: string;
  years: ReturnType<typeof timelineYears>;
  undated: number;
  showPeriod: (period: string) => void;
  timeline: ReturnType<typeof useMediaTimeline>;
  periods: string[];
  position: number;
}) {
  return (
    <>
      {' '}
      {period && (
        <TimelineControls
          view={mode}
          setView={(next) => showTimeline(next, year)}
          density={density}
          setDensity={setDensity}
          active={active}
          years={years}
          undated={undated}
          onPeriod={showPeriod}
        />
      )}
      {period && timeline.error && (
        <Feedback error>
          {timeline.error}{' '}
          <Button variant="secondary" onClick={timeline.reload}>
            Reintentar cronología
          </Button>
        </Feedback>
      )}
      {period &&
        mode !== 'photos' &&
        (timeline.summary ? (
          periods.length ? (
            <TimelineOverview
              years={years}
              year={year}
              view={mode}
              undated={undated}
              onYear={(value) => showTimeline('months', value)}
              onPeriod={showPeriod}
            />
          ) : (
            <Feedback>Tu biblioteca está vacía.</Feedback>
          )
        ) : (
          !timeline.error && <Feedback>Cargando cronología…</Feedback>
        ))}
      {period && period !== 'all' && mode === 'photos' && (
        <nav
          className={timelineStyles.neighbors}
          aria-label="Periodos cercanos"
        >
          {position > 0 && (
            <Button
              variant="subtle"
              onClick={() => showPeriod(periods[position - 1] ?? 'all')}
            >
              {periodLabel(periods[position - 1])}
            </Button>
          )}
          <Button variant="subtle" onClick={() => showPeriod('all')}>
            Todos los periodos
          </Button>
          {position >= 0 && position + 1 < periods.length && (
            <Button
              variant="subtle"
              onClick={() => showPeriod(periods[position + 1] ?? 'all')}
            >
              {periodLabel(periods[position + 1])}
            </Button>
          )}
        </nav>
      )}
    </>
  );
}
