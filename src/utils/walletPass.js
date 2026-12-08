// src/utils/walletPass.js
//
// Mobile side of the website's wallet read pass (inaya-network-dapp/src/lib/walletReadAuth.js, Security Review
// 8 Dec 2026). The wallet signs ONE message a day; it is kept on the phone and sent as the x-inaya-wallet-auth
// header on upload and faucet requests. Signing moves no funds. The message text must match the website's exactly.

import AsyncStorage from '@react-native-async-storage/async-storage';
import { ethers } from 'ethers';

export const WALLET_PASS_HEADER = 'x-inaya-wallet-auth';
const TTL_MS = 24 * 60 * 60 * 1000;
const REUSE_MARGIN_MS = 30 * 60 * 1000;
const KEY = (a) => `inaya.walletPass.${a}`;
const inflight = new Map();

export function buildWalletPassMessage(address, issuedAt) {
  return [
    'Inaya Wallet Read Access',
    `address: ${String(address).toLowerCase()}`,
    `issuedAt: ${issuedAt}`,
    '',
    'Signing proves you own this wallet so Inaya can show you your own files. It moves no funds and expires after 24 hours.',
  ].join('\n');
}

function encode(obj) {
  return ethers.encodeBase64(ethers.toUtf8Bytes(JSON.stringify(obj))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** Returns the header value, asking the wallet to sign only when no fresh pass is stored. */
export async function getWalletPass(invokeMethod, address) {
  const addr = String(address || '').toLowerCase();
  if (!addr) throw new Error('Connect a wallet first.');
  try {
    const saved = JSON.parse((await AsyncStorage.getItem(KEY(addr))) || 'null');
    if (saved && Date.now() - saved.issuedAt < TTL_MS - REUSE_MARGIN_MS) return saved.header;
  } catch { /* bad cache entry: sign again */ }
  if (inflight.has(addr)) return inflight.get(addr);
  const p = (async () => {
    const issuedAt = Date.now();
    const signature = await invokeMethod({
      method: 'personal_sign',
      params: [ethers.hexlify(ethers.toUtf8Bytes(buildWalletPassMessage(addr, issuedAt))), address],
    });
    const header = encode({ address: addr, issuedAt, signature });
    await AsyncStorage.setItem(KEY(addr), JSON.stringify({ issuedAt, header })).catch(() => {});
    return header;
  })().finally(() => inflight.delete(addr));
  inflight.set(addr, p);
  return p;
}

export async function clearWalletPass(address) {
  await AsyncStorage.removeItem(KEY(String(address || '').toLowerCase())).catch(() => {});
}
