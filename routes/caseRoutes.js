const express = require("express");
const { createCase, getCases, updateCaseStatus, addNote, stats, exportCsv, uploadAttachment } = require("../controllers/caseController");
const multer = require("multer");
const path = require("path");
const auth = require("../middleware/auth");
const { requireRoles } = require("../middleware/roles");

const router = express.Router();

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, path.join(process.cwd(), "alita", "uploads")),
  filename: (req, file, cb) => {
    const unique = Date.now() + "-" + Math.round(Math.random() * 1e9);
    const ext = path.extname(file.originalname);
    cb(null, `${unique}${ext}`);
  }
});
const upload = multer({ storage });

router.post("/", auth, createCase);
router.get("/", auth, getCases);
router.put("/:id", auth, requireRoles("officer", "admin"), updateCaseStatus);
router.post("/:id/notes", auth, requireRoles("officer", "admin"), addNote);
router.get("/stats/summary", auth, requireRoles("admin"), stats);
router.get("/export/csv", auth, requireRoles("admin"), exportCsv);
router.post("/:id/attachments", auth, upload.single("file"), uploadAttachment);

module.exports = router;
