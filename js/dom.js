// Tiny rendering helpers shared by the host and board pages.
//
// Both pages rebuild their whole view from state on every change, then `mount`
// patches the live DOM to match. Patching (instead of replacing) matters twice:
// the host keeps keyboard focus while typing, and board tiles keep their
// identity so a class change plays as a CSS flip rather than a hard swap.

// Form fields whose value is dictated by state. Fields created without a value
// (a free-typed room code, say) are left alone when the view is patched.
const controlledFields = new WeakSet();

/**
 * Creates an element. Text children go through text nodes, so content can
 * never be interpreted as HTML.
 */
export function h(tag, props = {}, ...children) {
  const element = document.createElement(tag);
  const { value, ...attributes } = props ?? {};

  for (const [name, attribute] of Object.entries(attributes)) {
    if (attribute === null || attribute === undefined || attribute === false) continue;
    element.setAttribute(name, attribute === true ? '' : String(attribute));
  }
  for (const child of children.flat(Infinity)) {
    if (child === null || child === undefined || child === false) continue;
    element.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  // Set after children exist: a <select> can only take a value it has an option for.
  if (value !== undefined) {
    element.value = String(value);
    controlledFields.add(element);
  }
  return element;
}

const isTextEntry = (node) => node.nodeName === 'TEXTAREA' || (node.nodeName === 'INPUT' && node.type !== 'checkbox');

function patch(current, next) {
  const replaced = current.nodeType !== next.nodeType
    || current.nodeName !== next.nodeName
    // data-key marks "this is a different thing now" (e.g. another round's
    // tiles), where animating from the old content would be misleading.
    || current.dataset?.key !== next.dataset?.key;
  if (replaced) {
    current.replaceWith(next);
    return;
  }
  if (current.nodeType === Node.TEXT_NODE) {
    if (current.nodeValue !== next.nodeValue) current.nodeValue = next.nodeValue;
    return;
  }

  for (const { name } of [...current.attributes]) {
    if (!next.hasAttribute(name)) current.removeAttribute(name);
  }
  for (const { name, value } of [...next.attributes]) {
    if (current.getAttribute(name) !== value) current.setAttribute(name, value);
  }

  const currentChildren = [...current.childNodes];
  const nextChildren = [...next.childNodes];
  const length = Math.max(currentChildren.length, nextChildren.length);
  for (let i = 0; i < length; i += 1) {
    if (!currentChildren[i]) current.append(nextChildren[i]);
    else if (!nextChildren[i]) currentChildren[i].remove();
    else patch(currentChildren[i], nextChildren[i]);
  }

  // Never overwrite the field someone is typing in.
  const isBeingEdited = isTextEntry(current) && document.activeElement === current;
  if (controlledFields.has(next) && !isBeingEdited && current.value !== next.value) {
    current.value = next.value;
  }
}

/** Makes `container` show `tree`, reusing existing nodes wherever possible. */
export function mount(container, tree) {
  if (container.firstChild) patch(container.firstChild, tree);
  else container.append(tree);
}
