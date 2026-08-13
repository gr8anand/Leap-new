"use server";

import { revalidatePath } from "next/cache";
import { requireClientScope, logAudit } from "@/lib/access";
import { sql } from "@/lib/db";

const str = (v: FormDataEntryValue | null) => String(v ?? "").trim();
const strOrNull = (v: FormDataEntryValue | null) => (str(v) === "" ? null : str(v));

export async function createTaskAction(formData: FormData) {
  const scope = await requireClientScope(strOrNull(formData.get("scope_client_id")));
  const rows = await sql(
    `INSERT INTO tasks (client_id, title, description, priority, due_on, created_by, assignee_user_id, partner_team_id)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
    [
      scope.clientId,
      str(formData.get("title")),
      strOrNull(formData.get("description")),
      str(formData.get("priority")) || "medium",
      strOrNull(formData.get("due_on")),
      scope.user.id,
      strOrNull(formData.get("assignee_user_id")),
      strOrNull(formData.get("partner_team_id")),
    ]
  );
  await sql(`INSERT INTO task_events (task_id, actor_id, event, detail) VALUES ($1,$2,'created', $3)`, [
    rows[0].id,
    scope.user.id,
    `Task assigned to ${formData.get("partner_team_id") ? "outsourcing partner" : "team"}`,
  ]);
  revalidatePath("/portal/tasks");
}

export async function setTaskStatusAction(clientId: string, taskId: string, status: string) {
  const scope = await requireClientScope(clientId);
  await sql(
    `UPDATE tasks SET status=$2, completed_at = CASE WHEN $2 = 'done' THEN now() ELSE NULL END
      WHERE id=$1 AND client_id=$3`,
    [taskId, status, scope.clientId]
  );
  await sql(`INSERT INTO task_events (task_id, actor_id, event) VALUES ($1,$2,$3)`, [taskId, scope.user.id, `status → ${status}`]);
  await logAudit({ clientId: scope.clientId, userId: scope.user.id, action: "task.status", entity: "tasks", entityId: taskId, meta: { status } });
  revalidatePath("/portal/tasks");
}

export async function setTaskStatusFormAction(formData: FormData) {
  const scope = await requireClientScope(strOrNull(formData.get("scope_client_id")));
  const taskId = str(formData.get("task_id"));
  const status = str(formData.get("status"));
  await sql(
    `UPDATE tasks SET status=$2, completed_at = CASE WHEN $2 = 'done' THEN now() ELSE NULL END
      WHERE id=$1 AND client_id=$3`,
    [taskId, status, scope.clientId]
  );
  await sql(`INSERT INTO task_events (task_id, actor_id, event) VALUES ($1,$2,$3)`, [taskId, scope.user.id, `status → ${status}`]);
  revalidatePath("/portal/tasks");
}

export async function assignTaskAction(formData: FormData) {
  const scope = await requireClientScope(strOrNull(formData.get("scope_client_id")));
  await sql(`UPDATE tasks SET assignee_user_id=$2, partner_team_id=$3 WHERE id=$1 AND client_id=$4`, [
    str(formData.get("task_id")),
    strOrNull(formData.get("assignee_user_id")),
    strOrNull(formData.get("partner_team_id")),
    scope.clientId,
  ]);
  await sql(`INSERT INTO task_events (task_id, actor_id, event) VALUES ($1,$2,'reassigned')`, [
    str(formData.get("task_id")),
    scope.user.id,
  ]);
  revalidatePath("/portal/tasks");
}

export async function addTaskCommentAction(formData: FormData) {
  const scope = await requireClientScope(strOrNull(formData.get("scope_client_id")));
  await sql(`INSERT INTO task_events (task_id, actor_id, event, detail) VALUES ($1,$2,'comment',$3)`, [
    str(formData.get("task_id")),
    scope.user.id,
    str(formData.get("detail")),
  ]);
  revalidatePath("/portal/tasks");
}
