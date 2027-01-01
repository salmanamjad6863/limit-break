/**
 * Animated rank emblem. Every rank adds a layer of motion, so the art itself shows how far a hunter has come:
 *
 *   E  breathing hexagon
 *   D  + a dashed seal ring turning slowly
 *   C  + a counter-turning ring of ticks
 *   B  + three shards orbiting the seal
 *   A  + rotating light rays and six shards
 *   S  + a golden crown, a flowing energy ring and a pulsing halo
 *
 * Driven by Skia's frame clock on the UI thread (no React re-renders). Honours Reduce Motion and
 * `animated={false}` (lists, thumbnails) by drawing a still frame.
 */
import { rankColor } from '@lb/tokens';
import {
  BlurMask, Canvas, Circle, DashPathEffect, Group, LinearGradient, Path, RadialGradient, Skia, SweepGradient, useClock, vec,
} from '@shopify/react-native-skia';
import { useMemo } from 'react';
import { View } from 'react-native';
import { useDerivedValue, useReducedMotion } from 'react-native-reanimated';
import { Text } from '../Text';

type Rank = keyof typeof rankColor;
const ORDER: Rank[] = ['E', 'D', 'C', 'B', 'A', 'S'];
const TAU = Math.PI * 2;

function polygon(cx: number, cy: number, r: number, sides: number, rot = -Math.PI / 2) {
  const p = Skia.PathBuilder.Make();
  for (let i = 0; i < sides; i++) {
    const a = rot + (i * TAU) / sides;
    if (i === 0) p.moveTo(cx + r * Math.cos(a), cy + r * Math.sin(a));
    else p.lineTo(cx + r * Math.cos(a), cy + r * Math.sin(a));
  }
  p.close();
  return p.detach();
}

export function RankEmblem({ rank, size = 120, animated = true }: { rank: Rank; size?: number; animated?: boolean }) {
  const tier = ORDER.indexOf(rank);
  const color = rankColor[rank];
  const reduce = useReducedMotion();
  const still = reduce || !animated;
  const clock = useClock();
  const c = size / 2;
  const hexR = size * 0.27;

  const geo = useMemo(() => {
    const hex = polygon(c, c, hexR, 6);
    const inner = polygon(c, c, hexR * 0.78, 6);
    const seal = Skia.PathBuilder.Make();
    seal.addCircle(c, c, size * 0.38);
    const ticks = Skia.PathBuilder.Make();
    for (let i = 0; i < 24; i++) {
      const a = (i * TAU) / 24;
      const r1 = size * 0.325;
      const r2 = size * (i % 2 ? 0.34 : 0.35);
      ticks.moveTo(c + r1 * Math.cos(a), c + r1 * Math.sin(a));
      ticks.lineTo(c + r2 * Math.cos(a), c + r2 * Math.sin(a));
    }
    const rays = Skia.PathBuilder.Make();
    for (let i = 0; i < 8; i++) {
      const a = (i * TAU) / 8;
      const w = 0.12;
      rays.moveTo(c, c);
      rays.lineTo(c + size * 0.5 * Math.cos(a - w), c + size * 0.5 * Math.sin(a - w));
      rays.lineTo(c + size * 0.5 * Math.cos(a + w), c + size * 0.5 * Math.sin(a + w));
      rays.close();
    }
    // five-point crown sitting on the hexagon's top edge
    const crown = Skia.PathBuilder.Make();
    const top = c - hexR * 0.9;
    const w = hexR * 0.95;
    const h = size * 0.13;
    crown.moveTo(c - w, top);
    crown.lineTo(c - w * 1.05, top - h * 0.75);
    crown.lineTo(c - w * 0.5, top - h * 0.35);
    crown.lineTo(c - w * 0.25, top - h);
    crown.lineTo(c, top - h * 0.4);
    crown.lineTo(c + w * 0.25, top - h);
    crown.lineTo(c + w * 0.5, top - h * 0.35);
    crown.lineTo(c + w * 1.05, top - h * 0.75);
    crown.lineTo(c + w, top);
    crown.close();
    return { hex, inner, seal: seal.detach(), ticks: ticks.detach(), rays: rays.detach(), crown: crown.detach() };
  }, [c, hexR, size]);

  // seconds since mount; frozen at a pleasant pose when still
  const t = useDerivedValue(() => (still ? 1.3 : clock.get() / 1000));
  const breathe = useDerivedValue(() => 0.45 + 0.3 * Math.sin(t.get() * 2));
  const spinSlow = useDerivedValue(() => [{ rotate: t.get() * 0.4 }]);
  const spinBack = useDerivedValue(() => [{ rotate: -t.get() * 0.65 }]);
  const spinRays = useDerivedValue(() => [{ rotate: t.get() * 0.18 }]);
  const flow = useDerivedValue(() => [{ rotate: t.get() * 1.6 }]);
  const halo = useDerivedValue(() => size * (0.41 + 0.02 * Math.sin(t.get() * 2.6)));
  const haloFade = useDerivedValue(() => 0.25 + 0.2 * Math.sin(t.get() * 2.6));
  const shardCount = tier >= 4 ? 6 : 3;
  const shards = useDerivedValue(() => {
    const p = Skia.PathBuilder.Make();
    const now = t.get();
    for (let i = 0; i < shardCount; i++) {
      const a = now * 0.9 + (i * TAU) / shardCount;
      // tilted ellipse so the orbit reads as 3D
      const x = c + size * 0.4 * Math.cos(a);
      const y = c + size * 0.17 * Math.sin(a) - size * 0.06 * Math.cos(a);
      const r = size * (0.018 + 0.008 * (Math.sin(a) + 1) * 0.5);
      p.addCircle(x, y, r);
    }
    return p.detach();
  });

  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }} accessibilityLabel={`${rank}-Rank emblem`}>
      <Canvas style={{ position: 'absolute', width: size, height: size }}>
        {/* A+: light rays behind everything */}
        {tier >= 4 ? (
          <Group transform={spinRays} origin={vec(c, c)} opacity={tier >= 5 ? 0.35 : 0.22}>
            {/* fade to nothing before the canvas edge so the rays never show a square cut-off */}
            <Path path={geo.rays}>
              <RadialGradient c={vec(c, c)} r={size * 0.47} colors={[color, `${color}88`, `${color}00`]} />
            </Path>
          </Group>
        ) : null}

        {/* S: pulsing halo */}
        {tier >= 5 ? (
          <Circle cx={c} cy={c} r={halo} color={color} opacity={haloFade} style="stroke" strokeWidth={size * 0.02}>
            <BlurMask blur={size * 0.03} style="normal" />
          </Circle>
        ) : null}

        {/* D+: dashed seal ring */}
        {tier >= 1 ? (
          <Group transform={spinSlow} origin={vec(c, c)}>
            <Path path={geo.seal} style="stroke" strokeWidth={Math.max(1.2, size * 0.012)} color={color} opacity={0.75}>
              <DashPathEffect intervals={[size * 0.06, size * 0.035]} />
            </Path>
          </Group>
        ) : null}

        {/* S: energy flowing round the seal */}
        {tier >= 5 ? (
          <Group transform={flow} origin={vec(c, c)}>
            <Path path={geo.seal} style="stroke" strokeWidth={size * 0.02}>
              <SweepGradient c={vec(c, c)} colors={['#FFFFFF00', `${color}00`, color, '#FFFFFF']} />
            </Path>
          </Group>
        ) : null}

        {/* C+: counter-turning ticks */}
        {tier >= 2 ? (
          <Group transform={spinBack} origin={vec(c, c)}>
            <Path path={geo.ticks} style="stroke" strokeWidth={Math.max(1, size * 0.01)} strokeCap="round" color={color} opacity={0.6} />
          </Group>
        ) : null}

        {/* the seal itself: breathing glow, gradient fill, inner line, edge */}
        <Path path={geo.hex} color={color} opacity={breathe}>
          <BlurMask blur={size * 0.08} style="outer" />
        </Path>
        <Path path={geo.hex}>
          <LinearGradient start={vec(c, c - hexR)} end={vec(c, c + hexR)} colors={[`${color}66`, `${color}14`]} />
        </Path>
        <Path path={geo.inner} style="stroke" strokeWidth={1} color={`${color}55`} />
        <Path path={geo.hex} style="stroke" strokeWidth={Math.max(1.5, size * 0.016)} color={color} />

        {/* S: crown */}
        {tier >= 5 ? (
          <Group>
            <Path path={geo.crown} color={color} opacity={0.6}>
              <BlurMask blur={size * 0.03} style="outer" />
            </Path>
            <Path path={geo.crown}>
              <LinearGradient start={vec(c, c - hexR - size * 0.13)} end={vec(c, c - hexR)} colors={['#FFF7D6', color]} />
            </Path>
          </Group>
        ) : null}

        {/* B+: orbiting shards */}
        {tier >= 3 ? (
          <Path path={shards} color={tier >= 5 ? '#FFF7D6' : color}>
            <BlurMask blur={size * 0.012} style="solid" />
          </Path>
        ) : null}
      </Canvas>
      <Text variant="title" color={tier >= 5 ? '#FFF7D6' : color}
        style={{ fontSize: size * 0.27, lineHeight: size * 0.33, textShadowColor: color, textShadowRadius: size * 0.1 }}>
        {rank}
      </Text>
    </View>
  );
}
