import { handleDownloadPersonnelAsset } from "../../../../../../lib/company-api-handlers";

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const { searchParams } = new URL(request.url);
  const kind = searchParams.get("kind") === "photo" ? "photo" : "cv";
  return handleDownloadPersonnelAsset(id, kind);
}
