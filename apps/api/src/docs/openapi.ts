import {
  API_PREFIX,
  addToAlbumsSchema,
  albumInputSchema,
  albumUpdateSchema,
  androidBuilderHeartbeatSchema,
  androidBuilderPairSchema,
  androidBuildFailureSchema,
  androidBuildProgressSchema,
  androidIdentityExportSchema,
  androidIdentityUpdateSchema,
  androidReleaseFieldsSchema,
  androidReleaseManifestSchema,
  changePasswordSchema,
  folderInputSchema,
  folderUpdateSchema,
  loginSchema,
  mapSettingsSchema,
  mediaAreaSchema,
  mediaFormats,
  mediaOrigins,
  mediaPeriodSchema,
  mediaTagInputSchema,
  mediaTimelineSchema,
  mediaTimelineScopeSchema,
  mediaTimelineTimeSchema,
  mediaUpdateSchema,
  mediaViews,
  metadataBatchSchema,
  metadataReviewSchema,
  organizationMoveSchema,
  organizationNeeds,
  organizationSorts,
  photoGroupInputSchema,
  photoGroupKinds,
  photoRepresentativeSchema,
  presentationAllMatchesSchema,
  presentationMatchQuerySchema,
  presentationSchema,
  presentationSortSchema,
  refreshSchema,
  registerSchema,
  reviewStates,
  reviewUpdateSchema,
  tagRemovalSchema,
  uploadChunkBytes,
  uploadSessionInputSchema,
  uploadTargets,
} from '@photos/shared';
import { z } from 'zod';
import { archiveManifest } from '../modules/imports/archive-preparation.js';
import { importDestinationFields } from '../modules/imports/import-destinations.js';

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
const uploadSessionId = {
  name: 'id',
  in: 'path',
  required: true,
  schema: { type: 'string', format: 'uuid' },
};
const uploadResult = {
  type: 'object',
  required: ['target'],
  properties: {
    target: { enum: [...uploadTargets] },
    id: { type: 'string', format: 'uuid' },
    pending: { type: 'boolean' },
    reused: { type: 'boolean' },
    snapshotPending: { type: 'boolean' },
    existing: { type: 'boolean' },
    duplicate: { type: 'boolean' },
    rejected: { type: 'boolean' },
    processing: { enum: ['pending', 'running', 'ready', 'failed', 'review'] },
  },
};
const uploadSession = {
  type: 'object',
  required: ['id', 'offset', 'size', 'chunkSize', 'status', 'expiresAt'],
  properties: {
    id: { type: 'string', format: 'uuid' },
    offset: { type: 'integer', minimum: 0 },
    size: { type: 'integer', minimum: 1 },
    chunkSize: { const: uploadChunkBytes },
    status: { enum: ['open', 'processing', 'completed', 'failed'] },
    expiresAt: { type: 'string', format: 'date-time' },
    result: uploadResult,
  },
};
const uploadCompletion = {
  type: 'object',
  required: ['status'],
  properties: {
    status: { enum: ['completed', 'processing'] },
    duplicate: { type: 'boolean' },
    rejected: { type: 'boolean' },
    result: uploadResult,
  },
};
const androidManifest = z.toJSONSchema(androidReleaseManifestSchema);
const androidFieldsSchema = z.toJSONSchema(androidReleaseFieldsSchema, {
  io: 'input',
}) as { required?: string[]; properties?: object };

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
            ...(action === 'register'
              ? {
                  description:
                    'El correo administrativo configurado activa al único administrador o actualiza su contraseña con la clave configurada en el servidor.',
                }
              : {}),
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
              ...(action === 'register' ? { '409': error } : {}),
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

const collectionSecurity = [{ webSession: [] }, { androidBearer: [] }];
const builderRunnerSecurity = [{ builderRunner: [] }];
const builderJobId = {
  name: 'id',
  in: 'path',
  required: true,
  schema: { type: 'string', format: 'uuid' },
};
const jsonBody = (schema: z.ZodType) => ({
  required: true,
  content: {
    'application/json': { schema: z.toJSONSchema(schema, { io: 'input' }) },
  },
});
const releaseForm = (extra: Record<string, object> = {}) => ({
  required: true,
  content: {
    'multipart/form-data': {
      schema: {
        ...androidFieldsSchema,
        required: ['apk'],
        additionalProperties: false,
        properties: {
          ...androidFieldsSchema.properties,
          apk: { type: 'string', format: 'binary' },
          manifest: {
            type: 'string',
            description:
              'Manifiesto `photos-<versión>.release.json` (opcional).',
          },
          ...extra,
        },
      },
    },
  },
});
const builderObject = (description: string) =>
  response(description, { type: 'object' });
const collectionId = {
  name: 'id',
  in: 'path',
  required: true,
  schema: { type: 'string', format: 'uuid' },
};
function collectionMutation(
  summary: string,
  input: z.ZodType,
  status: '201' | '204' = '204',
) {
  return {
    summary,
    security: collectionSecurity,
    requestBody: {
      required: true,
      content: {
        'application/json': { schema: z.toJSONSchema(input, { io: 'input' }) },
      },
    },
    responses: {
      [status]: response(
        status === '201' ? 'Carpeta creada' : 'Cambios aplicados',
      ),
      '400': error,
      '403': error,
      '404': error,
      '409': error,
    },
  };
}

const mediaSecurity = { security: collectionSecurity, tags: ['Biblioteca'] };
const documentSecurity = { security: collectionSecurity, tags: ['Documents'] };
const documentId = {
  in: 'path',
  name: 'id',
  required: true,
  schema: { type: 'string', format: 'uuid' },
};
const photoReference = {
  id: collectionId.schema,
  title: { type: ['string', 'null'] },
  originalName: { type: 'string' },
};
const photoGroup = {
  type: 'object',
  required: ['id', 'kind', 'representativeId', 'members'],
  properties: {
    id: collectionId.schema,
    kind: { enum: photoGroupKinds },
    representativeId: { ...collectionId.schema, type: ['string', 'null'] },
    members: {
      type: 'array',
      items: {
        type: 'object',
        required: Object.keys(photoReference),
        properties: photoReference,
      },
    },
  },
};
const tagSchema = {
  type: 'object',
  required: ['id', 'name', 'count', 'revision'],
  properties: {
    id: collectionId.schema,
    name: { type: 'string' },
    count: { type: 'integer' },
    revision: { type: 'integer', minimum: 0 },
  },
};
function mediaMutation(
  summary: string,
  input: z.ZodType,
  code: 200 | 201 | 202 | 204,
  result: object,
) {
  return {
    ...mediaSecurity,
    summary,
    requestBody: {
      required: true,
      content: {
        'application/json': { schema: z.toJSONSchema(input, { io: 'input' }) },
      },
    },
    responses: {
      [code]: result,
      '400': error,
      '401': error,
      '403': error,
      '404': error,
      '409': error,
      '429': error,
    },
  };
}

const importId = {
  name: 'id',
  in: 'path',
  required: true,
  schema: { type: 'string', format: 'uuid' },
};
const importDestinations = z.strictObject(importDestinationFields);

export const openApi = {
  openapi: '3.1.0',
  info: { title: 'Photos API', version: '1.0.0' },
  servers: [{ url: API_PREFIX }],
  paths: {
    '/auth/applications': {
      get: {
        security: collectionSecurity,
        tags: ['Authentication'],
        summary: 'Aplicaciones autorizadas de la identidad efectiva',
        description:
          'El Modo Administrador habilita todas las aplicaciones. En Mi perfil se usan las concesiones personales y en representación las de la cuenta representada.',
        responses: {
          '200': response('Aplicaciones disponibles'),
          '403': error,
        },
      },
    },
    '/auth/applications/accounts': {
      get: {
        security: collectionSecurity,
        tags: ['Authentication'],
        summary:
          'Asignaciones personales por cuenta familiar, incluidos administradores',
        responses: { '200': response('Cuentas y aplicaciones'), '403': error },
      },
    },
    '/auth/applications/accounts/{id}': {
      parameters: [documentId],
      patch: {
        security: collectionSecurity,
        tags: ['Authentication'],
        summary: 'Concede o retira una aplicación',
        responses: { '204': response('Asignación guardada'), '403': error },
      },
    },
    '/home': {
      get: {
        security: collectionSecurity,
        tags: ['Home'],
        summary: 'Datos domésticos del hogar para el periodo',
        description:
          'Inicio conserva los saldos por moneda en balances y ofrece balancesByCountry, summaryByCountry y availableByCountry por país y moneda. Los filtros se aplican al resumen financiero. El menú, las compras, los pagos pendientes y la agenda siguen mostrando la actividad del hogar.',
        responses: {
          '200': response('Registros e informes de Home'),
          '403': error,
        },
      },
    },
    '/home/recipes/{id}/image': {
      parameters: [documentId],
      get: {
        security: collectionSecurity,
        tags: ['Home'],
        summary: 'Devuelve la foto de una receta de Home',
        responses: {
          '200': {
            description: 'Foto JPEG de la receta',
            content: {
              'image/jpeg': { schema: { type: 'string', format: 'binary' } },
            },
          },
          '403': error,
          '404': error,
        },
      },
    },
    '/home/bills/{id}/pay': {
      parameters: [documentId],
      post: {
        security: collectionSecurity,
        tags: ['Home'],
        summary: 'Registra el pago y crea su gasto asociado',
        responses: { '204': response('Pago registrado'), '404': error },
      },
    },
    '/home/ledger.csv': {
      get: {
        security: collectionSecurity,
        tags: ['Home'],
        summary: 'Exporta los movimientos del periodo',
        responses: { '200': response('Archivo CSV'), '403': error },
      },
    },
    '/home/reminders': {
      get: {
        security: collectionSecurity,
        tags: ['Home'],
        summary: 'Recordatorios próximos para el teléfono',
        description:
          'Solo lectura. Admite today (YYYY-MM-DD, fecha local del dispositivo) y days (1-120, por defecto 62). Devuelve version (hash de items), today, days e items con id estable, kind, category, title, body sin importes, fireAt como hora local sin zona (YYYY-MM-DDTHH:mm) y rollForward para avisos vencidos. Incluye facturas pendientes, deudas con saldo, eventos y, con acceso a Documentos, vencimientos de documentos.',
        responses: {
          '200': response('Recordatorios próximos'),
          '400': error,
          '403': error,
        },
      },
    },
    '/documents': {
      get: {
        ...documentSecurity,
        summary: 'Lista y busca documentos autorizados',
        description:
          'Admite q, folder, view, order, format, tag, dateFrom, dateTo, addedFrom, addedTo, minSize, maxSize y offset. La consulta q incluye texto extraído. La respuesta contiene items y nextOffset.',
        responses: { '200': response('Página de resultados'), '403': error },
      },
    },
    '/documents/folders': {
      get: {
        ...documentSecurity,
        summary: 'Lista carpetas documentales autorizadas',
        responses: { '200': response('Carpetas documentales') },
      },
      post: {
        ...documentSecurity,
        summary: 'Crea una carpeta documental',
        responses: {
          '201': response('Identificador de la carpeta'),
          '403': error,
        },
      },
    },
    '/documents/folders/{id}': {
      parameters: [documentId],
      patch: {
        ...documentSecurity,
        summary: 'Renombra, describe o mueve una carpeta documental',
        responses: { '204': response('Carpeta actualizada'), '409': error },
      },
    },
    '/documents/upload': {
      post: {
        ...documentSecurity,
        summary: 'Incorpora un original o presenta una aportación',
        description:
          'Envía bytes de aplicación octet-stream con X-Photos-Filename y un UUID X-Photos-Upload-Id para reintentos. La consulta admite folder (sin él, mode=inbox usa la carpeta «Bandeja de entrada»), mode, batch, batchLabel, sourcePath y preserveFolders=1.',
        requestBody: {
          required: true,
          content: {
            'application/octet-stream': {
              schema: { type: 'string', format: 'binary' },
            },
          },
        },
        responses: {
          '201': response('Original incorporado'),
          '202': response('Aportación pendiente'),
          '409': error,
          '422': error,
        },
      },
    },
    '/documents/local-imports': {
      get: {
        ...documentSecurity,
        summary: 'Lista los discos y carpetas del servidor importables',
        description:
          'Solo la cuenta TAKEOUT_INBOX_OWNER, como administradora de su biblioteca, recibe available=true, las fuentes de TAKEOUT_INBOX y sus trabajos recientes. Admite cookie web o Authorization: Bearer.',
        responses: { '200': response('Fuentes y trabajos') },
      },
      post: {
        ...documentSecurity,
        summary: 'Importa documentos desde el servidor sin modificar el origen',
        description:
          'Cuerpo JSON {sources: id[] (1-128), mode: inbox|folder, folder?: uuid, preserveFolders?: boolean, batch?: uuid}. Con Authorization: Bearer no requiere cabeceras CSRF. Responde con el trabajo creado.',
        requestBody: {
          required: true,
          content: { 'application/json': { schema: { type: 'object' } } },
        },
        responses: {
          '202': response('Importación iniciada'),
          '400': error,
          '403': error,
          '404': error,
          '409': error,
        },
      },
    },
    '/documents/local-imports/{id}': {
      parameters: [documentId],
      get: {
        ...documentSecurity,
        summary: 'Estado de una importación desde el servidor',
        description:
          'status: scanning|running|completed|failed|cancelled, totales reales y procesados de archivos y bytes, resultados y hasta 1000 rechazos.',
        responses: { '200': response('Estado del trabajo'), '404': error },
      },
    },
    '/documents/local-imports/{id}/cancel': {
      parameters: [documentId],
      post: {
        ...documentSecurity,
        summary: 'Cancela una importación desde el servidor',
        responses: { '202': response('Cancelación solicitada'), '404': error },
      },
    },
    '/documents/local-imports/{id}/resume': {
      parameters: [documentId],
      post: {
        ...documentSecurity,
        summary: 'Reanuda una importación cancelada o fallida',
        description:
          'Recorre de nuevo las mismas fuentes con el mismo lote; los archivos ya importados no se repiten.',
        responses: {
          '202': response('Importación reanudada'),
          '404': error,
          '409': error,
        },
      },
    },
    '/documents/batch': {
      patch: {
        ...documentSecurity,
        summary: 'Actualiza hasta 100 documentos en una transacción',
        responses: { '204': response('Selección actualizada') },
      },
    },
    '/documents/{id}': {
      parameters: [documentId],
      get: {
        ...documentSecurity,
        summary: 'Consulta la ficha documental',
        responses: { '200': response('Ficha documental'), '404': error },
      },
      patch: {
        ...documentSecurity,
        summary: 'Actualiza datos, favoritos o estado del documento',
        responses: { '204': response('Documento actualizado') },
      },
    },
    '/documents/{id}/history': {
      parameters: [documentId],
      get: {
        ...documentSecurity,
        summary: 'Lista acciones e identidades del historial',
        responses: { '200': response('Historial visible') },
      },
    },
    '/documents/{id}/original': {
      parameters: [documentId],
      get: {
        ...documentSecurity,
        summary: 'Descarga el archivo original autorizado',
        responses: { '200': response('Archivo adjunto'), '404': error },
      },
    },
    '/documents/{id}/pages/{page}': {
      parameters: [
        documentId,
        {
          in: 'path',
          name: 'page',
          required: true,
          schema: { type: 'integer', minimum: 1, maximum: 100 },
        },
      ],
      get: {
        ...documentSecurity,
        summary: 'Abre una página de la vista previa autorizada',
        responses: { '200': response('Imagen'), '404': error },
      },
    },
    '/family': {
      get: {
        ...mediaSecurity,
        summary: 'Consultar rol, identidad efectiva y contexto de la sesión',
        responses: {
          '200': response('Acceso familiar'),
          '401': error,
          '403': error,
        },
      },
    },
    '/family/mode': {
      patch: {
        ...mediaSecurity,
        summary: 'Cambiar el modo efectivo de esta sesión administrativa',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['admin'],
                properties: {
                  admin: { type: 'boolean' },
                  userId: { type: 'string', format: 'uuid' },
                },
                additionalProperties: false,
              },
            },
          },
        },
        responses: {
          '204': response('Modo guardado'),
          '403': error,
          '409': error,
        },
      },
    },
    '/family/mode/accounts': {
      get: {
        ...mediaSecurity,
        summary:
          'Buscar cuentas familiares activas que el administrador puede representar',
        parameters: [
          {
            name: 'q',
            in: 'query',
            schema: { type: 'string', maxLength: 120 },
          },
        ],
        responses: {
          '200': response('Cuentas con identificador, nombre y correo'),
          '403': error,
          '409': error,
        },
      },
    },
    '/family/accounts': {
      get: {
        ...mediaSecurity,
        summary: 'Consultar cuentas, tareas pendientes e historial',
        responses: { '200': response('Centro de control'), '403': error },
      },
    },
    '/family/accounts/{id}/access': {
      parameters: [collectionId],
      get: {
        ...mediaSecurity,
        summary: 'Consultar permisos y visibilidad efectiva en Mi perfil',
        responses: {
          '200': response('Permisos por carpeta y total visible'),
          '403': error,
        },
      },
      patch: {
        ...mediaSecurity,
        summary: 'Cambiar permisos de un usuario por carpeta principal',
        responses: {
          '204': response('Permisos guardados'),
          '400': error,
          '403': error,
          '404': error,
        },
      },
    },
    '/family/folders/{id}/access': {
      parameters: [collectionId],
      get: {
        ...mediaSecurity,
        summary: 'Consultar las personas autorizadas de una carpeta principal',
        responses: {
          '200': response('Personas y niveles'),
          '403': error,
          '404': error,
        },
      },
      patch: {
        ...mediaSecurity,
        summary: 'Guardar los niveles de las personas de una carpeta principal',
        responses: {
          '204': response('Permisos guardados'),
          '400': error,
          '403': error,
          '404': error,
        },
      },
    },
    '/family/contributions': {
      get: {
        ...mediaSecurity,
        summary: 'Listar las aportaciones pendientes de revisión',
        responses: { '200': response('Página de aportaciones'), '403': error },
      },
    },
    '/family/contributions/review': {
      post: {
        ...mediaSecurity,
        summary: 'Aprobar o rechazar un lote de aportaciones',
        responses: {
          '204': response('Decisiones guardadas'),
          '403': error,
          '404': error,
          '409': error,
        },
      },
    },
    '/family/my-contributions': {
      get: {
        ...mediaSecurity,
        summary: 'Consultar el estado de las aportaciones propias',
        responses: {
          '200': response('Página de aportaciones propias'),
          '401': error,
        },
      },
    },
    '/family/my-removals': {
      get: {
        ...mediaSecurity,
        summary: 'Consultar las solicitudes de eliminación propias',
        responses: { '200': response('Solicitudes propias'), '401': error },
      },
    },
    '/family/removals': {
      get: {
        ...mediaSecurity,
        summary: 'Listar solicitudes de eliminación pendientes',
        responses: { '200': response('Solicitudes pendientes'), '403': error },
      },
    },
    '/family/removals/{id}/references': {
      parameters: [collectionId],
      get: {
        ...mediaSecurity,
        summary: 'Consultar todas las referencias antes de decidir',
        responses: {
          '200': response('Carpetas y álbumes con la foto'),
          '403': error,
          '404': error,
        },
      },
    },
    '/family/removals/{id}': {
      parameters: [collectionId],
      post: {
        ...mediaSecurity,
        summary: 'Rechazar, retirar referencias elegidas o enviar a Papelera',
        responses: {
          '204': response('Decisión guardada'),
          '403': error,
          '404': error,
          '409': error,
        },
      },
    },
    '/family/references': {
      post: {
        ...mediaSecurity,
        summary: 'Publicar recuerdos en una o varias carpetas principales',
        responses: {
          '204': response('Referencias publicadas'),
          '403': error,
          '404': error,
        },
      },
    },
    '/media/{id}/request-removal': {
      parameters: [collectionId],
      post: {
        ...mediaSecurity,
        summary: 'Solicitar eliminación y ocultar la foto para el solicitante',
        responses: {
          '204': response('Solicitud guardada'),
          '403': error,
          '404': error,
        },
      },
    },
    ...authPaths,
    '/takeout/folder': {
      post: {
        summary: 'Preparar y analizar archivos o carpetas del navegador',
        security: [{ webSession: [] }, { androidBearer: [] }],
        requestBody: {
          required: true,
          content: {
            'multipart/form-data': {
              schema: {
                type: 'object',
                description:
                  'Un campo file:<ruta relativa codificada> por archivo.',
                additionalProperties: { type: 'string', format: 'binary' },
              },
            },
          },
        },
        responses: {
          '201': response('Preparación creada con su inventario'),
          '403': error,
          '409': error,
          '413': error,
          '422': error,
        },
      },
    },
    '/takeout/archive/prepare': {
      post: mediaMutation(
        'Crear un manifiesto de partes ZIP',
        z.strictObject({ parts: archiveManifest }),
        201,
        response('Preparación creada'),
      ),
    },
    '/takeout/archive/{id}/parts/{part}': {
      post: {
        ...mediaSecurity,
        summary: 'Recibir y verificar una parte ZIP',
        parameters: [
          importId,
          {
            name: 'part',
            in: 'path',
            required: true,
            schema: { type: 'integer', minimum: 0, maximum: 127 },
          },
        ],
        requestBody: {
          required: true,
          content: {
            'multipart/form-data': {
              schema: {
                type: 'object',
                required: ['part:0'],
                properties: { 'part:0': { type: 'string', format: 'binary' } },
              },
            },
          },
        },
        responses: {
          '204': response('Parte verificada'),
          '403': error,
          '404': error,
          '409': error,
          '413': error,
          '422': error,
          '507': error,
        },
      },
    },
    '/takeout/archive/{id}/analyze': {
      get: {
        ...mediaSecurity,
        summary:
          'Consultar el análisis en segundo plano de una transferencia propia',
        parameters: [importId],
        responses: {
          '200': response('Fase y vista previa cuando termine'),
          '404': error,
        },
      },
      post: {
        ...mediaSecurity,
        summary: 'Analizar las partes ZIP verificadas',
        parameters: [importId],
        responses: {
          '200': response('Inventario para revisión'),
          '202': response('Análisis guardado para el procesador'),
          '404': error,
          '409': error,
          '422': error,
        },
      },
    },
    '/takeout/archive/{id}/confirm': {
      post: {
        ...mediaMutation(
          'Confirmar el inventario ZIP y sus destinos',
          importDestinations,
          202,
          response('Importación iniciada'),
        ),
        parameters: [importId],
      },
    },
    '/takeout/folder/{id}/confirm': {
      post: {
        ...mediaMutation(
          'Confirmar los archivos o la carpeta y sus destinos',
          importDestinations,
          202,
          response('Importación iniciada'),
        ),
        parameters: [importId],
      },
    },
    '/media/{id}/albums': {
      get: {
        summary: 'Listar los álbumes propios que contienen el archivo',
        security: [{ webSession: [] }, { androidBearer: [] }],
        parameters: [
          {
            name: 'id',
            in: 'path',
            required: true,
            schema: { type: 'string', format: 'uuid' },
          },
          {
            name: 'details',
            in: 'query',
            schema: { enum: ['1'] },
            description: 'Incluye nombre e identificador',
          },
        ],
        responses: {
          '200': response('Álbumes del archivo', {
            anyOf: [
              { type: 'array', items: { type: 'string', format: 'uuid' } },
              {
                type: 'array',
                items: {
                  type: 'object',
                  required: ['id', 'name'],
                  properties: {
                    id: { type: 'string', format: 'uuid' },
                    name: { type: 'string' },
                  },
                },
              },
            ],
          }),
          '404': error,
        },
      },
    },
    '/users/admin/accounts': protectedEndpoint(
      'Listar cuentas familiares como administrador principal en modo Administrador',
      response('Nombre y correo de las cuentas gestionables'),
    ),
    ...Object.fromEntries(
      (
        [
          ['/users/me/password', 'Cambiar contraseña propia'],
          [
            '/users/admin/accounts/{id}/reset',
            'Restablecer contraseña de una cuenta familiar',
          ],
        ] as const
      ).map(([path, summary]) => [
        path,
        {
          post: {
            summary,
            security: [{ webSession: [] }, { androidBearer: [] }],
            ...(path.includes('{id}')
              ? {
                  parameters: [
                    {
                      name: 'id',
                      in: 'path',
                      required: true,
                      schema: { type: 'string', format: 'uuid' },
                    },
                  ],
                }
              : {}),
            requestBody: {
              required: true,
              content: {
                'application/json': {
                  schema: z.toJSONSchema(changePasswordSchema),
                },
              },
            },
            responses: {
              '204': response('Contraseña cambiada y sesiones revocadas'),
              '401': error,
              '403': error,
              '404': error,
            },
          },
        },
      ]),
    ),
    '/takeout': protectedEndpoint(
      'Consultar bandeja privada y las últimas 20 importaciones propias',
      response('Fuentes, progreso e historial persistente de Takeout'),
    ),
    '/takeout/history': {
      get: {
        ...mediaSecurity,
        summary: 'Consultar las importaciones anteriores de la cuenta',
        parameters: [
          {
            name: 'offset',
            in: 'query',
            schema: { type: 'integer', minimum: 0, maximum: 100000 },
          },
        ],
        responses: {
          '200': response(
            'Página de hasta 20 trabajos e indicador de continuación',
          ),
          '401': error,
        },
      },
    },
    '/takeout/{id}/entries': {
      get: {
        summary: 'Consultar resultados por archivo de una importación propia',
        security: [{ webSession: [] }, { androidBearer: [] }],
        parameters: [
          {
            name: 'id',
            in: 'path',
            required: true,
            schema: { type: 'string', format: 'uuid' },
          },
          {
            name: 'offset',
            in: 'query',
            schema: { type: 'integer', minimum: 0, maximum: 50000 },
          },
        ],
        responses: {
          '200': response('Página de hasta 100 entradas'),
          '401': error,
          '404': error,
        },
      },
    },
    ...Object.fromEntries(
      ['retry', 'cancel'].map((action) => [
        `/takeout/{id}/${action}`,
        {
          post: {
            summary:
              action === 'retry'
                ? 'Reintentar entradas pendientes o fallidas de una importación propia'
                : 'Solicitar la cancelación de una importación propia',
            security: [{ webSession: [] }, { androidBearer: [] }],
            parameters: [
              {
                name: 'id',
                in: 'path',
                required: true,
                schema: { type: 'string', format: 'uuid' },
              },
              {
                name: 'X-CSRF-Protection',
                in: 'header',
                description: 'Obligatoria con sesión web',
                schema: { const: '1' },
              },
            ],
            responses: {
              [action === 'retry' ? '202' : '204']:
                response('Solicitud aceptada'),
              '401': error,
              '403': error,
              '404': error,
              '409': error,
            },
          },
        },
      ]),
    ),
    ...Object.fromEntries(
      ['preview', 'start'].map((action) => [
        `/takeout/${action}`,
        {
          post: {
            summary:
              action === 'preview'
                ? 'Revisar el contenido de Takeout'
                : 'Iniciar una importación de Takeout',
            security: [{ webSession: [] }, { androidBearer: [] }],
            requestBody: {
              required: true,
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    additionalProperties: false,
                    required:
                      action === 'preview'
                        ? ['sources']
                        : ['sources', 'revision'],
                    properties: {
                      sources: {
                        type: 'array',
                        uniqueItems: true,
                        minItems: 1,
                        maxItems: 128,
                        items: { type: 'string', pattern: '^[0-9a-f]{64}$' },
                      },
                      ...(action === 'start' && {
                        ...z.toJSONSchema(importDestinations, { io: 'input' })
                          .properties,
                        revision: { type: 'string', pattern: '^[0-9a-f]{64}$' },
                      }),
                    },
                  },
                },
              },
            },
            responses: {
              [action === 'preview' ? '200' : '202']:
                response('Solicitud aceptada'),
              '403': error,
              '409': error,
              '422': error,
            },
          },
        },
      ]),
    ),
    '/auth/sessions': protectedEndpoint(
      'Listar sesiones activas propias',
      response('Sesiones activas', {
        type: 'array',
        items: {
          type: 'object',
          required: ['id', 'channel', 'expiresAt', 'current'],
          properties: {
            id: { type: 'string', format: 'uuid' },
            channel: { enum: ['web', 'android'] },
            expiresAt: { type: 'string', format: 'date-time' },
            current: { type: 'boolean' },
          },
        },
      }),
    ),
    '/auth/sessions/{id}/revoke': {
      post: {
        summary: 'Revocar una sesión remota propia',
        security: [{ webSession: [] }, { androidBearer: [] }],
        parameters: [
          {
            name: 'id',
            in: 'path',
            required: true,
            schema: { type: 'string', format: 'uuid' },
          },
        ],
        responses: {
          '204': response('Solicitud procesada'),
          '401': error,
          '403': error,
          '409': error,
        },
      },
    },
    '/media/{id}/similar': {
      get: {
        summary: 'Buscar fotos similares en la biblioteca propia',
        security: [{ webSession: [] }, { androidBearer: [] }],
        parameters: [
          {
            name: 'id',
            in: 'path',
            required: true,
            schema: { type: 'string', format: 'uuid' },
          },
        ],
        responses: {
          '200': response('Disponibilidad y coincidencias', {
            type: 'object',
            required: ['available', 'items', 'group'],
            properties: {
              available: { type: 'boolean' },
              group: { anyOf: [photoGroup, { type: 'null' }] },
              items: {
                type: 'array',
                items: {
                  type: 'object',
                  required: [
                    ...Object.keys(photoReference),
                    'possibleBurst',
                    'possibleVersion',
                    'grouped',
                  ],
                  properties: {
                    ...photoReference,
                    possibleBurst: { type: 'boolean' },
                    possibleVersion: { type: 'boolean' },
                    grouped: { type: 'boolean' },
                  },
                },
              },
            },
          }),
          '401': error,
          '404': error,
        },
      },
    },
    '/media/photo-groups': {
      get: {
        ...mediaSecurity,
        summary: 'Listar agrupaciones cuyos miembros son visibles',
        parameters: [
          { name: 'cursor', in: 'query', schema: collectionId.schema },
        ],
        responses: {
          '200': response('Página de agrupaciones', {
            type: 'object',
            required: ['items', 'nextCursor'],
            properties: {
              items: { type: 'array', items: photoGroup },
              nextCursor: { ...collectionId.schema, type: ['string', 'null'] },
            },
          }),
          '400': error,
          '401': error,
        },
      },
      post: mediaMutation(
        'Guardar la revisión manual como un grupo',
        photoGroupInputSchema,
        204,
        response('Grupo guardado'),
      ),
    },
    '/media/photo-groups/{id}': {
      patch: {
        ...mediaMutation(
          'Cambiar la foto representativa',
          photoRepresentativeSchema,
          204,
          response('Representante guardada'),
        ),
        parameters: [collectionId],
      },
    },
    '/media/photo-groups/{id}/remove': {
      post: {
        ...mediaMutation(
          'Deshacer una agrupación y conservar las fotos',
          z.strictObject({ confirm: z.uuid() }),
          204,
          response('Grupo deshecho'),
        ),
        parameters: [collectionId],
      },
    },
    '/albums': {
      get: {
        summary: 'Listar álbumes propios',
        security: [{ webSession: [] }, { androidBearer: [] }],
        parameters: [
          { name: 'manual', in: 'query', schema: { const: '1' } },
          {
            name: 'offset',
            in: 'query',
            schema: { type: 'integer', minimum: 0, maximum: 100000 },
          },
        ],
        responses: { '200': response('Álbumes'), '401': error },
      },
      post: {
        summary: 'Crear un álbum manual o inteligente con reglas',
        security: [{ webSession: [] }, { androidBearer: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: z.toJSONSchema(albumInputSchema, { io: 'input' }),
            },
          },
        },
        responses: {
          '201': response('Álbum'),
          '400': error,
          '403': error,
          '404': error,
        },
      },
    },
    '/albums/{id}': {
      parameters: [
        {
          name: 'id',
          in: 'path',
          required: true,
          schema: { type: 'string', format: 'uuid' },
        },
      ],
      get: {
        summary: 'Consultar un álbum propio',
        security: [{ webSession: [] }, { androidBearer: [] }],
        responses: { '200': response('Álbum'), '404': error },
      },
      patch: {
        summary: 'Editar la información, portada manual o reglas del álbum',
        security: [{ webSession: [] }, { androidBearer: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: z.toJSONSchema(albumUpdateSchema, { io: 'input' }),
            },
          },
        },
        responses: {
          '200': response('Álbum'),
          '400': error,
          '404': error,
          '409': error,
        },
      },
    },
    '/albums/organization': {
      get: {
        summary: 'Listar carpetas y álbumes propios con ruta y paginación',
        security: collectionSecurity,
        parameters: [
          {
            name: 'folderId',
            in: 'query',
            schema: { type: 'string', format: 'uuid' },
          },
          {
            name: 'q',
            in: 'query',
            schema: { type: 'string', maxLength: 120 },
          },
          {
            name: 'sort',
            in: 'query',
            schema: { enum: organizationSorts, default: 'name' },
          },
          { name: 'kind', in: 'query', schema: { enum: ['folder', 'album'] } },
          { name: 'parentOnly', in: 'query', schema: { enum: ['1'] } },
          {
            name: 'offset',
            in: 'query',
            schema: { type: 'integer', minimum: 0, maximum: 100000 },
          },
        ],
        responses: {
          '200': response(
            'Página de hasta 40 elementos con breadcrumbs y nextOffset',
          ),
          '400': error,
          '404': error,
        },
      },
    },
    '/albums/folders': {
      post: collectionMutation(
        'Crear carpeta virtual',
        folderInputSchema,
        '201',
      ),
    },
    '/albums/folders/{id}': {
      parameters: [collectionId],
      patch: collectionMutation(
        'Editar nombre y descripción de carpeta',
        folderUpdateSchema,
      ),
    },
    '/albums/folders/{id}/remove': {
      parameters: [collectionId],
      post: collectionMutation(
        'Retirar carpeta y reubicar su contenido',
        z.strictObject({
          confirm: z.uuid(),
          folderId: z.uuid().nullable().optional(),
        }),
      ),
    },
    '/albums/organization/move': {
      post: collectionMutation(
        'Mover carpetas y álbumes',
        organizationMoveSchema,
      ),
    },
    '/albums/organization/memberships': {
      post: collectionMutation(
        'Añadir archivos a varios álbumes en un lote',
        addToAlbumsSchema,
      ),
    },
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
    '/media': {
      get: {
        summary: 'Listar la biblioteca cuando el volumen está habilitado',
        tags: ['Multimedia'],
        security: [{ webSession: [] }, { androidBearer: [] }],
        parameters: [
          {
            name: 'limit',
            in: 'query',
            schema: { type: 'integer', minimum: 1, maximum: 100 },
          },
          {
            name: 'sortAt',
            in: 'query',
            schema: { type: 'string', format: 'date-time' },
          },
          {
            name: 'cursorId',
            in: 'query',
            schema: { type: 'string', format: 'uuid' },
          },
          {
            name: 'timeline',
            in: 'query',
            description:
              'Ordena toda la galería cronológica o abre un mes o los archivos sin fecha. Solo en la biblioteca principal.',
            schema: z.toJSONSchema(mediaTimelineScopeSchema),
          },
          {
            name: 'cursorPeriod',
            in: 'query',
            description:
              'Periodo del cursor anterior. Requerido para paginar con timeline=all.',
            schema: z.toJSONSchema(mediaPeriodSchema),
          },
          {
            name: 'cursorCapture',
            in: 'query',
            description:
              'Fecha local o instante del cursor anterior. Requerido para paginar una consulta cronológica, también cuando el valor es vacío.',
            schema: z.toJSONSchema(mediaTimelineTimeSchema),
          },
          { name: 'view', in: 'query', schema: { enum: mediaViews } },
          {
            name: 'album',
            in: 'query',
            schema: { type: 'string', format: 'uuid' },
          },
          {
            name: 'excludeAlbum',
            in: 'query',
            description: 'Muestra los archivos que aún no están en este álbum.',
            schema: { type: 'string', format: 'uuid' },
          },
          {
            name: 'q',
            in: 'query',
            schema: { type: 'string', maxLength: 120 },
          },
          { name: 'kind', in: 'query', schema: { enum: ['photo', 'video'] } },
          {
            name: 'from',
            in: 'query',
            schema: { type: 'string', format: 'date' },
          },
          {
            name: 'to',
            in: 'query',
            schema: { type: 'string', format: 'date' },
          },
          {
            name: 'camera',
            in: 'query',
            schema: { type: 'string', maxLength: 80 },
          },
          {
            name: 'device',
            in: 'query',
            schema: { enum: ['ANDROID_PHONE', 'IOS_PHONE'] },
          },
          { name: 'location', in: 'query', schema: { enum: ['yes', 'no'] } },
          {
            name: 'area',
            in: 'query',
            description:
              'Límites en grados decimales en orden oeste, sur, este, norte.',
            schema: z.toJSONSchema(mediaAreaSchema),
          },
          { name: 'tag', in: 'query', schema: collectionId.schema },
          { name: 'inAlbum', in: 'query', schema: collectionId.schema },
          { name: 'format', in: 'query', schema: { enum: mediaFormats } },
          { name: 'origin', in: 'query', schema: { enum: mediaOrigins } },
          ...['minWidth', 'minHeight'].map((name) => ({
            name,
            in: 'query',
            schema: { type: 'integer', minimum: 1, maximum: 100000 },
          })),
          ...['minDuration', 'maxDuration'].map((name) => ({
            name,
            in: 'query',
            schema: { type: 'number', minimum: 0, maximum: 2678400 },
          })),
          { name: 'need', in: 'query', schema: { enum: organizationNeeds } },
          { name: 'review', in: 'query', schema: { enum: reviewStates } },
          {
            name: 'only',
            in: 'query',
            description:
              'Hasta 100 IDs separados por coma para revalidar resultados visibles.',
            schema: { type: 'string', maxLength: 3700 },
          },
        ],
        responses: {
          '200': response('Página y cursor siguiente'),
          '400': error,
          '401': error,
          default: error,
        },
      },
    },
    '/media/places': {
      get: {
        ...mediaSecurity,
        summary:
          'Agrupar fotografías y vídeos autorizados en la región visible',
        parameters: [
          {
            name: 'area',
            in: 'query',
            required: true,
            description:
              'Límites en grados decimales en orden oeste, sur, este, norte.',
            schema: z.toJSONSchema(mediaAreaSchema),
          },
        ],
        responses: {
          '200': response('Grupos de fotografías con coordenadas', {
            type: 'array',
            items: {
              type: 'object',
              required: [
                'area',
                'latitude',
                'longitude',
                'count',
                'sampleId',
                'coverId',
              ],
              properties: {
                area: z.toJSONSchema(mediaAreaSchema),
                latitude: { type: 'number', minimum: -90, maximum: 90 },
                longitude: { type: 'number', minimum: -180, maximum: 180 },
                count: { type: 'integer', minimum: 1 },
                sampleId: collectionId.schema,
                coverId: { ...collectionId.schema, type: ['string', 'null'] },
              },
            },
          }),
          '400': error,
          '401': error,
        },
      },
    },
    '/media/maps/settings': {
      ...protectedEndpoint(
        'Consultar proveedores y autorización cartográfica',
        response('Configuración y disponibilidad'),
      ),
      patch: mediaMutation(
        'Configurar proveedores y permisos, en modo Administrador',
        mapSettingsSchema,
        204,
        response('Configuración guardada'),
      ),
    },
    '/media/maps/backfill': {
      post: mediaMutation(
        'Programar la resolución de ubicaciones históricas, en modo Administrador',
        z.strictObject({}),
        204,
        response('Procesamiento programado'),
      ),
    },
    '/media/maps/bounds': protectedEndpoint(
      'Encuadrar recuerdos con ubicación',
      response('Límites de los recuerdos autorizados o null'),
    ),
    '/media/maps/gps-audit': {
      get: {
        ...mediaSecurity,
        summary: 'Revisar el GPS de las fotografías en modo Administrador',
        parameters: [
          {
            in: 'query',
            name: 'status',
            schema: {
              type: 'string',
              enum: [
                'located',
                'missing',
                'invalid',
                'conflict',
                'manual',
                'pending',
              ],
            },
          },
          {
            in: 'query',
            name: 'after',
            schema: { type: 'string', format: 'uuid' },
          },
        ],
        responses: {
          '200': response('Página de fotografías y estados GPS'),
          '403': error,
        },
      },
    },
    '/media/maps/hierarchy': protectedEndpoint(
      'Navegar por los lugares reconocidos',
      response('Regiones, recuentos, miniaturas y límites'),
    ),
    '/media/maps/search': protectedEndpoint(
      'Buscar una dirección en el proveedor autorizado',
      response('Coincidencias geográficas'),
    ),
    '/media/maps/check': {
      get: {
        ...mediaSecurity,
        summary:
          'Comprobar un servicio previamente autorizado, en modo Administrador',
        parameters: [
          {
            in: 'query',
            name: 'service',
            required: true,
            schema: { type: 'string', enum: ['tiles', 'geocoding'] },
          },
        ],
        responses: {
          '204': response('Servicio disponible'),
          '403': error,
          '409': error,
          '503': error,
        },
      },
    },
    '/media/{id}/map-location': protectedEndpoint(
      'Consultar la ubicación y el nombre asociado a un recuerdo',
      response('Ubicación autorizada, precisión y procedencia'),
    ),
    '/media/timeline': protectedEndpoint(
      'Consultar los periodos autorizados de la galería principal',
      response(
        'Meses, grupos con solo año, conteos, portadas y archivos sin fecha',
        z.toJSONSchema(mediaTimelineSchema),
      ),
    ),
    '/media/presentations': {
      ...protectedEndpoint(
        'Consultar las presentaciones de la biblioteca como administrador',
        response('Configuraciones y selección aprobada'),
      ),
      post: mediaMutation(
        'Guardar o retirar una presentación',
        z.strictObject({
          config: presentationSchema,
          confirm: z.boolean(),
          remove: z.boolean(),
        }),
        204,
        response('Configuración actualizada'),
      ),
    },
    '/media/presentations/candidates': {
      post: mediaMutation(
        'Obtener propuestas sin publicarlas',
        presentationSchema,
        200,
        response('Fotos candidatas según el criterio'),
      ),
    },
    '/media/presentations/matches': {
      post: mediaMutation(
        'Buscar fotos para el asistente de presentaciones, por páginas',
        presentationMatchQuerySchema,
        200,
        response('Página de coincidencias y total'),
      ),
    },
    '/media/presentations/matches/all': {
      post: mediaMutation(
        'Resolver todas las coincidencias de un criterio',
        presentationAllMatchesSchema,
        200,
        response('Identificadores hasta el límite de la presentación'),
      ),
    },
    '/media/presentations/sort': {
      post: mediaMutation(
        'Ordenar una selección y descartar fotos no disponibles',
        presentationSortSchema,
        200,
        response('Selección ordenada con su fecha de captura'),
      ),
    },
    '/media/memories': protectedEndpoint(
      'Resolver la presentación vigente para la identidad efectiva',
      response('Selección, duración y transición'),
    ),
    '/media/memories/{show}/{id}': {
      get: {
        ...mediaSecurity,
        summary:
          'Ver una vista previa aprobada durante la presentación especial',
        parameters: ['show', 'id'].map((name) => ({
          name,
          in: 'path',
          required: true,
          schema: { type: 'string', format: 'uuid' },
        })),
        responses: {
          200: {
            description: 'Vista previa privada sin caché',
            content: {
              'image/jpeg': { schema: { type: 'string', format: 'binary' } },
            },
          },
          401: error,
          404: error,
        },
      },
    },
    '/media/suggestions': {
      get: {
        ...mediaSecurity,
        summary: 'Examinar sugerencias de organización por página',
        parameters: [
          { name: 'category', in: 'query', schema: { type: 'string' } },
          {
            name: 'offset',
            in: 'query',
            schema: { type: 'integer', minimum: 0 },
          },
        ],
        responses: {
          200: response('Contadores globales y hasta diez grupos'),
          401: error,
          403: error,
        },
      },
    },
    '/media/suggestions/review': {
      post: mediaMutation(
        'Marcar una propuesta como revisada',
        z.strictObject({
          category: z.string(),
          signature: z.string().length(64),
        }),
        204,
        response('Revisión guardada'),
      ),
    },
    '/media/review/summary': protectedEndpoint(
      'Contar categorías y estados de la biblioteca activa',
      response('Recuentos por propietario'),
    ),
    '/media/review/next': {
      get: {
        ...mediaSecurity,
        summary:
          'Consultar el siguiente pendiente desde el punto guardado o después de un archivo',
        parameters: [
          { name: 'after', in: 'query', schema: collectionId.schema },
        ],
        responses: {
          '200': response('Identificador del pendiente o null'),
          '401': error,
          '429': error,
        },
      },
    },
    '/media/review/resume': {
      patch: mediaMutation(
        'Guardar la posición de revisión',
        z.strictObject({ id: z.uuid() }),
        204,
        response('Posición guardada'),
      ),
    },
    '/media/review/status': {
      post: mediaMutation(
        'Cambiar el estado de revisión de hasta 100 archivos propios o deshacer una decisión con revisión vigente',
        reviewUpdateSchema,
        200,
        response('Resultado por archivo'),
      ),
    },
    '/media/tags': {
      get: {
        ...mediaSecurity,
        summary: 'Buscar etiquetas propias ordenadas por nombre',
        description: 'Hasta 60 consultas por minuto por cuenta.',
        parameters: [
          { in: 'query', name: 'q', schema: { type: 'string', maxLength: 80 } },
          {
            in: 'query',
            name: 'offset',
            schema: { type: 'integer', minimum: 0, maximum: 1000000 },
          },
        ],
        responses: {
          '200': response('Hasta 50 etiquetas y el desplazamiento siguiente', {
            type: 'object',
            required: ['items', 'nextOffset'],
            properties: {
              items: { type: 'array', items: tagSchema },
              nextOffset: { type: ['integer', 'null'] },
            },
          }),
          '400': error,
          '401': error,
          '403': error,
          '429': error,
        },
      },
      post: mediaMutation(
        'Crear una etiqueta propia',
        mediaTagInputSchema,
        201,
        response('Etiqueta creada', tagSchema),
      ),
    },
    '/media/tags/{id}': {
      parameters: [collectionId],
      patch: mediaMutation(
        'Renombrar una etiqueta propia',
        mediaTagInputSchema,
        200,
        response('Etiqueta renombrada', tagSchema),
      ),
    },
    '/media/tags/{id}/removal': {
      parameters: [collectionId],
      get: {
        ...mediaSecurity,
        summary:
          'Consultar en modo Administrador las asociaciones y la confirmación del borrado',
        responses: {
          '200': response(
            'Nombre, total incluidas Archivo y Papelera, y confirmación',
          ),
          '401': error,
          '403': error,
          '404': error,
          '429': error,
        },
      },
    },
    '/media/tags/{id}/remove': {
      parameters: [collectionId],
      post: mediaMutation(
        'Eliminar una etiqueta y retirar sus asociaciones',
        tagRemovalSchema,
        204,
        response('Etiqueta eliminada'),
      ),
    },
    '/media/metadata/review': {
      post: mediaMutation(
        'Consultar las revisiones del lote sin modificar archivos (hasta 30 consultas por minuto por cuenta)',
        metadataReviewSchema,
        200,
        response(
          'Identificador de operación válido durante siete días, objetivos con revisiones e identificadores no disponibles',
        ),
      ),
    },
    '/media/metadata/batch': {
      post: mediaMutation(
        'Aplicar o reintentar un lote con revisiones e identificador de operación',
        metadataBatchSchema,
        200,
        response(
          'Estado por archivo. Una respuesta parcial preserva los cambios aplicados',
        ),
      ),
    },
    '/media/{id}/metadata': {
      parameters: [collectionId],
      get: {
        ...mediaSecurity,
        summary: 'Consultar etiquetas y cambios recientes de un archivo propio',
        responses: {
          '200': response('Etiquetas y resumen privado del historial'),
          '401': error,
          '403': error,
          '404': error,
        },
      },
    },
    '/media/storage': {
      get: {
        ...mediaSecurity,
        summary:
          'Consultar uso del espacio y originales de mayor tamaño de la cuenta',
        responses: {
          '200': response(
            'Originales por tipo, derivados, papelera, originales sin vínculo y archivos grandes',
          ),
          '401': error,
          '429': error,
        },
      },
    },
    '/media/maintenance': {
      get: {
        ...mediaSecurity,
        summary:
          'Consultar el estado del procesamiento multimedia (solo administración)',
        responses: {
          '200': response(
            'Recuentos por estado, vídeos sin copia reproducible y fallos con su categoría',
          ),
          '401': error,
          '403': error,
          '429': error,
        },
      },
    },
    '/media/maintenance/retry': {
      post: {
        ...mediaSecurity,
        summary:
          'Reintentar el procesamiento fallido, todo o una selección (solo administración)',
        requestBody: {
          content: {
            'application/json': {
              schema: {
                type: 'object',
                additionalProperties: false,
                properties: {
                  ids: {
                    type: 'array',
                    minItems: 1,
                    maxItems: 100,
                    items: { type: 'string', format: 'uuid' },
                  },
                },
              },
            },
          },
        },
        responses: {
          '200': response('Número de trabajos devueltos a la cola'),
          '400': error,
          '401': error,
          '403': error,
          '429': error,
        },
      },
    },
    '/media/maintenance/scan': {
      post: {
        ...mediaSecurity,
        summary:
          'Revisar un lote de vistas previas y regenerar las que faltan (solo administración)',
        requestBody: {
          content: {
            'application/json': {
              schema: {
                type: 'object',
                additionalProperties: false,
                properties: { after: { type: 'string', format: 'uuid' } },
              },
            },
          },
        },
        responses: {
          '200': response(
            'Elementos revisados, reencolados y cursor siguiente',
          ),
          '400': error,
          '401': error,
          '403': error,
          '409': error,
          '429': error,
          '503': error,
        },
      },
    },
    '/media/{id}/integrity': {
      post: {
        ...mediaSecurity,
        summary: 'Comprobar el SHA-256 de un original propio por flujo',
        parameters: [collectionId],
        responses: {
          '200': response('Resultado de la comprobación', {
            type: 'object',
            required: ['status'],
            properties: {
              status: {
                enum: ['ok', 'missing', 'size-mismatch', 'hash-mismatch'],
              },
            },
          }),
          '401': error,
          '403': error,
          '404': error,
          '409': error,
          '429': error,
          '503': error,
        },
      },
    },
    '/media/management': protectedEndpoint(
      'Consultar el resumen privado de almacenamiento e importaciones',
      response('Almacenamiento e importaciones de la cuenta actual', {
        type: 'object',
        required: ['originals', 'bytes', 'jobs'],
        properties: {
          originals: { type: 'integer', minimum: 0 },
          bytes: { type: 'integer', minimum: 0 },
          jobs: {
            type: 'array',
            maxItems: 20,
            items: {
              type: 'object',
              required: ['id', 'status', 'updatedAt', 'total', 'completed'],
              properties: {
                id: { type: 'string', format: 'uuid' },
                status: {
                  enum: [
                    'running',
                    'cancelled',
                    'finished',
                    'failed',
                    'interrupted',
                  ],
                  description:
                    'Un trabajo web sin bloqueo activo se encuentra interrumpido.',
                },
                updatedAt: { type: 'string', format: 'date-time' },
                total: { type: 'integer', minimum: 0 },
                completed: { type: 'integer', minimum: 0 },
              },
            },
          },
        },
      }),
    ),
    '/media/upload': {
      post: {
        summary: 'Subir un original a la biblioteca propia',
        tags: ['Multimedia'],
        security: [{ webSession: [] }, { androidBearer: [] }],
        parameters: [
          {
            name: 'X-Photos-Filename',
            in: 'header',
            required: true,
            description: 'Nombre codificado con encodeURIComponent',
            schema: { type: 'string' },
          },
          {
            name: 'X-Photos-Upload-Id',
            in: 'header',
            required: true,
            schema: { type: 'string', format: 'uuid' },
          },
          {
            name: 'X-Photos-Size',
            in: 'header',
            schema: { type: 'integer', minimum: 1 },
          },
          {
            name: 'X-CSRF-Protection',
            in: 'header',
            description: 'Obligatoria con sesión web',
            schema: { const: '1' },
          },
        ],
        requestBody: {
          required: true,
          content: { 'application/octet-stream': {} },
        },
        responses: {
          '201': response('Original registrado'),
          '400': error,
          '401': error,
          '403': error,
          '409': error,
          '413': error,
          '415': error,
          '422': error,
          '429': error,
          '503': error,
          '507': error,
        },
      },
    },
    '/media/{id}': {
      parameters: [
        {
          name: 'id',
          in: 'path',
          required: true,
          schema: { type: 'string', format: 'uuid' },
        },
      ],
      get: {
        summary: 'Consultar un elemento de la biblioteca propia',
        tags: ['Multimedia'],
        security: [{ webSession: [] }, { androidBearer: [] }],
        responses: {
          '200': response('Elemento multimedia con revisión de metadatos'),
          '401': error,
          '404': error,
          default: error,
        },
      },
      patch: {
        summary: 'Editar la información o el estado del elemento propio',
        description:
          'Título, descripción, fecha, ubicación y etiquetas requieren la revisión leída al abrir el editor.',
        tags: ['Multimedia'],
        security: [{ webSession: [] }, { androidBearer: [] }],
        parameters: [
          {
            name: 'X-CSRF-Protection',
            in: 'header',
            description: 'Obligatoria con sesión web',
            schema: { const: '1' },
          },
        ],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: z.toJSONSchema(mediaUpdateSchema, { io: 'input' }),
            },
          },
        },
        responses: {
          '200': response('Elemento actualizado'),
          '400': error,
          '401': error,
          '403': error,
          '404': error,
          '409': error,
          '428': error,
          '429': error,
        },
      },
    },
    '/media/{id}/purge': {
      parameters: [
        {
          name: 'id',
          in: 'path',
          required: true,
          schema: { type: 'string', format: 'uuid' },
        },
      ],
      post: {
        summary: 'Eliminar del catálogo un elemento propio de la papelera',
        tags: ['Multimedia'],
        security: [{ webSession: [] }, { androidBearer: [] }],
        parameters: [
          {
            name: 'X-CSRF-Protection',
            in: 'header',
            description: 'Obligatoria con sesión web',
            schema: { const: '1' },
          },
        ],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['confirm'],
                properties: { confirm: { type: 'string', format: 'uuid' } },
              },
            },
          },
        },
        responses: {
          '204': response('Registro eliminado del catálogo'),
          '400': error,
          '401': error,
          '403': error,
          '404': error,
          '409': error,
        },
      },
    },
    '/media/{id}/location': {
      parameters: [
        {
          name: 'id',
          in: 'path',
          required: true,
          schema: { type: 'string', format: 'uuid' },
        },
      ],
      get: {
        summary: 'Consultar la ubicación privada de un elemento propio',
        tags: ['Multimedia'],
        security: [{ webSession: [] }, { androidBearer: [] }],
        responses: {
          '200': response('Coordenadas disponibles o valor nulo'),
          '401': error,
          '404': error,
          default: error,
        },
      },
    },
    '/media/{id}/derivatives/{kind}': {
      parameters: [
        {
          name: 'id',
          in: 'path',
          required: true,
          schema: { type: 'string', format: 'uuid' },
        },
        {
          name: 'kind',
          in: 'path',
          required: true,
          schema: { enum: ['thumbnail', 'preview'] },
        },
      ],
      get: {
        summary: 'Leer una miniatura o vista previa disponible',
        tags: ['Multimedia'],
        security: [{ webSession: [] }, { androidBearer: [] }],
        responses: {
          '200': {
            description: 'Derivado JPEG',
            content: { 'image/jpeg': {} },
          },
          '401': error,
          '404': error,
          default: error,
        },
      },
    },
    '/media/{id}/derivatives/video/link': {
      parameters: [
        {
          name: 'id',
          in: 'path',
          required: true,
          schema: { type: 'string', format: 'uuid' },
        },
      ],
      get: {
        summary: 'Crear un enlace firmado temporal para reproducir un vídeo',
        description:
          'Tras autorizar el elemento, devuelve una ruta relativa al prefijo de la API válida durante 10 minutos, ligada a la ruta del recurso, la sesión y el contexto familiar. Las vistas previas familiares (`/family/{my-contributions|my-removals|contributions|removals}/{id}/preview/video/link`) ofrecen el mismo par de rutas con sus permisos de revisión.',
        tags: ['Multimedia'],
        security: [{ webSession: [] }, { androidBearer: [] }],
        responses: {
          '200': {
            description: 'Enlace firmado',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['path', 'expiresAt'],
                  properties: {
                    path: { type: 'string' },
                    expiresAt: { type: 'string', format: 'date-time' },
                  },
                },
              },
            },
          },
          '401': error,
          '404': error,
          default: error,
        },
      },
    },
    '/media/{id}/derivatives/video/stream': {
      parameters: [
        {
          name: 'id',
          in: 'path',
          required: true,
          schema: { type: 'string', format: 'uuid' },
        },
        {
          name: 'token',
          in: 'query',
          required: true,
          schema: { type: 'string' },
        },
      ],
      get: {
        summary: 'Reproducir un vídeo con un enlace firmado',
        description:
          'Admite HEAD y Range. Revalida la sesión y el acceso en cada petición.',
        tags: ['Multimedia'],
        security: [],
        responses: {
          '200': { description: 'Vídeo MP4', content: { 'video/mp4': {} } },
          '206': {
            description: 'Rango parcial del vídeo',
            content: { 'video/mp4': {} },
          },
          '401': error,
          '404': error,
          '416': error,
          default: error,
        },
      },
    },
    '/media/{id}/original': {
      parameters: [
        {
          name: 'id',
          in: 'path',
          required: true,
          schema: { type: 'string', format: 'uuid' },
        },
      ],
      get: {
        summary: 'Leer el original de la biblioteca propia',
        tags: ['Multimedia'],
        security: [{ webSession: [] }, { androidBearer: [] }],
        parameters: [
          { name: 'Range', in: 'header', schema: { type: 'string' } },
        ],
        responses: {
          '200': response('Original completo'),
          '206': response('Rango de bytes'),
          '401': error,
          '404': error,
          '416': error,
          '503': error,
          default: error,
        },
      },
    },
    '/uploads/sessions': {
      post: {
        summary: 'Crear o recuperar una carga reanudable',
        description:
          'Idempotente por clientUploadId: devuelve 200 con la sesión existente. Aplica los permisos, límites y cuotas de /media/upload o /documents/upload según target.',
        tags: ['Cargas reanudables'],
        security: collectionSecurity,
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: z.toJSONSchema(uploadSessionInputSchema, { io: 'input' }),
            },
          },
        },
        responses: {
          '200': response('Sesión existente', uploadSession),
          '201': response('Sesión creada', uploadSession),
          '400': error,
          '401': error,
          '403': error,
          '413': error,
          '415': error,
          '429': error,
          '503': error,
          '507': error,
        },
      },
    },
    '/uploads/sessions/{id}': {
      parameters: [uploadSessionId],
      get: {
        summary: 'Consultar los bytes recibidos de una carga propia',
        tags: ['Cargas reanudables'],
        security: collectionSecurity,
        responses: {
          '200': response('Sesión', uploadSession),
          '401': error,
          '404': error,
        },
      },
      put: {
        summary: 'Añadir un fragmento en la posición actual',
        description: `Cada fragmento admite como máximo ${uploadChunkBytes} bytes. Si Upload-Offset no coincide, responde 409 con { offset } y la cabecera Upload-Offset.`,
        tags: ['Cargas reanudables'],
        security: collectionSecurity,
        parameters: [
          {
            name: 'Upload-Offset',
            in: 'header',
            required: true,
            schema: { type: 'integer', minimum: 0 },
          },
          {
            name: 'Content-Length',
            in: 'header',
            required: true,
            schema: { type: 'integer', minimum: 1, maximum: uploadChunkBytes },
          },
        ],
        requestBody: {
          required: true,
          content: { 'application/offset+octet-stream': {} },
        },
        responses: {
          '200': response('Bytes guardados', {
            type: 'object',
            required: ['offset'],
            properties: { offset: { type: 'integer' } },
          }),
          '400': error,
          '401': error,
          '404': error,
          '409': error,
          '411': error,
          '413': error,
          '415': error,
          '507': error,
        },
      },
      delete: {
        summary: 'Cancelar una carga y borrar sus datos temporales',
        tags: ['Cargas reanudables'],
        security: collectionSecurity,
        responses: {
          '204': response('Carga cancelada'),
          '401': error,
          '404': error,
        },
      },
    },
    '/uploads/sessions/{id}/complete': {
      parameters: [uploadSessionId],
      post: {
        summary: 'Incorporar el archivo recibido a Photos o Documents',
        description:
          'Idempotente. duplicate indica que el contenido ya existía; rejected, que se rechazó o eliminó antes y no se vuelve a importar. 202 con status processing mientras otra petición lo incorpora.',
        tags: ['Cargas reanudables'],
        security: collectionSecurity,
        responses: {
          '200': response('Carga completada', uploadCompletion),
          '202': response('Incorporación en curso', uploadCompletion),
          '401': error,
          '403': error,
          '404': error,
          '409': error,
          '413': error,
          '415': error,
          '422': error,
          '429': error,
          '507': error,
        },
      },
    },
    '/android/release': {
      get: {
        summary: 'Consultar la versión actual de la app Android',
        description:
          'Requiere sesión salvo con ANDROID_PUBLIC_DOWNLOAD=true, pensado solo para despliegues en red privada.',
        tags: ['Android'],
        security: [...collectionSecurity, {}],
        responses: {
          '200': response('Manifiesto', androidManifest),
          '401': error,
          '404': error,
          '503': error,
        },
      },
    },
    '/android/release/apk': {
      get: {
        summary: 'Descargar el APK actual',
        tags: ['Android'],
        security: [...collectionSecurity, {}],
        parameters: [
          { name: 'Range', in: 'header', schema: { type: 'string' } },
          { name: 'If-Range', in: 'header', schema: { type: 'string' } },
        ],
        responses: {
          '200': {
            description: 'APK firmado; ETag es su SHA-256',
            content: { 'application/vnd.android.package-archive': {} },
          },
          '206': response('Rango de bytes'),
          '304': response('Sin cambios'),
          '401': error,
          '404': error,
          '416': error,
          '503': error,
        },
      },
    },
    '/android/releases': {
      get: {
        summary: 'Versiones publicadas: actual y anterior (administración)',
        tags: ['Android'],
        security: collectionSecurity,
        responses: {
          '200': builderObject('Versiones'),
          '401': error,
          '403': error,
          '503': error,
        },
      },
      post: {
        summary: 'Publicar un APK firmado (administración)',
        description:
          'El servidor calcula el tamaño y la huella SHA-256 y rechaza las discrepancias con los valores enviados. Conserva la versión actual y la anterior.',
        tags: ['Android'],
        security: collectionSecurity,
        requestBody: releaseForm({
          confirm: {
            const: 'true',
            description:
              'Confirma la publicación tras revisar la verificación.',
          },
        }),
        responses: {
          '201': response('Versión publicada', androidManifest),
          '400': error,
          '401': error,
          '403': error,
          '409': error,
          '413': error,
          '415': error,
          '422': error,
          '503': error,
        },
      },
    },
    '/android/releases/verify': {
      post: {
        summary: 'Verificar un APK sin publicarlo (administración)',
        description:
          'Recalcula paquete, versión, firma y huella desde el APK; el manifiesto enviado nunca se da por bueno.',
        tags: ['Android'],
        security: collectionSecurity,
        requestBody: releaseForm(),
        responses: {
          '200': builderObject('Resultado de cada comprobación'),
          '400': error,
          '401': error,
          '403': error,
          '413': error,
          '415': error,
          '503': error,
        },
      },
    },
    '/android/builder': {
      get: {
        summary: 'Estado de la identidad Android y del equipo de compilación',
        description:
          'Identidad de la instancia, revisión desplegada, equipo emparejado, trabajo activo con sus etapas e historial reciente.',
        tags: ['Android'],
        security: collectionSecurity,
        responses: {
          '200': builderObject('AndroidBuilderStatus'),
          '401': error,
          '403': error,
        },
      },
    },
    '/android/builder/pairing': {
      post: {
        summary: 'Crear un código de emparejamiento de un solo uso (10 min)',
        tags: ['Android'],
        security: collectionSecurity,
        responses: {
          '201': builderObject('Código y caducidad'),
          '401': error,
          '403': error,
        },
      },
    },
    '/android/builder/jobs': {
      post: {
        summary: 'Generar y publicar el APK de la revisión desplegada',
        description:
          'Encola un trabajo; solo puede haber uno activo. Espera a que el equipo lo reclame.',
        tags: ['Android'],
        security: collectionSecurity,
        responses: {
          '201': builderObject('Trabajo creado'),
          '401': error,
          '403': error,
          '409': error,
        },
      },
    },
    '/android/builder/jobs/{id}/cancel': {
      post: {
        summary: 'Cancelar el trabajo de compilación',
        tags: ['Android'],
        security: collectionSecurity,
        parameters: [builderJobId],
        responses: {
          '200': builderObject('Trabajo cancelado'),
          '401': error,
          '403': error,
          '404': error,
          '409': error,
        },
      },
    },
    '/android/builder/jobs/{id}/log': {
      get: {
        summary: 'Final del registro saneado de un trabajo',
        tags: ['Android'],
        security: collectionSecurity,
        parameters: [builderJobId],
        responses: {
          '200': {
            description: 'Registro',
            content: { 'text/plain': { schema: { type: 'string' } } },
          },
          '401': error,
          '403': error,
          '404': error,
        },
      },
    },
    '/android/builder/identity': {
      patch: {
        summary: 'Cambiar nombre visible, CA o paquete antes de bloquearlo',
        tags: ['Android'],
        security: collectionSecurity,
        requestBody: jsonBody(androidIdentityUpdateSchema),
        responses: {
          '200': builderObject('Identidad'),
          '400': error,
          '401': error,
          '403': error,
          '409': error,
        },
      },
    },
    '/android/builder/identity/export': {
      get: {
        summary: 'Exportar la identidad Android de la instancia',
        tags: ['Android'],
        security: collectionSecurity,
        responses: {
          '200': response(
            'Identidad exportable',
            z.toJSONSchema(androidIdentityExportSchema, { io: 'input' }),
          ),
          '401': error,
          '403': error,
        },
      },
    },
    '/android/builder/identity/import': {
      post: {
        summary: 'Importar la identidad Android (reinstalación)',
        tags: ['Android'],
        security: collectionSecurity,
        requestBody: jsonBody(androidIdentityExportSchema),
        responses: {
          '200': builderObject('Identidad'),
          '400': error,
          '401': error,
          '403': error,
          '409': error,
        },
      },
    },
    '/android/builder/runner': {
      delete: {
        summary: 'Desemparejar el equipo de compilación y cancelar su trabajo',
        tags: ['Android'],
        security: collectionSecurity,
        responses: {
          '200': response('Resultado', {
            type: 'object',
            required: ['revoked'],
            properties: { revoked: { type: 'boolean' } },
          }),
          '401': error,
          '403': error,
        },
      },
    },
    '/android/builder/runner/pair': {
      post: {
        summary: 'Canjear el código de emparejamiento (equipo)',
        description:
          'Sin sesión y con límite de intentos. Devuelve el token del equipo una sola vez; el servidor guarda solo su hash.',
        tags: ['Android builder'],
        security: [],
        requestBody: jsonBody(androidBuilderPairSchema),
        responses: {
          '201': builderObject('Token del equipo e identidad de la instancia'),
          '400': error,
          '401': error,
          '409': error,
          '429': error,
        },
      },
    },
    '/android/builder/runner/me': {
      get: {
        summary: 'Estado del equipo emparejado',
        tags: ['Android builder'],
        security: builderRunnerSecurity,
        responses: { '200': builderObject('Equipo'), '401': error },
      },
      delete: {
        summary: 'Desemparejar desde el equipo',
        tags: ['Android builder'],
        security: builderRunnerSecurity,
        responses: { '200': builderObject('Resultado'), '401': error },
      },
    },
    '/android/builder/runner/heartbeat': {
      post: {
        summary: 'Latido del equipo; reclama el trabajo en cola',
        description:
          'Con activeJobId mantiene vivo ese trabajo e informa de su estado. Con busy solo marca el equipo como conectado.',
        tags: ['Android builder'],
        security: builderRunnerSecurity,
        requestBody: jsonBody(androidBuilderHeartbeatSchema),
        responses: {
          '200': builderObject('Trabajo reclamado o estado del activo'),
          '400': error,
          '401': error,
        },
      },
    },
    '/android/builder/runner/jobs/{id}/build-config': {
      get: {
        summary: 'Datos de compilación del trabajo (sin órdenes)',
        tags: ['Android builder'],
        security: builderRunnerSecurity,
        parameters: [builderJobId],
        responses: {
          '200': builderObject('AndroidBuildConfig'),
          '401': error,
          '404': error,
          '409': error,
        },
      },
    },
    '/android/builder/runner/jobs/{id}/progress': {
      post: {
        summary: 'Informar de la etapa y el porcentaje',
        tags: ['Android builder'],
        security: builderRunnerSecurity,
        parameters: [builderJobId],
        requestBody: jsonBody(androidBuildProgressSchema),
        responses: {
          '200': builderObject('Trabajo'),
          '400': error,
          '401': error,
          '404': error,
          '409': error,
        },
      },
    },
    '/android/builder/runner/jobs/{id}/fail': {
      post: {
        summary: 'Dar el trabajo por fallido',
        tags: ['Android builder'],
        security: builderRunnerSecurity,
        parameters: [builderJobId],
        requestBody: jsonBody(androidBuildFailureSchema),
        responses: {
          '200': builderObject('Trabajo'),
          '400': error,
          '401': error,
          '404': error,
          '409': error,
        },
      },
    },
    '/android/builder/runner/jobs/{id}/log': {
      put: {
        summary:
          'Subir el final del registro (saneado de nuevo en el servidor)',
        tags: ['Android builder'],
        security: builderRunnerSecurity,
        parameters: [builderJobId],
        requestBody: {
          required: true,
          content: { 'text/plain': { schema: { type: 'string' } } },
        },
        responses: {
          '204': response('Registro guardado'),
          '400': error,
          '401': error,
          '404': error,
          '413': error,
        },
      },
    },
    '/android/builder/runner/jobs/{id}/result': {
      post: {
        summary: 'Subir el APK y publicarlo con el versionCode asignado',
        description:
          'Misma verificación y publicación atómica que la subida manual. Si falla, la versión publicada no cambia.',
        tags: ['Android builder'],
        security: builderRunnerSecurity,
        parameters: [builderJobId],
        requestBody: releaseForm(),
        responses: {
          '201': builderObject('Trabajo publicado'),
          '400': error,
          '401': error,
          '404': error,
          '409': error,
          '413': error,
          '415': error,
          '422': error,
        },
      },
    },
    '/android/releases/previous': {
      delete: {
        summary: 'Retirar la versión anterior (administración)',
        tags: ['Android'],
        security: collectionSecurity,
        responses: {
          '200': response('Resultado', {
            type: 'object',
            required: ['removed'],
            properties: { removed: { type: 'boolean' } },
          }),
          '401': error,
          '403': error,
          '409': error,
        },
      },
    },
  },
  components: {
    securitySchemes: {
      webSession: { type: 'apiKey', in: 'cookie', name: 'photos_access' },
      webRefresh: { type: 'apiKey', in: 'cookie', name: 'photos_refresh' },
      androidBearer: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' },
      builderRunner: {
        type: 'http',
        scheme: 'bearer',
        description:
          'Token del equipo de compilación; solo vale en /android/builder/runner.',
      },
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
