export interface CartPoleViewState {
  position: number;
  angle: number;
  force?: number;
}

type WorldPoint = readonly [x: number, height: number, depth: number];
type ScreenPoint = readonly [x: number, y: number];
type Paint = string | CanvasGradient;

const RAIL_END = 3.28;
const RAIL_DEPTH = 0.42;
const AXLE_HEIGHT = 0.29;
const PIVOT_HEIGHT = 0.63;
const POLE_LENGTH = 1;

class CartPoleScene {
  private readonly scale: number;
  private readonly centerX: number;
  private readonly centerY: number;

  constructor(
    private readonly ctx: CanvasRenderingContext2D,
    private readonly width: number,
    private readonly height: number,
  ) {
    this.scale = Math.min(width / 8.9, height / 4.9, 114);
    this.centerX = width * 0.5;
    this.centerY = height * 0.65;
  }

  private project([x, y, depth]: WorldPoint): ScreenPoint {
    return [
      this.centerX + this.scale * (x + 0.49 * depth),
      this.centerY + this.scale * (0.06 * x - 1.27 * y + 0.39 * depth),
    ];
  }

  private polygon(points: WorldPoint[], fill: Paint): void {
    const [first, ...rest] = points.map((point) => this.project(point));
    this.ctx.beginPath();
    this.ctx.moveTo(...first);
    for (const point of rest) this.ctx.lineTo(...point);
    this.ctx.closePath();
    this.ctx.fillStyle = fill;
    this.ctx.fill();
  }

  private line(start: WorldPoint, end: WorldPoint, stroke: Paint, width = 1): void {
    this.ctx.beginPath();
    this.ctx.moveTo(...this.project(start));
    this.ctx.lineTo(...this.project(end));
    this.ctx.lineWidth = width;
    this.ctx.strokeStyle = stroke;
    this.ctx.stroke();
  }

  private circle(center: ScreenPoint, radius: number, fill: Paint): void {
    this.ctx.beginPath();
    this.ctx.arc(...center, radius, 0, Math.PI * 2);
    this.ctx.fillStyle = fill;
    this.ctx.fill();
  }

  private box(
    min: WorldPoint,
    max: WorldPoint,
    [top, front, left]: readonly [Paint, Paint, Paint],
  ): void {
    const [x0, y0, z0] = min;
    const [x1, y1, z1] = max;
    this.polygon([[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]], left);
    this.polygon([[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], front);
    this.polygon([[x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]], top);
  }

  private shadow(center: WorldPoint, radiusX: number, radiusY: number, color: string): void {
    this.ctx.save();
    this.ctx.translate(...this.project(center));
    this.ctx.rotate(0.06);
    this.ctx.scale(radiusX * this.scale, radiusY * this.scale);
    const gradient = this.ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
    gradient.addColorStop(0, color);
    gradient.addColorStop(1, "transparent");
    this.circle([0, 0], 1, gradient);
    this.ctx.restore();
  }

  private grid(): void {
    const { ctx, width, height, centerY } = this;
    const background = ctx.createLinearGradient(0, 0, width * 0.22, height);
    background.addColorStop(0, "#f8fafd");
    background.addColorStop(1, "#f3f7fa");
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, width, height);

    const horizontal = ctx.createLinearGradient(0, 0, width, 0);
    horizontal.addColorStop(0, "rgba(159, 176, 191, 0.08)");
    horizontal.addColorStop(0.5, "rgba(159, 176, 191, 0.33)");
    horizontal.addColorStop(1, "rgba(159, 176, 191, 0.08)");
    const vertical = ctx.createLinearGradient(0, 0, 0, height);
    vertical.addColorStop(0, "rgba(159, 176, 191, 0)");
    vertical.addColorStop(0.22, "rgba(159, 176, 191, 0.08)");
    vertical.addColorStop(centerY / height, "rgba(159, 176, 191, 0.34)");
    vertical.addColorStop(1, "rgba(159, 176, 191, 0.12)");

    const extent = Math.ceil(width / this.scale);
    const depthExtent = Math.ceil(height / (this.scale * 0.39));
    for (let i = -depthExtent * 2; i <= depthExtent * 2; i += 1) {
      const depth = i / 2;
      const [, screenY] = this.project([0, 0, depth]);
      const visibility = Math.max(0, 1 - Math.abs(screenY - centerY) / (height * 0.58));
      ctx.globalAlpha = visibility * (i % 2 === 0 ? 1 : 0.56);
      this.line([-extent, 0, depth], [extent, 0, depth], horizontal, 0.75);
    }
    for (let i = -extent * 2; i <= extent * 2; i += 1) {
      const x = i / 2;
      ctx.globalAlpha = i % 2 === 0 ? 1 : 0.56;
      this.line([x, 0, -depthExtent], [x, 0, depthExtent], vertical, 0.75);
    }
    ctx.globalAlpha = 1;
  }

  private track(): void {
    this.shadow([0, 0, 0], 3.95, 0.53, "rgba(53, 71, 89, 0.20)");
    for (let i = -5; i <= 5; i += 1) {
      const x = i * 0.59;
      this.box([x - 0.054, 0, -0.55], [x + 0.054, 0.044, 0.55], ["#c9d3dd", "#aab8c7", "#b5c2cf"]);
    }

    for (const depth of [-RAIL_DEPTH, RAIL_DEPTH]) {
      this.box([-RAIL_END, 0.032, depth - 0.065], [RAIL_END, 0.115, depth + 0.065], [
        "#e1e8ee", "#9baaba", "#acbac8",
      ]);
      this.line([-RAIL_END, 0.11, depth + 0.064], [RAIL_END, 0.11, depth + 0.064], "#f3f6fa");
      this.line([-RAIL_END, 0.06, depth + 0.066], [RAIL_END, 0.06, depth + 0.066], "#8397a9", 0.8);
    }
    for (const x of [-RAIL_END, RAIL_END - 0.12]) {
      this.box([x, 0.035, -0.52], [x + 0.12, 0.21, 0.52], ["#7c8e9f", "#546677", "#617687"]);
      this.box([x + 0.02, 0.211, -0.34], [x + 0.1, 0.219, -0.12], ["#bcef63", "#8abb40", "#aadb58"]);
      this.box([x + 0.02, 0.211, 0.12], [x + 0.1, 0.219, 0.34], ["#bcef63", "#8abb40", "#aadb58"]);
    }

    for (let i = -12; i <= 12; i += 1) {
      const tick = i * 0.25;
      const depth = i % 4 === 0 ? 0.73 : 0.67;
      this.line([tick, 0, 0.60], [tick, 0, depth], "#a8b8c8", 0.8);
    }
  }

  private wheel(x: number, depth: number): void {
    const center = this.project([x, AXLE_HEIGHT, depth]);
    this.ctx.save();
    this.ctx.translate(...center);
    this.ctx.transform(1, 0.06, 0, 1.27, 0, 0);
    this.circle([0, 0], this.scale * 0.17, "#1b2734");
    this.circle([0, 0], this.scale * 0.122, "#566779");
    this.circle([0, 0], this.scale * 0.092, "#354657");
    this.circle([0, 0], this.scale * 0.043, "#a3afbb");
    this.ctx.restore();
  }

  private cart(x: number): void {
    this.shadow([x, 0.03, 0.2], 0.82, 0.34, "rgba(35, 51, 65, 0.36)");
    for (const offset of [-0.34, 0.34]) this.wheel(x + offset, -0.37);

    this.box([x - 0.52, 0.26, -0.38], [x + 0.52, 0.43, 0.38], ["#4d6071", "#202e3d", "#2a3949"]);
    for (const offset of [-0.34, 0.34]) this.wheel(x + offset, 0.44);

    const front = this.ctx.createLinearGradient(...this.project([x, 0.59, 0.43]), ...this.project([x, 0.33, 0.43]));
    front.addColorStop(0, "#314458");
    front.addColorStop(1, "#1e2d3e");
    this.box([x - 0.57, 0.34, -0.43], [x + 0.57, 0.55, 0.43], ["#435669", front, "#263749"]);
    this.line([x - 0.55, 0.54, 0.43], [x + 0.55, 0.54, 0.43], "#63788b", 0.8);
    this.box([x - 0.47, 0.55, -0.38], [x + 0.47, 0.583, 0.38], ["#52687b", "#33485a", "#2e4153"]);
    this.box([x - 0.51, 0.42, 0.431], [x - 0.29, 0.46, 0.445], ["#d2f784", "#bcef63", "#a8d652"]);
    this.box([x + 0.29, 0.42, 0.431], [x + 0.51, 0.46, 0.445], ["#d2f784", "#bcef63", "#a8d652"]);

    for (const offset of [-0.38, 0.38]) {
      this.circle(this.project([x + offset, 0.588, -0.28]), this.scale * 0.023, "#9badbd");
      this.circle(this.project([x + offset, 0.588, 0.28]), this.scale * 0.023, "#9badbd");
    }
    this.box([x - 0.14, 0.58, -0.17], [x + 0.14, 0.65, 0.17], ["#8d9fae", "#4c6174", "#5c7083"]);
  }

  private pole(x: number, angle: number): void {
    const { ctx, scale } = this;
    const anchor: WorldPoint = [x, PIVOT_HEIGHT, 0.08];
    const tip: WorldPoint = [
      x + POLE_LENGTH * Math.sin(angle),
      PIVOT_HEIGHT + POLE_LENGTH * Math.cos(angle),
      anchor[2],
    ];
    const tipScreen = this.project(tip);
    const pivot = this.project(anchor);

    if (Math.abs(angle) > 0.055) {
      ctx.save();
      ctx.setLineDash([3, 5]);
      this.line(anchor, [x, PIVOT_HEIGHT + POLE_LENGTH + 0.16, anchor[2]], "#a6b6c6");
      ctx.restore();
      ctx.beginPath();
      for (let i = 0; i <= 10; i += 1) {
        const step = angle * i / 10;
        const point = this.project([x + 0.62 * Math.sin(step), PIVOT_HEIGHT + 0.62 * Math.cos(step), anchor[2]]);
        if (i === 0) ctx.moveTo(...point);
        else ctx.lineTo(...point);
      }
      ctx.lineWidth = 1;
      ctx.strokeStyle = "#8397a9";
      ctx.stroke();
    }

    ctx.lineCap = "round";
    this.line(anchor, tip, "#273748", Math.max(4, scale * 0.105));
    const highlight = ctx.createLinearGradient(...pivot, ...tipScreen);
    highlight.addColorStop(0, "#465b6f");
    highlight.addColorStop(1, "#74869a");
    this.line([anchor[0] - 0.021, anchor[1], anchor[2]], [tip[0] - 0.021, tip[1], tip[2]], highlight, scale * 0.042);
    ctx.lineCap = "butt";

    this.circle(pivot, Math.max(5, scale * 0.115), "#2a3c4e");
    this.circle(pivot, Math.max(3, scale * 0.073), "#8b9dac");
    this.circle(pivot, Math.max(1.5, scale * 0.031), "#34495c");

    const radius = Math.max(7, scale * 0.133);
    const bulb = ctx.createRadialGradient(tipScreen[0] - radius * 0.32, tipScreen[1] - radius * 0.36, radius * 0.15, ...tipScreen, radius);
    bulb.addColorStop(0, "#e2fba5");
    bulb.addColorStop(0.58, "#bcef63");
    bulb.addColorStop(1, "#86bb38");
    this.circle(tipScreen, radius + 1, "#739844");
    this.circle(tipScreen, radius, bulb);
  }

  private forceArrow(x: number, force: number): void {
    if (Math.abs(force) < 0.18) return;

    const direction = Math.sign(force);
    const start = x - direction * 0.14;
    const tip = start + direction * (0.40 + 0.09 * Math.min(Math.abs(force), 10));
    const neck = tip - direction * 0.24;
    const depth = 1.08;
    this.polygon([
      [start, 0.019, depth - 0.044], [neck, 0.019, depth - 0.044],
      [neck, 0.019, depth - 0.14], [tip, 0.019, depth],
      [neck, 0.019, depth + 0.14], [neck, 0.019, depth + 0.044],
      [start, 0.019, depth + 0.044],
    ], "#77a735");
    this.polygon([
      [start, 0.04, depth - 0.041], [neck, 0.04, depth - 0.041],
      [neck, 0.04, depth - 0.13], [tip, 0.04, depth],
      [neck, 0.04, depth + 0.13], [neck, 0.04, depth + 0.041],
      [start, 0.04, depth + 0.041],
    ], "#bcef63");
  }

  draw({ position, angle, force = 0 }: CartPoleViewState): void {
    this.grid();
    this.track();
    this.cart(position);
    this.pole(position, angle);
    this.forceArrow(position, force);
  }
}

export function drawCartPole(canvas: HTMLCanvasElement, state: CartPoleViewState): void {
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  const ctx = canvas.getContext("2d");
  if (!ctx || width === 0 || height === 0) return;

  const ratio = Math.min(window.devicePixelRatio || 1, 2);
  const pixelWidth = Math.round(width * ratio);
  const pixelHeight = Math.round(height * ratio);
  if (canvas.width !== pixelWidth) canvas.width = pixelWidth;
  if (canvas.height !== pixelHeight) canvas.height = pixelHeight;
  ctx.setTransform(pixelWidth / width, 0, 0, pixelHeight / height, 0, 0);
  new CartPoleScene(ctx, width, height).draw(state);
}
