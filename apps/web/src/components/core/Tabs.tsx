import styles from './Tabs.module.css';

export function Tabs<T extends string>({
  items,
  selected,
  onChange,
  id,
  label,
}: {
  items: readonly T[];
  selected: T;
  onChange(value: T): void;
  id: string;
  label: string;
}) {
  return (
    <div role="tablist" aria-label={label} className={styles.tabs}>
      {items.map((item, index) => (
        <button
          key={item}
          type="button"
          role="tab"
          id={`${id}-${index}`}
          aria-controls={`${id}-panel`}
          aria-selected={selected === item}
          tabIndex={selected === item ? 0 : -1}
          onClick={() => onChange(item)}
          onKeyDown={(event) => {
            const step =
              event.key === 'ArrowLeft'
                ? -1
                : event.key === 'ArrowRight'
                  ? 1
                  : 0;
            if (!step && event.key !== 'Home' && event.key !== 'End') return;
            event.preventDefault();
            const next =
              event.key === 'Home'
                ? 0
                : event.key === 'End'
                  ? items.length - 1
                  : (index + step + items.length) % items.length;
            const item = items[next];
            if (item) onChange(item);
            event.currentTarget.parentElement
              ?.querySelectorAll('button')
              [next]?.focus();
          }}
        >
          {item}
        </button>
      ))}
    </div>
  );
}
