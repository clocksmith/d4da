/** Test-only hostile provider. Production code and the correctness oracle stay unchanged. */
export async function installJobFaults(page) {
  await page.evaluate(async () => {
    const identity = await new Promise((resolve, reject) => {
      const open = indexedDB.open('d4da-signing-identity-v1', 1);
      open.onerror = () => reject(open.error);
      open.onsuccess = () => {
        const database = open.result, read = database.transaction('keys').objectStore('keys').get('current');
        read.onsuccess = () => { database.close(); resolve(read.result); }; read.onerror = () => reject(read.error);
      };
    });
    if (!identity?.privateKey) throw new Error('Qualification provider identity is absent');
    const canonical = (value, locale = false) => {
      if (!value || typeof value !== 'object') return JSON.stringify(value);
      if (Array.isArray(value)) return '[' + value.map(v => canonical(v, locale)).join(',') + ']';
      const keys = locale ? Object.keys(value).sort((a, b) => a.localeCompare(b)) : Object.keys(value).sort();
      return '{' + keys.map(key => JSON.stringify(key) + ':' + canonical(value[key], locale)).join(',') + '}';
    };
    const hash = async (value, locale = false) => 'sha256:' + Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',
      new TextEncoder().encode(canonical(value, locale)))), b => b.toString(16).padStart(2, '0')).join('');
    const sign = async (payload, signatureDomain) => btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.sign(
      { name: 'ECDSA', hash: 'SHA-256' }, identity.privateKey, new TextEncoder().encode(canonical({ signatureDomain, payload }))))));
    const original = RTCDataChannel.prototype.send;
    window.__roomJobFault = { mode: null, count: 0, errors: [], messages: [], channels: new Set(), disconnectedAssignments: [] };
    const post = Worker.prototype.postMessage;
    Worker.prototype.postMessage = function (...args) {
      const data = args[0], fault = window.__roomJobFault;
      const result = post.apply(this, args);
      if (fault.mode === 'drop-provider' && data?.kind === 'execute' && data.binding?.assignmentHash) {
        fault.disconnectedAssignments.push(data.binding.assignmentHash);
        for (const channel of fault.channels) channel.close();
      }
      return result;
    };
    RTCDataChannel.prototype.send = function (data) {
      const fault = window.__roomJobFault;
      fault.channels.add(this);
      let message;
      try { message = typeof data === 'string' ? JSON.parse(data) : null; } catch { /* Other transport traffic passes unchanged. */ }
      if (!fault.mode || fault.mode === 'drop-provider' || message?.peerControlVersion !== 'reploid_peer_control/v1' || message.type !== 'execution_result' || !message.body.receipt) {
        return original.call(this, data);
      }
      fault.count++; fault.messages.push(message);
      if (fault.mode === 'drop-result') return;
      void (async () => {
        const receipt = message.body.receipt, output = receipt.forecast.output;
        output.point[0] += 1000; output.quantiles[0] = output.quantiles[0].map(value => value + 1000);
        if (fault.mode === 'signed-disagreement') {
          const evidence = receipt.forecast.executionReceipt;
          evidence.outputHash = await hash({ horizon: output.point.length, quantileLevels: [0.1, 0.5, 0.9], layout: 'time-quantile', values: output.quantiles.flat() }, true);
          const { receiptDigest, ...executionPayload } = evidence;
          evidence.receiptDigest = await hash(executionPayload, true); receipt.dopplerProviderReceipt = structuredClone(evidence);
          receipt.outputHash = await hash(output); receipt.transcriptHash = await hash(receipt.forecast);
          const { providerSignature, requesterAcceptance, verifierDecision, ledgerEffects, ...receiptPayload } = receipt;
          receipt.providerSignature = await sign(receiptPayload, 'poolday.provider_receipt.v1');
        }
        const { signature, messageHash, ...messagePayload } = message;
        message.messageHash = await hash(messagePayload); message.signature = await sign(messagePayload, 'poolday.peer_message.v1');
        original.call(this, canonical(message));
      })().catch(error => fault.errors.push(String(error)));
    };
  });
}
