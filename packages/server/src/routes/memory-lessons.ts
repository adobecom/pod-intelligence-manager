import type { FastifyInstance } from "fastify";
import { rejectServiceToken } from "../middleware/service-authz.js";
import {
  LESSON_PLANES,
  LESSON_STATUSES,
  listMemoryLessons,
  projectBelongsToOrg,
  type LessonFilters,
  type LessonPlane,
  type LessonStatus,
} from "../services/memory-lessons-view.js";

interface LessonQuery {
  plane?: string;
  status?: string;
  resource?: string;
}

export default async function memoryLessonRoutes(app: FastifyInstance) {
  app.get<{ Params: { projectId: string }; Querystring: LessonQuery }>(
    "/api/projects/:projectId/memory/lessons",
    async (req, reply) => {
      if (!rejectServiceToken(req, reply)) return;
      const { plane, status, resource } = req.query;
      if (plane && !(LESSON_PLANES as readonly string[]).includes(plane)) {
        reply.code(400);
        return { error: `plane must be one of ${LESSON_PLANES.join(", ")}` };
      }
      if (status && !(LESSON_STATUSES as readonly string[]).includes(status)) {
        reply.code(400);
        return { error: `status must be one of ${LESSON_STATUSES.join(", ")}` };
      }
      const orgId = req.org!.org_id;
      if (!projectBelongsToOrg(orgId, req.params.projectId)) {
        reply.code(404);
        return { error: "Project not found" };
      }
      const filters: LessonFilters = {
        ...(plane ? { plane: plane as LessonPlane } : {}),
        ...(status ? { status: status as LessonStatus } : {}),
        ...(resource?.trim() ? { resource: resource.trim() } : {}),
      };
      reply.header("Cache-Control", "private, no-store");
      return listMemoryLessons(orgId, req.params.projectId, filters);
    },
  );
}
