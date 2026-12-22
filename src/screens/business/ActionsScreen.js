// src/screens/business/ActionsScreen.js -- ERX on the phone: what waits for this person's decision, the facts, and Approve.
// Uses the same API as the website (/api/orgs/actions). Approving sends the exact version shown here; the server looks at
// the records again and refuses when anything changed. Nothing can be approved from the lock screen. Open shifts offered to
// this person are answered here too.
import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, TouchableOpacity, ScrollView, ActivityIndicator, RefreshControl, Linking } from 'react-native';
import { colors, spacing } from '../../theme';
import { orgFetch, API_BASE } from '../../utils/orgApi';
import { styles } from './MyJobsScreen';

const Lines = ({ title, rows }) => (rows?.length ? <View style={{ marginTop: spacing.md }}><Text style={styles.h}>{title}</Text>{rows.map((t, i) => <Text key={i} style={[styles.muted, { marginBottom: 4 }]}>• {t}</Text>)}</View> : null);
const Button = ({ label, onPress, primary, disabled }) => <TouchableOpacity style={[styles.btn, primary && styles.primary, disabled && { opacity: 0.6 }]} onPress={onPress} disabled={disabled} accessibilityRole="button"><Text style={[styles.btnText, primary && styles.primaryText]}>{label}</Text></TouchableOpacity>;

export default function ActionsScreen({ route, navigation }) {
  const { orgId, actionId } = route.params; return actionId ? <One orgId={orgId} id={actionId} navigation={navigation} /> : <List orgId={orgId} navigation={navigation} />;
}

function List({ orgId, navigation }) {
  const [box, setBox] = useState(null); const [shifts, setShifts] = useState([]); const [err, setErr] = useState(''); const [ok, setOk] = useState(''); const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    try { setBox(await orgFetch(`/api/orgs/actions/inbox?orgId=${orgId}&tab=waiting`)); setErr(''); } catch (e) { setErr(e.message || 'Could not load.'); }
    orgFetch(`/api/orgs/workforce/rota/offers?orgId=${orgId}`).then((d) => setShifts(d.offers || [])).catch(() => setShifts([]));
  }, [orgId]);
  useEffect(() => { load(); return navigation.addListener('focus', load); }, [load, navigation]);
  const answer = async (o, what, slot) => { if (busy) return; setBusy(true); setErr(''); setOk(''); try { await orgFetch(`/api/orgs/workforce/rota/offers/${o.id}/${what}`, { method: 'POST', body: { orgId, slot } }); setOk(what === 'accept' ? 'The shift is yours. It is on the rota.' : 'Thanks for letting us know.'); } catch (e) { setErr(e.message); } finally { setBusy(false); load(); } };
  if (!box && !err) return <View style={styles.center}><ActivityIndicator color={colors.cyan} /></View>;
  return (
    <ScrollView style={styles.page} contentContainerStyle={{ padding: spacing.lg, paddingBottom: 60 }} refreshControl={<RefreshControl refreshing={false} onRefresh={load} tintColor={colors.cyan} />}>
      {!!err && <Text style={styles.error} accessibilityLiveRegion="polite">{err}</Text>}{!!ok && <Text style={[styles.muted, { color: colors.success, marginBottom: spacing.md }]} accessibilityLiveRegion="polite">{ok}</Text>}
      {shifts.map((o) => <View key={o.id} style={styles.card}><Text style={styles.h}>Open shift for you</Text><Text style={styles.jobTitle}>{o.branch}</Text>
        <View style={styles.row}>{o.slots.filter((s) => s.left > 0 && !s.mine).map((s) => <Button key={s.index} primary disabled={busy} onPress={() => answer(o, 'accept', s.index)} label={`Take ${new Date(s.start).toLocaleString([], { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })} – ${new Date(s.end).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`} />)}<Button disabled={busy} onPress={() => answer(o, 'decline')} label="No thanks" /></View></View>)}
      {box && <View style={styles.card}><Text style={styles.h}>Waiting for a decision ({box.counts?.waiting || 0})</Text>{box.stopped && <Text style={styles.warn}>ERX is stopped for the whole company.</Text>}
        {box.items.map((a) => <TouchableOpacity key={a.id} style={styles.job} onPress={() => navigation.push('Actions', { orgId, actionId: a.id })} accessibilityRole="button" accessibilityLabel={a.title}><View style={{ flex: 1 }}><Text style={styles.jobTitle}>{a.title}</Text><Text style={styles.muted}>{a.number} · {a.workflowLabel}</Text>{a.priority === 'URGENT' && <Text style={styles.warn}>Urgent</Text>}</View></TouchableOpacity>)}
        {!box.items.length && <Text style={styles.muted}>Nothing waits for you.</Text>}</View>}
    </ScrollView>
  );
}

function One({ orgId, id, navigation }) {
  const [a, setA] = useState(null); const [err, setErr] = useState(''); const [ok, setOk] = useState(''); const [busy, setBusy] = useState(false);
  const load = useCallback(() => orgFetch(`/api/orgs/actions/${id}?orgId=${orgId}`).then((d) => setA(d.action)).catch((e) => setErr(e.message || 'Could not load.')), [orgId, id]);
  useEffect(() => { load(); }, [load]);
  const approve = async () => {
    if (busy) return; setBusy(true); setErr(''); setOk('');
    try { const d = await orgFetch(`/api/orgs/actions/${id}/approve`, { method: 'POST', body: { orgId, version: a.version, contentHash: a.contentHash } }); setOk(d.duplicate ? `Already done: ${d.receipt?.number}.` : `Done: ${d.receipt?.number}.`); if (d.action) setA(d.action); }
    catch (e) { setErr(e.status ? e.message : 'No connection. Open the action again to see whether it went through.'); load(); } finally { setBusy(false); }
  };
  if (!a) return <View style={styles.center}>{err ? <Text style={styles.error}>{err}</Text> : <ActivityIndicator color={colors.cyan} />}</View>;
  return (
    <ScrollView style={styles.page} contentContainerStyle={{ padding: spacing.lg, paddingBottom: 60 }}>
      {!!err && <Text style={styles.error} accessibilityLiveRegion="polite">{err}</Text>}{!!ok && <Text style={[styles.muted, { color: colors.success, marginBottom: spacing.md }]} accessibilityLiveRegion="polite">{ok}</Text>}
      <View style={styles.card}><Text style={styles.big}>{a.title}</Text><Text style={styles.muted}>{a.summary}</Text><Text style={styles.tiny}>{a.number} · {a.workflowLabel} · {a.stateLabel}</Text>{!!a.outcome?.detail && <Text style={[styles.muted, { marginTop: spacing.sm }]}>{a.outcome.detail}</Text>}</View>
      {a.cautions.map((t, i) => <Text key={i} style={[styles.warn, { marginBottom: spacing.md }]}>{t}</Text>)}{a.missing.map((m, i) => <Text key={i} style={[styles.warn, { marginBottom: spacing.md }]}>{m.text}</Text>)}
      {a.preview && <View style={styles.card}><Lines title="Now" rows={a.preview.before} /><Lines title="After approval" rows={a.preview.after} />{a.preview.message && <View style={{ marginTop: spacing.md }}><Text style={styles.h}>The email to {a.preview.message.to}</Text><Text style={styles.jobTitle}>{a.preview.message.subject}</Text><Text style={styles.muted}>{a.preview.message.text}</Text></View>}</View>}
      {!!a.evidence.length && <View style={styles.card}><Text style={styles.h}>Facts</Text>{a.evidence.map((e, i) => <View key={i} style={{ marginBottom: spacing.sm }}><Text style={styles.jobTitle}>{e.label}: {e.value}</Text>{!!e.detail && <Text style={styles.muted}>{e.detail}</Text>}</View>)}</View>}
      <View style={styles.row}>{a.canApprove && <Button primary disabled={busy} onPress={approve} label={busy ? 'One moment…' : `Approve: ${a.action?.label?.toLowerCase()}${a.action?.amount ? ` for ${a.action.amount}` : ''}`} />}<Button onPress={() => Linking.openURL(`${API_BASE}/business?view=actionInbox&record=${a.id}`)} label="Change or dismiss on the website" /></View>
      {!!a.whyNot && <Text style={styles.muted}>{a.whyNot}</Text>}
    </ScrollView>
  );
}
