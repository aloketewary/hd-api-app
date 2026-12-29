/** Resolves a CSS colour expression, including light-dark(), to the rgb() value a canvas understands. */
export function resolveColor(host: HTMLElement, expression: string): string {
  const probe = document.createElement('span');
  probe.style.color = expression;
  host.appendChild(probe);
  const resolved = getComputedStyle(probe).color;
  probe.remove();
  return resolved;
}
