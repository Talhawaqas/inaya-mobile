// src/screens/business/FinancialScreen.js
//
// Financial Services OS and Private Capital OS on mobile (Business Workspace
// gap closure, Batch 4). One screen for both verticals, like the web
// FinancialView.js: shared tabs (funds, entities, counterparties, investment
// committee) plus private-capital tabs (deals, portfolio, fundraising,
// exits). Every list uses the same /api/orgs/financial/* and
// /api/orgs/private-capital/* routes as the web. Tap a row for its details;
// committee cases can be moved along and voted on, and deals moved between
// pipeline stages, from the phone. Creating records and valuations stays on the web.

import React, { useEffect, useState } from 'react';
import { View, Text, ScrollView } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, spacing } from '../../theme';
import { Chip, RemoteList, Summary, money, date10, words, styles } from './VerticalList';

export default function FinancialScreen({ route, navigation }) {
  const { orgId, orgName, vertical } = route.params;
  const insets = useSafeAreaInsets();
  const isPrivateCapital = vertical === 'private_capital';
  const [tab, setTab] = useState(isPrivateCapital ? 'deals' : 'funds');
  const [changed, setChanged] = useState(0);
  const bump = () => setChanged((n) => n + 1);

  useEffect(() => { navigation.setOptions({ title: `${orgName} · ${isPrivateCapital ? 'Private Capital OS' : 'Financial OS'}` }); }, [navigation, orgName, isPrivateCapital]);

  const tabs = [
    ...(isPrivateCapital ? [['deals', 'Deals'], ['portfolio', 'Portfolio'], ['fundraising', 'Fundraising'], ['exits', 'Exits']] : []),
    ['funds', 'Funds'], ['entities', 'Entities'], ['counterparties', 'Counterparties'], ['committee', 'Committee'],
  ];

  return (
    <ScrollView style={styles.root} contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + spacing.xxxl }]}>
      {isPrivateCapital ? (
        <Summary orgId={orgId} path="private-capital/deals" reloadKey={changed} stats={(d) => {
          const deals = d.deals || [];
          const by = (st) => deals.filter((x) => st.includes(x.stage)).length;
          return [['Deals', deals.length], ['In diligence', by(['DILIGENCE'])], ['At term sheet or later', by(['TERM_SHEET', 'NEGOTIATION', 'CLOSING'])], ['Invested', by(['PORTFOLIO']), colors.success], ['Passed', by(['PASSED']), colors.textMuted]];
        }} />
      ) : (
        <Summary orgId={orgId} path="financial/ic-cases" reloadKey={changed} stats={(d) => {
          const cases = d.cases || [];
          const by = (st) => cases.filter((x) => st.includes(x.status)).length;
          return [['Committee cases', cases.length], ['Awaiting vote', by(['IC_SCHEDULED']), by(['IC_SCHEDULED']) ? '#f59e0b' : undefined], ['In review', by(['SUBMITTED', 'UNDER_RESEARCH', 'COMPLIANCE_REVIEW', 'RISK_REVIEW'])], ['Approved', by(['APPROVED', 'APPROVED_WITH_CONDITIONS', 'EXECUTED', 'MONITORING']), colors.success]];
        }} />
      )}
      <View style={styles.tabRow}>
        {tabs.map(([k, l]) => <Chip key={k} label={l} active={tab === k} onPress={() => setTab(k)} />)}
      </View>
      {tab === 'funds' && (
        <RemoteList orgId={orgId} path="financial/funds" listKey="funds" searchable
          title={(f) => f.shortName || f.legalName} meta={(f) => [f.fundType, f.strategy, f.baseCurrency, f.domicile].filter(Boolean).join(' · ')}
          badge={(f) => f.status} empty="No funds yet." />
      )}
      {tab === 'entities' && (
        <RemoteList orgId={orgId} path="financial/entities" listKey="entities" searchable
          title={(e) => e.name} meta={(e) => e.type} badge={(e) => e.status} empty="No entities yet." />
      )}
      {tab === 'counterparties' && (
        <RemoteList orgId={orgId} path="financial/counterparties" listKey="counterparties" searchable
          title={(c) => c.name} meta={(c) => `${c.type || '—'} · risk ${c.riskRating || '—'}${c.renewalDate ? ` · renews ${String(c.renewalDate).slice(0, 10)}` : ''}`}
          badge={(c) => c.onboardingStatus} empty="No counterparties yet." />
      )}
      {tab === 'committee' && (
        <RemoteList orgId={orgId} path="financial/ic-cases" listKey="cases"
          title={(c) => c.opportunity} meta={(c) => `${c.proposedPosition || ''}${c.proposedAllocation ? ` · allocation ${c.proposedAllocation}` : ''}`}
          badge={(c) => c.status} empty="No investment committee cases." onChanged={bump}
          details={(c) => [
            ['Proposed position', c.proposedPosition], ['Allocation', c.proposedAllocation],
            ['Committee', (c.committeeMembers || []).join(', ')], ['Conflicts declared', (c.conflicts || []).length || null],
            ['Created', `${date10(c.createdAt) || ''} by ${c.createdByEmail || '—'}`],
          ]}
          actions={(c) => [
            ...(c.status === 'IC_SCHEDULED' ? [
              ['approve', 'Vote: approve'], ['approveWithConditions', 'Approve with conditions', { note: 'required', noteField: 'conditions' }], ['defer', 'Defer'], ['reject', 'Reject', { danger: true }],
            ].map(([outcome, label, extra]) => ({ label, path: `financial/ic-cases/${c._id}/decision`, body: { outcome }, confirm: `Record the committee's decision: ${label.replace('Vote: ', '')}?`, ...extra })) : []),
            ...(IC_NEXT[c.status] || []).map(([action, label, extra]) => ({ label, method: 'PATCH', path: 'financial/ic-cases', body: { caseId: c._id, action }, note: 'optional', ...extra })),
          ]} />
      )}
      {tab === 'deals' && (
        <RemoteList orgId={orgId} path="private-capital/deals" listKey="deals" searchable
          title={(d) => d.company} meta={(d) => [d.sector, d.round, d.checkSize ? `check ${money(d.checkSize)}` : null, d.nextAction ? `next: ${d.nextAction}` : null].filter(Boolean).join(' · ')}
          badge={(d) => d.stage} empty="No deals in the pipeline." onChanged={bump}
          details={(d) => [
            ['Founder', d.founder], ['Valuation', d.valuation != null ? money(d.valuation) : null], ['Ownership target', d.ownershipTarget != null ? `${d.ownershipTarget}%` : null],
            ['Probability', d.probability != null ? `${d.probability}%` : null], ['Lead', d.leadEmail], ['Partner', d.partnerEmail],
            ['Source', [d.dealSource, d.referralSource].filter(Boolean).join(' · ')], ['Co-investors', (d.coInvestors || []).join(', ')], ['Next action', d.nextAction],
          ]}
          actions={(d) => (d.stage === 'PORTFOLIO' ? [] : d.stage === 'PASSED'
            ? [{ label: 'Reopen', method: 'PATCH', path: 'private-capital/deals', body: { dealId: d._id, action: 'reopen' }, note: 'optional' }]
            : [
              { label: 'Next stage', method: 'PATCH', path: 'private-capital/deals', body: { dealId: d._id, action: 'advance' }, note: 'optional' },
              { label: 'Previous stage', method: 'PATCH', path: 'private-capital/deals', body: { dealId: d._id, action: 'regress' }, note: 'optional' },
              { label: 'Pass', method: 'PATCH', path: 'private-capital/deals', body: { dealId: d._id, action: 'pass' }, note: 'optional', danger: true, confirm: `Pass on ${d.company}?` },
            ])} />
      )}
      {tab === 'portfolio' && (
        <RemoteList orgId={orgId} path="private-capital/portfolio-companies" listKey="portfolioCompanies" searchable
          title={(p) => p.name} meta={(p) => [p.sector, p.geography].filter(Boolean).join(' · ')}
          badge={(p) => p.status} empty="No portfolio companies yet." />
      )}
      {tab === 'fundraising' && (
        <RemoteList orgId={orgId} path="private-capital/fundraising" listKey="prospects" searchable
          title={(p) => p.legalName} meta={(p) => `target ${money(p.targetCommitment)}${p.source ? ` · ${p.source}` : ''}`}
          badge={(p) => p.stage} empty="No fundraising prospects." />
      )}
      {tab === 'exits' && (
        <RemoteList orgId={orgId} path="private-capital/exits" listKey="exits"
          title={(e) => `${String(e.exitType || 'Exit').replace(/_/g, ' ')}`} meta={(e) => `${(e.bids || []).length} bid(s)${e.distributionAmount ? ` · distribution ${money(e.distributionAmount)}` : ''}`}
          badge={(e) => e.status} empty="No exits yet." />
      )}
      <Text style={[styles.noteText, { marginTop: spacing.lg }]}>Tap a row to open it. Creating records, valuations and turning a closed deal into a portfolio company are done in the web Business Workspace.</Text>
    </ScrollView>
  );
}

// Committee case steps other than the vote (same rules as the server's IC_CASE_TRANSITIONS).
const IC_NEXT = {
  DRAFT: [['submit', 'Submit'], ['withdraw', 'Withdraw', { danger: true, confirm: 'Withdraw this case?' }]],
  SUBMITTED: [['startResearch', 'Start research'], ['withdraw', 'Withdraw', { danger: true, confirm: 'Withdraw this case?' }]],
  UNDER_RESEARCH: [['submitForComplianceReview', 'To compliance review'], ['withdraw', 'Withdraw', { danger: true, confirm: 'Withdraw this case?' }]],
  COMPLIANCE_REVIEW: [['submitForRiskReview', 'To risk review'], ['withdraw', 'Withdraw', { danger: true, confirm: 'Withdraw this case?' }]],
  RISK_REVIEW: [['scheduleIC', 'Schedule committee'], ['withdraw', 'Withdraw', { danger: true, confirm: 'Withdraw this case?' }]],
  IC_SCHEDULED: [['withdraw', 'Withdraw', { danger: true, confirm: 'Withdraw this case?' }]],
  DEFERRED: [['resumeFromDeferral', 'Back to committee']],
  APPROVED: [['execute', 'Mark executed']],
  APPROVED_WITH_CONDITIONS: [['execute', 'Mark executed']],
  EXECUTED: [['beginMonitoring', 'Start monitoring']],
  MONITORING: [['close', 'Close']],
};
