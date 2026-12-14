/**
 * مستندات سامانه داخل سرویس (راهنمای استفاده و مستندات API)
 */
const express = require("express");
const fs = require("fs/promises");
const path = require("path");
const auth = require("../middleware/auth");
const { notFound } = require("../utils/httpError");

const DOCS = {
  guide: { file: "GUIDE.md", title: "راهنمای سامانه" },
  api: { file: "API.md", title: "مستندات API" },
};

const router = express.Router();
router.use(auth);

router.get("/", (req, res) => {
  res.json({ success: true, items: Object.entries(DOCS).map(([key, d]) => ({ key, title: d.title })) });
});

router.get("/:key", async (req, res) => {
  const doc = DOCS[req.params.key];
  if (!doc) throw notFound("سند یافت نشد");
  const content = await fs.readFile(path.join(__dirname, "..", "docs", doc.file), "utf8");
  res.json({ success: true, key: req.params.key, title: doc.title, content });
});

module.exports = router;
