import mongoose from "mongoose";

export const CATEGORIES = ["Work", "Personal", "Study", "Health", "Other"];
export const PRIORITIES = ["low", "medium", "high"];
export const STATUSES = ["todo", "in_progress", "done"];

const taskSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    title: { type: String, required: true, trim: true, maxlength: 200 },
    description: { type: String, default: "", maxlength: 2000 },
    category: { type: String, enum: CATEGORIES, default: "Work" },
    priority: { type: String, enum: PRIORITIES, default: "medium" },
    status: { type: String, enum: STATUSES, default: "todo" },
    dueDate: { type: Date, default: null },
    completedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

taskSchema.index({ user: 1, status: 1 });
taskSchema.index({ user: 1, dueDate: 1 });
taskSchema.index({ user: 1, completedAt: 1 });

export default mongoose.model("Task", taskSchema);
