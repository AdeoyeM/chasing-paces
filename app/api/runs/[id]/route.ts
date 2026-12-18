import { getDb } from "@/lib/server/db";
import { notFound, route } from "@/lib/server/http";
import { requireUser } from "@/lib/server/sessions";
import { isUuid } from "@/lib/server/validation";

export const DELETE = route<{ params: Promise<{ id: string }> }>(async (request, { params }) => {
  const user = await requireUser(request);
  const { id } = await params;
  if (!isUuid(id)) throw notFound("Run");

  const db = await getDb();
  const deleted = await db.query("DELETE FROM runs WHERE id = $1 AND user_id = $2 RETURNING id", [id, user.id]);
  if (deleted.length === 0) throw notFound("Run");
  return new Response(null, { status: 204 });
});
