import { describe, expect, it } from 'vitest';
import { createWalletClient, custom, type WalletClient } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { address, feedId, hash } from '../../catalog/types';
import { createTransferReceipt, signReceipt, verifyTransferReceipt } from '../receipts';
import { signCustodyReceipt, verifyCustodyReceipt, walletReceiptMessage } from '../receipt-contract';
import { createReceiptMessage } from '../transfer';

describe('composed transfer signatures', () => {
  const account = privateKeyToAccount('0x' + '01'.repeat(32) as `0x${string}`);
  const input = () => createTransferReceipt({ dataHash: hash('a'.repeat(64)), feedId: feedId('00000000-0000-4000-8000-000000000001'),
    from: address('0x' + '02'.repeat(20)), to: address(account.address), sizeBytes: 256 });
  it('uses one canonical wallet message across the transfer and verifier boundaries', async () => {
    const receipt = input();
    expect(createReceiptMessage(receipt)).toBe(walletReceiptMessage(receipt));
    const wallet = createWalletClient({ account, transport: custom({ request: async () => { throw new Error('Local signing must not use RPC'); } }) });
    const signed = await signReceipt(receipt, wallet);
    expect(signed.ok).toBe(true);
    if (!signed.ok) throw signed.error;
    expect(await verifyTransferReceipt(signed.value)).toEqual({ ok: true, value: true });
    expect(await verifyTransferReceipt({ ...signed.value, sizeBytes: 257 })).toEqual({ ok: true, value: false });
  });
  it('refuses an empty signature from the wallet', async () => {
    const wallet = { account, signMessage: async () => '' } as unknown as WalletClient;
    expect((await signReceipt(input(), wallet)).ok).toBe(false);
  });
  it('answers false, not an error, for a receipt nobody signed', async () => {
    expect(await verifyTransferReceipt(input())).toEqual({ ok: true, value: false });
  });
  it('verifies wallet-free custody without making it a settlement authorization', async () => {
    const signed = await signCustodyReceipt(input());
    expect(signed.signature.length).toBeGreaterThan(0);
    expect(await verifyCustodyReceipt(signed)).toBe(true);
    expect(await verifyCustodyReceipt({ ...signed, sizeBytes: 257 })).toBe(false);
    expect(await verifyTransferReceipt(signed)).toEqual({ ok: true, value: false });
  });
});
