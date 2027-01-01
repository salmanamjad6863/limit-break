/**
 * Photo moderation with Claude vision. Runs after the request (posting stays instant): photos start
 * "pending" and are cleared, or held for a moderator, a few seconds later. The daily job re-runs anything
 * still pending (a restart or an API hiccup never leaves a photo stuck).
 */
import { randomUUID } from 'node:crypto';
import type { Prisma, PrismaClient } from '@lb/db';
import type { Deps } from '../../lib/types';
import type { ImageClassifier, ImageMediaType, ModerationVerdict } from './moderation';

export interface ReviewDeps {
  prisma: PrismaClient;
  storage?: Deps['storage'];
  imageClassifier?: ImageClassifier;
}

export const MEDIA_BUCKET = 'community-media';
const asType = (t: string): ImageMediaType => (t === 'image/png' || t === 'image/webp' ? t : 'image/jpeg');

/** Post payload flags for a post whose photos are being reviewed. */
export interface ImageReviewFlags {
  imageReview?: 'pending' | 'done' | 'flagged';
  /** the text already passed moderation: the post goes live as soon as the photos do */
  textAllowed?: boolean;
}

export const canReviewImages = (d: ReviewDeps) => !!(d.imageClassifier && d.storage?.read);

async function classify(d: ReviewDeps, key: string): Promise<ModerationVerdict> {
  const img = await d.storage!.read!(MEDIA_BUCKET, key);
  return d.imageClassifier!({ data: img.data, mediaType: asType(img.mediaType) });
}

/**
 * Every pending photo of a post: all allowed → photos and (if its text passed) the post go live;
 * clearly harmful ones are rejected; anything else waits in the moderation queue.
 */
export async function reviewPostImages(d: ReviewDeps, postId: string): Promise<'visible' | 'flagged' | 'skipped'> {
  if (!canReviewImages(d)) return 'skipped';
  const post = await d.prisma.post.findUnique({ where: { id: postId }, include: { media: true } });
  const flags = (post?.payload ?? {}) as ImageReviewFlags & Record<string, unknown>;
  if (!post || flags.imageReview !== 'pending') return 'skipped';
  const pending = post.media.filter((m) => m.status === 'pending');
  const verdicts = await Promise.all(pending.map(async (m) => ({ m, v: await classify(d, m.storageKey) })));
  const harmful = verdicts.filter((x) => !x.v.allow && x.v.severity === 'high');
  const allClear = verdicts.every((x) => x.v.allow);
  await d.prisma.$transaction(async (tx) => {
    for (const { m, v } of verdicts) {
      const status = v.allow ? 'visible' : v.severity === 'high' ? 'rejected' : 'pending';
      if (status !== 'pending') await tx.postMedia.update({ where: { id: m.id }, data: { status } });
    }
    const payload = { ...flags, imageReview: allClear ? 'done' : 'flagged' } as Prisma.InputJsonValue;
    await tx.post.update({
      where: { id: post.id },
      data: { payload, ...(allClear && flags.textAllowed && post.status === 'pending' ? { status: 'visible' } : {}) },
    });
    if (!allClear) {
      const worst = harmful[0]?.v ?? verdicts.find((x) => !x.v.allow)!.v;
      await tx.moderationAction.create({
        data: { id: randomUUID(), targetType: 'post', targetId: post.id, action: 'auto_hold', reason: `image: ${worst.categories.join(', ') || 'unclear'}`, actorId: null },
      }).catch(() => undefined);
    }
  });
  return allClear ? 'visible' : 'flagged';
}

/** A new profile photo: allowed → shown in the community; anything else is rejected and deleted. */
export async function reviewProfilePhoto(d: ReviewDeps, userId: string): Promise<'visible' | 'rejected' | 'skipped'> {
  if (!canReviewImages(d)) return 'skipped';
  const p = await d.prisma.publicProfile.findUnique({ where: { userId }, select: { photoKey: true, photoStatus: true } });
  if (!p?.photoKey || p.photoStatus !== 'pending') return 'skipped';
  const v = await classify(d, p.photoKey);
  if (v.allow) {
    await d.prisma.publicProfile.updateMany({ where: { userId, photoKey: p.photoKey }, data: { photoStatus: 'visible' } });
    return 'visible';
  }
  await d.prisma.publicProfile.updateMany({ where: { userId, photoKey: p.photoKey }, data: { photoStatus: 'rejected' } });
  await d.storage?.remove?.(MEDIA_BUCKET, p.photoKey).catch(() => undefined);
  return 'rejected';
}

/** Daily sweep: anything still pending after 10 minutes is reviewed again. */
export async function sweepPendingImages(d: ReviewDeps, now = new Date()): Promise<{ posts: number; photos: number }> {
  if (!canReviewImages(d)) return { posts: 0, photos: 0 };
  const before = new Date(now.getTime() - 10 * 60_000);
  const posts = await d.prisma.post.findMany({
    where: { status: 'pending', createdAt: { lt: before }, payload: { path: ['imageReview'], equals: 'pending' } },
    select: { id: true }, take: 200,
  });
  for (const p of posts) await reviewPostImages(d, p.id).catch(() => undefined);
  const photos = await d.prisma.publicProfile.findMany({ where: { photoStatus: 'pending', updatedAt: { lt: before } }, select: { userId: true }, take: 200 });
  for (const p of photos) await reviewProfilePhoto(d, p.userId).catch(() => undefined);
  return { posts: posts.length, photos: photos.length };
}
