import { useCallback, useState, type ReactElement, type ReactNode } from 'react';
import { FlatList, Platform, RefreshControl, View, type FlatListProps, type StyleProp, type ViewStyle } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useTheme } from '@/theme';
import { ScreenBackground } from './fx/ScreenBackground';
import { Appear } from './motion/Appear';
import { Text } from './Text';

// Keep in step with Screen.tsx: on web, NativeTabs float at the top instead of the bottom.
const WEB_TAB_BAR_HEIGHT = 84;

/** FlatList props a caller may pass through (the scroller, padding and header/footer are owned here). */
type ListProps<T> = Omit<
  FlatListProps<T>,
  'ListHeaderComponent' | 'ListFooterComponent' | 'contentContainerStyle' | 'refreshControl' | 'onEndReached' | 'onRefresh' | 'refreshing'
>;

type Shared<T> = ListProps<T> & {
  /** content above the list items (rendered once, keeps focus/state across renders) */
  header?: ReactNode;
  /** content below the list items; pass null when there is nothing to show so no gap is added */
  footer?: ReactNode;
  /** pull to refresh; the spinner shows until the promise settles */
  onRefresh?: () => Promise<unknown>;
  /** called when the user scrolls near the bottom (infinite lists) */
  onEndReached?: () => void;
};

function useRefresh(onRefresh?: () => Promise<unknown>) {
  const [refreshing, setRefreshing] = useState(false);
  const refresh = useCallback(() => {
    if (!onRefresh) return;
    setRefreshing(true);
    onRefresh().finally(() => setRefreshing(false));
  }, [onRefresh]);
  return { refreshing, refresh: onRefresh ? refresh : undefined };
}

/** Header + footer wrappers that reproduce the parent ScrollView's `gap` around the (gapless) list cells. */
function Chrome({ children, gap, below, above }: { children: ReactNode; gap: number; below?: boolean; above?: boolean }) {
  return <View style={{ gap, marginBottom: below ? gap : 0, paddingTop: above ? gap : 0 }}>{children}</View>;
}

/**
 * Virtualized twin of `Screen` (tab screens): same background, top safe area, padding, title row,
 * pull-to-refresh and bottom clearance — but the content is a FlatList, so long/infinite lists stay cheap.
 * Items are separated by `itemGap` (defaults to the screen's section gap).
 */
export function ScreenList<T>({
  accent,
  title,
  subtitle,
  right,
  header,
  footer,
  onRefresh,
  onEndReached,
  itemGap,
  data,
  ...list
}: Shared<T> & {
  accent?: string;
  title?: string;
  subtitle?: string;
  right?: ReactNode;
  itemGap?: number;
}) {
  const { c, spacing } = useTheme();
  const gap = spacing[5];
  const { refreshing, refresh } = useRefresh(onRefresh);
  const hasItems = !!data && (data as ArrayLike<T>).length > 0;
  const sep = itemGap ?? gap;
  const Separator = useCallback(() => <View style={{ height: sep }} />, [sep]);
  return (
    <View style={{ flex: 1, backgroundColor: c.background }}>
      <ScreenBackground accent={accent} />
      <SafeAreaView style={{ flex: 1 }} edges={['top']}>
        <FlatList
          data={data}
          showsVerticalScrollIndicator={false}
          onEndReached={onEndReached}
          // start loading the next page well before the bottom so scrolling never stalls
          onEndReachedThreshold={1.5}
          refreshControl={refresh ? <RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={c.textDim} /> : undefined}
          ItemSeparatorComponent={sep ? Separator : undefined}
          contentContainerStyle={{
            padding: spacing[4],
            paddingTop: Platform.OS === 'web' ? WEB_TAB_BAR_HEIGHT : spacing[3],
            paddingBottom: spacing[16] * 2,
            width: '100%',
            maxWidth: 560,
            alignSelf: 'center',
          }}
          ListHeaderComponent={
            <Chrome gap={gap} below={hasItems}>
              {title ? (
                <Appear index={0} style={{ flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', gap: spacing[3] }}>
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text variant="title">{title}</Text>
                    {subtitle ? <Text variant="callout" dim>{subtitle}</Text> : null}
                  </View>
                  {right}
                </Appear>
              ) : null}
              {header}
            </Chrome>
          }
          ListFooterComponent={footer ? <Chrome gap={gap} above>{footer}</Chrome> : undefined}
          {...list}
        />
      </SafeAreaView>
    </View>
  );
}

/**
 * Virtualized twin of `Page` (pushed routes): same background, top+bottom safe area, fixed header, padding
 * and keyboard behaviour. Items sit flush by default (`itemGap` 0) so they can form one card — see `CardRow`.
 */
export function PageList<T>({
  accent,
  pageHeader,
  header,
  footer,
  onRefresh,
  onEndReached,
  itemGap = 0,
  data,
  ...list
}: Shared<T> & {
  accent?: string;
  /** fixed header above the scroller (e.g. <ScreenHeader/>), like Page's `header` */
  pageHeader?: ReactNode;
  itemGap?: number;
}) {
  const { c, spacing } = useTheme();
  const gap = spacing[4];
  const { refreshing, refresh } = useRefresh(onRefresh);
  const hasItems = !!data && (data as ArrayLike<T>).length > 0;
  const Separator = useCallback(() => <View style={{ height: itemGap }} />, [itemGap]);
  return (
    <View style={{ flex: 1, backgroundColor: c.background }}>
      <ScreenBackground accent={accent} />
      <SafeAreaView style={{ flex: 1 }} edges={['top', 'bottom']}>
        {pageHeader}
        <FlatList
          data={data}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          automaticallyAdjustKeyboardInsets
          keyboardDismissMode="interactive"
          onEndReached={onEndReached}
          onEndReachedThreshold={1.5}
          refreshControl={refresh ? <RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={c.textDim} /> : undefined}
          ItemSeparatorComponent={itemGap ? Separator : undefined}
          contentContainerStyle={{ padding: spacing[4], paddingBottom: spacing[8], width: '100%', maxWidth: 560, alignSelf: 'center' }}
          ListHeaderComponent={header ? <Chrome gap={gap} below={hasItems}>{header}</Chrome> : undefined}
          ListFooterComponent={footer ? <Chrome gap={gap} above>{footer}</Chrome> : undefined}
          {...list}
        />
      </SafeAreaView>
    </View>
  );
}

/**
 * One row of a `<Card padded={false}>` split across list cells: draws the card's surface, hairline border
 * and rounded corners for its slice (first row rounds the top, last row the bottom), so a virtualized list
 * looks exactly like the rows did inside a single Card.
 */
export function CardRow({ index, count, children, style }: { index: number; count: number; children: ReactNode; style?: StyleProp<ViewStyle> }): ReactElement {
  const { c, radius } = useTheme();
  const first = index === 0;
  const last = index === count - 1;
  return (
    <View
      style={[
        {
          backgroundColor: c.surface,
          borderColor: c.border,
          borderLeftWidth: 1,
          borderRightWidth: 1,
          borderTopWidth: first ? 1 : 0,
          borderBottomWidth: last ? 1 : 0,
          borderTopLeftRadius: first ? radius.lg : 0,
          borderTopRightRadius: first ? radius.lg : 0,
          borderBottomLeftRadius: last ? radius.lg : 0,
          borderBottomRightRadius: last ? radius.lg : 0,
          overflow: 'hidden',
        },
        style,
      ]}>
      {children}
    </View>
  );
}
