import { BRNND_PROFILE } from "./brnnd-profile";
import type { CompanyProfileContext } from "./company-context";
import {
  extractBriefWithOpenRouter,
  type CallOpenRouterOptions,
} from "./openrouter";
import { evaluateBriefRules } from "./rules";
import type { BriefAnalysisResult } from "./types";

export interface AnalyzeBriefOptions extends CallOpenRouterOptions {
  profile?: CompanyProfileContext;
  now?: Date;
}

export async function analyzeBrief(
  briefText: string,
  options: AnalyzeBriefOptions = {}
): Promise<BriefAnalysisResult> {
  const trimmed = briefText.trim();
  if (!trimmed) {
    throw new Error("Project brief text is required.");
  }

  const profile = options.profile ?? BRNND_PROFILE;
  const extraction = await extractBriefWithOpenRouter(trimmed, {
    ...options,
    profile,
  });

  return evaluateBriefRules(extraction, profile, {
    sourceText: trimmed,
    now: options.now,
  });
}
