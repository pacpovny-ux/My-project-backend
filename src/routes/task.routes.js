import { Router } from "express";
import {
  bulkAction, createTask, deleteTask, getStats, listTasks, updateTask,
} from "../controllers/task.controller.js";
import { requireAuth } from "../middleware/auth.middleware.js";

const router = Router();
router.use(requireAuth);

// Fixed paths must be declared before "/:id".
router.get("/stats", getStats);
router.patch("/bulk", bulkAction);

router.get("/", listTasks);
router.post("/", createTask);
router.patch("/:id", updateTask);
router.delete("/:id", deleteTask);

export default router;
