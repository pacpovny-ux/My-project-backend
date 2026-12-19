import mongoose from "mongoose";
import { z } from "zod";
import Task, { CATEGORIES, PRIORITIES, STATUSES } from "../models/Task.js";
import { ApiError, asyncHandler } from "../middleware/error.middleware.js";

// ---------- validation ----------
const dueDateField = z.preprocess(
  (v) => (v === "" ? null : v),
  z.union([z.null(), z.coerce.date({ invalid_type_error: "Invalid due date" })]).optional()
);

const taskBody = z.object({
  title: z.string().trim().min(1, "Title is required").max(200),
  description: z.string().max(2000).default(""),
  category: z.enum(CATEGORIES).default("Work"),
  priority: z.enum(PRIORITIES).default("medium"),
  status: z.enum(STATUSES).default("todo"),
  dueDate: dueDateField,
});

const createSchema = taskBody;
const updateSchema = taskBody.partial().strict();

const dateString = z.string().refine((v) => !Number.isNaN(Date.parse(v)), "Invalid date");

const listSchema = z.object({
  status: z.enum(STATUSES).optional(),
  priority: z.enum(PRIORITIES).optional(),
  category: z.enum(CATEGORIES).optional(),
  search: z.string().trim().max(100).optional(),
  dueFrom: dateString.optional(),
  dueTo: dateString.optional(),
  sortBy: z.enum(["dueDate", "priority", "createdAt"]).default("createdAt"),
  order: z.enum(["asc", "desc"]).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(500).default(200),
});

const statsSchema = z.object({
  tz: z
    .string()
    .default("UTC")
    .refine((tz) => {
      try {
        new Intl.DateTimeFormat("en-US", { timeZone: tz });
        return true;
      } catch {
        return false;
      }
    }, "Invalid time zone"),
});

const objectId = z.string().refine((v) => mongoose.isValidObjectId(v), "Invalid task id");
const bulkSchema = z.object({
  action: z.enum(["complete", "delete"]),
  ids: z.array(objectId).min(1, "Select at least one task").max(200),
});

// ---------- helpers ----------
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
const rangeStart = (s) => new Date(DATE_ONLY.test(s) ? `${s}T00:00:00.000Z` : s);
const rangeEnd = (s) =>
  DATE_ONLY.test(s) ? new Date(new Date(`${s}T00:00:00.000Z`).getTime() + 86400000 - 1) : new Date(s);
const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const serialize = (t) => {
  // eslint-disable-next-line no-unused-vars
  const { _id, __v, _prio, _due, ...rest } = t;
  return { id: _id, ...rest };
};

const SORT_DEFAULT_ORDER = { createdAt: "desc", dueDate: "asc", priority: "asc" }; // priority asc = high first
const MAX_DATE = new Date(8.64e15);
const MIN_DATE = new Date(-8.64e15);

async function findOwned(req) {
  const id = objectId.parse(req.params.id);
  const task = await Task.findOne({ _id: id, user: req.user._id });
  if (!task) throw new ApiError(404, "Task not found");
  return task;
}

// ---------- handlers ----------
export const listTasks = asyncHandler(async (req, res) => {
  const q = listSchema.parse(req.query);

  const filter = { user: req.user._id };
  if (q.status) filter.status = q.status;
  if (q.priority) filter.priority = q.priority;
  if (q.category) filter.category = q.category;
  if (q.search) {
    const rx = new RegExp(escapeRegex(q.search), "i");
    filter.$or = [{ title: rx }, { description: rx }];
  }
  if (q.dueFrom || q.dueTo) {
    filter.dueDate = {};
    if (q.dueFrom) filter.dueDate.$gte = rangeStart(q.dueFrom);
    if (q.dueTo) filter.dueDate.$lte = rangeEnd(q.dueTo);
  }

  const dir = (q.order || SORT_DEFAULT_ORDER[q.sortBy]) === "asc" ? 1 : -1;
  const sortKey = { createdAt: "createdAt", dueDate: "_due", priority: "_prio" }[q.sortBy];

  const [tasks, total] = await Promise.all([
    Task.aggregate([
      { $match: filter },
      {
        $addFields: {
          // Rank so "high" sorts before "medium" before "low" (plain string sort would not).
          _prio: { $switch: { branches: [{ case: { $eq: ["$priority", "high"] }, then: 0 }, { case: { $eq: ["$priority", "medium"] }, then: 1 }], default: 2 } },
          // Tasks without a due date always sort last.
          _due: { $ifNull: ["$dueDate", dir === 1 ? MAX_DATE : MIN_DATE] },
        },
      },
      { $sort: { [sortKey]: dir, _id: -1 } },
      { $skip: (q.page - 1) * q.limit },
      { $limit: q.limit },
    ]),
    Task.countDocuments(filter),
  ]);

  res.json({ tasks: tasks.map(serialize), pagination: { page: q.page, limit: q.limit, total } });
});

export const getStats = asyncHandler(async (req, res) => {
  const { tz } = statsSchema.parse(req.query);
  const user = req.user._id;

  const todayKey = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  const [y, m, d] = todayKey.split("-").map(Number);
  // Seven calendar-day keys ending today (date math in UTC avoids DST glitches).
  const keys = Array.from({ length: 7 }, (_, i) => new Date(Date.UTC(y, m - 1, d - (6 - i))).toISOString().slice(0, 10));
  const startOfToday = new Date(`${todayKey}T00:00:00.000Z`);

  const [total, inProgress, overdue, rows] = await Promise.all([
    Task.countDocuments({ user }),
    Task.countDocuments({ user, status: "in_progress" }),
    Task.countDocuments({ user, status: { $ne: "done" }, dueDate: { $lt: startOfToday } }),
    Task.aggregate([
      { $match: { user, completedAt: { $gte: new Date(Date.now() - 9 * 86400000) } } },
      { $group: { _id: { $dateToString: { format: "%Y-%m-%d", date: "$completedAt", timezone: tz } }, count: { $sum: 1 } } },
    ]),
  ]);

  const counts = Object.fromEntries(rows.map((r) => [r._id, r.count]));
  const weekly = keys.map((date) => ({ date, count: counts[date] || 0 }));

  res.json({
    total,
    completedToday: counts[todayKey] || 0,
    inProgress,
    overdue,
    weekly,
    weeklyTotal: weekly.reduce((s, w) => s + w.count, 0),
  });
});

export const createTask = asyncHandler(async (req, res) => {
  const data = createSchema.parse(req.body);
  const task = await Task.create({
    ...data,
    dueDate: data.dueDate ?? null,
    user: req.user._id,
    completedAt: data.status === "done" ? new Date() : null,
  });
  res.status(201).json({ task: serialize(task.toObject()) });
});

export const updateTask = asyncHandler(async (req, res) => {
  const data = updateSchema.parse(req.body);
  if (Object.keys(data).length === 0) throw new ApiError(400, "No changes provided");

  const task = await findOwned(req);

  for (const [key, value] of Object.entries(data)) {
    if (value !== undefined) task[key] = value;
  }
  if (data.status) {
    if (task.status === "done" && !task.completedAt) task.completedAt = new Date();
    if (task.status !== "done") task.completedAt = null;
  }

  await task.save();
  res.json({ task: serialize(task.toObject()) });
});

export const deleteTask = asyncHandler(async (req, res) => {
  const task = await findOwned(req);
  await task.deleteOne();
  res.json({ message: "Task deleted", id: task._id });
});

export const bulkAction = asyncHandler(async (req, res) => {
  const { action, ids } = bulkSchema.parse(req.body);
  const filter = { _id: { $in: ids }, user: req.user._id };

  if (action === "delete") {
    const result = await Task.deleteMany(filter);
    return res.json({ action, affected: result.deletedCount });
  }

  const result = await Task.updateMany(
    { ...filter, status: { $ne: "done" } },
    { $set: { status: "done", completedAt: new Date() } }
  );
  res.json({ action, affected: result.modifiedCount });
});
