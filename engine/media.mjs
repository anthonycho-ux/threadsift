// engine/media.mjs — Threads Graph API media container builder & publisher
// supporting TEXT, IMAGE, VIDEO, CAROUSEL_ALBUM (2-20 items), and reply_to_id
// self-replies. Mirrors Buffer's 2-step pattern: upload to public HTTPS host
// (e.g. Cloudflare R2) first, then create/poll/publish Threads containers.
//
// Safety: dry-run by default; never prints tokens; requires explicit
// { dryRun: false } (and caller confirmation per aside-social-gate) to publish.

const BASE = 'https://graph.threads.net/v1.0';
const MAX_TEXT_CHARS = 500;
const MIN_CAROUSEL_ITEMS = 2;
const MAX_CAROUSEL_ITEMS = 20;

function redact(msg) {
  return String(msg || '')
    .replace(/access_token=[^&\s"']+/gi, 'access_token=[REDACTED]')
    .replace(/Bearer\s+[^\s"']+/gi, 'Bearer [REDACTED]');
}

function assertHttpsUrl(raw, label) {
  let u;
  try {
    u = new URL(String(raw || ''));
  } catch {
    throw new Error(`${label} must be a valid public HTTPS URL`);
  }
  if (u.protocol !== 'https:') {
    throw new Error(`${label} must use https:// (got ${u.protocol})`);
  }
  if (/^(localhost|127\.0\.0\.1|0\.0\.0\.0)$/i.test(u.hostname)) {
    throw new Error(`${label} must be publicly reachable (cannot be ${u.hostname})`);
  }
  return u.toString();
}

export class ThreadsMediaPublisher {
  #userId;
  #token;
  #pollIntervalMs;
  #maxPolls;

  constructor({ userId = '', token = '', pollIntervalMs = 3000, maxPolls = 30 } = {}) {
    this.#userId = String(userId || '').trim();
    this.#token = String(token || '').trim();
    this.#pollIntervalMs = pollIntervalMs;
    this.#maxPolls = maxPolls;
  }

  /**
   * Builds and validates the exact sequence of Threads API container payloads
   * without touching the network.
   */
  buildPlan({
    text = '',
    imageUrl = null,
    videoUrl = null,
    carouselItems = [],
    replyToId = null,
  } = {}) {
    const cleanText = String(text || '').trim();
    if (cleanText.length > MAX_TEXT_CHARS) {
      throw new Error(`text is ${cleanText.length} chars; Threads API limit is ${MAX_TEXT_CHARS}`);
    }

    const modes = [
      Boolean(imageUrl),
      Boolean(videoUrl),
      carouselItems.length > 0,
    ].filter(Boolean).length;
    if (modes > 1) {
      throw new Error('specify only one of imageUrl, videoUrl, or carouselItems');
    }

    const userSeg = encodeURIComponent(this.#userId || 'USER_ID');
    const createPath = `/${userSeg}/threads`;
    const publishPath = `/${userSeg}/threads_publish`;
    const replyParam = replyToId ? { reply_to_id: String(replyToId) } : {};

    if (carouselItems.length > 0) {
      if (carouselItems.length < MIN_CAROUSEL_ITEMS || carouselItems.length > MAX_CAROUSEL_ITEMS) {
        throw new Error(`carouselItems must contain ${MIN_CAROUSEL_ITEMS} to ${MAX_CAROUSEL_ITEMS} items`);
      }
      const children = carouselItems.map((item, idx) => {
        const type = String(item.type || 'IMAGE').toUpperCase();
        if (type !== 'IMAGE' && type !== 'VIDEO') {
          throw new Error(`carousel item #${idx + 1} type must be IMAGE or VIDEO`);
        }
        const safeUrl = assertHttpsUrl(item.url, `carousel item #${idx + 1}`);
        return {
          path: createPath,
          fields: {
            media_type: type,
            is_carousel_item: 'true',
            ...(type === 'VIDEO' ? { video_url: safeUrl } : { image_url: safeUrl }),
          },
        };
      });
      return {
        media_type: 'CAROUSEL',
        chars: cleanText.length,
        children,
        parent: {
          path: createPath,
          fields: {
            media_type: 'CAROUSEL',
            ...(cleanText ? { text: cleanText } : {}),
            ...replyParam,
          },
        },
        publish_path: publishPath,
      };
    }

    if (imageUrl) {
      const safeUrl = assertHttpsUrl(imageUrl, 'imageUrl');
      return {
        media_type: 'IMAGE',
        chars: cleanText.length,
        children: [],
        parent: {
          path: createPath,
          fields: {
            media_type: 'IMAGE',
            image_url: safeUrl,
            ...(cleanText ? { text: cleanText } : {}),
            ...replyParam,
          },
        },
        publish_path: publishPath,
      };
    }

    if (videoUrl) {
      const safeUrl = assertHttpsUrl(videoUrl, 'videoUrl');
      return {
        media_type: 'VIDEO',
        chars: cleanText.length,
        children: [],
        parent: {
          path: createPath,
          fields: {
            media_type: 'VIDEO',
            video_url: safeUrl,
            ...(cleanText ? { text: cleanText } : {}),
            ...replyParam,
          },
        },
        publish_path: publishPath,
      };
    }

    if (!cleanText) {
      throw new Error('TEXT post requires non-empty text');
    }
    return {
      media_type: 'TEXT',
      chars: cleanText.length,
      children: [],
      parent: {
        path: createPath,
        fields: {
          media_type: 'TEXT',
          text: cleanText,
          ...replyParam,
        },
      },
      publish_path: publishPath,
    };
  }

  async #postForm(apiPath, fields) {
    const r = await fetch(`${BASE}${apiPath}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${this.#token}` },
      body: new URLSearchParams(fields),
      signal: AbortSignal.timeout(20000),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.id) {
      throw new Error(`${apiPath} failed ${r.status}: ${redact(j.error?.message || j).slice(0, 180)}`);
    }
    return j.id;
  }

  async #waitForContainer(containerId) {
    for (let i = 0; i < this.#maxPolls; i++) {
      const r = await fetch(`${BASE}/${encodeURIComponent(containerId)}?fields=status`, {
        headers: { Authorization: `Bearer ${this.#token}` },
        signal: AbortSignal.timeout(15000),
      });
      const j = await r.json().catch(() => ({}));
      if (j.status === 'FINISHED') return;
      if (j.status === 'ERROR' || j.status === 'EXPIRED') {
        throw new Error(`container ${containerId} ended with ${j.status}`);
      }
      await new Promise((resolve) => setTimeout(resolve, this.#pollIntervalMs));
    }
    throw new Error(`container ${containerId} timed out waiting for FINISHED`);
  }

  async publish(spec, { dryRun = true } = {}) {
    const plan = this.buildPlan(spec);
    if (dryRun) {
      return { dry_run: true, ...plan };
    }
    if (!this.#userId || !this.#token) {
      throw new Error('live publish requires userId and token');
    }

    const childIds = [];
    for (const child of plan.children) {
      const cid = await this.#postForm(child.path, child.fields);
      await this.#waitForContainer(cid);
      childIds.push(cid);
    }

    const parentFields = { ...plan.parent.fields };
    if (childIds.length > 0) parentFields.children = childIds.join(',');
    const creationId = await this.#postForm(plan.parent.path, parentFields);
    await this.#waitForContainer(creationId);
    const id = await this.#postForm(plan.publish_path, { creation_id: creationId });

    return {
      published: true,
      id,
      creation_id: creationId,
      child_ids: childIds,
      media_type: plan.media_type,
    };
  }
}
