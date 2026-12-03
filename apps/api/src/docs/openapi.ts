import {
  API_PREFIX,
  loginSchema,
  refreshSchema,
  registerSchema,
} from '@photos/shared';
import { z } from 'zod';

function response(description: string, schema?: object) {
  return schema
    ? { description, content: { 'application/json': { schema } } }
    : { description };
}
const error = response('Error de la API', {
  $ref: '#/components/schemas/ApiFailure',
});
const status = (value: string) => ({
  type: 'object',
  required: ['status'],
  properties: { status: { const: value } },
});
const session = response('Sesión Android', {
  $ref: '#/components/schemas/AndroidTokens',
});

const authPaths = Object.fromEntries(
  ['web', 'android'].flatMap((channel) =>
    (['register', 'login', 'refresh', 'logout'] as const).map((action) => {
      const schema =
        action === 'register'
          ? registerSchema
          : action === 'login'
            ? loginSchema
            : channel === 'android'
              ? refreshSchema
              : undefined;
      const tokens =
        channel === 'android' && (action === 'login' || action === 'refresh');
      return [
        `/auth/${channel}/${action}`,
        {
          post: {
            summary: `${action} (${channel})`,
            tags: ['Sesiones'],
            ...(channel === 'web'
              ? {
                  parameters: [
                    {
                      name: 'X-CSRF-Protection',
                      in: 'header',
                      required: true,
                      schema: { const: '1' },
                    },
                  ],
                }
              : {}),
            ...(channel === 'web' && action === 'refresh'
              ? { security: [{ webRefresh: [] }] }
              : {}),
            ...(schema
              ? {
                  requestBody: {
                    required: true,
                    content: {
                      'application/json': {
                        schema: z.toJSONSchema(schema, { io: 'input' }),
                      },
                    },
                  },
                }
              : {}),
            responses: {
              [tokens ? '200' : '204']: tokens
                ? session
                : response('Solicitud procesada'),
              '400': error,
              '401': error,
              '403': error,
              '429': error,
              default: error,
            },
          },
        },
      ];
    }),
  ),
);

const protectedEndpoint = (summary: string, result: object) => ({
  get: {
    summary,
    tags: ['Usuarios'],
    security: [{ webSession: [] }, { androidBearer: [] }],
    responses: { '200': result, '401': error, '403': error, default: error },
  },
});

export const openApi = {
  openapi: '3.1.0',
  info: { title: 'Photos API', version: '1.0.0' },
  servers: [{ url: API_PREFIX }],
  paths: {
    ...authPaths,
    '/health': {
      get: {
        summary: 'Proceso en ejecución',
        responses: { '200': response('OK', status('ok')) },
      },
    },
    '/ready': {
      get: {
        summary: 'Base de datos y almacenamiento configurado disponibles',
        responses: { '200': response('Lista', status('ready')), '503': error },
      },
    },
    '/users/me': protectedEndpoint(
      'Perfil de la cuenta actual',
      response('Perfil', { $ref: '#/components/schemas/UserProfile' }),
    ),
    '/users/admin': protectedEndpoint(
      'Comprobar el rol ADMIN',
      response('Acceso autorizado', status('authorized')),
    ),
  },
  components: {
    securitySchemes: {
      webSession: { type: 'apiKey', in: 'cookie', name: 'photos_access' },
      webRefresh: { type: 'apiKey', in: 'cookie', name: 'photos_refresh' },
      androidBearer: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' },
    },
    schemas: {
      AndroidTokens: {
        type: 'object',
        required: ['accessToken', 'refreshToken'],
        properties: {
          accessToken: { type: 'string' },
          refreshToken: { type: 'string' },
        },
      },
      UserProfile: {
        type: 'object',
        required: ['id', 'email', 'name', 'role', 'createdAt'],
        properties: {
          id: { type: 'string', format: 'uuid' },
          email: { type: 'string', format: 'email' },
          name: { type: 'string' },
          role: { enum: ['USER', 'ADMIN'] },
          createdAt: { type: 'string', format: 'date-time' },
        },
      },
      ApiFailure: {
        type: 'object',
        required: ['error'],
        properties: {
          error: {
            type: 'object',
            required: ['code', 'message', 'requestId'],
            properties: {
              code: { type: 'string' },
              message: { type: 'string' },
              requestId: { type: 'string' },
            },
          },
        },
      },
    },
  },
};
