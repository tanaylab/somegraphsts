// Stubs of the parts of the DOM which an error box uses (see `show_error`): nodes with their tags, attributes, inline
// styles, texts and children, and the computed style of an element.

/** A stub node of a page: an element, or a text (whose tag is `#text`). */
export class StubNode {
    /** The tag of the element, or `#text`. */
    readonly tag: string;
    /** The attributes of the element, by their names. */
    readonly attributes = new Map<string, string>();
    /** The inline style of the element: the parts which an error box sets. */
    readonly style = { position: "", isolation: "" };
    /** The children of the element, in order. */
    children: StubNode[] = [];
    /** The node which holds this one, if any. */
    parent: StubNode | null = null;
    // The text of a text node, or the text which an element was given.
    private own_text: string;

    constructor(tag: string, text = "") {
        this.tag = tag;
        this.own_text = text;
    }

    // eslint-disable-next-line @typescript-eslint/naming-convention -- the DOM's name.
    get textContent(): string {
        return this.own_text + this.children.map((child) => child.textContent).join("");
    }

    // eslint-disable-next-line @typescript-eslint/naming-convention -- the DOM's name.
    set textContent(text: string) {
        this.replaceChildren();
        this.own_text = text;
    }

    // eslint-disable-next-line @typescript-eslint/naming-convention -- the DOM's name.
    setAttribute(name: string, value: string): void {
        this.attributes.set(name, value);
    }

    append(...nodes: (StubNode | string)[]): void {
        for (const node of nodes) {
            const child = typeof node === "string" ? new StubNode("#text", node) : node;
            child.remove();
            child.parent = this;
            this.children.push(child);
        }
    }

    // eslint-disable-next-line @typescript-eslint/naming-convention -- the DOM's name.
    replaceChildren(...nodes: StubNode[]): void {
        for (const child of this.children) {
            child.parent = null;
        }
        this.children = [];
        this.own_text = "";
        this.append(...nodes);
    }

    remove(): void {
        if (this.parent !== null) {
            this.parent.children = this.parent.children.filter((child) => child !== this);
            this.parent = null;
        }
    }
}

/**
 * Create a stub element, as `document.createElement` does.
 *
 * @param tag The element's tag.
 * @returns The element.
 */
export function create_stub_element(tag: string): StubNode {
    return new StubNode(tag);
}

/**
 * The computed style of a stub element, as `getComputedStyle` gives it: only its position, which is `static` unless its
 * inline style gives another.
 *
 * @param element The element.
 * @returns The computed style.
 */
export function stub_computed_style(element: StubNode): { readonly position: string } {
    return { position: element.style.position === "" ? "static" : element.style.position };
}
