import 'dotenv/config';
import fs from 'fs';
import path from 'path';
import {
  closeDbPool,
  getPostgresPool,
  initPostgresSchema,
  isPostgresConfigured,
  writeGlobalChatSnapshotToPostgres,
  writeVaultSnapshotToPostgres,
  type DbHydratedGlobalChatSnapshot,
  type DbHydratedSession,
  type DbHydratedVaultUser,
} from '../server/db/client.ts';

async function main(): Promise<void> {
  if (!isPostgresConfigured()) {
    console.error(
      'DATABASE_URL is not configured. Set DATABASE_URL (postgresql://...) before running db:migrate.'
    );
    process.exit(1);
  }

  await initPostgresSchema();
  const pool = getPostgresPool();
  if (!pool) {
    throw new Error('PostgreSQL pool failed to initialize.');
  }

  const dataDir = path.resolve(process.cwd(), 'data');
  const vaultFile = path.join(dataDir, 'users-vault.json');
  const chatFile = path.join(dataDir, 'global-chat.json');

  let vaultData: { users: DbHydratedVaultUser[]; sessions: DbHydratedSession[] } = {
    users: [],
    sessions: [],
  };

  if (fs.existsSync(vaultFile)) {
    const raw = JSON.parse(fs.readFileSync(vaultFile, 'utf8')) as {
      users?: DbHydratedVaultUser[];
      sessions?: DbHydratedSession[];
    };
    const now = Date.now();
    vaultData = {
      users: Array.isArray(raw.users) ? raw.users : [],
      sessions: Array.isArray(raw.sessions)
        ? raw.sessions.filter((s) => s && typeof s.expiresAt === 'number' && s.expiresAt > now)
        : [],
    };
  }

  let chatData: DbHydratedGlobalChatSnapshot = {
    safetyByUserId: {},
    connections: [],
    blocks: [],
    reports: [],
    messages: [],
  };

  if (fs.existsSync(chatFile)) {
    const raw = JSON.parse(fs.readFileSync(chatFile, 'utf8')) as Partial<DbHydratedGlobalChatSnapshot>;
    chatData = {
      safetyByUserId: raw.safetyByUserId ?? {},
      connections: Array.isArray(raw.connections) ? raw.connections : [],
      blocks: Array.isArray(raw.blocks) ? raw.blocks : [],
      reports: Array.isArray(raw.reports) ? raw.reports : [],
      messages: Array.isArray(raw.messages) ? raw.messages : [],
    };
  }

  const validUserIds = new Set(vaultData.users.map((u) => u.id));
  chatData.connections = chatData.connections.filter(
    (c) => validUserIds.has(c.requesterId) && validUserIds.has(c.recipientId)
  );
  chatData.blocks = chatData.blocks.filter(
    (b) => validUserIds.has(b.blockerId) && validUserIds.has(b.blockedId)
  );
  chatData.reports = chatData.reports.filter(
    (r) => validUserIds.has(r.reporterId) && validUserIds.has(r.reportedUserId)
  );
  chatData.messages = chatData.messages.filter((m) => validUserIds.has(m.senderId));
  for (const uid of Object.keys(chatData.safetyByUserId)) {
    if (!validUserIds.has(uid)) {
      delete chatData.safetyByUserId[uid];
    }
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await writeVaultSnapshotToPostgres(client, vaultData);
    await writeGlobalChatSnapshotToPostgres(client, chatData);
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }

  const providerCount = vaultData.users.reduce(
    (sum, u) => sum + Object.keys(u.vault?.providers ?? {}).length,
    0
  );
  console.log(
    `Migration complete (PostgreSQL): users=${vaultData.users.length}, providerConfigs=${providerCount}, activeSessions=${vaultData.sessions.length}, connections=${chatData.connections.length}, blocks=${chatData.blocks.length}, reports=${chatData.reports.length}, messages=${chatData.messages.length}`
  );
  await closeDbPool();
}

main().catch(async (err) => {
  console.error('JSON-to-PostgreSQL migration failed:', err);
  await closeDbPool().catch(() => {});
  process.exit(1);
});
