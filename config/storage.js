const { S3Client } = require('@aws-sdk/client-s3');
require('dotenv').config();

const s3Client = new S3Client({
  endpoint: process.env.ABRAVAN_ENDPOINT,
  region: process.env.ABRAVAN_REGION || 'us-east-1',
  credentials: {
    accessKeyId: process.env.ABRAVAN_ACCESS_KEY_ID,
    secretAccessKey: process.env.ABRAVAN_SECRET_ACCESS_KEY,
  },
  forcePathStyle: process.env.ABRAVAN_FORCE_PATH_STYLE === 'true',
});

const bucketName = process.env.ABRAVAN_BUCKET_NAME;

module.exports = { s3Client, bucketName };