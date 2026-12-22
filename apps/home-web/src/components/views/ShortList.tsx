export function ShortList({
  items,
  empty,
}: {
  items: string[];
  empty: string;
}) {
  return items.length ? (
    <ul className="home-list">
      {items.map((entry, index) => (
        <li key={`${entry}-${index}`}>{entry}</li>
      ))}
    </ul>
  ) : (
    <p className="home-muted">{empty}</p>
  );
}
