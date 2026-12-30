/**
 * Bring an element on screen in line with a newly drawn one, changing only what differs.
 * Replacing it would start transitions over, reload pictures and drop the focus.
 * Classes in `keep` were added after drawing, so they stay.
 */
export function redraw(from, to, keep = []) {
  if (from.nodeType !== to.nodeType || from.nodeName !== to.nodeName) return from.replaceWith(to);
  if (from.nodeType !== Node.ELEMENT_NODE) {
    if (from.data !== to.data) from.data = to.data;
    return;
  }
  to.classList.add(...keep.filter((name) => from.classList.contains(name)));
  for (const { name } of [...from.attributes]) if (!to.hasAttribute(name)) from.removeAttribute(name);
  for (const { name, value } of to.attributes) if (from.getAttribute(name) !== value) from.setAttribute(name, value);
  const [old, drawn] = [[...from.childNodes], [...to.childNodes]];
  drawn.forEach((node, index) => (old[index] ? redraw(old[index], node, keep) : from.append(node)));
  for (const node of old.slice(drawn.length)) node.remove();
}
