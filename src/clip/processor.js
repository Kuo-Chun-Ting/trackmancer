// Keep the worklet output silent. Never monitor microphone input or double the playing tab.
class ClipProcessor extends AudioWorkletProcessor {
  process([input]) {
    if (!input.length) return true
    // Playback only begins once a full, contiguous batch has reached the receiver.
    // After that it checks the first frame of every batch for gaps.
    if (!this.batch || input.length !== this.batch.length || currentFrame !== this.frame + this.used) {
      this.batch = input.map(() => new Float32Array(Math.ceil(4096 / input[0].length) * input[0].length))
      this.frame = currentFrame
      this.used = 0
    }
    input.forEach((channel, i) => this.batch[i].set(channel, this.used))
    this.used += input[0].length
    if (this.used === this.batch[0].length) {
      this.port.postMessage({ frame: this.frame, channels: this.batch }, this.batch.map(channel => channel.buffer))
      this.batch = null
    }
    return true
  }
}
registerProcessor('clip-processor', ClipProcessor)
