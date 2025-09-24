const Case = require("../models/Case");
const path = require("path");
const { sendEmail, sendSMS } = require("../utils/notify");

exports.createCase = async (req, res) => {
  try {
    const newCase = await Case.create({
      title: req.body.title,
      description: req.body.description,
      topic: req.body.topic || undefined,
      location: req.body.location || undefined,
      priority: req.body.priority || undefined,
      createdBy: req.user.id,
      assignedTo: req.body.assignedTo || null,
      history: [
        {
          by: req.user.id,
          action: "create",
          note: req.body.description || ""
        }
      ]
    });
    res.json(newCase);
    // notify admins/officers (basic email if configured)
    try { await sendEmail(process.env.NOTIFY_EMAIL, `New case: ${newCase.title}`, `Case ${newCase._id} created`); } catch {}
  } catch (err) {
    res.status(500).json({ msg: err.message });
  }
};

exports.getCases = async (req, res) => {
  try {
    const filter = req.user.role === "citizen" ? { createdBy: req.user.id } : {};
    const { status, topic, location, assignedTo, q, priority } = req.query || {};
    if (status) filter.status = status;
    if (topic) filter.topic = topic;
    if (location) filter.location = location;
    if (priority) filter.priority = priority;
    if (assignedTo) filter.assignedTo = assignedTo === 'null' ? null : assignedTo;
    if (q) {
      filter.$or = [
        { title: { $regex: q, $options: 'i' } },
        { description: { $regex: q, $options: 'i' } }
      ];
    }
    const cases = await Case.find(filter)
      .populate("createdBy", "name role")
      .populate("assignedTo", "name role")
      .populate({ path: "history.by", select: "name role" });
    res.json(cases);
  } catch (err) {
    res.status(500).json({ msg: err.message });
  }
};

exports.updateCaseStatus = async (req, res) => {
  try {
    const { status: targetStatus, assignedTo, priority } = req.body || {};

    // Only officers/admins can change statuses or assignments
    const isPrivileged = req.user.role === "officer" || req.user.role === "admin";
    if (!isPrivileged) {
      return res.status(403).json({ msg: "Only officers or admins can update status or assign" });
    }

    const current = await Case.findById(req.params.id);
    if (!current) {
      return res.status(404).json({ msg: "Case not found" });
    }

    // Explicit allowed forward-only transitions
    const allowedTransitions = {
      pending: ["in_review"],
      in_review: ["resolved"],
      resolved: ["closed"],
      closed: []
    };

    const update = {};
    const historyEntry = { by: req.user.id, at: new Date() };

    if (typeof targetStatus === "string") {
      const validStatuses = Object.keys(allowedTransitions);
      if (!validStatuses.includes(targetStatus)) {
        return res.status(400).json({ msg: "Invalid target status" });
      }

      const from = current.status;
      const allowedNext = allowedTransitions[from] || [];
      if (!allowedNext.includes(targetStatus)) {
        return res.status(409).json({ msg: `Invalid transition from ${from} to ${targetStatus}` });
      }
      historyEntry.action = "status_change";
      historyEntry.fromStatus = from;
      historyEntry.toStatus = targetStatus;
      update.status = targetStatus;
    }

    if (assignedTo) {
      // ensure assigned user is an officer
      const User = require("../models/User");
      const targetUser = await User.findById(assignedTo);
      if (!targetUser) return res.status(400).json({ msg: "Assignee not found" });
      if (targetUser.role !== "officer") return res.status(400).json({ msg: "Assignee must be an officer" });

      historyEntry.action = historyEntry.action || "assignment_change";
      historyEntry.fromAssignee = current.assignedTo || null;
      historyEntry.toAssignee = assignedTo;
      update.assignedTo = assignedTo;
    }

    if (priority) {
      const allowedPriorities = ["low", "medium", "high", "urgent"];
      if (!allowedPriorities.includes(priority)) return res.status(400).json({ msg: "Invalid priority" });
      update.priority = priority;
    }

    const updated = await Case.findByIdAndUpdate(
      req.params.id,
      Object.keys(update).length ? { $set: update, $push: { history: historyEntry } } : {},
      { new: true }
    )
      .populate("createdBy", "name role")
      .populate("assignedTo", "name role");

    res.json(updated);
    // notifications on assignment/status/priority -> assigned officer and admin email
    try {
      let subject = `Case ${updated._id} updated`;
      let text = JSON.stringify({ status: updated.status, assignedTo: updated.assignedTo?._id, priority: updated.priority });
      const User = require('../models/User');
      const admins = await User.find({ role: 'admin', active: { $ne: false } }, 'email phone').lean();
      const targets = [];
      if (updated.assignedTo?._id) {
        const assignee = await User.findById(updated.assignedTo._id).lean();
        if (assignee) targets.push(assignee);
      }
      targets.push(...admins);
      const emails = targets.map(t=> t.email).filter(Boolean);
      const phones = targets.map(t=> t.phone).filter(Boolean);
      for (const em of emails) await sendEmail(em, subject, text);
      for (const ph of phones) try { await sendSMS(ph, subject); } catch {}
    } catch {}
  } catch (err) {
    res.status(500).json({ msg: err.message });
  }
};

exports.addNote = async (req, res) => {
  try {
    const { body } = req.body || {};
    if (!body || !body.trim()) return res.status(400).json({ msg: "Note body required" });

    // officers/admins only
    const isPrivileged = req.user.role === "officer" || req.user.role === "admin";
    if (!isPrivileged) return res.status(403).json({ msg: "Forbidden" });

    const updated = await Case.findByIdAndUpdate(
      req.params.id,
      { $push: { notes: { by: req.user.id, body } } },
      { new: true }
    )
      .populate("createdBy", "name role")
      .populate("assignedTo", "name role")
      .populate({ path: "notes.by", select: "name role" });

    res.json(updated);
  } catch (err) {
    res.status(500).json({ msg: err.message });
  }
};

exports.stats = async (req, res) => {
  try {
    const byStatus = await Case.aggregate([
      { $group: { _id: "$status", count: { $sum: 1 } } }
    ]);
    const byTopic = await Case.aggregate([
      { $group: { _id: "$topic", count: { $sum: 1 } } }
    ]);
    const byPriority = await Case.aggregate([
      { $group: { _id: "$priority", count: { $sum: 1 } } }
    ]);
    const byDepartment = await Case.aggregate([
      { $lookup: { from: "users", localField: "assignedTo", foreignField: "_id", as: "assignee" } },
      { $unwind: { path: "$assignee", preserveNullAndEmptyArrays: true } },
      { $group: { _id: "$assignee.department", count: { $sum: 1 } } }
    ]);
    const byOfficer = await Case.aggregate([
      { $group: { _id: "$assignedTo", count: { $sum: 1 } } }
    ]);

    // average resolution time for resolved/closed
    const ttr = await Case.aggregate([
      { $match: { status: { $in: ["resolved", "closed"] } } },
      { $project: { diffMs: { $subtract: ["$updatedAt", "$createdAt"] } } },
      { $group: { _id: null, avgMs: { $avg: "$diffMs" } } }
    ]);

    res.json({ byStatus, byTopic, byPriority, byDepartment, byOfficer, avgResolutionMs: ttr[0]?.avgMs || 0 });
  } catch (err) {
    res.status(500).json({ msg: err.message });
  }
};

exports.exportCsv = async (req, res) => {
  try {
    const filter = {};
    const { status, topic, location, assignedTo, q, priority } = req.query || {};
    if (status) filter.status = status;
    if (topic) filter.topic = topic;
    if (location) filter.location = location;
    if (priority) filter.priority = priority;
    if (assignedTo) filter.assignedTo = assignedTo === 'null' ? null : assignedTo;
    if (q) {
      filter.$or = [
        { title: { $regex: q, $options: 'i' } },
        { description: { $regex: q, $options: 'i' } }
      ];
    }
    const rows = await Case.find(filter)
      .populate("createdBy", "name email")
      .populate("assignedTo", "name email")
      .lean();
    const header = [
      'id','title','status','priority','topic','location','createdAt','updatedAt','createdBy','assignedTo'
    ];
    const csv = [header.join(',')].concat(rows.map(r => {
      const vals = [
        r._id,
        (r.title||'').replaceAll('\n',' ').replaceAll('"','""'),
        r.status||'',
        r.priority||'',
        r.topic||'',
        r.location||'',
        r.createdAt?.toISOString?.()||'',
        r.updatedAt?.toISOString?.()||'',
        r.createdBy?.name||'',
        r.assignedTo?.name||''
      ];
      return vals.map(v=>`"${String(v)}"`).join(',');
    })).join('\n');
    res.setHeader('Content-Type','text/csv');
    res.setHeader('Content-Disposition','attachment; filename="cases.csv"');
    res.send(csv);
  } catch (err) {
    res.status(500).json({ msg: err.message });
  }
};

exports.uploadAttachment = async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ msg: "No file uploaded" });
    const f = req.file;
    const meta = {
      filename: f.filename,
      originalName: f.originalname,
      mimeType: f.mimetype,
      size: f.size,
      url: `/uploads/${f.filename}`,
      uploadedBy: req.user.id
    };
    const updated = await Case.findByIdAndUpdate(
      req.params.id,
      { $push: { attachments: meta } },
      { new: true }
    )
      .populate("createdBy", "name role")
      .populate("assignedTo", "name role");
    res.json(updated);
  } catch (err) {
    res.status(500).json({ msg: err.message });
  }
};
