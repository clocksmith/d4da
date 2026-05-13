// core/effects/handlers/devices.js
//
// Hardware I/O: Bluetooth.Connect/Read/Write, NFC.Read/Write, USB.Open,
// Serial.Open, HID.Open, MIDI.Open. Each fails fast when the underlying
// browser API is unavailable; pairing dialogs are the per-call consent
// gate enforced by the browser.

import { base64ToBytes, bytesToBase64 } from "../../util/base64.js";

function getNav(navInjected) {
  return navInjected || (typeof navigator !== "undefined" ? navigator : null);
}

export function makeBluetoothConnectHandler({ navigator: navInjected = null } = {}) {
  return async (eff) => {
    const nav = getNav(navInjected);
    if (!nav?.bluetooth?.requestDevice) return { ok: false, error: { code: "bluetooth.unavailable", message: "Bluetooth.Connect: navigator.bluetooth unavailable" } };
    const filter = eff?.args?.deviceFilter || {};
    const reqFilters = filter.services ? [{ services: filter.services }] : [];
    const opts = reqFilters.length ? { filters: reqFilters, optionalServices: filter.services } : { acceptAllDevices: true };
    const device = await nav.bluetooth.requestDevice(opts);
    const server = await device.gatt?.connect();
    return { ok: true, deviceId: device.id, name: device.name || null, connected: !!server };
  };
}

export function makeBluetoothReadHandler({ navigator: navInjected = null } = {}) {
  return async (eff) => {
    const nav = getNav(navInjected);
    if (!nav?.bluetooth?.requestDevice) return { ok: false, error: { code: "bluetooth.unavailable", message: "Bluetooth.Read: navigator.bluetooth unavailable" } };
    const args = eff?.args || {};
    const device = await nav.bluetooth.requestDevice({ filters: [{ services: [args.serviceId] }] });
    const server = await device.gatt.connect();
    const service = await server.getPrimaryService(args.serviceId);
    const ch = await service.getCharacteristic(args.characteristicId);
    const view = await ch.readValue();
    const bytes = new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
    return { ok: true, valueBase64: bytesToBase64(bytes), bytes: bytes.byteLength };
  };
}

export function makeBluetoothWriteHandler({ navigator: navInjected = null } = {}) {
  return async (eff) => {
    const nav = getNav(navInjected);
    if (!nav?.bluetooth?.requestDevice) return { ok: false, error: { code: "bluetooth.unavailable", message: "Bluetooth.Write: navigator.bluetooth unavailable" } };
    const args = eff?.args || {};
    const device = await nav.bluetooth.requestDevice({ filters: [{ services: [args.serviceId] }] });
    const server = await device.gatt.connect();
    const service = await server.getPrimaryService(args.serviceId);
    const ch = await service.getCharacteristic(args.characteristicId);
    const bytes = base64ToBytes(String(args.valueBase64 || ""));
    await ch.writeValue(bytes);
    return { ok: true, bytes: bytes.byteLength };
  };
}

export function makeNFCReadHandler({ NDEFReader = null } = {}) {
  return async () => {
    const Reader = NDEFReader || (typeof globalThis.NDEFReader === "function" ? globalThis.NDEFReader : null);
    if (typeof Reader !== "function") return { ok: false, error: { code: "nfc.unavailable", message: "NFC.Read: NDEFReader unavailable" } };
    const reader = new Reader();
    await reader.scan();
    const message = await new Promise((resolve, reject) => {
      reader.onreading = (ev) => resolve(ev.message);
      reader.onreadingerror = (ev) => reject(new Error(String(ev?.message || "NFC read error")));
    });
    return { ok: true, records: (message?.records || []).map((r) => ({ recordType: r.recordType, mediaType: r.mediaType, dataBase64: bytesToBase64(new Uint8Array(r.data?.buffer || [])) })) };
  };
}

export function makeNFCWriteHandler({ NDEFReader = null } = {}) {
  return async (eff) => {
    const Reader = NDEFReader || (typeof globalThis.NDEFReader === "function" ? globalThis.NDEFReader : null);
    if (typeof Reader !== "function") return { ok: false, error: { code: "nfc.unavailable", message: "NFC.Write: NDEFReader unavailable" } };
    const reader = new Reader();
    const args = eff?.args || {};
    const data = base64ToBytes(String(args.messageBase64 || ""));
    await reader.write({ records: [{ recordType: String(args.messageType || "mime"), mediaType: String(args.mime || "application/octet-stream"), data }] });
    return { ok: true, bytes: data.byteLength };
  };
}

export function makeUSBOpenHandler({ navigator: navInjected = null } = {}) {
  return async (eff) => {
    const nav = getNav(navInjected);
    if (!nav?.usb?.requestDevice) return { ok: false, error: { code: "usb.unavailable", message: "USB.Open: navigator.usb unavailable" } };
    const filter = eff?.args?.deviceFilter || {};
    const filters = [];
    if (filter.vendorId != null) filters.push({ vendorId: Number(filter.vendorId) });
    const device = await nav.usb.requestDevice({ filters });
    await device.open();
    return { ok: true, deviceId: device.serialNumber || device.productName || null, productName: device.productName || null };
  };
}

export function makeSerialOpenHandler({ navigator: navInjected = null } = {}) {
  return async () => {
    const nav = getNav(navInjected);
    if (!nav?.serial?.requestPort) return { ok: false, error: { code: "serial.unavailable", message: "Serial.Open: navigator.serial unavailable" } };
    const port = await nav.serial.requestPort();
    await port.open({ baudRate: 9600 });
    return { ok: true, opened: true };
  };
}

export function makeHIDOpenHandler({ navigator: navInjected = null } = {}) {
  return async (eff) => {
    const nav = getNav(navInjected);
    if (!nav?.hid?.requestDevice) return { ok: false, error: { code: "hid.unavailable", message: "HID.Open: navigator.hid unavailable" } };
    const filter = eff?.args?.deviceFilter || {};
    const devices = await nav.hid.requestDevice({ filters: filter.vendorId != null ? [{ vendorId: Number(filter.vendorId) }] : [] });
    const device = devices[0];
    if (!device) return { ok: false, error: { code: "hid.no_device", message: "HID.Open: user did not select a device" } };
    await device.open();
    return { ok: true, productName: device.productName || null, vendorId: device.vendorId };
  };
}

export function makeMIDIOpenHandler({ navigator: navInjected = null } = {}) {
  return async () => {
    const nav = getNav(navInjected);
    if (!nav?.requestMIDIAccess) return { ok: false, error: { code: "midi.unavailable", message: "MIDI.Open: navigator.requestMIDIAccess unavailable" } };
    const access = await nav.requestMIDIAccess();
    const inputs = Array.from(access.inputs?.values?.() || []).map((p) => ({ id: p.id, name: p.name }));
    const outputs = Array.from(access.outputs?.values?.() || []).map((p) => ({ id: p.id, name: p.name }));
    return { ok: true, inputs, outputs };
  };
}
