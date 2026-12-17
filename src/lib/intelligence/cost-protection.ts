import crypto from "node:crypto";
import { neon } from "@neondatabase/serverless";
import { DatabaseConfigError, type QueryExecutor } from "../briefs-db";

function getDefaultQueryExecutor(): QueryExecutor {
  const connectionString = process.env.DATABASE_URL?.trim();
  if (!connectionString) {
    throw new DatabaseConfigError();
  }
  const sql = neon(connectionString);
  return async (text: string, params: unknown[] = []) => {
    const rows = await sql.query(text, params);
    return rows as Record<string, unknown>[];
  };
}

export const DEFAULT_GEMINI_FLASH_LITE_CALL_USD = 0.0008;
export const DEFAULT_BUDGET_RESERVATION_USD = 0.002;
export const GLOBAL_LIVE_TEST_MAX_USD = 2.0;

export interface GlobalLiveTestBudgetStatus {
  maxTotalUsd: number;
  spentUsd: number;
  reservedUsd: number;
  remainingUsd: number;
  completedCalls: number;
  cacheHits: number;
  isExceeded: boolean;
}

export interface AiBudgetPolicy {
  userId: string;
  dailyLimitUsd: number;
  monthlyLimitUsd: number;
  hardStop: boolean;
}

export interface AiBudgetStatus {
  policy: AiBudgetPolicy;
  platformMaxDailyUsd: number;
  platformMaxMonthlyUsd: number;
  canRaiseCaps: boolean;
  dailySpendUsd: number;
  monthlySpendUsd: number;
  activeReservedUsd: number;
  callsToday: number;
  callsLast30Days: number;
  cacheHitsLast30Days: number;
  remainingDailyUsd: number;
  remainingMonthlyUsd: number;
  isExceeded: boolean;
}

export class BudgetExceededError extends Error {
  readonly statusCode = 429;
  readonly budgetStatus: AiBudgetStatus;

  constructor(message: string, budgetStatus: AiBudgetStatus) {
    super(message);
    this.name = "BudgetExceededError";
    this.budgetStatus = budgetStatus;
  }
}

export class BudgetCapForbiddenError extends Error {
  readonly statusCode = 403;

  constructor(
    message = "Spending caps are platform-controlled. Ordinary users cannot increase limits or disable hard stops."
  ) {
    super(message);
    this.name = "BudgetCapForbiddenError";
  }
}

export function getPlatformMaxLimits(): {
  daily: number;
  monthly: number;
} {
  const rawDaily = Number(
    process.env.BIDSIFT_PLATFORM_MAX_DAILY_AI_BUDGET_USD ??
      process.env.BIDSIFT_DAILY_AI_BUDGET_USD ??
      "1.00"
  );
  const rawMonthly = Number(
    process.env.BIDSIFT_PLATFORM_MAX_MONTHLY_AI_BUDGET_USD ??
      process.env.BIDSIFT_MONTHLY_AI_BUDGET_USD ??
      "10.00"
  );
  const daily = Number.isFinite(rawDaily) && rawDaily >= 0 ? rawDaily : 1.0;
  const monthly =
    Number.isFinite(rawMonthly) && rawMonthly >= daily
      ? rawMonthly
      : Math.max(daily, 10.0);
  return { daily, monthly };
}

export function isPlatformAdminUser(userId: string): boolean {
  const raw = process.env.BIDSIFT_ADMIN_USER_IDS?.trim();
  if (!raw) return false;
  const allowset = new Set(
    raw
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)
  );
  return allowset.has(userId);
}

/**
 * Computes conservative USD expenditure from Gemini 2.5 Flash-Lite token rates
 * ($0.10 / 1M input tokens, $0.40 / 1M output tokens), falling back to a fixed
 * minimum estimate when token counts are omitted.
 */
export function estimateModelCallCostUsd(params: {
  promptTokens?: number;
  completionTokens?: number;
  cacheHit?: boolean;
}): number {
  if (params.cacheHit) return 0;
  const pt = Math.max(0, params.promptTokens ?? 0);
  const ct = Math.max(0, params.completionTokens ?? 0);
  if (pt === 0 && ct === 0) {
    return DEFAULT_GEMINI_FLASH_LITE_CALL_USD;
  }
  const cost = (pt * 0.1 + ct * 0.4) / 1_000_000;
  return Number(cost.toFixed(6));
}

export async function getUserAiBudgetStatus(
  userId: string,
  query: QueryExecutor = getDefaultQueryExecutor()
): Promise<AiBudgetStatus> {
  const platformMax = getPlatformMaxLimits();
  const canRaiseCaps = isPlatformAdminUser(userId);

  const [policyRows, spendRows] = await Promise.all([
    query(
      `SELECT user_id, daily_limit_usd, monthly_limit_usd, hard_stop
       FROM ai_budget_policies
       WHERE user_id = $1
       LIMIT 1`,
      [userId]
    ),
    query(
      `SELECT
         COALESCE(SUM(estimated_cost_usd) FILTER (
           WHERE COALESCE(is_live_test, FALSE) = FALSE
             AND cache_hit = FALSE
             AND (status IN ('completed', 'uncertain_timeout') OR (status = 'reserved' AND created_at >= NOW() - INTERVAL '15 minutes'))
             AND created_at >= date_trunc('day', NOW())
         ), 0)::float8 AS daily_spend,
         COALESCE(SUM(estimated_cost_usd) FILTER (
           WHERE COALESCE(is_live_test, FALSE) = FALSE
             AND cache_hit = FALSE
             AND (status IN ('completed', 'uncertain_timeout') OR (status = 'reserved' AND created_at >= NOW() - INTERVAL '15 minutes'))
             AND created_at >= NOW() - INTERVAL '30 days'
         ), 0)::float8 AS monthly_spend,
         COALESCE(SUM(estimated_cost_usd) FILTER (
           WHERE COALESCE(is_live_test, FALSE) = FALSE
             AND cache_hit = FALSE
             AND status = 'reserved'
             AND created_at >= NOW() - INTERVAL '15 minutes'
         ), 0)::float8 AS active_reserved,
         COUNT(*) FILTER (WHERE COALESCE(is_live_test, FALSE) = FALSE AND cache_hit = FALSE AND status IN ('completed', 'uncertain_timeout') AND created_at >= date_trunc('day', NOW()))::int AS calls_today,
         COUNT(*) FILTER (WHERE COALESCE(is_live_test, FALSE) = FALSE AND cache_hit = FALSE AND status IN ('completed', 'uncertain_timeout') AND created_at >= NOW() - INTERVAL '30 days')::int AS calls_30d,
         COUNT(*) FILTER (WHERE COALESCE(is_live_test, FALSE) = FALSE AND cache_hit = TRUE AND created_at >= NOW() - INTERVAL '30 days')::int AS cache_hits_30d
       FROM ai_usage_logs
       WHERE user_id = $1`,
      [userId]
    ),
  ]);

  const policyRow = policyRows[0];
  const requestedDaily = policyRow
    ? Number(policyRow.daily_limit_usd)
    : platformMax.daily;
  const requestedMonthly = policyRow
    ? Number(policyRow.monthly_limit_usd)
    : platformMax.monthly;

  // Platform limits act as an invariant non-bypassable ceiling, and hardStop is always true
  const policy: AiBudgetPolicy = {
    userId,
    dailyLimitUsd: Math.min(platformMax.daily, Math.max(0, requestedDaily)),
    monthlyLimitUsd: Math.min(platformMax.monthly, Math.max(0, requestedMonthly)),
    hardStop: true,
  };

  const spend = spendRows[0] ?? {};
  const dailySpendUsd = Number(spend.daily_spend ?? 0);
  const monthlySpendUsd = Number(spend.monthly_spend ?? 0);
  const activeReservedUsd = Number(spend.active_reserved ?? 0);
  const callsToday = Number(spend.calls_today ?? 0);
  const callsLast30Days = Number(spend.calls_30d ?? 0);
  const cacheHitsLast30Days = Number(spend.cache_hits_30d ?? 0);

  const remainingDailyUsd = Math.max(
    0,
    Number((policy.dailyLimitUsd - dailySpendUsd).toFixed(6))
  );
  const remainingMonthlyUsd = Math.max(
    0,
    Number((policy.monthlyLimitUsd - monthlySpendUsd).toFixed(6))
  );
  const isExceeded =
    dailySpendUsd >= policy.dailyLimitUsd ||
    monthlySpendUsd >= policy.monthlyLimitUsd;

  return {
    policy,
    platformMaxDailyUsd: platformMax.daily,
    platformMaxMonthlyUsd: platformMax.monthly,
    canRaiseCaps,
    dailySpendUsd,
    monthlySpendUsd,
    activeReservedUsd,
    callsToday,
    callsLast30Days,
    cacheHitsLast30Days,
    remainingDailyUsd,
    remainingMonthlyUsd,
    isExceeded,
  };
}

/**
 * Updates AI budget policy safely:
 * - Ordinary users can ONLY lower limits within platform bounds and cannot disable hardStop.
 * - Admin overrides (BIDSIFT_ADMIN_USER_IDS) can set values up to platformMax.
 */
export async function upsertUserAiBudgetPolicy(
  input: {
    userId: string;
    dailyLimitUsd: number;
    monthlyLimitUsd: number;
    hardStop?: boolean;
    isAdminOverride?: boolean;
  },
  query: QueryExecutor = getDefaultQueryExecutor()
): Promise<AiBudgetPolicy> {
  const isAdmin = input.isAdminOverride ?? isPlatformAdminUser(input.userId);
  const platformMax = getPlatformMaxLimits();
  const current = await getUserAiBudgetStatus(input.userId, query);

  const daily = Math.max(0, Number(input.dailyLimitUsd));
  const monthly = Math.max(daily, Number(input.monthlyLimitUsd));

  if (!isAdmin) {
    if (input.hardStop === false) {
      throw new BudgetCapForbiddenError(
        "Disabling the AI hard spending stop is restricted to platform administrators."
      );
    }
    if (
      daily > platformMax.daily ||
      monthly > platformMax.monthly ||
      daily > current.policy.dailyLimitUsd ||
      monthly > current.policy.monthlyLimitUsd
    ) {
      throw new BudgetCapForbiddenError(
        `You cannot increase your AI spending cap above your current limit ($${current.policy.dailyLimitUsd.toFixed(2)} daily / $${current.policy.monthlyLimitUsd.toFixed(2)} monthly).`
      );
    }
  }

  const effectiveDaily = Math.min(platformMax.daily, daily);
  const effectiveMonthly = Math.min(platformMax.monthly, monthly);

  await query(
    `INSERT INTO ai_budget_policies (user_id, daily_limit_usd, monthly_limit_usd, hard_stop, updated_at)
     VALUES ($1, $2, $3, TRUE, NOW())
     ON CONFLICT (user_id) DO UPDATE SET
       daily_limit_usd = EXCLUDED.daily_limit_usd,
       monthly_limit_usd = EXCLUDED.monthly_limit_usd,
       hard_stop = TRUE,
       updated_at = NOW()`,
    [input.userId, effectiveDaily, effectiveMonthly]
  );

  return {
    userId: input.userId,
    dailyLimitUsd: effectiveDaily,
    monthlyLimitUsd: effectiveMonthly,
    hardStop: true,
  };
}

export async function assertWithinAiSpendingLimit(
  userId: string,
  estimatedNextCallUsd = DEFAULT_GEMINI_FLASH_LITE_CALL_USD,
  query: QueryExecutor = getDefaultQueryExecutor()
): Promise<AiBudgetStatus> {
  const status = await getUserAiBudgetStatus(userId, query);

  if (status.dailySpendUsd + estimatedNextCallUsd > status.policy.dailyLimitUsd) {
    throw new BudgetExceededError(
      `Daily AI spending limit reached ($${status.dailySpendUsd.toFixed(4)} / $${status.policy.dailyLimitUsd.toFixed(2)}). Open cached analyses or wait until the next UTC day.`,
      status
    );
  }

  if (
    status.monthlySpendUsd + estimatedNextCallUsd >
    status.policy.monthlyLimitUsd
  ) {
    throw new BudgetExceededError(
      `Monthly AI spending limit reached ($${status.monthlySpendUsd.toFixed(4)} / $${status.policy.monthlyLimitUsd.toFixed(2)}).`,
      status
    );
  }

  return status;
}

export async function getGlobalLiveTestBudgetStatus(
  query: QueryExecutor = getDefaultQueryExecutor()
): Promise<GlobalLiveTestBudgetStatus> {
  const [ceilingRows, usageRows] = await Promise.all([
    query(
      `SELECT LEAST($1::numeric, COALESCE(max_total_usd, $1::numeric))::float8 AS max_total
       FROM ai_live_test_budget
       WHERE id = 'phase4b_global'
       LIMIT 1`,
      [GLOBAL_LIVE_TEST_MAX_USD]
    ),
    query(
      `SELECT
         COALESCE(SUM(estimated_cost_usd) FILTER (
           WHERE is_live_test = TRUE AND cache_hit = FALSE AND status IN ('completed', 'uncertain_timeout')
         ), 0)::float8 AS spent,
         COALESCE(SUM(estimated_cost_usd) FILTER (
           WHERE is_live_test = TRUE AND cache_hit = FALSE AND status = 'reserved'
             AND created_at >= NOW() - INTERVAL '15 minutes'
         ), 0)::float8 AS reserved,
         COUNT(*) FILTER (
           WHERE is_live_test = TRUE AND cache_hit = FALSE AND status IN ('completed', 'uncertain_timeout')
         )::int AS completed_calls,
         COUNT(*) FILTER (
           WHERE is_live_test = TRUE AND cache_hit = TRUE
         )::int AS cache_hits
       FROM ai_usage_logs`,
      []
    ),
  ]);

  const maxTotalUsd = Math.min(
    GLOBAL_LIVE_TEST_MAX_USD,
    Number(ceilingRows[0]?.max_total ?? GLOBAL_LIVE_TEST_MAX_USD)
  );
  const u = usageRows[0] ?? {};
  const spentUsd = Number(u.spent ?? 0);
  const reservedUsd = Number(u.reserved ?? 0);
  const committed = spentUsd + reservedUsd;
  const remainingUsd = Math.max(
    0,
    Number((maxTotalUsd - committed).toFixed(6))
  );

  return {
    maxTotalUsd,
    spentUsd: Number(spentUsd.toFixed(6)),
    reservedUsd: Number(reservedUsd.toFixed(6)),
    remainingUsd,
    completedCalls: Number(u.completed_calls ?? 0),
    cacheHits: Number(u.cache_hits ?? 0),
    isExceeded: committed >= maxTotalUsd,
  };
}

/**
 * Atomically checks budget ceilings and reserves an estimated spend slot.
 * When executed against Neon (`!query`), uses an explicit two-statement
 * PostgreSQL transaction (`sql.transaction`) so Statement 1 acquires
 * `pg_advisory_xact_lock` BEFORE Statement 2 takes its READ COMMITTED snapshot
 * of `ai_usage_logs`, guaranteeing strict serialization under concurrent calls.
 * When `isLiveTest: true`, also enforces the global $2.00 test spending cap
 * without modifying normal customer spending limits.
 */
export async function reserveAiBudgetSlot(
  params: {
    userId: string;
    jobId?: string | null;
    opportunityId?: string | null;
    contentHash: string;
    profileVersion: number | null;
    providerModel: string;
    reserveAmountUsd?: number;
    isLiveTest?: boolean;
    passIndex?: number;
    sectionScope?: string | null;
  },
  query?: QueryExecutor
): Promise<{ reservationId: string; reservedAmountUsd: number }> {
  const reserveAmountUsd = Math.max(
    0.0001,
    params.reserveAmountUsd ?? DEFAULT_BUDGET_RESERVATION_USD
  );
  const isLiveTest = Boolean(params.isLiveTest);
  const platformMax = getPlatformMaxLimits();
  const reservationId = `ai_${crypto.randomUUID()}`;

  const cteBody = `
    effective_policy AS (
      SELECT
        LEAST($2::numeric, COALESCE((SELECT daily_limit_usd FROM ai_budget_policies WHERE user_id = $1), $2::numeric)) AS daily_cap,
        LEAST($3::numeric, COALESCE((SELECT monthly_limit_usd FROM ai_budget_policies WHERE user_id = $1), $3::numeric)) AS monthly_cap,
        LEAST($12::numeric, COALESCE((SELECT max_total_usd FROM ai_live_test_budget WHERE id = 'phase4b_global' LIMIT 1), $12::numeric)) AS global_test_cap
    ),
    current_spend AS (
      SELECT
        COALESCE(SUM(estimated_cost_usd) FILTER (
          WHERE user_id = $1
            AND COALESCE(is_live_test, FALSE) = FALSE
            AND cache_hit = FALSE
            AND (status IN ('completed', 'uncertain_timeout') OR (status = 'reserved' AND created_at >= NOW() - INTERVAL '15 minutes'))
            AND created_at >= date_trunc('day', NOW())
        ), 0) AS daily_spend,
        COALESCE(SUM(estimated_cost_usd) FILTER (
          WHERE user_id = $1
            AND COALESCE(is_live_test, FALSE) = FALSE
            AND cache_hit = FALSE
            AND (status IN ('completed', 'uncertain_timeout') OR (status = 'reserved' AND created_at >= NOW() - INTERVAL '15 minutes'))
            AND created_at >= NOW() - INTERVAL '30 days'
        ), 0) AS monthly_spend,
        COALESCE(SUM(estimated_cost_usd) FILTER (
          WHERE is_live_test = TRUE
            AND cache_hit = FALSE
            AND (status IN ('completed', 'uncertain_timeout') OR (status = 'reserved' AND created_at >= NOW() - INTERVAL '15 minutes'))
        ), 0) AS global_test_spend
      FROM ai_usage_logs
    )
    INSERT INTO ai_usage_logs (
      id, user_id, job_id, opportunity_id, content_hash,
      profile_version, provider_model, cache_hit, prompt_tokens, completion_tokens,
      estimated_cost_usd, status, is_live_test, pass_index, section_scope
    )
    SELECT
      $4, $1, $5, $6, $7,
      $8, $9, FALSE, 0, 0,
      $10, 'reserved', $11, $13, $14
    FROM effective_policy p, current_spend s
    WHERE (
      $11 = TRUE AND (s.global_test_spend + $10::numeric) <= p.global_test_cap
    ) OR (
      $11 = FALSE
      AND (s.daily_spend + $10::numeric) <= p.daily_cap
      AND (s.monthly_spend + $10::numeric) <= p.monthly_cap
    )
    RETURNING id`;

  const insertParams = [
    params.userId,
    platformMax.daily,
    platformMax.monthly,
    reservationId,
    params.jobId ?? null,
    params.opportunityId ?? null,
    params.contentHash,
    params.profileVersion,
    params.providerModel,
    reserveAmountUsd,
    isLiveTest,
    GLOBAL_LIVE_TEST_MAX_USD,
    Math.max(1, params.passIndex ?? 1),
    params.sectionScope ?? null,
  ];

  let insertedRows: Record<string, unknown>[];
  if (!query) {
    const connectionString = process.env.DATABASE_URL?.trim();
    if (!connectionString) {
      throw new DatabaseConfigError();
    }
    const sql = neon(connectionString);
    const lockKey = isLiveTest ? "bidsift_global_live_test_budget" : params.userId;
    const txnResults = await sql.transaction([
      sql.query(`SELECT pg_advisory_xact_lock(hashtext($1), hashtext($2)) AS locked`, [
        lockKey,
        isLiveTest ? "global" : params.userId,
      ]),
      sql.query(`WITH ${cteBody}`, insertParams),
    ]);
    insertedRows = (txnResults[1] ?? []) as Record<string, unknown>[];
  } else {
    insertedRows = await query(
      `WITH locked AS (
         SELECT pg_advisory_xact_lock(hashtext($1)) AS lock_acquired
       ),
       ${cteBody}`,
      insertParams
    );
  }

  if (!insertedRows[0]) {
    if (isLiveTest) {
      const testBudget = await getGlobalLiveTestBudgetStatus(query);
      const syntheticStatus = await getUserAiBudgetStatus(params.userId, query);
      throw new BudgetExceededError(
        `Global live test budget limit reached ($${(
          testBudget.spentUsd + testBudget.reservedUsd
        ).toFixed(4)} / $${testBudget.maxTotalUsd.toFixed(2)}). Refusing to exceed $2.00 limit.`,
        syntheticStatus
      );
    }
    const status = await getUserAiBudgetStatus(params.userId, query);
    throw new BudgetExceededError(
      `Concurrent AI budget reservation denied: daily ($${status.dailySpendUsd.toFixed(4)}/$${status.policy.dailyLimitUsd.toFixed(2)}) or monthly ($${status.monthlySpendUsd.toFixed(4)}/$${status.policy.monthlyLimitUsd.toFixed(2)}) limit reached.`,
      status
    );
  }

  return { reservationId, reservedAmountUsd: reserveAmountUsd };
}

export async function finalizeReservedAiUsage(
  params: {
    reservationId: string;
    userId: string;
    briefId?: string | null;
    promptTokens?: number;
    completionTokens?: number;
    estimatedCostUsd?: number;
    status: "completed" | "released" | "uncertain_timeout";
  },
  query: QueryExecutor = getDefaultQueryExecutor()
): Promise<void> {
  // Never erase cost to $0 when provider network status is uncertain after sending HTTP request
  const actualCost =
    params.status === "released"
      ? 0
      : params.status === "uncertain_timeout"
        ? (params.estimatedCostUsd ?? DEFAULT_BUDGET_RESERVATION_USD)
        : (params.estimatedCostUsd ??
            estimateModelCallCostUsd({
              promptTokens: params.promptTokens,
              completionTokens: params.completionTokens,
              cacheHit: false,
            }));

  await query(
    `UPDATE ai_usage_logs
     SET status = $3,
         brief_id = COALESCE($4, brief_id),
         prompt_tokens = $5,
         completion_tokens = $6,
         estimated_cost_usd = $7
     WHERE id = $1 AND user_id = $2`,
    [
      params.reservationId,
      params.userId,
      params.status,
      params.briefId ?? null,
      Math.max(0, params.promptTokens ?? 0),
      Math.max(0, params.completionTokens ?? 0),
      actualCost,
    ]
  );
}

export async function hasCompletedUsageForJob(
  jobId: string,
  userId: string,
  query: QueryExecutor = getDefaultQueryExecutor()
): Promise<{
  id: string;
  estimatedCostUsd: number;
  providerModel: string;
  promptTokens: number;
  completionTokens: number;
} | null> {
  const rows = await query(
    `SELECT id, estimated_cost_usd, provider_model, prompt_tokens, completion_tokens
     FROM ai_usage_logs
     WHERE job_id = $1 AND user_id = $2 AND cache_hit = FALSE AND status = 'completed'
     ORDER BY created_at DESC
     LIMIT 1`,
    [jobId, userId]
  );
  const r = rows[0];
  if (!r) return null;
  return {
    id: String(r.id),
    estimatedCostUsd: Number(r.estimated_cost_usd ?? 0),
    providerModel: String(r.provider_model ?? ""),
    promptTokens: Number(r.prompt_tokens ?? 0),
    completionTokens: Number(r.completion_tokens ?? 0),
  };
}

export async function finalizeReservationAndCheckpointCandidates(
  params: {
    reservationId: string;
    userId: string;
    jobId: string;
    providerModel: string;
    promptTokens?: number;
    completionTokens?: number;
    estimatedCostUsd?: number;
    candidatesJson: string;
  },
  query?: QueryExecutor
): Promise<void> {
  const actualCost =
    params.estimatedCostUsd ??
    estimateModelCallCostUsd({
      promptTokens: params.promptTokens,
      completionTokens: params.completionTokens,
      cacheHit: false,
    });
  const pt = Math.max(0, params.promptTokens ?? 0);
  const ct = Math.max(0, params.completionTokens ?? 0);

  const usageSql = `UPDATE ai_usage_logs
     SET status = 'completed',
         prompt_tokens = $3,
         completion_tokens = $4,
         estimated_cost_usd = $5
     WHERE id = $1 AND user_id = $2`;
  const usageParams = [params.reservationId, params.userId, pt, ct, actualCost];

  const jobSql = `UPDATE analysis_jobs
     SET provider_model = $3,
         estimated_cost_usd = $4,
         raw_candidates_json = $5::jsonb,
         updated_at = NOW()
     WHERE id = $1 AND user_id = $2`;
  const jobParams = [
    params.jobId,
    params.userId,
    params.providerModel,
    actualCost,
    params.candidatesJson,
  ];

  if (!query) {
    const connectionString = process.env.DATABASE_URL?.trim();
    if (!connectionString) {
      throw new DatabaseConfigError();
    }
    const sql = neon(connectionString);
    await sql.transaction([
      sql.query(usageSql, usageParams),
      sql.query(jobSql, jobParams),
    ]);
  } else {
    await query(usageSql, usageParams);
    await query(jobSql, jobParams);
  }
}

export async function recordDetailedAiUsage(
  params: {
    userId: string;
    jobId?: string | null;
    opportunityId?: string | null;
    briefId?: string | null;
    contentHash: string;
    profileVersion: number | null;
    providerModel: string;
    cacheHit: boolean;
    promptTokens?: number;
    completionTokens?: number;
    estimatedCostUsd?: number;
    status: string;
    isLiveTest?: boolean;
  },
  query: QueryExecutor = getDefaultQueryExecutor()
): Promise<void> {
  const cost =
    params.estimatedCostUsd !== undefined
      ? params.estimatedCostUsd
      : estimateModelCallCostUsd({
          promptTokens: params.promptTokens,
          completionTokens: params.completionTokens,
          cacheHit: params.cacheHit,
        });

  await query(
    `INSERT INTO ai_usage_logs (
       id, user_id, job_id, opportunity_id, brief_id, content_hash,
       profile_version, provider_model, cache_hit, prompt_tokens, completion_tokens,
       estimated_cost_usd, status, is_live_test
     )
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)`,
    [
      `ai_${crypto.randomUUID()}`,
      params.userId,
      params.jobId ?? null,
      params.opportunityId ?? null,
      params.briefId ?? null,
      params.contentHash,
      params.profileVersion,
      params.providerModel,
      params.cacheHit,
      Math.max(0, params.promptTokens ?? 0),
      Math.max(0, params.completionTokens ?? 0),
      cost,
      params.status,
      Boolean(params.isLiveTest),
    ]
  );
}
