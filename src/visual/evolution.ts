// Enriched evolution chain: draws typed connections over the server-rendered tree
// and highlights a family on hover or focus. The HTML stays the source of truth.

/** x of the shared trunk on narrow screens. */
const RAIL = 10;
const NS = 'http://www.w3.org/2000/svg';

interface Link { node: HTMLElement; color: string; kids: Link[]; parent: Link | null }

const flat = (l: Link): Link[] => [l, ...l.kids.flatMap(flat)];

function readTree(root: HTMLElement): Link[] {
  const byKey = new Map<string, Link>();
  // Document order is parent-first, so a parent is always registered before its children.
  for (const node of root.querySelectorAll<HTMLElement>('[data-evo-node]')) {
    const parent = byKey.get(node.dataset.evoParent ?? '') ?? null;
    const link: Link = { node, color: node.dataset.evoColor || '#94a3b8', kids: [], parent };
    parent?.kids.push(link);
    byKey.set(node.dataset.evoNode!, link);
  }
  return [...byKey.values()];
}

export function enrichChain(root: HTMLElement): () => void {
  const links = readTree(root);
  if (links.length < 2) return () => {}; // nothing to connect

  const disposers: (() => void)[] = [];
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('class', 'visual-links');
  svg.setAttribute('aria-hidden', 'true');
  root.classList.add('visual-chain');
  root.prepend(svg);
  for (const l of links) {
    l.node.classList.add('visual-node');
    l.node.style.setProperty('--t1', l.color);
  }

  const paths = new Map<Link, SVGPathElement[]>();
  const draw = () => {
    svg.replaceChildren();
    paths.clear();
    const o = root.getBoundingClientRect();
    const box = (e: Element) => {
      const r = e.getBoundingClientRect();
      return { l: r.left - o.left, r: r.right - o.left, t: r.top - o.top, b: r.bottom - o.top, x: r.left - o.left + r.width / 2, y: r.top - o.top + r.height / 2 };
    };
    const wide = matchMedia('(min-width: 1024px)').matches; // the chain's own `lg` switch from column to row
    const path = (d: string, color: string, cls: string, opacity?: string) => {
      const p = document.createElementNS(NS, 'path');
      p.setAttribute('d', d);
      p.setAttribute('stroke', color);
      if (cls) p.setAttribute('class', cls);
      if (opacity) p.setAttribute('opacity', opacity);
      svg.appendChild(p);
      return p;
    };
    // Branched species share one neutral trunk, so eight branches never become eight wires.
    for (const l of links) {
      if (l.kids.length < 2) continue;
      const a = box(l.node), last = box(l.kids[l.kids.length - 1].node);
      path(wide ? `M${a.r} ${a.y} H${a.r + 20} V${last.y}` : `M${a.l} ${a.y} H${RAIL} V${last.y}`, '#94a3b8', '', '.45');
    }
    for (const l of links) {
      if (!l.parent) continue;
      const a = box(l.parent.node), c = box(l.node);
      const branched = l.parent.kids.length > 1;
      let d: string;
      if (wide) d = branched ? `M${a.r + 20} ${c.y} H${c.l}` : `M${a.r} ${a.y} C${a.r + 40} ${a.y} ${c.l - 40} ${c.y} ${c.l} ${c.y}`;
      else d = branched ? `M${RAIL} ${c.y} H${c.l}` : `M${a.x} ${a.b + 44} L${c.x} ${c.t}`; // below the parent's name and number
      paths.set(l, [path(d, l.color, '', '.55'), path(d, l.color, 'visual-flow')]);
    }
  };
  draw();
  const resize = new ResizeObserver(draw);
  resize.observe(root);
  const visibility = new IntersectionObserver(([e]) => svg.classList.toggle('visual-off', !e.isIntersecting));
  visibility.observe(root);
  disposers.push(() => {
    resize.disconnect();
    visibility.disconnect();
    svg.remove();
    root.classList.remove('visual-chain');
    links.forEach((l) => l.node.classList.remove('visual-node', 'visual-faded'));
  });

  const focus = (l: Link | null) => {
    const family = new Set<Link>();
    if (l) {
      flat(l).forEach((x) => family.add(x));
      for (let n: Link | null = l; n; n = n.parent) family.add(n);
    }
    links.forEach((x) => x.node.classList.toggle('visual-faded', !!l && !family.has(x)));
    paths.forEach((set, x) => set.forEach((p) => p.classList.toggle('visual-dim', !!l && !family.has(x))));
  };
  for (const l of links) {
    const anchor = l.node.closest('a');
    if (!anchor) continue;
    const enter = () => focus(l), leave = () => focus(null);
    for (const [name, handler] of [['pointerenter', enter], ['focus', enter], ['pointerleave', leave], ['blur', leave]] as const) {
      anchor.addEventListener(name, handler);
      disposers.push(() => anchor.removeEventListener(name, handler));
    }
  }
  return () => disposers.splice(0).forEach((fn) => fn());
}
