#!/usr/bin/env node
// engine/uploader.mjs — Direct local-file -> Cloudflare R2 public HTTPS URL uploader.
// Enables Threads Graph API IMAGE, VIDEO, and CAROUSEL_ALBUM publishing with zero
// third-party SaaS dependency (mirrors Buffer's uploads.buffer.com pattern on your own R2).
//
// Usage:
//   node engine/uploader.mjs <local-file> [--prefix threads/]
//
// Never prints tokens or secrets.

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const DEFAULT_BUCKET = 'threadsift-media';
const DEFAULT_PUBLIC_DOMAIN = '';

const MIME_MAP = Object.freeze({
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.mp4': 'video/mp4',
  '.mov': 'video/quicktime',
  '.txt': 'text/plain; charset=utf-8',
});

function loadCfEnv() {
  const out = {
    accountId: process.env.CLOUDFLARE_ACCOUNT_ID || '',
    apiToken: process.env.CLOUDFLARE_API_TOKEN || '',
    bucket: process.env.THREADSIFT_R2_BUCKET || DEFAULT_BUCKET,
    publicDomain: process.env.THREADSIFT_R2_PUBLIC_DOMAIN || DEFAULT_PUBLIC_DOMAIN,
  };
  if (out.accountId && out.apiToken) return out;

  const envPath = `${process.env.HOME}/.hermes/.env`;
  if (fs.existsSync(envPath)) {
    for (const line of fs.readFileSync(envPath, 'utf8').split('\n')) {
      const m = line.match(/^(CLOUDFLARE_ACCOUNT_ID|CLOUDFLARE_API_TOKEN|THREADSIFT_R2_BUCKET|THREADSIFT_R2_PUBLIC_DOMAIN)=(.*)$/);
      if (!m) continue;
      const val = m[2].trim().replace(/^(['"])(.*)\1$/, '$2');
      if (m[1] === 'CLOUDFLARE_ACCOUNT_ID' && !out.accountId) out.accountId = val;
      if (m[1] === 'CLOUDFLARE_API_TOKEN' && !out.apiToken) out.apiToken = val;
      if (m[1] === 'THREADSIFT_R2_BUCKET' && !process.env.THREADSIFT_R2_BUCKET) out.bucket = val;
      if (m[1] === 'THREADSIFT_R2_PUBLIC_DOMAIN' && !process.env.THREADSIFT_R2_PUBLIC_DOMAIN) out.publicDomain = val;
    }
  }
  return out;
}

export class R2MediaUploader {
  #accountId;
  #apiToken;
  #bucket;
  #publicDomain;

  constructor({ accountId, apiToken, bucket = DEFAULT_BUCKET, publicDomain = DEFAULT_PUBLIC_DOMAIN } = {}) {
    if (!accountId || !apiToken || !publicDomain) {
      throw new Error('R2MediaUploader requires accountId, apiToken, and publicDomain (THREADSIFT_R2_PUBLIC_DOMAIN)');
    }
    this.#accountId = accountId;
    this.#apiToken = apiToken;
    this.#bucket = bucket;
    this.#publicDomain = String(publicDomain).replace(/^https?:\/\//, '').replace(/\/+$/, '');
  }

  static fromEnv() {
    const cfg = loadCfEnv();
    return new R2MediaUploader(cfg);
  }

  #objectApiUrl(key) {
    return `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(this.#accountId)}/r2/buckets/${encodeURIComponent(this.#bucket)}/objects/${key.split('/').map(encodeURIComponent).join('/')}`;
  }

  publicUrlFor(key) {
    return `https://${this.#publicDomain}/${key.split('/').map(encodeURIComponent).join('/')}`;
  }

  async uploadFile(filePath, { prefix = 'threads/', key = null } = {}) {
    const abs = path.resolve(filePath);
    if (!fs.existsSync(abs)) throw new Error(`file not found: ${abs}`);
    const body = fs.readFileSync(abs);
    const ext = path.extname(abs).toLowerCase();
    const contentType = MIME_MAP[ext] || 'application/octet-stream';
    const digest = crypto.createHash('sha256').update(body).digest('hex').slice(0, 12);
    const objectKey = key || `${prefix.replace(/^\/+|\/+$/g, '')}/${Date.now()}-${digest}${ext}`;

    const r = await fetch(this.#objectApiUrl(objectKey), {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${this.#apiToken}`,
        'Content-Type': contentType,
      },
      body,
      signal: AbortSignal.timeout(60000),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.success) {
      throw new Error(`R2 upload failed (${r.status}): ${JSON.stringify(j.errors || j).slice(0, 160)}`);
    }

    return {
      ok: true,
      bucket: this.#bucket,
      key: objectKey,
      content_type: contentType,
      bytes: body.length,
      url: this.publicUrlFor(objectKey),
    };
  }

  async deleteObject(key) {
    const r = await fetch(this.#objectApiUrl(key), {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${this.#apiToken}` },
      signal: AbortSignal.timeout(15000),
    });
    const j = await r.json().catch(() => ({}));
    return { ok: r.ok && Boolean(j.success), key };
  }
}

async function main() {
  const args = process.argv.slice(2);
  const filePath = args.find((a) => !a.startsWith('--'));
  if (!filePath) {
    console.error('usage: node engine/uploader.mjs <local-file> [--prefix threads/]');
    process.exit(1);
  }
  const pIdx = args.indexOf('--prefix');
  const prefix = pIdx !== -1 ? args[pIdx + 1] : 'threads/';
  const uploader = R2MediaUploader.fromEnv();
  const res = await uploader.uploadFile(filePath, { prefix });
  console.log(JSON.stringify(res, null, 2));
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((e) => {
    console.error(e.message);
    process.exit(1);
  });
}
