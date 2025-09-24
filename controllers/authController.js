const User = require("../models/User");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");

exports.register = async (req, res) => {
  try {
    const { name, email, password, role } = req.body;

    const existing = await User.findOne({ email });
    if (existing) return res.status(400).json({ msg: "User already exists" });

    const hashed = await bcrypt.hash(password, 10);
    const user = await User.create({ name, email, password: hashed, role });

    res.json({ msg: "User registered", user: { id: user._id, name: user.name, email: user.email, role: user.role } });
  } catch (err) {
    res.status(500).json({ msg: err.message });
  }
};

exports.login = async (req, res) => {
  try {
    const { email, password } = req.body;

    const user = await User.findOne({ email });
    if (!user) return res.status(400).json({ msg: "Invalid credentials" });

    if (user.active === false) return res.status(403).json({ msg: "Account is deactivated" });

    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch) return res.status(400).json({ msg: "Invalid credentials" });

    // If 2FA enabled, require TOTP verification before issuing token
    if (user.twoFAEnabled) {
      return res.json({ twoFARequired: true, userId: user._id.toString() });
    }

    const token = jwt.sign({ id: user._id, role: user.role }, process.env.JWT_SECRET, { expiresIn: "1d" });

    res.json({ token, user: { id: user._id, name: user.name, email: user.email, role: user.role, mustChangePassword: user.mustChangePassword, twoFAEnabled: user.twoFAEnabled } });
  } catch (err) {
    res.status(500).json({ msg: err.message });
  }
};

exports.initiate2FA = async (req, res) => {
  try {
    const speakeasy = require("speakeasy");
    const qrcode = require("qrcode");
    const user = await User.findById(req.user.id);
    if (!user) return res.status(404).json({ msg: "User not found" });

    const secret = speakeasy.generateSecret({ name: `Inzira (${user.email})` });
    const otpauth_url = secret.otpauth_url;
    const svg = await qrcode.toDataURL(otpauth_url);
    user.twoFASecret = secret.base32;
    await user.save();
    res.json({ otpauth_url, qr: svg });
  } catch (err) {
    res.status(500).json({ msg: err.message });
  }
};

exports.enable2FA = async (req, res) => {
  try {
    const speakeasy = require("speakeasy");
    const { token } = req.body || {};
    const user = await User.findById(req.user.id);
    if (!user || !user.twoFASecret) return res.status(400).json({ msg: "2FA not initiated" });
    const verified = speakeasy.totp.verify({ secret: user.twoFASecret, encoding: 'base32', token, window: 1 });
    if (!verified) return res.status(400).json({ msg: "Invalid code" });
    user.twoFAEnabled = true;
    await user.save();
    res.json({ msg: "2FA enabled" });
  } catch (err) {
    res.status(500).json({ msg: err.message });
  }
};

exports.verify2FAAndLogin = async (req, res) => {
  try {
    const speakeasy = require("speakeasy");
    const { userId, token: code } = req.body || {};
    const user = await User.findById(userId);
    if (!user || !user.twoFAEnabled || !user.twoFASecret) return res.status(400).json({ msg: "2FA not set" });
    const ok = speakeasy.totp.verify({ secret: user.twoFASecret, encoding: 'base32', token: code, window: 1 });
    if (!ok) return res.status(400).json({ msg: "Invalid code" });
    const jwtToken = jwt.sign({ id: user._id, role: user.role }, process.env.JWT_SECRET, { expiresIn: "1d" });
    res.json({ token: jwtToken, user: { id: user._id, name: user.name, email: user.email, role: user.role, twoFAEnabled: user.twoFAEnabled } });
  } catch (err) {
    res.status(500).json({ msg: err.message });
  }
};
