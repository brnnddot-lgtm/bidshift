import {
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";

export const MAX_COMPANY_DOC_BYTES = 10 * 1024 * 1024; // 10 MB
export const MAX_COMPANY_MEDIA_BYTES = 2 * 1024 * 1024; // 2 MB

export const ALLOWED_DOCUMENT_MIME_TYPES = new Set([
  "application/pdf",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "text/plain",
  "image/png",
  "image/jpeg",
  "image/webp",
]);

export const ALLOWED_DOCUMENT_EXTENSIONS = new Set([
  ".pdf",
  ".doc",
  ".docx",
  ".txt",
  ".png",
  ".jpg",
  ".jpeg",
  ".webp",
]);

export const ALLOWED_IMAGE_MIME_TYPES = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
]);

export const ALLOWED_IMAGE_EXTENSIONS = new Set([".png", ".jpg", ".jpeg", ".webp"]);

export class PrivateStorageConfigError extends Error {
  constructor(
    message = "Private object storage is not configured (missing AWS_ENDPOINT_URL_S3, AWS_REGION, AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY, or AWS_S3_BUCKET)."
  ) {
    super(message);
    this.name = "PrivateStorageConfigError";
  }
}

export class FileValidationError extends Error {
  readonly statusCode: number;

  constructor(statusCode: number, message: string) {
    super(message);
    this.name = "FileValidationError";
    this.statusCode = statusCode;
  }
}

export interface PrivateStorageConfig {
  endpoint: string;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucket: string;
}

export interface PrivateObjectStore {
  readonly bucket: string;
  putObject(input: {
    key: string;
    body: Uint8Array;
    contentType: string;
  }): Promise<void>;
  getObject(key: string): Promise<{
    body: Uint8Array;
    contentType: string | null;
  }>;
  deleteObject(key: string): Promise<void>;
}

export function getPrivateStorageConfig(): PrivateStorageConfig {
  const endpoint = process.env.AWS_ENDPOINT_URL_S3?.trim();
  const region = process.env.AWS_REGION?.trim();
  const accessKeyId = process.env.AWS_ACCESS_KEY_ID?.trim();
  const secretAccessKey = process.env.AWS_SECRET_ACCESS_KEY?.trim();
  const bucket = process.env.AWS_S3_BUCKET?.trim();

  if (!endpoint || !region || !accessKeyId || !secretAccessKey || !bucket) {
    throw new PrivateStorageConfigError();
  }

  return { endpoint, region, accessKeyId, secretAccessKey, bucket };
}

export function isPrivateStorageConfigured(): boolean {
  try {
    getPrivateStorageConfig();
    return true;
  } catch {
    return false;
  }
}

export function createPrivateObjectStore(
  config: PrivateStorageConfig = getPrivateStorageConfig()
): PrivateObjectStore {
  const client = new S3Client({
    region: config.region,
    endpoint: config.endpoint,
    forcePathStyle: true,
    credentials: {
      accessKeyId: config.accessKeyId,
      secretAccessKey: config.secretAccessKey,
    },
  });

  return {
    bucket: config.bucket,
    async putObject({ key, body, contentType }) {
      await client.send(
        new PutObjectCommand({
          Bucket: config.bucket,
          Key: key,
          Body: body,
          ContentType: contentType,
        })
      );
    },
    async getObject(key) {
      const response = await client.send(
        new GetObjectCommand({
          Bucket: config.bucket,
          Key: key,
        })
      );
      if (!response.Body) {
        throw new Error("Stored object body was empty.");
      }
      const bytes = await response.Body.transformToByteArray();
      return {
        body: bytes,
        contentType: response.ContentType ?? null,
      };
    },
    async deleteObject(key) {
      await client.send(
        new DeleteObjectCommand({
          Bucket: config.bucket,
          Key: key,
        })
      );
    },
  };
}

export function sanitizeFileName(name: string): string {
  const base = name.split(/[/\\]/).pop() || "upload.bin";
  const cleaned = base.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 120);
  return cleaned || "upload.bin";
}

function getLowerExtension(fileName: string): string {
  const dot = fileName.lastIndexOf(".");
  return dot >= 0 ? fileName.slice(dot).toLowerCase() : "";
}

function verifyMagicBytes(bytes: Uint8Array, ext: string, mime: string): boolean {
  if (bytes.length === 0) return false;
  if (ext === ".pdf" || mime === "application/pdf") {
    const head = Buffer.from(bytes.slice(0, 5)).toString("utf8");
    return head === "%PDF-";
  }
  if (ext === ".png" || mime === "image/png") {
    return (
      bytes.length >= 4 &&
      bytes[0] === 0x89 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x4e &&
      bytes[3] === 0x47
    );
  }
  if (ext === ".jpg" || ext === ".jpeg" || mime === "image/jpeg") {
    return (
      bytes.length >= 3 &&
      bytes[0] === 0xff &&
      bytes[1] === 0xd8 &&
      bytes[2] === 0xff
    );
  }
  if (ext === ".webp" || mime === "image/webp") {
    const riff = Buffer.from(bytes.slice(0, 4)).toString("ascii");
    const webp = Buffer.from(bytes.slice(8, 12)).toString("ascii");
    return bytes.length >= 12 && riff === "RIFF" && webp === "WEBP";
  }
  if (
    ext === ".docx" ||
    mime === "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
  ) {
    return bytes.length >= 2 && bytes[0] === 0x50 && bytes[1] === 0x4b;
  }
  if (ext === ".doc" || mime === "application/msword") {
    return (
      bytes.length >= 4 &&
      bytes[0] === 0xd0 &&
      bytes[1] === 0xcf &&
      bytes[2] === 0x11 &&
      bytes[3] === 0xe0
    );
  }
  if (ext === ".txt" || mime === "text/plain") {
    return !bytes.slice(0, 512).includes(0);
  }
  return false;
}

export async function validateUploadedFile(
  file: File,
  kind: "document" | "image"
): Promise<{
  bytes: Uint8Array;
  fileName: string;
  mimeType: string;
  byteLength: number;
}> {
  const maxBytes =
    kind === "image" ? MAX_COMPANY_MEDIA_BYTES : MAX_COMPANY_DOC_BYTES;
  const maxLabel = kind === "image" ? "2 MB" : "10 MB";

  if (file.size <= 0) {
    throw new FileValidationError(400, "Uploaded file is empty.");
  }
  if (file.size > maxBytes) {
    throw new FileValidationError(
      413,
      `File exceeds the ${maxLabel} limit.`
    );
  }

  const safeName = sanitizeFileName(file.name);
  const ext = getLowerExtension(safeName);
  const rawMime = (file.type || "").split(";")[0].trim().toLowerCase();

  const allowedMimes =
    kind === "image" ? ALLOWED_IMAGE_MIME_TYPES : ALLOWED_DOCUMENT_MIME_TYPES;
  const allowedExts =
    kind === "image" ? ALLOWED_IMAGE_EXTENSIONS : ALLOWED_DOCUMENT_EXTENSIONS;

  const mimeOk = rawMime ? allowedMimes.has(rawMime) : true;
  const extOk = ext ? allowedExts.has(ext) : false;

  if (!mimeOk || !extOk) {
    throw new FileValidationError(
      400,
      kind === "image"
        ? "Only PNG, JPEG, or WebP images are allowed."
        : "Supported file types: PDF, DOC, DOCX, TXT, PNG, JPEG, or WebP."
    );
  }

  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!verifyMagicBytes(bytes, ext, rawMime)) {
    throw new FileValidationError(
      422,
      "File content does not match its declared type or extension."
    );
  }

  const resolvedMime =
    rawMime ||
    (ext === ".pdf"
      ? "application/pdf"
      : ext === ".png"
        ? "image/png"
        : ext === ".jpg" || ext === ".jpeg"
          ? "image/jpeg"
          : ext === ".webp"
            ? "image/webp"
            : ext === ".txt"
              ? "text/plain"
              : "application/octet-stream");

  return {
    bytes,
    fileName: safeName,
    mimeType: resolvedMime,
    byteLength: bytes.byteLength,
  };
}

export function buildCompanyObjectKey(
  companyId: string,
  folder: "documents" | "logos" | "cv" | "photos",
  fileName: string
): string {
  const safeCompany = companyId.replace(/[^a-zA-Z0-9_-]/g, "");
  if (!safeCompany) {
    throw new Error("Invalid companyId for storage key.");
  }
  const safeName = sanitizeFileName(fileName);
  return `companies/${safeCompany}/${folder}/${crypto.randomUUID()}-${safeName}`;
}

export function assertObjectKeyBelongsToCompany(
  companyId: string,
  objectKey: string
): void {
  const safeCompany = companyId.replace(/[^a-zA-Z0-9_-]/g, "");
  if (!safeCompany || !objectKey.startsWith(`companies/${safeCompany}/`)) {
    throw new FileValidationError(
      403,
      "Cross-company storage key access is forbidden."
    );
  }
}
