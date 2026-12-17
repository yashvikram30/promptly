"use client";

import { useEffect, useRef } from "react";

// A small runner in the spirit of Chrome's offline dinosaur. It fills the right side of the
// "waking up the server" screen. Space, the up arrow or a tap jumps; the down arrow ducks.
// Everything lives on one canvas and in one mutable object, so a frame never goes through React.

const W = 640; // the game's own units; the canvas scales them to the screen
const H = 200;
const GROUND = 160;
const U = 3; // one sprite cell is 3 units
const HI_KEY = "promptly-dino-hi";

const GRAVITY = 2300; // units per second squared
const JUMP_SPEED = 640;
const START_SPEED = 330;
const MAX_SPEED = 780;
const ACCEL = 7;
const DINO_X = 44;

type Rect = [number, number, number, number]; // x, y, width, height

// The dinosaur, drawn from rectangles on a grid so there are no image files.
const RUN_BODY: Rect[] = [
  [8, 0, 7, 4], // head
  [7, 4, 5, 1], // jaw and neck
  [4, 5, 7, 6], // body
  [1, 5, 3, 2], // tail
  [0, 4, 2, 1], // tail tip
  [10, 8, 2, 1], // arm
  [11, 9, 1, 1], // hand
];
const RUN_EYE: Rect = [10, 1, 1, 1];
const LEGS_A: Rect[] = [[5, 11, 2, 5], [8, 11, 2, 3], [7, 15, 1, 1]];
const LEGS_B: Rect[] = [[5, 11, 2, 3], [8, 11, 2, 5], [10, 15, 1, 1]];
const LEGS_JUMP: Rect[] = [[5, 11, 2, 5], [8, 11, 2, 5], [7, 15, 1, 1], [10, 15, 1, 1]];
const DUCK_BODY: Rect[] = [
  [0, 2, 3, 2], // tail
  [2, 2, 10, 5], // body
  [11, 1, 7, 5], // head
  [11, 6, 5, 1], // jaw
];
const DUCK_EYE: Rect = [14, 2, 1, 1];
const DUCK_LEGS_A: Rect[] = [[4, 7, 2, 2], [8, 7, 2, 1]];
const DUCK_LEGS_B: Rect[] = [[4, 7, 2, 1], [8, 7, 2, 2]];

type Obstacle = {
  kind: "cactus" | "bird";
  x: number;
  y: number; // top edge
  w: number;
  h: number;
  trunks: number[]; // cactus: x offsets of each trunk
  trunkH: number;
};

type Game = {
  state: "idle" | "running" | "over";
  speed: number;
  distance: number;
  score: number;
  hi: number;
  t: number;
  dy: number; // height above the ground
  vy: number;
  ducking: boolean;
  keyboard: boolean; // birds that need a duck only appear once a keyboard has been used
  obstacles: Obstacle[];
  untilSpawn: number;
  overAt: number;
  bumps: { x: number; w: number }[];
  clouds: { x: number; y: number }[];
  scale: number;
  fg: string;
  font: string;
};

function newGame(hi: number): Game {
  return {
    state: "idle",
    speed: START_SPEED,
    distance: 0,
    score: 0,
    hi,
    t: 0,
    dy: 0,
    vy: 0,
    ducking: false,
    keyboard: false,
    obstacles: [],
    untilSpawn: 420,
    overAt: 0,
    bumps: Array.from({ length: 14 }, (_, i) => ({ x: i * 50 + Math.random() * 40, w: 2 + Math.random() * 6 })),
    clouds: [
      { x: 120, y: 34 },
      { x: 360, y: 58 },
      { x: 560, y: 26 },
    ],
    scale: 1,
    fg: "#0d0e2a",
    font: "monospace",
  };
}

function spawn(g: Game): Obstacle {
  const maxTrunks = g.score < 100 ? 1 : g.score < 300 ? 2 : 3;
  const wantsBird = g.score >= 250 && Math.random() < 0.28;
  if (wantsBird) {
    // A low bird is jumped over. A mid-height bird needs a duck, so it needs a keyboard.
    const mid = g.keyboard && Math.random() < 0.5;
    const y = mid ? GROUND - 52 : GROUND - 30;
    return { kind: "bird", x: W + 10, y, w: 37, h: 22, trunks: [], trunkH: 0 };
  }
  const trunkH = Math.random() < 0.5 ? 34 : 50;
  const count = 1 + Math.floor(Math.random() * maxTrunks);
  const trunks = Array.from({ length: count }, (_, i) => 8 + i * 24);
  const w = 8 + (count - 1) * 24 + 10 + 8;
  return { kind: "cactus", x: W + 10, y: GROUND - trunkH, w, h: trunkH, trunks, trunkH };
}

function dinoBox(g: Game): Rect {
  if (g.ducking && g.dy === 0) {
    const h = 9 * U;
    return [DINO_X + 4, GROUND - h + 3, 19 * U - 8, h - 6];
  }
  const h = 16 * U;
  return [DINO_X + 7, GROUND - g.dy - h + 4, 15 * U - 14, h - 8];
}

function hits(a: Rect, o: Obstacle): boolean {
  const pad = 5;
  const bx = o.x + pad;
  const by = o.y + pad;
  const bw = o.w - pad * 2;
  const bh = o.h - pad * 2;
  return a[0] < bx + bw && a[0] + a[2] > bx && a[1] < by + bh && a[1] + a[3] > by;
}

function fill(ctx: CanvasRenderingContext2D, rects: Rect[], ox: number, oy: number) {
  for (const [x, y, w, h] of rects) ctx.fillRect(ox + x * U, oy + y * U, w * U, h * U);
}

function pad5(n: number): string {
  return String(Math.min(n, 99999)).padStart(5, "0");
}

export default function DinoGame() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;

    let hi = 0;
    try {
      hi = Number(window.localStorage.getItem(HI_KEY)) || 0;
    } catch {
      // private mode: the best score just isn't remembered
    }
    const g = newGame(hi);

    // Colours follow the theme: the canvas inherits "text-fg", which flips in dark mode.
    const readTheme = () => {
      const cs = getComputedStyle(canvas);
      g.fg = cs.color;
      g.font = cs.fontFamily;
    };
    readTheme();
    const themeWatcher = new MutationObserver(readTheme);
    themeWatcher.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });

    const resize = () => {
      const cssWidth = canvas.clientWidth;
      if (!cssWidth) return;
      const dpr = window.devicePixelRatio || 1;
      canvas.width = Math.round(cssWidth * dpr);
      canvas.height = Math.round(((cssWidth * H) / W) * dpr);
      g.scale = canvas.width / W;
    };
    resize();
    const sizeWatcher = new ResizeObserver(resize);
    sizeWatcher.observe(canvas);

    function reset() {
      const best = g.hi;
      Object.assign(g, newGame(best), { keyboard: g.keyboard, scale: g.scale, fg: g.fg, font: g.font });
    }

    function jump() {
      if (g.state === "idle") {
        g.state = "running";
      } else if (g.state === "over") {
        if (performance.now() - g.overAt < 350) return; // so a late tap does not skip the screen
        reset();
        g.state = "running";
      }
      if (g.dy === 0) g.vy = JUMP_SPEED;
    }

    const typing = () => {
      const tag = document.activeElement?.tagName;
      return tag === "BUTTON" || tag === "A" || tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
    };
    const onKeyDown = (e: KeyboardEvent) => {
      g.keyboard = true;
      if (e.repeat && e.key !== "ArrowDown") return;
      if (e.key === " " || e.key === "ArrowUp" || e.key === "w") {
        if (typing()) return; // let a focused button keep its own Space
        e.preventDefault();
        jump();
      } else if (e.key === "ArrowDown" || e.key === "s") {
        if (typing()) return;
        e.preventDefault();
        g.ducking = true;
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === "ArrowDown" || e.key === "s") g.ducking = false;
    };
    const onPointerDown = (e: PointerEvent) => {
      if (e.pointerType !== "mouse" || e.button === 0) jump();
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    canvas.addEventListener("pointerdown", onPointerDown);

    function update(dt: number) {
      g.t += dt;
      g.speed = Math.min(MAX_SPEED, g.speed + ACCEL * dt);
      g.distance += g.speed * dt;
      g.score = Math.floor(g.distance * 0.025);

      // jumping: a held down arrow pulls the dinosaur back to the ground faster
      if (g.dy > 0 || g.vy > 0) {
        g.vy -= GRAVITY * (g.ducking ? 2.6 : 1) * dt;
        g.dy += g.vy * dt;
        if (g.dy <= 0) {
          g.dy = 0;
          g.vy = 0;
        }
      }

      for (const b of g.bumps) {
        b.x -= g.speed * dt;
        if (b.x + b.w < 0) b.x += W + 40;
      }
      for (const c of g.clouds) {
        c.x -= g.speed * 0.1 * dt;
        if (c.x < -60) c.x = W + 20 + Math.random() * 120;
      }

      for (const o of g.obstacles) o.x -= g.speed * dt;
      g.obstacles = g.obstacles.filter((o) => o.x + o.w > -10);
      g.untilSpawn -= g.speed * dt;
      if (g.untilSpawn <= 0) {
        const o = spawn(g);
        g.obstacles.push(o);
        g.untilSpawn = o.w + 230 + g.speed * 0.5 + Math.random() * 260;
      }

      const box = dinoBox(g);
      if (g.obstacles.some((o) => hits(box, o))) {
        g.state = "over";
        g.overAt = performance.now();
        if (g.score > g.hi) {
          g.hi = g.score;
          try {
            window.localStorage.setItem(HI_KEY, String(g.hi));
          } catch {
            // ignore
          }
        }
      }
    }

    function draw() {
      const c = ctx!;
      c.setTransform(g.scale, 0, 0, g.scale, 0, 0);
      c.clearRect(0, 0, W, H);
      c.fillStyle = g.fg;

      // clouds
      c.globalAlpha = 0.14;
      for (const cl of g.clouds) {
        c.fillRect(cl.x, cl.y, 46, 10);
        c.fillRect(cl.x + 8, cl.y - 8, 24, 8);
        c.fillRect(cl.x + 28, cl.y - 4, 20, 4);
      }
      // ground
      c.globalAlpha = 1;
      c.fillRect(0, GROUND + 1, W, 2);
      c.globalAlpha = 0.45;
      for (const b of g.bumps) c.fillRect(b.x, GROUND + 9, b.w, 2);
      c.globalAlpha = 1;

      // obstacles
      for (const o of g.obstacles) {
        if (o.kind === "cactus") {
          for (const tx of o.trunks) {
            const x = o.x + tx;
            c.fillRect(x, o.y, 10, o.trunkH);
            const armY = o.y + o.trunkH * 0.42;
            c.fillRect(x - 7, armY, 7, 4); // left arm
            c.fillRect(x - 7, armY - 12, 4, 16);
            const armY2 = o.y + o.trunkH * 0.28;
            c.fillRect(x + 10, armY2, 7, 4); // right arm
            c.fillRect(x + 13, armY2 - 10, 4, 14);
          }
        } else {
          const flap = Math.floor(g.t * 8) % 2 === 0;
          c.fillRect(o.x, o.y + 8, 26, 6); // body
          c.fillRect(o.x + 24, o.y + 6, 9, 6); // head
          c.fillRect(o.x + 33, o.y + 8, 5, 2); // beak
          c.fillRect(o.x + 6, o.y + (flap ? -2 : 14), 12, 8); // wing
          c.fillRect(o.x, o.y + 10, 5, 3); // tail
        }
      }

      // the dinosaur
      const dead = g.state === "over";
      const ducking = g.ducking && g.dy === 0 && g.state === "running";
      const footA = Math.floor(g.t * 11) % 2 === 0;
      c.fillStyle = g.fg;
      if (ducking) {
        const oy = GROUND - 9 * U;
        fill(c, DUCK_BODY, DINO_X, oy);
        fill(c, footA ? DUCK_LEGS_A : DUCK_LEGS_B, DINO_X, oy);
        c.fillStyle = dead ? "#fda4af" : "#ffe14d";
        fill(c, [DUCK_EYE], DINO_X, oy);
      } else {
        const oy = GROUND - g.dy - 16 * U;
        fill(c, RUN_BODY, DINO_X, oy);
        const legs = g.dy > 0 || g.state !== "running" ? LEGS_JUMP : footA ? LEGS_A : LEGS_B;
        fill(c, legs, DINO_X, oy);
        c.fillStyle = dead ? "#fda4af" : "#ffe14d";
        fill(c, [RUN_EYE], DINO_X, oy);
        if (dead) c.fillRect(DINO_X + 10 * U, oy + 1 * U, 2 * U, 2 * U);
      }

      // score
      c.fillStyle = g.fg;
      c.font = `700 16px ${g.font}`;
      c.textAlign = "right";
      c.textBaseline = "alphabetic";
      c.globalAlpha = 0.55;
      c.fillText(`HI ${pad5(g.hi)}`, W - 100, 24);
      c.globalAlpha = 1;
      c.fillText(pad5(g.score), W - 14, 24);

      // messages
      c.textAlign = "center";
      if (g.state === "idle") {
        c.font = `700 18px ${g.font}`;
        c.fillText("Press Space or tap to start", W / 2, 84);
      } else if (g.state === "over") {
        c.font = `700 26px ${g.font}`;
        c.fillText("GAME OVER", W / 2, 76);
        c.font = `700 15px ${g.font}`;
        c.globalAlpha = 0.7;
        c.fillText("Press Space or tap to run again", W / 2, 102);
        c.globalAlpha = 1;
      }
    }

    let last = performance.now();
    let raf = requestAnimationFrame(function frame(now) {
      raf = requestAnimationFrame(frame);
      // a long gap (a hidden tab, for example) must not teleport the dinosaur into a cactus
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      if (g.state === "running") update(dt);
      else g.t += dt;
      draw();
    });

    return () => {
      cancelAnimationFrame(raf);
      sizeWatcher.disconnect();
      themeWatcher.disconnect();
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      canvas.removeEventListener("pointerdown", onPointerDown);
    };
  }, []);

  return (
    <div className="flex min-h-[460px] flex-1 flex-col bg-soft p-6 sm:p-8 lg:p-12">
      <div className="my-auto">
        <canvas
          ref={canvasRef}
          role="img"
          aria-label="Dinosaur runner game. Press space or tap to jump over the cacti."
          className="block aspect-[16/5] w-full cursor-pointer touch-manipulation font-mono text-fg select-none"
        />
        <p className="mt-4 text-center text-sm text-fg/50">Space or tap to jump · ↓ to duck</p>
      </div>
    </div>
  );
}
