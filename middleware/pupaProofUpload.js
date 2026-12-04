import multer from 'multer';
import { CloudinaryStorage } from 'multer-storage-cloudinary';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import cloudinary, { isCloudinaryConfigured } from '../config/cloudinary.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const LOCAL_PROOF_DIR = path.resolve(__dirname, '../uploads/pupa_daily_proofs');

const storage = isCloudinaryConfigured
  ? new CloudinaryStorage({
      cloudinary,
      params: async () => ({
        folder: 'pupa_daily_proofs',
        resource_type: 'image',
        allowed_formats: ['jpg', 'jpeg', 'png', 'webp'],
        transformation: [{ width: 1280, height: 1280, crop: 'limit', quality: 'auto:eco', fetch_format: 'webp' }],
      }),
    })
  : multer.diskStorage({
      destination: (_req, _file, cb) => {
        fs.mkdirSync(LOCAL_PROOF_DIR, { recursive: true });
        cb(null, LOCAL_PROOF_DIR);
      },
      filename: (_req, file, cb) => {
        const ext = path.extname(file.originalname || '').toLowerCase() || '.png';
        cb(null, `${Date.now()}-${crypto.randomBytes(6).toString('hex')}${ext}`);
      },
    });

const upload = multer({
  storage,
  limits: { fileSize: 5 * 1024 * 1024, files: 20 }, // 5MB each, max 20 files
  fileFilter: (_req, file, cb) => {
    if (!file.mimetype.startsWith('image/')) {
      return cb(new Error('Only image files are allowed'));
    }
    cb(null, true);
  },
});

/**
 * Accepts image files for each domain via fields:
 * personalImages, professionalImages, financialImages, habitTimeImages
 */
const proofFields = upload.fields([
  { name: 'personalImages', maxCount: 5 },
  { name: 'professionalImages', maxCount: 5 },
  { name: 'financialImages', maxCount: 5 },
  { name: 'habitTimeImages', maxCount: 5 },
]);

export const uploadPupaProofs = (req, res, next) => {
  proofFields(req, res, (err) => {
    if (err) {
      return res.status(400).json({ success: false, message: err.message || 'Image upload failed.' });
    }
    // Normalize local disk file paths to URL paths when Cloudinary is not configured
    if (!isCloudinaryConfigured && req.files) {
      Object.values(req.files).forEach((fileList) => {
        fileList.forEach((file) => {
          file.path = `/uploads/pupa_daily_proofs/${file.filename}`;
        });
      });
    }
    next();
  });
};

export default uploadPupaProofs;
