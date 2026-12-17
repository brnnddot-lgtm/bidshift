import { NextResponse } from "next/server";
import { z } from "zod";
import { analyzeBrief } from "./analyze-brief";
import { BRNND_PROFILE } from "./brnnd-profile";
import {
  type CompanyProfileContext,
  createUnconfiguredCompanyProfileContext,
  loadCompanyProfileContext,
} from "./company-context";
import { findActiveCompanyForUser } from "./company-db";
import {
  DatabaseConfigError,
  annotateOutdatedBriefEntries,
  getSavedBriefForUser,
  listSavedBriefs,
  sanitizeDatabaseErrorMessage,
  saveAnalyzedBrief,
  updateSavedBriefAnalysis,
} from "./briefs-db";
import {
  MAX_PDF_BYTES,
  PdfExtractionError,
  extractPdfTextWithPages,
} from "./pdf-extract";
import {
  type AuthSessionGetter,
  UnauthorizedError,
  requireUserId,
} from "./server-auth";
import type { BriefAnalysisResult } from "./types";
import { extractExplicitBuyer } from "./workspace-helpers";

const saveBriefRequestSchema = z.object({
  pastedText: z.string().min(1, "pastedText is required"),
  sourceUrl: z
    .string()
    .url()
    .refine(
      (val) => val.startsWith("http://") || val.startsWith("https://"),
      "sourceUrl must use http:// or https://"
    )
    .nullable()
    .optional(),
  buyer: z.string().nullable().optional(),
  analysis: z
    .object({
      decision: z.enum(["Bid", "Ask", "Skip"]),
      decisionReason: z.string(),
      deadlineStatus: z.enum([
        "open",
        "expired",
        "conflicting",
        "ambiguous_timezone",
        "not_stated",
      ]),
      unsupportedFields: z.array(z.unknown()),
      projectName: z.object({
        value: z.string().nullable(),
        supportingText: z.string().nullable(),
      }),
      submissionMethod: z.object({
        value: z.enum(["email", "portal", "physical", "email_and_physical", "not_stated"]),
        supportingText: z.string().nullable(),
      }),
      inquiriesEmails: z.array(z.string()),
      submissionEmails: z.object({
        status: z.enum(["verified", "none", "needs_review"]),
        value: z.array(z.unknown()).nullable(),
        supportingText: z.string().nullable(),
      }),
      deadline: z.object({
        value: z.string().nullable(),
        supportingText: z.string().nullable(),
      }),
      deadlineCandidates: z.array(z.unknown()),
      questionDeadlines: z.array(z.unknown()),
      overseasEligibility: z.object({
        status: z.enum(["eligible", "ineligible", "not_stated"]),
        supportingText: z.string().nullable(),
      }),
      eligibilityRules: z.object({
        value: z.array(z.unknown()).nullable(),
        supportingText: z.string().nullable(),
      }),
    })
    .passthrough(),
});

export interface HandlerDeps {
  getAuth?: AuthSessionGetter;
  listBriefs?: typeof listSavedBriefs;
  saveBrief?: typeof saveAnalyzedBrief;
  getBriefById?: typeof getSavedBriefForUser;
  updateBriefAnalysis?: typeof updateSavedBriefAnalysis;
  analyze?: typeof analyzeBrief;
  extractPdf?: typeof extractPdfTextWithPages;
  loadProfile?: (userId: string) => Promise<CompanyProfileContext>;
  findCompany?: typeof findActiveCompanyForUser;
}

async function resolveProfileForRequest(
  userId: string,
  deps: HandlerDeps
): Promise<CompanyProfileContext> {
  if (deps.loadProfile) {
    return deps.loadProfile(userId);
  }
  if (!process.env.DATABASE_URL?.trim()) {
    if (process.env.NODE_ENV === "test") {
      return BRNND_PROFILE;
    }
    return createUnconfiguredCompanyProfileContext();
  }
  return loadCompanyProfileContext(userId);
}

function parseOptionalSourceUrl(rawValue: FormDataEntryValue | null): string | null {
  if (typeof rawValue !== "string") return null;
  const trimmed = rawValue.trim();
  if (!trimmed) return null;
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new PdfExtractionError(
      400,
      "Source URL must be a valid http:// or https:// URL."
    );
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new PdfExtractionError(
      400,
      "Source URL must start with http:// or https://."
    );
  }
  return trimmed;
}

export async function handleGetBriefs(deps: HandlerDeps = {}) {
  let userId: string;
  try {
    userId = await requireUserId(deps.getAuth);
  } catch (err) {
    if (err instanceof UnauthorizedError) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    throw err;
  }

  const listFn = deps.listBriefs ?? listSavedBriefs;
  const findCompanyFn = deps.findCompany ?? findActiveCompanyForUser;
  try {
    const briefs = await listFn(userId);
    let activeCompany: { id: string; profileVersion: number } | null = null;
    if (process.env.DATABASE_URL?.trim() || deps.findCompany) {
      const company = await findCompanyFn(userId).catch(() => null);
      if (company) {
        activeCompany = { id: company.id, profileVersion: company.profileVersion };
      }
    }
    return NextResponse.json({
      briefs: annotateOutdatedBriefEntries(briefs, activeCompany),
    });
  } catch (err) {
    if (err instanceof DatabaseConfigError) {
      return NextResponse.json({ error: err.message }, { status: 500 });
    }
    return NextResponse.json(
      {
        error: `Failed to load saved briefs: ${sanitizeDatabaseErrorMessage(err)}`,
      },
      { status: 500 }
    );
  }
}

export async function handlePostBriefs(
  request: Request,
  deps: HandlerDeps = {}
) {
  let userId: string;
  try {
    userId = await requireUserId(deps.getAuth);
  } catch (err) {
    if (err instanceof UnauthorizedError) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    throw err;
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = saveBriefRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: `Invalid save payload: ${parsed.error.issues[0]?.message ?? "validation failed"}`,
      },
      { status: 400 }
    );
  }

  const saveFn = deps.saveBrief ?? saveAnalyzedBrief;
  try {
    const analysis = parsed.data.analysis as unknown as BriefAnalysisResult;
    const saved = await saveFn({
      userId,
      pastedText: parsed.data.pastedText,
      sourceUrl: parsed.data.sourceUrl ?? null,
      buyer: parsed.data.buyer ?? null,
      analysis,
      companyId: analysis.evaluationMeta?.profileSnapshot?.companyId ?? null,
      profileVersion: analysis.evaluationMeta?.profileVersion ?? null,
      evaluationVersion: analysis.evaluationMeta?.evaluationVersion ?? 1,
      profileSnapshot: analysis.evaluationMeta?.profileSnapshot ?? null,
    });
    return NextResponse.json({ brief: saved }, { status: 201 });
  } catch (err) {
    if (err instanceof DatabaseConfigError) {
      return NextResponse.json({ error: err.message }, { status: 500 });
    }
    return NextResponse.json(
      {
        error: `Failed to save brief: ${sanitizeDatabaseErrorMessage(err)}`,
      },
      { status: 500 }
    );
  }
}

export async function handleAnalyzePost(
  request: Request,
  deps: HandlerDeps = {}
) {
  let userId: string;
  try {
    userId = await requireUserId(deps.getAuth);
  } catch (err) {
    if (err instanceof UnauthorizedError) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    throw err;
  }

  try {
    const body = (await request.json().catch(() => null)) as {
      brief?: unknown;
    } | null;

    if (!body || typeof body.brief !== "string" || !body.brief.trim()) {
      return NextResponse.json(
        { error: "Please paste a project brief before analyzing." },
        { status: 400 }
      );
    }

    const profile = await resolveProfileForRequest(userId, deps);
    const analyzeFn = deps.analyze ?? analyzeBrief;
    const result = await analyzeFn(body.brief, { profile });
    return NextResponse.json(result, { status: 200 });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Failed to analyze brief.";
    const status = message.includes("OPENROUTER_API_KEY") ? 500 : 502;
    return NextResponse.json({ error: message }, { status });
  }
}

export async function handleAnalyzePdfPost(
  request: Request,
  deps: HandlerDeps = {}
) {
  let userId: string;
  try {
    userId = await requireUserId(deps.getAuth);
  } catch (err) {
    if (err instanceof UnauthorizedError) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    throw err;
  }

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json(
      { error: "Expected multipart form data with a PDF file." },
      { status: 400 }
    );
  }

  const fileEntry = formData.get("file");
  if (!fileEntry || typeof fileEntry === "string") {
    return NextResponse.json(
      { error: "Please choose a PDF file before uploading." },
      { status: 400 }
    );
  }

  const fileName = fileEntry.name || "";
  const mimeType = fileEntry.type || "";
  const looksLikePdf =
    mimeType === "application/pdf" ||
    fileName.toLowerCase().endsWith(".pdf") ||
    mimeType === "";

  if (!looksLikePdf) {
    return NextResponse.json(
      { error: "Only PDF files (.pdf) are supported." },
      { status: 400 }
    );
  }

  if (fileEntry.size > MAX_PDF_BYTES) {
    return NextResponse.json(
      {
        error:
          "PDF exceeds the 10 MB size limit. Upload a smaller PDF or paste the brief text instead.",
      },
      { status: 413 }
    );
  }

  let sourceUrl: string | null;
  try {
    sourceUrl = parseOptionalSourceUrl(formData.get("sourceUrl"));
  } catch (err) {
    if (err instanceof PdfExtractionError) {
      return NextResponse.json({ error: err.message }, { status: err.statusCode });
    }
    return NextResponse.json({ error: "Invalid Source URL." }, { status: 400 });
  }

  const extractFn = deps.extractPdf ?? extractPdfTextWithPages;
  let extracted;
  try {
    const bytes = new Uint8Array(await fileEntry.arrayBuffer());
    extracted = await extractFn(bytes);
  } catch (err) {
    if (err instanceof PdfExtractionError) {
      return NextResponse.json({ error: err.message }, { status: err.statusCode });
    }
    return NextResponse.json(
      { error: "Failed to read PDF text on the server." },
      { status: 422 }
    );
  }

  let profile: CompanyProfileContext;
  try {
    profile = await resolveProfileForRequest(userId, deps);
  } catch (err) {
    return NextResponse.json(
      {
        error: `Failed to load active company profile: ${sanitizeDatabaseErrorMessage(err)}`,
      },
      { status: 500 }
    );
  }

  const analyzeFn = deps.analyze ?? analyzeBrief;
  let analysis: BriefAnalysisResult;
  try {
    analysis = await analyzeFn(extracted.text, { profile });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to analyze extracted PDF text.";
    const status = message.includes("OPENROUTER_API_KEY") ? 500 : 502;
    return NextResponse.json({ error: message }, { status });
  }

  const saveFn = deps.saveBrief ?? saveAnalyzedBrief;
  try {
    const saved = await saveFn({
      userId,
      pastedText: extracted.text,
      sourceUrl,
      buyer: extractExplicitBuyer(extracted.text),
      analysis,
      companyId: analysis.evaluationMeta?.profileSnapshot?.companyId ?? null,
      profileVersion: analysis.evaluationMeta?.profileVersion ?? null,
      evaluationVersion: analysis.evaluationMeta?.evaluationVersion ?? 2,
      profileSnapshot: analysis.evaluationMeta?.profileSnapshot ?? null,
    });
    return NextResponse.json({ brief: saved }, { status: 201 });
  } catch (err) {
    if (err instanceof DatabaseConfigError) {
      return NextResponse.json({ error: err.message }, { status: 500 });
    }
    return NextResponse.json(
      {
        error: `PDF was analyzed, but saving failed: ${sanitizeDatabaseErrorMessage(err)}`,
      },
      { status: 500 }
    );
  }
}

export async function handleReevaluateBriefPost(
  briefId: string,
  deps: HandlerDeps = {}
) {
  let userId: string;
  try {
    userId = await requireUserId(deps.getAuth);
  } catch (err) {
    if (err instanceof UnauthorizedError) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    throw err;
  }

  const getFn = deps.getBriefById ?? getSavedBriefForUser;
  const updateFn = deps.updateBriefAnalysis ?? updateSavedBriefAnalysis;
  const analyzeFn = deps.analyze ?? analyzeBrief;

  try {
    const found = await getFn(userId, briefId);
    if (!found) {
      return NextResponse.json(
        { error: "Saved brief not found or access denied." },
        { status: 404 }
      );
    }

    const profile = await resolveProfileForRequest(userId, deps);
    const updatedAnalysis = await analyzeFn(found.pastedText, { profile });

    const saved = await updateFn({
      userId,
      briefId,
      analysis: updatedAnalysis,
    });
    if (!saved) {
      return NextResponse.json(
        { error: "Brief update failed." },
        { status: 404 }
      );
    }

    return NextResponse.json({
      brief: { ...saved, isOutdated: false, outdatedReason: null },
    });
  } catch (err) {
    if (err instanceof DatabaseConfigError) {
      return NextResponse.json({ error: err.message }, { status: 500 });
    }
    const message =
      err instanceof Error ? sanitizeDatabaseErrorMessage(err) : "Re-evaluation failed.";
    const status = message.includes("OPENROUTER_API_KEY") ? 500 : 502;
    return NextResponse.json({ error: message }, { status });
  }
}
