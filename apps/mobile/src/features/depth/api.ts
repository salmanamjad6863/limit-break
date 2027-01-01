/** Sprint 11 depth APIs: measurements, private photos, meal templates, weekly debrief. */
import type {
  ApplyMealTemplateResponse, AwakeningPairDto, CreateProgressPhotoInput, MeasurementInput, MeasurementsResponse,
  MealTemplateDto, ProgressPhotoDto, ProgressPhotosResponse, SignProgressPhotoResponse, UpsertMealTemplateInput, WeeklyDebriefDto,
} from '@lb/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useSession } from '@/features/session';
import { unwrapCommunity } from '@/features/community/api';
import { Alert } from 'react-native';
import { api } from '@/lib/api';
import { newId } from '@/lib/id';
import { ONLINE_ONLY, retryUpTo } from '@/lib/query';

export const depthKeys = {
  all: ['depth'] as const,
  measurements: ['depth', 'measurements'] as const,
  photos: ['depth', 'photos'] as const,
  awakening: ['depth', 'awakening'] as const,
  templates: ['depth', 'meal-templates'] as const,
  debrief: ['depth', 'debrief'] as const,
};

const useOn = () => useSession((s) => s.status === 'signedIn');

export function useMeasurements() {
  const on = useOn();
  return useQuery({
    queryKey: depthKeys.measurements, enabled: on, staleTime: 60_000,
    queryFn: async () => unwrapCommunity<MeasurementsResponse>(await api.depth.measurements.$get()),
  });
}

export function useUpsertMeasurement() {
  const qc = useQueryClient();
  return useMutation({
    ...ONLINE_ONLY,
    mutationFn: async (input: Omit<MeasurementInput, 'id'> & { id?: string }) =>
      unwrapCommunity(await api.depth.measurements.$post({ json: { id: input.id ?? newId(), ...input } })),
    onSuccess: () => void qc.invalidateQueries({ queryKey: depthKeys.measurements }),
  });
}

export function useProgressPhotos() {
  const on = useOn();
  return useQuery({
    queryKey: depthKeys.photos, enabled: on, staleTime: 30_000,
    queryFn: async () => unwrapCommunity<ProgressPhotosResponse>(await api.depth.photos.$get({ query: {} })),
  });
}

export function useAwakeningPair() {
  const on = useOn();
  return useQuery({
    queryKey: depthKeys.awakening, enabled: on, staleTime: 30_000,
    queryFn: async () => unwrapCommunity<AwakeningPairDto>(await api.depth.photos.awakening.$get()),
  });
}

export function useCreateProgressPhoto() {
  const qc = useQueryClient();
  return useMutation({
    ...ONLINE_ONLY,
    mutationFn: async (input: Omit<CreateProgressPhotoInput, 'id' | 'storageKey'> & { uri: string }) => {
      const id = newId();
      const signed = await unwrapCommunity<SignProgressPhotoResponse>(await api.depth.photos.sign.$post({ json: { id } }));
      const blob = await (await fetch(input.uri)).blob();
      if (blob.size > signed.maxBytes) throw new Error('Photo is too large (max 8 MB).');
      const up = await fetch(signed.uploadUrl, { method: 'PUT', headers: { 'Content-Type': 'image/jpeg' }, body: blob });
      if (!up.ok) throw new Error('Upload failed. Try again.');
      const json: CreateProgressPhotoInput = {
        id, localDate: input.localDate, kind: input.kind, storageKey: signed.storageKey,
        width: input.width, height: input.height, note: input.note ?? null, takenAt: input.takenAt,
      };
      return unwrapCommunity<ProgressPhotoDto>(await api.depth.photos.$post({ json }));
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: depthKeys.photos });
      void qc.invalidateQueries({ queryKey: depthKeys.awakening });
    },
  });
}

export function useDeleteProgressPhoto() {
  const qc = useQueryClient();
  return useMutation({
    ...ONLINE_ONLY,
    mutationFn: async (id: string) => unwrapCommunity(await api.depth.photos[':id'].$delete({ param: { id } })),
    // the photo disappears on tap (grid and Awakening pair); a failure brings it back
    onMutate: async (id: string) => {
      await qc.cancelQueries({ queryKey: depthKeys.photos });
      await qc.cancelQueries({ queryKey: depthKeys.awakening });
      const photos = qc.getQueryData<ProgressPhotosResponse>(depthKeys.photos);
      const pair = qc.getQueryData<AwakeningPairDto>(depthKeys.awakening);
      if (photos) qc.setQueryData<ProgressPhotosResponse>(depthKeys.photos, { ...photos, photos: photos.photos.filter((p) => p.id !== id) });
      if (pair && (pair.before?.id === id || pair.after?.id === id)) {
        qc.setQueryData<AwakeningPairDto>(depthKeys.awakening, {
          before: pair.before?.id === id ? null : pair.before, after: pair.after?.id === id ? null : pair.after, source: 'incomplete',
        });
      }
      return () => {
        qc.setQueryData(depthKeys.photos, photos);
        qc.setQueryData(depthKeys.awakening, pair);
      };
    },
    onError: (_e, _v, undo) => {
      undo?.();
      Alert.alert('Photo not deleted', 'Check your connection and try again.');
    },
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: depthKeys.photos });
      void qc.invalidateQueries({ queryKey: depthKeys.awakening });
    },
  });
}

export function useMealTemplates() {
  const on = useOn();
  return useQuery({
    queryKey: depthKeys.templates, enabled: on, staleTime: 60_000,
    queryFn: async () => unwrapCommunity<{ templates: MealTemplateDto[] }>(await api.depth['meal-templates'].$get()),
  });
}

export function useUpsertMealTemplate() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: UpsertMealTemplateInput) =>
      unwrapCommunity<MealTemplateDto>(await api.depth['meal-templates'].$put({ json: input })),
    onSuccess: () => void qc.invalidateQueries({ queryKey: depthKeys.templates }),
  });
}

export function useDeleteMealTemplate() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => unwrapCommunity(await api.depth['meal-templates'][':id'].$delete({ param: { id } })),
    onMutate: async (id: string) => {
      await qc.cancelQueries({ queryKey: depthKeys.templates });
      const prev = qc.getQueryData<{ templates: MealTemplateDto[] }>(depthKeys.templates);
      if (prev) qc.setQueryData<{ templates: MealTemplateDto[] }>(depthKeys.templates, { ...prev, templates: prev.templates.filter((t) => t.id !== id) });
      return () => qc.setQueryData(depthKeys.templates, prev);
    },
    onError: (_e, _v, undo) => undo?.(),
    onSettled: () => void qc.invalidateQueries({ queryKey: depthKeys.templates }),
  });
}

export function useApplyMealTemplate() {
  const qc = useQueryClient();
  return useMutation({
    // the caller stamps applyId once per tap; retries reuse it so the server adds nothing twice
    retry: retryUpTo(2),
    mutationFn: async (i: { id: string; toDate: string; applyId: string }) =>
      unwrapCommunity<ApplyMealTemplateResponse>(await api.depth['meal-templates'][':id'].apply.$post({
        param: { id: i.id },
        json: { toDate: i.toDate, applyId: i.applyId },
      })),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['nutrition'] }),
  });
}

export function useWeeklyDebrief(enabled = true) {
  const on = useOn();
  return useQuery({
    queryKey: depthKeys.debrief, enabled: on && enabled, staleTime: 5 * 60_000,
    queryFn: async () => unwrapCommunity<WeeklyDebriefDto>(await api.depth.debrief.$get({ query: {} })),
  });
}

export function useGenerateDebrief() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async () => unwrapCommunity<WeeklyDebriefDto>(await api.depth.debrief.generate.$post({ json: {} })),
    onSuccess: (d) => {
      qc.setQueryData(depthKeys.debrief, d);
      void qc.invalidateQueries({ queryKey: depthKeys.debrief });
    },
  });
}
