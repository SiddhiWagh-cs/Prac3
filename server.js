
import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import multer from "multer";
import { randomUUID } from "crypto";

import {
  S3Client,
  PutObjectCommand,
  ListObjectsV2Command,
  GetObjectCommand
} from "@aws-sdk/client-s3";

import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

dotenv.config();

const app = express();
const PORT = process.env.PORT || 3001;

const s3 = new S3Client({
  region: process.env.AWS_REGION
});

const BUCKET = process.env.AWS_S3_BUCKET;

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 10 * 1024 * 1024,
    files: 5
  }
});

app.use(cors());
app.use(express.json());

app.use(express.static("public"));

function validUsername(username) {
  return /^[a-zA-Z0-9_-]{1,40}$/.test(username);
}

app.get("/api/health", (req, res) => {
  res.json({
    success: true,
    message: "AWS S3 File Storage Server Running"
  });
});

// Upload multiple files
app.post("/api/upload/:username", upload.array("files", 5), async (req, res) => {
  try {
    const username = req.params.username;

    if (!validUsername(username)) {
      return res.status(400).json({ success: false, message: "Invalid username" });
    }

    if (!req.files?.length) {
      return res.status(400).json({ success: false, message: "Select files first" });
    }

    const uploaded = [];

    for (const file of req.files) {
      const filename = file.originalname.replace(/[^a-zA-Z0-9._-]/g, "_");
      const key = `users/${username}/${randomUUID()}-${filename}`;

      await s3.send(new PutObjectCommand({
        Bucket: BUCKET,
        Key: key,
        Body: file.buffer,
        ContentType: file.mimetype
      }));

      uploaded.push({ filename, key });
    }

    res.json({
      success: true,
      message: "Files uploaded successfully!",
      files: uploaded
    });

  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, message: "Upload failed. Check AWS credentials and permissions." });
  }
});

// List user files
app.get("/api/files/:username", async (req, res) => {
  try {
    const username = req.params.username;

    if (!validUsername(username)) {
      return res.status(400).json({ success: false, message: "Invalid username" });
    }

    const result = await s3.send(new ListObjectsV2Command({
      Bucket: BUCKET,
      Prefix: `users/${username}/`
    }));

    res.json({
      success: true,
      files: (result.Contents || []).map(file => ({
        key: file.Key,
        size: file.Size,
        lastModified: file.LastModified
      }))
    });

  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, message: "Could not list files" });
  }
});

// Generate temporary download link
app.get("/api/download/:username", async (req, res) => {
  try {
    const username = req.params.username;
    const key = req.query.key;

    if (!validUsername(username) ||
        typeof key !== "string" ||
        !key.startsWith(`users/${username}/`) ||
        key.includes("..")) {
      return res.status(400).json({ success: false, message: "Invalid file request" });
    }

    const command = new GetObjectCommand({
      Bucket: BUCKET,
      Key: key
    });

    const url = await getSignedUrl(s3, command, {
      expiresIn: 300
    });

    res.json({
      success: true,
      downloadUrl: url,
      expiresIn: 300
    });

  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, message: "Download link generation failed" });
  }
});

app.listen(PORT, () => {
  console.log(`AWS S3 server running at http://localhost:${PORT}`);
});
