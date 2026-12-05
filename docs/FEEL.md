# ZYX feel pass (05/12/2026)

Goal: every touch in the app answers the way the dock does — at once, soft, springy, on the UI thread.
Target devices: iPhone, and Android from the high end down to recent mid-range (no tuning for old Android).

Work through this list top to bottom. Tick an item only after it was checked on a real device.

## 0. Rules (apply everywhere)

- Press feedback starts on press-in, never on release. One component: `Tap` (`src/components/Tap.tsx`).
  - `kind="button"` — Pop: face slides onto a still hard shadow; glass: shrink to 0.94.
  - `kind="card"` — Pop: same slide; glass: shrink to 0.98.
  - `kind="row"` — list rows: soft highlight only, no movement.
  - Spring: `SQUISH` = stiffness 600, damping 28 (same as the dock). A quick tap still shows a full press.
- Haptics only on important commits: play/pause, previous/next, like, send (chat, comment, post), follow,
  add to playlist, tab / filter change (`select`), destructive confirm (`medium`). Never on every button, never on scroll.
- Reduced motion: no movement; highlight or fade only.
- Animate only `transform` and `opacity` (plus the short Pop shadow on press). No animated `height`/`width`/blur intensity.
- No `PanResponder`, no `setState` per frame: gestures use Gesture Handler + Reanimated.

## 1. Press feel

- [x] `Tap` primitive; `PopButton`, `PopCard`, `GlassFill press` use it (Opus, 56137dc)
- [x] Batch 1 — Home, Library, Rooms, mini player, playlist rows, follower stack (Sonnet)
- [x] Batch 2 — Now Playing, Vinyl player, queue sheet, action sheet, lyrics, comments, posts, profile sheets (Sonnet)
- [x] Batch 3 — Search, Collection, Artist, Genre, User, Feed (Sonnet)
- [x] Batch 4 — Log, Log overview, Stats, Settings, Theme Studio, Admin, Auth, App icon, Import, app lock, onboarding;
      remove `PressScale.tsx` and `pressLook` once unused (Sonnet)
- [ ] Left on `Pressable` for Opus (not converted in batches 1-4): MiniPlayer bubble (drag + press), Vinyl player buttons (`useBounce`), Now Playing Pop buttons and `CtlBtn`, lyrics lines (long list), ticket post body and react button, PostCard attachment card, PostComposer Pop tab, Collection Pop side boxes, ThemeStudio swatch, app lock, onboarding kit, full-screen backdrops, Home `trendingBlock` (needs `ref` on Tap)
- [ ] Docks (Apple dock portrait + landscape, ZYX dock, floating dock) — already spring; Opus review only

## 2. Gestures (move to the UI thread)

- [ ] `Slider` (seek bar, volume): PanResponder → pan gesture, grows while dragged, haptic tick at the ends
      - code done (Opus, 05/12): UI thread, vertical swipes pass through to the player, `DetentSlider` added for stepped values — needs device check
- [ ] `useDraggable` / `ReorderableScrollView` / `Reorderable`: drag to reorder on the UI thread, auto-scroll, drop spring
      - `Reorderable` / `ReorderableScrollView`: already on the UI thread (Gesture Handler + Reanimated)
      - `useDraggable` (mini player bubble, floating dock): rewritten on the UI thread (Opus, 05/12) — needs device check: long-press the dock, drag the bubble, throw it, merge into the dock and pull it back out
- [ ] `CoverCropper`: pan + pinch on the UI thread, rubber-band at the edges
      - code done (Opus, 05/12): pinch zooms around the fingers, rubber-band past edges and zoom limits, spring back — needs device check
- [ ] `VinylPlayer`: record scratch / drag on the UI thread, velocity carried into the spin
      - seek arc already on Gesture Handler; unused PanResponder import removed (05/12). Scratch: not started
- [ ] `QueueSheet`, `ActionSheet`: drag to dismiss by distance **or** velocity, rubber-band upwards
      - both already dismiss by distance or velocity with rubber-band; ActionSheet now closes with the finger's speed and an ease-out curve (Opus, 05/12) — needs device check
- [x] `Stretchy` headers and Home scroll: check they read scroll on the UI thread (already `useAnimatedScrollHandler`)

## 3. Transitions

- [ ] `SwipeBack` (pushed pages): iOS sheet curve on open, release spring carries finger velocity,
      page underneath slides a little (parallax) instead of only fading
      - code done (Opus, 05/12): all three — needs device check
- [x] `FloatPopup`: open from scale 0.95, close faster than open (already so)
- [x] `PlayerTransition` (mini player ↔ Now Playing): velocity handoff from the drag (already so)
- [ ] Tab switches: no slide (instant or short fade only)
      - code done (Opus, 05/12): 180 ms cross-fade, no slide — needs device check

## 4. Android and final check

- [ ] Android: no blur-intensity animation, no animated elevation, haptics silently absent on phones without a motor
- [ ] Release-build check on one iPhone and one Android; feel-check list per batch
