import { useState, type ReactNode } from 'react';
import { RefreshControl, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useTheme } from '@/theme';
import { ScreenBackground } from './fx/ScreenBackground';

/** Full-screen page for pushed routes: background + safe area + optional header/footer. */
export function Page({
  header,
  footer,
  children,
  accent,
  scroll = true,
  onRefresh,
}: {
  header?: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
  accent?: string;
  scroll?: boolean;
  /** pull to refresh; the spinner shows until the promise settles */
  onRefresh?: () => Promise<unknown>;
}) {
  const { c, spacing } = useTheme();
  const [refreshing, setRefreshing] = useState(false);
  const refresh = onRefresh ? () => {
    setRefreshing(true);
    onRefresh().finally(() => setRefreshing(false));
  } : undefined;
  const body = { padding: spacing[4], gap: spacing[4], paddingBottom: spacing[8], width: '100%' as const, maxWidth: 560, alignSelf: 'center' as const };
  return (
    <View style={{ flex: 1, backgroundColor: c.background }}>
      <ScreenBackground accent={accent} />
      <SafeAreaView style={{ flex: 1 }} edges={['top', 'bottom']}>
        {header}
        {scroll ? (
          <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets keyboardDismissMode="interactive" contentContainerStyle={body}
            refreshControl={refresh ? <RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={c.textDim} /> : undefined}>
            {children}
          </ScrollView>
        ) : (
          <View style={[{ flex: 1 }, body]}>{children}</View>
        )}
        {footer ? <View style={{ paddingHorizontal: spacing[4], paddingVertical: spacing[3], gap: spacing[2], width: '100%', maxWidth: 560, alignSelf: 'center' }}>{footer}</View> : null}
      </SafeAreaView>
    </View>
  );
}
