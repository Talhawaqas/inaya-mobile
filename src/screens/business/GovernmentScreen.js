// src/screens/business/GovernmentScreen.js
//
// Government OS on mobile (Business Workspace gap closure, Batch 4): cases
// and citizen records, read through the same vertical-locked
// /api/orgs/government/* routes the web GovernmentView.js uses — the server
// applies Government OS access and record classification, so a member
// without access gets its real message here too. Tap a case to see it and
// move it along (assign, start, submit, resolve, close, reopen, with a note);
// opening cases and the policy knowledge base stay on the web.

import React, { useEffect, useState } from 'react';
import { View, Text, ScrollView } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, spacing } from '../../theme';
import { Chip, RemoteList, Summary, date10, words, styles } from './VerticalList';

export default function GovernmentScreen({ route, navigation }) {
  const { orgId, orgName } = route.params;
  const insets = useSafeAreaInsets();
  const [tab, setTab] = useState('cases');
  const [changed, setChanged] = useState(0);

  useEffect(() => { navigation.setOptions({ title: `${orgName} · Government OS` }); }, [navigation, orgName]);

  return (
    <ScrollView style={styles.root} contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + spacing.xxxl }]}>
      <Summary orgId={orgId} path="government/dashboard" reloadKey={changed} stats={(d) => [
        ['Open cases', d.operations?.openCases],
        ['All cases', d.operations?.totalCases],
        ['Urgent', d.operations?.casesByPriority?.urgent, d.operations?.casesByPriority?.urgent ? colors.danger : undefined],
        ['Avg days to resolve', d.operations?.avgResolutionDays ?? '—'],
        ['Citizen records', d.operations?.totalCitizenRecords],
        ['Audit chain', d.security?.auditChainStatus, d.security?.auditChainStatus === 'COMPROMISED' ? colors.danger : undefined],
      ]} />
      <View style={styles.tabRow}>
        <Chip label="Cases" active={tab === 'cases'} onPress={() => setTab('cases')} />
        <Chip label="Citizen records" active={tab === 'records'} onPress={() => setTab('records')} />
      </View>
      {tab === 'cases' && (
        <RemoteList orgId={orgId} path="government/cases" listKey="cases" searchable
          title={(c) => c.title} meta={(c) => `${String(c.category || '—').replace(/_/g, ' ')} · priority ${c.priority || '—'}`}
          badge={(c) => c.status} empty="No cases you can see."
          onChanged={() => setChanged((n) => n + 1)}
          details={(c) => [
            ['Description', c.description], ['Department', c.department], ['Owner', c.ownerEmail], ['Opened', date10(c.createdAt)],
            ['Opened by', c.createdByEmail], ['Resolved', date10(c.resolvedAt)],
            ['Latest updates', (c.timeline || []).slice(-3).reverse().map((t) => `${date10(t.at)} ${words(t.event)}${t.note ? `: ${t.note}` : ''}`).join('\n')],
          ]}
          actions={(c) => (CASE_NEXT[c.status] || []).map(([action, label, extra]) => ({ label, path: `government/cases/${c._id}/transition`, body: { action }, note: 'optional', ...extra }))} />
      )}
      {tab === 'records' && (
        <RemoteList orgId={orgId} path="government/citizen-records" listKey="records" searchable
          title={(r) => r.legalName} meta={(r) => `${r.department || '—'} · ${r.classification || 'unclassified'}`}
          badge={(r) => r.status} empty="No citizen records you can see." />
      )}
      <Text style={[styles.noteText, { marginTop: spacing.lg }]}>Tap a case to open it. Opening new cases, choosing an owner and the policy knowledge base are in the web Business Workspace.</Text>
    </ScrollView>
  );
}

// What can happen next from each case state (same rules as the server's CASE_TRANSITIONS).
const CASE_NEXT = {
  OPEN: [['assign', 'Mark assigned']],
  ASSIGNED: [['start', 'Start work']],
  IN_PROGRESS: [['submitForReview', 'Send for review']],
  PENDING_REVIEW: [['resolve', 'Resolve', { confirm: 'Mark this case resolved?' }], ['returnToProgress', 'Send back']],
  RESOLVED: [['close', 'Close', { confirm: 'Close this case?' }], ['reopen', 'Reopen']],
};
