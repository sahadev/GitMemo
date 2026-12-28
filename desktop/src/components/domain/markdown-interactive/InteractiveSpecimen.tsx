import { useCallback, useEffect, useRef, useState, type ComponentType, type CSSProperties, type PointerEvent as ReactPointerEvent } from "react";
import { INTERACTIVE_BLOCKS } from "./interactiveBlockLogic";

function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value));
}

function tryCapture(target: Element, pointerId: number) {
  try { (target as HTMLElement).setPointerCapture?.(pointerId); } catch { /* ignore */ }
}

function tryRelease(target: Element, pointerId: number) {
  try {
    const el = target as HTMLElement;
    if (el.hasPointerCapture?.(pointerId)) el.releasePointerCapture(pointerId);
  } catch { /* ignore */ }
}

/* ---------- t02 滞回机制 ---------- */
function HysteresisDemo() {
  const [value, setValue] = useState(0);
  const [active, setActive] = useState(false);
  const draggingRef = useRef(false);
  const stateRef = useRef({ value: 0, active: false });
  stateRef.current = { value, active };

  const applyValue = useCallback((next: number) => {
    const clamped = clamp(next, 0, 100);
    setValue(clamped);
    const wasActive = stateRef.current.active;
    if (!wasActive && clamped >= 70) setActive(true);
    else if (wasActive && clamped <= 45) setActive(false);
  }, []);

  const applyClientX = useCallback((clientX: number, rect: DOMRect) => {
    if (rect.width <= 0) return;
    applyValue(((clientX - rect.left) / rect.width) * 100);
  }, [applyValue]);

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    event.currentTarget.focus({ preventScroll: true });
    tryCapture(event.currentTarget, event.pointerId);
    draggingRef.current = true;
    applyClientX(event.clientX, event.currentTarget.getBoundingClientRect());
  };
  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current) return;
    applyClientX(event.clientX, event.currentTarget.getBoundingClientRect());
  };
  const finish = (event: ReactPointerEvent<HTMLDivElement>) => {
    draggingRef.current = false;
    tryRelease(event.currentTarget, event.pointerId);
  };
  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const step = event.shiftKey ? 5 : 2;
    if (event.key === "ArrowRight") applyValue(stateRef.current.value + step);
    else if (event.key === "ArrowLeft") applyValue(stateRef.current.value - step);
    else if (event.key === "Home") applyValue(0);
    else if (event.key === "End") applyValue(100);
    else return;
    event.preventDefault();
  };

  return (
    <>
      <div className="gm-demo-top">
        <span>向右扫过 70% 进入，退回 45% 才退出</span>
        <span className="gm-demo-status" data-active={active ? "true" : "false"}>
          {active ? "高" : "低"} · {Math.round(value)}%
        </span>
      </div>
      <div
        className="gm-demo-track"
        role="slider"
        tabIndex={0}
        aria-label="滞回机制演示"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(value)}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={finish}
        onPointerCancel={finish}
        onKeyDown={handleKeyDown}
      >
        <div className="gm-demo-track-band" style={{ left: "45%", width: "25%" }} />
        <div
          className="gm-demo-thumb"
          style={{ left: `${value}%`, background: active ? "var(--gm-accent)" : "var(--gm-text)" }}
        />
      </div>
    </>
  );
}

/* ---------- t05 指针捕获 ---------- */
function PointerCaptureDemo() {
  const stageRef = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState({ x: 0, y: 0 });
  const [outside, setOutside] = useState(false);
  const dragRef = useRef<{ pointerId: number; startX: number; startY: number; originX: number; originY: number } | null>(null);

  const onPointerDown = (event: ReactPointerEvent<HTMLButtonElement>) => {
    event.preventDefault();
    tryCapture(event.currentTarget, event.pointerId);
    dragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      originX: position.x,
      originY: position.y,
    };
  };
  const onPointerMove = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    setPosition({
      x: clamp(drag.originX + event.clientX - drag.startX, -110, 110),
      y: clamp(drag.originY + event.clientY - drag.startY, -60, 60),
    });
    const rect = stageRef.current?.getBoundingClientRect();
    if (rect) {
      const isOutside = event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom;
      setOutside(isOutside);
    }
  };
  const onPointerUp = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    dragRef.current = null;
    tryRelease(event.currentTarget, event.pointerId);
    setOutside(false);
  };
  const onKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>) => {
    const step = event.shiftKey ? 12 : 4;
    if (event.key === "ArrowLeft") setPosition((p) => ({ ...p, x: clamp(p.x - step, -110, 110) }));
    else if (event.key === "ArrowRight") setPosition((p) => ({ ...p, x: clamp(p.x + step, -110, 110) }));
    else if (event.key === "ArrowUp") setPosition((p) => ({ ...p, y: clamp(p.y - step, -60, 60) }));
    else if (event.key === "ArrowDown") setPosition((p) => ({ ...p, y: clamp(p.y + step, -60, 60) }));
    else return;
    event.preventDefault();
  };

  return (
    <>
      <div className="gm-demo-top">
        <span>按住圆点，拖出虚线框</span>
        <span className="gm-demo-status">{outside ? "指针在框外 · 仍被捕获" : "等待拖动"}</span>
      </div>
      <div ref={stageRef} className="gm-demo-drag-box">
        <button
          type="button"
          className="gm-demo-puck"
          data-outside={outside ? "true" : "false"}
          aria-label="拖出虚线框"
          style={{ transform: `translate(${position.x}px, ${position.y}px)` }}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          onKeyDown={onKeyDown}
        />
      </div>
      <div className="gm-demo-row">
        <span className="gm-demo-status">setPointerCapture：拖出元素外事件仍归它</span>
        <button type="button" className="gm-demo-chip" onClick={() => { setPosition({ x: 0, y: 0 }); setOutside(false); }}>
          复位
        </button>
      </div>
    </>
  );
}

/* ---------- t10 橡皮筋效应 ---------- */
function RubberBandDemo() {
  const [offset, setOffset] = useState(0);
  const [dragging, setDragging] = useState(false);
  const dragRef = useRef<{ pointerId: number; startY: number } | null>(null);

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    tryCapture(event.currentTarget, event.pointerId);
    dragRef.current = { pointerId: event.pointerId, startY: event.clientY };
    setDragging(true);
  };
  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const raw = event.clientY - drag.startY;
    setOffset(raw > 0 ? Math.min(raw * 0.34, 64) : 0);
  };
  const finish = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    dragRef.current = null;
    tryRelease(event.currentTarget, event.pointerId);
    setDragging(false);
    setOffset(0);
  };

  return (
    <>
      <div className="gm-demo-top">
        <span>往下拖抽屉，再松手</span>
        <span className="gm-demo-status">{dragging ? `越界 ${Math.round(offset)}px · 阻尼 0.34` : "松手后弹回"}</span>
      </div>
      <div className="gm-demo-sheet-frame">
        <div
          className="gm-demo-sheet"
          style={{
            transform: `translateY(${offset}px)`,
            transition: dragging ? "none" : "transform 0.55s cubic-bezier(0.18, 1.4, 0.35, 1)",
          }}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={finish}
          onPointerCancel={finish}
        >
          <div className="gm-demo-sheet-handle" />
          <div style={{ fontSize: 13, fontWeight: 600, color: "var(--gm-text)" }}>顶部抽屉</div>
          <div style={{ fontSize: 11, color: "var(--gm-text-secondary)", marginTop: 4 }}>拖出边界会被阻尼拉住，松手后弹回。</div>
        </div>
      </div>
    </>
  );
}

/* ---------- t12 安全三角 ---------- */
function inTriangle(px: number, py: number, ax: number, ay: number, bx: number, by: number, cx: number, cy: number) {
  const sign = (x1: number, y1: number, x2: number, y2: number) => (px - x2) * (y1 - y2) - (x1 - x2) * (py - y2);
  const d1 = sign(ax, ay, bx, by);
  const d2 = sign(bx, by, cx, cy);
  const d3 = sign(cx, cy, ax, ay);
  const hasNeg = d1 < 0 || d2 < 0 || d3 < 0;
  const hasPos = d1 > 0 || d2 > 0 || d3 > 0;
  return !(hasNeg && hasPos);
}

function SafeTriangleDemo() {
  const itemRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const closeTimerRef = useRef<number | null>(null);
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState("先打开「更多操作」");

  const clearCloseTimer = useCallback(() => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  }, []);
  const scheduleClose = useCallback(() => {
    if (closeTimerRef.current !== null) return;
    closeTimerRef.current = window.setTimeout(() => {
      closeTimerRef.current = null;
      setOpen(false);
      setStatus("离开安全区 · 已收起");
    }, 320);
  }, []);
  const show = useCallback(() => {
    clearCloseTimer();
    setOpen(true);
    setStatus("菜单已打开 · 斜移经过三角区");
  }, [clearCloseTimer]);

  useEffect(() => () => clearCloseTimer(), [clearCloseTimer]);

  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!open) return;
    const item = itemRef.current?.getBoundingClientRect();
    const menu = menuRef.current?.getBoundingClientRect();
    if (!item || !menu) return;
    const pad = 4;
    const inItem = event.clientX >= item.left - pad && event.clientX <= item.right + pad && event.clientY >= item.top - pad && event.clientY <= item.bottom + pad;
    const inMenu = event.clientX >= menu.left - pad && event.clientX <= menu.right + pad && event.clientY >= menu.top - pad && event.clientY <= menu.bottom + pad;
    if (inItem || inMenu) {
      clearCloseTimer();
      return;
    }
    const ax = item.right, ay = item.top + item.height / 2;
    const bx = menu.left, by = menu.top;
    const cx = menu.left, cy = menu.bottom;
    if (inTriangle(event.clientX, event.clientY, ax, ay, bx, by, cx, cy)) {
      clearCloseTimer();
      setStatus("在安全三角内 · 不会收起");
    } else {
      setStatus("即将收起…");
      scheduleClose();
    }
  };

  return (
    <>
      <div className="gm-demo-top">
        <span>打开菜单，再斜着移向右侧</span>
        <span className="gm-demo-status">{status}</span>
      </div>
      <div
        className="gm-demo-menu-wrap"
        onPointerMove={handlePointerMove}
        onPointerLeave={() => { if (open) scheduleClose(); }}
      >
        <button
          ref={itemRef}
          type="button"
          className="gm-demo-menu-anchor"
          onPointerEnter={show}
          onClick={() => (open ? (clearCloseTimer(), setOpen(false), setStatus("已收起")) : show())}
        >
          更多操作 ▸
        </button>
        <div ref={menuRef} className="gm-demo-menu" data-open={open ? "true" : "false"}>
          <div className="gm-demo-menu-item">复制链接</div>
          <div className="gm-demo-menu-item">移动到…</div>
          <div className="gm-demo-menu-item">归档</div>
        </div>
      </div>
    </>
  );
}

/* ---------- t19 弹簧动画 ---------- */
function SpringDemo() {
  const stageRef = useRef<HTMLDivElement>(null);
  const ballRef = useRef<HTMLButtonElement>(null);
  const rafRef = useRef<number | null>(null);
  const physicsRef = useRef({ x: 0, y: 0, vx: 0, vy: 0, stiffness: 180, dragging: false });
  const dragRef = useRef<{ pointerId: number; offsetX: number; offsetY: number } | null>(null);
  const [stiffness, setStiffness] = useState(180);
  const [status, setStatus] = useState("拖我，再松手");

  const paint = useCallback(() => {
    const { x, y } = physicsRef.current;
    if (ballRef.current) ballRef.current.style.transform = `translate(${x}px, ${y}px)`;
  }, []);

  const stopSpring = useCallback(() => {
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
  }, []);

  const startSpring = useCallback(() => {
    stopSpring();
    const physics = physicsRef.current;
    setStatus("回弹中…");
    const step = () => {
      const p = physicsRef.current;
      if (p.dragging) return;
      const ax = -(p.stiffness * p.x + 14 * p.vx);
      const ay = -(p.stiffness * p.y + 14 * p.vy);
      p.vx += ax * 0.016;
      p.vy += ay * 0.016;
      p.x += p.vx * 0.016;
      p.y += p.vy * 0.016;
      paint();
      if (Math.abs(p.vx) + Math.abs(p.vy) < 0.4 && Math.hypot(p.x, p.y) < 0.5) {
        p.x = 0; p.y = 0; p.vx = 0; p.vy = 0;
        paint();
        rafRef.current = null;
        setStatus("已停下 · 物理收尾");
        return;
      }
      rafRef.current = window.requestAnimationFrame(step);
    };
    rafRef.current = window.requestAnimationFrame(step);
  }, [paint, stopSpring]);

  useEffect(() => () => stopSpring(), [stopSpring]);

  const onPointerDown = (event: ReactPointerEvent<HTMLButtonElement>) => {
    event.preventDefault();
    stopSpring();
    tryCapture(event.currentTarget, event.pointerId);
    const rect = stageRef.current?.getBoundingClientRect();
    if (!rect) return;
    const p = physicsRef.current;
    p.dragging = true;
    p.vx = 0; p.vy = 0;
    p.x = event.clientX - (rect.left + rect.width / 2);
    p.y = event.clientY - (rect.top + rect.height / 2);
    dragRef.current = { pointerId: event.pointerId, offsetX: p.x, offsetY: p.y };
    paint();
    setStatus("按住 · 松手看回弹");
  };
  const onPointerMove = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const drag = dragRef.current;
    const rect = stageRef.current?.getBoundingClientRect();
    const p = physicsRef.current;
    if (!drag || drag.pointerId !== event.pointerId || !rect) return;
    const nx = clamp(event.clientX - (rect.left + rect.width / 2), -rect.width / 2 + 16, rect.width / 2 - 16);
    const ny = clamp(event.clientY - (rect.top + rect.height / 2), -rect.height / 2 + 16, rect.height / 2 - 16);
    p.vx = (nx - p.x) * 0.5;
    p.vy = (ny - p.y) * 0.5;
    p.x = nx; p.y = ny;
    paint();
  };
  const onPointerUp = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    dragRef.current = null;
    tryRelease(event.currentTarget, event.pointerId);
    physicsRef.current.dragging = false;
    startSpring();
  };

  return (
    <>
      <div className="gm-demo-top">
        <span>拖走小球再松手</span>
        <span className="gm-demo-status">{status}</span>
      </div>
      <div ref={stageRef} className="gm-demo-spring-stage">
        <button
          ref={ballRef}
          type="button"
          className="gm-demo-spring-ball"
          aria-label="拖动小球测试弹簧"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
        />
      </div>
      <div className="gm-demo-row">
        <span className="gm-demo-status">刚度 {stiffness}</span>
        <input
          className="gm-demo-range"
          type="range"
          min={90}
          max={320}
          value={stiffness}
          aria-label="弹簧刚度"
          onChange={(event) => {
            const next = Number(event.target.value);
            setStiffness(next);
            physicsRef.current.stiffness = next;
            if (!physicsRef.current.dragging) startSpring();
          }}
        />
      </div>
    </>
  );
}

/* ---------- t39 漫游索引 ---------- */
const ROVING_TABS = ["日视图", "周视图", "月视图"];

function RovingTabindexDemo() {
  const [active, setActive] = useState(0);
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const select = (index: number) => {
    const next = (index + ROVING_TABS.length) % ROVING_TABS.length;
    setActive(next);
    tabRefs.current[next]?.focus({ preventScroll: true });
  };

  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "ArrowRight") select(active + 1);
    else if (event.key === "ArrowLeft") select(active - 1);
    else if (event.key === "Home") select(0);
    else if (event.key === "End") select(ROVING_TABS.length - 1);
    else return;
    event.preventDefault();
  };

  return (
    <>
      <div className="gm-demo-top">
        <span>点一下，再按 ← / →</span>
        <span className="gm-demo-status">Tab 只停 1 处</span>
      </div>
      <div className="gm-demo-tabs" role="tablist" aria-label="时间视图" onKeyDown={onKeyDown}>
        {ROVING_TABS.map((label, index) => (
          <button
            key={label}
            ref={(el) => { tabRefs.current[index] = el; }}
            type="button"
            role="tab"
            aria-selected={active === index}
            tabIndex={active === index ? 0 : -1}
            className="gm-demo-tab"
            data-active={active === index ? "true" : "false"}
            onClick={() => setActive(index)}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="gm-demo-panel">
        当前：{ROVING_TABS[active]} · tabindex={active}
      </div>
    </>
  );
}

/* ---------- t104 孤字抑制 ---------- */
function OrphanControlDemo() {
  const [width, setWidth] = useState(220);
  const [balanced, setBalanced] = useState(true);
  const textStyle = {
    fontSize: 19,
    lineHeight: 1.45,
    letterSpacing: "0.01em",
    textWrap: balanced ? "balance" : "wrap",
  } as CSSProperties;

  return (
    <>
      <div className="gm-demo-top">
        <span>拖宽度，看最后一行掉下几个字</span>
        <button
          type="button"
          className="gm-demo-chip"
          data-active={balanced ? "true" : "false"}
          onClick={() => setBalanced((value) => !value)}
        >
          {balanced ? "平衡换行 · 开" : "平衡换行 · 关"}
        </button>
      </div>
      <div className="gm-demo-orphan-wrap" style={{ width: Math.min(width, 520) }}>
        <div className="gm-demo-orphan-title" style={textStyle}>
          把复杂留给系统，把简单留给用户
        </div>
      </div>
      <div className="gm-demo-row">
        <span className="gm-demo-status">宽度 {width}px</span>
        <input
          className="gm-demo-range"
          type="range"
          min={180}
          max={300}
          value={width}
          aria-label="标题宽度"
          onChange={(event) => setWidth(Number(event.target.value))}
        />
      </div>
    </>
  );
}

const DEMOS: Record<string, ComponentType> = {
  t02: HysteresisDemo,
  t05: PointerCaptureDemo,
  t10: RubberBandDemo,
  t12: SafeTriangleDemo,
  t19: SpringDemo,
  t39: RovingTabindexDemo,
  t104: OrphanControlDemo,
};

export function InteractiveSpecimen({ rawId }: { rawId: string }) {
  const meta = INTERACTIVE_BLOCKS[rawId];
  const Demo = DEMOS[rawId];
  if (!meta || !Demo) {
    return (
      <figure className="gm-interactive-block">
        <div className="gm-interactive-missing">
          未知交互块：{rawId || "（空）"}。可用：{Object.keys(INTERACTIVE_BLOCKS).join("、")}
        </div>
      </figure>
    );
  }
  return (
    <figure className="gm-interactive-block">
      <div className="gm-interactive-head">
        <span className="gm-interactive-badge">INTERACTIVE</span>
        <span className="gm-interactive-title">{meta.zh}</span>
        <span className="gm-interactive-en">{meta.en}</span>
      </div>
      <div className="gm-interactive-body">
        <div className="gm-demo-stage">
          <Demo />
        </div>
      </div>
      <figcaption className="gm-interactive-caption">{meta.hint}</figcaption>
    </figure>
  );
}
