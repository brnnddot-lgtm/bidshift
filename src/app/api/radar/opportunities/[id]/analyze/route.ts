import { handlePostAnalyzeOpportunity } from "../../../../../../lib/radar/radar-api-handlers";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  return handlePostAnalyzeOpportunity(request, id);
}
