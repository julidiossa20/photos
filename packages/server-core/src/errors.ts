export class HttpError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public issues?: { path: (string | number)[]; message: string }[],
  ) {
    super(message);
  }
}
export function unauthorized() {
  return new HttpError(401, 'UNAUTHORIZED', 'Credenciales o sesión inválidas.');
}
