function rows(text: string) {
  const delimiter = text.split('\n', 1)[0]?.includes(';') ? ';' : ',';
  const result: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let index = 0; index < text.length && result.length < 100; index++) {
    const character = text[index];
    if (character === '"') {
      if (quoted && text[index + 1] === '"') {
        cell += '"';
        index++;
      } else if (quoted || cell === '') quoted = !quoted;
      else cell += character;
    } else if (!quoted && character === delimiter) {
      row.push(cell);
      cell = '';
    } else if (!quoted && character === '\n') {
      row.push(cell.replace(/\r$/, ''));
      result.push(row);
      row = [];
      cell = '';
    } else cell += character;
  }
  if (result.length < 100 && (row.length || cell)) result.push([...row, cell]);
  return result;
}

export function TextPreview({
  content,
  csv,
}: {
  content: string;
  csv: boolean;
}) {
  if (!csv) return <pre className="documents-text">{content}</pre>;
  const records = rows(content);
  return (
    <div className="documents-text">
      {records.length === 100 && (
        <p>
          Se muestran hasta 100 filas. Descarga el original para abrirlo
          completo.
        </p>
      )}
      <table aria-label="Contenido del CSV">
        <tbody>
          {records.map((record, index) => (
            <tr key={index}>
              {record.map((cell, column) => (
                <td key={column}>{cell}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
