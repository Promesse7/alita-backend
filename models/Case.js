const mongoose = require("mongoose");

const caseSchema = new mongoose.Schema({
  title: { type: String, required: true },
  description: { type: String },
  topic: { type: String, index: true },
  location: { type: String, index: true },
  status: { type: String, enum: ["pending", "in_review", "resolved", "closed"], default: "pending", index: true },
  priority: { type: String, enum: ["low", "medium", "high", "urgent"], default: "medium", index: true },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
  assignedTo: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
  attachments: [
    {
      filename: String,
      originalName: String,
      mimeType: String,
      size: Number,
      url: String,
      uploadedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
      at: { type: Date, default: Date.now }
    }
  ],
  escalatedAt: { type: Date },
  notes: [
    {
      by: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
      body: { type: String, required: true },
      at: { type: Date, default: Date.now }
    }
  ],
  history: [
    {
      by: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
      action: { type: String, enum: ["create", "status_change", "assignment_change"], required: true },
      fromStatus: { type: String },
      toStatus: { type: String },
      fromAssignee: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
      toAssignee: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
      at: { type: Date, default: Date.now },
      note: { type: String }
    }
  ]
}, { timestamps: true });

module.exports = mongoose.model("Case", caseSchema);
