import { Button } from './hud/Button';
import { Card } from './Card';
import { SkeletonCard, SkeletonList, SkeletonStack } from './Skeleton';
import { Text } from './Text';

/** What a screen shows while it has no data: placeholders, or a way to try again once loading failed. */
export function LoadState({ failed, onRetry, what, list = false }: {
  failed: boolean;
  onRetry: () => void;
  /** completes "Couldn't load …" */
  what: string;
  list?: boolean;
}) {
  if (!failed) return <SkeletonStack>{list ? <SkeletonList /> : <><SkeletonCard /><SkeletonCard /></>}</SkeletonStack>;
  return (
    <Card>
      <Text variant="headline">{`Couldn’t load ${what}`}</Text>
      <Text variant="callout" dim>Check your connection and try again.</Text>
      <Button variant="secondary" size="md" icon="refresh" label="Try again" onPress={onRetry} />
    </Card>
  );
}
