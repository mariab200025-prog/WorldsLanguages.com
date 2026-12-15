import fs from 'fs';
import path from 'path';
import { Pool, type PoolClient } from 'pg';
import type { BuiltInProviderId, ProviderTestState } from '../providerConfig.ts';

export interface DbHealthInfo {
  mode: 'postgres' | 'json-local';
  connected: boolean;
  error?: string;
}

export interface PersistedLearningStatePayload {
  profile?: Record<string, unknown>;
  settings?: Record<string, unknown>;
  savedWords?: unknown[];
  speakingSessions?: unknown[];
  mistakes?: unknown[];
  completedGrammarTopics?: string[];
  activityByDate?: Record<string, unknown>;
  updatedAt?: string;
}

let poolInstance: Pool | null = null;
let schemaReady = false;
let schemaInitPromise: Promise<boolean> | null = null;
let writeQueue: Promise<void> = Promise.resolve();

export function isPostgresConfigured(): boolean {
  const url = process.env.DATABASE_URL?.trim();
  return Boolean(url && /^(postgres|postgresql):\/\//i.test(url));
}

function buildPoolSslOption(): false | { rejectUnauthorized: boolean } {
  const sslMode = (process.env.PGSSLMODE || '').trim().toLowerCase();
  if (sslMode === 'disable') return false;
  const dbUrl = (process.env.DATABASE_URL || '').trim().toLowerCase();
  const isLocalHost =
    dbUrl.includes('localhost') || dbUrl.includes('127.0.0.1') || dbUrl.includes('::1');
  if (sslMode === 'require' || sslMode === 'verify-full' || !isLocalHost) {
    return {
      rejectUnauthorized: process.env.PG_SSL_REJECT_UNAUTHORIZED === 'true',
    };
  }
  return false;
}

export function getPostgresPool(): Pool | null {
  if (!isPostgresConfigured()) return null;
  if (poolInstance) return poolInstance;

  poolInstance = new Pool({
    connectionString: process.env.DATABASE_URL!.trim(),
    ssl: buildPoolSslOption(),
    max: Number(process.env.PG_POOL_MAX || 10),
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
  });

  poolInstance.on('error', (err) => {
    console.error('[pg-pool] idle client error:', err.message);
  });

  return poolInstance;
}

export async function initPostgresSchema(): Promise<boolean> {
  const pool = getPostgresPool();
  if (!pool) return false;
  if (schemaReady) return true;
  if (schemaInitPromise) return schemaInitPromise;

  schemaInitPromise = (async () => {
    const schemaPath = path.resolve(process.cwd(), 'server/db/schema.sql');
    const sql = fs.readFileSync(schemaPath, 'utf8');
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(sql);
      await client.query(
        `INSERT INTO schema_migrations (version) VALUES ($1) ON CONFLICT (version) DO NOTHING`,
        ['2026_12_initial_lingoverse_schema']
      );
      await client.query('COMMIT');
      schemaReady = true;
      return true;
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
      schemaInitPromise = null;
    }
  })();

  return schemaInitPromise;
}

export async function getDbHealthStatus(): Promise<DbHealthInfo> {
  if (!isPostgresConfigured()) {
    return { mode: 'json-local', connected: true };
  }
  const pool = getPostgresPool();
  if (!pool) {
    return { mode: 'json-local', connected: false };
  }
  try {
    await pool.query('SELECT 1');
    return { mode: 'postgres', connected: true };
  } catch (err) {
    return {
      mode: 'postgres',
      connected: false,
      error: err instanceof Error ? err.message : 'PostgreSQL connection failed',
    };
  }
}

export function enqueuePostgresSync(task: () => Promise<void>): void {
  if (!isPostgresConfigured()) return;
  writeQueue = writeQueue
    .then(async () => {
      if (!schemaReady) {
        await initPostgresSchema();
      }
      await task();
    })
    .catch((err) => {
      console.error('[pg-sync] write failed:', err instanceof Error ? err.message : err);
    });
}

export async function flushPostgresWrites(): Promise<void> {
  await writeQueue;
}

export async function closeDbPool(): Promise<void> {
  await flushPostgresWrites();
  if (poolInstance) {
    await poolInstance.end().catch(() => {});
    poolInstance = null;
    schemaReady = false;
  }
}

export interface DbHydratedVaultUser {
  id: string;
  name: string;
  email: string;
  passwordHash: string;
  recoveryCodeHash: string;
  nativeLangCode: string;
  targetLangCode: string;
  level: string;
  createdAt: string;
  updatedAt: string;
  vault: {
    activeProvider: BuiltInProviderId | null;
    autoFallback: boolean;
    providers: Partial<
      Record<
        BuiltInProviderId,
        {
          encryptedApiKey: { iv: string; tag: string; ciphertext: string } | null;
          maskedKey: string | null;
          selectedModel: string;
          baseUrl?: string;
          enabled: boolean;
          lastTestState: ProviderTestState;
          lastTestedAt: string | null;
          lastTestMessage: string | null;
          updatedAt: string;
        }
      >
    >;
  };
}

export interface DbHydratedSession {
  tokenHash: string;
  userId: string;
  createdAt: string;
  expiresAt: number;
}

export async function loadVaultSnapshotFromPostgres(): Promise<{
  users: DbHydratedVaultUser[];
  sessions: DbHydratedSession[];
} | null> {
  const pool = getPostgresPool();
  if (!pool) return null;
  await initPostgresSchema();

  const usersRes = await pool.query<{
    id: string;
    name: string;
    email: string;
    password_hash: string;
    recovery_code_hash: string;
    native_lang_code: string;
    target_lang_code: string;
    level: string;
    active_provider: string | null;
    auto_fallback: boolean;
    created_at: Date;
    updated_at: Date;
  }>(
    `SELECT id, name, email, password_hash, recovery_code_hash, native_lang_code, target_lang_code,
            level, active_provider, auto_fallback, created_at, updated_at
     FROM users
     ORDER BY created_at ASC`
  );

  const providersRes = await pool.query<{
    user_id: string;
    provider_id: string;
    encrypted_api_key: { iv: string; tag: string; ciphertext: string } | null;
    masked_key: string | null;
    selected_model: string;
    base_url: string | null;
    enabled: boolean;
    last_test_state: string;
    last_tested_at: Date | null;
    last_test_message: string | null;
    updated_at: Date;
  }>(`SELECT * FROM user_provider_configs`);

  const now = Date.now();
  await pool.query(`DELETE FROM sessions WHERE expires_at <= $1`, [now]).catch(() => {});
  const sessionsRes = await pool.query<{
    token_hash: string;
    user_id: string;
    created_at: Date;
    expires_at: string | number;
  }>(`SELECT token_hash, user_id, created_at, expires_at FROM sessions WHERE expires_at > $1`, [
    now,
  ]);

  const providersByUser = new Map<string, DbHydratedVaultUser['vault']['providers']>();
  for (const row of providersRes.rows) {
    let map = providersByUser.get(row.user_id);
    if (!map) {
      map = {};
      providersByUser.set(row.user_id, map);
    }
    map[row.provider_id as BuiltInProviderId] = {
      encryptedApiKey: row.encrypted_api_key ?? null,
      maskedKey: row.masked_key ?? null,
      selectedModel: row.selected_model,
      baseUrl: row.base_url ?? undefined,
      enabled: Boolean(row.enabled),
      lastTestState: (row.last_test_state as ProviderTestState) || 'untested',
      lastTestedAt: row.last_tested_at ? new Date(row.last_tested_at).toISOString() : null,
      lastTestMessage: row.last_test_message ?? null,
      updatedAt: new Date(row.updated_at).toISOString(),
    };
  }

  const users: DbHydratedVaultUser[] = usersRes.rows.map((u) => ({
    id: u.id,
    name: u.name,
    email: u.email,
    passwordHash: u.password_hash,
    recoveryCodeHash: u.recovery_code_hash,
    nativeLangCode: u.native_lang_code,
    targetLangCode: u.target_lang_code,
    level: u.level,
    createdAt: new Date(u.created_at).toISOString(),
    updatedAt: new Date(u.updated_at).toISOString(),
    vault: {
      activeProvider: (u.active_provider as BuiltInProviderId | null) ?? null,
      autoFallback: Boolean(u.auto_fallback),
      providers: providersByUser.get(u.id) ?? {},
    },
  }));

  const sessions: DbHydratedSession[] = sessionsRes.rows.map((s) => ({
    tokenHash: s.token_hash,
    userId: s.user_id,
    createdAt: new Date(s.created_at).toISOString(),
    expiresAt: Number(s.expires_at),
  }));

  return { users, sessions };
}

export async function writeVaultSnapshotToPostgres(
  clientOrPool: Pool | PoolClient,
  data: {
    users: DbHydratedVaultUser[];
    sessions: DbHydratedSession[];
  }
): Promise<void> {
  for (const user of data.users) {
    await clientOrPool.query(
      `INSERT INTO users (
        id, name, email, password_hash, recovery_code_hash,
        native_lang_code, target_lang_code, level,
        active_provider, auto_fallback, created_at, updated_at
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
      ON CONFLICT (id) DO UPDATE SET
        name = EXCLUDED.name,
        email = EXCLUDED.email,
        password_hash = EXCLUDED.password_hash,
        recovery_code_hash = EXCLUDED.recovery_code_hash,
        native_lang_code = EXCLUDED.native_lang_code,
        target_lang_code = EXCLUDED.target_lang_code,
        level = EXCLUDED.level,
        active_provider = EXCLUDED.active_provider,
        auto_fallback = EXCLUDED.auto_fallback,
        updated_at = EXCLUDED.updated_at`,
      [
        user.id,
        user.name,
        user.email,
        user.passwordHash,
        user.recoveryCodeHash,
        user.nativeLangCode,
        user.targetLangCode,
        user.level,
        user.vault.activeProvider,
        Boolean(user.vault.autoFallback),
        user.createdAt,
        user.updatedAt,
      ]
    );

    const activeProviderIds = Object.keys(user.vault.providers);
    if (activeProviderIds.length === 0) {
      await clientOrPool.query(`DELETE FROM user_provider_configs WHERE user_id = $1`, [user.id]);
    } else {
      await clientOrPool.query(
        `DELETE FROM user_provider_configs WHERE user_id = $1 AND provider_id <> ALL($2::text[])`,
        [user.id, activeProviderIds]
      );
    }

    for (const [providerId, cfg] of Object.entries(user.vault.providers)) {
      if (!cfg) continue;
      await clientOrPool.query(
        `INSERT INTO user_provider_configs (
          user_id, provider_id, encrypted_api_key, masked_key, selected_model,
          base_url, enabled, last_test_state, last_tested_at, last_test_message, updated_at
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
        ON CONFLICT (user_id, provider_id) DO UPDATE SET
          encrypted_api_key = EXCLUDED.encrypted_api_key,
          masked_key = EXCLUDED.masked_key,
          selected_model = EXCLUDED.selected_model,
          base_url = EXCLUDED.base_url,
          enabled = EXCLUDED.enabled,
          last_test_state = EXCLUDED.last_test_state,
          last_tested_at = EXCLUDED.last_tested_at,
          last_test_message = EXCLUDED.last_test_message,
          updated_at = EXCLUDED.updated_at`,
        [
          user.id,
          providerId,
          cfg.encryptedApiKey ? JSON.stringify(cfg.encryptedApiKey) : null,
          cfg.maskedKey,
          cfg.selectedModel,
          cfg.baseUrl ?? null,
          Boolean(cfg.enabled),
          cfg.lastTestState,
          cfg.lastTestedAt,
          cfg.lastTestMessage,
          cfg.updatedAt,
        ]
      );
    }
  }

  const now = Date.now();
  const validSessions = data.sessions.filter((s) => s.expiresAt > now);
  const validTokenHashes = validSessions.map((s) => s.tokenHash);
  if (validTokenHashes.length === 0) {
    await clientOrPool.query(`DELETE FROM sessions`);
  } else {
    await clientOrPool.query(`DELETE FROM sessions WHERE token_hash <> ALL($1::text[])`, [
      validTokenHashes,
    ]);
  }
  for (const s of validSessions) {
    await clientOrPool.query(
      `INSERT INTO sessions (token_hash, user_id, created_at, expires_at)
       VALUES ($1,$2,$3,$4)
       ON CONFLICT (token_hash) DO UPDATE SET
         user_id = EXCLUDED.user_id,
         expires_at = EXCLUDED.expires_at`,
      [s.tokenHash, s.userId, s.createdAt, s.expiresAt]
    );
  }
}

export function scheduleVaultPostgresSync(data: {
  users: DbHydratedVaultUser[];
  sessions: DbHydratedSession[];
}): void {
  const snapshotUsers = structuredClone(data.users);
  const snapshotSessions = structuredClone(data.sessions);
  enqueuePostgresSync(async () => {
    const pool = getPostgresPool();
    if (!pool) return;
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await writeVaultSnapshotToPostgres(client, {
        users: snapshotUsers,
        sessions: snapshotSessions,
      });
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  });
}

export async function getUserLearningStateFromPostgres(
  userId: string
): Promise<PersistedLearningStatePayload | null> {
  const pool = getPostgresPool();
  if (!pool) return null;
  await initPostgresSchema();

  const res = await pool.query<{
    profile_json: Record<string, unknown>;
    voice_settings_json: Record<string, unknown>;
    saved_words_json: unknown[];
    speaking_sessions_json: unknown[];
    mistakes_json: unknown[];
    completed_grammar_json: string[];
    activity_by_date_json: Record<string, unknown>;
    updated_at: Date;
  }>(
    `SELECT profile_json, voice_settings_json, saved_words_json, speaking_sessions_json,
            mistakes_json, completed_grammar_json, activity_by_date_json, updated_at
     FROM user_app_settings WHERE user_id = $1`,
    [userId]
  );
  if (res.rows.length === 0) return null;
  const row = res.rows[0];
  return {
    profile: row.profile_json,
    settings: row.voice_settings_json,
    savedWords: row.saved_words_json,
    speakingSessions: row.speaking_sessions_json,
    mistakes: row.mistakes_json,
    completedGrammarTopics: row.completed_grammar_json,
    activityByDate: row.activity_by_date_json,
    updatedAt: new Date(row.updated_at).toISOString(),
  };
}

export async function saveUserLearningStateToPostgres(
  userId: string,
  payload: PersistedLearningStatePayload
): Promise<void> {
  const pool = getPostgresPool();
  if (!pool) return;
  await initPostgresSchema();

  const updatedAt = payload.updatedAt || new Date().toISOString();
  await pool.query(
    `INSERT INTO user_app_settings (
      user_id, profile_json, voice_settings_json, saved_words_json,
      speaking_sessions_json, mistakes_json, completed_grammar_json,
      activity_by_date_json, updated_at
    ) VALUES ($1,$2::jsonb,$3::jsonb,$4::jsonb,$5::jsonb,$6::jsonb,$7::jsonb,$8::jsonb,$9)
    ON CONFLICT (user_id) DO UPDATE SET
      profile_json = EXCLUDED.profile_json,
      voice_settings_json = EXCLUDED.voice_settings_json,
      saved_words_json = EXCLUDED.saved_words_json,
      speaking_sessions_json = EXCLUDED.speaking_sessions_json,
      mistakes_json = EXCLUDED.mistakes_json,
      completed_grammar_json = EXCLUDED.completed_grammar_json,
      activity_by_date_json = EXCLUDED.activity_by_date_json,
      updated_at = EXCLUDED.updated_at`,
    [
      userId,
      JSON.stringify(payload.profile ?? {}),
      JSON.stringify(payload.settings ?? {}),
      JSON.stringify(Array.isArray(payload.savedWords) ? payload.savedWords : []),
      JSON.stringify(Array.isArray(payload.speakingSessions) ? payload.speakingSessions : []),
      JSON.stringify(Array.isArray(payload.mistakes) ? payload.mistakes : []),
      JSON.stringify(
        Array.isArray(payload.completedGrammarTopics) ? payload.completedGrammarTopics : []
      ),
      JSON.stringify(payload.activityByDate ?? {}),
      updatedAt,
    ]
  );

  // Also record latest summary snapshot into learning_history when sessions grow
  if (Array.isArray(payload.speakingSessions) && payload.speakingSessions.length > 0) {
    const latest = payload.speakingSessions[0] as { id?: string } | undefined;
    if (latest?.id) {
      await pool.query(
        `INSERT INTO learning_history (id, user_id, kind, payload, created_at)
         VALUES ($1,$2,'speaking_session',$3::jsonb,NOW())
         ON CONFLICT (id) DO NOTHING`,
        [`lh_${latest.id}`, userId, JSON.stringify(latest)]
      );
    }
  }
}

export interface DbHydratedGlobalChatSnapshot {
  safetyByUserId: Record<
    string,
    { ageGroup: 'adult' | 'under_18'; privateCallPolicy: 'connections_only' | 'everyone' | 'nobody'; safeMode: boolean }
  >;
  connections: Array<{
    id: string;
    requesterId: string;
    recipientId: string;
    status: 'pending' | 'accepted';
    createdAt: string;
    updatedAt: string;
  }>;
  blocks: Array<{ blockerId: string; blockedId: string; createdAt: string }>;
  reports: Array<{
    id: string;
    reporterId: string;
    reportedUserId: string;
    reason: string;
    createdAt: string;
  }>;
  messages: Array<{
    id: string;
    channelType: 'room' | 'dm';
    channelId: string;
    senderId: string;
    senderName: string;
    text: string;
    createdAt: string;
  }>;
}

export async function loadGlobalChatSnapshotFromPostgres(): Promise<DbHydratedGlobalChatSnapshot | null> {
  const pool = getPostgresPool();
  if (!pool) return null;
  await initPostgresSchema();

  const [safetyRes, connRes, blockRes, reportRes, msgRes] = await Promise.all([
    pool.query<{
      user_id: string;
      age_group: 'adult' | 'under_18';
      private_call_policy: 'connections_only' | 'everyone' | 'nobody';
      safe_mode: boolean;
    }>(`SELECT user_id, age_group, private_call_policy, safe_mode FROM global_chat_safety`),
    pool.query<{
      id: string;
      requester_id: string;
      recipient_id: string;
      status: 'pending' | 'accepted';
      created_at: Date;
      updated_at: Date;
    }>(`SELECT id, requester_id, recipient_id, status, created_at, updated_at FROM global_chat_connections`),
    pool.query<{ blocker_id: string; blocked_id: string; created_at: Date }>(
      `SELECT blocker_id, blocked_id, created_at FROM global_chat_blocks`
    ),
    pool.query<{
      id: string;
      reporter_id: string;
      reported_user_id: string;
      reason: string;
      created_at: Date;
    }>(`SELECT id, reporter_id, reported_user_id, reason, created_at FROM global_chat_reports`),
    pool.query<{
      id: string;
      channel_type: 'room' | 'dm';
      channel_id: string;
      sender_id: string;
      sender_name: string;
      text: string;
      created_at: Date;
    }>(
      `SELECT id, channel_type, channel_id, sender_id, sender_name, text, created_at
       FROM global_chat_messages
       ORDER BY created_at ASC`
    ),
  ]);

  const safetyByUserId: DbHydratedGlobalChatSnapshot['safetyByUserId'] = {};
  for (const row of safetyRes.rows) {
    safetyByUserId[row.user_id] = {
      ageGroup: row.age_group,
      privateCallPolicy: row.private_call_policy,
      safeMode: Boolean(row.safe_mode),
    };
  }

  return {
    safetyByUserId,
    connections: connRes.rows.map((c) => ({
      id: c.id,
      requesterId: c.requester_id,
      recipientId: c.recipient_id,
      status: c.status,
      createdAt: new Date(c.created_at).toISOString(),
      updatedAt: new Date(c.updated_at).toISOString(),
    })),
    blocks: blockRes.rows.map((b) => ({
      blockerId: b.blocker_id,
      blockedId: b.blocked_id,
      createdAt: new Date(b.created_at).toISOString(),
    })),
    reports: reportRes.rows.map((r) => ({
      id: r.id,
      reporterId: r.reporter_id,
      reportedUserId: r.reported_user_id,
      reason: r.reason,
      createdAt: new Date(r.created_at).toISOString(),
    })),
    messages: msgRes.rows.map((m) => ({
      id: m.id,
      channelType: m.channel_type,
      channelId: m.channel_id,
      senderId: m.sender_id,
      senderName: m.sender_name,
      text: m.text,
      createdAt: new Date(m.created_at).toISOString(),
    })),
  };
}

export async function writeGlobalChatSnapshotToPostgres(
  clientOrPool: Pool | PoolClient,
  data: DbHydratedGlobalChatSnapshot
): Promise<void> {
  for (const [userId, s] of Object.entries(data.safetyByUserId)) {
    await clientOrPool.query(
      `INSERT INTO global_chat_safety (user_id, age_group, private_call_policy, safe_mode, updated_at)
       VALUES ($1,$2,$3,$4,NOW())
       ON CONFLICT (user_id) DO UPDATE SET
         age_group = EXCLUDED.age_group,
         private_call_policy = EXCLUDED.private_call_policy,
         safe_mode = EXCLUDED.safe_mode,
         updated_at = NOW()`,
      [userId, s.ageGroup, s.privateCallPolicy, Boolean(s.safeMode)]
    );
  }

  const connIds = data.connections.map((c) => c.id);
  if (connIds.length === 0) {
    await clientOrPool.query(`DELETE FROM global_chat_connections`);
  } else {
    await clientOrPool.query(`DELETE FROM global_chat_connections WHERE id <> ALL($1::text[])`, [
      connIds,
    ]);
  }
  for (const c of data.connections) {
    await clientOrPool.query(
      `INSERT INTO global_chat_connections (id, requester_id, recipient_id, status, created_at, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6)
       ON CONFLICT (id) DO UPDATE SET
         status = EXCLUDED.status,
         updated_at = EXCLUDED.updated_at`,
      [c.id, c.requesterId, c.recipientId, c.status, c.createdAt, c.updatedAt]
    );
  }

  await clientOrPool.query(`DELETE FROM global_chat_blocks`);
  for (const b of data.blocks) {
    await clientOrPool.query(
      `INSERT INTO global_chat_blocks (blocker_id, blocked_id, created_at)
       VALUES ($1,$2,$3)
       ON CONFLICT (blocker_id, blocked_id) DO NOTHING`,
      [b.blockerId, b.blockedId, b.createdAt]
    );
  }

  for (const r of data.reports) {
    await clientOrPool.query(
      `INSERT INTO global_chat_reports (id, reporter_id, reported_user_id, reason, created_at)
       VALUES ($1,$2,$3,$4,$5)
       ON CONFLICT (id) DO NOTHING`,
      [r.id, r.reporterId, r.reportedUserId, r.reason, r.createdAt]
    );
  }

  for (const m of data.messages) {
    await clientOrPool.query(
      `INSERT INTO global_chat_messages (id, channel_type, channel_id, sender_id, sender_name, text, created_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7)
       ON CONFLICT (id) DO NOTHING`,
      [m.id, m.channelType, m.channelId, m.senderId, m.senderName, m.text, m.createdAt]
    );
  }
}

export function scheduleGlobalChatPostgresSync(data: DbHydratedGlobalChatSnapshot): void {
  const cloned = structuredClone(data);
  enqueuePostgresSync(async () => {
    const pool = getPostgresPool();
    if (!pool) return;
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await writeGlobalChatSnapshotToPostgres(client, cloned);
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  });
}
