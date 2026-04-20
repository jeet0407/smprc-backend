import { Prisma } from '@prisma/client';

export type DocumentQueryRecord = {
  id: string;
  message: string;
  stepOrder: number;
  stepName: string;
  raisedByUserId?: string;
  raisedByName: string;
  raisedByRole: string;
  createdAt: string;
  resolvedAt?: string | null;
  resolvedByAction?: 'APPROVED' | 'REJECTED' | 'CLOSED' | null;
};

type DocumentMetadataWithQueries = Record<string, unknown> & {
  raisedQueries?: DocumentQueryRecord[];
};

export function getDocumentMetadataWithQueries(
  metadata: unknown,
): DocumentMetadataWithQueries {
  if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) {
    return {};
  }

  return metadata as DocumentMetadataWithQueries;
}

export function getActiveDocumentQueries(
  metadata: unknown,
): DocumentQueryRecord[] {
  const record = getDocumentMetadataWithQueries(metadata);
  const rawQueries = record.raisedQueries;

  if (!Array.isArray(rawQueries)) {
    return [];
  }

  return rawQueries.filter(
    (query): query is DocumentQueryRecord =>
      !!query &&
      typeof query === 'object' &&
      !Array.isArray(query) &&
      typeof (query as DocumentQueryRecord).id === 'string' &&
      typeof (query as DocumentQueryRecord).message === 'string' &&
      typeof (query as DocumentQueryRecord).stepOrder === 'number' &&
      typeof (query as DocumentQueryRecord).stepName === 'string' &&
      typeof (query as DocumentQueryRecord).raisedByName === 'string' &&
      typeof (query as DocumentQueryRecord).raisedByRole === 'string' &&
      typeof (query as DocumentQueryRecord).createdAt === 'string' &&
      !(query as DocumentQueryRecord).resolvedAt,
  );
}

export function appendDocumentQuery(
  metadata: unknown,
  query: DocumentQueryRecord,
): DocumentMetadataWithQueries {
  const record = getDocumentMetadataWithQueries(metadata);
  const existingQueries = Array.isArray(record.raisedQueries)
    ? record.raisedQueries
    : [];

  return {
    ...record,
    raisedQueries: [...existingQueries, query],
  };
}

export function resolveActiveDocumentQueries(
  metadata: unknown,
  stepOrder: number,
  action: 'APPROVED' | 'REJECTED' | 'CLOSED',
  actedAt: Date,
): DocumentMetadataWithQueries {
  const record = getDocumentMetadataWithQueries(metadata);
  const existingQueries = Array.isArray(record.raisedQueries)
    ? record.raisedQueries
    : [];

  if (existingQueries.length === 0) {
    return record;
  }

  const resolvedAt = actedAt.toISOString();

  return {
    ...record,
    raisedQueries: existingQueries.map((query) =>
      query.stepOrder === stepOrder && !query.resolvedAt
        ? {
            ...query,
            resolvedAt,
            resolvedByAction: action,
          }
        : query,
    ),
  };
}

export function closeDocumentQueryById(
  metadata: unknown,
  queryId: string,
  actedAt: Date,
): DocumentMetadataWithQueries {
  const record = getDocumentMetadataWithQueries(metadata);
  const existingQueries = Array.isArray(record.raisedQueries)
    ? record.raisedQueries
    : [];

  if (existingQueries.length === 0) {
    return record;
  }

  const resolvedAt = actedAt.toISOString();

  return {
    ...record,
    raisedQueries: existingQueries.map((query) =>
      query.id === queryId && !query.resolvedAt
        ? {
            ...query,
            resolvedAt,
            resolvedByAction: 'CLOSED',
          }
        : query,
    ),
  };
}

export function toDocumentMetadataJsonValue(
  metadata: DocumentMetadataWithQueries,
): Prisma.InputJsonValue {
  return JSON.parse(JSON.stringify(metadata)) as Prisma.InputJsonValue;
}
