import { activeSlots } from '@lb/contracts';
import { buildQuestFlow } from '@lb/engine';
import { Redirect, router, useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { FollowAlongPlayer, type FollowResult } from '@/features/follow';
import { useFirstGate } from '@/features/onboarding/firstGate';
import { useQuestActions, useQuests } from '@/features/quests';
import { useTheme } from '@/theme';

/** Follow-along for a quest (daily, penalty or side): runs the unfinished slots and writes progress back. */
export default function QuestFollowAlong() {
  const { id, first } = useLocalSearchParams<{ id: string; first?: string }>();
  const setFirstResult = useFirstGate((s) => s.setResult);
  const { c } = useTheme();
  const { data } = useQuests();
  const { progress } = useQuestActions();
  // the quest as it was when the player opened: a background refresh (or the 03:00 rollover) must not end the session
  const live = data && [data.daily, data.penalty, ...data.sides].find((q) => q?.id === id);
  const [opened, setOpened] = useState(live);
  if (!opened && live) setOpened(live);
  const quest = opened ?? live;
  const slots = quest ? activeSlots(quest) : [];

  // only the slots still open; remember each one's real index in the quest
  const { steps, indexOf } = useMemo(() => {
    const open = slots.map((s, i) => ({ s, i, left: s.target - (quest?.progress[String(i)] ?? 0) })).filter((x) => x.left > 0);
    const built = buildQuestFlow(open.map(({ s, left }) => ({ ...s, target: left })));
    return { steps: built, indexOf: open.map((x) => x.i) };
  }, [quest]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!data && !quest) return null;
  if (!quest || steps.length === 0) return <Redirect href="/quests" />;

  const save = (r: FollowResult) => {
    const patch: Record<string, number> = {};
    for (const [k, v] of Object.entries(r.slots)) {
      const real = indexOf[Number(k)]!;
      const slot = slots[real]!;
      const amount = slot.unit === 'min' ? Math.floor(v / 60) : v;
      if (amount > 0) patch[String(real)] = (quest.progress[String(real)] ?? 0) + amount;
    }
    if (first) {
      // the First Gate: show the win screen; mutateAsync resolves even after this screen is gone
      setFirstResult({ status: 'pending' });
      if (Object.keys(patch).length) {
        progress.mutateAsync({ quest, progress: patch, quiet: true })
          .then((r) => setFirstResult({
            status: 'done',
            completed: r.quest.status === 'COMPLETED',
            xp: r.rewards.reduce((n: number, x: { type?: string; amount?: number }) => n + (x.type === 'xp' ? x.amount ?? 0 : 0), 0),
          }))
          .catch(() => setFirstResult({ status: 'failed' }));
      } else setFirstResult({ status: 'done', completed: false, xp: 0 });
      router.replace('/first-win');
      return;
    }
    if (Object.keys(patch).length) progress.mutate({ quest, progress: patch });
    router.replace('/quests');
  };

  const title = quest.kind === 'PENALTY' ? 'Penalty Zone' : quest.kind === 'DAILY' ? (quest.progress.option === 1 ? 'Rest Ritual' : 'Daily Quest') : 'Side Quest';
  return (
    <FollowAlongPlayer
      title={title}
      intro="Follow along at your own pace. Reps count when you tap; holds count by the clock."
      steps={steps}
      accent={c.danger}
      doneLabel="Claim progress"
      onDone={save}
      onExit={save}
    />
  );
}
