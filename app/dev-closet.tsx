import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import type { Href } from 'expo-router';
import type { HostInstance } from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  Easing,
  FadeIn,
  runOnJS,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useTheme } from '@/theme/ThemeContext';
import { FONTS, BORDER_WIDTH, BORDER_WIDTH_THICK, RADIUS, PALETTE, hardShadow } from '@/theme/tokens';
import { ScreenBackground } from '@/components/shared/ScreenBackground';
import { HeaderIconButton } from '@/components/shared/ScreenHeader';
import { PrimaryButton } from '@/components/shared/PrimaryButton';
import { ReturnTo } from '@/components/navigation/ReturnTo';
import { Bloom } from '@/components/shared/Bloom';
import { DressedQ, ItemPicture, type Face, type Outfit } from '@/components/closet/DressedQ';
import { CATALOG, ITEM } from '@/components/closet/catalog';
import { BASE_H, BASE_W, RARITY, SLOTS, type ClosetItem, type SlotKey } from '@/components/closet/items';

// Q's Closet — PROTOTYPE. Dev builds only (see the guard at the bottom).
//
// Mock state end to end: a fake firefly balance, ownership and Looks kept in
// AsyncStorage under a dev key. No server, no RPC, no Folio check. The point is
// to feel the interaction on a phone before any of the real plumbing exists.
//
// What it is built on (research, 2026-11-04 — Pet Society, Toca Boca, Memoji,
// ACNH's fitting room, Talking Tom, Pokémon GO's 2023 closet):
//   - Q is the hero: the stage takes the top of the screen, the drawer sits in
//     the thumb zone underneath.
//   - Q REACTS to everything — a hop, sparkles, a line in a speech bubble — and
//     can be poked. The reaction is the reward; there is no score.
//   - Tap to wear (fast, accessible); long-press and DRAG onto Q (tactile).
//   - Try anything on for free. Unowned pieces sit on Q translucent, and a
//     sticky footer offers to keep them for fireflies.
//   - Nothing is ever lost: the look autosaves, and there is an undo.
//   - Three saved Looks, a shuffle die (owned items only), and "Done" makes Q
//     twirl and pose.
// Clothes never carry stats or XP, and nothing here is sold for money.

const DEV_KEY = 'quire.closetProto.v1';

// The dressing room's own palette. Fixed across themes, like the collection's
// painted rooms: it is a place, not chrome.
const ROOM = {
  wall: '#F4E4C9',
  stripe: 'rgba(240,118,79,0.08)',
  floor: '#CFA274',
  rug: '#D9694A',
};
const FLOOR_H = 44;
const START_BALANCE = 140;

const LINES: Record<SlotKey | 'poke' | 'try' | 'keep' | 'done' | 'dice' | 'look', string[]> = {
  hat: ['Dashing, if I say so myself.', 'Very scholarly.', 'Is it crooked? It’s perfect.'],
  glasses: ['Everything’s in focus now.', 'Footnotes, here I come.', 'I can see chapter twelve from here.'],
  neck: ['Ready for book club.', 'Snug as a bookmark.', 'Fancy!'],
  body: ['This has pockets. Good pockets.', 'Very cosy.', 'I feel like a librarian.'],
  poke: ['Hehe!', 'That tickles!', 'Careful, my hat!', 'Boop.', 'I was reading that.'],
  try: ['Ooh, can we keep it?', 'I like this one…', 'Just trying it on.'],
  keep: ['It’s ours!', 'Best purchase ever.', 'Thank you!'],
  done: ['Ready to read!', 'Looking sharp.', 'Let’s find a good book.'],
  dice: ['Surprise me!', 'Bold choice.', 'I’d never have picked that. I love it.'],
  look: ['Ah, this one.', 'A classic.', 'Back in my favourite.'],
};
const pick = (a: string[]) => a[Math.floor(Math.random() * a.length)];

/** A copy of an outfit with nothing in that slot — the key REMOVED, not set to
 *  undefined. `{ ...outfit, ...tryOn }` copies an undefined over a real value, which
 *  is how putting on an owned hat once showed nothing at all. */
const without = (o: Outfit, slot: SlotKey): Outfit => {
  const n = { ...o };
  delete n[slot];
  return n;
};

type Saved = {
  owned: string[];
  outfit: Outfit;
  looks: (Outfit | null)[];
  balance: number;
  seen: string[];
};

function ClosetPrototype() {
  const t = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const reduce = useReducedMotion();
  const { width, height } = useWindowDimensions();

  // ── state ────────────────────────────────────────────────────────────────
  const [owned, setOwned] = useState<Set<string>>(() => new Set(CATALOG.filter((i) => i.owned).map((i) => i.id)));
  const [outfit, setOutfit] = useState<Outfit>({
    hat: 'hat-beret',
    neck: 'neck-scarf',
  });
  const [tryOn, setTryOn] = useState<Outfit>({});
  const [looks, setLooks] = useState<(Outfit | null)[]>([null, null, null]);
  const [balance, setBalance] = useState(START_BALANCE);
  const [seen, setSeen] = useState<Set<string>>(new Set());
  const [tab, setTab] = useState<SlotKey>('hat');
  const [history, setHistory] = useState<{ outfit: Outfit; tryOn: Outfit }[]>([]);
  const [bubble, setBubble] = useState<{ text: string; key: number } | null>(null);
  const [burst, setBurst] = useState(0);
  const [face, setFace] = useState<Face>('neutral');
  const faceRef = useRef<Face>('neutral');
  faceRef.current = face;
  const faceTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastAct = useRef(Date.now());
  const loaded = useRef(false);

  useEffect(() => {
    AsyncStorage.getItem(DEV_KEY)
      .then((raw) => {
        if (!raw) return;
        const s = JSON.parse(raw) as Saved;
        setOwned(new Set(s.owned));
        setOutfit(s.outfit);
        setLooks(s.looks);
        setBalance(s.balance);
        setSeen(new Set(s.seen));
      })
      .catch((e) => console.warn('[closet] load failed', e))
      .finally(() => {
        loaded.current = true;
      });
  }, []);

  // Autosave: there is no Save button to forget.
  useEffect(() => {
    if (!loaded.current) return;
    const s: Saved = {
      owned: [...owned],
      outfit,
      looks,
      balance,
      seen: [...seen],
    };
    AsyncStorage.setItem(DEV_KEY, JSON.stringify(s)).catch((e) => console.warn('[closet] save failed', e));
  }, [owned, outfit, looks, balance, seen]);

  const shown: Outfit = useMemo(() => ({ ...outfit, ...tryOn }), [outfit, tryOn]); // tryOn never holds an empty slot: see without()
  const trying = useMemo(() => Object.values(tryOn).filter(Boolean) as string[], [tryOn]);
  const tryCost = trying.reduce((n, id) => n + ITEM[id].price, 0);

  // ── Q's reactions ──────────────────────────────────────────────────────────
  const react = useSharedValue(0);
  const spin = useSharedValue(0);
  const bob = useSharedValue(0);
  useEffect(() => {
    if (reduce) return;
    bob.value = withRepeat(withTiming(1, { duration: 2600, easing: Easing.inOut(Easing.sin) }), -1, true);
  }, [reduce, bob]);

  const say = useCallback((text: string) => setBubble({ text, key: Date.now() }), []);

  // Faces. Q holds an expression for a beat, then relaxes back to neutral. These
  // run under reduced motion too: a face carries meaning, a hop is decoration.
  const express = useCallback((f: Face, ms = 1100) => {
    if (faceTimer.current) clearTimeout(faceTimer.current);
    setFace(f);
    faceTimer.current = setTimeout(() => setFace('neutral'), ms);
    lastAct.current = Date.now();
  }, []);

  // Idle life: a blink every few seconds, and after 20s of nothing, Q admires
  // the outfit. Both only when he is resting, so they never cut a reaction short.
  useEffect(() => {
    let blink: ReturnType<typeof setTimeout>;
    const schedule = () => {
      blink = setTimeout(
        () => {
          if (faceRef.current === 'neutral') {
            setFace('blink');
            setTimeout(() => setFace((f) => (f === 'blink' ? 'neutral' : f)), 140);
          }
          schedule();
        },
        2600 + Math.random() * 2800,
      );
    };
    schedule();
    const admire = setInterval(() => {
      if (faceRef.current === 'neutral' && Date.now() - lastAct.current > 20000) {
        express('smug', 1800);
        setBubble({
          text: 'Looking good, if I say so myself.',
          key: Date.now(),
        });
      }
    }, 4000);
    return () => {
      clearTimeout(blink);
      clearInterval(admire);
      if (faceTimer.current) clearTimeout(faceTimer.current);
    };
  }, [express]);
  const hop = useCallback(
    (big = false) => {
      if (reduce) return;
      react.value = withSequence(
        withTiming(big ? 1.4 : 1, {
          duration: 140,
          easing: Easing.out(Easing.quad),
        }),
        withSpring(0, { damping: 7, stiffness: 180 }),
      );
    },
    [reduce, react],
  );
  const celebrate = useCallback(
    (line: string, big = false, f: Face = 'happy') => {
      hop(big);
      express(f, big ? 1500 : 1100);
      setBurst((n) => n + 1);
      say(line);
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    },
    [hop, say, express],
  );

  // ── wearing ────────────────────────────────────────────────────────────────
  const snapshot = () => setHistory((h) => [...h.slice(-9), { outfit, tryOn }]);

  const wear = useCallback(
    (item: ClosetItem) => {
      setSeen((s) => (s.has(item.id) ? s : new Set(s).add(item.id)));
      const worn = shown[item.slot] === item.id;
      snapshot();
      if (worn) {
        // Tapping what he is wearing takes it off.
        setOutfit((o) => without(o, item.slot));
        setTryOn((o) => without(o, item.slot));
        Haptics.selectionAsync();
        lastAct.current = Date.now();
        return;
      }
      if (owned.has(item.id)) {
        setOutfit((o) => ({ ...o, [item.slot]: item.id }));
        setTryOn((o) => without(o, item.slot));
        celebrate(pick(LINES[item.slot]));
      } else {
        setTryOn((o) => ({ ...o, [item.slot]: item.id }));
        celebrate(pick(LINES.try), false, 'surprised');
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [shown, owned, celebrate, outfit, tryOn],
  );

  // The cards get STABLE callbacks. Q blinks every few seconds, which re-renders
  // this screen; a card that took a fresh `wear` each time rebuilt its gestures
  // mid-tap and could drop the tap. Through a ref, a card never re-renders for it.
  const wearRef = useRef(wear);
  wearRef.current = wear;
  const onWear = useCallback((item: ClosetItem) => wearRef.current(item), []);

  const undo = () => {
    const last = history[history.length - 1];
    if (!last) return;
    setHistory((h) => h.slice(0, -1));
    setOutfit(last.outfit);
    setTryOn(last.tryOn);
    Haptics.selectionAsync();
  };

  const keep = () => {
    if (trying.length === 0 || balance < tryCost) return;
    setBalance((b) => b - tryCost);
    setOwned((o) => new Set([...o, ...trying]));
    setOutfit((o) => ({ ...o, ...tryOn }));
    setTryOn({});
    celebrate(pick(LINES.keep), true);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
  };

  const shuffle = () => {
    snapshot();
    setTryOn({});
    const next: Outfit = {};
    for (const s of SLOTS) {
      const mine = CATALOG.filter((i) => i.slot === s.key && owned.has(i.id));
      if (mine.length && Math.random() < 0.8) next[s.key] = mine[Math.floor(Math.random() * mine.length)].id;
    }
    // A cascade, not a swap: each slot lands on its own beat, top to bottom.
    setOutfit({});
    const order: SlotKey[] = ['body', 'neck', 'glasses', 'hat'];
    order.forEach((k, i) =>
      setTimeout(
        () => {
          setOutfit((o) => ({ ...o, [k]: next[k] }));
          if (next[k]) Haptics.selectionAsync();
        },
        reduce ? 0 : 90 * i,
      ),
    );
    setTimeout(() => celebrate(pick(LINES.dice), true, 'surprised'), reduce ? 0 : 90 * order.length + 60);
  };

  const done = () => {
    if (!reduce) {
      spin.value = 0;
      spin.value = withTiming(1, {
        duration: 900,
        easing: Easing.inOut(Easing.cubic),
      });
    }
    setTimeout(
      () => {
        celebrate(pick(LINES.done), true, 'smug');
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      },
      reduce ? 0 : 820,
    );
  };

  const wearLook = (i: number) => {
    const l = looks[i];
    if (!l) {
      saveLook(i);
      return;
    }
    snapshot();
    setTryOn({});
    setOutfit(l);
    if (!reduce) {
      spin.value = 0;
      spin.value = withTiming(1, {
        duration: 700,
        easing: Easing.inOut(Easing.cubic),
      });
    }
    setTimeout(() => celebrate(pick(LINES.look), false, 'smug'), reduce ? 0 : 640);
  };
  const saveLook = (i: number) => {
    setLooks((ls) => ls.map((l, j) => (j === i ? outfit : l)));
    say(`Saved as Look ${i + 1}.`);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
  };

  const POKE_FACES: Face[] = ['happy', 'surprised', 'smug'];
  const poke = () => celebrate(pick(LINES.poke), false, POKE_FACES[Math.floor(Math.random() * POKE_FACES.length)]);

  // ── drag to wear ───────────────────────────────────────────────────────────
  const stageRef = useRef<HostInstance>(null);
  const stage = useSharedValue({ x: 0, y: 0, w: 0, h: 0 });
  const dragX = useSharedValue(0);
  const dragY = useSharedValue(0);
  const dragging = useSharedValue(0);
  const overQ = useSharedValue(0);
  const [dragItem, setDragItem] = useState<ClosetItem | null>(null);

  const measureStage = useCallback(
    () =>
      stageRef.current?.measureInWindow((x, y, w, h) => {
        stage.value = { x, y, w, h };
      }),
    [stage],
  );

  const dropOnQ = useCallback((id: string, hit: boolean) => {
    setDragItem(null);
    if (hit) wearRef.current(ITEM[id]);
  }, []);
  const onDragStart = useCallback(
    (it: ClosetItem) => {
      measureStage();
      setDragItem(it);
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    },
    [measureStage],
  );
  const drag = useMemo(() => ({ dragX, dragY, dragging, overQ, stage }), [dragX, dragY, dragging, overQ, stage]);

  const ghostStyle = useAnimatedStyle(() => ({
    opacity: dragging.value,
    transform: [
      { translateX: dragX.value - 48 },
      { translateY: dragY.value - 64 },
      { scale: (0.9 + dragging.value * 0.2) * (1 + overQ.value * 0.18) },
      { rotate: `${-6 + overQ.value * 6}deg` },
    ],
  }));

  // ── layout ────────────────────────────────────────────────────────────────
  // The stage gives up height to the drawer so two rows of items show at once:
  // with one row, four of the six hats sat below the fold looking like they
  // didn't exist.
  const stageH = Math.max(250, height * 0.36);
  const qW = Math.min(width * 0.46, stageH * 0.56);
  const qH = qW * (BASE_H / BASE_W);
  // Placed by measurement, not by flex: the base canvas has empty space under the
  // feet (soles at 575/660) and above the ears (tips at 50/660). Bottom-aligning
  // the canvas left Q floating ~40px over the rug.
  const RUG_Y = 22; // rug centre, above the stage floor
  const qBottom = RUG_Y - qH * (1 - 575 / BASE_H);
  const earTips = qBottom + qH * (1 - 50 / BASE_H);
  const items = CATALOG.filter((i) => i.slot === tab);
  // Floored, with a pixel to spare: three cards and two gaps summing to EXACTLY
  // the row width wrapped the third card onto the next line after rounding, so
  // every tab showed two items a row and most of the hats looked missing.
  const cardW = Math.floor((width - 18 * 2 - 10 * 2) / 3) - 1;
  const worn = shown[tab] ? ITEM[shown[tab]!] : null;

  const stageStyle = useAnimatedStyle(() => ({
    transform: [{ perspective: 800 }, { rotateY: `${spin.value * 360}deg` }, { translateY: -bob.value * 4 }],
  }));

  return (
    <ScreenBackground>
      <View style={[styles.root, { paddingTop: insets.top + 6 }]}>
        {/* Header */}
        <View style={styles.header}>
          <HeaderIconButton onPress={() => router.back()} />
          <View style={styles.titleBox}>
            <Text style={[styles.title, { color: t.text }]}>Closet</Text>
            <Text style={[styles.sub, { color: t.textSec }]}>Tap to wear · hold to drag</Text>
          </View>
          <HeaderIconButton
            icon="arrow-undo"
            accessibilityLabel="Undo"
            onPress={undo}
            style={history.length ? undefined : { opacity: 0.4 }}
          />
          <HeaderIconButton icon="dice" accessibilityLabel="Shuffle an outfit" onPress={shuffle} />
        </View>

        {/* Stage */}
        {/* A little dressing room: wallpaper, a floor, a pool of warm light and a
            rug for Q to stand on. Drawn, so it costs no art; a painted backdrop
            (docs/art-prompts.md §3) can replace the wallpaper later. */}
        <View
          ref={stageRef}
          onLayout={measureStage}
          style={[
            styles.stage,
            {
              height: stageH,
              backgroundColor: ROOM.wall,
              borderColor: t.border,
            },
          ]}
        >
          <Wallpaper />
          <View
            style={[
              styles.floor,
              {
                height: FLOOR_H,
                backgroundColor: ROOM.floor,
                borderTopColor: t.border,
              },
            ]}
          >
            <View style={styles.boards}>
              {[0.18, 0.41, 0.63, 0.86].map((x) => (
                <View key={x} style={[styles.board, { left: `${x * 100}%` }]} />
              ))}
            </View>
          </View>
          <SlotColumn side="left" shown={shown} tab={tab} onPick={setTab} t={t} />

          <Pressable onPress={poke} accessibilityRole="button" accessibilityLabel="Q. Tap to poke." style={styles.qWrap}>
            <View
              pointerEvents="none"
              style={[
                styles.spot,
                {
                  width: qW * 1.9,
                  height: qW * 1.9,
                  bottom: qBottom + qH * 0.12,
                  marginLeft: -qW * 0.95,
                },
              ]}
            >
              <Bloom tint="#F3C24C" />
            </View>
            <View
              style={[
                styles.rug,
                {
                  bottom: RUG_Y - 16,
                  width: qW * 1.02,
                  marginLeft: -qW * 0.51,
                },
              ]}
            >
              <View style={styles.rugStitch} />
            </View>
            <Animated.View style={[styles.qPos, { bottom: qBottom, width: qW, marginLeft: -qW / 2 }, stageStyle]}>
              <DressedQ outfit={shown} width={qW} react={react} face={face} />
            </Animated.View>
            <Sparkles key={burst} on={burst > 0 && !reduce} bottom={qBottom + qH * 0.55} />
            {bubble ? <Bubble key={bubble.key} text={bubble.text} bottom={earTips + 6} t={t} /> : null}
          </Pressable>

          <SlotColumn side="right" shown={shown} tab={tab} onPick={setTab} t={t} />
        </View>

        {/* Looks */}
        <View style={styles.looks}>
          <Text style={[styles.kicker, { color: t.textSec }]}>LOOKS</Text>
          {looks.map((l, i) => (
            <Pressable
              key={i}
              onPress={() => wearLook(i)}
              onLongPress={() => saveLook(i)}
              accessibilityRole="button"
              accessibilityLabel={
                l ? `Look ${i + 1}. Hold to overwrite with the current outfit.` : `Save the current outfit as Look ${i + 1}`
              }
              style={[styles.lookChip, { backgroundColor: t.bgSec, borderColor: t.border }]}
            >
              {l ? (
                <View style={styles.lookThumb}>
                  <DressedQ outfit={l} width={30} />
                </View>
              ) : (
                <Ionicons name="add" size={18} color={t.textSec} />
              )}
            </Pressable>
          ))}
          <Text style={[styles.balance, { color: t.gold }]}>✦ {balance}</Text>
        </View>

        {/* Drawer */}
        <View style={[styles.drawer, { backgroundColor: t.bgSec, borderColor: t.border }]}>
          {/* Seven fixed tabs, no scroller: a horizontal ScrollView in this column
              was squeezed by the grid below it and clipped every label in half. */}
          <View style={styles.tabs} accessibilityRole="tablist">
            {SLOTS.map((s) => {
              const on = s.key === tab;
              return (
                <Pressable
                  key={s.key}
                  onPress={() => {
                    Haptics.selectionAsync();
                    setTab(s.key);
                  }}
                  accessibilityRole="tab"
                  accessibilityLabel={s.label}
                  accessibilityState={{ selected: on }}
                  style={styles.tab}
                >
                  <View
                    style={[
                      styles.tabCoin,
                      on
                        ? {
                            backgroundColor: PALETTE.accent,
                            borderColor: t.border,
                            transform: [{ translateY: -3 }],
                            ...hardShadow(t.shadow, 3),
                          }
                        : {
                            backgroundColor: t.bgTer,
                            borderColor: 'transparent',
                          },
                    ]}
                  >
                    <Ionicons name={s.icon as keyof typeof Ionicons.glyphMap} size={18} color={on ? PALETTE.ink : t.textSec} />
                  </View>
                  <Text style={[styles.tabText, { color: on ? t.text : t.textTer }]} numberOfLines={1}>
                    {s.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          <View style={styles.sectionLine}>
            <Text style={[styles.section, { color: t.text }]} numberOfLines={1}>
              {SLOTS.find((s) => s.key === tab)!.label}
              <Text style={{ color: t.textSec }}>{worn ? `  ·  ${worn.name}` : '  ·  nothing on'}</Text>
            </Text>
            <Text style={[styles.count, { color: t.textSec }]}>
              {items.filter((i) => owned.has(i.id)).length}/{items.length} YOURS
            </Text>
          </View>

          <ScrollView style={styles.gridClip} contentContainerStyle={[styles.grid, { paddingBottom: insets.bottom + (trying.length ? 96 : 84) }]}>
            {items.map((item) => (
              <Card
                key={item.id}
                item={item}
                w={cardW}
                worn={shown[item.slot] === item.id}
                owned={owned.has(item.id)}
                fresh={!!item.isNew && !seen.has(item.id)}
                onWear={onWear}
                onDragStart={onDragStart}
                onDrop={dropOnQ}
                drag={drag}
                t={t}
              />
            ))}
          </ScrollView>
        </View>

        {/* Footer: keep the try-ons, or show off */}
        <View
          style={[
            styles.footer,
            {
              paddingBottom: insets.bottom + 12,
              backgroundColor: t.bgSec,
              borderColor: t.border,
            },
          ]}
        >
          {trying.length ? (
            <PrimaryButton
              label={
                balance >= tryCost ? `KEEP ${trying.length > 1 ? 'THESE' : 'IT'} · ${tryCost} ✦` : `${tryCost - balance} MORE FIREFLIES`
              }
              onPress={keep}
              disabled={balance < tryCost}
            />
          ) : (
            <PrimaryButton label="DONE" icon="sparkles" onPress={done} />
          )}
        </View>
      </View>

      {/* The item under your finger while dragging. */}
      <Animated.View pointerEvents="none" style={[styles.ghost, ghostStyle]}>
        {dragItem ? <ItemPicture item={dragItem} /> : null}
      </Animated.View>
    </ScreenBackground>
  );
}

// ── pieces ───────────────────────────────────────────────────────────────────

/** Soft striped wallpaper: enough pattern to read as a room, quiet enough to
 *  sit behind Q and the slot tiles. */
function Wallpaper() {
  return (
    <View pointerEvents="none" style={styles.wallpaper}>
      {Array.from({ length: 14 }, (_, i) => (
        <View key={i} style={[styles.stripe, { left: `${i * 7.5}%` }]} />
      ))}
    </View>
  );
}

/** Slot tiles flanking Q: what he is wearing in each, and a way to jump to it. */
function SlotColumn({
  side,
  shown,
  tab,
  onPick,
  t,
}: {
  side: 'left' | 'right';
  shown: Outfit;
  tab: SlotKey;
  onPick: (k: SlotKey) => void;
  t: ReturnType<typeof useTheme>;
}) {
  const keys: SlotKey[] = side === 'left' ? ['hat', 'glasses'] : ['neck', 'body'];
  return (
    <View style={styles.slotCol}>
      {keys.map((k) => {
        const s = SLOTS.find((x) => x.key === k)!;
        const id = shown[k];
        const on = k === tab;
        return (
          <Pressable
            key={k}
            onPress={() => {
              Haptics.selectionAsync();
              onPick(k);
            }}
            accessibilityRole="button"
            accessibilityLabel={`${s.label}: ${id ? ITEM[id].name : 'empty'}`}
            style={[
              styles.slotTile,
              {
                backgroundColor: t.bgSec,
                borderColor: on ? t.accent : t.border,
                borderWidth: on ? BORDER_WIDTH_THICK : BORDER_WIDTH,
              },
            ]}
          >
            {id ? (
              <View style={styles.slotArt}>
                <ItemPicture item={ITEM[id]} />
              </View>
            ) : (
              <Ionicons name={s.icon as keyof typeof Ionicons.glyphMap} size={20} color={t.textTer} />
            )}
            <Text style={[styles.slotLabel, { color: on ? t.text : t.textSec }]}>{s.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const Card = memo(function Card({
  item,
  w,
  worn,
  owned,
  fresh,
  onWear,
  onDragStart,
  onDrop,
  drag,
  t,
}: {
  item: ClosetItem;
  w: number;
  worn: boolean;
  owned: boolean;
  fresh: boolean;
  onWear: (i: ClosetItem) => void;
  onDragStart: (i: ClosetItem) => void;
  onDrop: (id: string, hit: boolean) => void;
  drag: {
    dragX: ReturnType<typeof useSharedValue<number>>;
    dragY: ReturnType<typeof useSharedValue<number>>;
    dragging: ReturnType<typeof useSharedValue<number>>;
    overQ: ReturnType<typeof useSharedValue<number>>;
    stage: ReturnType<typeof useSharedValue<{ x: number; y: number; w: number; h: number }>>;
  };
  t: ReturnType<typeof useTheme>;
}) {
  const press = useSharedValue(0);
  const { dragX, dragY, dragging, overQ, stage } = drag;
  const id = item.id;

  const gesture = useMemo(() => {
    const tap = Gesture.Tap()
      .maxDuration(400)
      .onBegin(() => {
        press.value = withTiming(1, { duration: 90 });
      })
      .onFinalize(() => {
        press.value = withTiming(0, { duration: 160 });
      })
      .onEnd((_e, ok) => {
        if (ok) runOnJS(onWear)(item);
      });

    const pan = Gesture.Pan()
      .activateAfterLongPress(260)
      .onStart((e) => {
        dragX.value = e.absoluteX;
        dragY.value = e.absoluteY;
        dragging.value = withTiming(1, { duration: 120 });
        runOnJS(onDragStart)(item);
      })
      .onUpdate((e) => {
        dragX.value = e.absoluteX;
        dragY.value = e.absoluteY;
        const s = stage.value;
        const inside = e.absoluteX > s.x && e.absoluteX < s.x + s.w && e.absoluteY > s.y && e.absoluteY < s.y + s.h;
        overQ.value = withTiming(inside ? 1 : 0, { duration: 120 });
      })
      .onEnd((e) => {
        const s = stage.value;
        const inside = e.absoluteX > s.x && e.absoluteX < s.x + s.w && e.absoluteY > s.y && e.absoluteY < s.y + s.h;
        dragging.value = withTiming(0, { duration: inside ? 80 : 200 });
        overQ.value = 0;
        runOnJS(onDrop)(id, inside);
      })
      .onFinalize(() => {
        dragging.value = withTiming(0, { duration: 160 });
      });

    return Gesture.Exclusive(pan, tap);
  }, [item, id, onWear, onDragStart, onDrop, press, dragX, dragY, dragging, overQ, stage]);

  const style = useAnimatedStyle(() => ({
    transform: [{ scale: 1 - press.value * 0.04 }],
  }));
  const rar = RARITY[item.rarity];

  return (
    <GestureDetector gesture={gesture}>
      <Animated.View
        accessible
        accessibilityRole="button"
        accessibilityLabel={`${item.name}. ${worn ? 'Wearing.' : owned ? 'Owned.' : `Try on, ${item.price} fireflies.`}`}
        accessibilityActions={[{ name: 'activate' }]}
        onAccessibilityAction={(e) => e.nativeEvent.actionName === 'activate' && onWear(item)}
        style={[
          styles.card,
          {
            width: w,
            backgroundColor: t.bg,
            borderColor: worn ? t.accent : t.border,
            borderWidth: worn ? BORDER_WIDTH_THICK : BORDER_WIDTH,
          },
          hardShadow(t.shadow, worn ? 4 : 3),
          style,
        ]}
      >
        <View style={[styles.cardArt, { backgroundColor: t.bgTer }]}>
          <View style={styles.cardArtInner}>
            <ItemPicture item={item} />
          </View>
          {/* Rarity: a coloured seal, never a gacha glow. */}
          <View style={[styles.seal, { backgroundColor: rar.tint, borderColor: t.border }]} />
          {/* The punched hole of a shop tag: these are things on a rail, not tiles. */}
          <View style={[styles.hole, { backgroundColor: t.bgSec, borderColor: t.border }]} />
          {fresh ? (
            <View style={[styles.newDot, { backgroundColor: PALETTE.accent, borderColor: t.border }]}>
              <Text style={styles.newText}>NEW</Text>
            </View>
          ) : null}
          {worn ? (
            <View style={[styles.check, { backgroundColor: PALETTE.gold, borderColor: t.border }]}>
              <Ionicons name="checkmark" size={13} color={PALETTE.ink} />
            </View>
          ) : null}
        </View>
        <Text style={[styles.cardName, { color: t.text }]} numberOfLines={1}>
          {item.name}
        </Text>
        {owned || worn ? (
          <Text style={[styles.cardStatus, { color: worn ? t.accentText : t.textSec }]} numberOfLines={1}>
            {worn ? (owned ? 'WEARING' : 'TRYING ON') : 'OWNED'}
          </Text>
        ) : (
          // Unowned: the price on a little tag, like a label pinned to a garment.
          <View
            style={[
              styles.priceTag,
              {
                backgroundColor: item.folio ? 'rgba(154,123,214,0.2)' : 'rgba(243,194,76,0.28)',
              },
            ]}
          >
            <Text style={[styles.cardStatus, { color: item.folio ? PALETTE.level : t.text }]} numberOfLines={1}>
              {item.folio ? `FOLIO · ${item.price} ✦` : `${item.price} ✦`}
            </Text>
          </View>
        )}
      </Animated.View>
    </GestureDetector>
  );
});

function Bubble({ text, bottom, t }: { text: string; bottom: number; t: ReturnType<typeof useTheme> }) {
  const reduce = useReducedMotion();
  const v = useSharedValue(reduce ? 1 : 0);
  useEffect(() => {
    // Under reduced motion it still goes away, just without the fade.
    v.value = reduce
      ? withDelay(1900, withTiming(0, { duration: 0 }))
      : withSequence(withSpring(1, { damping: 11, stiffness: 220 }), withDelay(1700, withTiming(0, { duration: 240 })));
  }, [v, reduce]);
  const style = useAnimatedStyle(() => ({
    opacity: Math.min(1, v.value * 1.5),
    transform: [{ scale: 0.6 + v.value * 0.4 }],
  }));
  return (
    <View pointerEvents="none" style={[styles.bubbleRow, { bottom }]}>
      <Animated.View style={[styles.bubble, { backgroundColor: t.bgSec, borderColor: t.border }, style]} accessibilityLiveRegion="polite">
        <Text style={[styles.bubbleText, { color: t.text }]}>{text}</Text>
        <View style={[styles.bubbleTail, { backgroundColor: t.bgSec, borderColor: t.border }]} />
      </Animated.View>
    </View>
  );
}

const SPARK_COLORS = ['#F3C24C', '#F0764F', '#9A7BD6', '#F2913F'];
function Sparkles({ on, bottom }: { on: boolean; bottom: number }) {
  return (
    <View pointerEvents="none" style={[styles.sparkLayer, { bottom }]}>
      {on ? Array.from({ length: 10 }, (_, i) => <Spark key={i} i={i} />) : null}
    </View>
  );
}
function Spark({ i }: { i: number }) {
  const p = useSharedValue(0);
  useEffect(() => {
    p.value = withTiming(1, {
      duration: 700 + (i % 3) * 120,
      easing: Easing.out(Easing.cubic),
    });
  }, [p, i]);
  const a = (i / 10) * Math.PI * 2 + 0.3;
  const d = 70 + (i % 3) * 22;
  const style = useAnimatedStyle(() => ({
    opacity: p.value < 0.15 ? p.value / 0.15 : 1 - (p.value - 0.15) / 0.85,
    transform: [
      { translateX: Math.cos(a) * d * p.value },
      { translateY: Math.sin(a) * d * p.value - 40 * p.value },
      { scale: 1.2 - p.value * 0.6 },
      { rotate: `${p.value * 90}deg` },
    ],
  }));
  return <Animated.Text style={[styles.spark, { color: SPARK_COLORS[i % SPARK_COLORS.length] }, style]}>✦</Animated.Text>;
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 18,
  },
  titleBox: { flex: 1 },
  title: { fontFamily: FONTS.serifBold, fontSize: 30, lineHeight: 34 },
  sub: { fontFamily: FONTS.mono, fontSize: 11, letterSpacing: 0.6 },

  stage: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 8,
    marginHorizontal: 12,
    marginTop: 8,
    borderRadius: RADIUS.xl,
    borderWidth: BORDER_WIDTH,
    overflow: 'hidden',
  },
  wallpaper: { ...StyleSheet.absoluteFill },
  stripe: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    width: '3.75%',
    backgroundColor: ROOM.stripe,
  },
  floor: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    borderTopWidth: BORDER_WIDTH,
  },
  boards: { ...StyleSheet.absoluteFill },
  board: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    width: 1.5,
    backgroundColor: 'rgba(36,30,25,0.14)',
  },
  spot: { position: 'absolute', left: '50%' },
  qWrap: { flex: 1, height: '100%' },
  qPos: { position: 'absolute', left: '50%' },
  rug: {
    position: 'absolute',
    left: '50%',
    height: 32,
    borderRadius: 999,
    borderWidth: BORDER_WIDTH,
    borderColor: '#241E19',
    backgroundColor: ROOM.rug,
  },
  rugStitch: {
    position: 'absolute',
    top: 5,
    bottom: 5,
    left: 12,
    right: 12,
    borderRadius: 999,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: 'rgba(252,248,237,0.85)',
  },
  slotCol: { gap: 6 },
  slotTile: {
    width: 54,
    height: 54,
    borderRadius: RADIUS.md,
    alignItems: 'center',
    justifyContent: 'center',
    paddingTop: 2,
  },
  slotArt: { width: 40, height: 36 },
  slotLabel: {
    fontFamily: FONTS.monoBold,
    fontSize: 9,
    letterSpacing: 0.6,
    marginTop: 1,
  },

  looks: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 18,
    paddingVertical: 8,
  },
  kicker: {
    fontFamily: FONTS.monoBold,
    fontSize: 11,
    letterSpacing: 2,
    marginRight: 2,
  },
  lookChip: {
    width: 42,
    height: 42,
    borderRadius: 21,
    borderWidth: BORDER_WIDTH,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  lookThumb: { marginTop: 8 },
  balance: { marginLeft: 'auto', fontFamily: FONTS.monoBold, fontSize: 15 },

  drawer: {
    flex: 1,
    borderTopLeftRadius: RADIUS.xl,
    borderTopRightRadius: RADIUS.xl,
    borderWidth: BORDER_WIDTH,
    borderBottomWidth: 0,
  },
  tabs: {
    flexDirection: 'row',
    paddingHorizontal: 8,
    paddingTop: 14,
    paddingBottom: 2,
  },
  tab: { flex: 1, alignItems: 'center', gap: 5, minHeight: 64 },
  tabCoin: {
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: BORDER_WIDTH,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabText: { fontFamily: FONTS.uiBold, fontSize: 11, lineHeight: 14 },
  sectionLine: {
    flexDirection: 'row',
    alignItems: 'baseline',
    paddingHorizontal: 18,
    paddingVertical: 8,
    gap: 8,
  },
  section: { flex: 1, fontFamily: FONTS.uiBold, fontSize: 15 },
  count: { fontFamily: FONTS.monoBold, fontSize: 11, letterSpacing: 0.8 },
  // Clipped: scrolled cards slid up over the section line above them.
  gridClip: { flex: 1, overflow: 'hidden' },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    paddingHorizontal: 18,
    paddingTop: 2,
  },

  card: { borderRadius: RADIUS.md, padding: 6, gap: 3 },
  cardArt: {
    aspectRatio: 1.15,
    borderRadius: RADIUS.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardArtInner: { width: '86%', height: '80%', marginTop: 6 },
  hole: {
    position: 'absolute',
    top: 6,
    left: '50%',
    marginLeft: -5,
    width: 10,
    height: 10,
    borderRadius: 5,
    borderWidth: 1.5,
  },
  priceTag: {
    alignSelf: 'flex-start',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
  },
  seal: {
    position: 'absolute',
    top: 5,
    left: 5,
    width: 10,
    height: 10,
    borderRadius: 5,
    borderWidth: 1.5,
  },
  newDot: {
    position: 'absolute',
    top: 4,
    right: 4,
    borderRadius: 6,
    borderWidth: 1.5,
    paddingHorizontal: 4,
    paddingVertical: 1,
  },
  newText: {
    fontFamily: FONTS.monoBold,
    fontSize: 8,
    color: PALETTE.ink,
    letterSpacing: 0.6,
  },
  check: {
    position: 'absolute',
    bottom: 4,
    right: 4,
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardName: { fontFamily: FONTS.uiBold, fontSize: 12, marginTop: 2 },
  cardStatus: { fontFamily: FONTS.monoBold, fontSize: 9.5, letterSpacing: 0.6 },

  footer: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: 18,
    paddingTop: 10,
    borderTopWidth: BORDER_WIDTH,
  },

  bubbleRow: {
    position: 'absolute',
    left: -60,
    right: -60,
    alignItems: 'center',
  },
  bubble: {
    maxWidth: 200,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: RADIUS.md,
    borderWidth: BORDER_WIDTH,
  },
  bubbleText: {
    fontFamily: FONTS.serifMedium,
    fontSize: 15,
    lineHeight: 19,
    textAlign: 'center',
  },
  bubbleTail: {
    position: 'absolute',
    bottom: -7,
    alignSelf: 'center',
    width: 12,
    height: 12,
    borderRightWidth: BORDER_WIDTH,
    borderBottomWidth: BORDER_WIDTH,
    transform: [{ rotate: '45deg' }],
  },
  sparkLayer: {
    position: 'absolute',
    left: '50%',
    width: 1,
    height: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  spark: { position: 'absolute', fontSize: 18 },
  ghost: { position: 'absolute', left: 0, top: 0, width: 96, height: 96 },
});

/** Dev builds only. A release build that somehow lands here goes home. */
export default function DevCloset() {
  if (!__DEV__) return <ReturnTo href={'/(tabs)/home' as Href} />;
  return <ClosetPrototype />;
}
