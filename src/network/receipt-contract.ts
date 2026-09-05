import type { TransferReceipt, Signature } from '../catalog/types';
import { canonicalize, getSigningIdentity, signRecord, verifyRecord } from '../lib/signed-record';

export function receiptPayload(receipt: Omit<TransferReceipt, 'signature'>) {
  return { id: receipt.id, dataHash: receipt.dataHash, feedId: receipt.feedId, from: receipt.from,
    to: receipt.to, sizeBytes: receipt.sizeBytes, timestamp: receipt.timestamp };
}

export function walletReceiptMessage(receipt: Omit<TransferReceipt, 'signature'>): string {
  return canonicalize({ schema: 'd4da.wallet-transfer/v2', payload: receiptPayload(receipt) });
}

export async function signCustodyReceipt(receipt: Omit<TransferReceipt, 'signature'>): Promise<TransferReceipt> {
  const proof = await signRecord('d4da.peer-transfer/v1', receiptPayload(receipt), await getSigningIdentity());
  return { ...receipt, signature: proof.signature as Signature, signatureKind: 'peer-p256', custodyProof: proof };
}

export async function verifyCustodyReceipt(receipt: TransferReceipt): Promise<boolean> {
  return receipt.signatureKind === 'peer-p256' && !!receipt.custodyProof &&
    receipt.signature === receipt.custodyProof.signature &&
    canonicalize(receiptPayload(receipt)) === canonicalize(receipt.custodyProof.payload) &&
    await verifyRecord(receipt.custodyProof, 'd4da.peer-transfer/v1');
}
