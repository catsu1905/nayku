// Sleep timer UI glue: the timer sheet (chips + custom minutes + turn off) and the entry for the song menu.
// The engine itself lives in src/player/sleepTimer.ts.
import { useCallback, useMemo } from 'react';
import { useT } from '../i18n';
import { cancelSleepTimer, getSleepTimer, sleepAtEndOfTrack, sleepMinutes, type SleepTimer } from '../player/sleepTimer';
import { ExtraAction, SheetAction, useActionSheet } from './ActionSheet';

const PRESETS = [15, 30, 45, 60];

// Whole minutes left, never below 1 while the timer is on
export function sleepLeftMinutes(s: Extract<SleepTimer, { kind: 'at' }>, now = Date.now()) {
  return Math.max(1, Math.ceil((s.endsAt - now) / 60_000));
}

// The engine only clears an 'at' timer on a player status update, which does not come while paused:
// a timer that already ran out is shown as off
export function liveSleepTimer(s: SleepTimer, now = Date.now()): SleepTimer {
  return s.kind === 'at' && s.endsAt <= now ? { kind: 'off' } : s;
}

export function useSleepTimerSheet() {
  const t = useT();
  const { openActions, openInput, toast } = useActionSheet();

  const pickMinutes = useCallback(
    (n: number) => {
      sleepMinutes(n);
      toast(t('sleep.toastMin', { n }));
    },
    [t, toast]
  );

  const open = useCallback(() => {
    const cur = liveSleepTimer(getSleepTimer());
    const actions: SheetAction[] = [
      {
        label: t('sleep.stopAfter'),
        icon: cur.kind === 'off' ? 'moon-outline' : 'moon',
        on: cur.kind !== 'off',
        run: () => {},
        closeOnPick: true,
        chips: [
          ...PRESETS.map((n) => ({
            label: t('sleep.chipMin', { n }),
            on: cur.kind === 'at' && cur.minutes === n,
            run: () => pickMinutes(n),
          })),
          {
            label: t('sleep.chipEnd'),
            on: cur.kind === 'endOfTrack',
            run: () => {
              sleepAtEndOfTrack();
              toast(t('sleep.toastEnd'));
            },
          },
        ],
      },
      {
        label: t('sleep.custom'),
        icon: 'create-outline',
        run: () =>
          openInput({
            title: t('sleep.customTitle'),
            placeholder: t('sleep.customHint'),
            numeric: true,
            onSubmit: (v) => {
              const n = Number(v.trim().replace(',', '.'));
              if (!Number.isInteger(n) || n < 1 || n > 600) return; // anything else is ignored
              pickMinutes(n);
            },
          }),
      },
    ];
    if (cur.kind !== 'off') {
      actions.push({
        label: t('sleep.off'),
        icon: 'close-circle-outline',
        run: () => {
          cancelSleepTimer();
          toast(t('sleep.toastOff'));
        },
      });
    }
    openActions({ title: t('sleep.title'), icon: 'moon-outline' }, actions);
  }, [t, openActions, openInput, toast, pickMinutes]);

  // Entry for the song menu of the playing song. Built when the menu is opened, so the label shows the state at that moment
  const menuEntry = useCallback((): ExtraAction => {
    const cur = liveSleepTimer(getSleepTimer());
    const label =
      cur.kind === 'at'
        ? t('sleep.menuLeft', { n: sleepLeftMinutes(cur) })
        : cur.kind === 'endOfTrack'
          ? t('sleep.menuEnd')
          : t('sleep.title');
    return { label, icon: cur.kind === 'off' ? 'moon-outline' : 'moon', on: cur.kind !== 'off', run: open };
  }, [t, open]);

  return useMemo(() => ({ open, menuEntry }), [open, menuEntry]);
}
