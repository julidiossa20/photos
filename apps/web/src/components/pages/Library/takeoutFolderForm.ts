const originals = /\.(?:jpe?g|png|mp4)$/i;

export function isFolderOriginal(name: string) {
  return originals.test(name);
}

export function appendFolderFile(body: FormData, file: File, path: string) {
  const contents =
    isFolderOriginal(file.name) || /\.json$/i.test(file.name)
      ? file
      : new Blob();
  body.append(`file:${encodeURIComponent(path)}`, contents, file.name);
}
