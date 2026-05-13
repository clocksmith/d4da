// core/effects/handlers/sensors.js
//
// Generic Sensor API umbrella: Sensor.Motion, Sensor.Orientation,
// Sensor.Magnetometer, Sensor.Light, Sensor.Battery, Sensor.Network,
// Sensor.Idle. All are streaming effects (long-lived event sources) that
// return { ok, stream } and fan reading events out via EffectStream.

import { EffectStream } from "../effect-stream.js";

function buildStream(effectId, type, opts = {}) {
  const stream = new EffectStream({ effectId: String(effectId || ""), type });
  stream.setMeta({ ...opts });
  return stream;
}

function makeSensorEventHandler({
  type,
  factoryKey,
  globalCtor,
  resolveSensor
}) {
  return async (eff) => {
    const args = eff?.args && typeof eff.args === "object" ? eff.args : {};
    let sensor;
    try {
      sensor = await resolveSensor({ args, factoryKey, globalCtor });
    } catch (err) {
      return { ok: false, error: { code: `${factoryKey}.unavailable`, message: `${type}: ${String(err?.message || err)}` } };
    }
    const stream = buildStream(eff?.effectId, type, { samplingFrequencyHz: Number(args.samplingFrequencyHz) || null });
    sensor.attach(stream);
    return { ok: true, stream, cancel: (reason = "cancel") => { sensor.detach(reason); stream.close(reason); } };
  };
}

function genericSensorAdapter(globalCtor) {
  return async ({ args }) => {
    const Ctor = globalCtor || (typeof globalThis[args.__ctorName || ""] === "function" ? globalThis[args.__ctorName] : null);
    if (typeof Ctor !== "function") throw new Error("Generic Sensor API constructor unavailable in this runtime");
    const sensor = new Ctor({ frequency: Number(args.samplingFrequencyHz) || undefined });
    return {
      attach: (stream) => {
        sensor.addEventListener("reading", () => {
          const reading = {};
          for (const k of Object.keys(sensor)) {
            const v = sensor[k];
            if (typeof v === "number" || typeof v === "boolean") reading[k] = v;
          }
          stream.emit({ kind: "reading", at: new Date().toISOString(), reading });
        });
        sensor.addEventListener("error", (ev) => stream.emitError({ message: String(ev?.error?.message || "sensor error") }));
        sensor.start();
      },
      detach: () => { try { sensor.stop(); } catch (_) { /* noop */ } }
    };
  };
}

export function makeSensorMotionHandler({ Ctor = null } = {}) {
  return makeSensorEventHandler({ type: "Sensor.Motion", factoryKey: "sensor_motion", globalCtor: Ctor || (typeof globalThis.LinearAccelerationSensor === "function" ? globalThis.LinearAccelerationSensor : null), resolveSensor: genericSensorAdapter(Ctor || (typeof globalThis.LinearAccelerationSensor === "function" ? globalThis.LinearAccelerationSensor : null)) });
}
export function makeSensorOrientationHandler({ Ctor = null } = {}) {
  return makeSensorEventHandler({ type: "Sensor.Orientation", factoryKey: "sensor_orientation", globalCtor: Ctor || (typeof globalThis.AbsoluteOrientationSensor === "function" ? globalThis.AbsoluteOrientationSensor : null), resolveSensor: genericSensorAdapter(Ctor || (typeof globalThis.AbsoluteOrientationSensor === "function" ? globalThis.AbsoluteOrientationSensor : null)) });
}
export function makeSensorMagnetometerHandler({ Ctor = null } = {}) {
  return makeSensorEventHandler({ type: "Sensor.Magnetometer", factoryKey: "sensor_magnetometer", globalCtor: Ctor || (typeof globalThis.Magnetometer === "function" ? globalThis.Magnetometer : null), resolveSensor: genericSensorAdapter(Ctor || (typeof globalThis.Magnetometer === "function" ? globalThis.Magnetometer : null)) });
}
export function makeSensorLightHandler({ Ctor = null } = {}) {
  return makeSensorEventHandler({ type: "Sensor.Light", factoryKey: "sensor_light", globalCtor: Ctor || (typeof globalThis.AmbientLightSensor === "function" ? globalThis.AmbientLightSensor : null), resolveSensor: genericSensorAdapter(Ctor || (typeof globalThis.AmbientLightSensor === "function" ? globalThis.AmbientLightSensor : null)) });
}

export function makeSensorBatteryHandler({ navigator: navInjected = null } = {}) {
  return async (eff) => {
    const nav = navInjected || (typeof navigator !== "undefined" ? navigator : null);
    if (!nav || typeof nav.getBattery !== "function") {
      return { ok: false, error: { code: "sensor_battery.unavailable", message: "Sensor.Battery: navigator.getBattery() unavailable" } };
    }
    const battery = await nav.getBattery();
    const stream = buildStream(eff?.effectId, "Sensor.Battery", { initialLevel: battery.level, charging: battery.charging });
    const emit = () => stream.emit({ kind: "reading", at: new Date().toISOString(), reading: { level: battery.level, charging: battery.charging, chargingTime: battery.chargingTime, dischargingTime: battery.dischargingTime } });
    emit();
    const handlers = ["levelchange", "chargingchange", "chargingtimechange", "dischargingtimechange"].map((name) => {
      const fn = () => emit();
      battery.addEventListener?.(name, fn);
      return { name, fn };
    });
    return {
      ok: true,
      stream,
      cancel: (reason = "cancel") => {
        for (const { name, fn } of handlers) battery.removeEventListener?.(name, fn);
        stream.close(reason);
      }
    };
  };
}

export function makeSensorNetworkHandler({ navigator: navInjected = null } = {}) {
  return async (eff) => {
    const nav = navInjected || (typeof navigator !== "undefined" ? navigator : null);
    const conn = nav?.connection;
    if (!conn) {
      return { ok: false, error: { code: "sensor_network.unavailable", message: "Sensor.Network: navigator.connection unavailable" } };
    }
    const stream = buildStream(eff?.effectId, "Sensor.Network");
    const emit = () => stream.emit({ kind: "reading", at: new Date().toISOString(), reading: { effectiveType: conn.effectiveType, downlink: conn.downlink, rtt: conn.rtt, saveData: conn.saveData } });
    emit();
    const fn = () => emit();
    conn.addEventListener?.("change", fn);
    return { ok: true, stream, cancel: (reason = "cancel") => { conn.removeEventListener?.("change", fn); stream.close(reason); } };
  };
}

export function makeSensorIdleHandler({ Ctor = null } = {}) {
  return async (eff) => {
    const args = eff?.args && typeof eff.args === "object" ? eff.args : {};
    const Detector = Ctor || (typeof globalThis.IdleDetector === "function" ? globalThis.IdleDetector : null);
    if (typeof Detector !== "function") {
      return { ok: false, error: { code: "sensor_idle.unavailable", message: "Sensor.Idle: IdleDetector unavailable in this runtime" } };
    }
    if (typeof Detector.requestPermission === "function") {
      const perm = await Detector.requestPermission();
      if (perm !== "granted") return { ok: false, error: { code: "sensor_idle.permission_denied", message: `Sensor.Idle: permission='${perm}'` } };
    }
    const detector = new Detector();
    const stream = buildStream(eff?.effectId, "Sensor.Idle");
    const emit = () => stream.emit({ kind: "reading", at: new Date().toISOString(), reading: { userState: detector.userState, screenState: detector.screenState } });
    detector.addEventListener("change", emit);
    const controller = new AbortController();
    await detector.start({ threshold: Math.max(60_000, Number(args.timeoutMs) || 60_000), signal: controller.signal });
    emit();
    return { ok: true, stream, cancel: (reason = "cancel") => { try { controller.abort(); } catch (_) {} stream.close(reason); } };
  };
}
