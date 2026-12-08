import { zodToJsonSchema } from 'zod-to-json-schema';

import operations from './operations.js';

/**
 * Menyusun dokumen OpenAPI dari router yang benar-benar berjalan.
 *
 * Sengaja bukan anotasi yang ditulis tangan: peran dibaca dari authorize(),
 * bentuk input dari skema zod yang dipakai validate(), dan jenis berkas dari
 * normalizeUploadedFile(). Dokumen tidak bisa berbeda dari perilaku tanpa
 * kode-nya ikut berubah.
 */

const toJsonSchema = (schema) =>
  zodToJsonSchema(schema, { target: 'openApi3', effectStrategy: 'input', $refStrategy: 'none' });

function listRoutes(router) {
  return router.stack
    .filter((layer) => layer.route)
    .map(({ route }) => {
      const handlers = route.stack.map((layer) => layer.handle);
      return {
        method: Object.keys(route.methods)[0],
        path: route.path,
        requiresAuth: handlers.some((fn) => fn.name === 'authenticateMiddleware'),
        optionalAuth: handlers.some((fn) => fn.optionalAuth),
        roles: handlers.find((fn) => fn.roles)?.roles,
        schemas: handlers.find((fn) => fn.schemas)?.schemas ?? {},
        uploadTypes: handlers.find((fn) => fn.allowedMimeTypes)?.allowedMimeTypes,
      };
    });
}

function parametersFor({ path, schemas }) {
  const fromSchema = (location, schema, names) => {
    const json = schema ? toJsonSchema(schema) : {};
    const keys = names ?? Object.keys(json.properties ?? {});
    return keys.map((name) => ({
      name,
      in: location,
      required: location === 'path' || (json.required ?? []).includes(name),
      schema: json.properties?.[name] ?? { type: 'string' },
    }));
  };

  const pathNames = [...path.matchAll(/:(\w+)/g)].map((match) => match[1]);
  return [
    ...fromSchema('path', schemas.params, pathNames),
    ...fromSchema('query', schemas.query),
  ];
}

function requestBodyFor({ path, schemas, uploadTypes }, maxUploadBytes) {
  if (uploadTypes) {
    const fields = schemas.body ? toJsonSchema(schemas.body) : { properties: {} };
    return {
      required: true,
      content: {
        'multipart/form-data': {
          schema: {
            type: 'object',
            required: ['file', ...(fields.required ?? [])],
            properties: {
              file: {
                type: 'string',
                format: 'binary',
                description: `${uploadTypes.join(', ')}; maksimal ${maxUploadBytes} byte`,
              },
              ...fields.properties,
            },
          },
        },
      },
    };
  }
  if (!schemas.body) return undefined;
  const schema = toJsonSchema(schemas.body);
  // Refresh boleh hanya memakai cookie, tanpa body sama sekali.
  return { required: path !== '/auth/refresh', content: { 'application/json': { schema } } };
}

function responsesFor(route, status) {
  const success = { description: 'Berhasil' };
  if (route.path.endsWith('/file')) {
    success.content = { '*/*': { schema: { type: 'string', format: 'binary' } } };
  } else if (status !== 204) {
    success.content = { 'application/json': { schema: { $ref: '#/components/schemas/Success' } } };
  }
  return {
    [status]: success,
    default: {
      description: 'Gagal',
      content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } },
    },
  };
}

function buildOpenApiSpec(router, { maxUploadBytes }) {
  const paths = {};

  for (const route of listRoutes(router)) {
    const key = `${route.method.toUpperCase()} ${route.path}`;
    const [summary = key, status = 200] = operations[key] ?? [];
    const openApiPath = route.path.replace(/:(\w+)/g, '{$1}');

    let access = 'Publik.';
    if (route.requiresAuth) {
      access = route.roles ? `Peran: ${route.roles.join(', ')}.` : 'Perlu login.';
    }

    paths[openApiPath] ??= {};
    paths[openApiPath][route.method] = {
      tags: [route.path.split('/')[1]],
      summary,
      description: access,
      // {} = tanpa token juga sah.
      security: route.requiresAuth
        ? [{ bearerAuth: [] }]
        : route.optionalAuth
          ? [{}, { bearerAuth: [] }]
          : [],
      parameters: parametersFor(route),
      requestBody: requestBodyFor(route, maxUploadBytes),
      responses: responsesFor(route, status),
    };
  }

  return {
    openapi: '3.0.3',
    info: {
      title: 'BHAP API',
      version: '1.0.0',
      description:
        'Disusun otomatis dari route dan skema validasi. Bentuk isi `data` per ' +
        'endpoint belum dirinci; lihat dokumen kontrak API.',
    },
    servers: [{ url: '/api/v1' }],
    components: {
      securitySchemes: { bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' } },
      schemas: {
        Success: {
          type: 'object',
          properties: { data: {}, meta: { type: 'object', description: 'Hanya pada daftar' } },
        },
        Error: {
          type: 'object',
          properties: {
            error: {
              type: 'object',
              properties: {
                code: { type: 'string' },
                message: { type: 'string' },
                details: {},
                traceId: { type: 'string', description: 'Sama dengan header x-trace-id; cari di Grafana' },
              },
            },
          },
        },
      },
    },
    paths,
  };
}

export { buildOpenApiSpec, listRoutes };
