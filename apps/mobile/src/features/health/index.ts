/**
 * Apple Health (iOS) / Health Connect (Android) bridge.
 * - reads the latest body weight (to keep nutrition targets current)
 * - writes finished workouts
 * Native modules only exist in an EAS / dev-client build: in Expo Go and on web every call falls back
 * quietly (`available` false, reads return null, writes do nothing). Nothing here ever throws to the caller.
 */
import { Platform } from 'react-native';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { zustandStorage } from '@/lib/storage';

export type HealthWeightSample = { kg: number; at: string; source: 'apple' | 'google' | 'manual' };
export type HealthWorkout = { startedAt: string; finishedAt: string; name: string; energyKcal?: number };

export interface HealthBridge {
  available: boolean;
  requestPermissions(): Promise<boolean>;
  readLatestWeight(): Promise<HealthWeightSample | null>;
  writeWorkout(i: HealthWorkout): Promise<void>;
}

type HK = typeof import('@kingstinct/react-native-healthkit');
type HC = typeof import('react-native-health-connect');

function load<T>(fn: () => T): T | null {
  try {
    return fn();
  } catch {
    return null; // Expo Go / web: the native module isn't linked
  }
}

// eslint-disable-next-line @typescript-eslint/no-require-imports -- lazy: the module is absent in Expo Go
const hk = Platform.OS === 'ios' ? load<HK>(() => require('@kingstinct/react-native-healthkit')) : null;
// eslint-disable-next-line @typescript-eslint/no-require-imports -- lazy: the module is absent in Expo Go
const hc = Platform.OS === 'android' ? load<HC>(() => require('react-native-health-connect')) : null;

const BODY_MASS = 'HKQuantityTypeIdentifierBodyMass' as const;
const WORKOUT = 'HKWorkoutTypeIdentifier' as const;
const ENERGY = 'HKQuantityTypeIdentifierActiveEnergyBurned' as const;
const HK_STRENGTH = 50; // WorkoutActivityType.traditionalStrengthTraining
const HC_STRENGTH = 70; // ExerciseType.STRENGTH_TRAINING

const apple: HealthBridge | null = hk && load(() => hk.isHealthDataAvailable())
  ? {
    available: true,
    async requestPermissions() {
      try {
        return await hk.requestAuthorization({ toRead: [BODY_MASS], toShare: [WORKOUT, ENERGY] });
      } catch {
        return false;
      }
    },
    async readLatestWeight() {
      try {
        const s = await hk.getMostRecentQuantitySample(BODY_MASS, 'kg');
        return s ? { kg: Math.round(s.quantity * 10) / 10, at: new Date(s.endDate).toISOString(), source: 'apple' } : null;
      } catch {
        return null;
      }
    },
    async writeWorkout(w) {
      try {
        await hk.saveWorkoutSample(HK_STRENGTH, [], new Date(w.startedAt), new Date(w.finishedAt),
          w.energyKcal ? { energyBurned: w.energyKcal } : undefined, { HKWorkoutBrandName: 'LIMITBREAK' });
      } catch {
        /* permission denied or HealthKit busy: the workout is still in the app */
      }
    },
  }
  : null;

let hcReady: Promise<boolean> | null = null;
const hcInit = () => (hcReady ??= hc!.getSdkStatus().then((s) => s === hc!.SdkAvailabilityStatus.SDK_AVAILABLE && hc!.initialize()).catch(() => false));

const google: HealthBridge | null = hc
  ? {
    available: true,
    async requestPermissions() {
      try {
        if (!(await hcInit())) return false;
        const granted = await hc.requestPermission([
          { accessType: 'read', recordType: 'Weight' },
          { accessType: 'write', recordType: 'ExerciseSession' },
        ]);
        return granted.length > 0;
      } catch {
        return false;
      }
    },
    async readLatestWeight() {
      try {
        if (!(await hcInit())) return null;
        const now = new Date();
        const from = new Date(now.getTime() - 90 * 86_400_000);
        const res = await hc.readRecords('Weight', {
          timeRangeFilter: { operator: 'between', startTime: from.toISOString(), endTime: now.toISOString() },
          ascendingOrder: false, pageSize: 1,
        });
        const r = res.records[0];
        return r ? { kg: Math.round(r.weight.inKilograms * 10) / 10, at: r.time, source: 'google' } : null;
      } catch {
        return null;
      }
    },
    async writeWorkout(w) {
      try {
        if (!(await hcInit())) return;
        await hc.insertRecords([{ recordType: 'ExerciseSession', exerciseType: HC_STRENGTH, title: w.name, startTime: w.startedAt, endTime: w.finishedAt }]);
      } catch {
        /* not granted: nothing to do */
      }
    },
  }
  : null;

const off: HealthBridge = {
  available: false,
  requestPermissions: async () => false,
  readLatestWeight: async () => null,
  writeWorkout: async () => undefined,
};

export const health: HealthBridge = apple ?? google ?? off;
export const healthName = Platform.OS === 'ios' ? 'Apple Health' : 'Health Connect';

/** The user's choice (off by default; turning it on asks the OS for permission). */
export const useHealthSync = create<{ enabled: boolean; set: (on: boolean) => void }>()(
  persist((set) => ({ enabled: false, set: (enabled) => set({ enabled }) }), {
    name: 'lb-health-sync',
    storage: createJSONStorage(() => zustandStorage),
  }),
);

/** Turn sync on (asks for permission) or off. Returns whether it ended up on. */
export async function setHealthSync(on: boolean): Promise<boolean> {
  if (!on || !health.available) {
    useHealthSync.getState().set(false);
    return false;
  }
  const ok = await health.requestPermissions();
  useHealthSync.getState().set(ok);
  return ok;
}

/** Called after a workout is saved: writes it to Apple Health / Health Connect when sync is on. */
export function syncWorkoutToHealth(w: HealthWorkout) {
  if (useHealthSync.getState().enabled && health.available) void health.writeWorkout(w);
}

/** Latest weight from the phone's health store when sync is on (null otherwise). */
export async function latestHealthWeight(): Promise<HealthWeightSample | null> {
  return useHealthSync.getState().enabled ? health.readLatestWeight() : null;
}

export function healthStatusLabel() {
  if (Platform.OS === 'web') return 'Health sync is for phones.';
  if (!health.available) return `${healthName} sync needs the installed app (not available in this preview build).`;
  return useHealthSync.getState().enabled
    ? `Synced with ${healthName}: workouts are saved there and your latest weight is read.`
    : `Connect ${healthName} to save workouts there and read your weight.`;
}
