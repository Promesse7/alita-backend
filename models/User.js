const mongoose = require("mongoose");

const userSchema = new mongoose.Schema({
  name: { type: String, required: true },
  email: { type: String, required: true, unique: true, lowercase: true, index: true },
  password: { type: String, required: true },
  role: { type: String, enum: ["citizen", "officer", "admin"], default: "citizen", index: true },
  active: { type: Boolean, default: true },
  mustChangePassword: { type: Boolean, default: false },
  department: { type: String, default: "" },
  region: { type: String, default: "" },
  phone: { type: String, default: "" },
  twoFAEnabled: { type: Boolean, default: false },
  twoFASecret: { type: String, default: "" }
}, { timestamps: true });

module.exports = mongoose.model("User", userSchema);
