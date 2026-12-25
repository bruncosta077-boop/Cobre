class ExclusiveOutputProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.block = new Float32Array(4096);
    this.frames = 0;
    this.enabled = true;
    this.port.onmessage = event => {
      this.enabled = event.data === true;
      if (!this.enabled) this.frames = 0;
    };
  }
  process(inputs) {
    const channels = inputs[0];
    if (!this.enabled || !channels?.length) return true;
    const left = channels[0], right = channels[1] || left;
    for (let i = 0; i < left.length; i++) {
      this.block[this.frames * 2] = left[i];
      this.block[this.frames * 2 + 1] = right[i];
      this.frames++;
      if (this.frames === 2048) {
        this.port.postMessage(this.block.buffer, [this.block.buffer]);
        this.block = new Float32Array(4096);
        this.frames = 0;
      }
    }
    return true;
  }
}
registerProcessor('cobre-exclusive-output', ExclusiveOutputProcessor);

// Mede o volume da faixa enquanto ela toca (filtro K da ITU-R BS.1770). Não guarda áudio: só a energia de cada 100 ms.
class LoudnessMeter extends AudioWorkletProcessor {
  constructor() {
    super();
    const shelf = (() => {
      const k = Math.tan(Math.PI * 1681.974450955533 / sampleRate), q = 0.7071752369554196;
      const vh = 10 ** (3.999843853973347 / 20), vb = vh ** 0.4996667741545416, a0 = 1 + k / q + k * k;
      return [(vh + vb * k / q + k * k) / a0, 2 * (k * k - vh) / a0, (vh - vb * k / q + k * k) / a0, 2 * (k * k - 1) / a0, (1 - k / q + k * k) / a0];
    })();
    const pass = (() => {
      const k = Math.tan(Math.PI * 38.13547087602444 / sampleRate), q = 0.5003270373238773, a0 = 1 + k / q + k * k;
      return [1, -2, 1, 2 * (k * k - 1) / a0, (1 - k / q + k * k) / a0];
    })();
    this.filters = [shelf, pass];
    this.state = [0, 1].map(() => new Float64Array(4));
    this.size = Math.round(sampleRate / 10);
    this.count = 0; this.sum = 0; this.peak = 0; this.batch = [];
    this.live = true;
    this.port.onmessage = () => { this.live = false; };
  }
  process(inputs) {
    const channels = inputs[0];
    if (!this.live) return false;
    if (!channels.length) return true;
    const [[a0, a1, a2, a3, a4], [b0, b1, b2, b3, b4]] = this.filters;
    for (let i = 0; i < channels[0].length; i++) {
      for (let c = 0; c < 2; c++) {
        const x = (channels[c] || channels[0])[i], s = this.state[c];
        if (x > this.peak) this.peak = x; else if (-x > this.peak) this.peak = -x;
        const y = a0 * x + s[0]; s[0] = a1 * x - a3 * y + s[1]; s[1] = a2 * x - a4 * y;
        const z = b0 * y + s[2]; s[2] = b1 * y - b3 * z + s[3]; s[3] = b2 * y - b4 * z;
        this.sum += z * z;
      }
      if (++this.count === this.size) {
        if (this.sum > 1e-12) this.batch.push(this.sum / this.size); // pausado: nada a guardar
        this.count = 0; this.sum = 0;
        if (this.batch.length === 10) { this.port.postMessage({ energies: this.batch, peak: this.peak }); this.batch = []; }
      }
    }
    return true;
  }
}
registerProcessor('cobre-loudness', LoudnessMeter);
