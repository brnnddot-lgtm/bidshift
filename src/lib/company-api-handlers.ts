import { NextResponse } from "next/server";
import { sanitizeDatabaseErrorMessage, DatabaseConfigError } from "./briefs-db";
import { buildCompanyProfileContextFromBundle } from "./company-context";
import {
  CompanyAccessError,
  createCapabilityItem,
  createDocumentRecord,
  createExperienceItem,
  createPersonnelMember,
  deleteCapabilityItem,
  deleteDocumentRecord,
  deleteExperienceItem,
  deletePersonnelMember,
  getCompanyWorkspaceBundle,
  getDocumentWithStorageForUser,
  getPersonnelAssetForUser,
  requireAuthorizedCompanyForUser,
  saveCompanyCapabilitiesStep,
  saveCompanyStep1,
  updateCompanyLogo,
  updateDocumentRecord,
  updateExperienceItem,
  updateOnboardingState,
  updatePersonnelMember,
} from "./company-db";
import type { OnboardingStepNumber } from "./company-dna-types";
import {
  capabilityRecordInputSchema,
  documentMetadataSchema,
  experienceInputSchema,
  step1CompanyInfoSchema,
  step1DraftSchema,
  step2CapabilitiesSchema,
  step2CompletedCapabilitiesSchema,
  teamMemberInputSchema,
} from "./company-dna-validation";
import {
  FileValidationError,
  PrivateStorageConfigError,
  type PrivateObjectStore,
  assertObjectKeyBelongsToCompany,
  buildCompanyObjectKey,
  createPrivateObjectStore,
  isPrivateStorageConfigured,
  validateUploadedFile,
} from "./private-storage";
import {
  type AuthSessionGetter,
  UnauthorizedError,
  requireUserId,
} from "./server-auth";

export interface CompanyHandlerDeps {
  getAuth?: AuthSessionGetter;
  getBundle?: typeof getCompanyWorkspaceBundle;
  requireCompany?: typeof requireAuthorizedCompanyForUser;
  saveStep1?: typeof saveCompanyStep1;
  updateLogo?: typeof updateCompanyLogo;
  saveCapabilitiesStep?: typeof saveCompanyCapabilitiesStep;
  updateOnboarding?: typeof updateOnboardingState;
  createCapability?: typeof createCapabilityItem;
  deleteCapability?: typeof deleteCapabilityItem;
  createExperience?: typeof createExperienceItem;
  updateExperience?: typeof updateExperienceItem;
  deleteExperience?: typeof deleteExperienceItem;
  createDocument?: typeof createDocumentRecord;
  getDocument?: typeof getDocumentWithStorageForUser;
  updateDocument?: typeof updateDocumentRecord;
  deleteDocument?: typeof deleteDocumentRecord;
  createPersonnel?: typeof createPersonnelMember;
  updatePersonnel?: typeof updatePersonnelMember;
  deletePersonnel?: typeof deletePersonnelMember;
  getPersonnelAsset?: typeof getPersonnelAssetForUser;
  getObjectStore?: () => PrivateObjectStore;
}

function handleDomainError(err: unknown, fallbackMessage: string) {
  if (err instanceof UnauthorizedError) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (err instanceof CompanyAccessError) {
    return NextResponse.json({ error: err.message }, { status: err.statusCode });
  }
  if (err instanceof FileValidationError) {
    return NextResponse.json({ error: err.message }, { status: err.statusCode });
  }
  if (err instanceof PrivateStorageConfigError) {
    return NextResponse.json({ error: err.message }, { status: 503 });
  }
  if (err instanceof DatabaseConfigError) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
  return NextResponse.json(
    {
      error: `${fallbackMessage}: ${sanitizeDatabaseErrorMessage(err)}`,
    },
    { status: 500 }
  );
}

export async function handleGetCompany(deps: CompanyHandlerDeps = {}) {
  try {
    const userId = await requireUserId(deps.getAuth);
    const getBundle = deps.getBundle ?? getCompanyWorkspaceBundle;
    const bundle = await getBundle(userId);
    const profileContext = buildCompanyProfileContextFromBundle(bundle);
    return NextResponse.json({
      bundle,
      profileContext,
      storageConfigured: isPrivateStorageConfigured(),
    });
  } catch (err) {
    return handleDomainError(err, "Failed to load company profile");
  }
}

export async function handlePatchCompany(
  request: Request,
  deps: CompanyHandlerDeps = {}
) {
  try {
    const userId = await requireUserId(deps.getAuth);
    const body = (await request.json().catch(() => null)) as {
      action?: string;
      step?: unknown;
      data?: Record<string, unknown>;
    } | null;

    if (!body || typeof body.action !== "string") {
      return NextResponse.json(
        { error: "Request action is required." },
        { status: 400 }
      );
    }

    const getBundle = deps.getBundle ?? getCompanyWorkspaceBundle;
    const saveStep1 = deps.saveStep1 ?? saveCompanyStep1;
    const saveCapabilities = deps.saveCapabilitiesStep ?? saveCompanyCapabilitiesStep;
    const updateState = deps.updateOnboarding ?? updateOnboardingState;

    switch (body.action) {
      case "save_step1_draft": {
        const parsed = step1DraftSchema.safeParse(body.data ?? {});
        if (!parsed.success) {
          return NextResponse.json(
            { error: parsed.error.issues[0]?.message ?? "Invalid company draft data." },
            { status: 400 }
          );
        }
        await saveStep1(userId, parsed.data, "draft");
        break;
      }

      case "complete_step1": {
        const parsed = step1CompanyInfoSchema.safeParse(body.data ?? {});
        if (!parsed.success) {
          return NextResponse.json(
            { error: parsed.error.issues[0]?.message ?? "Required company fields missing." },
            { status: 400 }
          );
        }
        await saveStep1(userId, parsed.data, "complete");
        break;
      }

      case "save_capabilities_draft": {
        const parsed = step2CapabilitiesSchema.safeParse(body.data ?? {});
        if (!parsed.success) {
          return NextResponse.json(
            { error: parsed.error.issues[0]?.message ?? "Invalid capabilities data." },
            { status: 400 }
          );
        }
        await saveCapabilities(userId, parsed.data, "draft");
        break;
      }

      case "complete_capabilities": {
        const parsed = step2CompletedCapabilitiesSchema.safeParse(body.data ?? {});
        if (!parsed.success) {
          return NextResponse.json(
            {
              error:
                parsed.error.issues[0]?.message ??
                "Add at least one primary service or technical skill, or skip this step.",
            },
            { status: 400 }
          );
        }
        await saveCapabilities(userId, parsed.data, "complete");
        break;
      }

      case "skip_step":
      case "complete_step":
      case "set_step":
      case "complete_onboarding":
      case "reopen_onboarding": {
        const stepNum = Number(body.step ?? 1);
        if (!Number.isInteger(stepNum) || stepNum < 1 || stepNum > 5) {
          return NextResponse.json(
            { error: "Onboarding step must be between 1 and 5." },
            { status: 400 }
          );
        }
        await updateState(userId, {
          action: body.action,
          step: stepNum as OnboardingStepNumber,
        });
        break;
      }

      default:
        return NextResponse.json(
          { error: `Unsupported company action: ${body.action}` },
          { status: 400 }
        );
    }

    const bundle = await getBundle(userId);
    return NextResponse.json({
      bundle,
      profileContext: buildCompanyProfileContextFromBundle(bundle),
    });
  } catch (err) {
    return handleDomainError(err, "Failed to update company profile");
  }
}

export async function handleUploadCompanyLogo(
  request: Request,
  deps: CompanyHandlerDeps = {}
) {
  try {
    const userId = await requireUserId(deps.getAuth);
    const formData = await request.formData().catch(() => null);
    if (!formData) {
      return NextResponse.json(
        { error: "Expected multipart form data." },
        { status: 400 }
      );
    }
    const fileEntry = formData.get("file");
    if (!fileEntry || typeof fileEntry === "string") {
      return NextResponse.json(
        { error: "Choose an image file before uploading." },
        { status: 400 }
      );
    }

    const validated = await validateUploadedFile(fileEntry, "image");
    const store = (deps.getObjectStore ?? createPrivateObjectStore)();
    const reqCompany = deps.requireCompany ?? requireAuthorizedCompanyForUser;
    const updLogo = deps.updateLogo ?? updateCompanyLogo;
    const getBundle = deps.getBundle ?? getCompanyWorkspaceBundle;

    let companyId: string;
    try {
      const c = await reqCompany(userId);
      companyId = c.id;
    } catch (err) {
      if (err instanceof CompanyAccessError && err.statusCode === 404) {
        const created = await (deps.saveStep1 ?? saveCompanyStep1)(
          userId,
          { name: "Untitled Company" },
          "draft"
        );
        companyId = created.id;
      } else {
        throw err;
      }
    }

    const objectKey = buildCompanyObjectKey(companyId, "logos", validated.fileName);
    await store.putObject({
      key: objectKey,
      body: validated.bytes,
      contentType: validated.mimeType,
    });

    const { previousLogoKey } = await updLogo(userId, {
      objectKey,
      fileName: validated.fileName,
      mimeType: validated.mimeType,
    });

    if (previousLogoKey && previousLogoKey !== objectKey) {
      await store.deleteObject(previousLogoKey).catch(() => {});
    }

    const bundle = await getBundle(userId);
    return NextResponse.json({
      bundle,
      profileContext: buildCompanyProfileContextFromBundle(bundle),
    });
  } catch (err) {
    return handleDomainError(err, "Failed to upload company logo");
  }
}

export async function handleGetCompanyLogo(deps: CompanyHandlerDeps = {}) {
  try {
    const userId = await requireUserId(deps.getAuth);
    const company = await (deps.requireCompany ?? requireAuthorizedCompanyForUser)(userId);
    if (!company.logoObjectKey) {
      return NextResponse.json({ error: "No company logo uploaded." }, { status: 404 });
    }
    assertObjectKeyBelongsToCompany(company.id, company.logoObjectKey);
    const store = (deps.getObjectStore ?? createPrivateObjectStore)();
    const obj = await store.getObject(company.logoObjectKey);

    return new NextResponse(Buffer.from(obj.body), {
      status: 200,
      headers: {
        "Content-Type": company.logoMimeType || obj.contentType || "image/png",
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (err) {
    return handleDomainError(err, "Failed to load company logo");
  }
}

export async function handleDeleteCompanyLogo(deps: CompanyHandlerDeps = {}) {
  try {
    const userId = await requireUserId(deps.getAuth);
    const { previousLogoKey } = await (deps.updateLogo ?? updateCompanyLogo)(userId, {
      objectKey: null,
      fileName: null,
      mimeType: null,
    });
    if (previousLogoKey) {
      const store = (deps.getObjectStore ?? createPrivateObjectStore)();
      await store.deleteObject(previousLogoKey).catch(() => {});
    }
    const bundle = await (deps.getBundle ?? getCompanyWorkspaceBundle)(userId);
    return NextResponse.json({ bundle });
  } catch (err) {
    return handleDomainError(err, "Failed to delete company logo");
  }
}

export async function handlePostCapability(
  request: Request,
  deps: CompanyHandlerDeps = {}
) {
  try {
    const userId = await requireUserId(deps.getAuth);
    const body = await request.json().catch(() => null);
    const parsed = capabilityRecordInputSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid capability payload." },
        { status: 400 }
      );
    }

    const item = await (deps.createCapability ?? createCapabilityItem)(userId, parsed.data);
    const bundle = await (deps.getBundle ?? getCompanyWorkspaceBundle)(userId);
    return NextResponse.json({ item, bundle }, { status: 201 });
  } catch (err) {
    return handleDomainError(err, "Failed to add capability");
  }
}

export async function handleDeleteCapability(
  id: string,
  deps: CompanyHandlerDeps = {}
) {
  try {
    const userId = await requireUserId(deps.getAuth);
    await (deps.deleteCapability ?? deleteCapabilityItem)(userId, id);
    const bundle = await (deps.getBundle ?? getCompanyWorkspaceBundle)(userId);
    return NextResponse.json({ bundle });
  } catch (err) {
    return handleDomainError(err, "Failed to remove capability");
  }
}

export async function handlePostExperience(
  request: Request,
  deps: CompanyHandlerDeps = {}
) {
  try {
    const userId = await requireUserId(deps.getAuth);
    const body = await request.json().catch(() => null);
    const parsed = experienceInputSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid experience payload." },
        { status: 400 }
      );
    }

    const item = await (deps.createExperience ?? createExperienceItem)(userId, parsed.data);
    const bundle = await (deps.getBundle ?? getCompanyWorkspaceBundle)(userId);
    return NextResponse.json({ item, bundle }, { status: 201 });
  } catch (err) {
    return handleDomainError(err, "Failed to save experience record");
  }
}

export async function handlePatchExperience(
  id: string,
  request: Request,
  deps: CompanyHandlerDeps = {}
) {
  try {
    const userId = await requireUserId(deps.getAuth);
    const body = await request.json().catch(() => null);
    const parsed = experienceInputSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid experience payload." },
        { status: 400 }
      );
    }

    const item = await (deps.updateExperience ?? updateExperienceItem)(
      userId,
      id,
      parsed.data
    );
    const bundle = await (deps.getBundle ?? getCompanyWorkspaceBundle)(userId);
    return NextResponse.json({ item, bundle });
  } catch (err) {
    return handleDomainError(err, "Failed to update experience record");
  }
}

export async function handleDeleteExperience(
  id: string,
  deps: CompanyHandlerDeps = {}
) {
  try {
    const userId = await requireUserId(deps.getAuth);
    await (deps.deleteExperience ?? deleteExperienceItem)(userId, id);
    const bundle = await (deps.getBundle ?? getCompanyWorkspaceBundle)(userId);
    return NextResponse.json({ bundle });
  } catch (err) {
    return handleDomainError(err, "Failed to remove experience record");
  }
}

export async function handlePostDocument(
  request: Request,
  deps: CompanyHandlerDeps = {}
) {
  try {
    const userId = await requireUserId(deps.getAuth);
    const formData = await request.formData().catch(() => null);
    if (!formData) {
      return NextResponse.json(
        { error: "Expected multipart form data." },
        { status: 400 }
      );
    }

    const fileEntry = formData.get("file");
    if (!fileEntry || typeof fileEntry === "string") {
      return NextResponse.json(
        { error: "Please attach a document file." },
        { status: 400 }
      );
    }

    const metaParsed = documentMetadataSchema.safeParse({
      title: formData.get("title"),
      docType: formData.get("docType") ?? "custom",
      customCategory: formData.get("customCategory"),
      issueDate: formData.get("issueDate"),
      expirationDate: formData.get("expirationDate"),
      notes: formData.get("notes"),
    });
    if (!metaParsed.success) {
      return NextResponse.json(
        { error: metaParsed.error.issues[0]?.message ?? "Invalid document metadata." },
        { status: 400 }
      );
    }

    const validated = await validateUploadedFile(fileEntry, "document");
    const store = (deps.getObjectStore ?? createPrivateObjectStore)();
    const company = await (deps.requireCompany ?? requireAuthorizedCompanyForUser)(userId);

    const objectKey = buildCompanyObjectKey(company.id, "documents", validated.fileName);
    await store.putObject({
      key: objectKey,
      body: validated.bytes,
      contentType: validated.mimeType,
    });

    const item = await (deps.createDocument ?? createDocumentRecord)(userId, {
      ...metaParsed.data,
      fileName: validated.fileName,
      mimeType: validated.mimeType,
      fileSizeBytes: validated.byteLength,
      storageBucket: store.bucket,
      objectKey,
    });

    const bundle = await (deps.getBundle ?? getCompanyWorkspaceBundle)(userId);
    return NextResponse.json({ item, bundle }, { status: 201 });
  } catch (err) {
    return handleDomainError(err, "Failed to upload company document");
  }
}

export async function handleUpdateDocument(
  id: string,
  request: Request,
  deps: CompanyHandlerDeps = {}
) {
  try {
    const userId = await requireUserId(deps.getAuth);
    const contentType = request.headers.get("content-type") ?? "";
    const storeFn = deps.getObjectStore ?? createPrivateObjectStore;

    if (contentType.includes("multipart/form-data")) {
      const formData = await request.formData();
      const metaParsed = documentMetadataSchema.safeParse({
        title: formData.get("title"),
        docType: formData.get("docType") ?? "custom",
        customCategory: formData.get("customCategory"),
        issueDate: formData.get("issueDate"),
        expirationDate: formData.get("expirationDate"),
        notes: formData.get("notes"),
      });
      if (!metaParsed.success) {
        return NextResponse.json(
          { error: metaParsed.error.issues[0]?.message ?? "Invalid document metadata." },
          { status: 400 }
        );
      }

      const fileEntry = formData.get("file");
      let filePayload: {
        fileName?: string;
        mimeType?: string;
        fileSizeBytes?: number;
        storageBucket?: string;
        objectKey?: string;
      } = {};

      let store: PrivateObjectStore | null = null;
      if (fileEntry && typeof fileEntry !== "string" && fileEntry.size > 0) {
        const validated = await validateUploadedFile(fileEntry, "document");
        store = storeFn();
        const existing = await (deps.getDocument ?? getDocumentWithStorageForUser)(
          userId,
          id
        );
        const objectKey = buildCompanyObjectKey(
          existing.companyId,
          "documents",
          validated.fileName
        );
        await store.putObject({
          key: objectKey,
          body: validated.bytes,
          contentType: validated.mimeType,
        });
        filePayload = {
          fileName: validated.fileName,
          mimeType: validated.mimeType,
          fileSizeBytes: validated.byteLength,
          storageBucket: store.bucket,
          objectKey,
        };
      }

      const { document, previousObjectKey } = await (
        deps.updateDocument ?? updateDocumentRecord
      )(userId, id, {
        ...metaParsed.data,
        ...filePayload,
      });

      if (previousObjectKey && store) {
        await store.deleteObject(previousObjectKey).catch(() => {});
      }

      const bundle = await (deps.getBundle ?? getCompanyWorkspaceBundle)(userId);
      return NextResponse.json({ item: document, bundle });
    }

    const json = await request.json().catch(() => null);
    const metaParsed = documentMetadataSchema.safeParse(json);
    if (!metaParsed.success) {
      return NextResponse.json(
        { error: metaParsed.error.issues[0]?.message ?? "Invalid document metadata." },
        { status: 400 }
      );
    }

    const { document } = await (deps.updateDocument ?? updateDocumentRecord)(
      userId,
      id,
      metaParsed.data
    );
    const bundle = await (deps.getBundle ?? getCompanyWorkspaceBundle)(userId);
    return NextResponse.json({ item: document, bundle });
  } catch (err) {
    return handleDomainError(err, "Failed to update company document");
  }
}

export async function handleDownloadDocument(
  id: string,
  deps: CompanyHandlerDeps = {}
) {
  try {
    const userId = await requireUserId(deps.getAuth);
    const record = await (deps.getDocument ?? getDocumentWithStorageForUser)(userId, id);
    if (!record.objectKey) {
      return NextResponse.json(
        { error: "No stored binary file attached to this document." },
        { status: 404 }
      );
    }

    assertObjectKeyBelongsToCompany(record.companyId, record.objectKey);
    const store = (deps.getObjectStore ?? createPrivateObjectStore)();
    const obj = await store.getObject(record.objectKey);
    const fileName = record.document.fileName || `${record.document.title}.bin`;

    return new NextResponse(Buffer.from(obj.body), {
      status: 200,
      headers: {
        "Content-Type":
          record.document.mimeType || obj.contentType || "application/octet-stream",
        "Content-Disposition": `attachment; filename="${fileName.replace(/"/g, "")}"`,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (err) {
    return handleDomainError(err, "Failed to download company document");
  }
}

export async function handleDeleteDocument(
  id: string,
  deps: CompanyHandlerDeps = {}
) {
  try {
    const userId = await requireUserId(deps.getAuth);
    const { deletedObjectKey } = await (
      deps.deleteDocument ?? deleteDocumentRecord
    )(userId, id);
    if (deletedObjectKey) {
      try {
        const store = (deps.getObjectStore ?? createPrivateObjectStore)();
        await store.deleteObject(deletedObjectKey);
      } catch {
        // Record is already removed from Neon; ignore missing S3 object cleanup error
      }
    }
    const bundle = await (deps.getBundle ?? getCompanyWorkspaceBundle)(userId);
    return NextResponse.json({ bundle });
  } catch (err) {
    return handleDomainError(err, "Failed to delete company document");
  }
}

function parseTeamJsonArrayField(raw: FormDataEntryValue | null): string[] {
  if (typeof raw !== "string" || !raw.trim()) return [];
  const trimmed = raw.trim();
  if (trimmed.startsWith("[")) {
    try {
      const parsed = JSON.parse(trimmed);
      if (Array.isArray(parsed)) {
        return parsed.map((v) => String(v).trim()).filter(Boolean);
      }
    } catch {
      return [];
    }
  }
  return trimmed
    .split(",")
    .map((v) => v.trim())
    .filter(Boolean);
}

export async function handlePostPersonnel(
  request: Request,
  deps: CompanyHandlerDeps = {}
) {
  try {
    const userId = await requireUserId(deps.getAuth);
    const contentType = request.headers.get("content-type") ?? "";
    const company = await (deps.requireCompany ?? requireAuthorizedCompanyForUser)(userId);

    let payloadInput: unknown;
    let cvUpload: {
      objectKey: string;
      fileName: string;
      mimeType: string;
    } | null = null;
    let photoUpload: {
      objectKey: string;
      fileName: string;
      mimeType: string;
    } | null = null;

    if (contentType.includes("multipart/form-data")) {
      const formData = await request.formData();
      payloadInput = {
        fullName: formData.get("fullName"),
        professionalRole: formData.get("professionalRole"),
        email: formData.get("email"),
        expertise: parseTeamJsonArrayField(formData.get("expertise")),
        yearsExperience: formData.get("yearsExperience"),
        qualifications: parseTeamJsonArrayField(formData.get("qualifications")),
        certifications: parseTeamJsonArrayField(formData.get("certifications")),
        languages: parseTeamJsonArrayField(formData.get("languages")),
        bio: formData.get("bio"),
        portfolioUrl: formData.get("portfolioUrl"),
        cvDocumentId: formData.get("cvDocumentId"),
      };

      const cvEntry = formData.get("cvFile");
      if (cvEntry && typeof cvEntry !== "string" && cvEntry.size > 0) {
        const validated = await validateUploadedFile(cvEntry, "document");
        const store = (deps.getObjectStore ?? createPrivateObjectStore)();
        const key = buildCompanyObjectKey(company.id, "cv", validated.fileName);
        await store.putObject({
          key,
          body: validated.bytes,
          contentType: validated.mimeType,
        });
        cvUpload = {
          objectKey: key,
          fileName: validated.fileName,
          mimeType: validated.mimeType,
        };
      }

      const photoEntry = formData.get("photoFile");
      if (photoEntry && typeof photoEntry !== "string" && photoEntry.size > 0) {
        const validated = await validateUploadedFile(photoEntry, "image");
        const store = (deps.getObjectStore ?? createPrivateObjectStore)();
        const key = buildCompanyObjectKey(company.id, "photos", validated.fileName);
        await store.putObject({
          key,
          body: validated.bytes,
          contentType: validated.mimeType,
        });
        photoUpload = {
          objectKey: key,
          fileName: validated.fileName,
          mimeType: validated.mimeType,
        };
      }
    } else {
      payloadInput = await request.json().catch(() => null);
    }

    const parsed = teamMemberInputSchema.safeParse(payloadInput);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid team member details." },
        { status: 400 }
      );
    }

    const item = await (deps.createPersonnel ?? createPersonnelMember)(userId, {
      ...parsed.data,
      cvObjectKey: cvUpload?.objectKey ?? null,
      cvFileName: cvUpload?.fileName ?? null,
      cvMimeType: cvUpload?.mimeType ?? null,
      photoObjectKey: photoUpload?.objectKey ?? null,
      photoFileName: photoUpload?.fileName ?? null,
      photoMimeType: photoUpload?.mimeType ?? null,
    });
    const bundle = await (deps.getBundle ?? getCompanyWorkspaceBundle)(userId);
    return NextResponse.json({ item, bundle }, { status: 201 });
  } catch (err) {
    return handleDomainError(err, "Failed to add team member");
  }
}

export async function handlePatchPersonnel(
  id: string,
  request: Request,
  deps: CompanyHandlerDeps = {}
) {
  try {
    const userId = await requireUserId(deps.getAuth);
    const contentType = request.headers.get("content-type") ?? "";
    const company = await (deps.requireCompany ?? requireAuthorizedCompanyForUser)(userId);

    let payloadInput: unknown;
    let cvUpload: {
      objectKey: string;
      fileName: string;
      mimeType: string;
    } | null = null;
    let photoUpload: {
      objectKey: string;
      fileName: string;
      mimeType: string;
    } | null = null;

    if (contentType.includes("multipart/form-data")) {
      const formData = await request.formData();
      payloadInput = {
        fullName: formData.get("fullName"),
        professionalRole: formData.get("professionalRole"),
        email: formData.get("email"),
        expertise: parseTeamJsonArrayField(formData.get("expertise")),
        yearsExperience: formData.get("yearsExperience"),
        qualifications: parseTeamJsonArrayField(formData.get("qualifications")),
        certifications: parseTeamJsonArrayField(formData.get("certifications")),
        languages: parseTeamJsonArrayField(formData.get("languages")),
        bio: formData.get("bio"),
        portfolioUrl: formData.get("portfolioUrl"),
        cvDocumentId: formData.get("cvDocumentId"),
      };

      const cvEntry = formData.get("cvFile");
      if (cvEntry && typeof cvEntry !== "string" && cvEntry.size > 0) {
        const validated = await validateUploadedFile(cvEntry, "document");
        const store = (deps.getObjectStore ?? createPrivateObjectStore)();
        const key = buildCompanyObjectKey(company.id, "cv", validated.fileName);
        await store.putObject({
          key,
          body: validated.bytes,
          contentType: validated.mimeType,
        });
        cvUpload = {
          objectKey: key,
          fileName: validated.fileName,
          mimeType: validated.mimeType,
        };
      }

      const photoEntry = formData.get("photoFile");
      if (photoEntry && typeof photoEntry !== "string" && photoEntry.size > 0) {
        const validated = await validateUploadedFile(photoEntry, "image");
        const store = (deps.getObjectStore ?? createPrivateObjectStore)();
        const key = buildCompanyObjectKey(company.id, "photos", validated.fileName);
        await store.putObject({
          key,
          body: validated.bytes,
          contentType: validated.mimeType,
        });
        photoUpload = {
          objectKey: key,
          fileName: validated.fileName,
          mimeType: validated.mimeType,
        };
      }
    } else {
      payloadInput = await request.json().catch(() => null);
    }

    const parsed = teamMemberInputSchema.safeParse(payloadInput);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid team member details." },
        { status: 400 }
      );
    }

    const { member, replacedKeys } = await (
      deps.updatePersonnel ?? updatePersonnelMember
    )(userId, id, {
      ...parsed.data,
      cvObjectKey: cvUpload?.objectKey ?? null,
      cvFileName: cvUpload?.fileName ?? null,
      cvMimeType: cvUpload?.mimeType ?? null,
      photoObjectKey: photoUpload?.objectKey ?? null,
      photoFileName: photoUpload?.fileName ?? null,
      photoMimeType: photoUpload?.mimeType ?? null,
    });

    if (replacedKeys.length > 0) {
      const store = (deps.getObjectStore ?? createPrivateObjectStore)();
      for (const oldKey of replacedKeys) {
        await store.deleteObject(oldKey).catch(() => {});
      }
    }

    const bundle = await (deps.getBundle ?? getCompanyWorkspaceBundle)(userId);
    return NextResponse.json({ item: member, bundle });
  } catch (err) {
    return handleDomainError(err, "Failed to update team member");
  }
}

export async function handleDeletePersonnel(
  id: string,
  deps: CompanyHandlerDeps = {}
) {
  try {
    const userId = await requireUserId(deps.getAuth);
    const { deletedObjectKeys } = await (
      deps.deletePersonnel ?? deletePersonnelMember
    )(userId, id);
    if (deletedObjectKeys.length > 0) {
      try {
        const store = (deps.getObjectStore ?? createPrivateObjectStore)();
        for (const key of deletedObjectKeys) {
          await store.deleteObject(key).catch(() => {});
        }
      } catch {
        // DB row already removed
      }
    }
    const bundle = await (deps.getBundle ?? getCompanyWorkspaceBundle)(userId);
    return NextResponse.json({ bundle });
  } catch (err) {
    return handleDomainError(err, "Failed to remove team member");
  }
}

export async function handleDownloadPersonnelAsset(
  id: string,
  kind: "cv" | "photo",
  deps: CompanyHandlerDeps = {}
) {
  try {
    const userId = await requireUserId(deps.getAuth);
    const asset = await (deps.getPersonnelAsset ?? getPersonnelAssetForUser)(
      userId,
      id,
      kind
    );
    assertObjectKeyBelongsToCompany(asset.companyId, asset.objectKey);
    const store = (deps.getObjectStore ?? createPrivateObjectStore)();
    const obj = await store.getObject(asset.objectKey);

    return new NextResponse(Buffer.from(obj.body), {
      status: 200,
      headers: {
        "Content-Type": asset.mimeType || obj.contentType || "application/octet-stream",
        ...(kind === "cv"
          ? {
              "Content-Disposition": `attachment; filename="${asset.fileName.replace(/"/g, "")}"`,
            }
          : {}),
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (err) {
    return handleDomainError(err, `Failed to load team member ${kind}`);
  }
}
