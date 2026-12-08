// src/screens/business/VerticalList.js
//
// Shared building blocks for the vertical-OS screens added for Business
// Workspace gap closure, Batch 4 (Regulated, Financial / Private Capital,
// Government) — same look as HealthScreen.js. Every list reads the same
// vertical-locked /api/orgs/* routes the web views use, so a wrong-vertical
// org or a member without the role gets the server's real 403 message.

import React, { useEffect, useState, useCallback } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, ActivityIndicator, TextInput, Alert } from 'react-native';
import { colors, spacing, radius, fonts, glassCard } from '../../theme';
import { orgFetch } from '../../utils/orgApi';

const TONE = {
  good: colors.success, warn: '#f59e0b', bad: colors.danger, muted: colors.textMuted,
};

export function toneFor(value) {
  const v = String(value || '').toLowerCase();
  if (/(active|approved|passing|effective|closed_won|won|complete|completed|resolved|onboarded|invested|realized|closed$)/.test(v)) return TONE.good;
  if (/(critical|high|failing|ineffective|rejected|lost|expired|overdue|breach)/.test(v)) return TONE.bad;
  if (/(open|pending|review|draft|in_progress|medium|requested|screen|diligence|negotiation)/.test(v)) return TONE.warn;
  return TONE.muted;
}

export function Chip({ label, active, onPress }) {
  return (
    <TouchableOpacity style={[styles.chip, active && styles.chipActive]} onPress={onPress} accessibilityRole="button" accessibilityState={{ selected: !!active }}>
      <Text style={[styles.chipText, active && styles.chipTextActive]}>{label}</Text>
    </TouchableOpacity>
  );
}

export function Badge({ value }) {
  if (!value) return null;
  const c = toneFor(value);
  return (
    <View style={[styles.badge, { borderColor: c }]}>
      <Text style={[styles.badgeText, { color: c }]}>{String(value).replace(/_/g, ' ')}</Text>
    </View>
  );
}

/**
 * Loads `path` (relative to /api/orgs, orgId added), reads `listKey` from the
 * response and renders one card per row via `title`, `meta` and `badge`.
 * Optional: `details(row)` -> [[label, value], ...] shown when a card is tapped,
 * and `actions(row)` -> [{ label, method, path, body, note, date, danger, confirm }]
 * shown under the details. Each action calls the same route as the web, so the
 * server's own permission and state rules decide; its message is shown as is.
 */
export function RemoteList({ orgId, path, listKey, title, meta, badge, empty, searchable, details, actions, onChanged }) {
  const [rows, setRows] = useState(null);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [open, setOpen] = useState(null);

  const load = useCallback(async () => {
    setError('');
    try {
      const sep = path.includes('?') ? '&' : '?';
      const data = await orgFetch(`/api/orgs/${path}${sep}orgId=${encodeURIComponent(orgId)}`);
      setRows(data[listKey] || []);
    } catch (err) {
      setRows([]);
      setError(err.message || 'Could not load this list.');
    }
  }, [orgId, path, listKey]);

  useEffect(() => { setRows(null); load(); }, [load]);

  const q = search.trim().toLowerCase();
  const shown = (rows || []).filter((r) => !q || `${title(r)} ${meta ? meta(r) : ''}`.toLowerCase().includes(q));

  return (
    <View>
      {searchable && (
        <TextInput style={styles.input} value={search} onChangeText={setSearch} placeholder="Search…" placeholderTextColor={colors.textMuted} accessibilityLabel="Search" />
      )}
      {error ? <Text style={styles.error}>{error}</Text> : null}
      {!rows ? (
        <ActivityIndicator color={colors.cyan} style={{ marginTop: spacing.lg }} />
      ) : shown.length === 0 && !error ? (
        <Text style={styles.emptyText}>{q ? `Nothing matches "${search}".` : empty}</Text>
      ) : (
        shown.map((r, i) => {
          const key = String(r.id || r._id || i);
          const canOpen = !!(details || actions);
          const isOpen = canOpen && open === key;
          return (
            <View key={key}>
              <TouchableOpacity style={styles.card} disabled={!canOpen} onPress={() => setOpen(isOpen ? null : key)} accessibilityRole={canOpen ? 'button' : undefined} accessibilityState={canOpen ? { expanded: isOpen } : undefined}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.cardTitle}>{title(r)}</Text>
                  {meta ? <Text style={styles.cardMeta}>{meta(r)}</Text> : null}
                </View>
                {badge ? <Badge value={badge(r)} /> : null}
              </TouchableOpacity>
              {isOpen && (
                <View style={styles.detail}>
                  {(details ? details(r) : []).filter(([, v]) => v !== null && v !== undefined && v !== '').map(([label, v]) => (
                    <View key={label} style={styles.detailRow}>
                      <Text style={styles.detailLabel}>{label}</Text>
                      <Text style={styles.detailValue}>{String(v)}</Text>
                    </View>
                  ))}
                  <ActionBar orgId={orgId} actions={actions ? actions(r) : []} onDone={async () => { await load(); if (onChanged) onChanged(); }} />
                </View>
              )}
            </View>
          );
        })
      )}
    </View>
  );
}

/** Buttons for the actions allowed on one record; `note` / `date` add an input the action sends along. */
function ActionBar({ orgId, actions, onDone }) {
  const [note, setNote] = useState('');
  const [date, setDate] = useState('');
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState(null);
  const list = (actions || []).filter(Boolean);
  if (!list.length) return null;
  const needsNote = list.some((a) => a.note);
  const needsDate = list.some((a) => a.date);

  const run = async (a) => {
    if (a.note === 'required' && !note.trim()) { setMsg({ error: true, text: `Add a note to ${a.label.toLowerCase()}.` }); return; }
    if (a.date && !/^\d{4}-\d{2}-\d{2}$/.test(date.trim())) { setMsg({ error: true, text: 'Enter the date as YYYY-MM-DD.' }); return; }
    setBusy(a.label); setMsg(null);
    try {
      const body = { orgId, ...(a.body || {}), ...(a.note && note.trim() ? { [a.noteField || 'note']: note.trim() } : {}), ...(a.date ? { [a.date]: new Date(`${date.trim()}T23:59:59Z`).toISOString() } : {}) };
      await orgFetch(`/api/orgs/${a.path}`, { method: a.method || 'POST', body });
      setNote(''); setDate('');
      setMsg({ text: `Done: ${a.label}.` });
      await onDone();
    } catch (err) {
      setMsg({ error: true, text: err.message || 'That did not work.' });
    } finally {
      setBusy('');
    }
  };
  const press = (a) => (a.confirm
    ? Alert.alert(a.label, a.confirm, [{ text: 'Cancel', style: 'cancel' }, { text: a.label, style: a.danger ? 'destructive' : 'default', onPress: () => run(a) }])
    : run(a));

  return (
    <View style={{ marginTop: spacing.sm }}>
      {needsNote && <TextInput style={styles.input} value={note} onChangeText={setNote} placeholder="Note (optional for most actions)" placeholderTextColor={colors.textMuted} multiline accessibilityLabel="Note" />}
      {needsDate && <TextInput style={styles.input} value={date} onChangeText={setDate} placeholder="New expiry date YYYY-MM-DD" placeholderTextColor={colors.textMuted} accessibilityLabel="Date" />}
      <View style={styles.actionRow}>
        {list.map((a) => (
          <TouchableOpacity key={a.label} style={[styles.actionBtn, a.danger && styles.actionDanger]} disabled={!!busy} onPress={() => press(a)} accessibilityRole="button">
            {busy === a.label ? <ActivityIndicator size="small" color={colors.cyan} /> : <Text style={[styles.actionText, a.danger && { color: colors.danger }]}>{a.label}</Text>}
          </TouchableOpacity>
        ))}
      </View>
      {msg && <Text style={msg.error ? styles.error : styles.okText}>{msg.text}</Text>}
    </View>
  );
}

/** Loads `path` once and renders `stats(data)` -> [[label, value, tone?], ...] as stat tiles. */
export function Summary({ orgId, path, stats, reloadKey }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let live = true;
    const sep = path.includes('?') ? '&' : '?';
    orgFetch(`/api/orgs/${path}${sep}orgId=${encodeURIComponent(orgId)}`)
      .then((d) => { if (live) { setData(d); setError(''); } })
      .catch((err) => { if (live) setError(err.message || 'Could not load the summary.'); });
    return () => { live = false; };
  }, [orgId, path, reloadKey]);
  if (error) return <Text style={styles.error}>{error}</Text>;
  if (!data) return <ActivityIndicator color={colors.cyan} style={{ marginVertical: spacing.md }} />;
  return (
    <View style={styles.statRow}>
      {stats(data).map(([label, value, tone]) => <Stat key={label} label={label} value={value} tone={tone} />)}
    </View>
  );
}

export const date10 = (v) => (v ? String(v).slice(0, 10) : null);
export const words = (v) => (v ? String(v).replace(/_/g, ' ') : null);

export function Stat({ label, value, tone }) {
  return (
    <View style={styles.stat}>
      <Text style={[styles.statValue, tone ? { color: tone } : null]}>{value ?? '—'}</Text>
      <Text style={styles.statLabel}>{label}</Text>
    </View>
  );
}

export const money = (n, cur) => (n === null || n === undefined || n === '' ? '—' : `${cur ? `${cur} ` : ''}${Number(n).toLocaleString()}`);

export const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  content: { padding: spacing.xl },
  tabRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs, marginBottom: spacing.lg },
  card: { ...glassCard, padding: spacing.lg, marginTop: spacing.sm, flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  cardTitle: { fontFamily: fonts.sansBold, fontSize: 13, color: colors.textPrimary },
  cardMeta: { fontFamily: fonts.mono, fontSize: 10, color: colors.textMuted, marginTop: 2 },
  emptyText: { fontFamily: fonts.sans, fontSize: 12, color: colors.textMuted, marginTop: spacing.md },
  noteText: { fontFamily: fonts.sans, fontSize: 11, color: colors.textMuted, lineHeight: 16 },
  error: { fontFamily: fonts.sans, fontSize: 11, color: colors.danger, marginTop: spacing.sm },
  chip: { borderWidth: 1, borderColor: colors.border, borderRadius: radius.full, paddingHorizontal: spacing.md, paddingVertical: spacing.xs },
  chipActive: { backgroundColor: 'rgba(0,242,254,0.1)', borderColor: 'rgba(0,242,254,0.3)' },
  chipText: { fontFamily: fonts.sansMedium, fontSize: 11, color: colors.textSecondary },
  chipTextActive: { color: colors.cyan },
  badge: { borderWidth: 1, borderRadius: radius.full, paddingHorizontal: spacing.sm, paddingVertical: 2 },
  badgeText: { fontFamily: fonts.monoBold, fontSize: 8, letterSpacing: 0.4, textTransform: 'uppercase' },
  input: {
    fontFamily: fonts.sans, fontSize: 13, color: colors.textPrimary, backgroundColor: 'rgba(255,255,255,0.03)',
    borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, paddingHorizontal: spacing.md, paddingVertical: spacing.sm, marginBottom: spacing.xs,
  },
  statRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginBottom: spacing.md },
  stat: { ...glassCard, paddingVertical: spacing.md, paddingHorizontal: spacing.md, minWidth: '30%', flexGrow: 1 },
  statValue: { fontFamily: fonts.monoBold, fontSize: 18, color: colors.textPrimary },
  statLabel: { fontFamily: fonts.sans, fontSize: 10, color: colors.textMuted, marginTop: 2 },
  detail: { borderLeftWidth: 2, borderLeftColor: 'rgba(0,242,254,0.3)', marginLeft: spacing.sm, paddingLeft: spacing.md, paddingVertical: spacing.sm },
  detailRow: { marginBottom: spacing.xs },
  detailLabel: { fontFamily: fonts.monoBold, fontSize: 9, color: colors.textMuted, textTransform: 'uppercase', letterSpacing: 0.4 },
  detailValue: { fontFamily: fonts.sans, fontSize: 12, color: colors.textPrimary, lineHeight: 17 },
  actionRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  actionBtn: { borderWidth: 1, borderColor: 'rgba(0,242,254,0.4)', borderRadius: radius.md, paddingHorizontal: spacing.md, paddingVertical: spacing.sm, minHeight: 40, justifyContent: 'center' },
  actionDanger: { borderColor: colors.danger },
  actionText: { fontFamily: fonts.sansMedium, fontSize: 12, color: colors.cyan },
  okText: { fontFamily: fonts.sans, fontSize: 11, color: colors.success, marginTop: spacing.sm },
});
