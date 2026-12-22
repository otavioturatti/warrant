/**
 * A few DOM calls, nothing more (createElement, createElementNS for the
 * seal's SVG, createTextNode, setAttribute,
 * appendChild, replaceChildren), so the page renders the same in a browser
 * and in the tests' minimal document. Text always goes in as text nodes:
 * nothing read from the chain is parsed as HTML.
 */

export type Child = Node | string | number | null | undefined | false | Child[];

export interface Attrs {
  [name: string]: string | number | boolean | null | undefined | ((ev: Event) => void);
}

let doc: Document | null = null;

export function useDocument(d: Document): void {
  doc = d;
}

function d(): Document {
  if (!doc) throw new Error("no document");
  return doc;
}

export function append(parent: Node, children: Child): void {
  if (children === null || children === undefined || children === false) return;
  if (Array.isArray(children)) {
    for (const c of children) append(parent, c);
    return;
  }
  parent.appendChild(typeof children === "string" || typeof children === "number" ? d().createTextNode(String(children)) : children);
}

export function h(tag: string, attrs: Attrs | null = null, ...children: Child[]): HTMLElement {
  const el = d().createElement(tag);
  for (const [k, v] of Object.entries(attrs ?? {})) {
    if (v === null || v === undefined || v === false) continue;
    if (typeof v === "function") el.addEventListener(k.replace(/^on/, ""), v as EventListener);
    else el.setAttribute(k, v === true ? "" : String(v));
  }
  append(el, children);
  return el;
}

/** The XML namespace of SVG elements: a name, not an address the page reads. */
const SVG_NS = "http://www.w3.org/2000/svg";

/** An SVG element (the seal), built like h(): attributes and text as text nodes. */
export function s(tag: string, attrs: Attrs | null = null, ...children: Child[]): Element {
  const el = d().createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs ?? {})) {
    if (v === null || v === undefined || v === false || typeof v === "function") continue;
    el.setAttribute(k, v === true ? "" : String(v));
  }
  append(el, children);
  return el;
}

export function replace(parent: HTMLElement, ...children: Child[]): void {
  while (parent.firstChild) parent.removeChild(parent.firstChild);
  append(parent, children);
}
