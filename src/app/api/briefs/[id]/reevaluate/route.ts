import { handleReevaluateBriefPost } from "../../../../../lib/api-handlers";

export const dynamic = "force-dynamic";

export async function POST(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  return handleReevaluateBriefPost(id);
}
