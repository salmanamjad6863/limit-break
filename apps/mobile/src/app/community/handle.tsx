import { Handle } from '@lb/contracts';
import { router } from 'expo-router';
import { useState } from 'react';
import { Switch, View } from 'react-native';
import { useCommunityMe, useUpdateCommunityProfile } from '@/features/community/api';
import type { CommunityMeResponse, UpdateCommunityProfileInput } from '@lb/contracts';
import { errorText, loadFailed } from '@/lib/query';
import { useTheme } from '@/theme';
import { Button, LoadState, Page, ScreenHeader, Text } from '@/ui';
import { TextField } from '@/ui/form';

/** Pick (or change) the public handle, bio and profile visibility. Never the real name. */
export default function HandleScreen() {
  const me = useCommunityMe();
  // the form starts from the saved profile: without it, saving would wipe the bio and open a private profile
  if (!me.data) return (
    <Page header={<ScreenHeader title="Community profile" icon="close" />}>
      <LoadState failed={loadFailed(me)} onRetry={() => void me.refetch()} what="your community profile" />
    </Page>
  );
  return <HandleForm me={me.data} />;
}

function HandleForm({ me }: { me: CommunityMeResponse }) {
  const { c, spacing } = useTheme();
  const save = useUpdateCommunityProfile();
  const [handle, setHandle] = useState(me.handle ?? '');
  const [bio, setBio] = useState(me.bio ?? '');
  const [isPublic, setPublic] = useState(me.isPublic);
  const parsed = Handle.safeParse(handle);
  const first = !me.handle;
  const submit = () => {
    if (!parsed.success) return;
    // only what changed: an older copy of the profile must not overwrite newer values
    const changes: UpdateCommunityProfileInput = {
      ...(parsed.data !== me.handle ? { handle: parsed.data } : {}),
      ...((bio.trim() || null) !== (me.bio ?? null) ? { bio: bio.trim() || null } : {}),
      ...(first || isPublic !== me.isPublic ? { isPublic } : {}),
    };
    if (!Object.keys(changes).length) return router.back();
    save.mutate(changes, { onSuccess: () => router.back() });
  };

  return (
    <Page header={<ScreenHeader title={first ? 'Join the community' : 'Community profile'} icon="close" />}>
      <Text dim>Other hunters see your handle, hero, class, rank and Power Level. Never your real name, weight, food or location.</Text>
      <TextField label="Handle" value={handle} onChangeText={(v) => setHandle(v.replace(/\s/g, '').toLowerCase())} placeholder="kaze.runs"
        autoCapitalize="none" autoCorrect={false} maxLength={20} />
      <Text variant="caption" color={handle && !parsed.success ? c.danger : c.textMuted}>
        {handle && !parsed.success ? parsed.error.issues[0]?.message : '3–20 letters, numbers, "_" or "."'}
      </Text>
      <TextField label="Bio (optional)" value={bio} onChangeText={setBio} placeholder="Training for my first 10K" maxLength={160} multiline />
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing[3] }}>
        <View style={{ flex: 1 }}>
          <Text variant="callout">Public profile</Text>
          <Text variant="caption" muted>Off: only followers see your posts, and you don’t appear on the boards.</Text>
        </View>
        <Switch value={isPublic && !me.isMinor} onValueChange={setPublic} disabled={me.isMinor} />
      </View>
      {me.isMinor ? <Text variant="caption" muted>Profiles of hunters under 18 are always private.</Text> : null}
      {save.isError ? <Text variant="caption" color={c.danger}>{errorText(save.error)}</Text> : null}
      <Button label={first ? 'Join' : 'Save'} loading={save.isPending} disabled={!parsed.success} onPress={submit} />
    </Page>
  );
}
