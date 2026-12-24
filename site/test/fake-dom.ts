/**
 * The handful of DOM calls site/src/dom.ts and main.ts make, enough to run
 * the page in Node and read what it drew.
 */

export class FakeNode {
  childNodes: FakeNode[] = [];
  parentNode: FakeNode | null = null;

  get firstChild(): FakeNode | null {
    return this.childNodes[0] ?? null;
  }

  appendChild(c: FakeNode): FakeNode {
    c.parentNode?.removeChild(c);
    c.parentNode = this;
    this.childNodes.push(c);
    return c;
  }

  removeChild(c: FakeNode): FakeNode {
    const i = this.childNodes.indexOf(c);
    if (i >= 0) this.childNodes.splice(i, 1);
    c.parentNode = null;
    return c;
  }

  replaceChild(fresh: FakeNode, old: FakeNode): FakeNode {
    const i = this.childNodes.indexOf(old);
    if (i < 0) throw new Error("not a child");
    fresh.parentNode?.removeChild(fresh);
    this.childNodes[this.childNodes.indexOf(old)] = fresh;
    fresh.parentNode = this;
    old.parentNode = null;
    return old;
  }

  get textContent(): string {
    return this.childNodes.map((c) => c.textContent).join("");
  }
}

export class FakeText extends FakeNode {
  constructor(readonly data: string) {
    super();
  }

  override get textContent(): string {
    return this.data;
  }
}

export class FakeElement extends FakeNode {
  readonly attrs = new Map<string, string>();

  constructor(readonly tagName: string) {
    super();
  }

  setAttribute(k: string, v: string): void {
    this.attrs.set(k, String(v));
  }

  getAttribute(k: string): string | null {
    return this.attrs.get(k) ?? null;
  }

  private readonly listeners: [string, (ev: unknown) => void][] = [];

  addEventListener(type: string, f: (ev: unknown) => void): void {
    this.listeners.push([type, f]);
  }

  /** A click, as a browser sends it: a disabled button gets none. */
  click(): void {
    if (this.attrs.has("disabled")) throw new Error(`the button "${this.textContent}" is disabled`);
    for (const [type, f] of this.listeners) if (type === "click") f({});
  }

  get id(): string {
    return this.attrs.get("id") ?? "";
  }

  /** Every element below this one, depth first. */
  all(): FakeElement[] {
    const out: FakeElement[] = [];
    const walk = (n: FakeNode) => {
      for (const c of n.childNodes) {
        if (c instanceof FakeElement) {
          out.push(c);
          walk(c);
        }
      }
    };
    walk(this);
    return out;
  }

  byClass(cls: string): FakeElement[] {
    return this.all().filter((e) => (e.getAttribute("class") ?? "").split(/\s+/).includes(cls));
  }
}

export class FakeDocument {
  readonly body = new FakeElement("body");

  createElement(tag: string): FakeElement {
    return new FakeElement(tag);
  }

  createElementNS(_ns: string, tag: string): FakeElement {
    return new FakeElement(tag);
  }

  createTextNode(s: string): FakeText {
    return new FakeText(s);
  }

  getElementById(id: string): FakeElement | null {
    return this.body.all().find((e) => e.id === id) ?? null;
  }
}
