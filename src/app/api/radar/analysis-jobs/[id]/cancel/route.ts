import { handlePostCancelAnalysisJob } from "../../../../../../lib/intelligence/intelligence-api-handlers";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  return handlePostCancelAnalysisJob(request, id);
}
