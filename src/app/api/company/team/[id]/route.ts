import {
  handleDeletePersonnel,
  handlePatchPersonnel,
} from "../../../../../lib/company-api-handlers";

export const dynamic = "force-dynamic";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  return handlePatchPersonnel(id, request);
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  return handleDeletePersonnel(id);
}
