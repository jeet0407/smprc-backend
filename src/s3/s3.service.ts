import { Injectable, BadRequestException } from '@nestjs/common';
import {
  S3Client,
  PutObjectCommand,
  DeleteObjectCommand,
  GetObjectCommand,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { randomUUID } from 'crypto';
import sharp from 'sharp';
import { removeBackground } from '@imgly/background-removal-node';
import { Readable } from 'stream';

import {
  SIGNATURE_ALLOWED_TYPES,
  SIGNATURE_MAX_SIZE,
  SIGNATURE_MAX_WIDTH,
  SIGNATURE_MAX_HEIGHT,
  PDF_ALLOWED_TYPES,
  PDF_MAX_SIZE,
} from './file.constants';

import { validateFileSize, validateFileType } from './file.validator';

@Injectable()
export class S3Service {
  private bucket = process.env.AWS_BUCKET_NAME!;

  private s3 = new S3Client({
    region: process.env.AWS_REGION,
    credentials: {
      accessKeyId: process.env.AWS_ACCESS_KEY_ID!,
      secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY!,
    },
  });

  // ==============================
  // SIGNATURE UPLOAD (IMAGE)
  // ==============================
  async uploadSignature(file: Express.Multer.File): Promise<string> {
    if (!file) throw new BadRequestException('File required');

    // ------------------------------
    // Validate type + size
    // ------------------------------
    validateFileType(file.mimetype, SIGNATURE_ALLOWED_TYPES);
    validateFileSize(file.size, SIGNATURE_MAX_SIZE);

    // ------------------------------
    // STEP 1 — Remove background (AI)
    // ------------------------------
    let processedBuffer: Buffer;
    try {
      const blob = await removeBackground(file.buffer);
      // Convert Blob to Buffer for Sharp processing
      const arrayBuffer = await blob.arrayBuffer();
      processedBuffer = Buffer.from(arrayBuffer);
    } catch {
      // If background removal fails, continue with original image
      processedBuffer = file.buffer;
    }

    // ------------------------------
    // STEP 2 — Load image metadata
    // ------------------------------
    const image = sharp(processedBuffer);
    const metadata = await image.metadata();

    // ------------------------------
    // STEP — Validate extreme sizes only
    // ------------------------------
    const MAX_RAW_DIMENSION = 5000;

    if (
      metadata.width &&
      metadata.height &&
      (metadata.width > MAX_RAW_DIMENSION ||
        metadata.height > MAX_RAW_DIMENSION)
    ) {
      throw new BadRequestException(
        `Image too large to process. Max allowed: ${MAX_RAW_DIMENSION}px`,
      );
    }

    // ------------------------------
    // STEP — Resize properly
    // ------------------------------
    const resized = await image
      .trim()
      .resize({
        width: SIGNATURE_MAX_WIDTH,
        height: SIGNATURE_MAX_HEIGHT,
        fit: 'inside', // maintain ratio
        withoutEnlargement: true,
      })
      .png({
        compressionLevel: 9,
        quality: 90,
        palette: true,
      })
      .toBuffer();

    // ------------------------------
    // STEP 6 — Upload to S3
    // ------------------------------
    const key = `signatures/${randomUUID()}.png`;

    await this.s3.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: key,
        Body: resized,
        ContentType: 'image/png',
      }),
    );

    return key; // store S3 key in DB
  }

  // ==============================
  // PDF UPLOAD
  // ==============================
  async uploadDocument(file: Express.Multer.File): Promise<string> {
    validateFileType(file.mimetype, PDF_ALLOWED_TYPES);
    validateFileSize(file.size, PDF_MAX_SIZE);

    const key = `documents/${randomUUID()}.pdf`;

    await this.s3.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: key,
        Body: file.buffer,
        ContentType: 'application/pdf',
      }),
    );

    return key;
  }

  // ==============================
  // DELETE FILE
  // ==============================
  async deleteFile(key: string) {
    if (!key) return;

    await this.s3.send(
      new DeleteObjectCommand({
        Bucket: this.bucket,
        Key: key,
      }),
    );
  }

  // ==============================
  // GET SIGNED VIEW URL
  // ==============================
  async getSignedUrl(key: string) {
    const command = new GetObjectCommand({
      Bucket: this.bucket,
      Key: key,
    });

    return getSignedUrl(this.s3, command, {
      expiresIn: 60 * 5,
    });
  }

  // ==============================
  // GET FILE BUFFER (direct S3 download)
  // ==============================
  async getFileBuffer(key: string): Promise<Uint8Array> {
    const command = new GetObjectCommand({
      Bucket: this.bucket,
      Key: key,
    });

    try {
      const response = await this.s3.send(command);
      const body = response.Body;

      if (!body) {
        throw new BadRequestException('File body is empty');
      }

      // AWS SDK v3 Body implements transformToByteArray()
      const bytes = await body.transformToByteArray();
      return new Uint8Array(bytes);
    } catch (error: unknown) {
      const s3Error = error as { Code?: string; name?: string };
      if (s3Error.Code === 'NoSuchKey' || s3Error.name === 'NoSuchKey') {
        throw new BadRequestException('File not found in storage');
      }
      throw error;
    }
  }

  // ==============================
  // GET FILE STREAM
  // ==============================
  async getFileStream(key: string): Promise<Readable> {
    const command = new GetObjectCommand({
      Bucket: this.bucket,
      Key: key,
    });

    try {
      const response = await this.s3.send(command);

      // AWS SDK v3 returns Body as a web stream or readable stream
      const body = response.Body;

      if (!body) {
        throw new BadRequestException('File stream is empty');
      }

      // If it's already a Readable stream, return it
      if (body instanceof Readable) {
        return body;
      }

      // Convert web stream to Node.js Readable stream if needed
      return body as unknown as Readable;
    } catch (error: unknown) {
      if (
        error &&
        typeof error === 'object' &&
        'Code' in error &&
        error.Code === 'NoSuchKey'
      ) {
        throw new BadRequestException('File not found in storage');
      }
      throw error;
    }
  }
}
