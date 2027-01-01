// src/screens/UploadScreen.js
//
// Dedicated Upload route (split out of the old StorageDashboardScreen so
// the dashboard's action grid has a real destination for this tile) —
// encrypt, shard, pin to IPFS, anchor on-chain.

import React, { useState } from 'react';
import { View, Text, StyleSheet, ScrollView, TextInput } from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';
import { ethers } from 'ethers';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { InayaKernel } from '@inaya-network/custody-sdk';
import { useWallet } from '../providers/WalletProvider';
import { useUploadsHistory } from '../hooks/useUploadsHistory';
import { colors, spacing, radius, fonts } from '../theme';
import GradientButton from '../components/GradientButton';
import BackgroundGlow from '../components/BackgroundGlow';
import { CUSTODY_ADDRESS, custodyInterface, PROOF_REGISTRY_ADDRESS, proofRegistryInterface, pinShardToIPFS, missingUploadFee } from '../utils/custody';
import { buildProofOfStoragePayload } from '../utils/merkle';
import { waitForReceipt } from '../utils/waitForReceipt';
import { qualifyViaUpload } from '../utils/watcherApi';
import { suspendAppLock, resumeAppLock } from '../utils/appLockSuspend';
import { getWalletPass } from '../utils/walletPass';

export default function UploadScreen() {
  const tabBarHeight = useSafeAreaInsets().bottom;
  const { address, isConnected, invokeMethod } = useWallet();
  const { persistUpload } = useUploadsHistory();
  const [passkey, setPasskey] = useState('');
  const [status, setStatus] = useState('');
  const [isUploading, setIsUploading] = useState(false);

  async function handleUpload() {
    if (!isConnected) return;
    if (!passkey) { setStatus('Enter a passkey first.'); return; }

    setIsUploading(true);
    try {
      setStatus('Picking a file...');
      // The native document picker backgrounds the app the same way the
      // Google sign-in browser / MetaMask requests do — without this,
      // AppLockGate re-locks mid-pick and unmounts this whole screen,
      // dropping the typed passkey and the pick itself. See appLockSuspend.js.
      suspendAppLock();
      let result;
      try {
        result = await DocumentPicker.getDocumentAsync({ type: '*/*', copyToCacheDirectory: true });
      } finally {
        resumeAppLock();
      }
      if (result.canceled || !result.assets?.[0]) { setStatus(''); setIsUploading(false); return; }
      const picked = result.assets[0];

      // Before anything is encrypted or sent: can this wallet pay the storage fee?
      const feeLine = await missingUploadFee(address, picked.size ?? 0);
      if (feeLine) { setStatus(feeLine); return; }

      setStatus('Encrypting...');
      // React Native's Blob (from fetch().blob()) has no arrayBuffer(), which the SDK's encryption reads
      // ("undefined is not a function"). Read the bytes with expo-file-system and hand over a Blob-like object.
      const bytes = await new File(picked.uri).bytes();
      const blob = {
        name: picked.name,
        type: picked.mimeType || 'application/octet-stream',
        size: bytes.byteLength,
        arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
      };

      const salt = InayaKernel.generateSecureSalt(16);
      const vaultKey = await InayaKernel.deriveVaultKey({ passkey, salt });
      const sharded = await InayaKernel.disperseAndSlice({ file: blob, encryptionKey: vaultKey });

      setStatus('Confirm the daily sign-in in your wallet...');
      const walletPass = await getWalletPass(invokeMethod, address);
      setStatus('Pinning shards to IPFS...');
      const [cidAlpha, cidBeta] = await Promise.all([
        pinShardToIPFS(sharded.shardAlpha, sharded.filename, 'Alpha', address, walletPass),
        pinShardToIPFS(sharded.shardBeta, sharded.filename, 'Beta', address, walletPass),
      ]);

      const assetIdText = `${sharded.filename}-${Date.now()}`;
      const fileHash = ethers.id(assetIdText);
      const sizeBytes = picked.size ?? 0;

      const data = custodyInterface.encodeFunctionData('batchRegisterAssets', [
        [fileHash], [sizeBytes], [cidAlpha], [cidBeta],
      ]);
      const txParams = { from: address, to: CUSTODY_ADDRESS, data };

      setStatus('Estimating gas...');
      let gasLimit;
      try {
        const estimatedGasHex = await invokeMethod({ method: 'eth_estimateGas', params: [txParams] });
        gasLimit = (BigInt(estimatedGasHex) * 130n) / 100n;
      } catch (gasErr) {
        console.warn('Gas estimation failed, using safety fallback:', gasErr);
        gasLimit = 360000n;
      }

      setStatus('Submitting on-chain registration...');
      const txHash = await invokeMethod({
        method: 'eth_sendTransaction',
        params: [{ ...txParams, gas: ethers.toBeHex(gasLimit) }],
      });

      // Previously this screen declared success the instant the tx was
      // merely SUBMITTED, before confirming it actually mined — a reverted
      // transaction would still show "Uploaded ✅". Waiting for the receipt
      // (StakingScreen.js already does this for its own on-chain actions)
      // fixes that and gives the Watcher Pioneer Program hook below a real
      // proof-of-success to report, not just a hopeful txHash.
      setStatus('Mining registration transaction...');
      await waitForReceipt(invokeMethod, txHash);

      setStatus(`Uploaded — tx ${txHash.slice(0, 14)}...`);
      await persistUpload({ fileHash, filename: sharded.filename, sizeBytes, uploadedAt: Date.now() });

      // --- Register this file's Merkle root on InayaProofRegistry ---
      // Mirrors the web dApp's own page.js: a failure here does NOT roll back the custody
      // registration above — the file is still safely registered/stored either way, it just
      // won't have a proof-of-storage root yet. registerMerkleRoot itself verifies the caller
      // against InayaCustody.assets(fileHash).owner (fixed 2026-08-17), so this only ever
      // succeeds for the wallet that actually owns this fileHash — which is always true here,
      // since `address` is who batchRegisterAssets above just registered it under.
      try {
        setStatus((prev) => `${prev} · Registering Merkle proof root...`);
        // shardAlpha + shardBeta reconstructs the exact original cipherTextString — disperseAndSlice
        // splits it at Math.ceil(length/2), so plain concatenation is lossless.
        const cipherTextString = sharded.shardAlpha + sharded.shardBeta;
        const { root, chunkCount } = buildProofOfStoragePayload(cipherTextString);

        const rootData = proofRegistryInterface.encodeFunctionData('registerMerkleRoot', [
          fileHash, root, chunkCount, ethers.ZeroAddress,
        ]);
        const rootTxHash = await invokeMethod({
          method: 'eth_sendTransaction',
          params: [{ from: address, to: PROOF_REGISTRY_ADDRESS, data: rootData }],
        });
        await waitForReceipt(invokeMethod, rootTxHash);
        setStatus((prev) => `${prev} ✓`);
      } catch (rootErr) {
        console.warn('registerMerkleRoot failed (non-fatal, custody registration already succeeded):', rootErr?.message);
        setStatus((prev) => `${prev} · Proof root registration failed (file is still safely stored)`);
      }

      // Fire-and-forget: never blocks or breaks the upload flow above if
      // this fails, and the backend simply no-ops for wallets that aren't
      // enrolled in the program — see watcherPioneer.js's startSession.
      try {
        const result = await qualifyViaUpload(invokeMethod, address, txHash);
        if (result?.started) setStatus((prev) => `${prev} · Watcher session started 🎉`);
      } catch (watcherErr) {
        console.warn('Watcher Pioneer qualification skipped:', watcherErr?.message);
      }
    } catch (err) {
      console.error('Upload failed:', err);
      setStatus(`${err.message}`);
    } finally {
      setIsUploading(false);
    }
  }

  return (
    <View style={styles.root}>
      <BackgroundGlow />
      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: tabBarHeight + spacing.xl }]}>
        <Text style={styles.title}>Upload a File</Text>
        <Text style={styles.subtitle}>Encrypted client-side. Split before it leaves your device.</Text>

        {!isConnected ? (
          <Text style={styles.hint}>Connect your wallet from the Dashboard tab first.</Text>
        ) : (
          <>
            <TextInput
              style={styles.input}
              placeholder="Encryption passkey (never leaves your device)"
              placeholderTextColor={colors.textMuted}
              secureTextEntry
              value={passkey}
              onChangeText={setPasskey}
            />
            <GradientButton
              title="+ Upload a File"
              onPress={handleUpload}
              disabled={!isConnected}
              loading={isUploading}
            />
          </>
        )}
        {!!status && <Text style={styles.statusText}>{status}</Text>}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  content: { padding: spacing.xl },
  title: { fontSize: 24, fontFamily: fonts.sansExtraBold, color: colors.textPrimary, marginTop: spacing.sm },
  subtitle: { fontSize: 13, fontFamily: fonts.sans, color: colors.textSecondary, marginTop: spacing.xs, marginBottom: spacing.xl },
  hint: { fontFamily: fonts.sans, fontSize: 13, color: colors.textMuted },
  input: {
    backgroundColor: 'rgba(255,255,255,0.03)',
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    color: colors.textPrimary,
    fontFamily: fonts.sans,
    fontSize: 13,
    marginBottom: spacing.md,
  },
  statusText: { color: colors.textSecondary, fontSize: 11, textAlign: 'center', marginTop: spacing.lg, fontFamily: fonts.mono },
});
