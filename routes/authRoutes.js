const express = require("express");
const { register, login, initiate2FA, enable2FA, verify2FAAndLogin } = require("../controllers/authController");
const auth = require("../middleware/auth");
const { requireRoles } = require("../middleware/roles");
const User = require("../models/User");
const Settings = require("../models/Settings");
const router = express.Router();

router.post("/register", register);
router.post("/login", login);
router.post("/2fa/init", auth, initiate2FA);
router.post("/2fa/enable", auth, enable2FA);
router.post("/2fa/verify", verify2FAAndLogin);

// list users for assignment (officer/admin only)
router.get("/users", auth, requireRoles("officer", "admin"), async (req, res) => {
  try {
    const { role, q, includeInactive } = req.query || {};
    const filter = {};
    if (role) filter.role = role;
    if (!includeInactive) filter.active = { $ne: false };
    if (q) {
      filter.$or = [
        { name: { $regex: q, $options: 'i' } },
        { email: { $regex: q, $options: 'i' } }
      ];
    }
    const users = await User.find(filter, "name role active email region department createdAt");
    res.json(users);
  } catch (err) {
    res.status(500).json({ msg: err.message });
  }
});

// admin-only: create user
router.post("/users", auth, requireRoles("admin"), async (req, res) => {
  try {
    const { name, email, password, role, department, region, phone } = req.body || {};
    if (!name || !email || !password || !role) return res.status(400).json({ msg: "Missing fields" });
    const exists = await User.findOne({ email });
    if (exists) return res.status(400).json({ msg: "User already exists" });
    const bcrypt = require("bcryptjs");
    const hashed = await bcrypt.hash(password, 10);
    const created = await User.create({ name, email, password: hashed, role, department: department || "", region: region || "", phone: phone || "" });
    res.json({ id: created._id, name: created.name, email: created.email, role: created.role });
  } catch (err) {
    res.status(500).json({ msg: err.message });
  }
});

// admin-only: update user (role, dept, region)
router.put("/users/:id", auth, requireRoles("admin"), async (req, res) => {
  try {
    const allowed = (({ name, role, department, region, active, phone }) => ({ name, role, department, region, active, phone }))(req.body || {});
    const updated = await User.findByIdAndUpdate(req.params.id, allowed, { new: true });
    if (!updated) return res.status(404).json({ msg: "User not found" });
    res.json({ id: updated._id, name: updated.name, email: updated.email, role: updated.role, active: updated.active });
  } catch (err) {
    res.status(500).json({ msg: err.message });
  }
});

// admin-only: deactivate/activate
router.post("/users/:id/toggle", auth, requireRoles("admin"), async (req, res) => {
  try {
    const user = await User.findById(req.params.id);
    if (!user) return res.status(404).json({ msg: "User not found" });
    user.active = !user.active;
    await user.save();
    res.json({ id: user._id, active: user.active });
  } catch (err) {
    res.status(500).json({ msg: err.message });
  }
});

// admin-only: reset password (force change)
router.post("/users/:id/reset-password", auth, requireRoles("admin"), async (req, res) => {
  try {
    const user = await User.findById(req.params.id);
    if (!user) return res.status(404).json({ msg: "User not found" });
    const bcrypt = require("bcryptjs");
    const temp = Math.random().toString(36).slice(-8);
    user.password = await bcrypt.hash(temp, 10);
    user.mustChangePassword = true;
    await user.save();
    res.json({ msg: "Password reset", temporaryPassword: temp });
  } catch (err) {
    res.status(500).json({ msg: err.message });
  }
});

// disable 2FA (admin)
router.post("/users/:id/2fa/disable", auth, requireRoles("admin"), async (req, res) => {
  try {
    const user = await User.findById(req.params.id);
    if (!user) return res.status(404).json({ msg: "User not found" });
    user.twoFAEnabled = false;
    user.twoFASecret = "";
    await user.save();
    res.json({ msg: "2FA disabled" });
  } catch (err) {
    res.status(500).json({ msg: err.message });
  }
});

// Settings get/update (admin)
router.get("/settings", auth, requireRoles("admin"), async (req, res) => {
  try {
    const all = await Settings.find({});
    const obj = {};
    for (const s of all) obj[s.key] = s.value;
    res.json(obj);
  } catch (err) { res.status(500).json({ msg: err.message }); }
});

router.put("/settings", auth, requireRoles("admin"), async (req, res) => {
  try {
    const updates = req.body || {};
    const keys = Object.keys(updates);
    for (const k of keys) {
      await Settings.findOneAndUpdate({ key: k }, { value: updates[k] }, { upsert: true });
    }
    res.json({ msg: "Settings saved" });
  } catch (err) { res.status(500).json({ msg: err.message }); }
});

module.exports = router;
