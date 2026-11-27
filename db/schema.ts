import { sqliteTable, text, integer, primaryKey } from 'drizzle-orm/sqlite-core';
export const rooms = sqliteTable('rooms', {
  code: text('code').primaryKey(),
  state: text('state').notNull(),
  revision: integer('revision').notNull(),
  expiresAt: integer('expires_at').notNull(),
  createdAt: integer('created_at').notNull(),
});

export const roomPresence = sqliteTable('room_presence', {
  roomCode: text('room_code').notNull().references(() => rooms.code, { onDelete: 'cascade' }),
  playerId: text('player_id').notNull(),
  lastSeenAt: integer('last_seen_at').notNull(),
  connected: integer('connected', { mode: 'boolean' }).notNull(),
}, table => [primaryKey({ columns: [table.roomCode, table.playerId] })]);
