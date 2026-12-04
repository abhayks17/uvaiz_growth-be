import { v2 as cloudinaryV2 } from 'cloudinary';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { Writable } from 'stream';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const UPLOADS_ROOT = path.resolve(__dirname, '../uploads');

const cloudName = (process.env.CLOUDINARY_CLOUD_NAME || '').trim();
const apiKey = (process.env.CLOUDINARY_API_KEY || '').trim();
const apiSecret = (process.env.CLOUDINARY_API_SECRET || '').trim();

export const isCloudinaryConfigured = Boolean(cloudName && apiKey && apiSecret);

if (isCloudinaryConfigured) {
  cloudinaryV2.config({
    cloud_name: cloudName,
    api_key: apiKey,
    api_secret: apiSecret,
  });
  console.log(`[Cloudinary] Active (cloud_name: ${cloudName})`);
} else {
  const missing = [
    !cloudName && 'CLOUDINARY_CLOUD_NAME',
    !apiKey && 'CLOUDINARY_API_KEY',
    !apiSecret && 'CLOUDINARY_API_SECRET',
  ].filter(Boolean);
  console.warn(`[Cloudinary] Not configured (missing: ${missing.join(', ')}). Falling back to local /uploads.`);
}

// Local disk fallback when Cloudinary credentials are not set in .env
const localFallbackCloudinary = {
  uploader: {
    upload_stream(options = {}, callback) {
      const folder = (options.folder || 'general').replace(/[^a-zA-Z0-9/_-]/g, '');
      const resourceType = options.resource_type || 'image';
      const ext = resourceType === 'video' ? '.mp4' : '.webp';
      const targetDir = path.join(UPLOADS_ROOT, folder);
      fs.mkdirSync(targetDir, { recursive: true });

      const filename = `${Date.now()}-${crypto.randomBytes(6).toString('hex')}${ext}`;
      const fullPath = path.join(targetDir, filename);
      const chunks = [];

      const writable = new Writable({
        write(chunk, _encoding, next) {
          chunks.push(chunk);
          next();
        },
        final(done) {
          try {
            fs.writeFileSync(fullPath, Buffer.concat(chunks));
            const publicUrl = `/uploads/${folder}/${filename}`;
            if (typeof callback === 'function') {
              callback(null, {
                secure_url: publicUrl,
                url: publicUrl,
                public_id: `${folder}/${filename}`,
              });
            }
            done();
          } catch (err) {
            if (typeof callback === 'function') callback(err);
            done(err);
          }
        },
      });

      return writable;
    },
  },
};

export const optimizeCloudinaryImageUrl = (url = '') => {
  if (!url || !url.includes('cloudinary.com') || !url.includes('/upload/')) {
    return url;
  }
  if (url.includes('/upload/f_auto') || url.includes('/upload/q_auto')) {
    return url;
  }
  return url.replace('/upload/', '/upload/f_auto,q_auto:eco,w_1280,c_limit/');
};

export const optimizeCloudinaryVideoUrl = (url = '') => {
  if (!url || !url.includes('cloudinary.com') || !url.includes('/upload/')) {
    return url;
  }
  if (url.includes('/upload/f_auto') || url.includes('/upload/q_auto')) {
    return url;
  }
  return url.replace('/upload/', '/upload/f_auto,q_auto:eco,vc_auto,w_720,c_limit/');
};

export const getCloudinaryVideoThumbnail = (url = '') => {
  if (!url || !url.includes('cloudinary.com') || !url.includes('/upload/')) {
    return '';
  }
  return url
    .replace('/upload/', '/upload/so_1,f_auto,q_auto:eco,w_640,c_limit/')
    .replace(/\.(mp4|mov|webm|mkv)(\?.*)?$/i, '.jpg');
};

export const getCompressedUploadOptions = (folder = 'pupa_media', resourceType = 'image') => {
  if (resourceType === 'video') {
    return {
      folder,
      resource_type: 'video',
      transformation: [
        {
          width: 720,
          crop: 'limit',
          quality: 'auto:eco',
          bit_rate: '800k',
          video_codec: 'auto',
          audio_codec: 'aac',
        },
      ],
    };
  }

  return {
    folder,
    resource_type: 'image',
    transformation: [
      {
        width: 1280,
        height: 1280,
        crop: 'limit',
        quality: 'auto:eco',
        fetch_format: 'webp',
      },
    ],
  };
};

const cloudinary = isCloudinaryConfigured ? cloudinaryV2 : localFallbackCloudinary;
export default cloudinary;
