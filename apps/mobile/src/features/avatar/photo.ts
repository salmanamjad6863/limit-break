/**
 * The hunter's profile picture. A small square copy is kept on this phone (encrypted store) so it shows
 * instantly and offline; signed in with a community handle, it's also uploaded and shown to others once it
 * passes the photo check (moderation).
 */
import type { ProfilePhotoStatus, SignProfilePhotoResponse } from '@lb/contracts';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import * as ImagePicker from 'expo-image-picker';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { communityKeys, unwrapCommunity, useCommunityMe } from '@/features/community/api';
import { useSession } from '@/features/session/store';
import { api } from '@/lib/api';
import { takePhoto } from '@/lib/camera';
import { newId } from '@/lib/id';
import { ONLINE_ONLY } from '@/lib/query';
import { zustandStorage } from '@/lib/storage';

interface ProfilePhotoState {
  /** data URI (square JPEG) or null for the initial */
  photo: string | null;
  set: (photo: string | null) => void;
}

export const useProfilePhoto = create<ProfilePhotoState>()(
  persist((set) => ({ photo: null, set: (photo) => set({ photo }) }), {
    name: 'lb-profile-photo', storage: createJSONStorage(() => zustandStorage), partialize: (s) => ({ photo: s.photo }),
  }),
);

/** Pick and crop a square photo; returns its file uri (for upload) or null if cancelled. */
export async function pickProfilePhoto(from: 'library' | 'camera'): Promise<string | null> {
  const opts: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], allowsEditing: true, aspect: [1, 1], quality: 0.35, base64: true };
  const a = from === 'camera' ? await takePhoto(opts) : (await ImagePicker.launchImageLibraryAsync(opts)).assets?.[0];
  if (!a?.base64) return null;
  useProfilePhoto.getState().set(`data:${a.mimeType ?? 'image/jpeg'};base64,${a.base64}`);
  return a.uri;
}

/** Community side of the photo: status from the server, upload / remove when signed in with a handle. */
export function useCommunityPhoto() {
  const status = useSession((s) => s.status);
  const me = useCommunityMe();
  const qc = useQueryClient();
  const canShare = status === 'signedIn' && !!me.data?.handle;
  const upload = useMutation({
    ...ONLINE_ONLY,
    mutationFn: async (uri: string) => {
      const signed = await unwrapCommunity<SignProfilePhotoResponse>(await api.community['profile-photo'].sign.$post({ json: { id: newId() } }));
      const blob = await (await fetch(uri)).blob();
      if (blob.size > signed.maxBytes) throw new Error('Photo is too large.');
      const res = await fetch(signed.uploadUrl, { method: 'PUT', headers: { 'Content-Type': 'image/jpeg' }, body: blob });
      if (!res.ok) throw new Error('Photo upload failed. Try again.');
      return unwrapCommunity<ProfilePhotoStatus>(await api.community['profile-photo'].$put({ json: { storageKey: signed.storageKey } }));
    },
    onSettled: () => void qc.invalidateQueries({ queryKey: communityKeys.all }),
  });
  const remove = useMutation({
    ...ONLINE_ONLY,
    mutationFn: async () => unwrapCommunity<ProfilePhotoStatus>(await api.community['profile-photo'].$put({ json: { storageKey: null } })),
    onSettled: () => void qc.invalidateQueries({ queryKey: communityKeys.all }),
  });
  return { canShare, status: me.data?.photo?.status ?? 'none', url: me.data?.photo?.url ?? null, upload, remove };
}
