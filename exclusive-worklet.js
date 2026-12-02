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

