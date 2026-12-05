// Settings › Support ZYX (28/11): optional donations. Vietnam: the Vietcombank VietQR (same one as the README banner);
// worldwide: Ko-fi and PayPal. Nothing is locked behind a donation.
// 04/12: funding progress toward the next milestone, milestones, top donors and the public statement (read-only data
// from Supabase, see data/donations.ts).
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Image, Linking, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../theme/ThemeProvider';
import { useContentInsets } from '../components/FloatingDock';
import { useT } from '../i18n';
import { Group, GROUP_COLORS, PageHeader, Row } from '../components/SettingsUI';
import { log as appLog } from '../data/applog';
import { GlassFill, glassShadow } from '../components/Glass';
import { POP_ACCENTS, popMode } from '../theme/pop';
import { fetchFunding, readFundingCache, type Donation, type Funding } from '../data/donations';
import type { StringKey } from '../i18n';

const PAYPAL = 'https://paypal.me/Tysonneee';
const KOFI = 'https://ko-fi.com/henrywizzrd';
const STATEMENT_PAGE = 20;
const CARD_R = 18;

const usd = (n: number) => `$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const plain = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: 2 });
const CHANNEL_KEY: Record<string, StringKey> = {
  vietqr: 'donate.channel.vietqr',
  paypal: 'donate.channel.paypal',
  kofi: 'donate.channel.kofi',
  other: 'donate.channel.other',
};

export function SupportScreen() {
  const { theme } = useTheme();
  const t = useT();
  const pad = useContentInsets();
  const { text, textSecondary, accent } = theme.colors;
  const pop = theme.style === 'pop';
  const vi = theme.language === 'vi';

  const [funding, setFunding] = useState<Funding | null>(() => readFundingCache());
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const alive = useRef(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const f = await fetchFunding();
      if (!alive.current) return;
      setFunding(f);
      setFailed(false);
    } catch (e) {
      appLog('ui', `support: funding load failed ${String((e as Error)?.message ?? e)}`);
      if (alive.current) setFailed(true); // keep whatever is cached
    } finally {
      if (alive.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    alive.current = true;
    load();
    return () => {
      alive.current = false;
    };
  }, [load]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await load();
    if (alive.current) setRefreshing(false);
  }, [load]);

  // The next milestone not reached yet (all reached: the last one). A milestone is reached when total >= its amount
  const total = funding?.totalUsd ?? 0;
  const milestones = funding?.milestones ?? [];
  const next = milestones.find((m) => total < m.amountUsd) ?? milestones[milestones.length - 1];
  const pct = next ? Math.min(1, total / next.amountUsd) : 0;
  const title = (m: { titleVi: string; titleEn: string }) => (vi ? m.titleVi : m.titleEn);
  const note = (m: { noteVi?: string; noteEn?: string }) => (vi ? m.noteVi : m.noteEn);

  const donations = funding?.donations ?? [];
  const shown = showAll ? donations : donations.slice(0, STATEMENT_PAGE);
  const statementHint = (d: Donation) => {
    const channel = t(CHANNEL_KEY[d.channel] ?? 'donate.channel.other');
    const lines = [d.receivedOn ? `${d.receivedOn} · ${channel}` : channel];
    if (d.originalCurrency && d.originalCurrency !== 'USD' && d.originalAmount != null) {
      const rate = d.fxRate != null ? ` · ${t('donate.rate', { rate: plain(d.fxRate), cur: d.originalCurrency })}` : '';
      lines.push(`${plain(d.originalAmount)} ${d.originalCurrency}${rate}`);
    }
    if (d.message) lines.push(`“${d.message}”`);
    return lines.join('\n');
  };

  const barInk = pop ? popMode.ink : accent;
  const cardInner = (
    <View style={{ padding: 16 }}>
      <Text style={{ color: pop ? '#111111' : text, fontSize: 32, fontWeight: '900' }}>{usd(total)}</Text>
      {next ? (
        <>
          <View style={[styles.track, { borderColor: pop ? popMode.ink : theme.colors.border, backgroundColor: pop ? '#FFFFFF' : 'transparent' }]}>
            <View style={{ width: `${Math.round(pct * 100)}%`, height: '100%', backgroundColor: barInk }} />
          </View>
          <Text style={{ color: pop ? '#111111' : textSecondary, fontSize: 13.5, fontWeight: '700', marginTop: 8 }}>
            {`${usd(total)} / ${usd(next.amountUsd)} · ${title(next)}`}
          </Text>
        </>
      ) : null}
    </View>
  );

  return (
    <View style={{ flex: 1 }}>
      <ScrollView
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={text} />}
        contentContainerStyle={{ paddingTop: pad.top + 8, paddingBottom: pad.bottom + pad.endPadding, paddingHorizontal: 16, width: '100%', maxWidth: 560, alignSelf: 'center' }}
      >
        <PageHeader title={t('settings.support')} />
        <Text style={{ color: text, fontSize: 15, lineHeight: 22, marginTop: 10 }}>{t('support.body')}</Text>

        {/* 1. Progress toward the next milestone */}
        {funding ? (
          <View
            style={[
              { marginTop: 18, borderRadius: CARD_R, borderCurve: 'circular' },
              pop
                ? { backgroundColor: POP_ACCENTS.lime, borderWidth: popMode.line, borderColor: popMode.ink, boxShadow: `${popMode.offset}px ${popMode.offset}px 0px ${popMode.shadow}` }
                : glassShadow(0.8, theme.colors.glassTint !== 'dark'),
            ]}
          >
            {!pop && <GlassFill radius={CARD_R} solid={0.5} slab />}
            {cardInner}
          </View>
        ) : loading ? (
          <ActivityIndicator color={text} style={{ marginTop: 24 }} />
        ) : failed ? (
          <Group label={t('donate.statement')} color={GROUP_COLORS.mint}>
            <Row first title={t('donate.retry')} onPress={load} right={<Ionicons name="refresh" size={18} color={textSecondary} />} />
          </Group>
        ) : null}

        {funding && (
          <>
            {/* 2. Milestones */}
            {milestones.length > 0 && (
              <Group label={t('donate.milestones')} color={GROUP_COLORS.lilac}>
                {milestones.map((m, i) => {
                  const reached = total >= m.amountUsd;
                  return (
                    <Row
                      key={m.id}
                      first={i === 0}
                      title={`${usd(m.amountUsd)} · ${title(m)}`}
                      hint={note(m)}
                      left={<Ionicons name={reached ? 'checkbox' : 'square-outline'} size={22} color={reached ? accent : textSecondary} style={{ marginRight: 12 }} />}
                    />
                  );
                })}
              </Group>
            )}

            {/* 3. Top donors */}
            <Group label={t('donate.top')} color={GROUP_COLORS.coral}>
              {funding.top.length === 0 ? (
                <Row first title={t('donate.noneYet')} />
              ) : (
                funding.top.map((d, i) => (
                  <Row
                    key={d.name.toLowerCase()}
                    first={i === 0}
                    title={d.name}
                    left={<Text style={{ color: textSecondary, fontSize: 15, fontWeight: '800', width: 28 }}>{i + 1}</Text>}
                    right={<Text style={{ color: text, fontSize: 15, fontWeight: '800' }}>{usd(d.totalUsd)}</Text>}
                  />
                ))
              )}
            </Group>

            {/* 4. Statement, newest first */}
            <Group label={t('donate.statement')} color={GROUP_COLORS.mint}>
              {donations.length === 0 ? (
                <Row first title={t('donate.noneYet')} />
              ) : (
                <>
                  {shown.map((d, i) => (
                    <Row
                      key={d.id}
                      first={i === 0}
                      title={d.donorName}
                      hint={statementHint(d)}
                      right={<Text style={{ color: text, fontSize: 15, fontWeight: '800' }}>{usd(d.amountUsd)}</Text>}
                    />
                  ))}
                  {!showAll && donations.length > STATEMENT_PAGE && (
                    <Row title={t('donate.showAll')} onPress={() => setShowAll(true)} right={<Ionicons name="chevron-down" size={18} color={textSecondary} />} />
                  )}
                </>
              )}
              {/* Showing the cached copy but the refresh failed */}
              {failed && <Row title={t('donate.retry')} onPress={load} right={<Ionicons name="refresh" size={18} color={textSecondary} />} />}
            </Group>
          </>
        )}

        <Group label={t('support.vn')} color={GROUP_COLORS.yellow}>
          <View style={{ alignItems: 'center', paddingVertical: 16 }}>
            {/* only the QR code in a plain white frame (06/12: the README banner image carried a brown frame and a label that
                clashed with every background). vcb-qr-only.png = the code cut out of vcb-qr.png, with a white margin */}
            <View style={{ backgroundColor: '#FFFFFF', borderRadius: 20, padding: 6, borderCurve: 'continuous' }}>
              <Image source={require('../../assets/support/vcb-qr-only.png')} style={{ width: 228, height: 228 }} accessibilityLabel="Vietcombank VietQR code" />
            </View>
            <Text style={{ color: textSecondary, fontSize: 13, lineHeight: 18, textAlign: 'center', marginTop: 12, paddingHorizontal: 12 }}>{t('support.vnHint')}</Text>
          </View>
        </Group>

        <Group label={t('support.world')} color={GROUP_COLORS.sky}>
          <Row
            first
            title={t('support.kofi')}
            hint="ko-fi.com/henrywizzrd"
            onPress={() => {
              appLog('ui', 'support: open Ko-fi');
              Linking.openURL(KOFI).catch(() => {});
            }}
            right={<Ionicons name="open-outline" size={18} color={textSecondary} />}
          />
          <Row
            title={t('support.paypal')}
            hint="paypal.me/Tysonneee"
            onPress={() => {
              appLog('ui', 'support: open PayPal');
              Linking.openURL(PAYPAL).catch(() => {});
            }}
            right={<Ionicons name="open-outline" size={18} color={textSecondary} />}
          />
        </Group>

      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  track: { height: 14, borderRadius: 7, borderWidth: 2, overflow: 'hidden', marginTop: 12 },
});
