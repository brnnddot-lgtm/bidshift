import { handleGetAnalysisJobDetail } from "../../../../../lib/intelligence/intelligence-api-handlers";

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  return handleGetAnalysisJobDetail(request, id);
}
