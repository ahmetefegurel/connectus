/**
 * Küçük yay motoru (bağımlılık yok). Süre değil davranış: hedef değişince mevcut konum ve hızdan devam eder,
 * bu yüzden animasyonun ortasında tutup geri çevirmek sıçrama yapmaz.
 *
 * damping  1 = aşma yok (varsayılan) · 0.8 = hafif aşma, yalnızca parmakla fırlatılan hareketlerde
 * response hedefe varış hızı (sn)
 */
export interface SpringOpts {
  damping?: number;
  response?: number;
}

export class Spring {
  value: number;
  velocity = 0;
  private target: number;
  private raf = 0;
  private last = 0;
  private damping = 1;
  private response = 0.35;
  private onRest?: () => void;

  constructor(
    initial: number,
    private onUpdate: (value: number) => void,
  ) {
    this.value = initial;
    this.target = initial;
  }

  /** Yeni hedef. Hız verilirse (parmağın bırakma hızı, birim/sn) oradan devam eder. */
  to(target: number, opts: SpringOpts & { velocity?: number; onRest?: () => void } = {}) {
    this.target = target;
    this.damping = opts.damping ?? 1;
    this.response = opts.response ?? 0.35;
    if (opts.velocity !== undefined) this.velocity = opts.velocity;
    this.onRest = opts.onRest;
    if (!this.raf) {
      this.last = performance.now();
      this.raf = requestAnimationFrame(this.tick);
    }
  }

  /** Doğrudan sürme: parmak değeri belirler, yay durur. */
  set(value: number) {
    this.stop();
    this.value = value;
    this.onUpdate(value);
  }

  stop() {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.velocity = 0;
    this.onRest = undefined;
  }

  private tick = (now: number) => {
    // Sekme arkadayken biriken süre tek karede oynatılmaz
    let dt = Math.max(0, Math.min(0.064, (now - this.last) / 1000));
    this.last = now;
    const w = (2 * Math.PI) / this.response;
    while (dt > 0) {
      const h = Math.min(dt, 1 / 240);
      this.velocity += (-w * w * (this.value - this.target) - 2 * this.damping * w * this.velocity) * h;
      this.value += this.velocity * h;
      dt -= h;
    }
    if (Math.abs(this.value - this.target) < 0.001 && Math.abs(this.velocity) < 0.01) {
      this.value = this.target;
      this.velocity = 0;
      this.raf = 0;
      this.onUpdate(this.value);
      const done = this.onRest;
      this.onRest = undefined;
      done?.();
      return;
    }
    this.onUpdate(this.value);
    this.raf = requestAnimationFrame(this.tick);
  };
}

/** Bırakılan hareketin duracağı yer: kaydırma yavaşlamasıyla aynı eğri. Hız birim/sn. */
export const project = (velocity: number, deceleration = 0.998) => ((velocity / 1000) * deceleration) / (1 - deceleration);

/** Sınırın ötesine çekildikçe artan direnç. */
export const rubberband = (overshoot: number, size: number, c = 0.55) => (overshoot * size * c) / (size + c * Math.abs(overshoot));
