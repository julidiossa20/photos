import { EntitySchema } from 'typeorm';

export const sessions = new EntitySchema<{
  id: string;
  userId: string;
  channel: 'web' | 'android';
  expiresAt: Date;
  revokedAt: Date | null;
}>({
  name: 'Session',
  tableName: 'sessions',
  columns: {
    id: { type: 'uuid', primary: true },
    userId: { name: 'user_id', type: 'uuid' },
    channel: { type: 'varchar', length: 7 },
    expiresAt: { name: 'expires_at', type: 'timestamptz' },
    revokedAt: { name: 'revoked_at', type: 'timestamptz', nullable: true },
  },
});

export const refreshTokens = new EntitySchema<{
  hash: string;
  sessionId: string;
  consumedAt: Date | null;
}>({
  name: 'RefreshToken',
  tableName: 'refresh_tokens',
  columns: {
    hash: { type: 'char', length: 64, primary: true },
    sessionId: { name: 'session_id', type: 'uuid' },
    consumedAt: { name: 'consumed_at', type: 'timestamptz', nullable: true },
  },
});
