import type { PrismaClient } from '@lb/db';
import { describe, expect, it } from 'vitest';
import { reviewPostImages, reviewProfilePhoto, sweepPendingImages } from '../src/modules/community/imageReview';
import type { ImageClassifier } from '../src/modules/community/moderation';

const USER = '00000000-0000-4000-8000-000000000001';

function fake(opts: { media: { id: string; storageKey: string }[]; textAllowed?: boolean }) {
  const post: any = {
    id: 'p1', status: 'pending', createdAt: new Date(0), payload: { imageReview: 'pending', textAllowed: opts.textAllowed ?? true },
    media: opts.media.map((m) => ({ ...m, status: 'pending' })),
  };
  const profile: any = { userId: USER, photoKey: `avatars/${USER}/a.jpg`, photoStatus: 'pending', updatedAt: new Date(0) };
  const actions: any[] = [];
  const removed: string[] = [];
  const prisma: any = {
    post: {
      findUnique: async () => post,
      update: async ({ data }: any) => Object.assign(post, data),
      findMany: async () => (post.payload.imageReview === 'pending' ? [{ id: post.id }] : []),
    },
    postMedia: { update: async ({ where, data }: any) => Object.assign(post.media.find((m: any) => m.id === where.id), data) },
    moderationAction: { create: async ({ data }: any) => actions.push(data) },
    publicProfile: {
      findUnique: async () => profile,
      updateMany: async ({ data }: any) => (Object.assign(profile, data), { count: 1 }),
      findMany: async () => (profile.photoStatus === 'pending' ? [{ userId: USER }] : []),
    },
  };
  prisma.$transaction = async (fn: any) => fn(prisma);
  const storage = {
    signUpload: async () => '', signRead: async () => '',
    read: async (_b: string, key: string) => ({ data: Buffer.from(key).toString('base64'), mediaType: 'image/jpeg' }),
    remove: async (_b: string, key: string) => void removed.push(key),
  };
  return { prisma: prisma as PrismaClient, storage, post, profile, actions, removed };
}

/** A fake vision model: images whose key contains "bad" are harmful, "meh" borderline. */
const classifier: ImageClassifier = async ({ data }) => {
  const key = Buffer.from(data, 'base64').toString();
  if (key.includes('bad')) return { allow: false, categories: ['sexual'], severity: 'high', source: 'classifier' };
  if (key.includes('meh')) return { allow: false, categories: [], severity: 'low', source: 'classifier' };
  return { allow: true, categories: [], severity: 'none', source: 'classifier' };
};

describe('photo moderation', () => {
  it('clear photos go live with their post (when the text passed)', async () => {
    const f = fake({ media: [{ id: 'm1', storageKey: 'community/u/ok1.jpg' }, { id: 'm2', storageKey: 'community/u/ok2.jpg' }] });
    expect(await reviewPostImages({ prisma: f.prisma, storage: f.storage, imageClassifier: classifier }, 'p1')).toBe('visible');
    expect(f.post.media.map((m: any) => m.status)).toEqual(['visible', 'visible']);
    expect(f.post.status).toBe('visible');
    expect(f.post.payload.imageReview).toBe('done');
  });

  it('harmful photos are rejected, borderline ones wait; the post is held for a moderator', async () => {
    const f = fake({ media: [{ id: 'm1', storageKey: 'community/u/bad.jpg' }, { id: 'm2', storageKey: 'community/u/meh.jpg' }, { id: 'm3', storageKey: 'community/u/ok.jpg' }] });
    expect(await reviewPostImages({ prisma: f.prisma, storage: f.storage, imageClassifier: classifier }, 'p1')).toBe('flagged');
    expect(f.post.media.map((m: any) => m.status)).toEqual(['rejected', 'pending', 'visible']);
    expect(f.post.status).toBe('pending');
    expect(f.actions[0]).toMatchObject({ targetType: 'post', targetId: 'p1', action: 'auto_hold', reason: 'image: sexual' });
  });

  it('text that failed moderation keeps the post pending even if the photos pass', async () => {
    const f = fake({ media: [{ id: 'm1', storageKey: 'community/u/ok.jpg' }], textAllowed: false });
    await reviewPostImages({ prisma: f.prisma, storage: f.storage, imageClassifier: classifier }, 'p1');
    expect(f.post.status).toBe('pending');
  });

  it('profile photos: allowed → visible; otherwise rejected and deleted', async () => {
    const ok = fake({ media: [] });
    expect(await reviewProfilePhoto({ prisma: ok.prisma, storage: ok.storage, imageClassifier: classifier }, USER)).toBe('visible');
    expect(ok.profile.photoStatus).toBe('visible');
    const bad = fake({ media: [] });
    bad.profile.photoKey = `avatars/${USER}/bad.jpg`;
    expect(await reviewProfilePhoto({ prisma: bad.prisma, storage: bad.storage, imageClassifier: classifier }, USER)).toBe('rejected');
    expect(bad.removed).toEqual([`avatars/${USER}/bad.jpg`]);
  });

  it('the daily sweep re-checks anything left pending; without a classifier nothing runs', async () => {
    const f = fake({ media: [{ id: 'm1', storageKey: 'community/u/ok.jpg' }] });
    expect(await sweepPendingImages({ prisma: f.prisma, storage: f.storage }, new Date())).toEqual({ posts: 0, photos: 0 });
    expect(await sweepPendingImages({ prisma: f.prisma, storage: f.storage, imageClassifier: classifier }, new Date())).toEqual({ posts: 1, photos: 1 });
    expect(f.post.status).toBe('visible');
    expect(f.profile.photoStatus).toBe('visible');
  });
});
