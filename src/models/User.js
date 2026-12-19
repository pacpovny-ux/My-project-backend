import mongoose from "mongoose";

const userSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 80 },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    password: { type: String, select: false },
    googleId: { type: String, unique: true, sparse: true },
    avatar: { type: String, default: "" },
    authProvider: { type: String, enum: ["local", "google", "both"], default: "local" },
    preferences: {
      theme: { type: String, enum: ["light", "dark", "system"], default: "system" },
      compactMode: { type: Boolean, default: false },
      emailNotifications: { type: Boolean, default: true },
    },
  },
  {
    timestamps: true,
    toJSON: {
      transform(_doc, ret) {
        ret.id = ret._id;
        delete ret._id;
        delete ret.__v;
        delete ret.password;
        delete ret.googleId;
        return ret;
      },
    },
  }
);

export default mongoose.model("User", userSchema);
