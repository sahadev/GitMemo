export interface InteractiveBlockMeta {
  zh: string;
  en: string;
  hint: string;
}

export const INTERACTIVE_BLOCKS: Record<string, InteractiveBlockMeta> = {
  t02: { zh: "滞回机制", en: "Hysteresis", hint: "进入要过 70%，退出要低过 45%。中间 25% 的迟滞带让状态不会在阈值边抖动。" },
  t05: { zh: "指针捕获", en: "Pointer capture", hint: "按住圆点拖出虚线框：指针在容器外，事件仍然归它。" },
  t10: { zh: "橡皮筋效应", en: "Rubber banding", hint: "往下拖超过边界时按 0.34 阻尼；松手后弹回原位。" },
  t12: { zh: "安全三角", en: "Safe triangle", hint: "打开「更多操作」后斜着移向子菜单：经过两者之间的三角区，菜单不会收起。" },
  t19: { zh: "弹簧动画", en: "Spring animation", hint: "拖走小球再松手，按真实弹簧模型回位；调刚度看手感变化。" },
  t39: { zh: "漫游索引", en: "Roving tabindex", hint: "Tab 只停在当前这一项；←/→ 在组件内切换条目并移动焦点。" },
  t104: { zh: "孤字抑制", en: "Orphan control", hint: "拖动宽度，再看开启「平衡换行」前后的最后一行。" },
};

const ALIASES: Record<string, string> = {
  "hysteresis": "t02",
  "pointer-capture": "t05",
  "rubber-band": "t10",
  "rubber-banding": "t10",
  "safe-triangle": "t12",
  "spring": "t19",
  "spring-animation": "t19",
  "roving-tabindex": "t39",
  "orphan-control": "t104",
};

export function normalizeInteractiveBlockId(raw: string): string {
  let value = raw.trim().toLowerCase().replace(/^['"`]+|['"`]+$/g, "");
  if (!value) return "";
  if (ALIASES[value]) return ALIASES[value];
  const numbered = /^t?0*(\d{1,3})$/.exec(value);
  if (numbered) return `t${numbered[1].padStart(2, "0")}`;
  return value;
}

export function parseInteractiveBlockId(raw: string): string | null {
  const id = normalizeInteractiveBlockId(raw);
  return id && INTERACTIVE_BLOCKS[id] ? id : null;
}

/**
 * Detect a fenced code block whose language is `interactive`.
 * Returns `null` for ordinary code fences; returns `{ id: null }` when the
 * fence is interactive but names a block that is not in the whitelist.
 */
export function parseInteractiveFence(className: string | undefined, content: string): { id: string | null; rawId: string } | null {
  if (!className) return null;
  const languages = className.split(/\s+/);
  const isInteractive = languages.some((token) => token === "language-interactive" || token === "language-gm-interactive");
  if (!isInteractive) return null;
  return { id: parseInteractiveBlockId(content), rawId: content.trim() };
}


/**
 * Allow the compact syntax ` ```interactive t05 ` by moving the trailing id
 * into the fence body, which is what the renderer reads.
 */
export function normalizeInteractiveFences(markdown: string): string {
  const lines = markdown.split(/\r?\n/);
  const output: string[] = [];
  for (const line of lines) {
    const match = /^(\s*)(`{3,}|~{3,})\s*(?:gm-)?interactive(?:\s+([^\s`]+))?\s*$/i.exec(line);
    if (!match) {
      output.push(line);
      continue;
    }
    const [, indent, fence, meta] = match;
    output.push(`${indent}${fence}interactive`);
    if (meta) output.push(`${indent}${meta}`);
  }
  return output.join("\n");
}
