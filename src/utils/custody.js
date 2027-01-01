// src/utils/custody.js
//
// Shared Custody contract + IPFS pinning/fetching helpers, extracted out of
// StorageDashboardScreen.js so the Upload/Download/My Files screens (split
// apart for the V2 UI's dedicated action-grid routing) don't each duplicate
// the same contract wiring.

import { clearWalletPass } from './walletPass';
import { ethers } from 'ethers';

// Same Custody address/ABI fragment the SDK and the web dApp both use.
export const CUSTODY_ADDRESS = '0x7F5E6cF1353beEE4fc19FD46Dd6EaD0B3895a888';
export const custodyInterface = new ethers.Interface([
  'function batchRegisterAssets(bytes32[] fileHashes, uint256[] fileSizes, string[] shardACIDs, string[] shardBCIDs) external',
]);

// InayaProofRegistry — redeployed 2026-08-17 (see contracts/InayaProofRegistry.sol) to fix a
// front-running gap; registerMerkleRoot now cross-checks the caller against
// CUSTODY_ADDRESS's own assets(fileHash).owner, so this must always point at whichever
// ProofRegistry deployment is paired with CUSTODY_ADDRESS above — the two are not
// independently swappable.
export const PROOF_REGISTRY_ADDRESS = '0xEdF431857e92A00420444F27Ad105278b21CEBcB';
export const proofRegistryInterface = new ethers.Interface([
  'function registerMerkleRoot(bytes32 _fileHash, bytes32 _merkleRoot, uint256 _chunkCount, address _node) external',
]);

// Same BNB Testnet RPC WalletProvider.js uses for the wallet bridge — reading
// assets(bytes32) is a plain view call, so retrieval deliberately uses its own
// plain ethers.JsonRpcProvider instead of going through the connected wallet
// at all. There's no private key on this device to construct an ethers.Wallet
// with (MetaMask Mobile holds it), and MetaMask Connect Multichain's
// invokeMethod requires an active session even for reads — a public RPC read
// needs neither.
export const RPC_URL = 'https://data-seed-prebsc-1-s1.binance.org:8545';
const CUSTODY_READ_ABI = ['function assets(bytes32) view returns (address owner, string shardACID, string shardBCID, uint256 timestamp)'];

// The storage fee is taken when the upload is registered. Without enough of the fee token the contract refuses it, after
// the file was already sent. Same rule and the same approved wording as the website (inaya-network-dapp/src/lib/uploadChecklist.js).
const FEE_TOKENS = [
  { label: 'Mock USDT', feeFn: 'usdtFeePerGB', address: '0x6f16E2d169B5F2c7141c2b46dD864f8daE01745D' },
  { label: '$INAYA', feeFn: 'inayaFeePerGB', address: '0x3966a3378c8d9e6bb34dd0b8458eef4b878ce94e' },
];
const FEE_READ_ABI = ['function usdtFeePerGB() view returns (uint256)', 'function inayaFeePerGB() view returns (uint256)'];
const BALANCE_ABI = ['function balanceOf(address) view returns (uint256)'];
const FEE_RPC_URL = 'https://bsc-testnet-rpc.publicnode.com';
const FEE_CHECK_TIMEOUT_MS = 8000;

// A token amount (18 decimals, BigInt) as a short plain number. `up` rounds up, so the amount asked for is always enough.
function plainAmount(wei, up) {
  let v = BigInt(wei);
  const digits = v.toString().length;
  if (digits > 4) {
    const unit = 10n ** BigInt(Math.min(digits - 4, 14));
    v = (up && v % unit ? v / unit + 1n : v / unit) * unit;
  }
  const whole = v / 10n ** 18n;
  const part = (v % 10n ** 18n).toString().padStart(18, '0').replace(/0+$/, '');
  return part ? `${whole}.${part}` : String(whole);
}

/** The line to show when the wallet can't pay for this upload, or '' when it can (or the chain can't be read in time). */
export async function missingUploadFee(walletAddress, sizeBytes) {
  const provider = new ethers.JsonRpcProvider(FEE_RPC_URL, 97, { staticNetwork: true });
  let timer;
  try {
    const custody = new ethers.Contract(CUSTODY_ADDRESS, FEE_READ_ABI, provider);
    const reads = Promise.all(FEE_TOKENS.map(async (t) => {
      const [perGB, balance] = await Promise.all([
        custody[t.feeFn](),
        new ethers.Contract(t.address, BALANCE_ABI, provider).balanceOf(walletAddress),
      ]);
      return { label: t.label, needed: (BigInt(sizeBytes) * perGB) / 1073741824n, balance };
    }));
    const timeout = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('timed out')), FEE_CHECK_TIMEOUT_MS); });
    const short = (await Promise.race([reads, timeout])).find((t) => t.needed > 0n && t.balance < t.needed);
    if (!short) return '';
    return `You need ${plainAmount(short.needed, true)} ${short.label} for this upload, but your wallet has ${plainAmount(short.balance, false)}. Get free test tokens from the Faucet, then try again.`;
  } catch (err) {
    console.warn('Fee balance check skipped:', err?.message);
    return '';
  } finally {
    clearTimeout(timer);
    provider.destroy();
  }
}

export function getReadOnlyCustody() {
  const provider = new ethers.JsonRpcProvider(RPC_URL);
  return new ethers.Contract(CUSTODY_ADDRESS, CUSTODY_READ_ABI, provider);
}

// Mirrors InayaKernel's own defaultFetchShard() — the pinning route
// (api/upload/route.js) stores { shard, element } as the pinned JSON, so
// retrieval reads back the same `.shard` field.
// Gateways in order of speed (SQA 17 Nov 2026: Filebase's served both Pinata- and Filebase-held shards in
// 0.5-0.8 s; Pinata's took 4-5 s). Same order as the website (inaya-network-dapp/src/lib/ipfsGateways.js).
const IPFS_GATEWAYS = ['https://ipfs.filebase.io/ipfs/', 'https://gateway.pinata.cloud/ipfs/'];

export async function fetchShardFromIPFS(cid) {
  let lastError;
  for (const base of IPFS_GATEWAYS) {
    try {
      const res = await fetch(`${base}${cid}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();
      if (typeof json?.shard !== 'string') throw new Error('not a shard');
      return json.shard;
    } catch (err) {
      lastError = err;
    }
  }
  throw new Error(`Failed to fetch shard ${cid} (${lastError?.message || 'unknown error'})`);
}

export const MIME_EXTENSIONS = { 'image/png': 'png', 'image/jpeg': 'jpg', 'application/pdf': 'pdf', 'text/plain': 'txt' };

// Reuses the SAME /api/upload route the web dApp already calls to pin
// shards to Pinata — no separate mobile-specific pinning setup needed.
// Payload keys (encryptedShard/elementTag) must match src/app/api/upload/route.js
// exactly, same as the web dApp's own call in page.js — the route destructures
// those specific names, not shard/tag. www. avoids a redirect hop off the apex
// domain (inayanetwork.com -> www.inayanetwork.com).
// walletPass: the x-inaya-wallet-auth header value from utils/walletPass.js (the website requires it since 8 Dec 2026).
export async function pinShardToIPFS(shardContent, filename, tag, walletAddress, walletPass) {
  const res = await fetch('https://www.inayanetwork.com/api/upload', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-inaya-wallet-auth': walletPass || '' },
    body: JSON.stringify({ encryptedShard: shardContent, filename, elementTag: tag, walletAddress }),
  });
  const data = await res.json();
  // A refused daily pass (e.g. this phone's clock is off) is dropped so the next try signs a fresh one.
  if (res.status === 401 && data.code === 'WALLET_SIGNATURE_REQUIRED') await clearWalletPass(walletAddress);
  if (!res.ok || data.error) throw new Error(data.error || data.pinata || `Pinning failed for shard ${tag} (HTTP ${res.status})`);
  return data.IpfsHash;
}
