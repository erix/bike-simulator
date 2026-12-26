// Web Bluetooth link to a smart bike: FTMS for data and control, Cycling Power as a read-only fallback.
// full UUID strings: Bluefy on iPad cannot parse the numeric short forms that Chrome also accepts
const uuid = n => `0000${n.toString(16).padStart(4, '0')}-0000-1000-8000-00805f9b34fb`;
const FTMS = uuid(0x1826), BIKE_DATA = uuid(0x2ad2), CONTROL = uuid(0x2ad9), CPS = uuid(0x1818), CPS_DATA = uuid(0x2a63), HR = uuid(0x180d), HR_DATA = uuid(0x2a37);
const OP = { requestControl: 0x00, reset: 0x01, targetPower: 0x05, start: 0x07, simulation: 0x11 };

export function parseBikeData(v) {
  const flags = v.getUint16(0, true), out = {};
  let o = 2;
  const take = (bytes, read) => { const x = o + bytes <= v.byteLength ? read(o) : undefined; o += bytes; return x; };
  if (!(flags & 1)) out.speed = take(2, i => v.getUint16(i, true) / 360); // m/s
  if (flags & 2) take(2, () => 0);
  if (flags & 4) out.cadence = take(2, i => v.getUint16(i, true) / 2);
  if (flags & 8) take(2, () => 0);
  if (flags & 16) take(3, () => 0);
  if (flags & 32) take(2, () => 0);
  if (flags & 64) out.power = take(2, i => v.getInt16(i, true));
  if (flags & 128) take(2, () => 0);
  if (flags & 256) take(5, () => 0);
  if (flags & 512) out.heart = take(1, i => v.getUint8(i)) || undefined;
  return out;
}

export function simulationCommand(gradePercent, { crr = 0.004, cw = 0.51, wind = 0 } = {}) {
  const b = new DataView(new ArrayBuffer(7));
  b.setUint8(0, OP.simulation);
  b.setInt16(1, Math.round(wind * 1000), true);
  b.setInt16(3, Math.round(Math.max(-20, Math.min(20, gradePercent)) * 100), true);
  b.setUint8(5, Math.round(crr * 10000));
  b.setUint8(6, Math.round(cw * 100));
  return new Uint8Array(b.buffer);
}

export class SmartBike {
  constructor(onChange) {
    this.data = { power: 0, cadence: 0, heart: undefined, at: 0 };
    this.onChange = onChange; // (status text)
    this.connected = false; this.controllable = false;
  }

  async connect() {
    if (!navigator.bluetooth) throw new Error('This browser has no Web Bluetooth. Open the page in Chrome or Edge from your own computer.');
    try {
      this.device = await navigator.bluetooth.requestDevice({
        filters: [{ services: [FTMS] }, { namePrefix: 'KICKR' }, { namePrefix: 'Wahoo' }],
        optionalServices: [FTMS, CPS]
      });
    } catch (e) {
      if (e.name === 'NotFoundError') throw e; // the list was closed without choosing
      // a browser that rejects the filters can still list every device
      this.device = await navigator.bluetooth.requestDevice({ acceptAllDevices: true, optionalServices: [FTMS, CPS] });
    }
    this.device.addEventListener('gattserverdisconnected', () => { this.connected = this.controllable = false; this.onChange('Bike disconnected'); });
    this.onChange(`Connecting to ${this.device.name}…`);
    const gatt = await this.device.gatt.connect();
    try {
      const service = await gatt.getPrimaryService(FTMS);
      await this.listen(await service.getCharacteristic(BIKE_DATA), v => this.take(parseBikeData(v)));
      try {
        this.control = await service.getCharacteristic(CONTROL);
        await this.listen(this.control, v => this.reply(v));
        await this.command([OP.requestControl]);
        await this.command([OP.start]).catch(() => {});
        this.controllable = true;
      } catch (e) { console.warn('No control of the bike:', e.message); }
    } catch (e) {
      const service = await gatt.getPrimaryService(CPS); // throws if the device is not a bike at all
      await this.listen(await service.getCharacteristic(CPS_DATA), v => this.take({ power: v.getInt16(2, true) }));
    }
    this.connected = true;
    this.onChange(this.controllable ? `${this.device.name}: power and gradient control` : `${this.device.name}: power only, no gradient control`);
  }

  // a chest strap or watch that broadcasts heart rate, paired separately
  async connectHeart() {
    const device = await navigator.bluetooth.requestDevice({ filters: [{ services: [HR] }] });
    const service = await (await device.gatt.connect()).getPrimaryService(HR);
    await this.listen(await service.getCharacteristic(HR_DATA), v => { this.data.heart = v.getUint8(0) & 1 ? v.getUint16(1, true) : v.getUint8(1); });
  }

  async listen(ch, handler) {
    ch.addEventListener('characteristicvaluechanged', e => handler(e.target.value));
    await ch.startNotifications();
  }
  take(d) {
    for (const k of ['power', 'cadence', 'heart']) if (d[k] !== undefined) this.data[k] = d[k];
    this.data.at = performance.now();
  }
  reply(v) {
    if (v.getUint8(0) !== 0x80 || !this.waiting || v.getUint8(1) !== this.waiting.op) return;
    const { resolve, reject } = this.waiting; this.waiting = null;
    v.getUint8(2) === 1 ? resolve() : reject(new Error(`Bike refused command ${v.getUint8(1)} (code ${v.getUint8(2)})`));
  }
  // one command at a time; the bike answers each one
  command(bytes) {
    const run = async () => {
      const answered = new Promise((resolve, reject) => {
        this.waiting = { op: bytes[0], resolve, reject };
        setTimeout(() => reject(new Error('Bike did not answer')), 3000);
      });
      answered.catch(() => {});
      const data = new Uint8Array(bytes);
      await (this.control.writeValueWithResponse ? this.control.writeValueWithResponse(data) : this.control.writeValue(data));
      await answered;
    };
    return (this.queue = (this.queue || Promise.resolve()).catch(() => {}).then(run));
  }
  setGrade(percent) { return this.command(simulationCommand(percent)); }
  setPower(watts) { const b = new DataView(new ArrayBuffer(3)); b.setUint8(0, OP.targetPower); b.setInt16(1, watts, true); return this.command(new Uint8Array(b.buffer)); }
}
