/** Rolling FPS / frame-time statistics for the HUD and dynamic resolution. */
export class PerfMonitor {
  fps = 60;
  frameMs = 16.7;
  private acc = 0;
  private frames = 0;
  private last = performance.now();

  tick(): number {
    const now = performance.now();
    const ms = now - this.last;
    this.last = now;
    this.frameMs = ms;
    this.acc += ms;
    this.frames++;
    if (this.acc >= 500) {
      this.fps = (this.frames * 1000) / this.acc;
      this.acc = 0;
      this.frames = 0;
    }
    return ms;
  }

  reset() {
    this.last = performance.now();
  }
}
